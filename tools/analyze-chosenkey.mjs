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
import { collectRunFiles, datasetIdentity, datasetLabel, sameDataset } from './lib/dataset.mjs';

const ACQUIRE_NOTE = /acquired|obtained|granted/i;

/** 与 Recording/DecisionSchema.cs 的 IsGranted 一致（granted 不进决策分母，见 SPEC §5.1） */
const isGranted = (c) => {
  const n = (c.options || []).length;
  if (n >= 2) return false;
  if (ACQUIRE_NOTE.test(c.note || '')) return true;
  return c.kind === 'relic' && n < 2;
};

function loadRuns(target, minFloors) {
  const all = collectRunFiles(target);
  const keep = (d) => (d.floors || []).length >= minFloors;
  const runs = [];
  for (const f of all) {
    let d;
    try { d = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { continue; }
    if (!keep(d)) continue;
    runs.push({ file: path.basename(f), doc: d });
  }
  // 数据集哈希覆盖全部文件（不套过滤器）
  return { runs, dataset: datasetIdentity(all) };
}

function tally(runs) {
  const byKind = {};
  const t = { decisions: 0, legacyHits: 0, newHits: 0, noSignal: 0, keyResolvable: 0, pickedNull: 0, r2Moment: 0, mismatches: [] };

  for (const { file, doc } of runs) {
    // R2-moment：同一 (kind|floor|roomId) 出现多条且候选数递增 = 候选跨时刻累加。
    // 这是反向指标：命中率会因"候选越攒越多"而虚高，必须有它盯着。
    const groups = new Map();
    for (const c of doc.choices || []) {
      const k = `${c.kind}|${c.floor}|${c.roomId ?? ''}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push((c.options || []).length);
    }
    for (const sizes of groups.values()) {
      if (sizes.length > 1 && sizes.some((n, i) => i > 0 && n > sizes[i - 1])) t.r2Moment++;
    }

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

function render(t, byKind, dataset, minFloors, analyzed) {
  const L = [];
  L.push(`R2-moment = ${t.r2Moment}（反向指标：候选跨时刻累加，增加即记录质量退化）`);
  L.push(`数据集：${datasetLabel(dataset)}（min-floors=${minFloors}，统计 ${analyzed} 局）`);
  L.push('');
  L.push('| kind | 决策点 | 有 chosenKey | 改前命中 | 改后命中 | 无信号源 |');
  L.push('|---|---:|---:|---:|---:|---:|');
  for (const [k, v] of Object.entries(byKind).sort((a, b) => b[1].decisions - a[1].decisions)) {
    L.push(`| \`${k}\` | ${v.decisions} | ${v.keyResolvable} | ${v.legacyHits} | ${v.newHits} | ${v.noSignal} |`);
  }
  L.push(`| **合计** | **${t.decisions}** | **${t.keyResolvable}** | **${t.legacyHits}** | **${t.newHits}** | **${t.noSignal}** |`);
  L.push('');
  L.push(`命中率（占决策点）：改前 ${t.legacyHits}/${t.decisions} = ${pct(t.legacyHits, t.decisions)}` +
    ` → 改后 ${t.newHits}/${t.decisions} = ${pct(t.newHits, t.decisions)}（R2-moment=${t.r2Moment}）`);
  L.push(`无信号源：${t.noSignal}（其中 ${t.pickedNull} 条连 picked 都没有）——改造不允许减少这个数，减少就说明在猜`);
  L.push(`多个候选同时被标已选（必须为 0）：${t.mismatches.length}`);
  return L.join('\n');
}

// ---------- 自测：判据本身（硬规矩：检查器必须有"注入违规必须报红"的自测） ----------

function selftest() {
  const cases = [];
  const chk = (name, pass, detail) => cases.push([name, !!pass, detail]);

  // (1) chosenKey 能解析时，新逻辑命中、旧逻辑落空 —— 证明改造确实有作用
  const c1 = {
    kind: 'event', picked: 'DOORS_OF_LIGHT_AND_DARK', chosenKey: 'DOORS_OF_LIGHT_AND_DARK.pages.INITIAL.options.LIGHT#0',
    options: [
      { key: 'DOORS_OF_LIGHT_AND_DARK.pages.INITIAL.options.LIGHT#0', id: 'LIGHT', title: '光之门' },
      { key: 'DOORS_OF_LIGHT_AND_DARK.pages.INITIAL.options.DARK#0', id: 'DARK', title: '暗之门' },
    ],
  };
  chk('复合路径：新逻辑唯一命中第一个', c1.options.filter((o) => isPicked(c1, o)).length === 1 && isPicked(c1, c1.options[0]));
  chk('复合路径：旧逻辑一个都没命中（证明改造有作用）', c1.options.filter((o) => isPickedLegacy(c1, o)).length === 0);

  // (2) 短形态 option.key 也能匹配复合 chosenKey（尾段兜底）
  const c2 = { ...c1, options: [{ key: 'LIGHT#0', id: 'LIGHT', title: '光之门' }, { key: 'DARK#0', id: 'DARK', title: '暗之门' }] };
  chk('尾段兜底：短 option.key 匹配复合 chosenKey', isPicked(c2, c2.options[0]) && !isPicked(c2, c2.options[1]));

  // (3) 同 id 多份：#n 区分
  const c3 = {
    kind: 'event', picked: null, chosenKey: 'EVT.options.CARD#1',
    options: [{ key: 'EVT.options.CARD#0', id: 'CARD', title: '卡' }, { key: 'EVT.options.CARD#1', id: 'CARD', title: '卡' }],
  };
  chk('同 id 多份：#1 只命中第二份', isPicked(c3, c3.options[1]) && !isPicked(c3, c3.options[0]));

  // (4) 歧义不猜：两个候选尾段都相同（构造异常数据）→ resolveByKey 返回 null 并退回 picked
  const c4 = {
    kind: 'event', picked: 'X', chosenKey: 'A.options.X#0',
    options: [{ key: 'B.options.X#0', id: 'X' }, { key: 'C.options.X#0', id: 'X' }],
  };
  chk('歧义时 resolveByKey 返回 null（不猜）', resolveByKey(c4) === null);

  // (5) 不许出现"两个已选"：chosenKey 命中 + picked 指向另一个，只能有一个
  const c5 = {
    kind: 'event', picked: 'LEAFY_POULTICE', chosenKey: 'SMALL_CAPSULE#0',
    options: [{ key: 'SMALL_CAPSULE#0', id: 'SMALL_CAPSULE' }, { key: 'LEAFY_POULTICE#0', id: 'LEAFY_POULTICE' }],
  };
  chk('chosenKey 权威：不会同时标两个已选', c5.options.filter((o) => isPicked(c5, o)).length === 1);

  // (6) granted 不进决策分母
  chk('自动获得遗物不算决策点', isGranted({ kind: 'relic', options: [], note: 'relic acquired' }));
  chk('三选一算决策点', !isGranted({ kind: 'card_reward', options: [1, 2, 3] }));

  // (7) 无信号源判定：既无可用 chosenKey，legacy 也全落空
  const c7 = { kind: 'rest_site', picked: 'heal', chosenKey: null, options: [{ id: 'REST' }, { id: 'SMITH' }] };
  chk('无信号源被识别（不当作可修）', resolveByKey(c7) === null && c7.options.every((o) => !isPickedLegacy(c7, o)));

  let bad = 0;
  for (const [name, pass, detail] of cases) {
    if (!pass) bad++;
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}` + (pass || !detail ? '' : ` — ${detail}`));
  }
  console.log(`\n${cases.length - bad}/${cases.length} 通过`);
  return bad === 0;
}

function main() {
  const argv = process.argv.slice(2);
  const val = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
  const positional = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--write-baseline');
  const target = positional[0];
  const minFloorsArg = argv.find((a) => a.startsWith('--min-floors='));
  const minFloors = minFloorsArg ? Number(minFloorsArg.split('=')[1]) : 20;

  if (argv.includes('--selftest')) {
    process.exitCode = selftest() ? 0 : 1;
    return;
  }
  if (!target) {
    console.error('用法：node tools/analyze-chosenkey.mjs [--gate|--markdown|--selftest] <runs 目录>');
    process.exitCode = 2;
    return;
  }
  const { runs, dataset } = loadRuns(target, minFloors);
  if (runs.length === 0) {
    console.error(`没找到 run 文件：${target}`);
    process.exitCode = 2;
    return;
  }

  const { t, byKind } = tally(runs);
  const snap = {
    dataset, minFloors, analyzed: runs.length,
    decisions: t.decisions,
    // 旧口径（383 总量 / 273 picked）已作废，仅作历史注记；任何门都不许用它做判定。
    legacyHitsForHistoryOnly: t.legacyHits,
    newHits: t.newHits, noSignal: t.noSignal, keyResolvable: t.keyResolvable, r2Moment: t.r2Moment,
  };

  if (argv.includes('--json')) console.log(JSON.stringify({ ...snap, byKind, mismatches: t.mismatches }, null, 2));
  else console.log(render(t, byKind, dataset, minFloors, runs.length));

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
    if (want.dataset && !sameDataset(want.dataset, dataset)) {
      console.error(`\n数据集已变更，基线需重录（exit 3）`);
      console.error(`  基线：${datasetLabel(want.dataset)}（min-floors=${want.minFloors}）`);
      console.error(`  当前：${datasetLabel(dataset)}（min-floors=${minFloors}）`);
      process.exitCode = 3;
      return;
    }
    const problems = [];
    // ① 改后命中数不得低于基线记录的上一次结果
    if (t.newHits < want.newHits) problems.push(`改后命中回退：基线 ${want.newHits} → 现在 ${t.newHits}`);
    // ② 无信号源不得减少（减少就意味着在猜）
    if (t.noSignal < want.noSignal) problems.push(`无信号源被"修好"了：基线 ${want.noSignal} → 现在 ${t.noSignal}（疑似在猜）`);
    // 反向指标：候选跨时刻累加变多 = 记录质量退化，即使命中率更好看
    if (want.r2Moment !== undefined && t.r2Moment > want.r2Moment) {
      problems.push(`R2-moment 增加：基线 ${want.r2Moment} → 现在 ${t.r2Moment}（候选在跨时刻累加，记录质量退化）`);
    }
    if (problems.length) {
      console.error(`\n回归门失败：\n  ${problems.join('\n  ')}`);
      code = 1;
    } else if (!argv.includes('--json')) {
      console.log(`\n回归门通过：改后命中 ${t.newHits} ≥ 基线 ${want.newHits}；无信号源 ${t.noSignal} 未被减少；R2-moment ${t.r2Moment} ≤ 基线 ${want.r2Moment} ✅`);
    }
  }

  process.exitCode = code;
}

main();
