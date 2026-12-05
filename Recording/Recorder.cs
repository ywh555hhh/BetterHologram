using System.Collections;
using System.Globalization;
using System.Linq;
using System.Reflection;
using System.Text;
using HarmonyLib;
using MegaCrit.Sts2.Core.Hooks;

namespace BetterHologram.Recording;

/// <summary>
/// The real recorder. Hooks a small set of game events, keeps an in-memory
/// document for the current run, and rewrites it to disk after every change.
/// Everything goes through reflection and is wrapped in try/catch: a mod that
/// crashes the run is worse than a mod that misses a field.
/// </summary>
public static class Recorder
{
    private static readonly string[] HookNames =
    {
        "BeforeRoomEntered",
        "AfterRoomEntered",
        "AfterMapGenerated",
        "ModifyCardRewardAlternatives",
        "TryModifyCardRewardOptions",
        "BeforeCombatRewardOffered",
        "AfterRewardTaken",
        "ModifyMerchantPrice",
        "AfterItemPurchased",
        "ModifyRestSiteOptions",
        "AfterActEntered",
        "AfterRestSiteHeal",
        "AfterRestSiteSmith",
        "AfterModifyingCardRewardOptions",
        "AfterPotionProcured",
        "AfterPotionUsed",
        "AfterPotionDiscarded",
    };

    [ThreadStatic] private static int _depth;

    private static readonly object Gate = new();
    private static bool _dirty;

    // 关键事件：低频、语义重要，立即落盘
    private static bool IsKeyHook(string name) => name is
        "BeforeOptionChosen" or "BeforeCombatRewardOffered" or "AfterRewardTaken"
        or "AfterMapGenerated" or "BeforeRoomEntered" or "AfterRoomEntered"
        or "AfterActEntered" or "AfterItemPurchased" or "AfterRestSiteHeal" or "AfterRestSiteSmith";
    private static bool _attached;

    // ---------- document ----------

    private sealed class FloorRow
    {
        public int Floor;
        public int Act;
        public string? Type;
        public string? RoomType;
        public string? RoomId;
        public int Col = -1;
        public int Row = -1;
        public int Hp = -1;
        public int Gold = -1;
        public int MaxHp = -1;
        public List<OptionRow> Deck = new();
        public List<OptionRow> Relics = new();
        public List<OptionRow> PotionsHeld = new();
    }

    private sealed class OptionRow
    {
        public string? Id;          // 主键：Relic.ModelId / TextKey / HistoryName 派生 id
        public string? Title;       // 展示名，可升级（id -> 真标题）
        public string? Kind;
        public string? Key;         // 稳定键 = Id#Occurrence，本事件内唯一
        /// <summary>归一前的原始 id（用于检测"压平"）。不参与序列化。</summary>
        public string? RawId;
        public int Occurrence;      // 同一主键在本事件里第几次出现
    }

    private sealed class ChoiceRow
    {
        public string Kind = "unknown";
        public int Floor;
        public string? RoomId;
        public List<OptionRow> Options = new();   // 只增不删的候选账本
        public string? Picked;                     // 兼容投影（其它抉择类型仍用它）
        public string? ChosenKey;                  // 选择事实（事件/先古的唯一真源）
        public string? ChosenTitle;                // 选择瞬间的标题快照
        public string? Phase;                      // Open / PageTurned / Closed
        public bool Corrupt;                       // 旧档污染标记，不做猜测修复
        public string? Note;
    }

    private sealed class ShopRow
    {
        public int Floor;
        public int GoldIn = -1;
        public int GoldOut = -1;
        public List<OptionRow> Stock = new();
        public List<string> Purchases = new();
    }

    private sealed class MapNodeRow
    {
        public int Act;
        public int Col;
        public int Row;
        public string? Type;
        public List<string> Children = new();
    }

    private sealed class PotionRow
    {
        public int Floor;
        public string Action = "gained";
        public string? Id;
        public string? Title;
        public string? Target;
    }

    private static readonly List<FloorRow> Floors = new();
    private static readonly List<ChoiceRow> Choices = new();
    private static readonly List<ShopRow> Shops = new();
    private static readonly List<PotionRow> Potions = new();
    private static readonly List<MapNodeRow> MapNodes = new();
    private static readonly List<string> Warnings = new();

    private static string? _seedString;
    private static long _seed;
    private static string? _character;
    private static int _ascension;
    private static string? _gameMode;
    private static readonly DateTime StartedAt = DateTime.Now;
    private static bool _gameOver;

    private static readonly Dictionary<string, decimal> PriceById = new();
    private static ShopRow? _openShop;
    private static ChoiceRow? _pendingCardChoice;
    private static readonly HashSet<string> DeckIdsSeen = new();
    private static bool _deckBaselineTaken;
    private static readonly HashSet<string> RelicIdsSeen = new();
    private static bool _relicBaselineTaken;
    private static string? _loadedSeed;

    // ---------- paths ----------

    private static string Dir
    {
        get
        {
            var dir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "SlayTheSpire2", "BetterHologram", "runs");
            Directory.CreateDirectory(dir);
            return dir;
        }
    }

    public static void Attach(Harmony harmony)
    {
        if (_attached) return;
        _attached = true;

        var postfix = new HarmonyMethod(typeof(Recorder).GetMethod(
            nameof(OnHook),
            BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic));

        int ok = 0, fail = 0;
        foreach (var name in HookNames)
        {
            foreach (var m in typeof(Hook)
                         .GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance)
                         .Where(x => x.Name == name))
            {
                try { harmony.Patch(m, postfix: postfix); ok++; }
                catch (Exception ex) { fail++; Warn($"patch {name}: {ex.GetType().Name} {ex.Message}"); }
            }
        }

        TryPatchOptionChosen(harmony, postfix, ref ok, ref fail);

        Console.WriteLine($"[BetterHologram] recorder attached, patched={ok}, failed={fail}");
        Warn($"attached patched={ok} failed={fail}");
        Save();
    }

    // ---------- dispatch ----------

    public static void OnHook(object[] __args, MethodBase __originalMethod)
    {
        if (_depth > 0) return;
        _depth++;
        // 记住当前 RunState 引用，导出时用实时牌组/遗物快照
        if (__args != null)
        {
            foreach (var a in __args)
            {
                if (a != null && a.GetType().Name == "RunState")
                {
                    _lastRun = a;
                    break;
                }
            }
        }
        try
        {
            switch (__originalMethod.Name)
            {
                case "BeforeRoomEntered": OnEnter(__args, before: true); break;
                case "AfterRoomEntered": OnEnter(__args, before: false); break;
                case "AfterMapGenerated": OnMapGenerated(__args); break;
                case "ModifyCardRewardAlternatives": OnCardReward(__args); break;
                case "BeforeCombatRewardOffered": OnRewardsOffered(__args); break;
            case "AfterRewardTaken": OnRewardTaken(__args); break;
                case "BeforeOptionChosen": OnOptionChosen(__args); break;
                case "ModifyMerchantPrice": OnMerchantPrice(__args); break;
                case "AfterItemPurchased": OnItemPurchased(__args); break;
                case "ModifyRestSiteOptions": OnRestOptions(__args); break;
                case "AfterActEntered": OnActEntered(__args); break;
                case "AfterRestSiteHeal":
                case "AfterRestSiteSmith": OnRestUsed(__args, __originalMethod.Name); break;
                case "AfterPotionProcured": OnPotion(__args, "gained"); break;
                case "AfterPotionUsed": OnPotion(__args, "used"); break;
                case "AfterPotionDiscarded": OnPotion(__args, "discarded"); break;
            }

            Save();
        }
        catch (Exception ex)
        {
            Warn($"{__originalMethod.Name}: {ex.GetType().Name} {ex.Message}");
            Save();
        }
        finally
        {
            _depth--;
        }
    }

    // ---------- run / floors ----------

    private static void OnEnter(object[] args, bool before)
    {
        var run = Arg(args, 0);
        var room = Arg(args, 1);
        if (run == null) return;

        ReadMeta(run);

        if (before)
        {
            var floor = new FloorRow
            {
                Act = IntProp(run, "CurrentActIndex", 0),
                Floor = IntProp(run, "TotalFloor", Floors.Count + 1),
                Type = Str(Prop(run, "CurrentMapPoint"), "PointType"),
                RoomType = Str(room, "RoomType"),
                RoomId = ModelId(Prop(room, "ModelId")),
                Hp = PlayerHp(run, true),
                Gold = IntProp(PlayerOf(run), "Gold", -1),
                MaxHp = PlayerHp(run, false),
            };

            var coord = Prop(Prop(run, "MapLocation"), "coord") ?? Prop(run, "CurrentMapCoord");
            floor.Col = IntProp(coord, "col", -1);
            floor.Row = IntProp(coord, "row", -1);

            var prev = Floors.Count > 0 ? Floors[^1] : null;
            if (prev != null && prev.Floor == floor.Floor && prev.Col == floor.Col && prev.Row == floor.Row && prev.Type == floor.Type)
            {
                prev.Hp = floor.Hp;
                prev.Gold = floor.Gold;
                prev.MaxHp = floor.MaxHp;
                return;
            }

            SnapshotPlayer(run, floor);
            Floors.Add(floor);
            CloseShop(floor.Gold);
            var rt = floor.RoomType;
            _openShop = null;
            if (rt is "Merchant" or "Shop") EnsureShop(run, floor.Floor, floor.Gold);
            TrackRelics(run, floor);
            return;
        }

        if (Floors.Count > 0)
        {
            var last = Floors[^1];
            if (last.RoomId == null) last.RoomId = ModelId(Prop(room, "ModelId"));
            if (last.Hp < 0) last.Hp = IntProp(PlayerOf(run), "CurrentHp", -1);
        }

        var roomType = Str(room, "RoomType");
        if (_openShop != null && roomType is "Merchant" or "Shop")
        {
            ReadShopStock(room, run);
        }

        if (roomType == "Event")
        {
            ReadEventOptions(room, run);
        }

        TakeDeckBaseline(run);
        if (BoolProp(run, "IsGameOver")) _gameOver = true;
    }

    private static void OnActEntered(object[] args)
    {
        var run = Arg(args, 0);
        if (run == null) return;
        ReadMeta(run);
    }

    private static void ReadMeta(object run)
    {
        var rng = Prop(run, "Rng");
        var liveSeed = Str(rng, "StringSeed");
        if (_seedString != null && liveSeed != null && liveSeed != _seedString) ResetForNewRun();
        if (_seedString == null) _seedString = liveSeed;
        if (_seed == 0) _seed = LongProp(rng, "Seed", 0);
        if (liveSeed != null && _loadedSeed != liveSeed && Choices.Count == 0)
        {
            _loadedSeed = liveSeed;
            LoadRunFromDisk(liveSeed);
        }

        var player = PlayerOf(run);
        _character ??= Str(Prop(player, "Character"), "Id", "Name", "ShortTitle");
        if (_ascension == 0) _ascension = IntProp(run, "AscensionLevel", 0);
        _gameMode ??= Str(run, "GameMode");
    }

    /// <summary>
    /// 继续游戏会把内存里的记录清空（新进程），但 JSON 里还在。
    /// 首次拿到这一局的种子时，把已有记录读回来，避免「已经选过」却显示「待选择」。
    /// </summary>
    private static void LoadRunFromDisk(string seed)
    {
        try
        {
            var path = Path.Combine(Dir, Sanitize(seed) + ".json");
            if (!File.Exists(path)) return;

            using var doc = System.Text.Json.JsonDocument.Parse(File.ReadAllText(path));
            var root = doc.RootElement;

            if (root.TryGetProperty("choices", out var ch) && ch.ValueKind == System.Text.Json.JsonValueKind.Array)
            {
                foreach (var c in ch.EnumerateArray())
                {
                    var row = new ChoiceRow
                    {
                        Kind = c.TryGetProperty("kind", out var k) && k.ValueKind == System.Text.Json.JsonValueKind.String ? k.GetString() ?? "unknown" : "unknown",
                        Floor = c.TryGetProperty("floor", out var fl) && fl.ValueKind == System.Text.Json.JsonValueKind.Number ? fl.GetInt32() : 0,
                        RoomId = c.TryGetProperty("roomId", out var rid) && rid.ValueKind == System.Text.Json.JsonValueKind.String ? rid.GetString() : null,
                        Picked = c.TryGetProperty("picked", out var pk) && pk.ValueKind == System.Text.Json.JsonValueKind.String ? pk.GetString() : null,
                        Note = c.TryGetProperty("note", out var nt) && nt.ValueKind == System.Text.Json.JsonValueKind.String ? nt.GetString() : null,
                        ChosenKey = c.TryGetProperty("chosenKey", out var ck) && ck.ValueKind == System.Text.Json.JsonValueKind.String ? ck.GetString() : null,
                        ChosenTitle = c.TryGetProperty("chosenTitle", out var ct) && ct.ValueKind == System.Text.Json.JsonValueKind.String ? ct.GetString() : null,
                    };
                    if (c.TryGetProperty("options", out var ops) && ops.ValueKind == System.Text.Json.JsonValueKind.Array)
                    {
                        foreach (var o in ops.EnumerateArray())
                        {
                            row.Options.Add(new OptionRow
                            {
                                Id = o.TryGetProperty("id", out var oid) && oid.ValueKind == System.Text.Json.JsonValueKind.String ? oid.GetString() : null,
                                Title = o.TryGetProperty("title", out var ot) && ot.ValueKind == System.Text.Json.JsonValueKind.String ? ot.GetString() : null,
                                Kind = o.TryGetProperty("kind", out var ok) && ok.ValueKind == System.Text.Json.JsonValueKind.String ? ok.GetString() : null,
                            });
                        }
                    }
                    if (row.Picked != null && row.Picked.Contains("PROCEED", StringComparison.OrdinalIgnoreCase))
                    {
                        row.Picked = null; row.ChosenKey = null; row.Corrupt = true;
                    }
                    if (row.Options.Count == 0 && (row.Kind == "event" || row.Kind == "ancient")) row.Corrupt = true;
                    row.Options.RemoveAll(x => (x.Id ?? "").Contains("PROCEED", StringComparison.OrdinalIgnoreCase)
                                               || (x.Kind ?? "").Contains("proceed", StringComparison.OrdinalIgnoreCase));
                    Choices.Add(row);
                }
            }

            if (root.TryGetProperty("map", out var mp) && mp.ValueKind == System.Text.Json.JsonValueKind.Array && MapNodes.Count == 0)
            {
                foreach (var n in mp.EnumerateArray())
                {
                    var row = new MapNodeRow
                    {
                        Act = n.TryGetProperty("act", out var a) && a.ValueKind == System.Text.Json.JsonValueKind.Number ? a.GetInt32() : 0,
                        Col = n.TryGetProperty("col", out var co) && co.ValueKind == System.Text.Json.JsonValueKind.Number ? co.GetInt32() : -1,
                        Row = n.TryGetProperty("row", out var ro) && ro.ValueKind == System.Text.Json.JsonValueKind.Number ? ro.GetInt32() : -1,
                        Type = n.TryGetProperty("type", out var ty) && ty.ValueKind == System.Text.Json.JsonValueKind.String ? ty.GetString() : null,
                    };
                    if (n.TryGetProperty("children", out var cd) && cd.ValueKind == System.Text.Json.JsonValueKind.Array)
                        foreach (var c in cd.EnumerateArray())
                            if (c.ValueKind == System.Text.Json.JsonValueKind.String) row.Children.Add(c.GetString()!);
                    MapNodes.Add(row);
                }
            }

            if (root.TryGetProperty("meta", out var meta))
            {
                if (_character == null && meta.TryGetProperty("character", out var chr) && chr.ValueKind == System.Text.Json.JsonValueKind.String)
                    _character = chr.GetString();
                if (meta.TryGetProperty("ascension", out var asc) && asc.ValueKind == System.Text.Json.JsonValueKind.Number)
                    _ascension = asc.GetInt32();
            }

            RebuildOptionKeys();
            Warn($"loaded previous record {seed}: choices={Choices.Count} map={MapNodes.Count} corrupt={Choices.Count(c => c.Corrupt)}");
        }
        catch (Exception ex)
        {
            Warn($"load record failed: {ex.Message}");
        }
    }

    private static void OnMapGenerated(object[] args)
    {
        var run = Arg(args, 0);
        var map = Arg(args, 1);
        var actIndex = args.Length > 2 ? ToInt(Arg(args, 2), -1) : IntProp(run, "CurrentActIndex", 0);
        if (map == null) return;

        MapNodes.RemoveAll(n => n.Act == actIndex);

        // ActMap exposes no node list, only entry points. Walk the graph instead.
        var roots = new List<object?>();
        foreach (var n in new[] { "StartingMapPoint", "startMapPoints", "StartMapPoints", "BossMapPoint", "SecondBossMapPoint" })
            roots.AddRange(Enumerate(Prop(map, n)));

        var visited = new HashSet<string>();
        var queue = new Queue<object?>(roots);
        while (queue.Count > 0)
        {
            var node = queue.Dequeue();
            if (node == null) continue;

            var coord = Prop(node, "coord", "Coord");
            var col = IntProp(coord, "col", -1);
            var rowN = IntProp(coord, "row", -1);
            if (col < 0 || rowN < 0 || !visited.Add($"{col},{rowN}")) continue;

            var row = new MapNodeRow
            {
                Act = actIndex,
                Col = col,
                Row = rowN,
                Type = Str(node, "PointType", "Type"),
            };

            foreach (var child in Enumerate(Prop(node, "Children")))
            {
                var cc = Prop(child, "coord", "Coord");
                var ccol = IntProp(cc, "col", -1);
                var crow = IntProp(cc, "row", -1);
                row.Children.Add($"{ccol},{crow}");
                if (ccol >= 0 && crow >= 0) queue.Enqueue(child);
            }

            MapNodes.Add(row);
        }

        if (MapNodes.Count == 0) Warn($"map[{actIndex}] unreachable from start; ActMap props: {PropNames(map)}");
    }

    /// <summary>
    /// 地图的兜底来源：ActModel.SavedMap 里已经是扁平的点表（Coord / PointType / ChildCoords），
    /// 不用从起点 BFS。新开一局时「重置」可能把刚拍到的地图清掉，这里在导出时按需重建。
    /// </summary>
    public static void EnsureMap()
    {
        try
        {
            if (MapNodes.Count > 0) return;
            var run = _lastRun;
            if (run == null) return;

            var acts = Enumerate(Prop(run, "Acts")).ToList();
            var idx = IntProp(run, "CurrentActIndex", 0);
            var act = acts.Count > idx ? acts[idx] : (acts.Count > 0 ? acts[0] : null);
            if (idx < 0 || idx >= Math.Max(1, acts.Count)) idx = 0;

            var saved = Prop(act, "SavedMap");
            if (saved == null)
            {
                Warn($"ensureMap: act[{idx}] has no SavedMap; props: {PropNames(act)}");
                return;
            }

            var pts = Enumerate(Prop(saved, "Points")).ToList();
            MapNodes.RemoveAll(n => n.Act == idx);
            foreach (var pt in pts)
            {
                if (pt == null) continue;
                var coord = Prop(pt, "Coord", "coord");
                var col = IntProp(coord, "col", -1);
                var rowN = IntProp(coord, "row", -1);
                if (col < 0 || rowN < 0) continue;

                var row = new MapNodeRow
                {
                    Act = idx,
                    Col = col,
                    Row = rowN,
                    Type = Str(pt, "PointType", "Type"),
                };
                foreach (var c in Enumerate(Prop(pt, "ChildCoords", "Children")))
                {
                    var cc = Prop(c, "col", "Coord") ?? c;
                    row.Children.Add($"{IntProp(cc, "col", -1)},{IntProp(cc, "row", -1)}");
                }
                MapNodes.Add(row);
            }

            if (MapNodes.Count == 0) Warn($"ensureMap: SavedMap of act[{idx}] yielded 0 points");
        }
        catch { }
    }

    /// <summary>ActMap keeps its points somewhere; find the collection whose items carry a coord.</summary>
    private static List<object?>? ActMapNodes(object? map)
    {
        if (map == null) return null;

        foreach (var direct in new[] { "Nodes", "Points", "MapPoints", "AllPoints", "AllMapPoints", "PointsByCoord", "NodeDict", "Map" })
        {
            var v = Prop(map, direct);
            var items = Enumerate(v).ToList();
            if (items.Count > 0 && items.Any(i => i != null && Prop(i, "coord", "Coord") != null)) return items;
        }

        foreach (var p in map.GetType().GetProperties(BindingFlags.Public | BindingFlags.Instance))
        {
            if (p.GetIndexParameters().Length > 0) continue;
            if (!typeof(IEnumerable).IsAssignableFrom(p.PropertyType)) continue;
            object? v;
            try { v = p.GetValue(map); } catch { continue; }
            var items = Enumerate(v).ToList();
            if (items.Count > 0 && items.Any(i => i != null && Prop(i, "coord", "Coord") != null)) return items;
        }

        return null;
    }

    private static string PropNames(object? o)
    {
        if (o == null) return "null";
        var names = new List<string>();
        foreach (var p in o.GetType().GetProperties(BindingFlags.Public | BindingFlags.Instance))
        {
            if (p.GetIndexParameters().Length > 0) continue;
            names.Add(p.Name);
            if (names.Count >= 24) break;
        }
        return string.Join(",", names);
    }

    // ---------- card rewards ----------

    private static void OnCardReward(object[] args)
    {
        var run = Arg(args, 0);
        var reward = Arg(args, 2);
        var floor = IntProp(run, "TotalFloor", Floors.Count);

        var choice = new ChoiceRow { Kind = "card_reward", Floor = floor, RoomId = CurrentRoomId(run) };

        var cards = FindCardList(reward);
        foreach (var card in cards)
        {
            choice.Options.Add(new OptionRow
            {
                Id = ModelIdOf(card) ?? ModelId(Prop(card, "ModelId")),
                Title = TitleOf(card),
            });
        }

        if (choice.Options.Count == 0)
        {
            Warn("card reward with no readable cards");
            return;
        }

        var existing = Choices.LastOrDefault(c => c.Kind == "card_reward" && c.Floor == floor && c.Picked == null);
        if (existing != null && existing.Options.Count == choice.Options.Count)
        {
            _pendingCardChoice = existing;
            return;
        }

        _pendingCardChoice = choice;
        Choices.Add(choice);
    }

    /// <summary>
    /// 战斗奖励一「摆出来」的时刻：RewardsSet.Rewards 里每个遗物奖励都带 Relic。
    /// 这是遗物候选唯一能被看到的时机（存档与日志只记结果，不记 offered）。
    /// </summary>
    private static void OnRewardsOffered(object[] args)
    {
        var rewardsSet = Arg(args, 0);
        var run = Arg(args, 1) ?? _lastRun;
        if (rewardsSet == null) return;

        var floor = IntProp(run, "TotalFloor", Floors.Count);
        var roomId = CurrentRoomId(run);

        var candidates = new List<(string Id, string? Title)>();
        foreach (var r in Enumerate(Prop(rewardsSet, "Rewards")))
        {
            if (r == null) continue;
            var relic = Prop(r, "Relic");
            if (relic == null) continue; // 只收遗物奖励；金/卡/药水各有自己的路径
            var id = ModelIdOf(relic) ?? Str(r, "PredeterminedModelId") ?? ModelId(Prop(r, "PredeterminedModelId"));
            var title = TitleOf(relic);
            if (id == null && title == null) continue;
            candidates.Add((id ?? title!, title));
        }

        if (candidates.Count == 0) return;

        var row = Choices.LastOrDefault(c => c.Kind == "relic" && c.Floor == floor && c.RoomId == roomId);
        if (row == null)
        {
            row = new ChoiceRow { Kind = "relic", Floor = floor, RoomId = roomId };
            Choices.Add(row);
        }

        foreach (var c in candidates)
        {
            if (row.Options.Any(x => x.Id == c.Id)) continue;
            var occ = row.Options.Count(x => x.Id == c.Id);
            row.Options.Add(new OptionRow { Id = c.Id, Title = c.Title ?? c.Id, Occurrence = occ, Key = $"{c.Id}#{occ}" });
        }

        if (row.Picked == null) row.Phase = "Open";
        Warn($"relic rewards offered f{floor} room={roomId}: {row.Options.Count} candidates");
    }

    private static void OnRewardTaken(object[] args)
    {
        var run = Arg(args, 0);
        var reward = Arg(args, 2);
        if (reward == null) return;

        var floor = IntProp(run, "TotalFloor", Floors.Count);
        var takenId = ModelIdOf(reward) ?? Str(reward, "Id");
        var takenType = Str(reward, "RewardType", "Type") ?? ShortType(reward);

        // Card pick: found via the deck card whose floor-added matches this floor.
        var player = PlayerOf(run);
        var pickedCard = null as object;
        foreach (var card in DeckCards(player))
        {
            var id = ModelIdOf(card);
            if (id == null || DeckIdsSeen.Contains(id)) continue;
            if (IntProp(card, "FloorAddedToDeck", floor) != floor) continue;
            pickedCard = card;
            break;
        }
        if (pickedCard != null) DeckIdsSeen.Add(ModelIdOf(pickedCard)!);

        if (pickedCard != null)
        {
            var target = Choices.LastOrDefault(c => c.Kind == "card_reward" && c.Floor == floor && c.Picked == null)
                         ?? Choices.LastOrDefault(c => c.Kind == "card_reward" && c.Floor == floor);
            if (target != null)
            {
                target.Picked = ModelIdOf(pickedCard);
            }
            else
            {
                Choices.Add(new ChoiceRow
                {
                    Kind = "card_reward",
                    Floor = floor,
                    RoomId = CurrentRoomId(run),
                    Picked = ModelIdOf(pickedCard),
                    Note = "options not captured",
                });
            }
            _pendingCardChoice = null;
            return;
        }

        var isRelic = takenType != null && takenType.Contains("Relic", StringComparison.OrdinalIgnoreCase);
        if (!isRelic) return; // gold / potion / skip: not part of v1 choices

        // A relic taken on an event floor is the answer to that event's options.
        var evRow = Choices.LastOrDefault(c => c.Floor == floor && c.Kind == "event"
                                              && c.Picked == null && c.Options.Count > 0);
        if (evRow != null)
        {
            evRow.Picked = takenId;
            return;
        }

        var roomId = CurrentRoomId(run);
        var row = Choices.LastOrDefault(c => c.Kind == "relic" && c.Floor == floor
                                          && c.RoomId == roomId && c.Picked == null)
                  ?? Choices.LastOrDefault(c => c.Kind == "relic" && c.Floor == floor && c.RoomId == roomId);

        if (row == null)
        {
            row = new ChoiceRow { Kind = "relic", Floor = floor, RoomId = roomId };
            Choices.Add(row);

            var offers = FindModelList(reward, "Relic", "Model", "Items");
            foreach (var o in offers)
            {
                var oid = ModelIdOf(o) ?? ModelId(Prop(o, "ModelId"));
                if (oid == null) continue;
                var occ = row.Options.Count(x => x.Id == oid);
                row.Options.Add(new OptionRow { Id = oid, Title = TitleOf(o), Occurrence = occ, Key = $"{oid}#{occ}" });
            }
        }

        row.Picked = takenId;
        row.ChosenTitle = TitleOf(Prop(reward, "Relic")) ?? row.ChosenTitle;
        row.Phase = "Closed";
    }

    // ---------- shop ----------

    private static void ReadShopStock(object room, object run)
    {
        if (_openShop == null) return;

        var inventory = Prop(room, "Inventory", "MerchantInventory")
                        ?? FindByTypeName(room, "MerchantInventory")
                        ?? FindByTypeName(Prop(run, "CurrentRoom"), "MerchantInventory")
                        ?? Prop(run, "MerchantInventory");
        if (inventory == null)
        {
            // The shelf is normally rebuilt from the price hook; scraping the inventory
            // object is only an optional shortcut, so a miss here is not worth a warning.
            return;
        }

        // Walk every collection on the inventory and classify entries by their type name.
        foreach (var p in inventory.GetType().GetProperties(BindingFlags.Public | BindingFlags.Instance))
        {
            if (p.GetIndexParameters().Length > 0) continue;
            if (!typeof(IEnumerable).IsAssignableFrom(p.PropertyType)) continue;
            object? v;
            try { v = p.GetValue(inventory); } catch { continue; }

            foreach (var item in Enumerate(v))
            {
                var kind = KindOf(item);
                if (kind != null) AddEntry(item, kind);
            }
        }

        if (_openShop.Stock.Count == 0) Warn($"merchant stock empty; inventory props: {PropNames(inventory)}");
    }

    private static string? KindOf(object? item)
    {
        if (item == null) return null;
        var t = ShortType(item);
        if (t.Contains("Removal", StringComparison.OrdinalIgnoreCase)) return "card_removal";
        if (t.Contains("Relic", StringComparison.OrdinalIgnoreCase)) return "relic";
        if (t.Contains("Potion", StringComparison.OrdinalIgnoreCase)) return "potion";
        if (t.Contains("Card", StringComparison.OrdinalIgnoreCase)) return "card";
        return null;
    }

    /// <summary>Find a property whose value's type name contains <paramref name="typeName"/>.</summary>
    private static object? FindByTypeName(object? obj, string typeName)
    {
        if (obj == null) return null;
        foreach (var p in obj.GetType().GetProperties(BindingFlags.Public | BindingFlags.Instance))
        {
            if (p.GetIndexParameters().Length > 0) continue;
            object? v;
            try { v = p.GetValue(obj); } catch { continue; }
            if (v == null) continue;
            var t = v.GetType();
            var name = t.IsGenericType ? t.Name.Split('`')[0] : t.Name;
            if (name.Contains(typeName, StringComparison.OrdinalIgnoreCase)) return v;
        }
        return null;
    }

    private static void AddEntry(object? entry, string kind)
    {
        if (entry == null || _openShop == null) return;
        var id = Str(entry, "Id") ?? ModelIdOf(entry) ?? ModelId(Prop(entry, "ModelId"));
        var item = Prop(entry, "Item", "Model", "Card", "Relic", "Potion", "CardModel") ?? entry;
        var opt = new OptionRow
        {
            Id = id,
            Kind = kind,
            Title = TitleOf(item) ?? kind,
        };
        if (_openShop.Stock.Any(s => s.Id == id && s.Kind == kind)) return;
        _openShop.Stock.Add(opt);
    }

    private static void OnMerchantPrice(object[] args)
    {
        var entry = Arg(args, 2);
        var price = Arg(args, 3);
        if (entry == null) return;
        var id = Str(entry, "Id") ?? ModelIdOf(entry);
        if (id == null) return;
        PriceById[id] = ToDecimal(price, 0m);
        EnsureShop(Arg(args, 0));

        // The price hook fires once per shelf slot, so the shelf can be rebuilt here
        // even when the inventory object is not reachable from the room.
        if (_openShop != null && !_openShop.Stock.Any(s => s.Id == id))
        {
            var item = Prop(entry, "CreationResult", "Item", "Model", "Card", "Relic", "Potion") ?? entry;
            if (!ReferenceEquals(item, entry))
            {
                var inner = Prop(item, "Card", "CardModel", "Model", "Potion", "Relic");
                if (inner != null) item = inner;
            }

            var kind = KindOf(entry) ?? "item";
            _openShop.Stock.Add(new OptionRow
            {
                Id = id,
                Kind = kind,
                Title = TitleOf(item) ?? (kind == "card_removal" ? "删牌服务" : kind),
            });

            if (_openShop.Stock.Count <= 1)
                Warn($"merchant entry: type={ShortType(entry)} props={PropNames(entry)}");
        }
    }

    private static void OnItemPurchased(object[] args)
    {
        var entry = Arg(args, 2);
        var gold = ToInt(Arg(args, 3), 0);
        var id = Str(entry, "Id") ?? ModelIdOf(entry) ?? "?";
        _openShop?.Purchases.Add(gold > 0 ? $"{id} (-{gold})" : id);
    }

    private static void CloseShop(int goldOut)
    {
        if (_openShop == null) return;
        _openShop.GoldOut = goldOut;
        _openShop = null;
    }

    /// <summary>
    /// The row is added to the document as soon as the shop is known about, so the shelf
    /// survives a run that ends inside the shop (there is no "room exited" hook).
    /// </summary>
    private static void EnsureShop(object? run, int? floorNo = null, int? gold = null)
    {
        var f = floorNo ?? IntProp(run, "TotalFloor", Floors.Count);

        if (_openShop != null)
        {
            if (floorNo.HasValue) _openShop.Floor = f;
            if (gold.HasValue) _openShop.GoldIn = gold.Value;
            return;
        }

        _openShop = Shops.FirstOrDefault(s => s.Floor == f && s.GoldOut < 0);
        if (_openShop != null) return;

        _openShop = new ShopRow
        {
            Floor = f,
            GoldIn = gold ?? IntProp(PlayerOf(run), "Gold", -1),
        };
        Shops.Add(_openShop);
    }

    // ---------- events / rest / ancient ----------

    /// <summary>
    /// 事件页的选项是懒生成（GenerateInitialOptionsWrapper 之后才进 CurrentOptions），
    /// 进房钩子那一瞬间经常还是空的。按钮每 0.25 秒轮询时调用这里，
    /// 只要有新选项就并进当前这一层的抉择行，选了谁靠 WasChosen 实时跟。
    /// </summary>
    public static void PollEventOptions()
    {
        try
        {
            var run = _lastRun;
            if (run == null) return;

            var room = Prop(run, "CurrentRoom");
            var ev = EventOf(room);
            if (ev == null) return;

            var floor = IntProp(run, "TotalFloor", Floors.Count);
            var row = Choices.LastOrDefault(c => (c.Kind == "event" || c.Kind == "ancient") && c.Floor == floor);
            if (row == null)
            {
                row = new ChoiceRow
                {
                    Kind = "event",
                    Floor = floor,
                    RoomId = ModelIdOf(ev) ?? CurrentRoomId(run),
                };
                Choices.Add(row);
            }

            var before = row.Options.Count;
            FillOptionsFromEvent(ev, row);
        }
        catch { }
    }

    private static void ReadEventOptions(object room, object run)
    {
        var ev = EventOf(room);
        var evId = ModelIdOf(ev) ?? ModelId(Prop(room, "ModelId"));

        var row = new ChoiceRow
        {
            Kind = "event",
            Floor = IntProp(run, "TotalFloor", Floors.Count),
            RoomId = evId ?? CurrentRoomId(run),
        };

        FillOptionsFromEvent(ev, row);

        if (row.Options.Count == 0)
        {
            row.Note = "options not readable";
            Warn($"event {evId}: options not readable; props={PropNames(ev)}");
        }

        if (Choices.Any(c => c.Kind == "event" && c.Floor == row.Floor
                             && c.RoomId == row.RoomId && c.Options.Count == row.Options.Count)) return;

        Choices.Add(row);
    }

    private static object? EventOf(object? room)
        => Prop(room, "LocalMutableEvent") ?? Prop(room, "CanonicalEvent") ?? Prop(room, "LocalEvent");

    /// <summary>
    /// 事件的候选与已选，唯一真源是 EventModel.CurrentOptions：
    /// 每个 EventOption 自带 Title / IsProceed / IsLocked / WasChosen / Relic，
    /// 所以不用猜集合、不用比较数量、也不用遗物差分去倒推选了什么。
    /// </summary>
    /// <summary>
    /// 候选与已选，真源是 EventModel.CurrentOptions：每个 EventOption 带
    /// Title / Relic / IsProceed / IsLocked / WasChosen。
    /// 注意：玩家点完之后事件会换页（CurrentOptions 只剩「前进」），所以这里只做
    /// 「合并 + 刷新选中状态」，绝不把已经看到的候选清掉。
    /// </summary>
    private static string? PrimaryKeyOf(object option)
    {
        var relic = Prop(option, "Relic");
        if (relic != null)
        {
            var rid = ModelIdOf(relic);
            if (!string.IsNullOrWhiteSpace(rid)) return rid;
        }

        var direct = Str(option, "Id", "Key");
        if (!string.IsNullOrWhiteSpace(direct)) return direct;

        var textKey = Str(option, "TextKey");
        if (!string.IsNullOrWhiteSpace(textKey)) return textKey;

        var hist = EntryFromHistory(Str(option, "HistoryName"));
        if (!string.IsNullOrWhiteSpace(hist)) return hist;

        return NormalizeTitle(OptionTitleOf(option));
    }

    private static string? OptionTitleOf(object option)
    {
        var relic = Prop(option, "Relic");
        var title = relic != null ? TitleOf(relic) : null;
        if (string.IsNullOrWhiteSpace(title)) title = Localized(Prop(option, "Title"));
        return string.IsNullOrWhiteSpace(title) ? null : title;
    }

    private static string NormalizeTitle(string? title)
        => (title ?? "").Trim().Replace(" ", "");

    private static void RebuildOptionKeys()
    {
        foreach (var c in Choices)
        {
            var counts = new Dictionary<string, int>();
            foreach (var o in c.Options)
            {
                var pk = o.Id ?? NormalizeTitle(o.Title);
                if (string.IsNullOrEmpty(pk)) pk = "?";
                o.Id = pk;
                counts.TryGetValue(pk, out var n);
                counts[pk] = n + 1;
                o.Occurrence = n;
                o.Key = $"{pk}#{n}";
            }

            // 旧档只有 picked 字符串时，把它迁移成 ChosenKey
            if (c.ChosenKey == null && c.Picked != null)
            {
                var hit = c.Options.FirstOrDefault(o => o.Id == c.Picked || o.Title == c.Picked);
                if (hit != null) c.ChosenKey = hit.Key;
                if (c.ChosenTitle == null) c.ChosenTitle = c.Picked;
            }
            else if (c.ChosenKey != null && !c.Options.Any(o => o.Key == c.ChosenKey))
            {
                var byTitle = c.Options.FirstOrDefault(o => c.ChosenTitle != null && o.Title == c.ChosenTitle);
                if (byTitle != null) c.ChosenKey = byTitle.Key;
            }
        }
    }

    /// <summary>
    /// 观察 reducer：CurrentOptions 只回答「现在看到什么」，这里只做
    /// 「追加未见过的候选 + 标题升级 + WasChosen 兜底补录选择」。
    /// 绝不删除、绝不重建、绝不因为读空而清空——翻页后 CurrentOptions 只剩「前进」，
    /// 历史候选与选择都留在账本里。
    /// </summary>
    private static void FillOptionsFromEvent(object? ev, ChoiceRow row)
    {
        if (ev == null) return;

        var live = new List<object?>();
        foreach (var item in Enumerate(Prop(ev, "CurrentOptions") ?? Prop(ev, "GeneratedOptions"))) live.Add(item);
        if (live.Count == 0) return;

        var sawNonProceed = false;
        var pageIndex = new Dictionary<string, int>();
        foreach (var o in live)
        {
            if (o == null) continue;
            if (BoolProp(o, "IsProceed")) continue; // 「前进」是翻页按钮，不是候选
            sawNonProceed = true;

            var rawId = Str(o, "Id", "Key");
            var primary = PrimaryKeyOf(o);
            var title = OptionTitleOf(o);

            // Occurrence = 该 Id 在「当前这一页候选」里的出现序号；
            // 同一页重复观察映射到同一实例，Key 不变。
            pageIndex.TryGetValue(primary, out var idx);
            pageIndex[primary] = idx + 1;

            var existing = row.Options.Where(x => x.Id == primary).ElementAtOrDefault(idx);
            if (existing == null)
            {
                var occ = row.Options.Count(x => x.Id == primary);
                var rec = new OptionRow
                {
                    Id = primary,
                    RawId = rawId,
                    Title = title ?? primary ?? "?",
                    Kind = null,
                    Occurrence = occ,
                    Key = $"{primary}#{occ}",
                };
                row.Options.Add(rec);
                existing = rec;
            }
            else if (!string.IsNullOrWhiteSpace(title) && title != primary
                     && (string.IsNullOrWhiteSpace(existing.Title) || existing.Title == existing.Id))
            {
                existing.Title = title!; // 只做标题升级，不动键
            }

            // WasChosen 只作为「恢复校验/兜底补录」，不是第一事实
            if (BoolProp(o, "WasChosen") && row.ChosenKey == null && existing != null)
            {
                row.ChosenKey = existing.Key;
                row.ChosenTitle = existing.Title;
            }
        }

        row.Phase = row.ChosenKey != null ? "PageTurned" : "Open";
        if (!sawNonProceed && row.Options.Count > 0) row.Phase = "PageTurned";
    }
    private static void OnRestOptions(object[] args)
    {
        var run = Arg(args, 0);
        var options = Arg(args, 2);

        var row = new ChoiceRow
        {
            Kind = "rest_site",
            Floor = IntProp(run, "TotalFloor", Floors.Count),
            RoomId = "REST_SITE",
        };

        foreach (var o in Enumerate(options)) AddOption(o, "rest");

        Choices.Add(row);

        void AddOption(object? o, string kind)
        {
            if (o == null) return;
            row.Options.Add(new OptionRow
            {
                Id = Str(o, "Id", "Key", "OptionId") ?? ShortType(o),
                Kind = kind,
                Title = Localized(Prop(o, "Title") ?? Prop(o, "Name")),
            });
        }
    }

    private static void OnRestUsed(object[] args, string hookName)
    {
        var run = Arg(args, 0);
        var floor = IntProp(run, "TotalFloor", Floors.Count);
        var row = Choices.LastOrDefault(c => c.Kind == "rest_site" && c.Floor == floor);
        var smith = hookName == "AfterRestSiteSmith";
        var text = smith ? "smith" : "heal";
        if (row != null) row.Picked = text;
        else Choices.Add(new ChoiceRow { Kind = "rest_site", Floor = floor, Picked = text });
    }

    private static void OnPotion(object[] args, string action)
    {
        var run = Arg(args, 0);
        var potion = Arg(args, 2);
        if (potion == null) return;

        Potions.Add(new PotionRow
        {
            Floor = IntProp(run, "TotalFloor", Floors.Count),
            Action = action,
            Id = ModelIdOf(potion) ?? Str(potion, "Id"),
            Title = TitleOf(potion),
            Target = action == "used" ? Str(Arg(args, 3), "Name", "LogName") : null,
        });
    }

    private static void OnAncient(object[] args)
    {
        var run = Arg(args, 0);
        var model = Arg(args, 2);
        var id = ModelIdOf(model);
        if (id == null) return;
        var floor = IntProp(run, "TotalFloor", Floors.Count);
        if (Choices.Any(c => c.Kind == "ancient" && c.Floor == floor && c.RoomId == id)) return;
        Choices.Add(new ChoiceRow
        {
            Kind = "ancient",
            Floor = floor,
            RoomId = id,
            Note = "ancient offered",
        });
    }

    // ---------- per-floor snapshot ----------

    /// <summary>Takes the "what did the player own when this floor started" picture.</summary>
    private static void SnapshotPlayer(object? run, FloorRow floor)
    {
        var player = PlayerOf(run);
        if (player == null) return;

        floor.Deck.Clear();
        foreach (var card in DeckCards(player))
            floor.Deck.Add(new OptionRow { Id = ModelIdOf(card), Title = TitleOf(card) });

        floor.Relics.Clear();
        foreach (var relic in Enumerate(Prop(player, "Relics")))
            floor.Relics.Add(new OptionRow { Id = ModelIdOf(relic), Title = TitleOf(relic) });

        floor.PotionsHeld.Clear();
        foreach (var potion in Enumerate(Prop(player, "Potions")))
            floor.PotionsHeld.Add(new OptionRow { Id = ModelIdOf(potion), Title = TitleOf(potion) });
    }

    // ---------- relics ----------

    /// <summary>
    /// A relic picked from an ancient / chest / boss reward only shows up afterwards in
    /// Player.Relics (that hook path is not exposed), so the answer is recovered by
    /// diffing the relic list on floor entry and attributing it to the open choice row.
    /// </summary>
    private static void TrackRelics(object? run, FloorRow floor)
    {
        var ids = new List<(string Id, string? Title)>();
        foreach (var r in Enumerate(Prop(PlayerOf(run), "Relics")))
        {
            var id = ModelIdOf(r);
            if (id != null) ids.Add((id, TitleOf(r)));
        }

        if (!_relicBaselineTaken)
        {
            foreach (var t in ids) RelicIdsSeen.Add(t.Id);
            _relicBaselineTaken = true;
            return;
        }

        foreach (var t in ids)
        {
            if (!RelicIdsSeen.Add(t.Id)) continue;

            var row = Choices.LastOrDefault(c => c.Picked == null && c.Options.Count > 0
                                                 && c.Kind is "event" or "ancient" or "relic"
                                                 && c.Floor >= floor.Floor - 1 && c.Floor <= floor.Floor);
            if (row != null)
            {
                row.Picked = t.Id;
                continue;
            }

            Choices.Add(new ChoiceRow
            {
                Kind = "relic",
                Floor = floor.Floor,
                RoomId = CurrentRoomId(run),
                Picked = t.Id,
                Note = "relic acquired",
            });
        }
    }

    // ---------- deck baseline ----------

    /// <summary>
    /// 事件选项在“点击瞬间”会走 NEventRoom.BeforeOptionChosen，把这个选项当场记下，
    /// 就能区分「只看到选项」和「已经选完」两个时间点。
    /// </summary>
    private static void TryPatchOptionChosen(Harmony harmony, HarmonyMethod postfix, ref int ok, ref int fail)
    {
        try
        {
            var type = typeof(MegaCrit.Sts2.Core.Hooks.Hook).Assembly.GetType("MegaCrit.Sts2.Core.Nodes.Rooms.NEventRoom");
            if (type == null) { Warn("NEventRoom not found"); return; }
            foreach (var m in type.GetMethods(BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic)
                         .Where(x => x.Name == "BeforeOptionChosen"))
            {
                harmony.Patch(m, postfix: postfix);
                ok++;
            }
        }
        catch (Exception ex)
        {
            fail++;
            Warn("patch BeforeOptionChosen: " + ex.GetType().Name + " " + ex.Message);
        }
    }

    private static void OnOptionChosen(object[] args)
    {
        var option = Arg(args, 0);
        if (option == null) return;
        if (BoolProp(option, "IsProceed")) return; // 只是翻到下一页，不是这一次的选择

        var history = Str(option, "HistoryName");
        var id = Str(option, "Id", "Key") ?? EntryFromHistory(history);
        var title = Localized(Prop(option, "Title"));
        if (id == null && title == null) return;

        var floor = Floors.Count > 0 ? Floors[^1].Floor : -1;
        var target = Choices.LastOrDefault(c => (c.Kind == "event" || c.Kind == "ancient")
                                                && c.Floor == floor && c.Picked == null);
        if (target == null) return;

        target.Picked = id ?? title;
        Warn($"option chosen f{floor}: {target.Picked}");
    }

    private static void TakeDeckBaseline(object run)
    {
        if (_deckBaselineTaken) return;
        foreach (var card in DeckCards(PlayerOf(run)))
        {
            var id = ModelIdOf(card);
            if (id != null) DeckIdsSeen.Add(id);
        }
        _deckBaselineTaken = true;
    }

    // ---------- reflection helpers ----------

    private static object? _lastRun;
    private static DateTime _leftRunAt;
    private static object? _runRef;

    private static object? Arg(object[] args, int i) => i >= 0 && i < args.Length ? args[i] : null;

    private static object? PlayerOf(object? run)
    {
        var players = Prop(run, "Players");
        return Enumerate(players).FirstOrDefault();
    }

    private static string? CurrentRoomId(object? run)
    {
        var room = Prop(run, "CurrentRoom");
        return ModelId(Prop(room, "ModelId")) ?? ModelIdOf(room);
    }

    private static int PlayerHp(object? run, bool current)
    {
        var creature = Prop(PlayerOf(run), "Creature");
        return current
            ? IntProp(creature, "CurrentHp", -1)
            : IntProp(creature, "MaxHp", -1);
    }

    /// <summary>Event option history names look like "LocString table relics entry CURSED_PEARL.title".</summary>
    private static string? EntryFromHistory(string? history)
    {
        if (history == null) return null;
        var i = history.IndexOf(" entry ", StringComparison.OrdinalIgnoreCase);
        if (i < 0) return null;
        var rest = history[(i + 7)..].Trim();
        var dot = rest.IndexOf('.');
        return dot > 0 ? rest[..dot] : rest;
    }

    private static IEnumerable<object?> DeckCards(object? player)
    {
        var deck = Prop(player, "Deck");
        return Enumerate(Prop(deck, "Cards", "CardsList", "_cards") ?? deck).Where(x => x != null);
    }

    private static IEnumerable<object?> FindCardList(object? reward)
    {
        if (reward == null) yield break;
        object? list = Prop(reward, "Cards", "CardModels", "CardOptions", "Options", "_cards");
        if (list == null)
        {
            foreach (var p in reward.GetType().GetProperties(BindingFlags.Public | BindingFlags.Instance))
            {
                if (p.GetIndexParameters().Length > 0) continue;
                if (!typeof(IEnumerable).IsAssignableFrom(p.PropertyType)) continue;
                object? v;
                try { v = p.GetValue(reward); } catch { continue; }
                var items = Enumerate(v).ToList();
                if (items.Count > 0 && items.All(x => x != null && ShortType(x!).Contains("CardModel")))
                {
                    list = v;
                    break;
                }
            }
        }

        foreach (var item in Enumerate(list)) yield return item;
    }

    private static IEnumerable<object?> FindModelList(object? obj, params string[] names)
    {
        foreach (var n in names)
        {
            var v = Prop(obj, n);
            foreach (var item in Enumerate(v)) yield return item;
        }
    }

    /// <summary>
    /// 兜底找选项：只认「数量像一次抉择」的集合（2~8 项），并挑最小的那个。
    /// 之前直接取第一个名字带 Option 的集合，撞到整池遗物的 AllOptions 就会把
    /// 十几个候选全画到卡片上——涅奥那次 11 项的溢出就是这么来的。
    /// </summary>
    private static List<object?>? FindOptions(object? obj)
    {
        if (obj == null) return null;
        List<object?>? best = null;
        foreach (var p in obj.GetType().GetProperties(BindingFlags.Public | BindingFlags.Instance))
        {
            if (p.GetIndexParameters().Length > 0) continue;
            if (!p.Name.Contains("Option", StringComparison.OrdinalIgnoreCase)) continue;
            object? v;
            try { v = p.GetValue(obj); } catch { continue; }
            var items = Enumerate(v).ToList();
            if (items.Count == 0 || items.Count > 8) continue;
            if (best == null || items.Count < best.Count) best = items;
        }
        return best;
    }

    /// <summary>Find the smallest collection whose items are all of <paramref name="typeName"/>.</summary>
    private static List<object?>? FindCollectionByType(object? obj, string typeName, int maxCount)
    {
        if (obj == null) return null;

        List<object?>? best = null;
        foreach (var p in obj.GetType().GetProperties(BindingFlags.Public | BindingFlags.Instance))
        {
            if (p.GetIndexParameters().Length > 0) continue;
            if (!typeof(IEnumerable).IsAssignableFrom(p.PropertyType)) continue;

            object? v;
            try { v = p.GetValue(obj); } catch { continue; }

            var items = new List<object?>();
            foreach (var item in Enumerate(v))
            {
                items.Add(item);
                if (items.Count > maxCount) break;
            }

            if (items.Count == 0 || items.Count > maxCount) continue;
            if (!items.All(i => i != null && ShortType(i!).Contains(typeName, StringComparison.OrdinalIgnoreCase))) continue;

            if (best == null || items.Count < best.Count) best = items;
        }

        return best;
    }

    private static object? Prop(object? obj, params string[] names)
    {
        if (obj == null) return null;
        var type = obj.GetType();
        foreach (var n in names)
        {
            var p = type.GetProperty(n, BindingFlags.Public | BindingFlags.Instance | BindingFlags.IgnoreCase);
            if (p != null && p.GetIndexParameters().Length == 0)
            {
                try { return p.GetValue(obj); } catch { }
            }
            var f = type.GetField(n, BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.IgnoreCase);
            if (f != null)
            {
                try { return f.GetValue(obj); } catch { }
            }
        }
        return null;
    }

    private static IEnumerable<object?> Enumerate(object? source)
    {
        if (source == null) yield break;
        if (source is string) yield break;
        if (source is not IEnumerable seq)
        {
            yield return source;
            yield break;
        }

        IEnumerator it;
        try { it = seq.GetEnumerator(); } catch { yield break; }

        int guard = 0;
        while (true)
        {
            bool moved;
            try { moved = it.MoveNext(); } catch { break; }
            if (!moved) break;
            object? cur;
            try { cur = it.Current; } catch { break; }
            yield return cur;
            if (++guard > 200) break;
        }
    }

    private static string? Str(object? obj, params string[] names)
    {
        var v = Prop(obj, names);
        return v switch
        {
            null => null,
            string s => s,
            _ => v.ToString(),
        };
    }

    private static int IntProp(object? obj, string name, int fallback) => ToInt(Prop(obj, name), fallback);

    private static long LongProp(object? obj, string name, long fallback)
    {
        var v = Prop(obj, name);
        try { return v == null ? fallback : Convert.ToInt64(v, CultureInfo.InvariantCulture); }
        catch { return fallback; }
    }

    private static bool BoolProp(object? obj, string name)
    {
        var v = Prop(obj, name);
        try { return v != null && Convert.ToBoolean(v, CultureInfo.InvariantCulture); }
        catch { return false; }
    }

    private static int ToInt(object? v, int fallback)
    {
        try { return v == null ? fallback : Convert.ToInt32(v, CultureInfo.InvariantCulture); }
        catch { return fallback; }
    }

    private static decimal ToDecimal(object? v, decimal fallback)
    {
        try { return v == null ? fallback : Convert.ToDecimal(v, CultureInfo.InvariantCulture); }
        catch { return fallback; }
    }

    private static string? ModelId(object? modelId)
    {
        if (modelId == null) return null;
        if (modelId is string s) return s;
        return Str(modelId, "Entry", "Key", "Id");
    }

    private static string? ModelIdOf(object? model)
    {
        if (model == null) return null;
        if (model is string s) return s;
        var id = Prop(model, "Id", "ModelId");
        if (id is string str) return str;
        var entry = ModelId(id);
        if (entry != null) return entry;
        return Str(model, "Id");
    }

    private static string? TitleOf(object? model)
    {
        var title = Prop(model, "Title", "Name", "LocName");
        if (title == null) return null;
        if (title is string s) return s;
        return Localized(title);
    }

    private static string? Localized(object? locString)
    {
        if (locString == null) return null;
        if (locString is string s) return s;
        foreach (var name in new[] { "GetFormattedText", "GetText", "GetRawText" })
        {
            var m = locString.GetType().GetMethod(name, BindingFlags.Public | BindingFlags.Instance, null, Type.EmptyTypes, null);
            if (m == null) continue;
            try
            {
                var v = m.Invoke(locString, null);
                if (v is string str && str.Length > 0) return str;
            }
            catch { }
        }
        return Str(locString, "Text", "Value");
    }

    private static string ShortType(object o)
    {
        var t = o.GetType();
        return t.IsGenericType ? t.Name.Split('`')[0] : t.Name;
    }

    // ---------- output ----------

    private static void Warn(string message)
    {
        if (Warnings.Count < 200) Warnings.Add(message);
    }

    // ---------- 4a：内存中的决策聚合（不写出） ----------

    /// <summary>
    /// 把现有 <see cref="Choices"/> 映射成 <see cref="Decision"/> 聚合，**只放在内存里**。
    /// schema 仍写 2，JSON 输出一个字节都不变——本步只验证"能不能正确生成"，
    /// 不改变采集与落盘行为。
    ///
    /// 两条自我约束：
    /// 1) 不调用 Warn：Warn 会把消息写进 warnings[]，那就是改了输出。
    /// 2) 任何异常一律吞掉：生成失败绝不能影响采集。
    /// </summary>
    private static void RebuildDecisionsInMemory()
    {
        try
        {
            var list = new List<Decision>();
            var seqByKey = new Dictionary<string, int>();

            foreach (var c in Choices)
            {
                // granted（没有候选、直接到手）不是决策点
                if (DecisionTaxonomy.IsGranted(c.Kind, c.Options.Count, c.Note)) continue;

                var act = Floors.Count > 0 ? Floors[^1].Act : 0;
                var groupKey = $"{c.Kind}|{c.Floor}|{c.RoomId}";
                seqByKey.TryGetValue(groupKey, out var seq);
                seqByKey[groupKey] = seq + 1;

                var d = new Decision
                {
                    Kind = DecisionTaxonomy.KindOf(c.Kind),
                    Act = act,
                    Floor = c.Floor,
                    SeqInFloor = seq,
                    OpenedAt = null,
                };
                d.Id = Decision.MakeId(d.Kind, d.Act, d.Floor, d.Col, d.Row, d.SeqInFloor);

                foreach (var o in c.Options)
                {
                    if (string.IsNullOrEmpty(o.Key)) continue;
                    d.AddCandidate(new DecisionCandidate { Key = o.Key, Id = o.Id, Title = o.Title, Kind = o.Kind });
                }

                // 现有数据里候选是"累积"的，这里不做冻结时机的判断（那是 4b/后续的事），
                // 只把当前账本原样搬进聚合，保证"生成"本身无副作用。
                d.Commit("in-memory");

                if (c.ChosenKey != null)
                    d.SetOutcome(new DecisionOutcome { Key = c.ChosenKey, Label = c.ChosenTitle ?? c.Picked });
                else if (c.Picked != null)
                    d.SetOutcome(new DecisionOutcome { Key = null, Label = c.Picked, Reason = "picked 未归一（schema:2）" });

                // 证据种类按现有采集成因标注：事件有回调，其余靠差分/轮询
                d.ApplyEvidence(c.Kind == "event" || c.Kind == "ancient" ? EvidenceKind.Callback : EvidenceKind.Diff);

                list.Add(d);
            }

            _decisions = list;
        }
        catch
        {
            // 生成失败只丢这份内存聚合，绝不影响采集
        }
    }

    private static List<Decision> _decisions = new();

    /// <summary>只读访问器：供诊断/测试查看内存中的聚合，不参与序列化。</summary>
    public static IReadOnlyList<Decision> DecisionsInMemory => _decisions;


    private static void Save()
    {
        try
        {
            RebuildDecisionsInMemory();   // 4a：只生成，不写出、不 Warn
            var json = BuildJson();
            var name = Sanitize(_seedString ?? StartedAt.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture));
            lock (Gate)
            {
                var target = Path.Combine(Dir, name + ".json");
                var tmp = target + ".tmp";
                File.WriteAllText(tmp, json, new UTF8Encoding(false));
                File.Copy(tmp, target, overwrite: true);
                File.Copy(tmp, Path.Combine(Dir, "latest.json"), overwrite: true);
                File.Delete(tmp);
            }
        }
        catch (Exception ex)
        {
            try { Console.WriteLine("[BetterHologram] save failed: " + ex.Message); } catch { }
        }
    }

    // ---------- 分享导出（游戏内按钮调用） ----------

    /// <summary>按钮不显示时把原因写进 data 目录，方便实机排查（只在隐藏时每秒一行）。</summary>
    public static string Diagnose()
    {
        try
        {
            var rm = RunManagerInstance();
            if (rm == null) return "Instance=null";
            var run = Prop(rm, "State");
            return $"inProgress={BoolProp(rm, "IsInProgress")} changing={BoolProp(rm, "IsChangingRooms")} cleaning={BoolProp(rm, "IsCleaningUp")} gameOver={BoolProp(rm, "IsGameOver")} "
                 + $"state={(run == null ? "null" : "ok")} floors={Floors.Count} lastRun={(_lastRun == null ? "null" : "ok")} "
                 + $"seed={_seedString ?? "?"}";
        }
        catch (Exception ex)
        {
            return "diag failed: " + ex.GetType().Name + " " + ex.Message;
        }
    }

    /// <summary>
    /// 切房间 / 结算时游戏会铺一层黑幕做过渡，这时悬浮按钮应该消失，
    /// 否则黑屏中间挂着一个按钮很突兀。
    /// </summary>
    public static bool IsScreenBusy()
    {
        try
        {
            var rm = RunManagerInstance();
            if (rm == null) return false;
            return BoolProp(rm, "IsChangingRooms") || BoolProp(rm, "IsCleaningUp") || BoolProp(rm, "HasRunEnded");
        }
        catch { return false; }
    }

    public static bool HasActiveRun
    {
        get
        {
            SyncWithManager();
            return RunIsInProgress() && Floors.Count > 0;
        }
    }

    private static object? _runManager;

    private static object? RunManagerInstance()
    {
        try
        {
            if (_runManager != null) return _runManager;
            var t = typeof(MegaCrit.Sts2.Core.Hooks.Hook).Assembly.GetType("MegaCrit.Sts2.Core.Runs.RunManager");
            var prop = t?.GetProperty("Instance", BindingFlags.Static | BindingFlags.Public);
            var inst = prop?.GetValue(null);
            if (inst != null) _runManager = inst;
            return inst;
        }
        catch { return null; }
    }

    private static bool RunIsInProgress()
    {
        try
        {
            var rm = RunManagerInstance();
            return rm != null && BoolProp(rm, "IsInProgress");
        }
        catch { return false; }
    }

    /// <summary>
    /// 读档继续游戏时不会走进房钩子，所以这里主动跟 RunManager 对一次：
    /// 换了 RunState（新开/读档）就重置，层列表还是空的就补拍当前这一层。
    /// </summary>
    private static void SyncWithManager()
    {
        try
        {
            var rm = RunManagerInstance();
            if (rm == null) return;

            if (!BoolProp(rm, "IsInProgress"))
            {
                _leftRunAt = DateTime.Now;
                return;
            }

            var run = _lastRun;
            if (run == null)
            {
                run = Prop(rm, "State");
                if (run == null) return;
                _lastRun = run;
            }
            _runRef = run;

            // 读档继续时进房钩子可能没触发（或只触发一半），层列表空就先补拍当前这一层
            if (Floors.Count == 0)
            {
                var room = Prop(run, "CurrentRoom");
                OnEnter(new[] { run, room }, before: true);
                OnEnter(new[] { run, room }, before: false);
            }
        }
        catch (Exception ex)
        {
            Warn("sync run failed: " + ex.GetType().Name + " " + ex.Message);
        }
    }

    private static void ResetForNewRun()
    {
        Floors.Clear();
        Choices.Clear();
        Shops.Clear();
        Potions.Clear();
        MapNodes.Clear();
        Warnings.Clear();
        PriceById.Clear();
        _seedString = null;
        _seed = 0;
        _character = null;
        _ascension = 0;
        _gameMode = null;
        _gameOver = false;
        _openShop = null;
        _pendingCardChoice = null;
        DeckIdsSeen.Clear();
        _deckBaselineTaken = false;
        RelicIdsSeen.Clear();
        _relicBaselineTaken = false;
    }

    private static string ShareDir
    {
        get
        {
            var dir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "SlayTheSpire2", "BetterHologram", "share");
            Directory.CreateDirectory(dir);
            return dir;
        }
    }

    /// <summary>
    /// 把「当前这一手」连同整局上下文写成一份请求，交给本地渲染脚本生成图片。
    /// 返回 true 表示请求已落盘。
    /// </summary>
    public static bool ExportShareRequest()
    {
        try
        {
            var body = BuildJson();
            var floorNo = Floors.Count > 0 ? Floors[^1].Floor : 0;
            var inShop = Shops.Count > 0 && Shops[^1].Floor == floorNo;
            var kind = inShop ? "shop" : "choice";
            var payload = "{\"focus\":{\"floor\":" + floorNo + ",\"kind\":\"" + kind + "\"" +
                          ",\"seed\":" + Q(_seedString) + "},\"run\":" + body + "}";

            lock (Gate)
            {
                var target = Path.Combine(ShareDir, "request.json");
                var tmp = target + ".tmp";
                File.WriteAllText(tmp, payload, new UTF8Encoding(false));
                File.Copy(tmp, target, overwrite: true);
                File.Delete(tmp);
            }
            return true;
        }
        catch (Exception ex)
        {
            Warn("share export failed: " + ex.Message);
            return false;
        }
    }

    // ---------- 分享卡数据（游戏内直接绘制用） ----------

    // ---------- 导出流程：flushCapture -> Save -> 解析快照 -> 纯投影 ----------

    /// <summary>采集补救，幂等：轮询事件候选 + 地图兜底 + 刷新当前层快照。</summary>
    public static void FlushCapture()
    {
        try { PollEventOptions(); } catch { }
        try { EnsureMap(); } catch { }
        try { RefreshLiveFloor(); } catch { }
    }

    private static void RefreshLiveFloor()
    {
        if (_lastRun == null || Floors.Count == 0) return;
        var floor = Floors[^1];
        SnapshotPlayer(_lastRun, floor);

        var hp = PlayerHp(_lastRun, true);
        var max = PlayerHp(_lastRun, false);
        if (hp >= 0) floor.Hp = hp;
        if (max >= 0) floor.MaxHp = max;
        var gold = IntProp(PlayerOf(_lastRun), "Gold", floor.Gold);
        if (gold >= 0) floor.Gold = gold;
    }

    /// <summary>防抖落盘入口：按钮轮询/导出前调用，幂等。</summary>
    public static void FlushDirty()
    {
        if (!_dirty) return;
        _dirty = false;
        Save();
    }

    public static string SnapshotJson()
    {
        lock (Gate) return BuildJson();
    }

    public static BetterHologram.Share.ShareCardData BuildShareCard()
    {
        // 1) 采集补救  2) 落盘（同一份快照）  3) 解析成只读 DTO  4) 纯投影渲染
        FlushCapture();
        Save();
        // schema 是硬门槛：读到不认识的版本 → 丢这张卡，但必须留痕（warnings + 控制台）。
        RunSnapshot snap;
        try
        {
            snap = RunSnapshot.Parse(SnapshotJson());
        }
        catch (SchemaUnsupportedException ex)
        {
            Warn($"share card dropped ({ex.Reason}): {ex.Message}");
            return new BetterHologram.Share.ShareCardData
            {
                Seed = "?",
                Kicker = "快照无法解析",
                Title = "版本不支持",
                Meta = ex.Message,
                Section = "原因",
            };
        }
        return ProjectSnapshot(snap);
    }

    /// <summary>
    /// 整局复盘：把「每一层的每个抉择、当时摆出的候选（含没选的）、牌组/遗物/血量」拼成
    /// 一份可直接丢给大佬或 LLM 的 Markdown。这是游戏自带导出最缺的东西。
    /// </summary>
    public static string? ExportRunDigest()
    {
        try
        {
            FlushCapture();
            Save();
            var snap = RunSnapshot.Parse(SnapshotJson());
            var text = BuildRunDigest(snap);

            var dir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "SlayTheSpire2", "BetterHologram", "share");
            Directory.CreateDirectory(dir);
            var seed = Sanitize(snap.Meta.Seed ?? "run");
            var path = Path.Combine(dir, $"整局-{seed}-{DateTime.Now:HHmmss}.md");
            File.WriteAllText(path, text, new UTF8Encoding(false));
            BetterHologram.Share.Clipboard.CopyText(text);
            Warn($"run digest exported: {path}");
            return path;
        }
        catch (Exception ex)
        {
            Warn($"run digest failed: {ex.Message}");
            return null;
        }
    }

    private static string BuildRunDigest(RunSnapshot snap)
    {
        var sb = new StringBuilder();
        var last = snap.Floors.Count > 0 ? snap.Floors[^1] : null;

        sb.AppendLine($"# 杀戮尖塔 2 · 整局复盘 · 种子 {snap.Meta.Seed ?? "?"}");
        sb.AppendLine();
        sb.AppendLine($"- 角色：{PrettyCharacter(snap.Meta.Character)}");
        sb.AppendLine($"- 难度：{(snap.Meta.Ascension > 0 ? $"进阶 {snap.Meta.Ascension}" : "普通")}");
        sb.AppendLine($"- 模式：{snap.Meta.GameMode ?? "Standard"}");
        sb.AppendLine($"- 当前进度：第 {(last?.Act ?? 0) + 1} 幕 · 第 {last?.Floor ?? 0} 层");
        sb.AppendLine($"- 本幕 Boss：{snap.Meta.BossLine ?? "未知"}");
        sb.AppendLine($"- 血量/金币：{last?.Hp ?? -1}/{last?.MaxHp ?? -1} · {last?.Gold ?? -1} 金");
        sb.AppendLine($"- 牌组：{snap.Meta.DeckStat ?? "?"}");
        sb.AppendLine();

        var kindLabel = new Func<string, string>(k => k switch
        {
            "card_reward" => "卡牌奖励",
            "ancient" => "先古存在",
            "event" => "问号事件",
            "rest" => "休息处",
            "relic" => "遗物奖励",
            _ => "抉择",
        });

        sb.AppendLine("## 逐层抉择（候选 → 选择）");
        sb.AppendLine();

        var floors = snap.Floors.OrderBy(f => f.Floor).ToList();
        foreach (var f in floors)
        {
            var choices = snap.Choices.Where(c => c.Floor == f.Floor).ToList();
            sb.AppendLine($"### 第 {f.Floor} 层 · {f.RoomId ?? "?"}");
            sb.AppendLine($"血 {f.Hp}/{f.MaxHp} · 金 {f.Gold} · 牌组 {f.Deck.Count} 张 · 遗物 {f.Relics.Count}");

            if (choices.Count == 0)
            {
                sb.AppendLine("- （没有记录到抉择）");
                sb.AppendLine();
                continue;
            }

            foreach (var c in choices)
            {
                sb.AppendLine();
                sb.AppendLine($"**{kindLabel(c.Kind)}**");
                if (c.Corrupt) sb.AppendLine("> 旧档/采集污染：候选或选择不完整");

                var chosenKey = c.ChosenKey;
                foreach (var o in c.Options)
                {
                    var picked = chosenKey != null ? o.Key == chosenKey
                        : (c.Picked != null && (c.Picked == o.Id || c.Picked == o.Title));
                    sb.AppendLine($"- [{(picked ? "x" : " ")}] {o.Title ?? o.Id ?? "?"}");
                }

                if (chosenKey != null && !c.Options.Any(o => o.Key == chosenKey))
                    sb.AppendLine($"- [x] {c.ChosenTitle ?? chosenKey}（异常快照，不在候选里）");
                if (chosenKey == null && c.Picked != null && c.Options.Count == 0)
                    sb.AppendLine($"- [x] {PrettyPick(c.Picked)}（只记录到结果）");
            }
            sb.AppendLine();
        }

        var final = floors.LastOrDefault();
        if (final != null && final.Deck.Count > 0)
        {
            sb.AppendLine("## 当前牌组");
            sb.AppendLine();
            var grouped = final.Deck
                .GroupBy(o => o.Title ?? o.Id ?? "?")
                .Select(g => g.Count() > 1 ? $"{g.Key} ×{g.Count()}" : g.Key);
            sb.AppendLine(string.Join("、", grouped));
            sb.AppendLine();
        }

        if (final != null && final.Relics.Count > 0)
        {
            sb.AppendLine("## 当前遗物");
            sb.AppendLine();
            sb.AppendLine(string.Join("、", final.Relics.Select(o => o.Title ?? o.Id)));
            sb.AppendLine();
        }

        sb.AppendLine("## 地图");
        sb.AppendLine();
        sb.AppendLine($"本幕节点 {snap.Map.Count(n => n.Act == (final?.Act ?? 0))} 个，已走 {snap.Floors.Count(f => f.Col >= 0)} 步。");
        return sb.ToString();
    }
    private static BetterHologram.Share.ShareCardData ProjectSnapshot(RunSnapshot snap)
    {
        var d = new BetterHologram.Share.ShareCardData { Seed = snap.Meta.Seed ?? "?" };

        var floor = snap.Floors.Count > 0 ? snap.Floors[^1] : null;
        var floorNo = floor?.Floor ?? 0;
        var act = floor?.Act ?? 0;

        d.Floor = floorNo;
        d.Act = act;
        d.Hp = floor?.Hp ?? -1;
        d.MaxHp = floor?.MaxHp ?? -1;
        d.Gold = floor?.Gold ?? -1;
        d.Deck = Titles(floor?.Deck);
        d.Relics = Titles(floor?.Relics);
        d.Potions = Titles(floor?.Potions);
        d.DeckStat = snap.Meta.DeckStat;
        d.PotionStat = snap.Meta.PotionStat;
        d.BossLine = snap.Meta.BossLine;

        var choice = snap.Choices.LastOrDefault(c => c.Floor == floorNo);
        var kindLabel = "抉择";
        if (choice != null)
        {
            kindLabel = choice.Kind switch
            {
                "card_reward" => "卡牌奖励",
                "ancient" => "先古存在",
                "event" => "问号事件",
                "rest" => "休息处",
                "relic" => "遗物奖励",
                _ => "抉择",
            };

            d.Section = "备选与选择";

            var shown = choice.Options.Count > 8 ? choice.Options.Take(8) : choice.Options.AsEnumerable();
            if (choice.Options.Count > 8) Warn($"projection: floor {floorNo} has {choice.Options.Count} options, truncated to 8");

            foreach (var o in shown)
            {
                d.Options.Add(new BetterHologram.Share.ShareOption
                {
                    Title = o.Title ?? o.Id ?? "?",
                    Id = o.Id,
                    Picked = choice.ChosenKey != null
                        ? o.Key == choice.ChosenKey
                        : (choice.Picked != null && (choice.Picked == o.Id || choice.Picked == o.Title)),
                });
            }

            var isEventLike = choice.Kind == "event" || choice.Kind == "ancient";

            if (isEventLike && choice.ChosenKey != null && !d.Options.Any(o => o.Picked))
            {
                Warn($"projection: chosen key {choice.ChosenKey} not in options of floor {floorNo}");
                d.Options.Add(new BetterHologram.Share.ShareOption
                {
                    Title = $"{choice.ChosenTitle ?? choice.ChosenKey}（异常快照）",
                    Id = choice.ChosenKey,
                    Picked = true,
                });
            }

            if (!isEventLike && !d.Options.Any(o => o.Picked) && (choice.Picked ?? choice.ChosenTitle) != null)
            {
                d.Options.Add(new BetterHologram.Share.ShareOption
                {
                    Title = choice.ChosenTitle ?? PrettyPick(choice.Picked),
                    Id = choice.Picked,
                    Picked = true,
                });
            }

            d.PickedTitle = d.Options.FirstOrDefault(o => o.Picked)?.Title;
            if (d.Options.Count == 3 && kindLabel == "卡牌奖励") kindLabel = "卡牌奖励 · 三选一";
        }

        var shop = snap.Shops.LastOrDefault(s => s.Floor == floorNo);
        if (shop != null && (choice == null || snap.Shops[^1].Floor == floorNo))
        {
            d.Section = "货架与购买";
            d.Options.Clear();
            foreach (var s in shop.Stock)
            {
                var bought = s.Id != null && shop.Purchases.Any(x => x.Contains(s.Id));
                d.Options.Add(new BetterHologram.Share.ShareOption
                {
                    Title = $"{s.Title}{(string.IsNullOrEmpty(s.Price) ? "" : "  " + s.Price + " 金")}",
                    Id = s.Id,
                    Picked = bought,
                });
            }
            d.PickedTitle = d.Options.FirstOrDefault(o => o.Picked)?.Title;
        }

        d.Decided = d.Options.Any(o => o.Picked);
        d.Title = $"第 {floorNo} 层 · {kindLabel}";
        var mode = snap.Meta.Ascension > 0 ? $"进阶 {snap.Meta.Ascension}" : "普通";
        d.Meta = $"{PrettyCharacter(snap.Meta.Character)} · {mode} · 第 {act + 1} 幕 · {floor?.RoomId ?? "?"}";

        foreach (var n in snap.Map)
        {
            if (n.Act != act) continue;
            d.HasMap = true;
            d.MapNodes.Add(new BetterHologram.Share.ShareMapNode
            {
                Col = n.Col,
                Row = n.Row,
                Type = n.Type ?? "Unknown",
                Children = n.Children,
            });
        }

        foreach (var f in snap.Floors)
        {
            if (f.Act != act || f.Col < 0 || f.Floor > floorNo) continue;
            var key = f.Col + "," + f.Row;
            d.Visited.Add(key);
            d.VisitedFloor[key] = f.Floor;
        }
        d.CurCol = floor?.Col ?? -1;
        d.CurRow = floor?.Row ?? -1;
        return d;
    }

    private static string[] Titles(List<RunSnapshot.OptionSnap>? opts)
    {
        var list = new List<string>();
        if (opts == null) return list.ToArray();
        foreach (var o in opts)
        {
            var title = o.Title ?? o.Id;
            if (string.IsNullOrWhiteSpace(title)) continue;
            list.Add(title);
        }
        return list.ToArray();
    }
    private static string? BossTextOf(object? run, int actIndex)
    {
        try
        {
            var acts = Enumerate(Prop(run, "Acts")).ToList();
            if (acts.Count == 0) return null;
            var idx = actIndex;
            if (idx < 0 || idx >= acts.Count) return null;

            var save = InvokeNoArg(acts[idx], "ToSave");
            var rooms = Prop(save, "SerializableRooms");
            if (rooms == null) return null;

            var names = new List<string>();
            foreach (var p in new[] { "BossId", "SecondBossId" })
            {
                var mid = Prop(rooms, p);
                if (mid == null) continue;
                var enc = ModelById("EncounterModel", mid);
                var title = enc == null ? null : Localized(Prop(enc, "Title"));
                if (string.IsNullOrWhiteSpace(title)) title = Str(mid, "Id", "Key");
                if (!string.IsNullOrWhiteSpace(title) && !names.Contains(title!)) names.Add(title!);
            }
            return names.Count == 0 ? null : string.Join(" → ", names);
        }
        catch { return null; }
    }

    private static object? InvokeNoArg(object? obj, string name)
    {
        if (obj == null) return null;
        try
        {
            var m = obj.GetType().GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance)
                .FirstOrDefault(x => x.Name == name && x.GetParameters().Length == 0);
            return m?.Invoke(obj, null);
        }
        catch { return null; }
    }

    private static object? ModelById(string modelTypeName, object id)
    {
        try
        {
            var asm = typeof(MegaCrit.Sts2.Core.Hooks.Hook).Assembly;
            var db = asm.GetType("MegaCrit.Sts2.Core.Models.ModelDb");
            var target = asm.GetType("MegaCrit.Sts2.Core.Models." + modelTypeName);
            if (db == null || target == null || id == null) return null;
            var m = db.GetMethods(BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic)
                .FirstOrDefault(x => x.Name == "GetById" && x.IsGenericMethodDefinition && x.GetParameters().Length == 1);
            return m == null ? null : m.MakeGenericMethod(target).Invoke(null, new[] { id });
        }
        catch { return null; }
    }

    private static string PrettyPick(string? id)
    {
        if (string.IsNullOrEmpty(id)) return "?";
        return id switch
        {
            "PROCEED" => "前进",
            "LEAVE" => "离开",
            "SKIP" => "跳过",
            _ => id,
        };
    }

    private static string PrettyCharacter(string? id)
    {
        if (string.IsNullOrEmpty(id)) return "?";
        var key = id.StartsWith("CHARACTER.", StringComparison.Ordinal) ? id.Substring(10) : id;
        return key switch
        {
            "FOOL" => "愚者",
            "IRONCLAD" => "铁甲战士",
            "SILENT" => "静默猎手",
            "DEFECT" => "故障机器人",
            "WATCHER" => "观者",
            _ => key,
        };
    }

    private static string[] MergeTitles(List<OptionRow>? rows)
    {
        if (rows == null || rows.Count == 0) return Array.Empty<string>();
        var order = new List<string>();
        var counts = new Dictionary<string, int>();
        foreach (var r in rows)
        {
            var t = r.Title ?? r.Id ?? "?";
            if (!counts.ContainsKey(t)) { counts[t] = 0; order.Add(t); }
            counts[t]++;
        }
        return order.Select(t => counts[t] > 1 ? $"{t} ×{counts[t]}" : t).ToArray();
    }

    private static string Sanitize(string s)    {
        var sb = new StringBuilder(s.Length);
        foreach (var c in s)
            sb.Append(char.IsLetterOrDigit(c) || c == '-' || c == '_' ? c : '_');
        return sb.Length == 0 ? "run" : sb.ToString();
    }

    private static string BuildJson()
    {
        var sb = new StringBuilder(8192);

        sb.Append("{\"schema\":3,\"mod\":\"BetterHologram v0.1.0\"");
        sb.Append(",\"meta\":{");
        sb.Append("\"seed\":").Append(Q(_seedString));
        sb.Append(",\"seedNumber\":").Append(_seed);
        sb.Append(",\"character\":").Append(Q(_character));
        sb.Append(",\"ascension\":").Append(_ascension);
        sb.Append(",\"gameMode\":").Append(Q(_gameMode));
        sb.Append(",\"startedAt\":").Append(Q(StartedAt.ToString("yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture)));
        sb.Append(",\"gameOver\":").Append(_gameOver ? "true" : "false");
        var lastFloor = Floors.Count > 0 ? Floors[^1] : null;
        sb.Append(",\"bossLine\":").Append(Q(_lastRun == null ? null : BossTextOf(_lastRun, lastFloor?.Act ?? 0)));
        var livePlayer = _lastRun == null ? null : PlayerOf(_lastRun);
        var liveCards = livePlayer == null ? new List<object>() : DeckCards(livePlayer).ToList();
        sb.Append(",\"deckStat\":").Append(Q($"升级 {liveCards.Count(c => BoolProp(c, "IsUpgraded"))} · 诅咒 {liveCards.Count(c => Convert.ToString(Prop(c, "Type")) == "Curse")}"));
        sb.Append(",\"potionStat\":").Append(Q($"药水 {Enumerate(Prop(livePlayer, "Potions")).Count()}/3"));
        sb.Append(",\"corruptCount\":").Append(Choices.Count(c => c.Corrupt));
        sb.Append(",\"warningCount\":").Append(Warnings.Count);
        sb.Append('}');

        sb.Append(",\"map\":[");
        for (int i = 0; i < MapNodes.Count; i++)
        {
            var n = MapNodes[i];
            if (i > 0) sb.Append(',');
            sb.Append("{\"act\":").Append(n.Act).Append(",\"col\":").Append(n.Col).Append(",\"row\":").Append(n.Row);
            sb.Append(",\"type\":").Append(Q(n.Type));
            sb.Append(",\"children\":[");
            for (int c = 0; c < n.Children.Count; c++)
            {
                if (c > 0) sb.Append(',');
                sb.Append(Q(n.Children[c]));
            }
            sb.Append("]}");
        }
        sb.Append(']');

        sb.Append(",\"floors\":[");
        for (int i = 0; i < Floors.Count; i++)
        {
            var f = Floors[i];
            if (i > 0) sb.Append(',');
            sb.Append("{\"floor\":").Append(f.Floor).Append(",\"act\":").Append(f.Act);
            sb.Append(",\"type\":").Append(Q(f.Type)).Append(",\"roomType\":").Append(Q(f.RoomType));
            sb.Append(",\"roomId\":").Append(Q(f.RoomId));
            sb.Append(",\"col\":").Append(f.Col).Append(",\"row\":").Append(f.Row);
            sb.Append(",\"hp\":").Append(f.Hp).Append(",\"maxHp\":").Append(f.MaxHp).Append(",\"gold\":").Append(f.Gold);

            foreach (var (key, list) in new[] { ("deck", f.Deck), ("relics", f.Relics), ("potions", f.PotionsHeld) })
            {
                sb.Append(",\"").Append(key).Append("\":[");
                for (int o = 0; o < list.Count; o++)
                {
                    if (o > 0) sb.Append(',');
                    WriteOption(sb, list[o]);
                }
                sb.Append(']');
            }

            sb.Append('}');
        }
        sb.Append(']');

        sb.Append(",\"choices\":[");
        for (int i = 0; i < Choices.Count; i++)
        {
            var c = Choices[i];
            if (i > 0) sb.Append(',');
            sb.Append("{\"kind\":").Append(Q(c.Kind)).Append(",\"floor\":").Append(c.Floor);
            sb.Append(",\"roomId\":").Append(Q(c.RoomId));
            sb.Append(",\"picked\":").Append(Q(c.Picked));
        sb.Append(",\"chosenKey\":").Append(Q(c.ChosenKey));
        sb.Append(",\"chosenTitle\":").Append(Q(c.ChosenTitle));
        if (c.Corrupt) sb.Append(",\"corrupt\":true");
            if (c.Note != null) sb.Append(",\"note\":").Append(Q(c.Note));
            sb.Append(",\"options\":[");
            for (int o = 0; o < c.Options.Count; o++)
            {
                if (o > 0) sb.Append(',');
                WriteOption(sb, c.Options[o]);
            }
            sb.Append("]}");
        }
        sb.Append(']');

        sb.Append(",\"shops\":[");
        for (int i = 0; i < Shops.Count; i++)
        {
            var s = Shops[i];
            if (i > 0) sb.Append(',');
            sb.Append("{\"floor\":").Append(s.Floor).Append(",\"goldIn\":").Append(s.GoldIn).Append(",\"goldOut\":").Append(s.GoldOut);
            sb.Append(",\"stock\":[");
            for (int k = 0; k < s.Stock.Count; k++)
            {
                if (k > 0) sb.Append(',');
                sb.Append("{\"kind\":").Append(Q(s.Stock[k].Kind)).Append(",\"id\":").Append(Q(s.Stock[k].Id));
                sb.Append(",\"title\":").Append(Q(s.Stock[k].Title));
                sb.Append(",\"price\":");
                if (s.Stock[k].Id != null && PriceById.TryGetValue(s.Stock[k].Id, out var price))
                    sb.Append(price.ToString(CultureInfo.InvariantCulture));
                else sb.Append("null");
                sb.Append('}');
            }
            sb.Append(']');
            sb.Append(",\"purchases\":[");
            for (int k = 0; k < s.Purchases.Count; k++)
            {
                if (k > 0) sb.Append(',');
                sb.Append(Q(s.Purchases[k]));
            }
            sb.Append("]}");
        }
        sb.Append(']');

        sb.Append(",\"potions\":[");
        for (int i = 0; i < Potions.Count; i++)
        {
            var p = Potions[i];
            if (i > 0) sb.Append(',');
            sb.Append("{\"floor\":").Append(p.Floor).Append(",\"action\":").Append(Q(p.Action));
            sb.Append(",\"id\":").Append(Q(p.Id)).Append(",\"title\":").Append(Q(p.Title));
            if (p.Target != null) sb.Append(",\"target\":").Append(Q(p.Target));
            sb.Append('}');
        }
        sb.Append(']');

        // schema:3 新增：内存聚合的决策点（旧字段一个不删，并存一轮）。
        // 只有 4a 生成成功时才写；生成失败时 _decisions 为空数组，不冒充"没有决策"。
        sb.Append(",\"decisions\":[");
        for (int i = 0; i < _decisions.Count; i++)
        {
            if (i > 0) sb.Append(',');
            WriteDecision(sb, _decisions[i]);
        }
        sb.Append(']');

        sb.Append(",\"warnings\":[");
        for (int i = 0; i < Warnings.Count; i++)
        {
            if (i > 0) sb.Append(',');
            sb.Append(Q(Warnings[i]));
        }
        sb.Append(']');

        sb.Append('}');
        return sb.ToString();
    }

    private static void WriteOption(StringBuilder sb, OptionRow o)
    {
        sb.Append("{\"id\":").Append(Q(o.Id));
        if (o.Title != null) sb.Append(",\"title\":").Append(Q(o.Title));
        if (o.Kind != null) sb.Append(",\"kind\":").Append(Q(o.Kind));
        if (o.Key != null) sb.Append(",\"key\":").Append(Q(o.Key));
        sb.Append(",\"occurrence\":").Append(o.Occurrence);
        sb.Append('}');
    }

    private static void WriteDecision(StringBuilder sb, Decision d)
    {
        sb.Append("{\"id\":").Append(Q(d.Id));
        sb.Append(",\"kind\":\"").Append(d.Kind).Append('"');
        sb.Append(",\"act\":").Append(d.Act).Append(",\"floor\":").Append(d.Floor);
        sb.Append(",\"col\":").Append(d.Col).Append(",\"row\":").Append(d.Row);
        sb.Append(",\"seq\":").Append(d.SeqInFloor);
        sb.Append(",\"evidence\":\"").Append(d.Evidence).Append('"');
        sb.Append(",\"confidence\":\"").Append(d.Confidence).Append('"');

        sb.Append(",\"candidates\":[");
        for (int i = 0; i < d.Candidates.Count; i++)
        {
            var c = d.Candidates[i];
            if (i > 0) sb.Append(',');
            sb.Append("{\"key\":").Append(Q(c.Key));
            sb.Append(",\"id\":").Append(Q(c.Id));
            sb.Append(",\"title\":").Append(Q(c.Title));
            sb.Append(",\"kind\":").Append(Q(c.Kind));
            if (c.Price.HasValue) sb.Append(",\"price\":").Append(c.Price.Value.ToString(CultureInfo.InvariantCulture));
            sb.Append('}');
        }
        sb.Append(']');

        if (d.Outcome != null)
        {
            sb.Append(",\"outcome\":{\"key\":").Append(Q(d.Outcome.Key));
            sb.Append(",\"label\":").Append(Q(d.Outcome.Label));
            sb.Append(",\"reason\":").Append(Q(d.Outcome.Reason)).Append('}');
        }

        if (d.Missing.Count > 0)
        {
            sb.Append(",\"missing\":[");
            for (int i = 0; i < d.Missing.Count; i++)
            {
                if (i > 0) sb.Append(',');
                sb.Append("{\"field\":").Append(Q(d.Missing[i].Field));
                sb.Append(",\"reason\":\"").Append(d.Missing[i].Reason).Append('"');
                sb.Append(",\"note\":").Append(Q(d.Missing[i].Note)).Append('}');
            }
            sb.Append(']');
        }

        sb.Append('}');
    }

    private static string Q(string? s)
    {
        if (s == null) return "null";
        var sb = new StringBuilder(s.Length + 2);
        sb.Append('"');
        foreach (var c in s)
        {
            switch (c)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4"));
                    else sb.Append(c);
                    break;
            }
        }
        sb.Append('"');
        return sb.ToString();
    }
}





































