using Godot;
using BetterHologram.Recording;
using BetterHologram.Settings;

namespace BetterHologram.Share;

/// <summary>
/// 游戏内悬浮按钮：可拖动、自绘成接近游戏原生风格的深木色胶囊。
/// 单击导出这一手的分享图；按住拖动只挪位置，不触发导出。
/// 不写桌面、不启动外部程序；显隐可在 BaseLib 统一模组配置页里调。
/// </summary>
public static class ShareButton
{
    private const string IdleText = "分享这一手";
    private const float BW = 214f;
    private const float BH = 62f;
    private const float DragThreshold = 6f;

    private static Control? _handle;
    private static CanvasLayer? _layer;
    private static Godot.Timer? _poll;
    private static SystemFont? _font;

    private static bool _hover;
    private static bool _pressed;
    private static bool _dragging;
    private static bool _moved;
    private static Vector2 _grabOffset;
    private static Vector2 _pressScreen;
    private static string _text = IdleText;

    private static Godot.Timer? _flashTimer;

    public static void Install()
    {
        try
        {
            if (_layer != null) return;

            var tree = Engine.GetMainLoop() as SceneTree;
            if (tree == null)
            {
                Console.WriteLine("[BetterHologram] share button: no SceneTree");
                return;
            }

            var layer = new CanvasLayer { Name = "BetterHologramShareLayer", Layer = 100 };

            var handle = new Control
            {
                Name = "BetterHologramShareButton",
                CustomMinimumSize = new Vector2(BW, BH),
                Size = new Vector2(BW, BH),
                MouseFilter = Control.MouseFilterEnum.Stop,
                FocusMode = Control.FocusModeEnum.None,
                TooltipText = "单击导出这一手；按住可以把它拖到顺手的位置",
                Visible = false,
            };
            handle.SetAnchorsPreset(Control.LayoutPreset.TopLeft);

            var vp = tree.Root?.GetVisibleRect().Size ?? new Vector2(1920, 1080);
            var saved = LoadPosition();
            handle.Position = saved != null
                ? NormalizedToPixels(vp, saved.Value)
                : new Vector2(vp.X - BW - 44, vp.Y - BH - 46);

            handle.Draw += () => Paint(handle);
            handle.GuiInput += e => OnGuiInput(e);
            handle.MouseEntered += () => { _hover = true; handle.QueueRedraw(); };
            handle.MouseExited += () => { _hover = false; handle.QueueRedraw(); };
            layer.AddChild(handle);

            var timer = new Godot.Timer { WaitTime = 0.25, Autostart = true };
            timer.Timeout += () =>
            {
                handle.Visible = Recorder.HasActiveRun && ConfigBridge.ShowShareButton && !Recorder.IsScreenBusy();
                if (handle.Visible) { Recorder.PollEventOptions(); Recorder.FlushDirty(); }
                if (handle.Visible) ClampInside(handle);
                else WriteDiag(Recorder.Diagnose());
            };
            layer.AddChild(timer);

            if (tree.Root != null) tree.Root.AddChild(layer);
            else tree.ProcessFrame += () => tree.Root.AddChild(layer);

            _handle = handle;
            _layer = layer;
            Console.WriteLine("[BetterHologram] share button installed");
        }
        catch (Exception ex)
        {
            Console.WriteLine("[BetterHologram] share button failed: " + ex);
        }
    }

    // ---------- 输入 ----------

    private static void OnGuiInput(InputEvent evt)
    {
        try
        {
            if (evt is not InputEventMouseButton mb) return;
            if (mb.ButtonIndex != MouseButton.Left) return;

            if (mb.Pressed)
            {
                if (_dragging) return;
                _dragging = true;
                _pressed = true;
                _moved = false;
                _pressScreen = mb.GlobalPosition;
                _grabOffset = mb.GlobalPosition - _handle!.GlobalPosition;
                StartPoll();
                _handle!.QueueRedraw();
            }
            else
            {
                EndPress();
            }
        }
        catch (Exception ex)
        {
            Console.WriteLine("[BetterHologram] share button input failed: " + ex.Message);
        }
    }

    private static void StartPoll()
    {
        if (_layer == null || _poll != null) return;
        _poll = new Godot.Timer { WaitTime = 0.03, Autostart = true };
        _poll.Timeout += PollDrag;
        _layer.AddChild(_poll);
    }

    private static void StopPoll()
    {
        if (_poll == null) return;
        _poll.Timeout -= PollDrag;
        _poll.QueueFree();
        _poll = null;
    }

    private static void PollDrag()
    {
        var handle = _handle;
        if (handle == null || !_dragging) return;

        if (!Input.IsMouseButtonPressed(MouseButton.Left))
        {
            EndPress();
            return;
        }

        var mouse = MousePos();
        if (mouse.DistanceTo(_pressScreen) > DragThreshold) _moved = true;

        var target = mouse - _grabOffset;
        ClampInside(handle, target);
        if (!target.IsEqualApprox(handle.Position))
        {
            handle.Position = target;
        }
    }

    private static void EndPress()
    {
        if (!_pressed) return;
        var wasDrag = _moved;
        _pressed = false;
        _dragging = false;
        _moved = false;
        StopPoll();
        _handle?.QueueRedraw();

        if (wasDrag) SavePosition();
        else OnPressed();
    }

    // ---------- 位置记忆 ----------

    private static readonly string PosPath = Path.Combine(
        System.Environment.GetFolderPath(System.Environment.SpecialFolder.ApplicationData),
        "SlayTheSpire2", "BetterHologram", "ui.json");

    /// <summary>存的是归一化坐标（0~1），换分辨率也不会跑到屏幕外。</summary>
    private static Vector2? LoadPosition()
    {
        try
        {
            if (!File.Exists(PosPath)) return null;
            var text = File.ReadAllText(PosPath);
            var m = System.Text.RegularExpressions.Regex.Match(
                text, "\"x\"\\s*:\\s*([0-9.]+)[^}]*\"y\"\\s*:\\s*([0-9.]+)",
                System.Text.RegularExpressions.RegexOptions.Singleline);
            if (!m.Success) return null;
            var x = float.Parse(m.Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture);
            var y = float.Parse(m.Groups[2].Value, System.Globalization.CultureInfo.InvariantCulture);
            return new Vector2(Mathf.Clamp(x, 0f, 1f), Mathf.Clamp(y, 0f, 1f));
        }
        catch { return null; }
    }

    private static Vector2 NormalizedToPixels(Vector2 vp, Vector2 norm)
    {
        var p = new Vector2(
            norm.X * Mathf.Max(0f, vp.X - BW),
            norm.Y * Mathf.Max(0f, vp.Y - BH));
        p.X = Mathf.Clamp(p.X, 8, Mathf.Max(8, vp.X - BW - 8));
        p.Y = Mathf.Clamp(p.Y, 8, Mathf.Max(8, vp.Y - BH - 8));
        return p;
    }

    private static void SavePosition()
    {
        var handle = _handle;
        if (handle == null) return;
        try
        {
            var vp = handle.GetViewport()?.GetVisibleRect().Size ?? new Vector2(1920, 1080);
            var nx = Mathf.Clamp(handle.Position.X / Mathf.Max(1f, vp.X - BW), 0f, 1f);
            var ny = Mathf.Clamp(handle.Position.Y / Mathf.Max(1f, vp.Y - BH), 0f, 1f);
            var dir = Path.GetDirectoryName(PosPath);
            if (dir != null) Directory.CreateDirectory(dir);
            File.WriteAllText(PosPath,
                "{\"shareButton\":{\"x\":" + nx.ToString("0.####", System.Globalization.CultureInfo.InvariantCulture)
                + ",\"y\":" + ny.ToString("0.####", System.Globalization.CultureInfo.InvariantCulture) + "}}\n");
        }
        catch (Exception ex)
        {
            Console.WriteLine("[BetterHologram] save button position failed: " + ex.Message);
        }
    }

    private static DateTime _lastDiag = DateTime.MinValue;

    private static void WriteDiag(string line)
    {
        try
        {
            if ((DateTime.Now - _lastDiag).TotalSeconds < 3) return;
            _lastDiag = DateTime.Now;
            var dir = Path.GetDirectoryName(PosPath);
            if (dir != null) Directory.CreateDirectory(dir);
            var path = Path.Combine(dir ?? ".", "button-diag.log");
            File.AppendAllText(path, DateTime.Now.ToString("HH:mm:ss") + " " + line + "\n");
            var info = new FileInfo(path);
            if (info.Length > 4000) File.WriteAllText(path, "");
        }
        catch { }
    }

    private static Vector2 MousePos()
    {
        var vp = _handle?.GetViewport();
        return vp?.GetMousePosition() ?? Vector2.Zero;
    }

    private static void ClampInside(Control handle, Vector2? wanted = null)
    {
        try
        {
            var vp = handle.GetViewport()?.GetVisibleRect().Size ?? new Vector2(1920, 1080);
            var p = wanted ?? handle.Position;
            p.X = Mathf.Clamp(p.X, 8, Mathf.Max(8, vp.X - BW - 8));
            p.Y = Mathf.Clamp(p.Y, 8, Mathf.Max(8, vp.Y - BH - 8));
            handle.Position = p;
        }
        catch { }
    }

    // ---------- 导出 ----------

    private static void OnPressed()
    {
        var data = Recorder.BuildShareCard();
        ShareExporter.Export(data, (path, copied) =>
        {
            if (path == null)
            {
                Flash("导出失败");
                return;
            }

            Console.WriteLine("[BetterHologram] share saved: " + path);
            Flash(copied ? "已复制 ✔" : "已保存 ✔");
        });
    }

    private static void Flash(string text)
    {
        _text = text;
        _handle?.QueueRedraw();

        if (_flashTimer != null)
        {
            _flashTimer.Timeout -= ResetText;
            _flashTimer.QueueFree();
        }

        _flashTimer = new Godot.Timer { WaitTime = 3.0, OneShot = true, Autostart = true };
        _flashTimer.Timeout += ResetText;
        _layer?.AddChild(_flashTimer);
    }

    private static void ResetText()
    {
        _text = IdleText;
        _handle?.QueueRedraw();
        if (_flashTimer != null)
        {
            _flashTimer.Timeout -= ResetText;
            _flashTimer.QueueFree();
            _flashTimer = null;
        }
    }

    // ---------- 自绘 ----------

    private static SystemFont F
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

    private static void Paint(Control c)
    {
        var s = c.Size;
        var gold = new Color("c9a227");

        var bg = _pressed
            ? new Color("241a13", 0.97f)
            : _hover ? new Color("3c2d21", 0.96f) : new Color("2f2419", 0.94f);
        var line = _hover ? new Color("e7c986") : new Color("9c8047");

        // 阴影
        Rounded(c, new Rect2(2, 5, s.X, s.Y), 15, new Color(0, 0, 0, 0.32f));

        // 外框 + 内填充
        Rounded(c, new Rect2(0, 0, s.X, s.Y), 15, line);
        Rounded(c, new Rect2(2, 2, s.X - 4, s.Y - 4), 13, bg);

        // 顶部一道微高光，像原生按钮的描边
        c.DrawRect(new Rect2(18, 3.5f, s.X - 36, 1.2f), new Color(1f, 1f, 1f, 0.16f));

        // 图标：叠着的两张小卡
        var ix = 18f;
        var iy = s.Y / 2 - 12;
        Rounded(c, new Rect2(ix + 4, iy + 3, 20, 24), 4, new Color(gold.R, gold.G, gold.B, 0.55f));
        Rounded(c, new Rect2(ix, iy, 20, 24), 4, new Color(1f, 0.95f, 0.85f, 0.95f));
        c.DrawRect(new Rect2(ix + 4, iy + 6, 12, 1.4f), new Color(gold.R, gold.G, gold.B, 0.75f));
        c.DrawRect(new Rect2(ix + 4, iy + 11, 8, 1.4f), new Color(gold.R, gold.G, gold.B, 0.55f));

        // 文字
        var ink = _pressed ? new Color("e6d3ad") : new Color("f4e6c6");
        c.DrawString(F, new Vector2(50, s.Y / 2 + 8), _text, HorizontalAlignment.Left, -1, 22, ink);

        // 右侧拖动握把
        var grip = new Color(1f, 1f, 1f, _hover ? 0.42f : 0.28f);
        for (var i = 0; i < 3; i++)
            c.DrawCircle(new Vector2(s.X - 15, s.Y / 2 - 8 + i * 8), 1.8f, grip);
    }

    private static void Rounded(CanvasItem ci, Rect2 r, float rad, Color col)
    {
        rad = Mathf.Min(rad, Mathf.Min(r.Size.X, r.Size.Y) / 2);
        ci.DrawRect(new Rect2(r.Position.X + rad, r.Position.Y, r.Size.X - rad * 2, r.Size.Y), col);
        ci.DrawRect(new Rect2(r.Position.X, r.Position.Y + rad, rad, r.Size.Y - rad * 2), col);
        ci.DrawRect(new Rect2(r.Position.X + r.Size.X - rad, r.Position.Y + rad, rad, r.Size.Y - rad * 2), col);
        ci.DrawCircle(new Vector2(r.Position.X + rad, r.Position.Y + rad), rad, col);
        ci.DrawCircle(new Vector2(r.Position.X + r.Size.X - rad, r.Position.Y + rad), rad, col);
        ci.DrawCircle(new Vector2(r.Position.X + rad, r.Position.Y + r.Size.Y - rad), rad, col);
        ci.DrawCircle(new Vector2(r.Position.X + r.Size.X - rad, r.Position.Y + r.Size.Y - rad), rad, col);
    }
}




