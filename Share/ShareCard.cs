using Godot;

namespace BetterHologram.Share;

/// <summary>在 1080×1350 的画布上把「这一手」画成分享卡。</summary>
public partial class ShareCard : Control
{
    public ShareCardData? Data;

    private static Font? _font;

    private static Font F
    {
        get
        {
            if (_font != null) return _font;
            var sf = new SystemFont();
            sf.FontNames = new[] { "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans CJK SC", "SimHei", "Arial" };
            _font = sf;
            return _font;
        }
    }

    private static readonly Color Page = new("f7f0e2");
    private static readonly Color Card = new("fdf6e8");
    private static readonly Color CardLine = new("eadcc6");
    private static readonly Color Ink = new("4b4038");
    private static readonly Color Sub = new("8a7c6d");
    private static readonly Color Label = new("b09a7c");
    private static readonly Color Warm = new("a8621f");
    private static readonly Color ChipBg = new("f7efdd");
    private static readonly Color ChipLine = new("e6d8bf");
    private static readonly Color ChipInk = new("5b4a37");
    private static readonly Color RowBg = new("fffdf7");
    private static readonly Color PickedBg = new("fdeccb");
    private static readonly Color Gold = new("e8a33d");
    private static readonly Color Tape = new("ffe9a8");

    private static readonly Dictionary<string, Color> MapColors = new()
    {
        ["RestSite"] = new Color("ef8b7c"),
        ["Elite"] = new Color("b58ad6"),
        ["Event"] = new Color("f2c94c"),
        ["Unknown"] = new Color("f2c94c"),
        ["Shop"] = new Color("8fd3a1"),
        ["Treasure"] = new Color("8fc4e8"),
        ["Monster"] = new Color("cbbba4"),
        ["Boss"] = new Color("a1785f"),
        ["Ancient"] = new Color("e8b46a"),
    };

    /// <summary>
    /// 注意：本工程没用 Godot.NET.Sdk 的源生成器，改写 _Draw 不会被引擎调起，
    /// 所以统一挂到 CanvasItem 的 draw 信号上。
    /// </summary>
    public void Paint()
    {
        var d = Data;
        if (d == null) return;

        const float SW = 1080, SH = 1350;
        const float X = 64, W = 642, MAPW = 268;

        DrawRect(new Rect2(0, 0, SW, SH), Page);

        // ---- 左卡 ----
        Box(X - 24, 36, W + 48, 1184, Card, 24, CardLine, 1.6f);

        Box(X - 8, 56, 250, 40, Tape, 12);
        Text("更好的全息影像", X + 4, 84, 24, new Color("7c6a53"));
        Text(d.Kicker, X + 292, 84, 22, Label);

        Text(d.Title, X, 176, 44, Ink);
        Text(d.Meta, X, 222, 24, Sub);

        // 本幕 Boss：只显示当前这一幕的，终局 Boss 不该被提前看到
        var boss = "";
        if (d.BossLine != null) boss += $"本幕 Boss：{d.BossLine}";
        if (boss.Length > 0) Text(boss, X, 254, 21, new Color("8a5a10"));

        Dashed(X - 8, 280, X + W + 8, 280);

        var status = $"血 {Hp(d)}   金 {Int(d.Gold)}";
        if (d.Deck.Length > 0) status += $"   牌组 {d.Deck.Length} 张";
        if (d.Relics.Length > 0) status += $"   遗物 {d.Relics.Length}";
        if (d.PotionStat != null) status += "   " + d.PotionStat;
        else if (d.Potions.Length > 0) status += $"   药水 {d.Potions.Length}";
        Text(status, X, 320, 26, Warm);

        var y = 364f;
        var deckLabel = d.DeckStat == null ? "当时的牌组" : $"当时的牌组 · {d.DeckStat}";
        y = ChipGroup(deckLabel, d.Deck, X, W, y, 3);
        y = ChipGroup("遗物", d.Relics, X, W, y, 2);
        y = ChipGroup("药水", d.Potions, X, W, y, 2);

        var sectionY = Mathf.Max(y + 22, 520);

        // 两个时间点：只看到选项 / 已经选完
        Box(X + W - 96, 56, 96, 34, d.Decided ? PickedBg : ChipBg, 12, d.Decided ? Gold : ChipLine, 1.6f);
        Text(d.Decided ? "已选择" : "待选择", X + W - 96, 80, 18, d.Decided ? Warm : Label, Align.Center, 96);

        Text(d.Decided ? d.Section : "备选 · 还没选", X, sectionY, 24, new Color("7c6a53"));
        Dashed(X, sectionY + 14, X + W, sectionY + 14);

        var top = sectionY + 46;
        var bottom = 1116f;
        var maxRows = Mathf.Max(1, Mathf.FloorToInt((bottom - top - 86) / 74f));
        var shown = Mathf.Min(d.Options.Count, maxRows);
        var rowH = shown <= 0
            ? 76f
            : Mathf.Min(152f, Mathf.Max(70f, (bottom - top - (shown > 1 ? 0 : 86)) / Mathf.Max(1, shown)));
        var oy = top;

        if (d.Options.Count > shown)
            Text($"另有 {d.Options.Count - shown} 项未画出", X + W, sectionY, 18, Label, Align.Right, 240);

        if (d.Options.Count == 0)
        {
            Box(X, oy, W, 70, RowBg, 16, ChipLine, 1.6f);
            Text("这份记录里没有读到备选项", X + 26, oy + 44, 22, Sub);
            oy += 82;
        }

        for (var oi = 0; oi < shown; oi++)
        {
            var o = d.Options[oi];
            var h = rowH - 12;
            var bg = o.Picked ? PickedBg : RowBg;
            var line = o.Picked ? Gold : ChipLine;
            Box(X, oy, W, h, bg, 16, line, o.Picked ? 2.6f : 1.8f);

            var baseline = oy + h / 2 + 11;
            var tx = X + 30;
            if (o.Picked)
            {
                Text("√", tx, baseline - 2, 26, Gold);
                tx += 40;
            }
            Text(Fit(o.Title, W - (tx - X) - 300, 30), tx, baseline, 30, o.Picked ? new Color("8a5a10") : ChipInk);

            if (o.Id != null)
                Text(o.Id, X + W - 28 - (o.Picked ? 92 : 0), baseline, 18, new Color("b6a892"), Align.Right, 260);
            if (o.Picked)
                Text("已选", X + W - 24, baseline, 21, Warm, Align.Right, 80);

            oy += rowH;
        }

        if (!d.Decided && oy < 1110)
        {
            Box(X, oy + 6, W, 68, Tape, 18);
            Text("还没选 —— 发出去求个建议", X + 34, oy + 52, 28, new Color("8a5a10"));
        }
        else if (d.PickedTitle != null && oy < 1110)
        {
            Box(X, oy + 6, W, 68, Tape, 18);
            Text("→", X + 24, oy + 52, 26, Warm);
            Text(Fit("这一次选了「" + d.PickedTitle + "」", W - 100, 28), X + 62, oy + 52, 28, new Color("8a5a10"));
        }

        Dashed(X - 8, 1250, X + W + 8 + 268 + 10, 1250);
        Text($"种子 {d.Seed} · 第 {d.Floor} 层 · 由 mod「更好的全息影像」记录",
             X, 1296, 21, new Color("a99a86"), Align.Center, 952);

        // ---- 右卡：本幕路线 ----
        Box(X + W + 44, 36, MAPW, 1184, Card, 24, CardLine, 1.6f);
        Text("本幕路线", X + W + 64, 74, 20, new Color("7c6a53"));
        Text($"第 {d.Act + 1} 幕", X + W + 44 + MAPW - 20, 74, 18, Label, Align.Right, 160);

        DrawMap(d, X + W + 44, MAPW);

        Text("金色虚线 = 你已走过的路线", X + W + 64, 1196, 18, Label);
    }

    private void DrawMap(ShareCardData d, float cardX, float cardW)
    {
        if (!d.HasMap || d.MapNodes.Count == 0) return;

        var left = cardX + 26f;
        var top = 98f;
        var w = cardW - 68f;
        var h = 1060f;

        var maxRow = 1;
        var maxCol = 1;
        foreach (var n in d.MapNodes)
        {
            if (n.Row > maxRow) maxRow = n.Row;
            if (n.Col > maxCol) maxCol = n.Col;
        }

        var sx = w / maxCol;
        var sy = Mathf.Min(h / maxRow, 58f);
        var yoff = top + Mathf.Max(0, (h - maxRow * sy) / 2f);

        Vector2 At(int col, int row) => new(left + col * sx, yoff + (maxRow - row) * sy);

        // 连线
        foreach (var n in d.MapNodes)
        {
            var a = At(n.Col, n.Row);
            foreach (var c in n.Children)
            {
                var parts = c.Split(',');
                if (parts.Length != 2) continue;
                if (!int.TryParse(parts[0], out var col) || !int.TryParse(parts[1], out var row)) continue;
                var child = d.MapNodes.FirstOrDefault(m => m.Col == col && m.Row == row);
                if (child == null) continue;
                var b = At(child.Col, child.Row);
                var on = d.Visited.Contains($"{n.Col},{n.Row}") && d.Visited.Contains($"{child.Col},{child.Row}");
                if (on) DrawDashedLine(a, b, Gold, 2.4f, 6f);
                else DrawDashedLine(a, b, new Color("ddd2be"), 1.2f, 4f);
            }
        }

        // 节点
        foreach (var n in d.MapNodes)
        {
            var p = At(n.Col, n.Row);
            var visited = d.Visited.Contains($"{n.Col},{n.Row}");
            var isNow = n.Col == d.CurCol && n.Row == d.CurRow;
            var baseColor = MapColors.TryGetValue(n.Type, out var mc) ? mc : new Color("e8dcc8");

            var r = isNow ? 13f : visited ? 10f : 8f;
            var fill = visited || isNow ? baseColor : new Color(baseColor.R, baseColor.G, baseColor.B, 0.82f);
            DrawCircle(p, r, fill);
            DrawArc(p, r, 0, Mathf.Tau, 24, isNow ? Ink : Colors.White, isNow ? 2.6f : 1.6f, true);

            if (isNow)
            {
                DrawArc(p, r + 5, 0, Mathf.Tau, 28, Gold, 2f, true);
                var num = d.VisitedFloor.TryGetValue($"{n.Col},{n.Row}", out var fl) ? fl.ToString() : "";
                // card-budget-exempt: CB2 层号居中画在当前节点圆内（r=13，直径 26），18px 两位数约 20-22px 会触到 2.6px 白描边
                Text(num, p.X - 20, p.Y + 5, 13, ChipInk, Align.Center, 40);
            }
            else if (visited && d.VisitedFloor.TryGetValue($"{n.Col},{n.Row}", out var fl2))
            {
                // card-budget-exempt: CB2 已访问节点 r=10（直径 20），18px 两位数会溢出圆外
                Text(fl2.ToString(), p.X - 20, p.Y + 4, 12, new Color(ChipInk.R, ChipInk.G, ChipInk.B, 0.8f), Align.Center, 40);
            }
        }
    }

    // ---------- 小工具 ----------

    private enum Align { Left, Center, Right }

    private static string Hp(ShareCardData d) =>
        d.Hp < 0 ? "?" : d.MaxHp > 0 ? $"{d.Hp}/{d.MaxHp}" : d.Hp.ToString();

    private static string Int(int v) => v < 0 ? "?" : v.ToString();

    private float ChipGroup(string label, string[] items, float x, float w, float y, int maxLines)
    {
        if (items.Length == 0) return y;

        Text(label, x, y + 4, 21, Label);
        y += 22;

        var cx = x;
        var lines = 1;
        foreach (var t in items)
        {
            var tw = F.GetStringSize(t, fontSize: 21).X + 26;
            if (cx + tw > x + w)
            {
                if (lines >= maxLines) return y + 44;
                cx = x;
                y += 42;
                lines++;
            }
            Box(cx, y, tw, 36, ChipBg, 12, ChipLine, 1.4f);
            Text(t, cx + 13, y + 26, 21, ChipInk);
            cx += tw + 10;
        }
        return y + 50;
    }

    private string Fit(string text, float maxWidth, int size)
    {
        if (F.GetStringSize(text, fontSize: size).X <= maxWidth) return text;
        var t = text;
        while (t.Length > 1 && F.GetStringSize(t + "…", fontSize: size).X > maxWidth)
            t = t[..^1];
        return t + "…";
    }

    private void Box(float x, float y, float w, float h, Color bg, int radius, Color? border = null, float borderWidth = 0)
    {
        var sb = new StyleBoxFlat
        {
            BgColor = bg,
            CornerRadiusTopLeft = radius,
            CornerRadiusTopRight = radius,
            CornerRadiusBottomLeft = radius,
            CornerRadiusBottomRight = radius,
            AntiAliasing = true,
        };
        if (border.HasValue)
        {
            sb.BorderColor = border.Value;
            sb.SetBorderWidthAll(Mathf.Max(1, (int)Mathf.Round(borderWidth)));
        }
        DrawStyleBox(sb, new Rect2(x, y, w, h));
    }

    private void Dashed(float x1, float y1, float x2, float y2)
    {
        DrawDashedLine(new Vector2(x1, y1), new Vector2(x2, y2), new Color("e2d5c2"), 2f, 8f);
    }

    private void Text(string text, float x, float y, int size, Color color,
                      Align align = Align.Left, float width = -1)
    {
        var ha = align switch
        {
            Align.Center => HorizontalAlignment.Center,
            Align.Right => HorizontalAlignment.Right,
            _ => HorizontalAlignment.Left,
        };
        var boxX = align == Align.Right ? x - width : x;
        var w = align == Align.Left && width < 0 ? -1 : width;
        DrawString(F, new Vector2(boxX, y), text, ha, w, size, color);
    }
}



