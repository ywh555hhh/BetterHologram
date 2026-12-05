#!/usr/bin/env node
/**
 * tools/check-viewer-schema.mjs — viewer.html 读的字段必须 ⊆ docs/SNAPSHOT-SCHEMA.md
 *
 * 为什么需要它：runs/*.json 有三个消费者（RunSnapshot.Parse / ProjectSnapshot / viewer.html），
 * 而 viewer.html 是唯一**不经过 C# 校验**的那个。schema 改了、viewer 没改，不会有任何东西报错，
 * 只会静默画出空白。这个脚本把「schema 是契约」变成一条会失败的命令。
 *
 * 用法：
 *   node tools/check-viewer-schema.mjs              # 检查，exit 0/1
 *   node tools/check-viewer-schema.mjs --verbose    # 另列 viewer 未使用的 schema 字段（反向报告）
 *   node tools/check-viewer-schema.mjs --json
 *   node tools/check-viewer-schema.mjs --selftest   # 验证「注入坏字段一定被抓到」
 *
 * 退出码：0 = 通过；1 = viewer 读到 schema 没有的字段 / 自测失败；2 = 输入错误。
 *
 * 实现策略（刻意保守：宁可漏报，不可误报）：
 *   - **按函数切块**，每块独立解析别名绑定。跨函数同名变量（`f` 既是 floor 又是 File 对象）
 *     不会串味——这是第一版误报 9 处的根因。
 *   - 同一块内一个名字绑到两个不同 schema 对象 → 判为歧义，跳过并计入 ambiguous。
 *   - 只跟踪显式绑定：`const x = run.meta` / `const x = (run.map || [])…` / `x.filter(y => …)`
 *     / 函数参数按本文件既有命名约定（f/floor/c/s/n）。
 *   - `p` 刻意不绑定：它既是 potions 回调参数，也是 drawShare 的分享载荷。
 *   - 动态索引 `obj[k]` 不在检查范围（本文件没有这种写法）。
 */
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(HERE, '..');
const SCHEMA = path.join(ROOT, 'docs', 'SNAPSHOT-SCHEMA.md');
const VIEWER = path.join(ROOT, 'viewer.html');

// ---------- 1. 从 markdown 表格读 schema ----------

const SECTION_KEYS = [
  [/^##\s*1\.\s*顶层/, 'top'],
  [/^##\s*2\.\s*`meta`/, 'meta'],
  [/^##\s*3\.\s*`map\[\]`/, 'map'],
  [/^##\s*4\.\s*`floors\[\]`/, 'floors'],
  [/^###\s*5\.1\s*`choices\[\]`/, 'choices'],
  [/^###\s*5\.2\s*`shops\[\]`/, 'shops'],
  [/^###\s*5\.3\s*`potions\[\]`/, 'potions'],
];

function loadSchema(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const schema = {
    top: new Set(), meta: new Set(), map: new Set(), floors: new Set(),
    option: new Set(), choices: new Set(), shops: new Set(), potions: new Set(),
  };
  let cur = null;
  let inOptionTable = false;

  for (const raw of lines) {
    const line = raw.trim();

    for (const [re, key] of SECTION_KEYS) if (re.test(line)) { cur = key; inOptionTable = false; }
    if (/^\*\*`Option` 子对象\*\*/.test(line)) inOptionTable = true;
    if (!cur) continue;
    if (/^##\s*[5-8]\./.test(line)) { cur = null; continue; }

    const m = line.match(/^\|\s*`([^`]+)`\s*\|/);
    if (!m) continue;

    const cell = m[1];
    const nested = cell.match(/^stock\[\]\.(.+)$/);
    if (nested) { schema.option.add(nested[1]); continue; }
    const f = cell.replace(/\[\]$/, '').split(/\s|\|/)[0];

    if (inOptionTable) schema.option.add(f);
    else if (schema[cur]) schema[cur].add(f);
  }
  return schema;
}

// ---------- 2. 从 viewer.html 提取字段访问 ----------

const JS_BUILTINS = new Set([
  'length', 'map', 'filter', 'forEach', 'find', 'findIndex', 'indexOf', 'includes', 'some', 'every',
  'join', 'slice', 'split', 'push', 'pop', 'shift', 'sort', 'reduce', 'keys', 'values', 'entries',
  'then', 'catch', 'toString', 'has', 'get', 'set', 'add', 'delete', 'size', 'trim', 'replace',
  'at', 'concat', 'reverse', 'flat', 'flatMap', 'fill', 'splice', 'unshift', 'toFixed', 'startsWith',
  'endsWith', 'padStart', 'padEnd', 'toLowerCase', 'toUpperCase', 'match', 'test', 'exec', 'call', 'apply',
]);

const COLLECTIONS = new Set(['meta', 'map', 'floors', 'choices', 'shops', 'potions', 'warnings', 'schema', 'mod']);
const PARAM_HINTS = { f: 'floors', floor: 'floors', c: 'choices', choice: 'choices', s: 'shops', shop: 'shops', n: 'map', node: 'map' };
const OPTION_HOSTS = new Set(['floors', 'choices', 'shops']);

function scriptText(html) {
  const out = [];
  for (const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) out.push(m[1]);
  return out.join('\n');
}

/** 按顶层 `function name(...) {...}` 切块 */
function chunksOf(src) {
  const fns = [];
  const re = /(?:^|\n)\s*function\s+[A-Za-z_$][\w$]*\s*\(/g;
  let m;
  while ((m = re.exec(src))) {
    const fnStart = m.index + m[0].indexOf('function');
    const brace = src.indexOf('{', fnStart);
    if (brace < 0) continue;
    let d = 0, i = brace;
    for (; i < src.length; i++) {
      if (src[i] === '{') d++;
      else if (src[i] === '}') { d--; if (d === 0) { i++; break; } }
    }
    fns.push(src.slice(fnStart, i));
    re.lastIndex = i;
  }
  let rest = src;
  for (const fn of fns) rest = rest.replace(fn, '\n/*__fn__*/\n');
  return [rest, ...fns];
}

/** 单块内求绑定：ident -> Set(schemaKey) */
function bindingsOf(chunk) {
  const b = new Map();
  const bind = (ident, key) => {
    if (!ident || !key) return;
    if (!b.has(ident)) b.set(ident, new Set());
    b.get(ident).add(key);
  };

  // 0. 函数参数按命名约定
  for (const m of chunk.matchAll(/function\s+[A-Za-z_$][\w$]*\s*\(([^)]*)\)/g)) {
    for (const raw of m[1].split(',')) {
      const name = raw.trim().split(/[=\s]/)[0];
      if (PARAM_HINTS[name]) bind(name, PARAM_HINTS[name]);
    }
  }

  // 1. 直接赋值
  for (const m of chunk.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*run\.meta\b/g)) bind(m[1], 'meta');
  for (const m of chunk.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*[^;\n]*?run\.floors\s*\[/g)) bind(m[1], 'floors');
  for (const m of chunk.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*current\.floor\b/g)) bind(m[1], 'floors');
  for (const m of chunk.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:\(\s*)?run\.(map|floors|choices|shops|potions)\b(?!\s*\.)/g)) bind(m[1], m[2]);

  // 2. 直接对集合表达式取回调参数
  for (const m of chunk.matchAll(/\brun\.meta\b[\s\S]{0,40}?\.\s*(?:map|filter|forEach|find)\s*\(\s*\(?\s*([A-Za-z_$][\w$]*)/g)) bind(m[1], 'meta');
  for (const m of chunk.matchAll(/\brun\.(map|floors|choices|shops|potions)\b[\s\S]{0,40}?\.\s*(?:map|filter|forEach|find)\s*\(\s*\(?\s*([A-Za-z_$][\w$]*)/g)) bind(m[2], m[1]);
  for (const m of chunk.matchAll(/\.\s*(?:options|stock)\b[\s\S]{0,30}?\.\s*(?:map|filter|forEach|find)\s*\(\s*\(?\s*([A-Za-z_$][\w$]*)/g)) bind(m[1], 'option');

  // 3. 别名传播（最多 3 轮）
  for (let round = 0; round < 3; round++) {
    for (const [ident, keys] of [...b]) {
      if (keys.size !== 1) continue;
      const key = [...keys][0];
      const id = ident.replace(/\$/g, '\\$');

      const optRe = new RegExp(`\\b${id}\\s*\\.\\s*(?:options|stock)\\b[\\s\\S]{0,40}?\\.\\s*(?:map|filter|forEach|find)\\s*\\(\\s*\\(?\\s*([A-Za-z_$][\\w$]*)`, 'g');
      for (const m of chunk.matchAll(optRe)) bind(m[1], 'option');

      const sameRe = new RegExp(`\\b${id}\\s*\\.\\s*(?:map|filter|forEach|find)\\s*\\(\\s*\\(?\\s*([A-Za-z_$][\\w$]*)`, 'g');
      for (const m of chunk.matchAll(sameRe)) bind(m[1], key);
    }
  }
  return b;
}

function fieldsOf(chunk, ident) {
  const out = new Set();
  const re = new RegExp(`\\b${ident.replace(/\$/g, '\\$')}\\s*\\.\\s*([A-Za-z_$][\\w$]*)`, 'g');
  for (const m of chunk.matchAll(re)) if (!JS_BUILTINS.has(m[1])) out.add(m[1]);
  return out;
}

/** 把 `(run.meta || {})` / `(run.map || [])` / `(run || {})` 归一成 `run.meta` 等形式，
 *  否则 `(run.meta || {}).__bogus` 这类真实写法会漏检。 */
function normalize(chunk) {
  return chunk
    .replace(/\(\s*run\.([A-Za-z_$][\w$]*)\s*\|\|\s*\{\s*\}\s*\)/g, 'run.$1')
    .replace(/\(\s*run\.([A-Za-z_$][\w$]*)\s*\|\|\s*\[\s*\]\s*\)/g, 'run.$1')
    .replace(/\(\s*run\s*\|\|\s*\{\s*\}\s*\)/g, 'run');
}

function extractRefs(html) {
  const src = scriptText(html);
  const refs = new Map();
  const ambiguous = new Map();
  const add = (key, field) => {
    if (!refs.has(key)) refs.set(key, new Set());
    refs.get(key).add(field);
  };

  for (const chunk of chunksOf(src)) {
    const norm = normalize(chunk);
    // A. 显式 run.X / run.meta.X / run.<集合>.X
    for (const m of norm.matchAll(/\brun\.meta\s*\.\s*([A-Za-z_$][\w$]*)/g)) if (!JS_BUILTINS.has(m[1])) add('meta', m[1]);
    for (const m of norm.matchAll(/\brun\.(map|floors|choices|shops|potions)\s*\.\s*([A-Za-z_$][\w$]*)/g)) {
      if (!JS_BUILTINS.has(m[2])) add(m[1], m[2]);
    }
    for (const m of norm.matchAll(/\brun\.([A-Za-z_$][\w$]*)/g)) if (!COLLECTIONS.has(m[1])) add('top', m[1]);

    // B. 别名
    const b = bindingsOf(chunk);
    for (const [ident, keys] of b) {
      if (keys.size > 1) {
        if (!ambiguous.has(ident)) ambiguous.set(ident, new Set());
        for (const k of keys) ambiguous.get(ident).add(k);
        continue;
      }
      const key = [...keys][0];
      for (const f of fieldsOf(chunk, ident)) add(key, f);
    }
  }
  return { refs, ambiguous };
}

// ---------- 3. 比对 ----------

function analyze(htmlText, schema) {
  const { refs, ambiguous } = extractRefs(htmlText);
  const violations = [];
  for (const [key, fields] of refs) {
    // 注意：不能在这里跳过 meta/floors/... —— 它们正是要检查的对象。
    // RESERVED 只用于过滤 `top` 下那些其实是集合名、不是字段的标识。
    const known = schema[key];
    if (!known) { violations.push({ key, field: '*', reason: `schema 无此对象段落：${key}` }); continue; }
    for (const field of fields) {
      if (known.has(field)) continue;
      violations.push({ key, field, reason: `${key} 无字段 ${field}` });
    }
  }

  const used = (key) => refs.get(key) || new Set();
  const unused = [];
  for (const key of ['top', 'meta', 'map', 'floors', 'option', 'choices', 'shops', 'potions']) {
    for (const field of schema[key]) {
      if (key === 'top' && COLLECTIONS.has(field)) continue;
      const hit = key === 'option'
        ? [...OPTION_HOSTS, 'option'].some((k) => used(k).has(field))
        : used(key).has(field);
      if (!hit) unused.push({ key, field });
    }
  }
  return { refs, violations, unused, ambiguous };
}

// ---------- 4. 自测 ----------

function selftest(htmlText, schema) {
  const results = [];
  const clean = analyze(htmlText, schema);
  results.push({
    name: '干净样本应通过',
    ok: clean.violations.length === 0,
    detail: clean.violations.map((v) => `${v.key}.${v.field}`).join(', ') || '无违规',
  });

  const inject = (snippet) => htmlText.replace(/(<script\b[^>]*>)/, (m) => `${m}\n${snippet}\n`);

  const BOGUS = '__selftestNoSuchField';
  const bad = analyze(inject(`const __p1 = (run.meta || {}).${BOGUS};`), schema);
  const caught = bad.violations.some((v) => v.key === 'meta' && v.field === BOGUS);
  results.push({ name: `注入 meta.${BOGUS} 应被捕获`, ok: caught, detail: caught ? '已捕获' : '未捕获' });

  const TOP = '__selftestNoSuchTop';
  const badTop = analyze(inject(`const __p2 = (run || {}).${TOP};`), schema);
  const caughtTop = badTop.violations.some((v) => v.key === 'top' && v.field === TOP);
  results.push({ name: `注入顶层 ${TOP} 应被捕获`, ok: caughtTop, detail: caughtTop ? '已捕获' : '未捕获' });

  // 别名路径：const x = run.meta; x.__bogus
  const ALIAS = '__selftestAliasField';
  const badAlias = analyze(inject(`function __probe3() { const mm = run.meta || {}; return mm.${ALIAS}; }`), schema);
  const caughtAlias = badAlias.violations.some((v) => v.key === 'meta' && v.field === ALIAS);
  results.push({ name: `别名路径 meta.${ALIAS} 应被捕获`, ok: caughtAlias, detail: caughtAlias ? '已捕获' : '未捕获' });

  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name} — ${r.detail}`);
  return results.every((r) => r.ok);
}

// ---------- 5. CLI ----------

function main() {
  const argv = process.argv.slice(2);
  for (const f of [SCHEMA, VIEWER]) {
    if (!fs.existsSync(f)) { console.error(`缺少文件：${f}`); process.exitCode = 2; return; }
  }
  const schema = loadSchema(SCHEMA);
  const html = fs.readFileSync(VIEWER, 'utf8');

  if (argv.includes('--selftest')) {
    process.exitCode = selftest(html, schema) ? 0 : 1;
    return;
  }

  const { violations, unused, ambiguous } = analyze(html, schema);

  if (argv.includes('--json')) {
    console.log(JSON.stringify({
      violations,
      unusedByViewer: unused,
      ambiguousAliases: Object.fromEntries([...ambiguous].map(([k, v]) => [k, [...v]])),
      schemaSizes: Object.fromEntries(Object.entries(schema).map(([k, v]) => [k, v.size])),
    }, null, 2));
  } else {
    console.log(`schema: ${SCHEMA}`);
    console.log(`viewer: ${VIEWER}`);
    console.log(`schema 字段数：${Object.entries(schema).map(([k, v]) => `${k}=${v.size}`).join(' ')}`);
    if (ambiguous.size) {
      console.log('\n跳过歧义别名（同名绑到多个对象，不计入判定）：');
      for (const [k, v] of ambiguous) console.log(`   ${k} -> ${[...v].join(' / ')}`);
    }
    if (violations.length === 0) {
      console.log('\n✅ viewer 读取的字段全部存在于 schema 中');
    } else {
      console.log(`\n❌ ${violations.length} 处 viewer 读了 schema 没有的字段：`);
      for (const v of violations) console.log(`   ${v.key}.${v.field}  — ${v.reason}`);
    }
    if (argv.includes('--verbose')) {
      console.log(`\n反向报告：schema 有、viewer 未使用（${unused.length} 项，判定见 docs/SNAPSHOT-SCHEMA.md §9）`);
      for (const u of unused) console.log(`   ${u.key}.${u.field}`);
    }
  }
  process.exitCode = violations.length ? 1 : 0;
}

main();
