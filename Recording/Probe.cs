using System.Collections;
using System.Reflection;
using System.Text;
using HarmonyLib;
using MegaCrit.Sts2.Core.Hooks;

namespace BetterHologram.Recording;

/// <summary>
/// Diagnostic probe v2. Patches the known Hook.* methods and records, for each
/// call, only the parameter names/types and a shallow summary of each argument.
/// Shallow on purpose: v1 walked the whole object graph and hard-crashed the
/// client when the merchant screen opened.
/// </summary>
public static class Probe
{
    private static readonly string[] HookNames =
    {
        "ModifyRewards",
        "BeforeCombatRewardOffered",
        "AfterRewardTaken",
        "TryModifyCardRewardOptions",
        "ModifyCardRewardAlternatives",
        "AfterModifyingCardRewardOptions",
        "ModifyRestSiteHealRewards",
        "AfterItemPurchased",
        "ModifyMerchantPrice",
        "ShouldAllowMerchantCardRemoval",
        "AfterRoomEntered",
        "BeforeRoomEntered",
    };

    // Re-entrancy guard: a hook may be invoked from inside a property getter
    // that we touch while summarising; without this the postfix recurses until
    // the stack dies and the game hard-crashes.
    [ThreadStatic] private static int _depth;

    private static readonly object Gate = new();
    private static int _seq;
    private static bool _attached;

    public static string LogPath
    {
        get
        {
            var dir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "SlayTheSpire2", "BetterHologram");
            Directory.CreateDirectory(dir);
            return Path.Combine(dir, "probe.jsonl");
        }
    }

    public static void Attach(Harmony harmony)
    {
        if (_attached) return;
        _attached = true;

        var postfix = new HarmonyMethod(typeof(Probe).GetMethod(
            nameof(GenericPostfix),
            BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic));

        int ok = 0, fail = 0;
        foreach (var name in HookNames)
        {
            var methods = typeof(Hook)
                .GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance)
                .Where(m => m.Name == name)
                .ToArray();

            foreach (var m in methods)
            {
                try
                {
                    harmony.Patch(m, postfix: postfix);
                    ok++;
                }
                catch (Exception ex)
                {
                    fail++;
                    Write($"{{\"seq\":{Interlocked.Increment(ref _seq)},\"error\":\"patch {name}: {Esc(ex.Message)}\"}}");
                }
            }
        }

        Write($"{{\"seq\":{Interlocked.Increment(ref _seq)},\"info\":\"probe v2 attached\",\"patched\":{ok},\"failed\":{fail}}}");
        Console.WriteLine($"[BetterHologram] probe v2 attached, patched={ok}, failed={fail}, log={LogPath}");
    }

    public static void GenericPostfix(object[] __args, MethodBase __originalMethod)
    {
        if (_depth > 0)
        {
            return;
        }

        _depth++;
        try
        {
            var parameters = __originalMethod.GetParameters();
            var sb = new StringBuilder(400);
            sb.Append("{\"seq\":").Append(Interlocked.Increment(ref _seq));
            sb.Append(",\"hook\":\"").Append(Esc(__originalMethod.Name)).Append('"');
            sb.Append(",\"thread\":").Append(Environment.CurrentManagedThreadId);
            sb.Append(",\"params\":[");

            for (int i = 0; i < __args.Length; i++)
            {
                if (i > 0) sb.Append(',');
                var p = i < parameters.Length ? parameters[i] : null;
                sb.Append("{\"name\":\"").Append(Esc(p?.Name ?? $"arg{i}")).Append('"');
                sb.Append(",\"type\":\"").Append(Esc(TypeName(p?.ParameterType))).Append('"');
                if (p != null && p.ParameterType.IsByRef) sb.Append(",\"byref\":true");
                sb.Append(",\"value\":");
                Summarize(sb, __args[i], 0);
                sb.Append('}');
            }

            sb.Append("]}");
            Write(sb.ToString());
        }
        catch (Exception ex)
        {
            Write($"{{\"seq\":{Interlocked.Increment(ref _seq)},\"error\":\"postfix {Esc(__originalMethod.Name)} {Esc(ex.GetType().Name)}: {Esc(ex.Message)}\"}}");
        }
        finally
        {
            _depth--;
        }
    }

    private static string TypeName(Type? t)
    {
        if (t == null) return "?";
        return t.IsByRef ? t.GetElementType()!.Name : t.Name;
    }

    /// <summary>Shallow, allocation-light summary. Never walks Godot node trees.</summary>
    private static void Summarize(StringBuilder sb, object? value, int depth)
    {
        if (value == null) { sb.Append("null"); return; }
        if (value is string s) { sb.Append('"').Append(Esc(s)).Append('"'); return; }
        if (value is bool b) { sb.Append(b ? "true" : "false"); return; }
        if (value is Enum e) { sb.Append('"').Append(Esc(e.ToString())).Append('"'); return; }
        if (value is int or long or short or byte or float or double or decimal)
        {
            sb.Append(Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture));
            return;
        }
        if (value is Type t) { sb.Append('"').Append(Esc(t.Name)).Append('"'); return; }

        var type = value.GetType();
        if (type.FullName != null && type.FullName.StartsWith("Godot."))
        {
            sb.Append('"').Append(Esc(type.Name)).Append('"');
            return;
        }

        // Collections: count + identifiers of the first few items only.
        if (value is IEnumerable list && value is not string)
        {
            var items = new List<object?>();
            try
            {
                foreach (var item in list)
                {
                    items.Add(item);
                    if (items.Count >= 8) break;
                }
            }
            catch (Exception ex)
            {
                sb.Append("{\"_type\":\"").Append(Esc(type.Name)).Append("\",\"error\":\"")
                  .Append(Esc(ex.GetType().Name)).Append("\"}");
                return;
            }

            int count;
            try { count = value is ICollection c ? c.Count : items.Count; }
            catch { count = items.Count; }

            sb.Append("{\"_type\":\"").Append(Esc(type.Name)).Append("\",\"count\":").Append(count);
            sb.Append(",\"items\":[");
            for (int i = 0; i < items.Count; i++)
            {
                if (i > 0) sb.Append(',');
                Summarize(sb, items[i], depth + 1);
            }
            sb.Append("]}");
            return;
        }

        if (depth >= 1)
        {
            sb.Append('"').Append(Esc(ShortIdentity(value, type))).Append('"');
            return;
        }

        // A plain object: identity + a few cheap scalar-ish members.
        sb.Append("{\"_type\":\"").Append(Esc(type.Name)).Append('"');
        sb.Append(",\"id\":\"").Append(Esc(ShortIdentity(value, type))).Append('"');

        int written = 0;
        foreach (var p in type.GetProperties(BindingFlags.Public | BindingFlags.Instance))
        {
            if (written >= 6) break;
            if (p.GetIndexParameters().Length > 0) break;
            var pt = p.PropertyType;
            bool keep = pt == typeof(string) || pt == typeof(int) || pt == typeof(long)
                        || pt.IsEnum || pt == typeof(bool);
            if (!keep) continue;

            object? v;
            try { v = p.GetValue(value); }
            catch { continue; }

            sb.Append(",\"").Append(Esc(p.Name)).Append("\":");
            Summarize(sb, v, depth + 1);
            written++;
        }

        sb.Append('}');
    }

    private static string ShortIdentity(object value, Type type)
    {
        foreach (var name in new[] { "Id", "Entry", "Key", "Name" })
        {
            var p = type.GetProperty(name, BindingFlags.Public | BindingFlags.Instance);
            if (p == null || p.PropertyType != typeof(string)) continue;
            try
            {
                var v = (string?)p.GetValue(value);
                if (v != null && v.Length <= 60) return v;
            }
            catch { }
        }

        try
        {
            var text = value.ToString();
            if (text != null && text.Length <= 60 && !text.Contains('@')) return text;
        }
        catch { }

        return type.Name;
    }

    private static string Esc(string s)
    {
        var sb = new StringBuilder(s.Length + 8);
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
        return sb.ToString();
    }

    private static void Write(string line)
    {
        try
        {
            lock (Gate)
            {
                File.AppendAllText(LogPath, line + Environment.NewLine, Encoding.UTF8);
            }
        }
        catch
        {
            // ignored - probe must never break the game
        }
    }
}
