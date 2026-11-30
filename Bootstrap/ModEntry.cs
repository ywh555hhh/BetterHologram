using System.IO;
using System.Reflection;
using HarmonyLib;
using MegaCrit.Sts2.Core.Modding;
using System.Runtime.InteropServices;
using BetterHologram.Recording;

namespace BetterHologram.Bootstrap;

[ModInitializer(nameof(Initialize))]
public static class ModEntry
{
    private const string HarmonyId = "sts2.BetterHologram";
    private static int _initialized;

    public static void Initialize()
    {
        if (Interlocked.Exchange(ref _initialized, 1) != 0)
        {
            return;
        }

        try
        {
            HookAssemblyResolve();
            EnsureHarmonyNativeDependencies();

            var harmony = new Harmony(HarmonyId);
            harmony.PatchAll(typeof(ModEntry).Assembly);
            Recorder.Attach(harmony);
            BetterHologram.Settings.ConfigBridge.Register();
            BetterHologram.Share.ShareButton.Install();

            Console.WriteLine($"[{HarmonyId}] initialized");
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[{HarmonyId}] initialization failed: {ex}");
        }
    }

    /// <summary>
    /// mod 目录里的依赖 dll（如 System.Drawing.Common）不在游戏的探测路径里，
    /// 这里手动挂解析回调，缺什么就从自己目录捞。
    /// </summary>
    private static void HookAssemblyResolve()
    {
        var dir = Path.GetDirectoryName(typeof(ModEntry).Assembly.Location) ?? "";
        if (dir.Length == 0) return;

        Assembly? Load(string? name)
        {
            if (string.IsNullOrEmpty(name)) return null;
            try
            {
                var path = Path.Combine(dir, name + ".dll");
                if (!File.Exists(path)) return null;
                Console.WriteLine($"[BetterHologram] resolving {name} from {path}");
                return Assembly.LoadFrom(path);
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[BetterHologram] resolve {name} failed: {ex.Message}");
                return null;
            }
        }

        AppDomain.CurrentDomain.AssemblyResolve += (_, e) => Load(new AssemblyName(e.Name).Name);

        var ctx = System.Runtime.Loader.AssemblyLoadContext.GetLoadContext(typeof(ModEntry).Assembly);
        if (ctx != null)
        {
            ctx.Resolving += (_, e) => Load(new AssemblyName(e.Name).Name);
        }
    }

    // Harmony's transpiler path on Linux can fail to resolve libgcc_s/libunwind
    // unless they are loaded with RTLD_GLOBAL. This preloads them via dlopen.
    private static void EnsureHarmonyNativeDependencies()
    {
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Linux))
        {
            return;
        }

        PreloadLinuxNativeLibrary("libgcc_s.so.1", "/usr/lib/libgcc_s.so.1", "/lib64/libgcc_s.so.1", "/lib/libgcc_s.so.1");
        PreloadLinuxNativeLibrary("libunwind.so.8", "/usr/lib/libunwind.so.8", "/lib64/libunwind.so.8", "/lib/libunwind.so.8");
    }

    private static void PreloadLinuxNativeLibrary(params string[] candidates)
    {
        foreach (var candidate in candidates)
        {
            if (TryDlopenGlobal(candidate, out _, out _))
            {
                return;
            }
        }
    }

    private static bool TryDlopenGlobal(string libraryName, out IntPtr handle, out string? error)
    {
        const int RtldNow = 2;
        const int RtldGlobal = 0x100;
        const string libdl = "libdl.so.2";

        handle = IntPtr.Zero;
        error = null;

        try
        {
            if (!NativeLibrary.TryLoad(libdl, out var libdlHandle))
            {
                error = $"failed to load {libdl}";
                return false;
            }

            if (!NativeLibrary.TryGetExport(libdlHandle, "dlopen", out var dlopenPtr) ||
                !NativeLibrary.TryGetExport(libdlHandle, "dlerror", out var dlerrorPtr))
            {
                error = "failed to resolve dlopen/dlerror";
                return false;
            }

            var dlopen = Marshal.GetDelegateForFunctionPointer<DlopenDelegate>(dlopenPtr);
            var dlerror = Marshal.GetDelegateForFunctionPointer<DlerrorDelegate>(dlerrorPtr);

            dlerror();
            handle = dlopen(libraryName, RtldNow | RtldGlobal);
            if (handle != IntPtr.Zero)
            {
                return true;
            }

            var errorPtr = dlerror();
            error = errorPtr == IntPtr.Zero ? "unknown dlopen error" : Marshal.PtrToStringAnsi(errorPtr);
            return false;
        }
        catch (Exception ex)
        {
            error = ex.Message;
            return false;
        }
    }

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate IntPtr DlopenDelegate([MarshalAs(UnmanagedType.LPUTF8Str)] string fileName, int flags);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate IntPtr DlerrorDelegate();
}


