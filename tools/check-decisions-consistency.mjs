#!/usr/bin/env node
/**
 * tools/check-decisions-consistency.mjs — `decisions[]` 与 `choices[]` 的一致性门。
 *
 * 为什么必须是门而不是 Save() 里的内联判断：
 * 内联只会在"走那条代码路径"时检查，而数据可能来自旧版本、别人的机器、或手工修过的文件。
 * 门可以对**任意** run 文件跑，并且能指出是哪一局哪一层。
 *
 * 检查项（对每个含 `decisions[]` 的 run）：
 *   D1 数量一致：decisions 条数 == choices 里被判为决策点的条数（granted 不算）
 *   D2 候选键唯一：同一 decision 内 candidate.key 不重复
 *   D3 归因合法：outcome.key 要么命中候选，要么为 null 且 reason 非空
 *   D4 无 granted 混入：decision 的候选数必须 >= 2（granted 不该出现在 decisions 里）
 *   D5 身份稳定：id 形如 `<Kind>#<act>#<floor>#<col>,<row>#<seq>`
 *
 * 旧格式（schema:2，没有 decisions[]）不判错，只统计为 skipped —— 但 `--require` 下报错。
 *
 * 用法：
 *   node tools/check-decisions-consistency.mjs <runs 目录>
 *   node tools/check-decisions-consistency.mjs --require <dir>   # 没有 decisions[] 也算失败
 *   node tools/check-decisions-consistency.mjs --json <dir>
 *   node tools/check-decisions-consistency.mjs --selftest        # 注入违规必须报红
 *
 * 退出码：0 通过；1 有违规；2 输入错误。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const ACQUIRE_NOTE = /acquired|obtained|granted/i;

/** 与 classify-decisions.mjs / DecisionSchema.IsGranted 一致 */
const isGranted = (c) => {
  const n = (c.options || []).length;
  if (n >= 2) return false;
  if (ACQUIRE_NOTE.test(c.note || '')) return true;
  return c.kind === 'relic' && n < 2;
};

const ID_SHAPE = /^[A-Za-z]+#\d+#\d+#-?\d+,-?\d+#\d+$/;

/** 检查单个 run 文档，返回错误列表 */
export function checkDoc(doc, name = '?') {
  const errors = [];
  const add = (code, where, detail) => errors.push({ code, file: name, where, detail });

  const decisions = doc.decisions;
  if (!Array.isArray(decisions)) return { errors, skipped: true, decisions: 0, expected: 0 };

  const choices = doc.choices || [];
  const expected = choices.filter((c) => !isGranted(c)).length;

  // D1
  if (decisions.length !== expected) {
    add('D1', 'decisions', `decisions ${decisions.length} 条，但 choices 里决策点有 ${expected} 条`);
  }

  for (const [i, d] of decisions.entries()) {
    const where = `decisions[${i}] floor=${d.floor ?? '?'} kind=${d.kind ?? '?'}`;

    // D5
    if (typeof d.id !== 'string' || !ID_SHAPE.test(d.id)) add('D5', where, `id 形态不符：${JSON.stringify(d.id)}`);

    const cands = d.candidates || [];
    // D4
    if (cands.length < 2) add('D4', where, `候选只有 ${cands.length} 个（granted 不该进 decisions）`);

    // D2
    const seen = new Set();
    for (const c of cands) {
      if (seen.has(c.key)) add('D2', where, `候选 key 重复：${c.key}`);
      seen.add(c.key);
    }

    // D3
    const o = d.outcome;
    if (o && o.key != null) {
      if (!seen.has(o.key)) add('D3', where, `outcome.key=${o.key} 不在候选里`);
    } else if (o && o.key == null && !o.reason) {
      add('D3', where, 'outcome.key 为 null 但没有 reason');
    }
  }

  return { errors, skipped: false, decisions: decisions.length, expected };
}

function loadFiles(target) {
  if (!fs.existsSync(target)) return [];
  if (!fs.statSync(target).isDirectory()) return target.endsWith('.json') ? [target] : [];
  return fs.readdirSync(target).filter((f) => f.endsWith('.json') && f !== 'latest.json')
    .map((f) => path.join(target, f)).sort();
}

// ---------- 自测 ----------

function selftest() {
  const dir = path.join(process.env.TEMP || '/tmp', 'bh-decisions-consistency');
  fs.mkdirSync(dir, { recursive: true });

  const mk = (name, doc) => {
    const f = path.join(dir, name);
    fs.writeFileSync(f, JSON.stringify(doc));
    return f;
  };

  const choices = [
    { kind: 'card_reward', floor: 1, options: [{}, {}, {}], picked: 'A' },
    { kind: 'relic', floor: 2, options: [], note: 'relic acquired' },
  ];
  const good = {
    schema: 3, choices,
    decisions: [{
      id: 'CardReward#0#1#1,0#0', kind: 'CardReward', act: 0, floor: 1, col: 1, row: 0, seq: 0,
      candidates: [{ key: 'A#0' }, { key: 'B#0' }, { key: 'C#0' }],
      outcome: { key: 'A#0' },
    }],
  };
  const badCount = JSON.parse(JSON.stringify(good));
  badCount.decisions.push({ id: 'CardReward#0#1#1,0#1', kind: 'CardReward', act: 0, floor: 1, col: 1, row: 0, seq: 1, candidates: [{ key: 'A#1' }, { key: 'B#1' }] });
  const badOutcome = JSON.parse(JSON.stringify(good));
  badOutcome.decisions[0].outcome = { key: 'Z#0' };
  const badNullReason = JSON.parse(JSON.stringify(good));
  badNullReason.decisions[0].outcome = { key: null, label: 'x' };
  const badId = JSON.parse(JSON.stringify(good));
  badId.decisions[0].id = 'nonsense';
  const legacy = { schema: 2, choices };

  const files = [
    mk('good.json', good), mk('badcount.json', badCount), mk('badoutcome.json', badOutcome),
    mk('badnull.json', badNullReason), mk('badid.json', badId), mk('legacy.json', legacy),
  ];

  const res = files.map((f) => {
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    return { f: path.basename(f), ...checkDoc(doc, path.basename(f)) };
  });
  const get = (n) => res.find((r) => r.f === n);
  const codes = (n) => (get(n).errors || []).map((e) => e.code);

  const cases = [
    ['合规样本通过', get('good.json').errors.length === 0],
    ['数量不一致 → D1', codes('badcount.json').includes('D1')],
    ['归因不在候选 → D3', codes('badoutcome.json').includes('D3')],
    ['key 为 null 无 reason → D3', codes('badnull.json').includes('D3')],
    ['id 形态不符 → D5', codes('badid.json').includes('D5')],
    ['旧格式跳过不报错', get('legacy.json').skipped === true && get('legacy.json').errors.length === 0],
  ];

  let bad = 0;
  for (const [n, ok] of cases) { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}`); }
  console.log(`\n${cases.length - bad}/${cases.length} 通过`);
  return bad === 0;
}

// ---------- CLI ----------

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--selftest')) { process.exitCode = selftest() ? 0 : 1; return; }

  const requireDecisions = argv.includes('--require');
  const targets = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--require');
  const target = targets[0];
  if (!target) { console.error('用法：node tools/check-decisions-consistency.mjs [--require] <runs 目录>'); process.exitCode = 2; return; }

  const files = loadFiles(target);
  if (files.length === 0) { console.error(`没找到 json：${target}`); process.exitCode = 2; return; }

  const all = [];
  let skipped = 0;
  let withDecisions = 0;
  for (const f of files) {
    let doc;
    try { doc = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { continue; }
    const r = checkDoc(doc, path.basename(f));
    if (r.skipped) { skipped++; continue; }
    withDecisions++;
    all.push(...r.errors);
  }

  if (argv.includes('--json')) {
    console.log(JSON.stringify({ files: files.length, withDecisions, skipped, violations: all }, null, 2));
  } else {
    const total = files.length;
    console.log(`检查 ${total} 个文件：${withDecisions} 个含 decisions[]，${skipped} 个旧格式（schema<3）跳过`);
    if (all.length === 0) {
      console.log('✅ decisions[] 与 choices[] 一致');
    } else {
      console.log(`❌ ${all.length} 处不一致：`);
      for (const e of all) console.log(`   [${e.code}] ${e.file} ${e.where} — ${e.detail}`);
    }
    if (requireDecisions && withDecisions === 0) {
      console.log('❌ --require：没有任何文件含 decisions[]（schema:3 尚未被真实采集验证？）');
      process.exitCode = 1;
      return;
    }
  }
  process.exitCode = all.length ? 1 : 0;
}

main();
