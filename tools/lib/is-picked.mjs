/**
 * tools/lib/is-picked.mjs — viewer.html 判定逻辑的唯一工具侧副本。
 *
 * 为什么必须集中：这段判定被量化脚本、分类回归、回归门三处需要。
 * 复制多份必然漂移，而漂移之后"命中率"测的就变成副本之间的差异，不是代码的行为。
 *
 * 改这里必须同步改 viewer.html 的 keyTail / resolveByKey / isPicked（语义逐字一致）。
 */

/** chosenKey / option.key 是复合路径，取 `.options.<ID>#<n>` 尾段；短形态原样返回 */
export function keyTail(k) {
  if (typeof k !== 'string') return '';
  const m = /\.options\.([^#]+#\d+)$/.exec(k);
  return m ? m[1] : k;
}

/** chosenKey 能唯一命中时返回那个候选，否则 null（与 viewer 的 WeakMap 缓存等价） */
export function resolveByKey(c) {
  if (!c.chosenKey) return null;
  const want = keyTail(c.chosenKey);
  const hits = (c.options || []).filter((o) => o.key && (o.key === c.chosenKey || keyTail(o.key) === want));
  return hits.length === 1 ? hits[0] : null;
}

/** 现状（改后）的判定：chosenKey 优先，解析不出来才退回 picked */
export function isPicked(c, o) {
  const byKey = resolveByKey(c);
  if (byKey) return byKey === o;
  return isPickedLegacy(c, o);
}

/** 改造前的判定，逐字保留：用于"改后命中数 ≥ 改前"的回归断言 */
export function isPickedLegacy(c, o) {
  if (c.picked == null) return false;
  if (o.id === c.picked || o.title === c.picked) return true;
  if (c.kind === 'rest_site') {
    return (c.picked === 'rest' && o.id === 'HEAL')
      || (c.picked === 'rest_site' && o.id === 'HEAL')
      || (c.picked === 'smith' && o.id === 'SMITH');
  }
  return false;
}

export const pickedBy = (fn) => (c) => (c.options || []).filter((o) => fn(c, o));
export const pickedByViewer = pickedBy(isPicked);
export const pickedByViewerLegacy = pickedBy(isPickedLegacy);
