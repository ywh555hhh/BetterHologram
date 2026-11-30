namespace BetterHologram.Share;

/// <summary>绘制分享卡所需的一份「快照」，全部是纯数据，不依赖 Godot 节点。</summary>
public sealed class ShareCardData
{
    public string Seed = "?";
    public string Kicker = "一次抉择";
    public string Title = "";
    public string Meta = "";

    public int Hp = -1;
    public int MaxHp = -1;
    public int Gold = -1;

    public string[] Deck = Array.Empty<string>();
    public string[] Relics = Array.Empty<string>();
    public string[] Potions = Array.Empty<string>();
    public string Section = "备选与选择";

    public readonly List<ShareOption> Options = new();
    public string? PickedTitle;
    /// <summary>是否已经选完：false = 只看到选项（待选），true = 选完了。</summary>
    public bool Decided;

    /// <summary>本幕 Boss（第二个 Boss 也列在这）。</summary>
    public string? BossLine;

    /// <summary>牌组升级/诅咒统计。</summary>
    public string? DeckStat;

    public string? PotionStat;

    public int Act;
    public int Floor;

    // 地图
    public bool HasMap;
    public readonly List<ShareMapNode> MapNodes = new();
    public readonly HashSet<string> Visited = new();
    public readonly Dictionary<string, int> VisitedFloor = new();
    public int CurCol = -1;
    public int CurRow = -1;
}

public sealed class ShareOption
{
    public string Title = "?";
    public string? Id;
    public bool Picked;
}

public sealed class ShareMapNode
{
    public int Col;
    public int Row;
    public string Type = "Unknown";
    public List<string> Children = new();
}




