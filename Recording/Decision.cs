using System;
using System.Collections.Generic;

namespace BetterHologram.Recording;

/// <summary>
/// 决策点聚合根（schema:3）。**只有结构与不变量，不接任何 hook、不改采集行为。**
/// 设计依据见 docs/DECISION-MODEL.md §1，三条不变量在 <see cref="Commit"/> /
/// <see cref="AddCandidate"/> / <see cref="SetOutcome"/> 里强制。
///
/// 为什么需要它：现在 <see cref="Recorder"/> 把抉择写成追加日志（同一个 rest_site 决策
/// 会被记 4 条、候选跨时刻累加），因为没有"一个决策点"这个实体。没有实体，就没有
/// "冻结"和"唯一"这两个概念。
/// </summary>
public sealed class Decision
{
    /// <summary>稳定身份，只依赖已持久化的位置信息，不引用对象实例。</summary>
    public string Id = "";

    public DecisionKind Kind;

    public int Act;
    public int Floor;
    public int Col = -1;
    public int Row = -1;
    /// <summary>同层同房间内的第几次决策（一间商店可能买多次）。</summary>
    public int SeqInFloor;

    /// <summary>候选开始可见的时刻（ISO 8601，本地时区）。</summary>
    public string? OpenedAt;
    /// <summary>候选被冻结的时刻。非空之后 <see cref="AddCandidate"/> 一律拒绝。</summary>
    public string? CommittedAt;

    public List<DecisionCandidate> Candidates = new();
    public DecisionOutcome? Outcome;

    public EvidenceKind Evidence;
    public ConfidenceKind Confidence = ConfidenceKind.Unknown;

    public List<MissingField> Missing = new();

    /// <summary>不变量 1 的守卫：commit 之后候选集不可变。</summary>
    public bool IsCommitted => CommittedAt != null;

    /// <summary>
    /// 生成稳定 id：<c>kind#act#floor#col,row#seq</c>。
    /// 不用对象引用，因为引用不可持久化、重开游戏就失效。
    /// </summary>
    public static string MakeId(DecisionKind kind, int act, int floor, int col, int row, int seq) =>
        $"{kind}#{act}#{floor}#{col},{row}#{seq}";

    /// <summary>
    /// 追加候选。返回 false 表示被拒绝——**原因必须由调用方记进 Missing**，
    /// 不许静默丢弃（静默丢弃正是现在 R2 时刻性问题查不出来的原因）。
    /// </summary>
    public bool AddCandidate(DecisionCandidate candidate)
    {
        if (IsCommitted) return false;
        if (string.IsNullOrEmpty(candidate.Key)) return false;
        // 同一 key 只保留第一次出现（seenAt 更早），后续重复不追加
        if (Candidates.Exists(c => c.Key == candidate.Key)) return false;
        Candidates.Add(candidate);
        return true;
    }

    /// <summary>冻结候选集。幂等：重复调用保留第一次的 committedAt。</summary>
    public void Commit(string at)
    {
        CommittedAt ??= at;
    }

    /// <summary>
    /// 不变量 2 的守卫：结果要么指向候选里存在的 key，要么为 null 且必须给 reason。
    /// 返回 false 表示不合法（调用方应补 Missing 而不是硬写）。
    /// </summary>
    public bool SetOutcome(DecisionOutcome? outcome)
    {
        if (outcome == null) { Outcome = null; return true; }

        var keyOk = outcome.Key != null && Candidates.Exists(c => c.Key == outcome.Key);
        if (!keyOk)
        {
            // 对不上候选时，必须有解释；否则这就是"有结果但无法归因"的旧毛病
            if (string.IsNullOrWhiteSpace(outcome.Reason)) return false;
            outcome.Key = null;
        }

        Outcome = outcome;
        return true;
    }

    /// <summary>置信度上限由证据种类决定，禁止越级（差分结果不许标 certain）。</summary>
    public void ApplyEvidence(EvidenceKind evidence)
    {
        Evidence = evidence;
        var cap = DecisionTaxonomy.MaxConfidence(evidence);
        // 不能靠枚举数值比大小：Certain=0、Inferred=1，Math.Min 反而会把 Inferred 抬成 Certain。
        // Unknown 表示"尚未得出结论"，有证据就应升到该证据的上限；已定的若超出上限则降下来。
        if (Confidence == ConfidenceKind.Unknown || Rank(Confidence) > Rank(cap)) Confidence = cap;
    }

    private static int Rank(ConfidenceKind c) => c switch
    {
        ConfidenceKind.Certain => 2,
        ConfidenceKind.Inferred => 1,
        _ => 0,
    };

    public void AddMissing(string field, MissingReason reason, string? note = null) =>
        Missing.Add(new MissingField { Field = field, Reason = reason, Note = note });
}

/// <summary>一个候选。key 用 <c>&lt;id&gt;#&lt;occurrence&gt;</c>，与现有 OptionRow.Key 同构。</summary>
public sealed class DecisionCandidate
{
    public string Key = "";
    public string? Id;
    public string? Title;
    public string? Kind;
    /// <summary>商店专用。</summary>
    public decimal? Price;
    /// <summary>这个候选第一次出现的时刻。</summary>
    public string? SeenAt;
}

/// <summary>结果。key 为 null 时 reason 必填，见 <see cref="Decision.SetOutcome"/>。</summary>
public sealed class DecisionOutcome
{
    public string? Key;
    public string? Label;
    public string? Reason;
}
