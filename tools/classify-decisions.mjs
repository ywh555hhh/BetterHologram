#!/usr/bin/env node
/**
 * tools/classify-decisions.mjs — 把每条 choices[] 分成「决策点」或「granted 事件」，
 * 并复现 SPEC §5.1 的口径（分母只算决策点）。
 *
 * 为什么需要它：SPEC §5 已经写死"granted 不进决策分母"，但如果没有一个可重跑的命令，
 * 那个数字就只是文档里的一个说法。旧的 52.0% 就是因为把 56 条 granted 当成了失败的决策。
 *
 * 判据必须与 Recording/DecisionSchema.cs 的 DecisionTaxonomy.IsGranted 逐字一致：
 *   granted = 候选 < 2 且（note 含 acquired/obtained/granted，或 kind == relic）
 * 两边任何一处改动都要同步，否则代码与文档会分叉。
 *
 * 用法：
 *   node tools/classify-decisions.mjs <runs 目录>            # 体检
 *   node tools/classify-decisions.mjs --expect <baseline> <dir>   # 精确比对（漂移则 exit 1）
 *   node tools/classify-decisions.mjs --write-baseline <path> <dir>
 *   node tools/classify-decisions.mjs --selftest             # 在 tests/fixtures 上验证判据
 *   node tools/classify-decisions.mjs --json <dir>
 *
 * 退出码：0 = 正常；1 = 不变量或基线不符；2 = 输入错误。
 */
import fs from 'node:fs';
import path from 'node:path';
import { pickedByViewer } from './lib/is-picked.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');

const ACQUIRE_NOTE = /acquired|obtained|granted/i;

/** 与 Recording/DecisionSchema.cs 的 DecisionTaxonomy.IsGranted 一一对应 */
export function isGranted(choice) {
  const n = (choice.options || []).length;
  if (n >= 2) return false;
  const note = choice.note || '';
  if (ACQUIRE_NOTE.test(note)) return true;
  return choice.kind === 'relic' && n < 2;
}

function classifyDoc(doc) {
  const rows = [];
  for (const c of doc.choices || []) rows.push({ choice: c, granted: isGranted(c) });
  return rows;
}

function loadRuns(targets, minFloors = 0) {
  const out = [];
  for (const t of targets) {
    if (!fs.existsSync(t)) continue;
    const files = fs.statSync(t).isDirectory()
      ? fs.readdirSync(t).filter((f) => f.endsWith('.json') && f !== 'latest.json').map((f) => path.join(t, f))
      : [t];
    for (const f of files) {
      let d;
      try { d = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { continue; }
      if ((d.floors || []).length < minFloors) continue;
      out.push({ file: path.basename(f), doc: d });
    }
  }
  return out;
}

function tally(runs) {
  const t = {
    choices: 0, decisions: 0, granted: 0, picked: 0, hits: 0,
    byKind: {}, violations: [],
  };
  for (const { file, doc } of runs) {
    for (const { choice: c, granted } of classifyDoc(doc)) {
      t.choices++;
      const kind = c.kind || 'unknown';
      const b = (t.byKind[kind] ||= { choices: 0, decisions: 0, granted: 0, picked: 0, hits: 0 });
      b.choices++;
      if (granted) { t.granted++; b.granted++; continue; }
      t.decisions++; b.decisions++;
      if (c.picked == null) continue;
      t.picked++; b.picked++;
      if (pickedByViewer(c).length === 1) { t.hits++; b.hits++; }
    }
    // 不变量：每条 choices[] 必须恰好落进一个标签
    const rows = classifyDoc(doc);
    if (rows.length !== (doc.choices || []).length) t.violations.push(`${file}: 分类条数不符`);
  }
  return t;
}

function report(t) {
  const rate = t.picked ? (t.hits / t.picked) * 100 : 0;
  const L = [];
  L.push(`choices 总数 ${t.choices} = 决策点 ${t.decisions} + granted ${t.granted}`);
  L.push(`决策点里有 picked 的 ${t.picked}，viewer 命中 ${t.hits} → 命中率 ${rate.toFixed(1)}%（SPEC §5.1 口径）`);
  L.push('');
  L.push('| kind | 总条数 | 决策点 | granted | 有 picked | 命中 | 命中率 |');
  L.push('|---|---:|---:|---:|---:|---:|---:|');
  for (const [k, v] of Object.entries(t.byKind).sort((a, b) => b[1].choices - a[1].choices)) {
    const r = v.picked ? `${((v.hits / v.picked) * 100).toFixed(0)}%` : '—';
    L.push(`| \`${k}\` | ${v.choices} | ${v.decisions} | ${v.granted} | ${v.picked} | ${v.hits} | ${r} |`);
  }
  return L.join('\n');
}

// ---------- 自测：判据本身 ----------

function selftest() {
  const dir = path.join(ROOT, 'tests', 'fixtures');
  const cases = [];

  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  let allExhaustive = true;
  for (const f of files) {
    const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const rows = classifyDoc(d);
    if (rows.length !== (d.choices || []).length) allExhaustive = false;
    for (const r of rows) if (typeof r.granted !== 'boolean') allExhaustive = false;
  }
  cases.push(['每条 choice 恰好落进一个标签（互斥且穷尽）', allExhaustive]);

  const fake = JSON.parse(fs.readFileSync(path.join(dir, 'bad-fake-relic.json'), 'utf8'));
  cases.push(['自动获得遗物 → granted', classifyDoc(fake).every((r) => r.granted)]);

  const ok = JSON.parse(fs.readFileSync(path.join(dir, 'ok-clean.json'), 'utf8'));
  cases.push(['卡牌三选一 → 决策点', classifyDoc(ok).every((r) => !r.granted)]);

  const empty = JSON.parse(fs.readFileSync(path.join(dir, 'bad-empty.json'), 'utf8'));
  cases.push(['空局不崩且 0 条', classifyDoc(empty).length === 0]);

  const orphan = JSON.parse(fs.readFileSync(path.join(dir, 'bad-orphan.json'), 'utf8'));
  cases.push(['候选≥2 一律算决策点（哪怕归因失败）', classifyDoc(orphan).every((r) => !r.granted)]);

  let bad = 0;
  for (const [name, pass] of cases) {
    if (!pass) bad++;
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`);
  }
  console.log(`\n${cases.length - bad}/${cases.length} 通过`);
  return bad === 0;
}

// ---------- CLI ----------

function main() {
  const argv = process.argv.slice(2);
  const positional = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--expect' && argv[i - 1] !== '--write-baseline');
  // 允许 --json 与位置参数任意顺序
  const flagVal = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };

  if (argv.includes('--selftest')) {
    process.exitCode = selftest() ? 0 : 1;
    return;
  }

  const target = positional[0];
  if (!target) {
    console.error('用法：node tools/classify-decisions.mjs [--expect <baseline>] <runs 目录>');
    process.exitCode = 2;
    return;
  }

  // --min-floors=20：只算完整跑局。默认 0 会把早期残片算进来，口径与 audit 不一致。
  const minFloorsArg = argv.find((a) => a.startsWith('--min-floors='));
  const minFloors = minFloorsArg ? Number(minFloorsArg.split('=')[1]) : 0;
  const runs = loadRuns([target], minFloors);
  if (runs.length === 0) {
    console.error(`没找到 run 文件：${target}`);
    process.exitCode = 2;
    return;
  }

  const t = tally(runs);
  const snap = { decisions: t.decisions, granted: t.granted, picked: t.picked, hits: t.hits };

  if (argv.includes('--json')) {
    console.log(JSON.stringify({ ...snap, choices: t.choices, byKind: t.byKind, violations: t.violations }, null, 2));
  } else {
    console.log(report(t));
  }

  const writeTo = flagVal('--write-baseline');
  if (writeTo) {
    fs.writeFileSync(writeTo, JSON.stringify(snap, null, 2) + '\n');
    if (!argv.includes('--json')) console.log(`\n已写入基线：${writeTo}`);
  }

  const expectTo = flagVal('--expect');
  let code = 0;
  if (t.violations.length) { console.error(`\n不变量失败：${t.violations.join('; ')}`); code = 1; }
  if (expectTo) {
    const want = JSON.parse(fs.readFileSync(expectTo, 'utf8'));
    const diffs = Object.keys(want).filter((k) => want[k] !== snap[k]).map((k) => `${k}: 期望 ${want[k]}，实际 ${snap[k]}`);
    if (diffs.length) { console.error(`\n基线漂移：\n  ${diffs.join('\n  ')}`); code = 1; }
    else if (!argv.includes('--json')) console.log(`\n与基线一致（${expectTo}）✅`);
  }
  process.exitCode = code;
}

main();
