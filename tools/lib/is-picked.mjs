/**
 * tools/lib/is-picked.mjs — viewer.html:392 的 isPicked() 与 C# 的 chosenKey 判定的唯一副本。
 *
 * 为什么要单独抽出来：这个判定至少被三个地方需要（量化脚本、分类回归、以后的 viewer 修复验证）。
 * 复制三份就会漂移，漂移之后"一致率"这类数字就失去意义——测的会变成副本之间的差异。
 */

/**
 * 逐字复刻 viewer.html:392 的 isPicked()，包括 rest_site 的硬编码映射。
 * 改这里就必须同步改 viewer.html，否则 tools 与前端会给出不同答案。
 */
export function isPicked(c, o) {
  if (c.picked == null) return false;
  if (o.id === c.picked || o.title === c.picked) return true;
  if (c.kind === 'rest_site') {
    return (c.picked === 'rest' && o.id === 'HEAL')
      || (c.picked === 'rest_site' && o.id === 'HEAL')
      || (c.picked === 'smith' && o.id === 'SMITH');
  }
  return false;
}

/** C# 侧 ProjectSnapshot / BuildRunDigest 的判定：o.key == chosenKey */
export const byChosenKey = (o, chosenKey) => o.key != null && o.key === chosenKey;

/** viewer 当前会标成"已选"的那些候选 */
export const pickedByViewer = (c) => (c.options || []).filter((o) => isPicked(c, o));

/** chosenKey 指向的那些候选 */
export const pickedByKey = (c) => (c.options || []).filter((o) => byChosenKey(o, c.chosenKey));
