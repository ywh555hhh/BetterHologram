# DATA-AUDIT · 数据层现状体检

用 `docs/SPEC.md` 的判据，对**已有真实跑局**做离线审计的结果。
本文所有数字都由脚本产出，不靠印象；任何改动后重跑即可对比。

```bash
node tools/audit.mjs --selftest tests/fixtures                              # 先验证判据本身
node tools/audit.mjs --min-floors=20 <runs 目录>                            # 体检真实跑局
node tools/audit.mjs --json --min-floors=20 <runs 目录>                     # 机器可读
```

数据源：`%APPDATA%/SlayTheSpire2/BetterHologram/runs/`（mod 实际产出，不在本仓库内）。

---

## 0. 一处更正

前一轮口头结论里说过"候选标题全量乱码"。**这个是错的，已撤销。**

按码点核实，`bossLine` 是 `\u5973\u738b \u2192 \u5b9e\u9a8c\u4f53`（`女王 → 实验体`），
候选标题是 `\u592a\u9633\u6253\u51fb`（`太阳打击`）——**数据完全正常**，
当时看到的乱码是终端/控制台编码造成的显示假象。

审计脚本同样没报 `R2-readable`，这是正确的。
这件事本身就是把判据写成代码的理由：**肉眼会撒谎，脚本不会**。

---

## 1. 样本

| 项 | 值 |
|---|---|
| runs 目录文件数 | 106 |
| 其中完整跑局（floors ≥ 20） | **6 局** |
| 完整跑局的决策记录（choices） | **383 条** |
| 其余 100 个 | 早期探测残留的空壳（1~2 条记录），默认排除 |

> 之前口头说的"32 局"是目录里 json 文件的数量级，**不是可分析样本量**。真实可分析的只有 6 局。

---

## 2. 结果

| 判据 | 违规数 | 占 383 条 | 含义 |
|---|---:|---:|---|
| `R3-attribution` | **276** | **72.1%** | 选中项不在候选集里，或根本没记选中项 |
| `R1-fake` | 56 | 14.6% | 自动获得被当成"做了选择" |
| `R1-dedup` | 53 | 13.8% | 同一决策点被记了 2~4 条 |
| `R2-moment` | 8 | 2.1% | 候选数递增，不是冻结快照 |
| `R2-complete` | 3 | 0.8% | 必有候选的类别候选数 < 2 |
| `R2-readable` | 0 | 0% | **无问题**（见第 0 节） |
| `R5-order` | 0 | 0% | 无问题 |

一句话：**每条决策记录平均带 1.03 个违规**。这个数据现在还答不出愿景一的核心问题。

---

## 3. R3 的根因分解（72.1% 这条，要拆开看）

| 子因 | 条数 | 实际发生了什么 |
|---|---:|---|
| `no-picked` | 110 | 候选有 2~5 个，但既没有 `picked` 也没有 `note` —— 读者完全不知道选了哪个 |
| `relic` | 57 | `picked` 有值，但候选是 **0 个**（自动获得被记成决策） |
| `event` | 51 | 事件的选择结果与候选身份对不上 |
| `rest_site` | 51 | `picked="heal"/"smith"` 与中文本地化标题**没有共同键**，结构上不可能匹配 |
| `card_reward` | 7 | 三选一里 `picked` 指向了另一个 id 空间（如 `SPOILS_OF_BATTLE` 不在三张卡里） |

`rest_site` 那 51 条不是"采错了"，是**数据模型缺一个关联键**：
候选存的是展示标题，选中项存的是动作 key，两者之间没有 `id` 可连。

---

## 4. 根因收敛：三个架构缺口

所有违规都落在下面三处，没有第四类：

### 缺口 A · 决策点没有身份

同一决策点被反复 append：

```
rest_site|6|REST_SITE   被记了 4 条（候选数 4→3→3→3）
card_reward|17|OROBAS   被记了 4 条（候选数 3→3→3→3）
relic|2|NIBBITS_WEAK    被记了 3 条（候选数 0→0→0）
```

`choices` 是**追加日志**，不是一个"每个决策点一条"的集合。
→ 直接造成 `R1-dedup` 53 条，并让 `R2-moment` 无法与"真的变了"区分。

### 缺口 B · 候选集没有冻结语义

```
event|46|THE_ARCHITECT  被记了 2 条（候选数 1→3）
```

候选账本"只增不删"（`Recorder.cs` 里原注释如此），所以候选集是**跨时刻累积**的。
→ 造成 `R2-moment` 8 条，且让 R2「候选完备」在原理上无法判定：
   无法回答"这 3 个里有没有一个是后来才出现的"。

### 缺口 C · 采集没有关联键，也没有"缺失声明"

- `picked` 与 `options[]` 之间没有统一主键（`rest_site` 51 条结构性不可匹配）。
- 自动获得被当成决策（`R1-fake` 56 条 = 决策点定义未落地）。
- 取不到就留空，读者无法区分"当时没有"和"没采到"。

→ 造成 `R3-attribution` 全部 276 条的地基。

---

## 5. 下一刀的验收目标

架构层改动（决策点聚合根 + 候选冻结 + 统一关联键）完成后，同一批数据重跑 `audit.mjs` 应达到：

| 判据 | 现在 | 目标 | 说明 |
|---|---:|---:|---|
| `R3-attribution` | 276 | **0** | 每个决策点必须能回答"选了哪个" |
| `R1-dedup` | 53 | **0** | 一个决策点一条记录 |
| `R2-moment` | 8 | **0** | 候选在 commit 时冻结 |
| `R1-fake` | 56 | **0** | 候选 < 2 的记录不计为决策点，另记为附注 |
| `R2-complete` | 3 | **0** | 必有候选的类别补齐 |
| `R2-readable` | 0 | 0 | 不得回退 |

**注意**：判据变严之后历史数据可能仍然不合规（因为旧格式没有这些字段）。
所以验收方式是：**用新采集跑出的新数据**达标，旧数据只作为"投影层可离线重算"的输入。

---

## 6. 这份体检不做的事

- 不判断"采集覆盖率"（游戏里到底有多少决策点，离线无法知道）—— 那需要 `docs/HOOKS.md` 的 Hook 全集清单，属于另一刀。
- 不评价分享卡 / viewer 的渲染（`S1`~`S11` 需要卡片级数据，当前 `runs/*.json` 只覆盖 R 类判据）。
- 不修正任何数据 —— 本文件只报告，不修。修是架构层的事。

---

## 7. 补充量化：`chosenKey` 与 viewer 归因

> ⚠️ **本节数字已被取代**：下文出现 52.0% / 142 / 273 的地方都是**旧口径**（把 64 条 `granted`
> 算进了决策分母）。当前唯一有效口径见 `docs/SPEC.md` §5.1：319 决策点 / 209 有 picked /
> 161 命中 / 77.0%。本节保留原文以留痕。

上一轮我把「viewer 用 `isPicked()` 硬编码猜选中项」一律定性为"必须等架构层统一关联键"。
**这个定性不成立，已被数据推翻。** 本节是量化过程与拆分结论。

复现：`node tools/analyze-chosenkey.mjs --markdown <runs 目录>`（**只读**，不改 viewer、不改数据）。

### 7.1 `chosenKey` 覆盖率

| 项 | 值 |
|---|---|
| 完整跑局抉择 | 383 条 |
| `chosenKey` 非空 | **32 条（8.4%）** |
| 按 kind | 全部是 `event`；`relic` / `card_reward` / `rest_site` **各 0 条** |
| 候选带 `key` | 251 / 957（26.2%） |

### 7.2 `isPicked()` 与 `chosenKey` 的一致率

在 `chosenKey` 非空且能命中候选的 32 条上比较：

| 结果 | 条数 | 说明 |
|---|---:|---|
| 一致 | 5 | `picked` 恰好等于选项 id（如 `GLASS_EYE`） |
| **不一致：一个都没选中** | **26** | `picked` 存的是**事件 id**（如 `SELF_HELP_BOOK`），候选的 id 是**选项 id**（如 `READ_ENTIRE_BOOK`），永远匹配不上 |
| **不一致：选中了错的那项** | **1** | `picked=LEAFY_POULTICE` 被匹配到「树叶药膏」，而正确项是「小型扭蛋」 |
| **一致率** | **15.6%** | |

差异**100% 可解释**，且是同一个原因：`picked` 的语义混杂（有时是事件 id，有时是选项 id），
而 `chosenKey` 始终是「选项 id#出现序」。

### 7.3 viewer 当前的实际命中率（这才是关键指标）

只看「有 `picked` 的 273 条」，`isPicked()` 能否唯一命中一个候选：

| kind | 条数 | 有 picked | 命中 1 项 | 未命中 | 有 `chosenKey` | 改用 `chosenKey` 可纠正 |
|---|---:|---:|---:|---:|---:|---:|
| `event` | 68 | 68 | 17（25%） | 51 | 32 | **27** |
| `relic` | 79 | 79 | 22（28%） | 57 | 0 | 0 |
| `card_reward` | 115 | 75 | 68（91%） | 7 | 0 | 0 |
| `rest_site` | 121 | 51 | 35（69%） | 16 | 0 | 0 |
| **合计** | **383** | **273** | **142（52.0%）** | **131** | 32 | **27** |

### 7.4 结论：拆成两半，不再笼统说"必须等架构层"

**A. `event` 的 27 条 = viewer 单点改造，不是架构债。**

- 数据齐全（`chosenKey` 有、候选的 `key` 有、`RunSnapshot.cs:129` 也已经解析）。
- 修法：`isPicked()` 优先用 `chosenKey` 匹配 `option.key`，匹配不到再退回 `picked`。
- **改动量**：`viewer.html` 两处重复逻辑，共约 12 行
  （`365-368` 行内计算 + `392-398` 的 `isPicked`；顺带把两处并成一个函数）。
- 预期效果（旧口径，已作废，仅历史注记）：`event` 17/68 → 44/68，整体 52.0% → 61.9%。

**B. 其余 104 条 = 确实要等架构层。**

拆分：`relic` 57 + `event` 24（无 chosenKey）+ `rest_site` 16 + `card_reward` 7。

| 子集 | 为什么 viewer 修不了 |
|---|---|
| `relic` 57 | `chosenKey` 恒为 0，且 `HOOKS.md` 证实**遗物类 hook 一个都没有** |
| `event` 24 | 有事件 id 但没 `chosenKey`（`BeforeOptionChosen` 没触发或没命中目标行） |
| `rest_site` 16 | 无 `chosenKey`，现有硬编码只在 `picked ∈ {rest, rest_site, smith}` 时生效 |
| `card_reward` 7 | 无 `chosenKey`，`AfterRewardTaken` 不给选中卡 id |

这 104 条（38%）只能靠「决策前后各拍一次状态再差分」，属于 `docs/DECISION-MODEL.md` 的范畴。

### 7.5 对上一条汇报的更正

我说过「6 项补渲染全部指向同一件事——修它必须等架构层」。**错。**

准确说法：
- **1 项（`option.key` / `choices.chosenKey`）是 viewer 单点改造**，约 12 行，现在就能做；
- **其余 5 项**（`meta.bossLine` 显示、`option.occurrence` 同名区分、`choices.corrupt` 标注、
  `choices.chosenTitle` 兜底）分属 viewer 渲染缺失与数据缺失两类，**不是同一个根因**，
  不应该打包成"架构债"。

判据写在这里，供以后复核：**"是不是架构债"看的是「数据里有没有信号源」，不是「改动看起来像不像大工程」。**

---

## 8. 后续：`picked` 是否应在写入侧归一化（今天只记录，不实施）

`viewer` 已在读取侧修好（优先 `chosenKey`），但根因还在**写入侧**：
`Recording/Recorder.cs` 里的 `picked` 语义混杂——事件房写的是**事件 id**
（`SELF_HELP_BOOK`），其他路径写的是**选项 id**（`GLASS_EYE`）。

| 方案 | 代价 | 收益 |
|---|---|---|
| 保持现状 | 0 | 每个新消费者都要重复"先看 chosenKey 再退 picked"的知识 |
| 写入侧统一为选项 id（含 `#n`） | **schema:4** + 旧数据迁移或兼容分支 | 消费侧逻辑只剩一条；`R3-attribution` 可从根上可判定 |

触发条件：等 viewer 改造效果观察一轮再定（现在 event 命中 43/68 = 63%，仍有 25 条无 `chosenKey`）。
若决定做，属于 `schema` 抬版，需要单独一轮并同时改 `RunSnapshot` / `ProjectSnapshot` / `viewer` 三处。

---

## 9. `relic 15/15 = 100%` 的真相（2026-12-05 补）

统计上 relic 决策点 15 条全部命中，但那**不能**读成"遗物候选采集工作正常"。事实如下。

### 9.1 候选是从哪来的

`Recording/Recorder.cs:OnRewardsOffered`（挂在 `BeforeCombatRewardOffered` 上）遍历
`rewardsSet.Rewards[]`，取每个 reward 的 `Relic` 属性作为候选。
也就是说：**没有专用遗物 hook，但通用奖励 hook 的参数里带遗物模型**。

### 9.2 具体证据（`38HHZFYVHWQX.json`）

| 层 | picked | options（id / title） |
|---|---|---|
| 13 | `STONE_CALENDAR` | 历石 / 百年积木 / 苦无 |
| 23 | `BAG_OF_PREPARATION` | 准备背包 / 餐券 / 橙色团块 |
| 29 | `STRIKE_DUMMY`（**note = `relic acquired`**） | 打击木偶 / 摆动球 / 草莓 |

同局 warnings 原文：

```
relic rewards offered f13 room=SKULKING_COLONY_ELITE: 1 candidates
relic rewards offered f13 room=SKULKING_COLONY_ELITE: 2 candidates
relic rewards offered f13 room=SKULKING_COLONY_ELITE: 3 candidates
```

### 9.3 两条不能忽略的结论

1. **命中只证明"选中项在候选集里"**。这 15 条的 `chosenKey` 全是 `null`，
   命中的是 `picked == option.id`（旧逻辑）。它不证明候选集**完整**，也不证明
   三个候选是**同一时刻**呈现的。
2. **候选是逐条追加的**：`1 → 2 → 3` 说明同一 `(kind, floor, roomId)` 的行被调用了三次。
   第 29 层那条更直接暴露矛盾——`note` 说"自动获得"，却带着 3 个候选：
   这是 `R2-moment`（候选跨时刻累加）与"获得/决策混记"叠加的产物。

**因此**：`relic` 的 100% 不能作为"数据变好"的证据；它恰好证明
**命中率这个指标可以被"累积的候选集"抬高**，所以 SPEC §5.1 的口径必须和
`R2-moment` 一起看，不能单独引用命中率。

**成对引用规则**：**归一化前后的两个数必须成对出现，单独引用任何一个都是误导。**
`42.2%（raw）` 与 `52.4%（归一后）` 不是"数据质量提升了 10 个点"，而是"同一批数据换了一种呈现"。

---

## 10. `R1-dedup` 从 53 到 10：剩下的极可能不是重复

**归一规则**（`tools/lib/normalize.mjs`）：只合"候选集完全相同"、"一方是超集且结果相同"、
"[a] 一方无结果、另一方有结果且候选集有包含关系"三种；**被吸收的一条写进 `mergedFrom`**，不静默丢弃。
无法判定的保留并标 `dupSuspect`。

**结果**：`R1-dedup` 53 → **10**；同时 `R2-moment` 8 → 1、可回答率 42.2% → 52.4%（R2-moment=1，R1-dedup=10）。
目标 ≤5 **未达到**，但原因不是规则不够，而是**判据的分组键太粗**：

| 观察 | 数值 |
|---|---:|
| 归一前重复组 | 49 |
| 其中含 dialogue/「继续」页 | **2（4%）** |
| 归一后剩余组 | 10 |
| 剩余组里含 dialogue | **0** |

剩余 10 组的形态（同一 `kind|floor|roomId`）：

```
card_reward|17|OROBAS                  :: 3:ORBIT | 3:HAMMER_TIME | 3:QUASAR   ← 三次不同选择
card_reward|16|WATERFALL_GIANT_BOSS    :: 3:VOID_FORM | 3:null
event|34|TRIAL                          :: 4:TRIAL | 5:TRIAL
```

**`card_reward|17|OROBAS` 有三次不同结果（ORBIT / HAMMER_TIME / QUASAR）**——
同一次决策不可能有三个结果。这说明它们是**同一层同房间内的多次真实决策**，
而 `audit` 的分组键 `kind|floor|roomId` 缺少 SPEC §0 要求的「该层内序号」，于是把它们判成了重复。

**结论**：剩余 10 条是**判据（尺子）缺陷**，不是数据重复。
修法是把「层内序号」加进分组键（`Decision.id` 已经预留了 `seqInFloor`），
但这属于**改尺子**，必须单独批准——否则就成了"改标准让检查变绿"。

**dialogue 假设不成立**：只有 2/49（4%）含对话页，不足以解释重复。

