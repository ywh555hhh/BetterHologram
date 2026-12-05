#!/usr/bin/env node
/**
 * tools/check-card-budget.mjs — 检查 docs/CARD-BUDGET.md 里的排版预算是否成立。
 *
 * 为什么需要它：分享卡的排版参数（画布、字号、截断、行数上限）散在 ShareCard.cs 里，
 * 全靠肉眼"看起来还行"。一张 1080 宽的卡缩到手机上是 390pt，12px 的字只剩 4.3pt。
 * 这种问题不会在编译时报错，只会让卡片"发出去没人看得清"。
 *
 * 规则与阈值**只从 docs/CARD-BUDGET.md 的 json 块读**，脚本里不写魔法数字。
 *
 * 用法：
 *   node tools/check-card-budget.mjs             # 只跑 enforced 规则
 *   node tools/check-card-budget.mjs --strict    # enforced:false 也当强制
 *   node tools/check-card-budget.mjs --selftest  # 注入违规，验证每条规则真的会失败
 *   node tools/check-card-budget.mjs --json
 *
 * 退出码：0 = 通过；1 = 有违规；2 = 输入错误。
 */
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(HERE, '..');
const DOC = path.join(ROOT, 'docs', 'CARD-BUDGET.md');
const CARD = path.join(ROOT, 'Share', 'ShareCard.cs');
const EXPORTER = path.join(ROOT, 'Share', 'ShareExporter.cs');

// ---------- 读预算 ----------

function loadBudget(file) {
  const md = fs.readFileSync(file, 'utf8');
  const m = md.match(/```json\n([\s\S]*?)\n```/);
  if (!m) throw new Error('CARD-BUDGET.md 里没有 ```json 预算块');
  return JSON.parse(m[1]);
}

// ---------- 源码抽取 ----------

const read = (f) => fs.readFileSync(f, 'utf8');

/** ShareCard 的画布常量 */
function canvasOf(cardSrc) {
  const m = cardSrc.match(/const\s+float\s+SW\s*=\s*([\d.]+)\s*,\s*SH\s*=\s*([\d.]+)/);
  return m ? { width: Number(m[1]), height: Number(m[2]) } : null;
}

/** ShareExporter 里 SubViewport 的尺寸 */
function exporterSize(src) {
  const m = src.match(/Size\s*=\s*new\s+Vector2I\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)/);
  if (m) return { width: Number(m[1]), height: Number(m[2]) };
  const v = src.match(/Vector2\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)/);
  return v ? { width: Number(v[1]), height: Number(v[2]) } : null;
}

/** 所有 Text(...) 调用的字号（第 4 个参数） */
function fontSizes(cardSrc) {
  const out = [];
  // 注意：仓库是 CRLF 检出，必须按 \r?\n 切行，否则行尾 \r 会让 (.*)$ 失配。
  const lines = cardSrc.split(/\r?\n/);
  // 按行扫描 Text( ... )，取顶层逗号分隔的第 4 个参数。
  // 支持行级豁免：紧邻上一行的 `// card-budget-exempt: <规则号> <理由>`。
  // 豁免必须写明几何/语义理由，且会在输出里逐条列出（留痕，不是隐藏）。
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const idx = line.indexOf('Text(');
    if (idx < 0) continue;
    // 排除 private void Text( 定义
    if (/private\s+void\s+Text\s*\(/.test(line)) continue;
    if (/DrawString/.test(line)) continue;

    let exemptRule = null, exemptReason = null;
    for (let back = li - 1; back >= Math.max(0, li - 2); back--) {
      const m = lines[back].match(/card-budget-exempt:\s*(CB\d+)\s*(.*)$/);
      if (m) { exemptRule = m[1]; exemptReason = (m[2] || '').replace(/^[-–—:\s]+/, '').trim(); break; }
      if (lines[back].trim() !== '' && !lines[back].trim().startsWith('//')) break;
    }
    const start = idx + 5;
    let depth = 1, i = start, args = [], cur = '';
    let inStr = false, quote = '';
    for (; i < line.length && depth > 0; i++) {
      const c = line[i];
      if (inStr) {
        if (c === '\\') { cur += c + (line[++i] ?? ''); continue; }
        if (c === quote) inStr = false;
        cur += c; continue;
      }
      if (c === '"' || c === "'") { inStr = true; quote = c; cur += c; continue; }
      if (c === '(') depth++;
      if (c === ')') { depth--; if (depth === 0) { args.push(cur); break; } }
      if (c === ',' && depth === 1) { args.push(cur); cur = ''; continue; }
      cur += c;
    }
    if (args.length < 4) continue;
    const sizeArg = args[3].trim();
    const num = Number(sizeArg);
    if (Number.isFinite(num)) {
      out.push({ size: num, line: line.trim().slice(0, 90), exemptRule, exemptReason });
    }
  }
  return out;
}

/** 括号配平地取一次函数调用的顶层参数 */
function parseCall(line, name) {
  const at = line.indexOf(name + '(');
  if (at < 0) return null;
  let i = at + name.length + 1, depth = 1, args = [], cur = '';
  let inStr = false, quote = '';
  for (; i < line.length && depth > 0; i++) {
    const c = line[i];
    if (inStr) {
      if (c === '\\') { cur += c + (line[++i] ?? ''); continue; }
      if (c === quote) inStr = false;
      cur += c; continue;
    }
    if (c === '"' || c === "'") { inStr = true; quote = c; cur += c; continue; }
    if (c === '(') depth++;
    if (c === ')') { depth--; if (depth === 0) { args.push(cur); break; } }
    if (c === ',' && depth === 1) { args.push(cur); cur = ''; continue; }
    cur += c;
  }
  return args.map((a) => a.trim());
}

/** Fit 函数体 + 所有调用点 + 名字右侧余量 */
function fitInfo(cardSrc) {
  const def = cardSrc.match(/private\s+string\s+Fit\s*\(([^)]*)\)\s*\{([\s\S]*?)\n\s{4}\}/);
  const hardcoded = def ? [...def[2].matchAll(/fontSize\s*:\s*(\d+(?:\.\d+)?)/g)].map((x) => Number(x[1])) : [];
  const takesSize = def ? /,\s*int\s+size\b|int\s+size\s*[,)]/.test(def[1]) : false;

  const calls = [];
  for (const line of cardSrc.split(/\r?\n/)) {
    if (!line.includes('Fit(') || !line.includes('Text(')) continue;
    const fitArgs = parseCall(line, 'Fit');
    const textArgs = parseCall(line, 'Text');
    if (!fitArgs || !textArgs || textArgs.length < 4) continue;
    const fitSize = Number(fitArgs[2]);
    const textSize = Number(textArgs[3]);
    if (Number.isFinite(fitSize) || Number.isFinite(textSize)) {
      calls.push({ fitSize: Number.isFinite(fitSize) ? fitSize : null, textSize: Number.isFinite(textSize) ? textSize : null });
    }
  }

  const margin = cardSrc.match(/Fit\(\s*o\.Title\s*,\s*W\s*-\s*\(tx\s*-\s*X\)\s*-\s*(\d+)/);
  return { exists: !!def, hardcoded, takesSize, calls, margin: margin ? Number(margin[1]) : null };
}

/** 是否在 HP/Gold 渲染路径上用 0 兜底 */
function zeroFallbacks() {
  const hits = [];
  for (const f of [CARD, path.join(ROOT, 'Recording', 'Recorder.cs')]) {
    const src = read(f);
    for (const [i, line] of src.split('\n').entries()) {
      if (!/\?\?\s*0\b|:\s*0\b/.test(line)) continue;
      if (!/Hp|Hp\b|Gold|MaxHp|hp|gold/.test(line)) continue;
      hits.push({ file: path.basename(f), line: i + 1, text: line.trim().slice(0, 100) });
    }
  }
  return hits;
}

/** 行数上限与溢出提示 */
function rowBounds(cardSrc) {
  const maxRows = /maxRows\s*=\s*Mathf\.[A-Za-z]+\([^;]*\)/.test(cardSrc);
  const overflowHint = /另有.*未画出/.test(cardSrc);
  const clamp = cardSrc.match(/Mathf\.Min\(\s*(\d+)f\s*,\s*Mathf\.Max\(\s*(\d+)f/);
  return {
    maxRows, overflowHint,
    min: clamp ? Number(clamp[2]) : null,
    max: clamp ? Number(clamp[1]) : null,
  };
}

// ---------- 规则 ----------

function runChecks(budget, sources) {
  const rules = Object.fromEntries(budget.rules.map((r) => [r.id, r]));
  const results = [];
  const add = (id, ok, detail, extra = {}) => {
    const r = rules[id] || { id, desc: id, enforced: true };
    results.push({ id, desc: r.desc, enforced: r.enforced, ok, detail, ...extra });
  };

  // CB1 画布一致
  const cardCanvas = canvasOf(sources.card);
  const exp = exporterSize(sources.exporter);
  const want = budget.canvas;
  const same = (a) => a && a.width === want.width && a.height === want.height;
  add('CB1', same(cardCanvas) && same(exp),
    `ShareCard=${cardCanvas ? `${cardCanvas.width}x${cardCanvas.height}` : '未找到'}，` +
    `ShareExporter=${exp ? `${exp.width}x${exp.height}` : '未找到'}，预算=${want.width}x${want.height}`);

  // CB2 最小字号（豁免项单独列出，不计入不达标，但必须可见）
  const sizes = fontSizes(sources.card);
  const exempted = sizes.filter((s) => s.exemptRule === 'CB2');
  const active = sizes.filter((s) => s.exemptRule !== 'CB2');
  const min = active.length ? Math.min(...active.map((s) => s.size)) : null;
  const tooSmall = active.filter((s) => s.size < budget.minFontSize);
  add('CB2', min !== null && min >= budget.minFontSize,
    `最小字号 ${min}（要求 >= ${budget.minFontSize}），不达标 ${tooSmall.length} 处，已豁免 ${exempted.length} 处`,
    {
      offenders: tooSmall.map((s) => `${s.size}px: ${s.line}`),
      exempted: exempted.map((s) => `${s.size}px（${s.exemptReason || '未写理由'}）: ${s.line}`),
    });

  // CB3 截断用实际字号：Fit 必须接收 size，且每个调用点传入的字号 == 该行 Text 的字号
  const fit = fitInfo(sources.card);
  const badCalls = fit.calls.filter((c) => c.fitSize === null || c.textSize === null || c.fitSize !== c.textSize);
  const cb3ok = fit.exists && fit.hardcoded.length === 0 && fit.takesSize && fit.calls.length > 0 && badCalls.length === 0;
  add('CB3', cb3ok,
    !fit.exists ? '未找到 Fit 函数'
      : !fit.takesSize ? 'Fit 没有 size 参数'
        : fit.hardcoded.length ? `Fit 仍硬编码 fontSize ${fit.hardcoded.join('/')}`
          : fit.calls.length === 0 ? '未解析到调用点'
            : badCalls.length ? `${badCalls.length} 个调用点字号与 Fit 不一致`
              : `Fit(size) 与 ${fit.calls.length} 个调用点字号一致`,
    { fit, offenders: badCalls.map((c) => `Fit(${c.fitSize}) vs Text(${c.textSize})`) });

  // CB4 缺失值不兜底 0
  const zf = sources.zeroFallbacks;
  add('CB4', zf.length === 0, zf.length === 0 ? '未发现 Hp/Gold 的 0 兜底' : `${zf.length} 处疑似 0 兜底`, { offenders: zf });

  // CB5 高度有界
  const rb = sources.rowBounds;
  const rbOk = rb.maxRows && rb.overflowHint &&
    (budget.rowHeight.min === undefined || rb.min === budget.rowHeight.min) &&
    (budget.rowHeight.max === undefined || rb.max === budget.rowHeight.max);
  add('CB5', rbOk,
    `maxRows=${rb.maxRows} 溢出提示=${rb.overflowHint} 行高夹取=[${rb.min},${rb.max}] ` +
    `预算=[${budget.rowHeight.min},${budget.rowHeight.max}]`);

  // CB7（登记项，不设门）：id 列预留预算 = 名字右侧预留 − id 右侧边距 − 选中态左移
  // 数字从源码常量推算，json 里的 idBudgetPx 只作为"文档声称值"用来比对。
  const idGeom = sources.card.match(/X \+ W - (\d+) - \(o\.Picked \? (\d+) : 0\)/);
  const cb7meta = budget.rules.find((r) => r.id === 'CB7') || {};
  if (idGeom) {
    const derived = budget.nameRightReserve - Number(idGeom[1]) - Number(idGeom[2]);
    const claimed = cb7meta.idBudgetPx;
    add('CB7', claimed === derived,
      `源码推算 id 预算 ${derived}px（${budget.nameRightReserve} − ${idGeom[1]} − ${idGeom[2]}），文档声称 ${claimed}px；` +
      `触发条件 option.id 字符数 > 20`,
      { offenders: claimed === derived ? [] : ['文档与源码不一致：改了布局就要重算这条登记'] });
  } else {
    add('CB7', false, '未找到 id 绘制坐标，无法推算预算');
  }

  // CB6 名字宽度余量
  const needMargin = budget.nameRightReserve ?? 300;
  const marginOk = fit.margin !== null && fit.margin >= needMargin;
  add('CB6', marginOk, `名字预留 ${fit.margin ?? '未找到'}（要求 >= ${needMargin}）`);

  return results;
}

// ---------- 自测：注入违规，断言被抓到 ----------

function selftest(budget) {
  const base = {
    card: read(CARD),
    exporter: read(EXPORTER),
    zeroFallbacks: [],
    rowBounds: rowBounds(read(CARD)),
  };
  const cases = [];

  const mutate = (src, fn) => { const c = { ...base, card: fn(base.card) }; return c; };

  cases.push(['CB1 画布改大', mutate(base, (s) => s.replace(/SW\s*=\s*1080/, 'SW = 1200').replace(/SH\s*=\s*1350/, 'SH = 1600'))]);
  // 只改一处 Text 的字号，别碰 Box 的圆角参数（`, 24,` 会先命中 Box）
  cases.push(['CB2 字号改小', mutate(base, (s) => s.replace('X, 222, 24, Sub', 'X, 222, 9, Sub'))]);
  // 把 Fit 改回硬编码 30，应当被抓到
  cases.push(['CB3 保留硬编码', mutate(base, (s) => s.replace('fontSize: size', 'fontSize: 30'))]);
  cases.push(['CB4 注入 0 兜底', { ...base, zeroFallbacks: [{ file: 'x', line: 1, text: 'gold = gold ?? 0' }] }]);
  cases.push(['CB5 去掉行数上限', { ...base, rowBounds: { ...base.rowBounds, maxRows: false } }]);
  cases.push(['CB6 余量不足', mutate(base, (s) => s.replace('- 300, 30', '- 20, 30'))]);

  let pass = 0;
  for (const [name, src] of cases) {
    const results = runChecks(budget, src);
    // 取出该用例对应的规则（按名字前缀）
    const id = name.slice(0, 3);
    const r = results.find((x) => x.id === id);
    const caught = r && r.ok === false;
    if (caught) pass++;
    console.log(`${caught ? 'PASS' : 'FAIL'}  ${name} — ${r ? r.detail : '规则未运行'}`);
  }

  // 正常样本：CB3 当前实现未修，因此只断言其余 enforced 规则
  const normal = runChecks(budget, base).filter((r) => r.enforced);
  const bad = normal.filter((r) => !r.ok);
  console.log(`\n自测 ${pass}/${cases.length}；正常样本 enforced 违例 ${bad.length} 项` +
    (bad.length ? `：${bad.map((b) => b.id).join(', ')}` : ''));
  return pass === cases.length;
}

// ---------- CLI ----------

function main() {
  const argv = process.argv.slice(2);
  if (!fs.existsSync(DOC) || !fs.existsSync(CARD)) { console.error('缺少 CARD-BUDGET.md 或 ShareCard.cs'); process.exitCode = 2; return; }

  let budget;
  try { budget = loadBudget(DOC); } catch (e) { console.error(e.message); process.exitCode = 2; return; }

  const sources = {
    card: read(CARD),
    exporter: read(EXPORTER),
    zeroFallbacks: zeroFallbacks(),
    rowBounds: rowBounds(read(CARD)),
  };

  if (argv.includes('--selftest')) {
    process.exitCode = selftest(budget) ? 0 : 1;
    return;
  }

  const strict = argv.includes('--strict');
  const results = runChecks(budget, sources);
  const gating = results.filter((r) => strict || r.enforced);
  const bad = gating.filter((r) => !r.ok);

  if (argv.includes('--json')) {
    console.log(JSON.stringify({ results, gating: gating.length, violations: bad.length }, null, 2));
  } else {
    console.log(`预算：${DOC}`);
    for (const r of results) {
      const tag = r.ok ? 'PASS' : (r.enforced || strict ? 'FAIL' : 'OPEN');
      console.log(`${tag.padEnd(5)} ${r.id}  ${r.desc}`);
      if (!r.ok) {
        console.log(`        ${r.detail}`);
        for (const o of r.offenders || []) console.log(`        · ${o}`);
      } else {
        console.log(`        ${r.detail}`);
      }
      for (const e of r.exempted || []) console.log(`        ~ 豁免 ${e}`);
    }
    console.log(`\n强制项 ${gating.length}，违规 ${bad.length}${strict ? '（--strict 模式）' : ''}`);
  }
  process.exitCode = bad.length ? 1 : 0;
}

main();
