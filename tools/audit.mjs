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
const decisionKey = (c) =>
  [c?.kind ?? '?', c?.floor ?? '?', c?.roomId ?? ''].join('|');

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
  console.log(`\n${files.length - failed}/${files.length} 通过`);
  process.exitCode = failed ? 1 : 0;
}

// ---------- CLI ----------

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('--')));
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
      const v = auditRun(doc, path.basename(f));
      all.push(...v);
      perFile.push({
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
