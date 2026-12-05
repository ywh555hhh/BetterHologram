#!/usr/bin/env node
/**
 * tools/dump-hooks.mjs — 静态导出游戏全部 Hook 方法，并与实际挂载情况做三方对照。
 *
 * 为什么需要它：DATA-AUDIT 里 72.1% 的 R3 失败，卡在"游戏到底提供哪些 hook"这个未知上。
 * 有了它，"Boss 遗物能不能补"这类问题从不猜变成查表。
 *
 * 数据来源（两条，按可用性自动选）：
 *   1. 【默认】在**系统临时目录**建一个独立 dotnet 控制台工程，反射 sts2.dll 的 Hook 类型。
 *      拿到：名字 / 返回类型 / 参数类型 / 所在类。工程建在仓库外，不进 mod 编译范围
 *      （mod 的 csproj 用默认 glob，任何 tools/ 下的 .cs 都会被编进 mod，所以绝不能放仓库里）。
 *   2. 【降级】解析游戏自带 sts2.xml（只有名字与参数，没有返回类型）。
 *
 * 用法：
 *   node tools/dump-hooks.mjs                 # 反射优先，写回 docs/HOOKS.md 生成区块
 *   node tools/dump-hooks.mjs --no-reflect    # 强制走 XML 降级
 *   node tools/dump-hooks.mjs --json          # 只打印，不写文件
 *   node tools/dump-hooks.mjs --xml <path>    # 指定 sts2.xml
 *   node tools/dump-hooks.mjs --game <dir>    # 指定托管库目录
 *
 * 退出码：0 = 正常；2 = 两条数据源都拿不到。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(HERE, '..');
const DOC = path.join(ROOT, 'docs', 'HOOKS.md');
const RECORDER = path.join(ROOT, 'Recording', 'Recorder.cs');
const PROBE = path.join(ROOT, 'Recording', 'Probe.cs');

const DEFAULT_GAME = 'D:/steam_prog/steamapps/common/Slay the Spire 2/data_sts2_windows_x86_64';

// ---------- 分类（顺序即优先级：领域越具体越靠前） ----------

const CATEGORIES = [
  ['遗物', /relic/i],
  ['地图', /map|travel|roomtype/i],
  ['药水', /potion/i],
  ['休息处', /restsite|rest/i],
  ['商店', /merchant|shop|purchas/i],
  ['事件', /event|ancient/i],
  ['幕/层', /\bact\b|actentered|floor/i],
  ['奖励', /reward|treasure|chest/i],
  ['卡牌', /card|deck|shuffle|draw|hand|flush|forge/i],
  ['战斗', /combat|attack|damage|block|\bhp\b|death|die|turn|energy|power|orb|star|summon|osty|hit|target|kill/i],
  ['其它', /.*/],
];

const categorize = (name) => (CATEGORIES.find(([, re]) => re.test(name)) || ['其它'])[0];

const shortType = (t) =>
  String(t)
    .replace(/`\d+/g, '<>')
    .replace(/(?:[A-Za-z_]\w*\.)+([A-Za-z_]\w*)/g, '$1')
    .replace(/System\./g, '');

// ---------- 数据源 1：反射（仓库外临时工程） ----------

function reflectInventory(gameDir) {
  const proj = path.join(os.tmpdir(), 'bh-hookprobe');
  fs.mkdirSync(proj, { recursive: true });

  fs.writeFileSync(path.join(proj, 'hookprobe.csproj'), `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net9.0</TargetFramework>
    <Nullable>disable</Nullable>
    <ImplicitUsings>disable</ImplicitUsings>
    <AssemblyName>hookprobe</AssemblyName>
    <EnableDefaultCompileItems>true</EnableDefaultCompileItems>
  </PropertyGroup>
</Project>
`);

  fs.writeFileSync(path.join(proj, 'Program.cs'), `using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;

internal static class P
{
    private static void Main(string[] a)
    {
        var dir = a[0];
        var outFile = a[1];
        AppDomain.CurrentDomain.AssemblyResolve += (s, e) =>
        {
            var p = Path.Combine(dir, new AssemblyName(e.Name).Name + ".dll");
            return File.Exists(p) ? Assembly.LoadFrom(p) : null;
        };

        var asm = Assembly.LoadFrom(Path.Combine(dir, "sts2.dll"));
        var sb = new StringBuilder();
        sb.Append("[");

        void Dump(string typeName, bool declaredOnly)
        {
            var t = asm.GetType(typeName);
            if (t == null) return;
            var flags = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static
                      | BindingFlags.Instance | (declaredOnly ? BindingFlags.DeclaredOnly : 0);
            foreach (var m in t.GetMethods(flags))
            {
                if (m.IsSpecialName) continue;
                var ps = m.GetParameters().Select(p =>
                    "{\\"name\\":\\"" + p.Name + "\\",\\"type\\":\\"" + p.ParameterType.Name + "\\"}");
                if (sb.Length > 1) sb.Append(",");
                sb.Append("{\\"declaring\\":\\"" + t.Name + "\\",\\"name\\":\\"" + m.Name + "\\"");
                sb.Append(",\\"returns\\":\\"" + m.ReturnType.Name + "\\"");
                sb.Append(",\\"static\\":" + (m.IsStatic ? "true" : "false"));
                sb.Append(",\\"params\\":[" + string.Join(",", ps) + "]}");
            }
        }

        Dump("MegaCrit.Sts2.Core.Hooks.Hook", true);
        Dump("MegaCrit.Sts2.Core.Nodes.Rooms.NEventRoom", true);
        sb.Append("]");
        File.WriteAllText(outFile, sb.ToString());
        Console.WriteLine("ok");
    }
}
`);

  const outFile = path.join(proj, 'inventory.json');
  try { fs.unlinkSync(outFile); } catch { }

  const env = { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' };
  const r = spawnSync('dotnet', ['run', '-c', 'Release', '--project', proj, '--', gameDir, outFile], {
    encoding: 'utf8', env, timeout: 300_000,
  });
  if (r.status !== 0 || !fs.existsSync(outFile)) return { ok: false, error: (r.stderr || r.stdout || '').trim().slice(0, 300) };

  try {
    const rows = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    return { ok: true, rows };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// ---------- 数据源 2：XML 降级 ----------

function xmlInventory(xmlPath) {
  const xml = fs.readFileSync(xmlPath, 'utf8');
  const re = /name="M:MegaCrit\.Sts2\.Core\.Hooks\.Hook\.([A-Za-z_]\w*)\(([^"]*)\)"/g;
  const rows = [];
  for (const m of xml.matchAll(re)) {
    const params = m[2].trim()
      ? m[2].split(',').map((p) => ({ name: '', type: shortType(p.trim()) }))
      : [];
    rows.push({ declaring: 'Hook', name: m[1], returns: '?', static: true, params });
  }
  // 只保留一份（XML 里重载按名字去重由后面分组处理）
  const offType = /name="M:MegaCrit\.Sts2\.Core\.Nodes\.Rooms\.NEventRoom\.BeforeOptionChosen\(([^"]*)\)"/.exec(xml);
  if (offType) {
    rows.push({
      declaring: 'NEventRoom', name: 'BeforeOptionChosen', returns: '?', static: false,
      params: offType[1].split(',').map((p) => ({ name: '', type: shortType(p.trim()) })),
    });
  }
  return rows;
}

// ---------- 挂载情况 ----------

function hookNamesFromCs(file) {
  const src = fs.readFileSync(file, 'utf8');
  const block = src.match(/string\[\]\s+HookNames\s*=\s*\{([\s\S]*?)\};/);
  return block ? [...block[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : [];
}

/** Recorder 里绕过 Hook 类、单独 GetType(...) 去找的方法名。
 *  只看 NEventRoom 那次 GetType 之后紧邻的 .Name == "..." 判断，避免误抓其它分支。 */
function offHookNames() {
  const src = fs.readFileSync(RECORDER, 'utf8');
  const out = [];
  const at = src.indexOf('GetType("MegaCrit.Sts2.Core.Nodes.Rooms.NEventRoom")');
  if (at >= 0) {
    const tail = src.slice(at, at + 900);
    for (const m of tail.matchAll(/\.\s*Name\s*==\s*"([A-Za-z_]\w*)"/g)) out.push(m[1]);
  }
  return [...new Set(out)];
}

// ---------- 汇总与渲染 ----------

function build(rows, recorderNames, probeNames, offHookNames) {
  const byName = new Map();
  for (const r of rows) {
    if (!byName.has(r.name)) byName.set(r.name, []);
    byName.get(r.name).push(r);
  }
  const hooks = [...byName.entries()]
    .map(([name, list]) => ({ name, list: list.sort((a, b) => a.params.length - b.params.length) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // Hook 类之外的"单独挂载"只认 Recorder 源码里真正去找的那些名字，
  // 否则 NEventRoom 的 Godot 内部方法（_Ready/InvokeGodotClassMethod…）会污染清单。
  const specialNames = new Set(offHookNames);
  const cleaned = rows.filter((r) => r.declaring === 'Hook' || specialNames.has(r.name));

  const byName2 = new Map();
  for (const r of cleaned) {
    if (!byName2.has(r.name)) byName2.set(r.name, []);
    byName2.get(r.name).push(r);
  }
  const hooks2 = [...byName2.entries()]
    .map(([name, list]) => ({ name, list: list.sort((a, b) => a.params.length - b.params.length) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const recorderSet = new Set(recorderNames);
  const probeSet = new Set(probeNames);
  const hookNameSet = new Set(hooks2.map((h) => h.name));

  const phantomRecorder = recorderNames.filter((n) => !hookNameSet.has(n) && !specialNames.has(n));
  const phantomProbe = probeNames.filter((n) => !hookNameSet.has(n) && !specialNames.has(n));
  const unusedByRecorder = hooks2.map((h) => h.name).filter((n) => !recorderSet.has(n) && !specialNames.has(n) && !/^Iterate/.test(n));

  const byCat = {};
  for (const h of hooks2) byCat[categorize(h.name)] = (byCat[categorize(h.name)] || 0) + 1;

  return { hooks: hooks2, recorderSet, probeSet, specialNames, phantomRecorder, phantomProbe, unusedByRecorder, byCat };
}

function render(b, source) {
  const L = [];
  L.push('<!-- 本区块由 `node tools/dump-hooks.mjs` 生成，不要手改。 -->');
  L.push('');
  L.push(`- 数据源：**${source}**`);
  L.push(`- Hook 方法名：**${b.hooks.length}**（重载合并为一行；含 Hook 之外单独挂载的 ${b.specialNames.size} 个）`);
  const recOnHook = [...b.recorderSet].filter((n) => b.hooks.some((h) => h.name === n) && !b.specialNames.has(n)).length;
  L.push(`- Recorder 已挂：**${recOnHook}** 个在 Hook 上` +
    (b.specialNames.size ? ` ＋ **${b.specialNames.size}** 个单独挂载（不在 Hook 类上）` : ''));
  L.push(`- Probe 已观察：**${b.probeSet.size}**`);
  L.push(`- 分类分布：${Object.entries(b.byCat).sort((a, c) => c[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
  L.push('');
  L.push('### 三方对照：名字对不上的地方');
  L.push('');
  L.push(`- Recorder 里有、Hook 与 NEventRoom 都没有：${b.phantomRecorder.length ? b.phantomRecorder.map((n) => `\`${n}\``).join(', ') : '**无**'}`);
  L.push(`- Probe 里有、Hook 与 NEventRoom 都没有：${b.phantomProbe.length ? b.phantomProbe.map((n) => `\`${n}\``).join(', ') : '**无**'}`);
  L.push(`- 单独挂载（不在 Hook 类上）：${[...b.specialNames].map((n) => `\`${n}\``).join(', ') || '无'}`);
  L.push(`- Hook 有、Recorder 未挂：**${b.unusedByRecorder.length}** 个（绝大多数是战斗内的伤害/能量回调，对"记录抉择"无价值）`);
  L.push('');
  L.push('| 方法 | 返回 | 参数签名 | 所在类 | 分类 | Recorder | Probe |');
  L.push('|---|---|---|---|---|---|---|');
  let lastCat = '';
  for (const h of b.hooks) {
    const cat = categorize(h.name);
    if (cat !== lastCat) { L.push(`| **${cat}** | | | | | | |`); lastCat = cat; }
    const ret = [...new Set(h.list.map((x) => shortType(x.returns || '?')))].join(' / ');
    const sig = h.list
      .map((x) => (x.params.length ? `(${x.params.map((p) => shortType(p.type)).join(', ')})` : '()'))
      .join('<br>');
    const decl = [...new Set(h.list.map((x) => x.declaring))].join(' / ');
    L.push(`| \`${h.name}\` | ${ret} | ${sig} | ${decl} | ${cat} | ${b.recorderSet.has(h.name) ? '✅' : '—'} | ${b.probeSet.has(h.name) ? '✅' : '—'} |`);
  }
  return L.join('\n');
}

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
  const gameArg = argv.indexOf('--game');
  const xmlPath = xmlArg >= 0 ? argv[xmlArg + 1] : (process.env.STS2_XML || path.join(DEFAULT_GAME, 'sts2.xml'));
  const gameDir = gameArg >= 0 ? argv[gameArg + 1] : (process.env.STS2_DIR || DEFAULT_GAME);

  const recorderNames = hookNamesFromCs(RECORDER);
  const probeNames = hookNamesFromCs(PROBE);

  let rows = null, source = null, note = null;

  if (!argv.includes('--no-reflect')) {
    const r = reflectInventory(gameDir);
    if (r.ok) { rows = r.rows; source = `dotnet 反射 \`${path.join(gameDir, 'sts2.dll')}\``; }
    else note = `反射失败（${r.error}），已降级到 XML`;
  }

  if (!rows) {
    if (!fs.existsSync(xmlPath)) {
      console.error(`两条数据源都不可用：反射失败${note ? `（${note}）` : ''}，且找不到 ${xmlPath}`);
      process.exitCode = 2;
      return;
    }
    rows = xmlInventory(xmlPath);
    source = `sts2.xml（降级模式，**没有返回类型**）`;
  }

  if (rows.length < 50) {
    console.error(`只解析到 ${rows.length} 个方法，疑似格式变化。`);
    process.exitCode = 2;
    return;
  }

  const b = build(rows, recorderNames, probeNames, offHookNames());
  const generated = render(b, source);

  if (argv.includes('--json')) {
    console.log(JSON.stringify({
      source, note,
      totalNames: b.hooks.length,
      recorder: recorderNames, probe: probeNames,
      phantomRecorder: b.phantomRecorder, phantomProbe: b.phantomProbe,
      special: [...b.specialNames],
      hooks: b.hooks,
    }, null, 2));
    return;
  }

  if (note) console.error(`注意：${note}`);
  if (fs.existsSync(DOC)) {
    fs.writeFileSync(DOC, writeGenerated(fs.readFileSync(DOC, 'utf8'), generated));
    console.log(`已更新 ${DOC}（${b.hooks.length} 个方法，来源：${source}）`);
  } else {
    console.log(generated);
  }
  console.log(`Recorder=${recorderNames.length} Probe=${probeNames.length} 名字对不上=${b.phantomRecorder.length + b.phantomProbe.length}`);
}

main();
