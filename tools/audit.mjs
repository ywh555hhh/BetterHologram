#!/usr/bin/env node
/**
 * tools/audit.mjs — 把 docs/SPEC.md 的判据变成可执行检查。
 *
 * 存在的理由：SPEC 是散文，散文不会在 CI 里失败。数据层每改一刀，
 * 都需要一个**离线**、**不看代码**、**能对历史 32 局重放**的裁判。
 * 这个脚本就是那个裁判：输入 runs/*.json，输出逐条违规 + 汇总。
 *
 * 判据编号与 docs/SPEC.md 一一对应（改了 SPEC 就要改这里，反之亦然）。
 *
 * 用法：
 *   node tools/audit.mjs <dir-or-file...>        体检（默认）
 *   node tools/audit.mjs --json <dir>            机器可读
 *   node tools/audit.mjs --selftest              跑 tests/fixtures 验证判据本身
 *   node tools/audit.mjs --verbose <dir>         打印每条违规的细节
 *
 * 退出码：0 = 无违规；1 = 有违规（但脚本正常完成）；2 = 输入/脚本错误。
 */
import fs from 'node:fs';
import path from 'node:path';
import { normalizeDoc, answerability, mergeDuplicates, annotateSeqInFloor } from './lib/normalize.mjs';

// ---------- 判据 ----------

/**
 * 每条违规 = { code, at, detail }
 * code 用 SPEC 的编号，便于回溯到文档。
 */
export const CODES = {
  'R1-dedup': '同一决策点被记了多条（SPEC R1「不重」）',
  'R1-fake': '把「自动获得」当成「做了选择」（SPEC R1「不滥」）',
  'R2-complete': '必有候选的决策点候选数 < 2（SPEC R2「完备」）',
  'R2-readable': '候选/标题不可读：含替换字符或控制字符，属于编码损坏（SPEC R2）',
  'R2-moment': '同层候选数比上一次记录增长，疑似跨时刻累加而非冻结（SPEC 反例 5-E）',
  'R3-attribution': '选中项不在候选集里，或根本没有选中项（SPEC R3「归因」）',
  'R5-order': '记录顺序不是按层递增，时间线无法还原（SPEC R5）',
  'R1-empty': 'choices 为空：整局没有任何决策记录（SPEC R1）',
};

// 这些 kind 在游戏里必然是「N≥2 的选择」，候选不足就是采集失败
const MUST_HAVE_CANDIDATES = new Set(['card_reward', 'event', 'rest_site', 'ancient', 'shop']);

// 自动获得类：这些 note 说明是"到手的"，不是"选的"
const ACQUIRE_NOTE = /acquired|obtained|gained|picked up/i;

const isBrokenText = (s) =>
  typeof s === 'string' && /[\uFFFD\u0080-\u009F]/.test(s);

const identities = (opt) =>
  [opt?.id, opt?.key, opt?.title].filter((x) => typeof x === 'string' && x.length > 0);

/** 从一条 choice 推出它属于哪个决策点（用于查重与查时刻） */
// R1-dedup 的分组键：kind|floor|roomId|seqInFloor（seqInFloor 由 normalize 的
// annotateSeqInFloor 按"结果是否相同"推导，不是简单编号——否则永远判不出重复）。
const decisionKey = (c) =>
  [c?.kind ?? '?', c?.floor ?? '?', c?.roomId ?? '', c?._seq ?? 0].join('|');

// ---------- 单局审计 ----------

export function auditRun(doc, name = '?') {
  const v = [];
  const push = (code, at, detail) => v.push({ code, at, detail, file: name });

  const choices = Array.isArray(doc?.choices) ? doc.choices : [];
  const floors = Array.isArray(doc?.floors) ? doc.floors : [];

  // R1-empty：整局没有决策记录
  if (choices.length === 0) {
    push('R1-empty', 'choices', 'choices 数组为空');
  }

  // R1-dedup / R2-moment：按决策点分组
  const groups = new Map();
  for (const [i, c] of choices.entries()) {
    const k = decisionKey(c);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ i, c });
  }
  for (const [k, rows] of groups) {
    if (rows.length > 1) {
      const sizes = rows.map((r) => (r.c.options || []).length);
      const grew = sizes.some((n, idx) => idx > 0 && n > sizes[idx - 1]);
      push(
        'R1-dedup',
        `choices[${rows.map((r) => r.i).join(',')}]`,
        `决策点 ${k} 被记了 ${rows.length} 条（候选数 ${sizes.join('→')}）` +
          (grew ? '；且候选数递增，另见 R2-moment' : '')
      );
      if (grew) {
        push('R2-moment', `choices[${rows.map((r) => r.i).join(',')}]`, `候选数 ${sizes.join('→')} 递增，不是冻结的快照`);
      }
    }
  }

  for (const [i, c] of choices.entries()) {
    const opts = Array.isArray(c?.options) ? c.options : [];
    const kind = c?.kind ?? 'unknown';

    // R1-fake：候选 <= 1 且 note 表示"获得" → 这不是决策点
    if (opts.length <= 1 && ACQUIRE_NOTE.test(c?.note ?? '')) {
      push('R1-fake', `choices[${i}]`, `kind=${kind} floor=${c?.floor} note=${c?.note} 候选=${opts.length}：这是自动获得，不是选择`);
    }

    // R2-complete：必有候选的类别候选不足
    if (MUST_HAVE_CANDIDATES.has(kind) && opts.length < 2) {
      push('R2-complete', `choices[${i}]`, `kind=${kind} floor=${c?.floor} 只有 ${opts.length} 个候选`);
    }

    // R2-readable：任何候选的 id/title 不可读
    for (const [j, o] of opts.entries()) {
      for (const field of ['id', 'title']) {
        if (isBrokenText(o?.[field])) {
          push('R2-readable', `choices[${i}].options[${j}].${field}`, `编码损坏：${JSON.stringify(o[field]).slice(0, 60)}`);
        }
      }
    }
    if (isBrokenText(c?.chosenTitle)) {
      push('R2-readable', `choices[${i}].chosenTitle`, `编码损坏：${JSON.stringify(c.chosenTitle).slice(0, 60)}`);
    }

    // R3-attribution：picked 必须在候选集里（按 id / key / title 任一匹配）
    const picked = c?.picked;
    if (typeof picked === 'string' && picked.length > 0) {
      const hit = opts.some((o) => identities(o).includes(picked));
      if (!hit) {
        push('R3-attribution', `choices[${i}]`, `picked=${picked} 不在 ${opts.length} 个候选的身份里（kind=${kind}）`);
      }
    } else if (opts.length >= 2 && !c?.note) {
      // 有多个候选但既没选中项也没说明，读者无法判断"选了哪个"
      push('R3-attribution', `choices[${i}]`, `候选 ${opts.length} 个但没有 picked，也没有 note 说明`);
    }
  }

  // R5-order：floors 与 choices 的层号必须非降
  const nonMonotonic = (rows, label) => {
    let prev = -Infinity;
    for (const [i, r] of rows.entries()) {
      const f = r?.floor;
      if (typeof f !== 'number') continue;
      if (f < prev) push('R5-order', `${label}[${i}]`, `floor ${f} 出现在 ${prev} 之后`);
      prev = Math.max(prev, f);
    }
  };
  nonMonotonic(floors, 'floors');
  nonMonotonic(choices, 'choices');

  // 文档级：bossLine 等 meta 字段也要可读
  for (const field of ['bossLine', 'deckStat', 'potionStat', 'character']) {
    if (isBrokenText(doc?.meta?.[field])) {
      push('R2-readable', `meta.${field}`, `编码损坏：${JSON.stringify(doc.meta[field]).slice(0, 60)}`);
    }
  }

  return v;
}

// ---------- 批量 ----------

const readRuns = (targets) => {
  const files = [];
  for (const t of targets) {
    if (!fs.existsSync(t)) continue;
    const st = fs.statSync(t);
    if (st.isDirectory()) {
      for (const f of fs.readdirSync(t)) {
        if (f.endsWith('.json') && f !== 'latest.json') files.push(path.join(t, f));
      }
    } else if (t.endsWith('.json')) {
      files.push(t);
    }
  }
  return files.sort();
};

const summarize = (all) => {
  const byCode = {};
  for (const x of all) byCode[x.code] = (byCode[x.code] || 0) + 1;
  return byCode;
};

// ---------- 自测：验证判据本身对不对 ----------

function selftest(fixtureDir) {
  const files = readRuns([fixtureDir]);
  if (files.length === 0) {
    console.error(`没有 fixture：${fixtureDir}`);
    process.exitCode = 2;
    return;
  }
  let failed = 0;
  for (const f of files) {
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    const expect = Array.isArray(doc.__expect) ? doc.__expect : [];
    const got = [...new Set(auditRun(doc, path.basename(f)).map((x) => x.code))].sort();
    const want = [...new Set(expect)].sort();
    const ok = got.length === want.length && got.every((c, i) => c === want[i]);
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${path.basename(f)}`);
    if (!ok) {
      console.log(`      期望 ${JSON.stringify(want)}`);
      console.log(`      实际 ${JSON.stringify(got)}`);
    }
  }
  // 归一化的合并规则自测：**核心是"不许误合并"**
  const normCases = [];
  const nc = (name, ok) => normCases.push([name, !!ok]);

  const nA = { kind: 'card_reward', floor: 3, roomId: 'R1', options: [{ key: 'X#0' }, { key: 'Y#0' }, { key: 'Z#0' }], picked: 'X' };
  const nB = { kind: 'card_reward', floor: 3, roomId: 'R1', options: [{ key: 'X#0' }, { key: 'Y#0' }, { key: 'Z#0' }], picked: 'X' };
  nc('候选集完全相同 → 合并成 1 条', mergeDuplicates([nA, nB]).merged.length === 1);

  const nC = { kind: 'card_reward', floor: 3, roomId: 'R1', options: [{ key: 'X#0' }, { key: 'Y#0' }, { key: 'Z#0' }, { key: 'W#0' }], picked: 'X' };
  const m1 = mergeDuplicates([nA, nC]);
  nc('超集且结果相同 → 合并并保留信息更多的一条', m1.merged.length === 1 && m1.merged[0].options.length === 4);

  const nD = { kind: 'card_reward', floor: 3, roomId: 'R1', options: [{ key: 'X#0' }, { key: 'Y#0' }, { key: 'M#0' }], picked: 'Y' };
  const m2 = mergeDuplicates([nA, nD]);
  nc('候选集不同且结果不同 → 保留两条并标 dupSuspect', m2.merged.length === 2 && m2.merged.every((r) => r.dupSuspect));

  const e1 = { kind: 'event', floor: 5, roomId: 'EV_A', options: [{ key: 'A#0' }, { key: 'B#0' }], picked: 'A' };
  const e2 = { kind: 'event', floor: 5, roomId: 'EV_B', options: [{ key: 'A#0' }, { key: 'B#0' }], picked: 'B' };
  nc('同层不同房间的同类决策 → 不合并', mergeDuplicates([e1, e2]).merged.length === 2);
  // 反向用例（用户要求的第 2 条）：null vs 有结果，但候选集无包含关系 → 不许合并
  const n1 = { kind: 'event', floor: 7, roomId: 'EV_C', options: [{ key: 'A#0' }, { key: 'B#0' }], picked: null };
  const n2 = { kind: 'event', floor: 7, roomId: 'EV_C', options: [{ key: 'C#0' }, { key: 'D#0' }], picked: 'C' };
  const m3 = mergeDuplicates([n1, n2]);
  nc('null vs 有结果但无包含关系 → 不合并（反向用例）', m3.merged.length === 2 && m3.merged.every((r) => r.dupSuspect));

  // ---- seqInFloor 尺子用例（用户四个条件里的 1、2）----
  // 条件 2：同层同房间三次不同结果 → 三条不同序号，都不算重复
  const t3 = annotateSeqInFloor([
    { kind: 'card_reward', floor: 17, roomId: 'OROBAS', options: [{ key: 'A#0' }, { key: 'B#0' }, { key: 'C#0' }], picked: 'A' },
    { kind: 'card_reward', floor: 17, roomId: 'OROBAS', options: [{ key: 'D#0' }, { key: 'E#0' }, { key: 'F#0' }], picked: 'D' },
    { kind: 'card_reward', floor: 17, roomId: 'OROBAS', options: [{ key: 'G#0' }, { key: 'H#0' }, { key: 'I#0' }], picked: 'G' },
  ]);
  nc('同层同房间三次真实决策 → 三个序号、互不重复', new Set(t3.map((c) => c._seq)).size === 3);

  // 条件 1：dialogue 页（1 个"继续"）与真实事件页（结果相同）必须仍被判为同一次决策
  const dlg = annotateSeqInFloor([
    { kind: 'event', floor: 46, roomId: 'THE_ARCHITECT', options: [{ key: 'THE_ARCHITECT.dialogue.0' }], picked: 'THE_ARCHITECT' },
    { kind: 'event', floor: 46, roomId: 'THE_ARCHITECT', options: [{ key: 'X#0' }, { key: 'Y#0' }], picked: 'THE_ARCHITECT' },
  ]);
  nc('dialogue 页与真实页仍判为同一决策（真重复不许放过）', dlg[0]._seq === dlg[1]._seq);

  // 空结果但候选集与上一序号完全不相交 → 是另一次决策
  const nd = annotateSeqInFloor([
    { kind: 'card_reward', floor: 16, roomId: 'BOSS', options: [{ key: 'A#0' }, { key: 'B#0' }], picked: 'A' },
    { kind: 'card_reward', floor: 16, roomId: 'BOSS', options: [{ key: 'C#0' }, { key: 'D#0' }], picked: null },
  ]);
  nc('空结果但候选集完全不相交 → 视为另一次决策', nd[0]._seq !== nd[1]._seq);

  // 吸收必须留痕
  const n3 = { kind: 'event', floor: 8, roomId: 'EV_D', options: [{ key: 'A#0' }, { key: 'B#0' }], picked: null };
  const n4 = { kind: 'event', floor: 8, roomId: 'EV_D', options: [{ key: 'A#0' }], picked: 'A' };
  const m4 = mergeDuplicates([n3, n4]);
  nc('空结果被吸收时留下 mergedFrom 原始记录',
     m4.merged.length === 1 && Array.isArray(m4.merged[0].mergedFrom) && m4.merged[0].mergedFrom.length >= 1);


  for (const [n, ok] of normCases) { if (!ok) failed++; console.log((ok ? 'PASS  ' : 'FAIL  ') + '[normalize] ' + n); }

  console.log('\n' + (files.length - failed) + '/' + files.length + ' 夹具通过（另有 ' + normCases.length + ' 条归一化用例）');
  process.exitCode = failed ? 1 : 0;
}

// ---------- CLI ----------

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('--')));
// --normalize：先做保守归一（granted 抽取 + 可证明的重复合并）再评判。
// 评判对象是"交出去的那份记录"，raw 数据不被改写。
const NORMALIZE = flags.has('--normalize');
const rawArgs = argv.filter((a) => !a.startsWith('--'));
// --min-choices / --min-floors：区分「真实跑局」与「早期探测残留的空壳文件」。
// 历史目录里大量 1~2 条 choices 的残片会把汇总占比算歪。
const numFlag = (name, dflt) => {
  const hit = argv.find((a) => a.startsWith(name + '='));
  return hit ? Number(hit.slice(name.length + 1)) : dflt;
};
const MIN_CHOICES = numFlag('--min-choices', 0);
const MIN_FLOORS = numFlag('--min-floors', 0);
const targets = rawArgs.filter((a) => !a.startsWith('--min-'));

if (flags.has('--selftest')) {
  selftest(targets[0] || path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'tests', 'fixtures'));
} else {
  const files = readRuns(targets);
  if (files.length === 0) {
    console.error(`没有找到 run 文件：${targets.join(', ') || '(未给参数)'}`);
    process.exitCode = 2;
  } else {
    const all = [];
    const perFile = [];
    for (const f of files) {
      let doc;
      try {
        doc = JSON.parse(fs.readFileSync(f, 'utf8'));
      } catch (e) {
        console.error(`跳过不可解析：${f} — ${e.message}`);
        continue;
      }
      const norm = NORMALIZE ? normalizeDoc(doc) : null;
      const judged = norm ? norm.doc : doc;
      const ans = answerability(judged.choices || []);
      annotateSeqInFloor(judged.choices || []);
      const v = auditRun(judged, path.basename(f));
      all.push(...v);
      perFile.push({
        answerable: ans.answerable, decisions: ans.total,
        grants: norm ? norm.stats.grants : 0,
        mergedFrom: norm ? norm.stats.decisionsRaw - norm.stats.decisionsMerged : 0,
        file: path.basename(f),
        choices: (doc.choices || []).length,
        floors: (doc.floors || []).length,
        violations: v.length,
      });
    }

    // 分两组：真实跑局 vs 残片。只看前者才有意义。
    const isReal = (p) => p.choices >= MIN_CHOICES && p.floors >= MIN_FLOORS;
    const real = perFile.filter(isReal);
    const scraps = perFile.filter((p) => !isReal(p));
    const realNames = new Set(real.map((p) => p.file));
    const realAll = all.filter((x) => realNames.has(x.file));

    if (flags.has('--json')) {
      console.log(JSON.stringify({ files: real, excludedScraps: scraps.map((p) => p.file), summary: summarize(realAll), violations: realAll }, null, 2));
    } else {
      const ansAll = perFile.reduce((a, p) => ({ answerable: a.answerable + (p.answerable || 0), decisions: a.decisions + (p.decisions || 0) }), { answerable: 0, decisions: 0 });
      // 必须用 realAll（已排除残片），否则首行数字与下面汇总对不上（15 vs 12）
      const byCode0 = summarize(realAll);
      const rate = ansAll.decisions ? ((ansAll.answerable / ansAll.decisions) * 100).toFixed(1) : '0.0';
      console.log(`可回答率 ${rate}%（R2-moment=${byCode0['R2-moment'] || 0}，R1-dedup=${byCode0['R1-dedup'] || 0}）` +
        (NORMALIZE ? ` [已归一：抽取 granted ${perFile.reduce((a, p) => a + (p.grants || 0), 0)} 条，合并重复 ${perFile.reduce((a, p) => a + (p.mergedFrom || 0), 0)} 条]` : ' [raw]'));
      console.log('');

      console.log(`审计 ${files.length} 局\n`);
      for (const p of real.slice().sort((a, b) => b.violations - a.violations)) {
        const rate = p.choices ? ((p.violations / p.choices) * 100).toFixed(0) : '0';
        console.log(`  ${p.file}  floors=${String(p.floors).padStart(2)} choices=${String(p.choices).padStart(3)}  违规=${String(p.violations).padStart(3)} (${rate}%)`);
      }
      if (scraps.length) {
        const names = scraps.map((p) => p.file);
        console.log(`\n  （另有 ${scraps.length} 个残片文件未计入：${names.slice(0, 6).join(', ')}${names.length > 6 ? ' …' : ''}）`);
      }
      const realAll2 = realAll;
      const byCode = summarize(realAll2);
      console.log('\n按判据汇总（仅真实跑局）：');
      for (const [code, n] of Object.entries(byCode).sort((a, b) => b[1] - a[1])) {
        console.log(`  ${code.padEnd(16)} ${String(n).padStart(4)}  ${CODES[code] || ''}`);
      }
      const totalChoices = real.reduce((s, p) => s + p.choices, 0);
      console.log(`\n合计 ${realAll.length} 条违规 / ${totalChoices} 条决策记录`);

      if (flags.has('--verbose')) {
        console.log('\n明细：');
        for (const x of realAll) console.log(`  [${x.code}] ${x.file} ${x.at} — ${x.detail}`);
      }
    }
    process.exitCode = all.length ? 1 : 0;
  }
}
