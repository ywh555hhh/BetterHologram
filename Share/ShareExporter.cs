using Godot;
using System.IO;
using BetterHologram.Settings;

namespace BetterHologram.Share;

/// <summary>
/// 在 mod 内部用 Godot 把分享卡画成 PNG（SubViewport 抓图，连续更新几帧再取，避免抓到空帧），
/// 落在 mod 自己的数据目录；需要的话顺带把同一张图塞进系统剪贴板。
/// 不写桌面、不调外部浏览器。
/// </summary>
public static class ShareExporter
{
    /// <summary>最近一次成功导出的 PNG 路径（配置页「复制最近一张」用）。</summary>
    public static string? LastPath { get; private set; }

    public static string OutputDir
    {
        get
        {
            var dir = Path.Combine(
                System.Environment.GetFolderPath(System.Environment.SpecialFolder.ApplicationData),
                "SlayTheSpire2", "BetterHologram", "share");
            Directory.CreateDirectory(dir);
            return dir;
        }
    }

    public static void Export(ShareCardData data, Action<string?, bool> done)
    {
        SubViewport? viewport = null;
        try
        {
            var tree = Engine.GetMainLoop() as SceneTree;
            if (tree?.Root == null)
            {
                done(null, false);
                return;
            }

            _ = OutputDir; // 确保目录存在
            viewport = new SubViewport
            {
                Size = new Vector2I(1080, 1350),
                // 用 Always 连续渲染：Once 模式下第一帧可能还没把绘制指令刷进去，取到的是空帧。
                RenderTargetUpdateMode = SubViewport.UpdateMode.Always,
                TransparentBg = false,
                Disable3D = true,
            };

            var card = new ShareCard
            {
                Data = data,
                Size = new Vector2(1080, 1350),
                Position = Vector2.Zero,
                MouseFilter = Control.MouseFilterEnum.Ignore,
            };

            card.Draw += card.Paint; // 用信号画，不依靠 _Draw 重写
            viewport.AddChild(card);
            tree.Root.AddChild(viewport);
            card.QueueRedraw();

            var frames = 0;
            var retries = 0;
            Action? tick = null;
            tick = () =>
            {
                frames++;
                if (frames < 4) return;

                var image = SafeCapture(viewport);
                if (image == null)
                {
                    if (frames > 90) { Finish(tree, tick, viewport, null, false, done, "抓图失败"); }
                    return;
                }

                // 空帧防护：整张图一个颜色说明绘制没进来，再多等几帧重试。
                if (IsUniform(image) && retries < 6 && frames < 90)
                {
                    retries++;
                    return;
                }

                string? path = null;
                var copied = false;
                try
                {
                    var name = $"抉择-{Safe(data.Seed)}-第{data.Floor}层-{DateTime.Now:HHmmss}.png";
                    path = Path.Combine(OutputDir, name);
                    image.SavePng(path);
                    LastPath = path;

                    if (ConfigBridge.CopyAfterExport)
                        copied = Clipboard.CopyImage(image, path, path);
                }
                catch (Exception ex)
                {
                    Console.WriteLine("[BetterHologram] share save failed: " + ex.Message);
                    try { File.AppendAllText(Path.Combine(OutputDir, "render.log"), $"{DateTime.Now:HH:mm:ss} {ex}\n"); } catch { }
                }

                Finish(tree, tick, viewport, path, copied, done, null);
            };
            tree.ProcessFrame += tick;
        }
        catch (Exception ex)
        {
            Console.WriteLine("[BetterHologram] share export failed: " + ex);
            try
            {
                File.AppendAllText(Path.Combine(OutputDir, "render.log"), $"{DateTime.Now:HH:mm:ss} {ex}\n");
            }
            catch { }
            try { viewport?.QueueFree(); } catch { }
            done(null, false);
        }
    }

    private static Image? SafeCapture(SubViewport viewport)
    {
        try
        {
            return viewport.GetTexture()?.GetImage();
        }
        catch
        {
            return null;
        }
    }

    private static void Finish(SceneTree tree, Action? tick, SubViewport viewport, string? path, bool copied,
                               Action<string?, bool> done, string? error)
    {
        if (tick != null) tree.ProcessFrame -= tick;
        try { viewport.QueueFree(); } catch { }

        if (error != null)
        {
            Console.WriteLine("[BetterHologram] " + error);
            try { File.AppendAllText(Path.Combine(OutputDir, "render.log"), $"{DateTime.Now:HH:mm:ss} {error} uniform=true\n"); } catch { }
        }

        done(path, copied);
    }

    private static bool IsUniform(Image image)
    {
        try
        {
            var data = image.GetData();
            var w = image.GetWidth();
            var h = image.GetHeight();
            var bpp = data.Length / (w * h);
            if (bpp <= 0) return true;

            var samples = new[]
            {
                0,
                ((h / 2) * w + w / 2) * bpp,
                ((h - 1) * w + w - 1) * bpp,
                ((h / 4) * w + w / 4) * bpp,
            };

            var r0 = data[samples[0]];
            var g0 = data[samples[0] + 1];
            var b0 = data[samples[0] + 2];
            foreach (var s in samples)
            {
                if (data[s] != r0 || data[s + 1] != g0 || data[s + 2] != b0) return false;
            }
            return true;
        }
        catch
        {
            return false;
        }
    }

    private static string Safe(string s)
    {
        var chars = s.Where(c => char.IsLetterOrDigit(c) || c is '-' or '_').ToArray();
        return chars.Length == 0 ? "run" : new string(chars);
    }
}

