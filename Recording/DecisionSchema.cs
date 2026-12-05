using System;
using System.Collections.Generic;

namespace BetterHologram.Recording;

/// <summary>
/// schema:3 的标注层。**只有类型与纯映射，不改变任何采集行为**：
/// 本文件不写盘、不挂 hook、不被现有采集路径调用。
///
/// 存在理由见 docs/SPEC.md §5「能力边界」：
/// 1) 决策点与 granted 事件必须分开（否则 granted 会污染归因分母，
///    旧的 52.0% 就是这么被算出来的，修正后是 65.4%）；
/// 2) 缺失只有两种诚实说法：no_hook（游戏不给信号）与 inferred（有信号但只能推断），
///    合成一个标签就再也分不开了。
/// </summary>
public static class DecisionSchema
{
    /// <summary>本次改动目标版本。现有 <see cref="Recorder"/> 仍写 schema:2（本轮不改采集）。</summary>
    public const int Version = 3;

    /// <summary>
    /// 把事件的复合选项键归一成短 id：<c>EVENT.pages.INITIAL.options.LIGHT</c> → <c>LIGHT</c>。
    /// 其它形态原样返回（幂等）。
    /// <para>注意：本版（schema:2）**尚未**在写入侧调用它；接上是 4b 的事。</para>
    /// </summary>
    public static string NormalizeOptionId(string? id)
    {
        if (string.IsNullOrEmpty(id)) return id ?? "";
        const string marker = ".options.";
        var at = id.LastIndexOf(marker, StringComparison.OrdinalIgnoreCase);
        if (at < 0) return id;
        var tail = id[(at + marker.Length)..];
        return tail.Length == 0 ? id : tail;
    }

    /// <summary>
    /// 检测"语义压平"：两个不同前缀的 id 归一后落到同一末段。
    /// 归一本身是对的（选项 id 在末位），但压平必须可观察——
    /// 否则就是"数字看起来对、事实被压平了"的又一个入口。
    /// </summary>
    public static List<(string Tail, string A, string B)> FindFlattenCollisions(IEnumerable<string?> rawIds)
    {
        var byTail = new Dictionary<string, string>(StringComparer.Ordinal);
        var hits = new List<(string Tail, string A, string B)>();
        foreach (var raw in rawIds)
        {
            if (string.IsNullOrEmpty(raw)) continue;
            var tail = NormalizeOptionId(raw);
            if (byTail.TryGetValue(tail, out var prev))
            {
                if (prev != raw) hits.Add((tail, prev, raw));
            }
            else byTail[tail] = raw;
        }
        return hits;
    }
}

/// <summary>决策点的类别。<see cref="Other"/> 是兜底，必须显式，不许当成"未知"隐藏。</summary>
public enum DecisionKind
{
    CardReward,
    Event,
    RestSite,
    Shop,
    Relic,
    BossRelic,
    MapPath,
    Other,
}

/// <summary>结果是怎么得到的。callback 最可信，diff 次之，poll 最弱。</summary>
public enum EvidenceKind
{
    Callback,
    Diff,
    Poll,
    Manual,
}

/// <summary>置信度上限由 <see cref="EvidenceKind"/> 决定，见 <see cref="DecisionTaxonomy.MaxConfidence"/>。</summary>
public enum ConfidenceKind
{
    Certain,
    Inferred,
    Unknown,
}

/// <summary>缺失原因。前两项是能力边界，后三项是实现问题——不许混用。</summary>
public enum MissingReason
{
    /// <summary>游戏不提供任何 hook。这是能力边界，不是 bug。</summary>
    NoHook,
    /// <summary>hook 存在但没触发（或没命中目标行）。这是实现问题。</summary>
    HookNotFired,
    /// <summary>hook 存在，但返回值不含该信息。</summary>
    NotExposed,
    /// <summary>前后差分不足以确定唯一答案。</summary>
    DiffAmbiguous,
    ParseError,
}

/// <summary>一个缺失字段的登记项。任何 null 字段都必须在这里有一条。</summary>
public sealed class MissingField
{
    public string Field = "";
    public MissingReason Reason;
    public string? Note;
}

/// <summary>
/// 非决策事件：没有候选、直接到手的事实（宝箱/奖励给的遗物、白给金币）。
/// 它**不进决策点分母**，但必须进时间线——复盘要知道"什么时候拿到了什么"。
/// </summary>
public sealed class GrantedEvent
{
    public string Kind = "granted";
    public int Act;
    public int Floor;
    public int Col = -1;
    public int Row = -1;
    public string? ItemId;
    public string? ItemTitle;
    /// <summary>来源：chest / boss / event / shop / unknown。</summary>
    public string? Source;
    public List<MissingField> Missing = new();
}

/// <summary>纯映射：现有 kind 字符串 → 决策类别。不依赖游戏类型。</summary>
public static class DecisionTaxonomy
{
    public static DecisionKind KindOf(string? recorderKind) => recorderKind switch
    {
        "card_reward" => DecisionKind.CardReward,
        "event" => DecisionKind.Event,
        "ancient" => DecisionKind.Event,
        "rest_site" => DecisionKind.RestSite,
        "shop" => DecisionKind.Shop,
        "relic" => DecisionKind.Relic,
        "boss_relic" => DecisionKind.BossRelic,
        "map_path" => DecisionKind.MapPath,
        _ => DecisionKind.Other,
    };

    /// <summary>
    /// 是不是 granted 事件（没有候选、直接到手）。
    /// 判据与 tools/classify-decisions.mjs 必须逐字一致，否则文档与代码会分叉。
    /// </summary>
    public static bool IsGranted(string? recorderKind, int candidateCount, string? note)
    {
        if (candidateCount >= 2) return false;
        if (!string.IsNullOrEmpty(note) &&
            (note.Contains("acquired", StringComparison.OrdinalIgnoreCase) ||
             note.Contains("obtained", StringComparison.OrdinalIgnoreCase) ||
             note.Contains("granted", StringComparison.OrdinalIgnoreCase)))
        {
            return true;
        }
        // 遗物类在当前实现里靠列表差分反推，候选恒为 0/1，一律按 granted 记
        return recorderKind == "relic" && candidateCount < 2;
    }

    /// <summary>差分推出来的结果不许标 certain——那是撒谎，比没有证据更坏。</summary>
    public static ConfidenceKind MaxConfidence(EvidenceKind evidence) => evidence switch
    {
        EvidenceKind.Callback => ConfidenceKind.Certain,
        EvidenceKind.Diff => ConfidenceKind.Inferred,
        EvidenceKind.Poll => ConfidenceKind.Inferred,
        _ => ConfidenceKind.Unknown,
    };
}
