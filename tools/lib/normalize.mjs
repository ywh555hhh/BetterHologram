/**
 * tools/lib/normalize.mjs — 把一份 run 归一成"可交给大佬看的记录"。
 *
 * 只做两件事，且都**偏保守**（宁可留脏也不许误合并）：
 *   1) granted 抽取：自动获得（宝箱/奖励直接给）不是决策点，从 choices 里摘出来进 grants。
 *   2) 重复合并：同一决策点被记多条时，只在**能证明是同一次决策**的情况下合并。
 *
 * 为什么不直接改历史数据：runs 是采集成品，改写历史等于伪造证据。
 * 归一化发生在"读取 → 展示/评审"这一层；audit 用它评判"交出去的东西"，raw 仍然可查。
 *
 * 判据来源：docs/SPEC.md R1（不多不少）与 §5.1（granted 不进决策分母）。
 */

const ACQUIRE_NOTE = /acquired|obtained|granted/i;

/** 与 Recording/DecisionSchema.cs 的 IsGranted 逐字对应 */
export function isGranted(choice) {
  const n = (choice.options || []).length;
  if (n >= 2) return false;
  if (ACQUIRE_NOTE.test(choice.note || '')) return true;
  return choice.kind === 'relic' && n < 2;
}

const candKey = (o) => o.key ?? o.id ?? o.title ?? '?';
const candSet = (c) => (c.options || []).map(candKey);
const sameSet = (a, b) => a.length === b.length && [...a].sort().join('\u0000') === [...b].sort().join('\u0000');
const superset = (a, b) => b.every((x) => a.includes(x));
const outcomeOf = (c) => c.chosenKey ?? c.picked ?? null;

/**
 * 保守合并同一决策点的多条记录。返回 { merged, suspects }。
 * 合并条件（任一）：
 *   - 候选集完全相同
 *   - 一方候选集是另一方超集，且两者结果相同
 *   - **[a] 一方没有结果、另一方有结果，且两者候选集存在包含关系**
 *     （"还没选"与"选了 X"在同一次决策里不可能同时为真，保留信息更多的一条）
 *
 * 不论走哪条，**被吸收的那条都要进 mergedFrom**，不许静默丢弃——
 * 将来要论证"R1 不多"，必须能回查"这两条确实是同一次决策"。
 *
 * 其它情况一律保留，全部标 dupSuspect（两条都标，便于人查）。
 */
export function mergeDuplicates(rows) {
  const groups = new Map();
  for (const c of rows) {
    const k = `${c?.kind ?? '?'}|${c?.floor ?? '?'}|${c?.roomId ?? ''}|${c?._seq ?? 0}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }

  const merged = [];
  const suspects = [];
  for (const [k, list] of groups) {
    if (list.length === 1) { merged.push(list[0]); continue; }

    // 逐条尝试并入某个已有的"代表"
    const reps = [];
    for (const row of list) {
      const set = candSet(row);
      let absorbed = false;
      for (const rep of reps) {
        const repSet = candSet(rep);
        const same = sameSet(set, repSet);
        const repSuper = superset(repSet, set);
        const rowSuper = superset(set, repSet);
        const repOut = outcomeOf(rep);
        const rowOut = outcomeOf(row);
        const sameOutcome = repOut === rowOut;

        // [a] 空结果可被有结果的一条吸收，但要求候选集有包含关系。
        // 没有包含关系时（例如 4:null 与 3:heal 且 3 里有 4 没有的卡）不许吸收。
        const nullAbsorb = (repOut == null) !== (rowOut == null) && (repSuper || rowSuper);

        if (same || ((repSuper || rowSuper) && sameOutcome) || nullAbsorb) {
          // 决定保留谁的候选集：信息更多的（超集）优先
          const keepRow = rowSuper && !repSuper;
          const absorbedSet = keepRow ? repSet : set;
          const keepOut = repOut ?? rowOut;
          if (keepRow) {
            rep.options = row.options;
            rep.chosenKey = row.chosenKey ?? rep.chosenKey;
            rep.picked = row.picked ?? rep.picked;
          } else if (repOut == null && rowOut != null) {
            rep.chosenKey = row.chosenKey ?? rep.chosenKey;
            rep.picked = row.picked ?? rep.picked;
          }
          (rep.mergedFrom ||= []).push({
            floor: row.floor,
            kind: row.kind,
            roomId: row.roomId ?? null,
            options: absorbedSet,
            outcome: rowOut,
            reason: nullAbsorb ? 'null-outcome absorbed' : 'same-outcome',
          });
          absorbed = true;
          break;
        }
      }
      if (!absorbed) reps.push(row);
    }

    if (reps.length === 1) {
      const r = reps[0];
      const distinct = new Set(list.map((x) => candSet(x).sort().join(',')).values());
      merged.push({ ...r, mergedCount: list.length, mergedVariants: distinct.size });
    } else {
      // 判不准：全部保留，且都标出来
      for (const r of reps) {
        suspects.push({ group: k, rows: reps.length, sets: reps.map((x) => candSet(x).length) });
        merged.push({ ...r, dupSuspect: true });
      }
    }
  }
  return { merged, suspects };
}

/** 归一化一份 run 文档，返回新文档（不改原对象）与统计 */
export function normalizeDoc(doc) {
  const all = doc.choices || [];
  const grants = [];
  const decisions = [];
  for (const c of all) {
    if (isGranted(c)) {
      grants.push({
        kind: 'granted',
        floor: c.floor,
        roomId: c.roomId,
        itemId: c.picked ?? null,
        title: c.chosenTitle ?? c.picked ?? null,
        note: c.note ?? null,
      });
    } else {
      decisions.push(c);
    }
  }

  annotateSeqInFloor(decisions);
  const beforeDup = countDupGroups(decisions);
  const { merged, suspects } = mergeDuplicates(decisions);
  const afterDup = countDupGroups(merged);

  return {
    doc: { ...doc, choices: merged, grants },
    stats: {
      rawChoices: all.length,
      grants: grants.length,
      decisionsRaw: decisions.length,
      decisionsMerged: merged.length,
      beforeDup,
      afterDup,
      dupSuspectGroups: suspects.length,
      suspects,
    },
  };
}

/**
 * 给每条 choices 计算「层内序号」（SPEC §0 要求的分组维度）。
 *
 * 为什么不能简单按出现顺序编号：那样每条都唯一，就永远判不出重复——
 * 等于把门焊死在开的位置。
 *
 * 规则：**按"结果"划分**。
 *   - 同一 (kind, floor, roomId) 内，出现过的第 k 个**不同的非空结果**记为 seq=k；
 *   - 没有结果的（null）**继承前一个 seq**（找不到就 0）——它们与相邻那条是同一次决策的不同阶段。
 * 这样：
 *   - `3:ORBIT | 3:HAMMER_TIME | 3:QUASAR` → seq 0/1/2 → 三次真实决策，不判重复；
 *   - `3:VOID_FORM | 3:null` → 两者 seq 相同 → 仍是重复；
 *   - dialogue 页与真实事件页（结果相同）→ seq 相同 → 仍能识别为重复。
 */
export function annotateSeqInFloor(choices) {
  // groupKey -> { order: Map<outcome,seq>, last, sets: Map<seq, Set<candidateKey>>, next }
  const state = new Map();
  for (const c of choices || []) {
    const gk = `${c?.kind ?? '?'}|${c?.floor ?? '?'}|${c?.roomId ?? ''}`;
    let st = state.get(gk);
    if (!st) { st = { order: new Map(), last: 0, next: 1, sets: new Map() }; state.set(gk, st); }

    const cands = (c?.options || []).map((o) => o.key ?? o.id ?? o.title ?? '?');
    const prev = st.sets.get(st.last) || new Set();
    // 与"当前序号"的候选集**完全不相交**且本行候选 >=2：这是另一次决策（同一层同房间可以有多次奖励）
    const out = outcomeOf(c);
    // 只有"结果还没出现过（或压根没有结果）"时，候选集完全不相交才说明是另一次决策；
    // 结果相同说明是同一次决策的不同页（例如 dialogue 页 + 真实选项页），不能拆。
    const disjointNewDecision = cands.length >= 2 && prev.size > 0
      && !cands.some((k) => prev.has(k))
      && (out == null || !st.order.has(out));
    if (disjointNewDecision) {
      c._seq = st.next++;
    } else if (out == null) {
      c._seq = st.last;
    } else {
      if (!st.order.has(out)) st.order.set(out, st.next++);
      c._seq = st.order.get(out);
      st.last = c._seq;
    }

    if (!st.sets.has(c._seq)) st.sets.set(c._seq, new Set());
    for (const k of cands) st.sets.get(c._seq).add(k);
    if (c._seq > st.last) st.last = c._seq;
  }
  return choices;
}

/** 统计"同一决策点多条"的组数（与 audit.mjs 的 R1-dedup 同判定） */
export function countDupGroups(rows) {
  const groups = new Map();
  for (const c of rows) {
    const k = `${c?.kind ?? '?'}|${c?.floor ?? '?'}|${c?.roomId ?? ''}|${c?._seq ?? 0}`;
    groups.set(k, (groups.get(k) || 0) + 1);
  }
  let n = 0;
  for (const v of groups.values()) if (v > 1) n++;
  return n;
}

/** 可回答率：能算出「候选集 − 结果」的决策点 / 全部决策点（SPEC R4） */
export function answerability(rows) {
  let total = 0;
  let answerable = 0;
  for (const c of rows) {
    if (isGranted(c)) continue;
    total++;
    const opts = c.options || [];
    if (opts.length < 2) continue;
    const out = outcomeOf(c);
    if (out == null) continue;
    const hit = opts.some((o) => (o.key ?? o.id) === out || o.id === out || o.title === out);
    if (hit) answerable++;
  }
  return { total, answerable, rate: total ? answerable / total : 0 };
}
