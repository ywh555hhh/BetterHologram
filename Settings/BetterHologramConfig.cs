using BaseLib.Config;
using Godot;
using System;
using System.IO;

namespace BetterHologram.Settings;

/// <summary>
/// 走 BaseLib 的统一模组配置页：这里的静态属性会被 BaseLib 渲染成开关，
/// 并由 BaseLib 负责读写 JSON、恢复默认值。
/// </summary>
public class BetterHologramConfig : SimpleModConfig
{
    [ConfigSection("分享图")]
    public static bool CopyAfterExport { get; set; } = true;

    [ConfigSection("分享图")]
    public static bool ShowShareButton { get; set; } = true;

    [ConfigSection("整局")]
    [ConfigButton("导出整局复盘（Markdown，并复制到剪贴板）")]
    public static void ExportRunDigest()
    {
        var path = BetterHologram.Recording.Recorder.ExportRunDigest();
        Console.WriteLine(path == null
            ? "[BetterHologram] 整局复盘导出失败"
            : "[BetterHologram] 整局复盘已导出：" + path);
    }
    [ConfigButton("复制最近一张分享图")]
    public static void CopyLastCard()
    {
        var path = BetterHologram.Share.ShareExporter.LastPath;
        if (path == null || !File.Exists(path))
        {
            Console.WriteLine("[BetterHologram] 还没有导出过分享图");
            return;
        }

        try
        {
            var image = Image.LoadFromFile(path);
            if (BetterHologram.Share.Clipboard.CopyImage(image, path, path))
                Console.WriteLine("[BetterHologram] 已复制最近一张分享图到剪贴板");
            else
                Console.WriteLine("[BetterHologram] 复制到剪贴板失败");
        }
        catch (Exception ex)
        {
            Console.WriteLine("[BetterHologram] 复制最近分享图失败: " + ex.Message);
        }
    }
}

/// <summary>
/// 配置的安全读取口：没装 BaseLib 时直接回落到默认值，绝不让记录/导出功能挂掉。
/// </summary>
public static class ConfigBridge
{
    private static bool _registered;

    public static void Register()
    {
        if (_registered) return;

        try
        {
            ModConfigRegistry.Register("BetterHologram", new BetterHologramConfig());
            _registered = true;
            Console.WriteLine("[BetterHologram] 配置已注册到 BaseLib 配置页");
        }
        catch (Exception ex)
        {
            Console.WriteLine("[BetterHologram] 配置注册失败（可能未安装 BaseLib）: " + ex.Message);
        }
    }

    public static bool CopyAfterExport
    {
        get
        {
            try { return BetterHologramConfig.CopyAfterExport; }
            catch { return true; }
        }
    }

    public static bool ShowShareButton
    {
        get
        {
            try { return BetterHologramConfig.ShowShareButton; }
            catch { return true; }
        }
    }
}




