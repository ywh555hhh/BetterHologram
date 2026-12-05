/**
 * tools/lib/dataset.mjs — 数据集标识：让基线只对"同一批数据"负责。
 *
 * 为什么必须有：基线里只存 `{decisions:319,...}` 时，它绑不住任何数据集。
 * 用户一玩，`--expect` 全线漂移 → 门永远红 → 人把门关掉；或者有人直接重录基线，
 * 门变绿但没人知道它在比什么。两种情况都让"回归门"变成随机数门。
 *
 * 标识 = 文件数 + 内容哈希（按文件名排序后逐个哈希再合并），不含 mtime。
 * 内容没变、只是改了时间戳，不应触发"数据集变更"。
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/** 列出目录下（或单个文件）参与统计的 json */
export function collectRunFiles(target) {
  if (!fs.existsSync(target)) return [];
  const st = fs.statSync(target);
  if (!st.isDirectory()) return target.endsWith('.json') ? [target] : [];
  return fs.readdirSync(target)
    .filter((f) => f.endsWith('.json') && f !== 'latest.json')
    .map((f) => path.join(target, f))
    .sort();
}

/**
 * 计算数据集标识。
 * @param {string[]} files 已排序或未排序的文件路径
 * @param {(doc:any)=>boolean} [filter] 只统计符合条件的文件（例如 floors>=20）
 */
export function datasetIdentity(files, filter) {
  const rows = [];
  const h = crypto.createHash('sha256');
  for (const f of [...files].sort()) {
    let buf;
    try { buf = fs.readFileSync(f); } catch { continue; }
    if (filter) {
      let doc;
      try { doc = JSON.parse(buf.toString('utf8')); } catch { continue; }
      if (!filter(doc)) continue;
    }
    const name = path.basename(f);
    h.update(name);
    h.update('\0');
    h.update(crypto.createHash('sha256').update(buf).digest('hex'));
    h.update('\n');
    rows.push({ name, bytes: buf.length });
  }
  return {
    files: rows.length,
    bytes: rows.reduce((s, r) => s + r.bytes, 0),
    sha256: h.digest('hex').slice(0, 16),
  };
}

/** 人读的标识串，直接进报告，避免"两个数字之间没法比" */
export const datasetLabel = (d) => (d ? `${d.files} 文件 / ${(d.bytes / 1024).toFixed(0)}KB / sha ${d.sha256}` : '未知数据集');

/** 两个标识是否同一数据集 */
export const sameDataset = (a, b) =>
  !!a && !!b && a.files === b.files && a.sha256 === b.sha256;
