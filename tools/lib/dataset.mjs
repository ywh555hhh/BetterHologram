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
 *
 * **刻意覆盖目录里的全部文件，不套用统计过滤器。**
 * 原因：过滤器是"统计时怎么算"，不是"世界有没有变"。
 * 一个空文件/一盘刚开始的局，过滤后会得到与基线相同的结论，
 * 但世界确实变了——那时应该 exit 3（基线需重录），而不是假装没事。
 * 统计口径（minFloors / analyzed 条数）单独记录，不参与哈希。
 *
 * @param {string[]} files 文件路径（顺序无关）
 */
export function datasetIdentity(files) {
  const h = crypto.createHash('sha256');
  let count = 0;
  let bytes = 0;
  const names = [];
  for (const f of [...files].sort()) {
    let buf;
    try { buf = fs.readFileSync(f); } catch { continue; }
    const name = path.basename(f);
    h.update(name);
    h.update('\0');
    h.update(crypto.createHash('sha256').update(buf).digest('hex'));
    h.update('\n');
    count++;
    bytes += buf.length;
    names.push(name);
  }
  // namesHash：仅文件名的哈希，便于人读"是不是同一批文件"
  const namesHash = crypto.createHash('sha256').update(names.join('\n')).digest('hex').slice(0, 16);
  return {
    files: count,
    bytes,
    namesHash,
    // sha256 同时含文件名与内容，比 namesHash 更严：改名不会漏检，改内容也会触发
    sha256: h.digest('hex').slice(0, 16),
  };
}

/** 人读的标识串，直接进报告，避免"两个数字之间没法比" */
export const datasetLabel = (d) => (d ? `${d.files} 文件 / ${(d.bytes / 1024).toFixed(0)}KB / sha ${d.sha256}` : '未知数据集');

/** 两个标识是否同一数据集 */
export const sameDataset = (a, b) =>
  !!a && !!b && a.files === b.files && a.sha256 === b.sha256;

/** 报告里用的短标识：文件数 + sha 前 8 位 + 文件名哈希前 8 位 */
export const datasetShort = (d) => (d ? `${d.files}f / ${d.sha256.slice(0, 8)} / names ${d.namesHash.slice(0, 8)}` : '未知');
