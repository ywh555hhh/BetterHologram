using Godot;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

namespace BetterHologram.Share;

/// <summary>
/// 把画好的分享卡塞进系统剪贴板。
/// Godot 4 只提供文字剪贴板，图片得走 Win32：CF_DIB（聊天软件通用）+ PNG（浏览器/网页通用）。
/// 全程纯 P/Invoke，不依赖 System.Drawing。任何一步失败都只回落到「复制文件路径」。
/// </summary>
public static class Clipboard
{
    private const uint CfDib = 8;
    private const uint GmemMoveable = 0x0002;

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool OpenClipboard(IntPtr hWndNewOwner);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool EmptyClipboard();

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetClipboardData(uint uFormat, IntPtr hMem);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool CloseClipboard();

    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern uint RegisterClipboardFormat(string lpszFormat);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr GlobalAlloc(uint uFlags, UIntPtr dwBytes);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr GlobalLock(IntPtr hMem);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GlobalUnlock(IntPtr hMem);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr GlobalFree(IntPtr hMem);

    /// <summary>把 Godot 图片放进剪贴板；pngPath 指向已经落盘的 PNG。成功返回 true。</summary>
    public static bool CopyImage(Image image, string? pngPath = null, string? fallbackText = null)
    {
        if (!OperatingSystem.IsWindows())
        {
            return CopyText(fallbackText ?? pngPath ?? "");
        }

        var handles = new List<IntPtr>();
        try
        {
            var dib = BuildDib(image);
            if (dib == null) return CopyText(fallbackText ?? pngPath ?? "");

            var png = ReadPng(pngPath);

            if (!OpenWithRetry())
            {
                return CopyText(fallbackText ?? pngPath ?? "");
            }

            try
            {
                EmptyClipboard();

                var dibHandle = AllocGlobal(dib);
                if (dibHandle != IntPtr.Zero)
                {
                    handles.Add(dibHandle);
                    if (SetClipboardData(CfDib, dibHandle) != IntPtr.Zero)
                        handles.Remove(dibHandle); // 所有权交给系统
                }

                var pngFormat = RegisterClipboardFormat("PNG");
                if (pngFormat != 0 && png.Length > 0)
                {
                    var pngHandle = AllocGlobal(png);
                    if (pngHandle != IntPtr.Zero)
                    {
                        handles.Add(pngHandle);
                        if (SetClipboardData(pngFormat, pngHandle) != IntPtr.Zero)
                            handles.Remove(pngHandle);
                    }
                }

                return true;
            }
            finally
            {
                CloseClipboard();
            }
        }
        catch (Exception ex)
        {
            Console.WriteLine("[BetterHologram] clipboard image failed: " + ex.Message);
            return CopyText(fallbackText ?? pngPath ?? "");
        }
        finally
        {
            foreach (var h in handles)
            {
                try { GlobalFree(h); } catch { }
            }
        }
    }

    public static bool CopyText(string text)
    {
        try
        {
            if (string.IsNullOrEmpty(text)) return false;
            DisplayServer.ClipboardSet(text);
            return true;
        }
        catch (Exception ex)
        {
            Console.WriteLine("[BetterHologram] clipboard text failed: " + ex.Message);
            return false;
        }
    }

    private static byte[] ReadPng(string? path)
    {
        try
        {
            return path != null && File.Exists(path) ? File.ReadAllBytes(path) : Array.Empty<byte>();
        }
        catch (Exception ex)
        {
            Console.WriteLine("[BetterHologram] read png failed: " + ex.Message);
            return Array.Empty<byte>();
        }
    }

    private static bool OpenWithRetry()
    {
        for (var i = 0; i < 6; i++)
        {
            if (OpenClipboard(IntPtr.Zero)) return true;
            Thread.Sleep(40);
        }
        return false;
    }

    private static IntPtr AllocGlobal(byte[] data)
    {
        var handle = GlobalAlloc(GmemMoveable, (UIntPtr)data.Length);
        if (handle == IntPtr.Zero) return IntPtr.Zero;

        var ptr = GlobalLock(handle);
        if (ptr == IntPtr.Zero)
        {
            GlobalFree(handle);
            return IntPtr.Zero;
        }

        try
        {
            Marshal.Copy(data, 0, ptr, data.Length);
        }
        finally
        {
            GlobalUnlock(handle);
        }

        return handle;
    }

    /// <summary>32bpp BI_RGB、自上而下的 DIB，聊天软件/画图都能直接吃。</summary>
    private static byte[]? BuildDib(Image image)
    {
        try
        {
            image.Convert(Image.Format.Rgba8);
            var width = image.GetWidth();
            var height = image.GetHeight();
            var raw = image.GetData();
            if (width <= 0 || height <= 0 || raw.Length < width * height * 4) return null;

            var stride = width * 4;
            var dib = new byte[40 + stride * height];

            BitConverter.GetBytes(40).CopyTo(dib, 0);
            BitConverter.GetBytes(width).CopyTo(dib, 4);
            BitConverter.GetBytes(-height).CopyTo(dib, 8);
            BitConverter.GetBytes((short)1).CopyTo(dib, 12);
            BitConverter.GetBytes((short)32).CopyTo(dib, 14);
            BitConverter.GetBytes(0).CopyTo(dib, 16);
            BitConverter.GetBytes(stride * height).CopyTo(dib, 20);

            for (var i = 0; i < width * height; i++)
            {
                var s = i * 4;
                var d = 40 + i * 4;
                dib[d] = raw[s + 2];
                dib[d + 1] = raw[s + 1];
                dib[d + 2] = raw[s];
                dib[d + 3] = 255;
            }

            return dib;
        }
        catch (Exception ex)
        {
            Console.WriteLine("[BetterHologram] build dib failed: " + ex.Message);
            return null;
        }
    }
}
