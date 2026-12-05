#!/usr/bin/env node
/**
 * tools/classify-decisions.mjs — 决策点 / granted / candidates_missing 分类，并复现 SPEC §5.1 口径。
 *
 * 三类互斥且穷尽（用户定的口径）：
 *   decision            玩家从 ≥2 个候选里做了选择
 *   granted             没有"候选"这个概念，直接到手（宝箱/奖励给的遗物）
 *   candidates_missing  进了决策点（不是自动获得），但候选数为 0 —— **采集缺陷，不是能力边界**
 *
 * candidates_missing 保留在决策点分母里，但报告里单独成行、不计入"归因失败"。
 * 混进 granted 会让能力边界看起来比实际小，正好掩盖该修的采集缺陷。
 *
 * 基线绑定数据集（文件数 + 内容哈希）：数据集变了 → exit 3（需重录）；
 * 数据集相同但数字变了 → exit 1（真回归）。两者必须能用退出码分开，否则不是回归门。
 *
 * 用法：
 *   node tools/classify-decisions.mjs --min-floors=20 <runs>
 *   node tools/classify-decisions.mjs --min-floors=20 --expect <baseline> <runs>
 *   node tools/classify-decisions.mjs --min-floors=20 --write-baseline <path> <runs>
 *   node tools/classify-decisions.mjs --selftest
 *
 * 退出码：0 正常；1 真回归；2 输入错误；3 数据集已变更（基线需重录）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { pickedByViewer } from './lib/is-picked.mjs';
import { collectRunFiles, datasetIdentity, datasetLabel, sameDataset } from './lib/dataset.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const ACQUIRE_NOTE = /acquired|obtained|granted/i;

/** 与 Recording/DecisionSchema.cs 的 DecisionTaxonomy.IsGranted 逐字对应 */
export function isGranted(choice) {
  const n = (choice.options || []).length;
  if (n >= 2) return false;
  if (ACQUIRE_NOTE.test(choice.note || '')) return true;
  return choice.kind === 'relic' && n < 2;
}

/** 三分类 */
export function classify(choice) {
  if (isGranted(choice)) return 'granted';
  if ((choice.options || []).length === 0) return 'candidates_missing';
  return 'decision';
}

function loadRuns(target, minFloors) {
  const all = collectRunFiles(target);
  const keep = (doc) => (doc.floors || []).length >= minFloors;
  const runs = [];
  for (const f of all) {
    let doc;
    try { doc = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { continue; }
    if (!keep(doc)) continue;
    runs.push({ file: path.basename(f), doc });
  }
  // 数据集哈希覆盖全部文件（不套过滤器）；analyzed 单独记录统计口径
  return { runs, dataset: datasetIdentity(all) };
}

function tally(runs) {
  // analyzed 只用于记录"这批数据里有多少条进了统计"，不参与数据集哈希
  const byKind = {};
  const t = {
    choices: 0, decisions: 0, granted: 0, candidatesMissing: 0,
    picked: 0, hits: 0, violations: [],
  };
  for (const { file, doc } of runs) {
    for (const c of doc.choices || []) {
      t.choices++;
      const kind = c.kind || 'unknown';
      const b = (byKind[kind] ||= { choices: 0, decisions: 0, granted: 0, candidatesMissing: 0, picked: 0, hits: 0 });
      b.choices++;
      const label = classify(c);
      if (label === 'granted') { t.granted++; b.granted++; continue; }
      // 以下都进决策点分母
      t.decisions++; b.decisions++;
      if (label === 'candidates_missing') { t.candidatesMissing++; b.candidatesMissing++; }
      if (c.picked == null) continue;
      t.picked++; b.picked++;
      if (pickedByViewer(c).length === 1) { t.hits++; b.hits++; }
    }
    if ((doc.choices || []).length !== (doc.choices || []).map(classify).length) t.violations.push(`${file}: 分类不穷尽`);
  }
  return { t, byKind };
}

function render(t, byKind, dataset, minFloors, analyzed) {
  const L = [];
  L.push(`数据集：${datasetLabel(dataset)}（min-floors=${minFloors}，统计 ${analyzed} 局）`);
  L.push(`choices ${t.choices} = 决策点 ${t.decisions} + granted ${t.granted}`);
  L.push(`其中 candidates_missing ${t.candidatesMissing}（采集缺陷，计入决策点分母，不计入归因失败）`);
  L.push(`决策点里有 picked 的 ${t.picked}，命中 ${t.hits} → 命中率 ${(t.picked ? (t.hits / t.picked) * 100 : 0).toFixed(1)}%`);
  L.push('');
  L.push('| kind | 总条数 | 决策点 | granted | candidates_missing | 有 picked | 命中 |');
  L.push('|---|---:|---:|---:|---:|---:|---:|');
  for (const [k, v] of Object.entries(byKind).sort((a, b) => b[1].choices - a[1].choices)) {
    L.push(`| \`${k}\` | ${v.choices} | ${v.decisions} | ${v.granted} | ${v.candidatesMissing} | ${v.picked} | ${v.hits} |`);
  }
  return L.join('\n');
}

const snapshot = (t, dataset, minFloors, analyzed) => ({
  analyzed,
  dataset,
  // 过滤器也是数据集的一部分：'6 局完整跑局' 与 '全部 107 个文件' 是两批不同的数据，
  // 只记哈希而不记过滤器，读基线的人会以为两个数字可以直接比。
  minFloors,
  decisions: t.decisions, granted: t.granted, candidatesMissing: t.candidatesMissing,
  picked: t.picked, hits: t.hits,
});

// ---------- 自测 ----------

function selftest() {
  const cases = [];
  const chk = (name, pass) => cases.push([name, !!pass]);
  chk('自动获得遗物 → granted', classify({ kind: 'relic', options: [], note: 'relic acquired' }) === 'granted');
  chk('遗物 1 候选无 note → granted', classify({ kind: 'relic', options: [{}] }) === 'granted');
  chk('三选一 → decision', classify({ kind: 'card_reward', options: [{}, {}, {}] }) === 'decision');
  chk('候选 0 且非获得 → candidates_missing', classify({ kind: 'other_reward', options: [] }) === 'candidates_missing');
  chk('ancient 候选 0 → candidates_missing', classify({ kind: 'ancient', options: [] }) === 'candidates_missing');
  chk('三分类互斥穷尽', ['granted', 'decision', 'candidates_missing']
    .includes(classify({ kind: 'event', options: [{}, {}] })));

  let bad = 0;
  for (const [n, ok] of cases) { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}`); }
  console.log(`\n${cases.length - bad}/${cases.length} 通过`);
  return bad === 0;
}

// ---------- CLI ----------

function main() {
  const argv = process.argv.slice(2);
  const val = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
  const positional = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--expect' && argv[i - 1] !== '--write-baseline');
  const minFloorsArg = argv.find((a) => a.startsWith('--min-floors='));
  const minFloors = minFloorsArg ? Number(minFloorsArg.split('=')[1]) : 0;

  if (argv.includes('--selftest')) { process.exitCode = selftest() ? 0 : 1; return; }

  const target = positional[0];
  if (!target) {
    console.error('用法：node tools/classify-decisions.mjs [--min-floors=N] [--expect <baseline>] <runs 目录>');
    process.exitCode = 2;
    return;
  }

  const { runs, dataset } = loadRuns(target, minFloors);
  if (runs.length === 0) { console.error(`没找到满足条件的 run：${target}`); process.exitCode = 2; return; }

  const { t, byKind } = tally(runs);
  const snap = snapshot(t, dataset, minFloors, runs.length);

  if (argv.includes('--json')) console.log(JSON.stringify({ ...snap, byKind, violations: t.violations }, null, 2));
  else console.log(render(t, byKind, dataset, minFloors, runs.length));

  const writeTo = val('--write-baseline');
  if (writeTo) {
    fs.writeFileSync(writeTo, JSON.stringify(snap, null, 2) + '\n');
    if (!argv.includes('--json')) console.log(`\n已写入基线：${writeTo}（数据集 ${datasetLabel(dataset)}）`);
  }

  let code = 0;
  if (t.violations.length) { console.error(`\n不变量失败：${t.violations.join('; ')}`); code = 1; }

  const expectTo = val('--expect');
  if (expectTo) {
    const want = JSON.parse(fs.readFileSync(expectTo, 'utf8'));
    if (want.dataset && !sameDataset(want.dataset, dataset)) {
      console.error(`\n数据集已变更，基线需重录（exit 3）`);
      console.error(`  基线：${datasetLabel(want.dataset)}`);
      console.error(`  当前：${datasetLabel(dataset)}`);
      code = 3;
    } else {
      const diffs = Object.entries(snap)
        .filter(([k]) => k !== 'dataset')
        .filter(([k]) => want[k] !== snap[k])
        .map(([k, v]) => `${k}: 基线 ${want[k]}，当前 ${v}`);
      if (diffs.length) { console.error(`\n真回归（数据集相同，exit 1）：\n  ${diffs.join('\n  ')}`); code = 1; }
      else if (!argv.includes('--json')) console.log(`\n与基线一致 ✅（数据集 ${datasetLabel(dataset)}）`);
    }
  }
  process.exitCode = code;
}

main();
