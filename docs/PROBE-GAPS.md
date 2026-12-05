# PROBE-GAPS · Probe 覆盖度缺口清单

对照 `docs/SNAPSHOT-SCHEMA.md`（H1 冻结的字段契约），逐一检查 `Recording/Probe.cs`
能不能为每个字段提供证据。

**本文件只列清单，不改 `.cs`。** 每条缺口都带「怎么验证」，验证方式全部是**游戏内做一次动作**，
然后看 `%APPDATA%/SlayTheSpire2/BetterHologram/probe.jsonl` 出没出对应行。

---

## 0. Probe 现在到底采什么（先钉死基线）

`Probe.Attach` 只挂 **12 个 Hook 方法**（`Probe.cs:17-31`）：

```
ModifyRewards, BeforeCombatRewardOffered, AfterRewardTaken,
TryModifyCardRewardOptions, ModifyCardRewardAlternatives, AfterModifyingCardRewardOptions,
ModifyRestSiteHealRewards, AfterItemPurchased, ModifyMerchantPrice,
ShouldAllowMerchantCardRemoval, AfterRoomEntered, BeforeRoomEntered
```

`GenericPostfix` 只做三件事：记参数名、记参数类型、**浅层**摘要值（`depth=0`，不遍历对象图）。

实测 `probe.jsonl`（140 行，1 次会话）里出现过的对象键：

| 参数类型 | Probe 摘要里出现过的键 |
|---|---|
| `IRunState` | `ActFloor` `CurrentActIndex` `CurrentRoomCount` `IsGameOver` `NextRoomId` `TotalFloor` |
| `AbstractRoom` | `RoomType` `IsPreFinished` `IsVictoryRoom` `ShouldCreateCombat` `ShouldResumeParentEventAfterCombat` |
| `Player` | `Gold` `MaxPotionCount` `HasOpenPotionSlots` `IsOstyAlive` `IsOstyMissing` `IsActiveForHooks` |
| `MerchantEntry` | `Cost` `EnoughGold` `IsOnSale` `IsStocked` `Used` |
| `CardCreationOptions` | `Flags` `RarityOdds` `Source` |
| `CardReward` | `CanReroll` `CanSkip` `IsPopulated` `RewardsSetIndex` `SuccessfullySelected` |
| `RewardsSet` | `AllRewardsSuccessfullySelected` `DisallowSkipping` `Id` |
| `Reward` | `Amount` `CanReroll` `CanSkip` `IsPopulated` |
| `List<T>` | 只给 `count` + 前几项标识 |

> **重要读法**：Probe 打印的是"浅层摘要"，**对象上有而摘要里没出现 ≠ 字段不存在**。
> 所以下表的「现状」只表示"当前 probe.jsonl 里看不到"，修复动作是"让它看得见"，不是"新建字段"。

---

## 1. 字段级缺口

列含义：**现状** = Probe 能否为 H1 的该字段提供证据；**需要什么** = 要挂哪个 hook / 读哪个 API；
**怎么验证** = 游戏里做什么 + 期望在 probe.jsonl 看到什么。

### 1.1 `meta`

| 字段 | 现状 | 需要什么 | 怎么验证 |
|---|---|---|---|
| `seed` | ❌ 未出现。`IRunState` 摘要无 seed | 读 `run.Rng.StringSeed`（`Recorder.ReadMeta` 已在用），Probe 需加一条自定义采样行 | 开新局后 grep `"seed"` 或 `StringSeed`，应出现一次且等于存档种子 |
| `seedNumber` | ❌ 未出现 | 同上，`Rng` 上的数字种子 | 同上，出现一次 |
| `character` | ❌ 未出现。`Player` 摘要不含角色 | 读 `Player.Character` / `Player.ModelId` | 开新局（不同角色各一次），grep 角色 id |
| `ascension` | ❌ 未出现 | `IRunState` 上的进阶等级字段（需确认属性名） | 进阶 10 开一局，grep `Ascension` |
| `gameMode` | ❌ 未出现 | `IRunState` 上的模式字段 | 标准模式开一局，grep `GameMode` |
| `gameOver` | ✅ `IRunState.IsGameOver` 已出现 | — | 打完/放弃一局，应出现 `"IsGameOver":true` |
| `bossLine` | ❌ 未出现 | 本幕 Boss 模型需从 act 数据读 | 进入第二幕，grep Boss |
| `deckStat` / `potionStat` | ❌ 未出现（派生字段） | 依赖 `deck` 与 `potions` 两个缺口先补齐 | 补完 §1.3 后自然可得 |
| `startedAt` / `corruptCount` / `warningCount` | ⚪ 无需探测（mod 自己生成） | — | — |

### 1.2 `map[]`

| 字段 | 现状 | 需要什么 | 怎么验证 |
|---|---|---|---|
| `act` `col` `row` `type` `children` | ❌ 全部未出现。Probe **没有挂 `AfterMapGenerated`** | 挂 `AfterMapGenerated`；读 `run.Map` 的节点集合与每条边的 `children` | 进入新一幕（地图刚生成），grep `AfterMapGenerated`，应能看到节点数与至少一条边 |

### 1.3 `floors[]`

| 字段 | 现状 | 需要什么 | 怎么验证 |
|---|---|---|---|
| `floor` `act` `roomType` `roomId` | ⚠️ 部分。`IRunState.TotalFloor`/`CurrentActIndex` 已出现；`AbstractRoom.RoomType` 已出现；**`roomId` 未出现** | 读 `Room.ModelId` | 进任意房间，grep `ModelId` |
| `col` `row` | ❌ 未出现 | 读 `run.MapLocation.coord` | 走一步，grep `coord` / `col` |
| `hp` `maxHp` | ❌ 未出现（`Player` 摘要里有 `Gold`/`MaxPotionCount`/`IsOstyAlive` 等，但没有 `CurrentHp`/`MaxHp`） | 读 `Player.CurrentHp` / `MaxHp` | 受伤后 grep `CurrentHp` |
| `gold` | ✅ `Player.Gold` 已出现 | — | 买东西后 grep `"Gold"` |
| `deck` | ❌ 未出现 | 读 `Player.Deck`（卡牌列表 + 每张的 `IsUpgraded`） | 拿一张牌后 grep `Deck`，应含卡 id |
| `relics` | ❌ 未出现 | 读 `Player.Relics` | 拿遗物后 grep `Relics` |
| `potions` | ⚠️ 只有计数可用 | `Player.MaxPotionCount` ✅ 已出现；持有列表需读 `Player.Potions` | 拿药水后 grep `Potions` |
| **药水空格位**（H1 §6 缺口） | ✅ **有解**：`Player.MaxPotionCount` 与 `HasOpenPotionSlots` 已在 probe 里出现 | 快照里加 `potionSlots = MaxPotionCount` | 空白板开局 grep `MaxPotionCount`，应为 3 |

### 1.4 `choices[]`（最关键）

| 字段 | 现状 | 需要什么 | 怎么验证 |
|---|---|---|---|
| `kind` | ⚠️ 可由 hook 名反推 | 无需新字段 | — |
| `floor` `roomId` | ⚠️ 同上 | 同 §1.3 | — |
| **`options`（三选一的三张牌）** | ❌ **`CardReward` 摘要里没有任何一张卡**。只有 `IsPopulated` `CanReroll` `CanSkip` | **必须走进嵌套对象**：从 `CardReward` / `CardCreationOptions` 里取出实际卡牌模型列表。**这正是 Probe v1 遍历对象图时崩客户端的地方**（`Probe.cs:12-14` 注释） | 打一场战斗拿三选一，grep `CardReward`。若 `params` 里仍无卡 id → 缺口确认。**必须带一个"只走一层"的受限遍历开关** |
| `picked` | ⚠️ `Reward.SuccessfullySelected` 存在但是 bool，不是选中项 id | 从 `AfterRewardTaken` 的奖励对象里取被选中的模型 | 选一张牌，grep `SuccessfullySelected` 同时看有无卡 id |
| `chosenKey` | ❌ 未出现 | 由 `options` + `picked` 派生（无需新采集，**前提是 options 先补齐**） | 补完 options 后再验 |
| `chosenTitle` | ❌ 未出现 | 同 `picked`，取模型的本地化标题 | 同 `picked` |
| `corrupt` | ⚪ 无需探测（派生） | — | — |
| `note` | ⚪ 无需探测（mod 生成） | — | — |
| **Boss 遗物选择** | ❌ 整类未出现，Probe 也未挂相关 hook | 先确认 `Hook` 里存不存在该 hook 名（需 Hook 全集清单） | 打完 Boss 后 grep，若一行都没有 → 该类 hook 不存在或未挂 |
| **地图选路** | ❌ 未出现 | 由相邻两层 `col/row` 派生；需先补 §1.3 的坐标 | 走两步后 grep 坐标变化 |
| **事件选项（`event`）** | ❌ Probe 未挂事件相关 hook（Recorder 用的是 `PollEventOptions` 轮询） | 事件选项只能从 `EventRoom` 的 option 列表读 | 进问号事件，若 probe 无任何事件行 → 确认只能轮询 |

### 1.5 `shops[]`

| 字段 | 现状 | 需要什么 | 怎么验证 |
|---|---|---|---|
| `floor` | ⚠️ 可派生 | — | — |
| `goldIn` `goldOut` | ✅ `Player.Gold` 已出现，取进入/离开两次快照 | — | 逛一次商店，比较前后两条 `Gold` |
| `stock[]` id/title | ⚠️ 部分。`MerchantEntry` 出现，但摘要无 id/title | 读 `MerchantEntry` 的商品模型 | 进商店，grep `MerchantEntry` 应有条数与模型 id |
| `stock[].price` | ✅ `MerchantEntry.Cost` 已出现 | — | 进商店 grep `Cost` |
| `stock[].kind` | ❌ 未出现 | 读条目的分类字段 | 进商店 grep 分类 |
| `purchases` | ⚠️ `AfterItemPurchased` 有触发，但无购买项 id | 从 `AfterItemPurchased` 参数取条目 id | 买一件，grep `AfterItemPurchased` 并确认含 id |

### 1.6 `potions[]`（整类）

| 字段 | 现状 | 需要什么 | 怎么验证 |
|---|---|---|---|
| `floor` `action` `id` `title` `target` | ❌ 整类未出现。Probe **没有挂** `AfterPotionProcured` / `AfterPotionUsed` / `AfterPotionDiscarded` | 挂这三个 hook | 拿一瓶药、用一瓶、丢一瓶，应出现 3 类 `action` |

---

## 2. Probe 未覆盖但 Recorder 在用的 Hook

这 9 个名字 `Recorder.HookNames`（含单独挂载的 `BeforeOptionChosen`）里有、`Probe.HookNames` 里没有。
反向也有 3 个 Probe 观察了但 Recorder 没挂：`ModifyRewards` `ModifyRestSiteHealRewards` `ShouldAllowMerchantCardRemoval`。
Probe 的用途是诊断，**两者不一致意味着"Recorder 挂了但 Probe 没观察"**——
一旦这些 hook 的行为变了，Probe 看不出来。

| Hook 名 | Recorder 用来做什么 |
|---|---|
| `BeforeOptionChosen` | 记录选中项（`OnOptionChosen`） |
| `AfterMapGenerated` | 建地图（`OnMapGenerated`） |
| `AfterActEntered` | 换幕时刷新 meta |
| `ModifyRestSiteOptions` | 休息处候选 |
| `AfterRestSiteHeal` / `AfterRestSiteSmith` | 休息/锻造结果 |
| `AfterPotionProcured` / `AfterPotionUsed` / `AfterPotionDiscarded` | 药水事件 |

→ 建议：Probe 与 Recorder 共用同一份 `HookNames` 常量。（需改 `.cs`，本班不做。）

---

## 3. 无法离线判定的部分（诚实划界）

| 问题 | 为什么离线定不了 | 需要什么 |
|---|---|---|
| 游戏里到底有多少类决策点 | `Hook` 的全部方法名必须从 `sts2.dll` 静态枚举，或游戏内逐一触发 | **Hook 全集清单**（`docs/HOOKS.md`，下一步） |
| `options` 能否在不崩客户端的前提下取到 | 取决于对象图深度与 Godot 节点混入程度 | 必须有"受限遍历"开关 + 一次实机验证 |
| 事件/休息处的候选是否只能靠轮询 | 取决于是否存在对应 hook | Hook 全集清单 + 一次事件实机 |

---

> ⚠️ **2026-12-05 14:40 更正**：上面「`options` 能否在不崩客户端的前提下取到」一条，
> 原结论为"离线定不了"。经 `docs/HOOKS.md` 的 `ModifyCardRewardCreationOptions`
> （返回 `CardCreationOptions`，参数里带候选池）证实：**候选池在回调里可达，
> 取不到是 Probe 的 `depth=0` 浅层摘要限制，不是 Hook 缺失。**
> 也就是说这一条的性质从"未知"变成了"已知的实现限制"，修法是把遍历放开一层，
> 而不是找新的 hook。**保留原文以留痕。**

## 4. 验证协议（照这个做，结果可复现）

1. 关掉游戏，删掉旧 `probe.jsonl`（避免旧行干扰）。
2. 启动游戏，开**进阶 10、固定种子**的新局（固定种子便于对照 H1 的 seed 字段）。
3. 依次做：走 2 层 → 打一场战斗拿三选一 → 选一张 → 进一次商店并买一件 →
   进一次问号事件 → 进一次休息处 → 拿一瓶药并使用。
4. 退出游戏，跑：
   ```bash
   node tools/audit.mjs <runs 目录>        # 看数据侧是否补齐
   grep -c '"hook"' %APPDATA%/SlayTheSpire2/BetterHologram/probe.jsonl
   ```
5. 逐行对照 §1 表格的「怎么验证」列打勾。

**判定标准**：上表每一个 ❌ 变成 ✅，或明确记录"该 hook 在 `sts2.dll` 里不存在"。

---

## 5. 与 H1 / DATA-AUDIT 的对应

- 本清单的字段名全部来自 `docs/SNAPSHOT-SCHEMA.md`，不另造字段。
- §1.4 的 `options` 缺口 = `docs/DATA-AUDIT.md` 里 `R2-complete`（11 条）与
  `R3-attribution` 中 `relic/event/rest_site` 部分的采集侧根因。
- §1.3 的 `potionSlots` 是 H1 §6 里唯一**已被 probe 证明可以立刻补**的缺口
  （`Player.MaxPotionCount` 已经在 `probe.jsonl` 里出现过），其余都还需要一次实机验证。
