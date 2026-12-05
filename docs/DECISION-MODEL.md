# DECISION-MODEL · 决策点聚合根设计

**状态**：设计稿，**第 1 步已落地**（类型与不变量，未接 hook）。
实现见 `Recording/DecisionSchema.cs`（标注层）+ `Recording/Decision.cs`（聚合根），
不变量由 `tools/test-decision-invariants.mjs` 的 19 条断言守着，已接入 `check-all` 第 5 道门。
采集尚未接入：`Recorder` 仍写 `schema:2` 的追加日志。

**口径修正（`SPEC.md` §5.1）**：`granted`（自动获得）不算决策点。
真实数据 383 条 = 决策点 **319** + granted **64**；归因命中 **161/209 = 77.0%**（viewer 修好后；修好前 135/209 = 64.6%）。
本节下面所有百分比若与此冲突，以 `SPEC.md` §5.1 为准。
**前置**：`docs/DATA-AUDIT.md`（缺口）、`docs/HOOKS.md`（能力边界）、`docs/SNAPSHOT-SCHEMA.md`（字段契约）。
**目标**：让「当时还能选什么」成为一个**可查询**的问题，而不是靠猜。

---

## 0. 一条改变设计前提的事实

`docs/HOOKS.md` 证实：154 个 Hook 里，**只有事件房**有"选择已发生"的回调
（`NEventRoom.BeforeOptionChosen`）。下面是四类决策的信号源现状：

| 决策类型 | 候选从哪来 | 选中项从哪来 |
|---|---|---|
| 事件房 | 轮询房间的 option 列表 | ✅ `BeforeOptionChosen` |
| 休息处 | `ModifyRestSiteOptions` | ❌ 无回调 |
| 商店 | `ModifyMerchantPrice` + 条目 | ⚠️ 只有 `AfterItemPurchased` |
| 卡牌三选一 | `ModifyCardRewardCreationOptions` 等 | ❌ 只有 `AfterRewardTaken`（奖励对象，非卡 id） |
| 遗物 / Boss 遗物 | ❌ **零 hook** | ❌ **零 hook** |

**结论：模型不能是"回调驱动"的。** 如果按"等游戏告诉我选了什么"来设计，
四类决策永远拿不到结果——这正是当前 `R3-attribution` 72.1% 失败的结构性原因。

所以模型必须是**状态驱动**：在决策前后各拍一次状态，用差分得出结果；
回调只作为"锦上添花的证据"，不是必要条件。

---

## 1. 聚合根

```text
Decision {
  id:          string      // 稳定身份，见 §2
  kind:        enum        // card_reward | event | rest_site | shop | relic | boss_relic | map_path
  at: { act, floor, col, row, seq }
  openedAt:    instant     // 候选开始可见的时刻
  committedAt: instant?    // 候选被冻结的时刻；null = 还没结束
  candidates:  Candidate[] // 冻结后不可追加
  outcome:     Outcome?    // null = 未决策 / 未知
  evidence:    enum        // callback | diff | poll | manual
  confidence:  enum        // certain | inferred | unknown
  missing:     Missing[]   // 每个缺失字段一条，见 §4
}

Candidate {
  key:        string       // <id>#<occurrence>，决策内唯一
  id:         string?
  title:      string?
  kind:       string?
  price:      int?         // 仅商店
  seenAt:     instant      // 这个候选第一次出现的时刻
}

Outcome {
  key:        string?      // 指向 Candidate.key；null 表示"选了但没能对上"
  label:      string?      // 人类可读兜底
  reason:     string?      // key 为 null 时必填
}
```

### 三条不变量（这是整个模型的全部价值）

1. **`candidates` 在 `committedAt` 之后不可变。** commit 前的追加是"收集"，
   commit 后再追加就是 bug。→ 直接消灭 `R2-moment`。
2. **`outcome.key` 要么指向 `candidates` 里存在的 key，要么为 null 且 `reason` 非空。**
   不存在"有结果但候选集里找不到、也不解释"的状态。→ 把 `R3` 从 72% 失败变成"0 未解释"。
3. **一个 `(kind, at)` 只能有一个 `Decision`。** → 直接消灭 `R1-dedup`。

---

## 2. 稳定身份 `Decision.id`

现有代码的根本问题是 `choices` 是追加日志、没有身份，所以 `rest_site` 一次决策被记了 4 条。

```text
id = <kind>#<act>#<floor>#<col>,<row>#<seqInFloor>
```

- `seqInFloor`：同层同房间内的第几次决策（一间商店可能有多次购买）。
- 只依赖**已在快照里**的位置信息，不依赖对象引用（引用会失效、不可持久化）。
- 幂等：同一个位置再次打开决策时，用同一 id 覆盖/合并，而不是追加。

---

## 3. 采集策略：按决策类型分档

| 类型 | 候选 | 结果 | evidence | confidence 上限 |
|---|---|---|---|---|
| 事件房 | 轮询 option 列表 | `BeforeOptionChosen` | `callback` | `certain` |
| 休息处 | `ModifyRestSiteOptions` | 前后差分（HP/牌组是否升级） | `diff` | `inferred` |
| 商店 | 条目 + `ModifyMerchantPrice` | `AfterItemPurchased` + 金币差分 | `diff` | `inferred` |
| 卡牌三选一 | `ModifyCardRewardCreationOptions` / `TryModifyCardRewardOptions` | 前后牌组差分 | `diff` | `inferred` |
| 遗物 | **拿不到候选** | 遗物列表差分 | `diff` | `inferred`，候选集必须写 `missing` |
| Boss 遗物 | **拿不到候选** | 同上 | `diff` | 同上 |
| 地图选路 | 当前节点的 `children` | `ShouldProceedToNextMapPoint` | `callback` 或 `diff` | `certain` |

> **`confidence` 不是装饰**。`inferred` 意思是"我用差分推出来的，可能错"。
> 把推断结果标成 `certain` 就是撒谎，而一份会撒谎的证据比没有证据更坏——
> 复盘的人无法判断哪一条可信。

---

## 4. 缺失语义：三态，不用哨兵

现在是 `-1` / `0` / `null` 混用，读者无法区分"真的是 0"和"没采到"。
改成三态，且**缺失必须带原因**：

```text
Missing { field: string, reason: enum, note: string? }
reason: no_hook | hook_not_fired | not_exposed | diff_ambiguous | parse_error
```

规则：

- 数值字段 = `null` 表示未知，**不再用 `-1` 哨兵**。
- 任何 `null` 都必须在 `missing` 里有一条说明。
- 渲染层看到 `null` 一律显示 `?`（`ShareCard.Hp()` 已经是这个行为，保持不变）。

这一条直接落实 `SPEC` 的「缺失必须显式标注，不许用 0 兜底」，并且把
`DATA-AUDIT` 里 `-1` 与真值不可区分的问题一起消掉。

---

## 5. 与现有实现的映射（哪些留、哪些改、哪些弃用）

| 现有 | 处置 | 理由 |
|---|---|---|
| `ChoiceRow.Options`「只增不删的候选账本」 | **改**：加 `committedAt`，冻结后拒绝追加 | 消灭 `R2-moment` |
| `choices[]` 追加日志 | **改**：按 `Decision.id` 去重合并 | 消灭 `R1-dedup` 53 条 |
| `OptionRow.Key = Id#Occurrence` | **留** | 这是现有代码最扎实的设计，直接作为 `Candidate.key` |
| `picked` + `chosenKey` 两套并行语义 | **改**：只留 `outcome.key`，`picked` 降级为 `label` | 两套语义是 `R3` 的根因 |
| `note` 自由文本 | **留**：作为 `Outcome.reason` 的自由补充 | 已有数据里已有价值信息 |
| `corrupt` | **留**：映射为 `confidence: unknown` | 语义一致 |
| `-1` 哨兵 | **改**：`null` + `missing[]` | 见 §4 |
| `TrackRelics` 差分反推 | **留**，但必须标 `evidence=diff` / `confidence=inferred` | 差分是唯一手段，但不能再冒充事实 |
| `shops[].goldIn/goldOut` | **留** | 已经是同刻一致的两个点 |

---

## 6. 迁移

- 新格式 `schema: 3`。旧 `runs/*.json`（`schema: 2`）**不做兼容**，只作投影层输入与回归样本。
- 理由：`schema: 2` 里 `R3` 失败 72%、`R1-dedup` 53 条，数据本身不可信；
  为它写迁移等于把错误固化。
- `RunSnapshot.Parse` 读 `schema`，遇到不认识的版本**丢这一张卡并记一条 `missing`**，
  不再静默解析（当前 `schema` 字段根本没人读）。

---

## 7. 验收标准（改了才算数）

用 `tools/audit.mjs` 的新判据，对**新采的数据**：

| 判据 | 现在 | 目标 |
|---|---|---|
| `R1-dedup` | 53 | **0** |
| `R2-moment` | 8 | **0** |
| `R3-attribution` | 276 | **0 未解释**（允许 `outcome.key=null`，但必须带 `reason`） |
| `R1-fake` | 56 | **0**（自动获得不再记为决策点） |
| 每个 `null` 字段 | — | **必须有一条 `missing`** |

> 注意第 3 行的措辞变化：目标不是"0 违规"，而是"**0 未解释**"。
> 因为遗物/Boss 遗物根本没有 hook，强行要求 `outcome.key` 非空只会逼着代码编造结果。
> **能承认"我不知道"，比假装知道更符合这两个愿景**——复盘的人需要知道哪条可信。

---

## 8. 待你拍板的两件事

1. **自动获得（宝箱/奖励直接给遗物）算不算决策点？**
   我的建议：**不算**，但必须记一条附注（否则复盘看不到遗物来源）。
   若同意，`SPEC` 需要补一条：候选数 N=1 的"获得"不是决策点。

2. **遗物候选拿不到时，要不要保留这条决策？**
   我的建议：**保留**，`candidates: []` + `missing: [{field:"candidates", reason:"no_hook"}]`。
   这样复盘的人能看到"这里有过一次遗物选择，但记录不到候选"——
   比整条消失更诚实。

---

## 8.5 待定：`picked` 的写入侧归一化

`picked` 现在语义混杂（事件 id 与选项 id 混用）。读取侧已通过"优先 `chosenKey`"绕过，
但根因在写入侧。归一化需 `schema:4` + 旧数据迁移/兼容，**今天不做**，
记录见 `docs/DATA-AUDIT.md` §8，触发条件是该节写的"观察一轮 viewer 效果"。

## 8.6 语义压平必须留痕

`NormalizeOptionId` 把 `A.options.B.options.C` 归一成 `C`（选项 id 永远在末位，这个取舍已确认）。
代价：`X.options.Y` 与 `Z.options.Y` 在同一决策里会落到同一末段。

`occurrence` 会把它们分到 `Y#0` / `Y#1`——但那只解决"技术上能分开"，**不解决"人不知道这里发生了压平"**。
所以：

- `DecisionSchema.FindFlattenCollisions(rawIds)` 检测"不同前缀 → 同一末段"，返回两条原始路径；
- `Recorder.RebuildOptionKeys` 一旦命中就 `Warn("flatten: A 与 B 归一到 Y")`；
- 报警挂在 `CurrentSchema >= 3`（归一化随 4b 生效），本版（2）不触发，但纯函数与用例已就位。

理由：今天已经有三类"数字看起来对、事实被压平"的问题，语义压平是第四个入口，必须可观察。

## 9. 分步实现顺序（下一班开 C# 后）

1. 引入 `Decision` / `Candidate` / `Missing` 三个类型 + `schema: 3` 写出（不动采集）。
2. 加 `committedAt` 与 `Decision.id`，把 `choices` 从追加改成 upsert（修 `R1-dedup` / `R2-moment`）。
3. 统一 `outcome.key`，`picked`/`chosenKey` 合并（修 `R3` 的可修部分）。
4. `-1` 改 `null` + `missing[]`（修缺失语义）。
5. 每步都用 `tools/audit.mjs` + 新 fixtures 跑回归，**不进游戏就能验证前三步**。

第 1–3 步完全离线可验（基于 `runs/*.json` 重放），第 4 步之后才需要进游戏采一轮新数据。
