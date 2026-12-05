#!/usr/bin/env node
/**
 * tools/analyze-chosenkey.mjs — 只读量化：viewer 归因改造前后的命中率。
 *
 * 存在理由（用户加的约束 ①②）：
 *   ① 命中率必须成为回归门槛——改后命中数不允许低于改前，且必须可重跑；
 *   ② 不许为了抬命中率而猜——"无信号源"的条数必须保持不变。
 *
 * 判定逻辑全部来自 tools/lib/is-picked.mjs（与 viewer.html 同构），本文件只做统计与断言。
 *
 * 用法：
 *   node tools/analyze-chosenkey.mjs --markdown <runs 目录>
 *   node tools/analyze-chosenkey.mjs --gate <runs 目录>          # 回归门，漂移则 exit 1
 *   node tools/analyze-chosenkey.mjs --write-baseline <path> <dir>
 *   node tools/analyze-chosenkey.mjs --json <dir>
 *
 * 退出码：0 = 正常/门通过；1 = 门失败；2 = 输入错误。
 */
import fs from 'node:fs';
import path from 'node:path';
import { isPicked, isPickedLegacy, resolveByKey } from './lib/is-picked.mjs';

const ACQUIRE_NOTE = /acquired|obtained|granted/i;

/** 与 Recording/DecisionSchema.cs 的 IsGranted 一致（granted 不进决策分母，见 SPEC §5.1） */
const isGranted = (c) => {
  const n = (c.options || []).length;
  if (n >= 2) return false;
  if (ACQUIRE_NOTE.test(c.note || '')) return true;
  return c.kind === 'relic' && n < 2;
};

function loadRuns(target, minFloors) {
  if (!fs.existsSync(target)) return [];
  const files = fs.statSync(target).isDirectory()
    ? fs.readdirSync(target).filter((f) => f.endsWith('.json') && f !== 'latest.json').map((f) => path.join(target, f))
    : [target];
  const out = [];
  for (const f of files) {
    let d;
    try { d = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { continue; }
    if ((d.floors || []).length < minFloors) continue;
    out.push({ file: path.basename(f), doc: d });
  }
  return out;
}

function tally(runs) {
  const byKind = {};
  const t = { decisions: 0, legacyHits: 0, newHits: 0, noSignal: 0, keyResolvable: 0, pickedNull: 0, mismatches: [] };

  for (const { file, doc } of runs) {
    for (const c of doc.choices || []) {
      if (isGranted(c)) continue;
      const kind = c.kind || 'unknown';
      const b = (byKind[kind] ||= { decisions: 0, legacyHits: 0, newHits: 0, noSignal: 0, keyResolvable: 0 });
      t.decisions++; b.decisions++;

      const opts = c.options || [];
      const legacyPicked = opts.filter((o) => isPickedLegacy(c, o));
      const newPicked = opts.filter((o) => isPicked(c, o));
      const byKey = resolveByKey(c);

      if (c.picked == null) t.pickedNull++;
      if (byKey) { t.keyResolvable++; b.keyResolvable++; }

      if (legacyPicked.length === 1) { t.legacyHits++; b.legacyHits++; }
      if (newPicked.length === 1) { t.newHits++; b.newHits++; }

      // 无信号源：既没有可用的 chosenKey，legacy 也一个都没命中
      if (!byKey && legacyPicked.length === 0) { t.noSignal++; b.noSignal++; }

      if (newPicked.length > 1) {
        t.mismatches.push({ file, floor: c.floor, kind, why: '多个候选同时被标为已选', titles: newPicked.map((o) => o.title) });
      }
    }
  }
  return { t, byKind };
}

const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—');

function render(t, byKind) {
  const L = [];
  L.push('| kind | 决策点 | 有 chosenKey | 改前命中 | 改后命中 | 无信号源 |');
  L.push('|---|---:|---:|---:|---:|---:|');
  for (const [k, v] of Object.entries(byKind).sort((a, b) => b[1].decisions - a[1].decisions)) {
    L.push(`| \`${k}\` | ${v.decisions} | ${v.keyResolvable} | ${v.legacyHits} | ${v.newHits} | ${v.noSignal} |`);
  }
  L.push(`| **合计** | **${t.decisions}** | **${t.keyResolvable}** | **${t.legacyHits}** | **${t.newHits}** | **${t.noSignal}** |`);
  L.push('');
  L.push(`命中率（占决策点）：改前 ${t.legacyHits}/${t.decisions} = ${pct(t.legacyHits, t.decisions)}` +
    ` → 改后 ${t.newHits}/${t.decisions} = ${pct(t.newHits, t.decisions)}`);
  L.push(`无信号源：${t.noSignal}（其中 ${t.pickedNull} 条连 picked 都没有）——改造不允许减少这个数，减少就说明在猜`);
  L.push(`多个候选同时被标已选（必须为 0）：${t.mismatches.length}`);
  return L.join('\n');
}

function main() {
  const argv = process.argv.slice(2);
  const val = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
  const positional = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--write-baseline');
  const target = positional[0];
  const minFloorsArg = argv.find((a) => a.startsWith('--min-floors='));
  const minFloors = minFloorsArg ? Number(minFloorsArg.split('=')[1]) : 20;

  if (!target) {
    console.error('用法：node tools/analyze-chosenkey.mjs [--gate|--markdown] <runs 目录>');
    process.exitCode = 2;
    return;
  }
  const runs = loadRuns(target, minFloors);
  if (runs.length === 0) {
    console.error(`没找到 run 文件：${target}`);
    process.exitCode = 2;
    return;
  }

  const { t, byKind } = tally(runs);
  const snap = { decisions: t.decisions, legacyHits: t.legacyHits, newHits: t.newHits, noSignal: t.noSignal, keyResolvable: t.keyResolvable };

  if (argv.includes('--json')) console.log(JSON.stringify({ ...snap, byKind, mismatches: t.mismatches }, null, 2));
  else console.log(render(t, byKind));

  const writeTo = val('--write-baseline');
  if (writeTo) {
    fs.writeFileSync(writeTo, JSON.stringify(snap, null, 2) + '\n');
    if (!argv.includes('--json')) console.log(`\n已写入基线：${writeTo}`);
  }

  let code = 0;
  // 硬不变量：任何情况下都不许出现"多个已选"
  if (t.mismatches.length) {
    console.error(`\n不变量失败：${t.mismatches.length} 条出现多个已选`);
    for (const m of t.mismatches.slice(0, 5)) console.error(`  ${m.file} 第 ${m.floor} 层 ${m.kind}: ${m.titles.join(' / ')}`);
    code = 1;
  }

  if (argv.includes('--gate')) {
    const basePath = val('--expect') || path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'tests', 'baselines', 'chosenkey-baseline.json');
    if (!fs.existsSync(basePath)) {
      console.error(`\n缺少基线：${basePath}（先 --write-baseline 录一次）`);
      process.exitCode = 2;
      return;
    }
    const want = JSON.parse(fs.readFileSync(basePath, 'utf8'));
    const problems = [];
    // ① 改后命中数不得低于基线记录的上一次结果
    if (t.newHits < want.newHits) problems.push(`改后命中回退：基线 ${want.newHits} → 现在 ${t.newHits}`);
    // ② 无信号源不得减少（减少就意味着在猜）
    if (t.noSignal < want.noSignal) problems.push(`无信号源被"修好"了：基线 ${want.noSignal} → 现在 ${t.noSignal}（疑似在猜）`);
    if (problems.length) {
      console.error(`\n回归门失败：\n  ${problems.join('\n  ')}`);
      code = 1;
    } else if (!argv.includes('--json')) {
      console.log(`\n回归门通过：改后命中 ${t.newHits} ≥ 基线 ${want.newHits}；无信号源 ${t.noSignal} 未被减少 ✅`);
    }
  }

  process.exitCode = code;
}

main();
