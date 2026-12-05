#!/usr/bin/env node
/**
 * tools/check-all.mjs — 一条命令跑完所有检查器。
 *
 * 为什么需要它：三个检查器各自能跑，但没人会记得跑三个；忘跑的那个就是下次回归的缺口。
 * 这条命令任一红 → 整体 exit 1，并在最后一行指名是哪个红的。
 *
 * 用法：
 *   node tools/check-all.mjs                # 3 道门
 *   node tools/check-all.mjs --full         # 5 道门（额外跑两个检查器的自测）
 *   node tools/check-all.mjs --json
 *   node tools/check-all.mjs --audit-dir <dir>   # 换掉 audit 的夹具目录（用于验证它会变红）
 *
 * 门（gate）与观察项（info）的区别：
 *   gate 失败 → exit 1；info 只打印，不影响退出码。真实跑局现在必然有违规（DATA-AUDIT），
 *   所以它只能是 info，不能当成回归门。
 *
 * 退出码：0 = 全绿；1 = 有 gate 失败；2 = 用法错误。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(HERE, '..');

const argv = process.argv.slice(2);
const asJson = argv.includes('--json');
const full = argv.includes('--full');
const dirArg = argv.indexOf('--audit-dir');
const auditDir = dirArg >= 0 ? argv[dirArg + 1] : 'tests/fixtures';

const node = process.execPath;
const run = (args, opts = {}) =>
  spawnSync(node, args, { cwd: ROOT, encoding: 'utf8', timeout: 300_000, ...opts });

// 可用 BH_RUNS_DIR 覆盖：既方便验证"数据集变更"分支，也为将来把固定样本放进 tests/fixtures/runs 做准备。
const RUNS_DIR = process.env.BH_RUNS_DIR
  || path.join(process.env.APPDATA || '', 'SlayTheSpire2', 'BetterHologram', 'runs');

const steps = [
  { id: 'audit', gate: true, desc: '数据层判据（SPEC R1/R2/R3/R5）', args: ['tools/audit.mjs', '--selftest', auditDir] },
  { id: 'viewer-schema', gate: true, desc: 'viewer 字段 ⊆ schema', args: ['tools/check-viewer-schema.mjs'] },
  { id: 'card-budget', gate: true, desc: '分享卡排版预算', args: ['tools/check-card-budget.mjs'] },
  { id: 'doc-metrics', gate: true, desc: '文档里的命中率必须带 R2-moment', args: ['tools/check-doc-metrics.mjs'] },
  { id: 'classify', gate: true, desc: '决策点 vs granted 分类判据（SPEC §5）', args: ['tools/classify-decisions.mjs', '--selftest'] },
  { id: 'decision-invariants', gate: true, desc: 'Decision 聚合根三条不变量（需先 build）', args: ['tools/test-decision-invariants.mjs'], selfTesting: true },
  { id: 'chosenkey-selftest', gate: true, desc: '归因判据自测（注入违规必须报红）', args: ['tools/analyze-chosenkey.mjs', '--selftest'] },
];

if (full) {
  steps.push(
    { id: 'viewer-schema-selftest', gate: true, desc: '检查器自测：注入坏字段必须被抓到', args: ['tools/check-viewer-schema.mjs', '--selftest'] },
    { id: 'card-budget-selftest', gate: true, desc: '检查器自测：注入违规必须被抓到', args: ['tools/check-card-budget.mjs', '--selftest'] },
    { id: 'decisions-consistency-selftest', gate: true, desc: '一致性判据自测：注入违规必须被抓到', args: ['tools/check-decisions-consistency.mjs', '--selftest'] },
  );
}

// 回归门：viewer 归因（需要真实跑局数据，无数据则整条跳过并在输出里说明）。
// 断言两件事（用户约束 ①②）：改后命中数不低于基线；无信号源条数不被减少（减少=在猜）。
if (fs.existsSync(RUNS_DIR)) {
  steps.push({
    id: 'chosenkey-gate', gate: true, desc: 'viewer 归因回归（命中不倒退 / 无信号源不减少）',
    args: ['tools/analyze-chosenkey.mjs', '--gate', RUNS_DIR],
  });
} else {
  steps.push({ id: 'chosenkey-gate', gate: false, desc: 'viewer 归因回归（无跑局数据，跳过）', args: [], skip: true });
}

// 一致性门：decisions[] 与 choices[] 必须一致（对任意 run 文件可跑）。
// 旧格式（schema<3）会被跳过并计数，所以这条门在当前数据上也是绿的——
// 一旦实机采到 schema:3 数据，它就开始真正校验。
if (fs.existsSync(RUNS_DIR)) {
  steps.push({
    id: 'decisions-consistency', gate: true, desc: 'decisions[] 与 choices[] 一致',
    args: ['tools/check-decisions-consistency.mjs', RUNS_DIR],
  });
}

// 观察项：真实跑局。现在必然有违规（见 docs/DATA-AUDIT.md），只作信息
if (fs.existsSync(RUNS_DIR)) {
  steps.push({
    id: 'audit-runs', gate: false, desc: '真实跑局体检·归一后（信息项，不设门）',
    args: ['tools/audit.mjs', '--normalize', '--min-floors=20', RUNS_DIR],
  });
}

const results = [];
for (const st of steps) {
  if (st.skip) { results.push({ ...st, code: 0, skip: true, tail: [] }); continue; }
  if (!fs.existsSync(path.join(ROOT, st.args[0]))) {
    results.push({ ...st, code: 2, note: `缺少脚本 ${st.args[0]}`, tail: [] });
    continue;
  }
  const r = run(st.args);
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
  // exit 3 = 数据集已变更（用户又玩了一局 / 换了过滤条件）。
  // 这不是"我改坏了"，处置完全不同：它必须显示 SKIP 而不是红，否则门会被关掉。
  if (r.status === 3) {
    results.push({ ...st, code: 0, skip: true, skipReason: '数据集已变更，基线需重录', tail: out.split(/\r?\n/).slice(-4) });
    continue;
  }
  const lines = out.split(/\r?\n/);
  results.push({ ...st, code: r.status ?? 2, tail: lines.slice(-6), firstLines: lines.slice(0, 6) });
}

// 硬规矩（tools/README.md）：没有 --selftest 的检查器不许进 check-all。
// 例外：本身就是测试的脚本用 selfTesting 标记。这里做静态校验，不靠自觉。
const selftestViolations = [];
for (const st of steps) {
  if (!st.gate || st.selfTesting) continue;
  const src = fs.readFileSync(path.join(ROOT, st.args[0]), 'utf8');
  if (!src.includes("'--selftest'") && !src.includes('"--selftest"')) {
    selftestViolations.push(st.id);
  }
}

const gates = results.filter((r) => r.gate);
const passed = gates.filter((r) => r.code === 0).length;
const failed = gates.filter((r) => r.code !== 0);

if (asJson) {
  console.log(JSON.stringify({
    passed, total: gates.length,
    failed: failed.map((f) => f.id),
    results: results.map((r) => ({ id: r.id, gate: r.gate, code: r.code, desc: r.desc })),
  }, null, 2));
} else {
  for (const r of results) {
    const tag = r.skip ? 'SKIP' : (r.code === 0 ? 'PASS' : (r.gate ? 'FAIL' : 'INFO'));
    const suffix = r.skip && r.skipReason ? `（SKIP：${r.skipReason}）` : (r.gate ? '' : '（不设门）');
    console.log(`${tag.padEnd(4)} ${r.id.padEnd(20)} ${r.desc}${suffix}`);
    if (r.code !== 0) {
      for (const line of r.tail) if (line.trim()) console.log(`       ${line.trim().slice(0, 160)}`);
    }
  }
  console.log('');
  if (failed.length === 0) {
    console.log(`${passed}/${gates.length} 绿 ✅`);
  } else {
    console.log(`${passed}/${gates.length} 绿 ❌ — 红：${failed.map((f) => `${f.id}(rc=${f.code})`).join(', ')}`);
  }
}

if (selftestViolations.length) {
  console.error(`\n违反 tools/README.md 硬规矩：以下 gate 没有 --selftest：${selftestViolations.join(', ')}`);
}
process.exitCode = (failed.length || selftestViolations.length) ? 1 : 0;
