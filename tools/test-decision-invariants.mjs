#!/usr/bin/env node
/**
 * tools/test-decision-invariants.mjs — 验证 Recording/Decision.cs 的三条不变量。
 *
 * 为什么需要它：聚合根的价值全在"不变量被强制"上。如果只是加了几个字段而没有测试，
 * 那和现在的追加日志没有区别——只是把问题挪到了一个新文件里。
 *
 * 做法：在**系统临时目录**建一个独立 dotnet 工程，直接引用已构建的 BetterHologram.dll，
 * 用真实类型（不是反射字符串）跑断言。工程不进仓库、不进 mod 编译范围。
 *
 * 前置：先 `dotnet build -c Release`（脚本会自己检查 dll 是否存在）。
 *
 * 用法：node tools/test-decision-invariants.mjs
 * 退出码：0 = 全部通过；1 = 有断言失败；2 = 前置缺失（没构建）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(HERE, '..');
const DLL = path.join(ROOT, 'bin', 'Release', 'net9.0', 'BetterHologram.dll');
const GAME = process.env.STS2_DIR || 'D:/steam_prog/steamapps/common/Slay the Spire 2/data_sts2_windows_x86_64';

if (!fs.existsSync(DLL)) {
  console.error(`找不到 ${DLL}，先跑：dotnet build -c Release`);
  process.exitCode = 2;
  process.exit();
}

const proj = path.join(os.tmpdir(), 'bh-decision-tests');
fs.mkdirSync(proj, { recursive: true });

fs.writeFileSync(path.join(proj, 'dectests.csproj'), `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net9.0</TargetFramework>
    <Nullable>enable</Nullable>
    <ImplicitUsings>disable</ImplicitUsings>
    <AssemblyName>dectests</AssemblyName>
    <EnableDefaultCompileItems>true</EnableDefaultCompileItems>
    <NoWarn>CS8618</NoWarn>
    <!-- Private=true：让 BetterHologram.dll 复制到测试输出目录。
         否则 JIT 在 Main 注册 AssemblyResolve 之前就会去解析类型，直接 FileNotFound。 -->
  </PropertyGroup>
  <ItemGroup>
    <Reference Include="BetterHologram">
      <HintPath>${DLL.replace(/\\/g, '\\\\')}</HintPath>
      <Private>true</Private>
    </Reference>
  </ItemGroup>
</Project>
`);

fs.writeFileSync(path.join(proj, 'Program.cs'), `using System;
using System.IO;
using System.Linq;
using System.Reflection;
using BetterHologram.Recording;

internal static class T
{
    private static int _fail;

    private static void Check(string name, bool ok, string? detail = null)
    {
        if (!ok) _fail++;
        Console.WriteLine((ok ? "PASS  " : "FAIL  ") + name + (ok || detail == null ? "" : " — " + detail));
    }

    private static Decision NewDecision()
    {
        var d = new Decision
        {
            Kind = DecisionKind.RestSite,
            Act = 0,
            Floor = 6,
            Col = 2,
            Row = 3,
            SeqInFloor = 0,
            OpenedAt = "2026-12-05T14:00:00",
        };
        d.Id = Decision.MakeId(d.Kind, d.Act, d.Floor, d.Col, d.Row, d.SeqInFloor);
        return d;
    }

    private static int Main(string[] a)
    {
        var dir = a[0];
        AppDomain.CurrentDomain.AssemblyResolve += (s, e) =>
        {
            var p = Path.Combine(dir, new AssemblyName(e.Name).Name + ".dll");
            return File.Exists(p) ? Assembly.LoadFrom(p) : null;
        };

        var d = NewDecision();
        Check("id 稳定（不含对象引用）", d.Id == "RestSite#0#6#2,3#0", d.Id);

        var c1 = new DecisionCandidate { Key = "HEAL#0", Id = "HEAL", Title = "休息" };
        var c2 = new DecisionCandidate { Key = "SMITH#0", Id = "SMITH", Title = "锻造" };

        Check("未 commit 时可加候选", d.AddCandidate(c1));
        Check("重复 key 被拒绝", !d.AddCandidate(c1));
        Check("第二个候选可加", d.AddCandidate(c2));

        d.Commit("2026-12-05T14:01:00");
        Check("Commit 后 IsCommitted", d.IsCommitted);
        Check("Commit 后拒绝追加（不变量1：候选冻结）", !d.AddCandidate(new DecisionCandidate { Key = "REST#0" }));
        d.Commit("2026-12-05T14:09:00");
        Check("Commit 幂等", d.CommittedAt == "2026-12-05T14:01:00", d.CommittedAt);

        Check("结果指向不存在的 key 且无 reason → 拒绝",
            !d.SetOutcome(new DecisionOutcome { Key = "NOPE#0" }));
        Check("结果指向不存在的 key 但有 reason → 接受",
            d.SetOutcome(new DecisionOutcome { Key = "NOPE#0", Reason = "parse_error" }));
        Check("接受后 key 置空、reason 保留",
            d.Outcome != null && d.Outcome.Key == null && d.Outcome.Reason == "parse_error");

        Check("结果指向存在的 key → 接受", d.SetOutcome(new DecisionOutcome { Key = "SMITH#0" }));

        var d2 = NewDecision();
        d2.ApplyEvidence(EvidenceKind.Diff);
        Check("差分 → 置信度最多 inferred", d2.Confidence == ConfidenceKind.Inferred, d2.Confidence.ToString());
        var d3 = NewDecision();
        d3.Confidence = ConfidenceKind.Certain;
        d3.ApplyEvidence(EvidenceKind.Diff);
        Check("不许把差分标成 certain（降级到 inferred）", d3.Confidence == ConfidenceKind.Inferred, d3.Confidence.ToString());
        var d4 = NewDecision();
        d4.ApplyEvidence(EvidenceKind.Callback);
        d4.Confidence = ConfidenceKind.Certain;
        Check("callback 允许 certain", d4.Confidence == ConfidenceKind.Certain);

        // schema 是硬门槛：当前能读，当前+1 必须被拒（且带可读原因）
        var okJson = @"{""schema"":3,""meta"":{""seed"":""X""},""floors"":[],""choices"":[],""shops"":[],""map"":[],""decisions"":[]}";
        try
        {
            var okSnap = RunSnapshot.Parse(okJson);
            Check("schema=当前(3) 可解析", okSnap.Meta.Seed == "X", okSnap.Meta.Seed);

        // 向后兼容：schema:2 的旧数据仍必须可读（4b 的"旧字段一个不删、旧数据仍可读"）
        var oldJson = okJson.Replace(@"""schema"":3", @"""schema"":2");
        try
        {
            var oldSnap = RunSnapshot.Parse(oldJson);
            Check("schema=2 旧数据仍可读", oldSnap.Meta.Seed == "X");
        }
        catch (Exception ex) { Check("schema=2 旧数据仍可读", false, ex.Message); }
        }
        catch (Exception ex) { Check("schema=当前(3) 可解析", false, ex.Message); }

        var futureJson = okJson.Replace(@"""schema"":3", @"""schema"":4");
        var rejected = false;
        var parseError = false;
        var reason = "";
        try { RunSnapshot.Parse(futureJson); }
        catch (SchemaUnsupportedException ex) { rejected = true; reason = ex.Message; parseError = ex.Reason == MissingReason.ParseError; }
        catch (Exception ex) { reason = ex.GetType().Name; }
        Check("schema=当前+1 被拒且原因含版本号", rejected && reason.Contains("schema=4"), reason);
        Check("拒绝原因标记为 MissingReason.ParseError", parseError);

        // 压平检测：两个不同前缀归一成同一末段 → 必须报告，且带两条原始路径
        var col = DecisionSchema.FindFlattenCollisions(new[] { "X.options.Y", "Z.options.Y" });
        Check("压平被检测到", col.Count == 1);
        Check("压平报告带两条原始路径",
            col.Count == 1 && col[0].A == "X.options.Y" && col[0].B == "Z.options.Y" && col[0].Tail == "Y");
        Check("同前缀不误报", DecisionSchema.FindFlattenCollisions(new[] { "A.options.Y#0", "A.options.Y#1" }).Count == 0);

        // 分类判据与 tools/classify-decisions.mjs 对齐
        Check("自动获得遗物 → granted", DecisionTaxonomy.IsGranted("relic", 0, "relic acquired"));
        Check("遗物 1 候选无 note → granted", DecisionTaxonomy.IsGranted("relic", 1, null));
        Check("三选一 → 不是 granted", !DecisionTaxonomy.IsGranted("card_reward", 3, null));
        Check("other_reward 2 候选 → 不是 granted", !DecisionTaxonomy.IsGranted("other_reward", 2, null));
        Check("未知 kind → Other", DecisionTaxonomy.KindOf("whatever") == DecisionKind.Other);
        Check("ancient 归入 Event", DecisionTaxonomy.KindOf("ancient") == DecisionKind.Event);

        Console.WriteLine();
        Console.WriteLine(_fail == 0 ? "全部通过" : _fail + " 条失败");
        return _fail == 0 ? 0 : 1;
    }
}
`);

// SDK 可能装在用户级目录（~/.dotnet），不在 PATH 里：先补 PATH，再快照 env，
// 顺序反了的话子进程仍然找不到 dotnet（spawn 会静默返回 status=null）。
const dotnetHome = path.join(process.env.USERPROFILE || process.env.HOME || '', '.dotnet');
process.env.PATH = dotnetHome + path.delimiter + process.env.PATH;
const env = { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' };

const r = spawnSync('dotnet', ['run', '-c', 'Release', '--project', proj, '--', path.join(ROOT, 'bin', 'Release', 'net9.0')], {
  encoding: 'utf8', env, timeout: 300_000,
});
const out = `${r.stdout || ''}${r.stderr || ''}`;
const lines = out.split(/\r?\n/).filter((l) => /^(PASS|FAIL|全部通过|\d+ 条失败)/.test(l.trim()));
if (lines.length === 0) {
  console.error('测试工程没有产出断言结果，原始输出：');
  console.error(out.slice(0, 1200));
  process.exitCode = 1;
} else {
  console.log(lines.join('\n'));
  process.exitCode = r.status === 0 ? 0 : 1;
}
