using System.Globalization;
using System.Text.Json;

namespace BetterHologram.Recording;

/// <summary>
/// 只读快照：渲染层唯一的输入。字段与 runs/&lt;seed&gt;.json 一一对应，
/// 解析失败只丢这一张卡，不影响采集。
/// </summary>
/// <summary>快照版本不受支持。schema 是硬门槛，不是标签：读到不认识的版本必须丢卡并留痕。</summary>
public sealed class SchemaUnsupportedException : Exception
{
    public int Found { get; }
    public int Supported { get; }
    /// <summary>与 Missing.reason 对齐：版本不支持属于 ParseError，不是"没采到"。</summary>
    public MissingReason Reason => MissingReason.ParseError;
    public SchemaUnsupportedException(int found, int supported)
        : base($"不支持的快照版本 schema={found}（本版最多支持 {supported}），已丢弃这张卡")
    {
        Found = found;
        Supported = supported;
    }
}

public sealed class RunSnapshot
{
    /// <summary>本版能读的最高 schema。写入侧 Recorder.BuildJson 必须与它一致。</summary>
    public const int CurrentSchema = 3;

    public MetaSnap Meta = new();
    public List<FloorSnap> Floors = new();
    public List<ChoiceSnap> Choices = new();
    public List<ShopSnap> Shops = new();
    public List<MapSnap> Map = new();

    public sealed class MetaSnap
    {
        public string? Seed;
        public string? Character;
        public int Ascension;
        public string? GameMode;
        public bool GameOver;
        public string? BossLine;
        public string? DeckStat;
        public string? PotionStat;
    }

    public sealed class FloorSnap
    {
        public int Floor;
        public int Act;
        public string? RoomType;
        public string? RoomId;
        public int Col = -1;
        public int Row = -1;
        public int Hp = -1;
        public int MaxHp = -1;
        public int Gold = -1;
        public List<OptionSnap> Deck = new();
        public List<OptionSnap> Relics = new();
        public List<OptionSnap> Potions = new();
    }

    public sealed class OptionSnap
    {
        public string? Id;
        public string? Title;
        public string? Key;
        public int Occurrence;
        public string? Price;   // 商店专用，已格式化成 "45" 这种
    }

    public sealed class ChoiceSnap
    {
        public string Kind = "unknown";
        public int Floor;
        public string? RoomId;
        public string? Picked;
        public string? ChosenKey;
        public string? ChosenTitle;
        public bool Corrupt;
        public string? Note;
        public List<OptionSnap> Options = new();
    }

    public sealed class ShopSnap
    {
        public int Floor;
        public List<OptionSnap> Stock = new();
        public List<string> Purchases = new();
    }

    public sealed class MapSnap
    {
        public int Act;
        public int Col = -1;
        public int Row = -1;
        public string? Type;
        public List<string> Children = new();
    }

    public static RunSnapshot Parse(string json)
    {
        var snap = new RunSnapshot();
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;

        // 版本必须是硬门槛：旧逻辑写了 schema 却没人读，等于版本号只是标签。
        var schema = root.TryGetProperty("schema", out var sv) && sv.ValueKind == JsonValueKind.Number
            ? sv.GetInt32()
            : 0;
        if (schema > CurrentSchema) throw new SchemaUnsupportedException(schema, CurrentSchema);

        if (root.TryGetProperty("meta", out var meta))
        {
            snap.Meta.Seed = Str(meta, "seed");
            snap.Meta.Character = Str(meta, "character");
            snap.Meta.Ascension = Int(meta, "ascension");
            snap.Meta.GameMode = Str(meta, "gameMode");
            snap.Meta.GameOver = Bool(meta, "gameOver");
            snap.Meta.BossLine = Str(meta, "bossLine");
            snap.Meta.DeckStat = Str(meta, "deckStat");
            snap.Meta.PotionStat = Str(meta, "potionStat");
        }

        foreach (var f in Arr(root, "floors"))
        {
            snap.Floors.Add(new FloorSnap
            {
                Floor = Int(f, "floor"),
                Act = Int(f, "act"),
                RoomType = Str(f, "roomType"),
                RoomId = Str(f, "roomId"),
                Col = Int(f, "col", -1),
                Row = Int(f, "row", -1),
                Hp = Int(f, "hp", -1),
                MaxHp = Int(f, "maxHp", -1),
                Gold = Int(f, "gold", -1),
                Deck = Opts(f, "deck"),
                Relics = Opts(f, "relics"),
                Potions = Opts(f, "potions"),
            });
        }

        foreach (var c in Arr(root, "choices"))
        {
            snap.Choices.Add(new ChoiceSnap
            {
                Kind = Str(c, "kind") ?? "unknown",
                Floor = Int(c, "floor"),
                RoomId = Str(c, "roomId"),
                Picked = Str(c, "picked"),
                ChosenKey = Str(c, "chosenKey"),
                ChosenTitle = Str(c, "chosenTitle"),
                Corrupt = Bool(c, "corrupt"),
                Note = Str(c, "note"),
                Options = Opts(c, "options"),
            });
        }

        foreach (var s in Arr(root, "shops"))
        {
            var shop = new ShopSnap { Floor = Int(s, "floor") };
            foreach (var item in Arr(s, "stock"))
            {
                shop.Stock.Add(new OptionSnap
                {
                    Id = Str(item, "id"),
                    Title = Str(item, "title"),
                    Price = item.TryGetProperty("price", out var pr) && pr.ValueKind == JsonValueKind.Number
                        ? pr.GetDecimal().ToString("0", CultureInfo.InvariantCulture)
                        : null,
                });
            }
            foreach (var p in Arr(s, "purchases"))
                if (p.ValueKind == JsonValueKind.String) shop.Purchases.Add(p.GetString()!);
            snap.Shops.Add(shop);
        }

        foreach (var m in Arr(root, "map"))
        {
            var node = new MapSnap
            {
                Act = Int(m, "act"),
                Col = Int(m, "col", -1),
                Row = Int(m, "row", -1),
                Type = Str(m, "type"),
            };
            foreach (var ch in Arr(m, "children"))
                if (ch.ValueKind == JsonValueKind.String) node.Children.Add(ch.GetString()!);
            snap.Map.Add(node);
        }

        return snap;
    }

    private static IEnumerable<JsonElement> Arr(JsonElement parent, string name)
    {
        if (!parent.TryGetProperty(name, out var e) || e.ValueKind != JsonValueKind.Array) yield break;
        foreach (var item in e.EnumerateArray()) yield return item;
    }

    private static List<OptionSnap> Opts(JsonElement parent, string name)
    {
        var list = new List<OptionSnap>();
        foreach (var o in Arr(parent, name))
        {
            list.Add(new OptionSnap
            {
                Id = Str(o, "id"),
                Title = Str(o, "title"),
                Key = Str(o, "key"),
                Occurrence = Int(o, "occurrence"),
            });
        }
        return list;
    }

    private static string? Str(JsonElement e, string name)
        => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    private static int Int(JsonElement e, string name, int fallback = 0)
        => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i) ? i : fallback;

    private static bool Bool(JsonElement e, string name)
        => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.True;
}
