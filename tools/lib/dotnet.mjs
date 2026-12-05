/**
 * tools/lib/dotnet.mjs — dotnet 定位的唯一实现。
 *
 * 为什么必须只有一份：`check.mjs`（巡检）与 `tools/dump-hooks.mjs`（反射）都曾各自探一次，
 * 结果一个能跑、一个静默失败。路径探测这种"环境假设"写两遍必然分叉。
 *
 * 探测顺序（与 check.mjs 一致）：
 *   DOTNET_ROOT → ~/.dotnet（用户级安装，SDK 可能就装在这）→ Program Files / 系统目录 → PATH
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function findDotnet() {
  const win = process.platform === 'win32';
  const exe = win ? 'dotnet.exe' : 'dotnet';
  const home = process.env.USERPROFILE || process.env.HOME || '';

  const candidates = [
    process.env.DOTNET_ROOT && path.join(process.env.DOTNET_ROOT, exe),
    home && path.join(home, '.dotnet', exe),
    win && 'C:\\Program Files\\dotnet\\dotnet.exe',
    win && 'C:\\Program Files (x86)\\dotnet\\dotnet.exe',
    !win && '/usr/share/dotnet/dotnet',
    !win && '/usr/local/share/dotnet/dotnet',
  ].filter(Boolean);

  for (const c of candidates) {
    try { if (fs.existsSync(c)) return c; } catch { /* 忽略不可读路径 */ }
  }

  const w = spawnSync(win ? 'where' : 'which', ['dotnet'], { encoding: 'utf8' });
  const hit = (w.status === 0 && (w.stdout || '').trim().split(/\r?\n/)[0]) || null;
  try { return hit && fs.existsSync(hit) ? hit : null; } catch { return null; }
}

/** 把 dotnet 目录补进 PATH（spawn 子进程需要能解析到 host） */
export function ensureDotnetPath(dotnet) {
  if (!dotnet) return null;
  const dir = path.dirname(dotnet);
  const cur = process.env.PATH || '';
  if (!cur.split(path.delimiter).includes(dir)) {
    process.env.PATH = dir + path.delimiter + cur;
  }
  return dotnet;
}

/** 已安装的 SDK 版本列表（用于"有 dotnet 但没有 9.x"这种更细的判断） */
export function sdkVersions(dotnet) {
  if (!dotnet) return [];
  const r = spawnSync(dotnet, ['--list-sdks'], { encoding: 'utf8' });
  return ((r.stdout || '').trim().split(/\r?\n/).filter(Boolean));
}

/** 一次性拿到"可用的 dotnet + SDK 版本"，失败时给出可读原因 */
export function resolveDotnet({ needMajor = 9 } = {}) {
  const dotnet = findDotnet();
  if (!dotnet) {
    return {
      ok: false,
      reason: '找不到 dotnet（探测顺序：DOTNET_ROOT → ~/.dotnet → Program Files → PATH）',
      hint: '若 SDK 装在用户级目录，确保 ~/.dotnet 存在；或设置 DOTNET_ROOT。',
    };
  }
  ensureDotnetPath(dotnet);
  const sdks = sdkVersions(dotnet);
  if (needMajor && !sdks.some((s) => new RegExp(`^${needMajor}\\.`).test(s))) {
    return {
      ok: false, dotnet, sdks,
      reason: `找到 dotnet(${dotnet})，但没有 ${needMajor}.x SDK`,
      hint: `现有：${sdks.join(', ') || '无'}`,
    };
  }
  return { ok: true, dotnet, sdks };
}
