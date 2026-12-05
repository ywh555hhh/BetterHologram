#!/usr/bin/env node
/**
 * tools/dump-hooks.mjs — 从游戏的 sts2.xml 静态导出全部 Hook 方法，并与实际挂载情况交叉比对。
 *
 * 为什么需要它：docs/DATA-AUDIT.md 里 72.1% 的 R3 失败，卡在一个未知上——
 * "几秒游戏到底提供哪些 hook"。没有这份清单，任何"补采集"都是在猜。
 * 有了它，"Boss 遗物能不能补"这种问题就从不猜变成查表。
 *
 * 数据源：游戏自带的 sts2.xml（XML 文档注释），不是反编译。
 * 它给出方法名 + 参数类型，覆盖 MegaCrit.Sts2.Core.Hooks.Hook 全部成员。
 *
 * 用法：
 *   node tools/dump-hooks.mjs                # 重写 docs/HOOKS.md 的生成区块 + 打印摘要
 *   node tools/dump-hooks.mjs --json         # 只打印，不写文件
 *   node tools/dump-hooks.mjs --xml <path>   # 指定 sts2.xml
 *
 * 退出码：0 = 正常；2 = 找不到 sts2.xml 或解析失败。
 */
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(HERE, '..');
const DOC = path.join(ROOT, 'docs', 'HOOKS.md');
const RECORDER = path.join(ROOT, 'Recording', 'Recorder.cs');
const PROBE = path.join(ROOT, 'Recording', 'Probe.cs');

const DEFAULT_XML = 'D:/steam_prog/steamapps/common/Slay the Spire 2/data_sts2_windows_x86_64/sts2.xml';

// ---------- 分类（按名字关键词，顺序即优先级） ----------

const CATEGORIES = [
  // 顺序即优先级：领域越具体越靠前，否则 merchant**Card** 会被「卡牌」抢走。
  ['遗物', /relic/i],
  ['地图', /map|travel|roomtype/i],
  ['药水', /potion/i],
  ['休息处', /restsite|rest/i],
  ['商店', /merchant|shop|purchas/i],
  ['事件', /event|ancient/i],
  ['幕/层', /\bact\b|actentered|floor/i],
  ['奖励', /reward|treasure|chest/i],
  ['卡牌', /card|deck|shuffle|draw|hand|flush|forge/i],
  ['战斗', /combat|attack|damage|block|\bhp\b|death|die|turn|energy|power|orb|star|summon|osty|hit|target|kill|shuffle/i],
  ['其它', /.*/],
];

function categorize(name) {
  for (const [cat, re] of CATEGORIES) if (re.test(name)) return cat;
  return '其它';
}

// ---------- 解析 ----------

function parseHooks(xml) {
  const re = /name="M:MegaCrit\.Sts2\.Core\.Hooks\.Hook\.([A-Za-z_][\w]*)\(([^"]*)\)"/g;
  const byName = new Map();
  for (const m of xml.matchAll(re)) {
    const [, name, rawParams] = m;
    const params = rawParams.trim() ? rawParams.split(',').map((p) => shortType(p.trim())) : [];
    if (!byName.has(name)) byName.set(name, []);
    const sig = params.join(', ');
    if (!byName.get(name).includes(sig)) byName.get(name).push(sig);
  }
  return [...byName].map(([name, sigs]) => ({ name, sigs: sigs.sort() }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** 把命名空间压短，只留最后两段，便于阅读 */
function shortType(t) {
  return t
    .replace(/\{/g, '<').replace(/\}/g, '>')
    .replace(/(?:[A-Za-z_][\w]*\.)+([A-Za-z_]\w*)/g, '$1');
}

function hookNamesFromCs(file) {
  const src = fs.readFileSync(file, 'utf8');
  const block = src.match(/string\[\]\s+HookNames\s*=\s*\{([\s\S]*?)\};/);
  if (!block) return [];
  return [...block[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

/** Recorder 里单独挂载的（非 Hook 类型上的）方法名 */
function specialPatches() {
  const src = fs.readFileSync(RECORDER, 'utf8');
  const out = [];
  if (/BeforeOptionChosen/.test(src)) {
    out.push({
      owner: 'MegaCrit.Sts2.Core.Nodes.Rooms.NEventRoom',
      name: 'BeforeOptionChosen',
      note: '不在 Hook 类型上；仅事件房触发。Recorder.TryPatchOptionChosen 单独挂。',
    });
  }
  return out;
}

// ---------- 生成 markdown ----------

function buildTable(hooks, recorderSet, probeSet, special) {
  const rows = [];
  let lastCat = '';
  for (const h of hooks) {
    const cat = categorize(h.name);
    if (cat !== lastCat) {
      rows.push(`| **${cat}** | | | | |`);
      lastCat = cat;
    }
    const sig = h.sigs.length ? h.sigs.map((s) => (s ? `\`(${s})\`` : '`()`')).join('<br>') : '—';
    const r = recorderSet.has(h.name) ? '✅' : '—';
    const p = probeSet.has(h.name) ? '✅' : '—';
    rows.push(`| \`${h.name}\` | ${sig} | ${cat} | ${r} | ${p} |`);
  }
  for (const s of special) {
    rows.push(`| \`${s.name}\` *(${s.owner.split('.').pop()})* | — | 事件 | ✅ 特殊 | — |`);
  }
  return rows.join('\n');
}

function buildGenerated(hooks, recorderNames, probeNames, special) {
  const recorderSet = new Set(recorderNames);
  const probeSet = new Set(probeNames);
  const hookNameSet = new Set(hooks.map((h) => h.name));

  const phantomRecorder = recorderNames.filter((n) => !hookNameSet.has(n) && !special.some((s) => s.name === n));
  const phantomProbe = probeNames.filter((n) => !hookNameSet.has(n) && !special.some((s) => s.name === n));
  const byCat = {};
  for (const h of hooks) {
    const c = categorize(h.name);
    byCat[c] = (byCat[c] || 0) + 1;
  }

  const lines = [];
  lines.push('<!-- 本区块由 `node tools/dump-hooks.mjs` 生成，不要手改。 -->');
  lines.push('');
  lines.push(`- Hook 方法总数：**${hooks.length}**（按方法名去重，含重载的签名合并显示）`);
  lines.push(`- Recorder 已挂：**${recorderSet.size}**（占 ${((recorderSet.size / hooks.length) * 100).toFixed(1)}%）`);
  lines.push(`- Probe 已观察：**${probeSet.size}**（占 ${((probeSet.size / hooks.length) * 100).toFixed(1)}%）`);
  lines.push(`- 分类分布：${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
  if (special.length) {
    lines.push(`- Hook 之外的挂载：${special.map((s) => `\`${s.owner.split('.').pop()}.${s.name}\``).join(', ')}`);
  }
  lines.push(`- Recorder 里有、Hook 里没有的名字：${phantomRecorder.length ? phantomRecorder.map((n) => `\`${n}\``).join(', ') : '无'}`);
  lines.push(`- Probe 里有、Hook 里没有的名字：${phantomProbe.length ? phantomProbe.map((n) => `\`${n}\``).join(', ') : '无'}`);
  lines.push('');
  lines.push('| 方法 | 参数签名 | 分类 | Recorder | Probe |');
  lines.push('|---|---|---|---|---|');
  lines.push(buildTable(hooks, recorderSet, probeSet, special));
  return lines.join('\n');
}

// ---------- 覆盖写入文档的生成区块 ----------

function writeGenerated(docText, generated) {
  const BEGIN = '<!-- BEGIN GENERATED: hooks -->';
  const END = '<!-- END GENERATED: hooks -->';
  const i = docText.indexOf(BEGIN);
  const j = docText.indexOf(END);
  if (i < 0 || j < 0) throw new Error('docs/HOOKS.md 缺少生成区块标记');
  return docText.slice(0, i + BEGIN.length) + '\n\n' + generated + '\n\n' + docText.slice(j);
}

// ---------- CLI ----------

function main() {
  const argv = process.argv.slice(2);
  const xmlArg = argv.indexOf('--xml');
  const xmlPath = xmlArg >= 0 ? argv[xmlArg + 1] : (process.env.STS2_XML || DEFAULT_XML);

  if (!fs.existsSync(xmlPath)) {
    console.error(`找不到 sts2.xml：${xmlPath}\n用 --xml 或环境变量 STS2_XML 指定。`);
    process.exitCode = 2;
    return;
  }
  const xml = fs.readFileSync(xmlPath, 'utf8');
  const hooks = parseHooks(xml);
  if (hooks.length < 50) {
    console.error(`只解析到 ${hooks.length} 个 Hook，疑似格式变化。`);
    process.exitCode = 2;
    return;
  }

  const recorderNames = hookNamesFromCs(RECORDER);
  const probeNames = hookNamesFromCs(PROBE);
  const special = specialPatches();
  const generated = buildGenerated(hooks, recorderNames, probeNames, special);

  if (argv.includes('--json')) {
    console.log(JSON.stringify({ total: hooks.length, hooks, recorderNames, probeNames, special }, null, 2));
    return;
  }

  if (fs.existsSync(DOC)) {
    const before = fs.readFileSync(DOC, 'utf8');
    const after = writeGenerated(before, generated);
    fs.writeFileSync(DOC, after);
    console.log(`已更新 ${DOC}（${hooks.length} 个 Hook）`);
  } else {
    console.log(generated);
  }

  // 摘要
  const hookNameSet = new Set(hooks.map((h) => h.name));
  const missing = recorderNames.filter((n) => !hookNameSet.has(n));
  console.log(`Hook=${hooks.length} Recorder=${recorderNames.length} Probe=${probeNames.length}`);
  if (missing.length) console.log(`注意：Recorder 里这些名字不在 Hook 上：${missing.join(', ')}`);
}

main();
