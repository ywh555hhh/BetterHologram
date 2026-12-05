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
  // 按行扫描 Text( ... )，取顶层逗号分隔的第 4 个参数
  for (const line of cardSrc.split('\n')) {
    const idx = line.indexOf('Text(');
    if (idx < 0) continue;
    // 排除 private void Text( 定义
    if (/private\s+void\s+Text\s*\(/.test(line)) continue;
    if (/DrawString/.test(line)) continue;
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
    if (Number.isFinite(num)) out.push({ size: num, line: line.trim().slice(0, 90) });
  }
  return out;
}

/** Fit 函数体 + 所有调用点 */
function fitInfo(cardSrc) {
  const def = cardSrc.match(/private\s+string\s+Fit\s*\(([^)]*)\)\s*\{([\s\S]*?)\n\s{4}\}/);
  const hardcoded = def ? [...def[2].matchAll(/fontSize\s*:\s*(\d+(?:\.\d+)?)/g)].map((x) => Number(x[1])) : [];
  const calls = [...cardSrc.matchAll(/Fit\(([^;]*?)\)\s*,\s*[A-Za-z_][\w.]*\s*,\s*([\d.]+)\s*,/g)]
    .map((x) => ({ size: Number(x[2]), snippet: x[0].slice(0, 100) }));
  // 兜底：直接抓 Fit( 调用的最后一个数字参数（同行）
  if (calls.length === 0) {
    for (const line of cardSrc.split('\n')) {
      const m = line.match(/Text\(\s*Fit\([^)]*\)[^,]*,[^,]*,[^,]*,\s*(\d+)/);
      if (m) calls.push({ size: Number(m[1]), snippet: line.trim().slice(0, 100) });
    }
  }
  // Fit(o.Title, W - … - N)
  const margin = cardSrc.match(/Fit\(\s*o\.Title\s*,\s*W\s*-\s*\(tx\s*-\s*X\)\s*-\s*(\d+)/);
  return { exists: !!def, hardcoded, calls, margin: margin ? Number(margin[1]) : null };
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

  // CB2 最小字号
  const sizes = fontSizes(sources.card);
  const min = sizes.length ? Math.min(...sizes.map((s) => s.size)) : null;
  const tooSmall = sizes.filter((s) => s.size < budget.minFontSize);
  add('CB2', min !== null && min >= budget.minFontSize,
    `最小字号 ${min}（要求 >= ${budget.minFontSize}），共 ${tooSmall.length} 处不达标`,
    { offenders: tooSmall.map((s) => `${s.size}px: ${s.line}`) });

  // CB3 截断用实际字号
  const fit = fitInfo(sources.card);
  const mismatch = fit.hardcoded.some((h) => fit.calls.some((c) => c.size !== h));
  add('CB3', fit.exists && fit.hardcoded.length === 0,
    !fit.exists ? '未找到 Fit 函数'
      : fit.hardcoded.length === 0 ? 'Fit 使用调用方字号'
        : `Fit 硬编码 fontSize ${fit.hardcoded.join('/')}；调用点字号 ${[...new Set(fit.calls.map((c) => c.size))].join('/') || '未抓到'}` +
          (mismatch ? ' → 会截错' : ''),
    { fit });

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
  cases.push(['CB2 字号改小', mutate(base, (s) => s.replace(/, 24,/, ', 9,'))]);
  cases.push(['CB3 保留硬编码', base]); // 当前实现本身就该触发
  cases.push(['CB4 注入 0 兜底', { ...base, zeroFallbacks: [{ file: 'x', line: 1, text: 'gold = gold ?? 0' }] }]);
  cases.push(['CB5 去掉行数上限', { ...base, rowBounds: { ...base.rowBounds, maxRows: false } }]);
  cases.push(['CB6 余量不足', mutate(base, (s) => s.replace(/\(tx - X\) - 210/, '(tx - X) - 20'))]);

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
    }
    console.log(`\n强制项 ${gating.length}，违规 ${bad.length}${strict ? '（--strict 模式）' : ''}`);
  }
  process.exitCode = bad.length ? 1 : 0;
}

main();
