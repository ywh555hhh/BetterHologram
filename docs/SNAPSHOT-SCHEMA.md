# SNAPSHOT-SCHEMA · `runs/<seed>.json` 字段契约（冻结）

**版本**：`schema: 3`（`Recorder.BuildJson` 写死的常量，必须等于 `RunSnapshot.CurrentSchema`）

> **`schema` 是硬门槛，不是标签。** `RunSnapshot.Parse` 读到 `schema > CurrentSchema` 会抛
> `SchemaUnsupportedException`，分享卡被丢弃并 `Warn` 一条原因（进 `warnings[]`）。
> 不是静默跳过，也不是"尽力解析"。每条版本抬升都必须同步这两个数。
**状态**：**冻结**。此文件是 `Recording/RunSnapshot.cs`、`Share/ShareCardData.cs`、`viewer.html`
三者之间的唯一契约。改字段 = 改本文件 + 改三处消费者，缺一不可。

**冻结的含义**：本文件里没有「待定」。每个字段都必须能回答三件事：
**谁写、谁读、读不到时表现成什么**。做不到的字段一律进第 6 节「现在拿不到」，不进正文表格。

> 上一轮 `docs/DATA-AUDIT.md` 发现的问题（R3 归因 72.1% 失败）不在这里修。
> 本文件只**如实描述现状**，并在第 6 节标出缺口。修是架构层的事。

---

## 0. 消费者代号

| 代号 | 位置 | 说明 |
|---|---|---|
| `S` | `Recording/RunSnapshot.cs` | JSON → 只读 DTO。**唯一**的 JSON 解析入口 |
| `M` | `Recorder.BuildRunDigest` | Markdown 整局复盘导出 |
| `P` | `Recorder.ProjectSnapshot` | DTO → `ShareCardData`（分享卡数据） |
| `C` | `Share/ShareCard.cs` | `ShareCardData` → PNG 绘制 |
| `V` | `viewer.html` | 浏览器端读原始 JSON，**不经过 `S`** |
| `—` | 无 | **当前没有任何消费者**（明确写死，不是待定） |

`Share/ShareExporter.cs` 不直接读 schema，它只把 `ShareCardData` 渲染成 PNG，因此不出现在表里。
`Share/Clipboard.cs` 同理。

---

## 1. 顶层

| 字段 | 类型 | 何时写入 | 写入者 | 消费者 | 缺失时的表现 |
|---|---|---|---|---|---|
| `schema` | int，恒为 2 | 每次 `Save()`（常量） | `BuildJson` | `—` | 无影响。**没有任何代码校验版本号** |
| `mod` | string，`"BetterHologram v0.1.0"` | 每次 `Save()`（常量） | `BuildJson` | `—` | 无影响 |
| `meta` | object | 每次 `Save()` | `BuildJson` | `S M P V` | 缺失 → `S` 保留默认值；`V` 用 `run.meta \|\| {}` |
| `map` | array | `AfterMapGenerated` / `EnsureMap` | `OnMapGenerated` | `S P C V` | 缺失 → 空数组；`V` 地图区不渲染 |
| `floors` | array | `BeforeRoomEntered` | `OnEnter(before)` | `S M P V` | 缺失 → `V` 显示 0 层；`P` 全部退化为 `-1` |
| `choices` | array | 见 §4 | 见 §4 | `S M P V` | 缺失 → 空数组（`DATA-AUDIT` 里 47 个空壳就是这个） |
| `shops` | array | 进入商店 / 关闭商店 | `EnsureShop` `CloseShop` | `S P V` | 缺失 → 空数组 |
| `potions` | array | `AfterPotionProcured` 等 | `OnPotion` | `V` | 缺失 → 空数组。**`S` 完全不解析此数组** |
| `warnings` | array\<string\> | 每次 `Warn()` | `Warn` | `—` | 缺失 → 空数组。诊断信息，**不进任何渲染** |

---

## 2. `meta` 对象

| 字段 | 类型 | 何时写入 | 写入者 | 消费者 | 缺失时的表现 |
|---|---|---|---|---|---|
| `seed` | string | 首次识别到 run | `ReadMeta` | `S M P C V` | `null` → `S` 为 `null`，`P` 显示 `"?"`，`C/V` 兜底 `"?"` |
| `seedNumber` | long | 同上 | `ReadMeta` | `—` | 无影响 |
| `character` | string，如 `CHARACTER.REGENT` | 同上 | `ReadMeta` | `S M P V` | `null` → `S` 为 `null`，`P` 走 `PrettyCharacter` 兜底 |
| `ascension` | int | 同上 | `ReadMeta` | `S M P V` | 缺失 → `S` 取 **0**（= 普通难度，**与真实值 0 不可区分**） |
| `gameMode` | string \| null | 同上 | `ReadMeta` | `S M` | `null` → `M` 打印 `"Standard"` |
| `startedAt` | string `yyyy-MM-ddTHH:mm:ss` | 新局首次识别 | `ResetForNewRun` | `—` | 无影响 |
| `gameOver` | bool | `AfterRoomEntered` 时读 `run.IsGameOver` | `OnEnter(after)` | `S` | 缺失 → `S` 为 `false`（**与"还在进行"不可区分**） |
| `bossLine` | string \| null | **每次 `Save()` 现算** | `BuildJson` → `BossTextOf` | `S M P C` | `null` → `M` 打印 `"未知"`，`C` 该行不画 |
| `deckStat` | string，如 `"升级 4 · 诅咒 1"` | 每次 `Save()` 现算（读活牌组） | `BuildJson` | `S M P C` | `null` → `M` 打 `"?"`，`C` 不画 |
| `potionStat` | string，如 `"药水 2/3"` | 每次 `Save()` 现算 | `BuildJson` | `S P C` | `null` → `C` 不画 |
| `corruptCount` | int | 每次 `Save()` 现算 | `BuildJson` | `—` | 无影响 |
| `warningCount` | int | 每次 `Save()` 现算 | `BuildJson` | `—` | 无影响 |

> **`bossLine` / `deckStat` / `potionStat` 的来源是"保存那一刻的活对象"（`_lastRun`），
> 不是历史快照。**因此对一局已结束的 run 重算这批字段，得到的是**最后一层**的值，
> 不是任意历史层的值。这是 §7 里 `S9 同刻一致` 的已知限制。

---

## 2.5 `decisions[]`（schema:3 新增，与 `choices[]` 并存）

4b 起新增。**旧字段一个不删**，`choices[]` 仍按原样写出——并存一轮，等真实数据证明
`decisions[]` 正确后再谈替换。

| 字段 | 类型 | 何时写入 | 写入者 | 消费者 | 缺失时的表现 |
|---|---|---|---|---|---|
| `id` | string，`<Kind>#<act>#<floor>#<col>,<row>#<seq>` | 每次 `Save()` 由内存聚合生成 | `Recorder.RebuildDecisionsInMemory` | `check-decisions-consistency` | 形态不符由 D5 报红 |
| `kind` | enum 名（`CardReward`/`Event`/…） | 同上 | 同上 | 同上 | 缺失 → 一致性门 D5 报红 |
| `act` `floor` `col` `row` `seq` | int | 同上 | 同上 | 同上 | 缺失 → 定位不到层 |
| `evidence` | `Callback`/`Diff`/`Poll`/`Manual` | 同上（按既有采集成因） | 同上 | 同上 | 缺失 → 无法判断可信度 |
| `confidence` | `Certain`/`Inferred`/`Unknown` | 同上，受 evidence 上限约束 | `Decision.ApplyEvidence` | 同上 | 缺失 → 视为 Unknown |
| `candidates[]` | `{key,id,title,kind,price?}` | 同上 | 同上 | 同上 | 少于 2 个 → D4 报红 |
| `outcome` | `{key,label,reason}` \| 缺省 | 同上 | `Decision.SetOutcome` | 同上 | `key` 不在候选且无 `reason` → D3 报红 |
| `missing[]` | `{field,reason,note}` | 同上 | `Decision.AddMissing` | 同上 | 缺失即可读性下降 |

**`granted` 不进 `decisions[]`**（没有候选就没有决策点）。

---

## 3. `map[]` 对象

| 字段 | 类型 | 何时写入 | 写入者 | 消费者 | 缺失时的表现 |
|---|---|---|---|---|---|
| `act` | int | `AfterMapGenerated` | `OnMapGenerated` | `S P C V` | 缺失 → `S` 取 0；`V` 该节点不归入任何一幕 |
| `col` | int | 同上 | 同上 | `S P C V` | 缺失 → `S` 取 **-1**；`V` 坐标算不出，节点错位 |
| `row` | int | 同上 | 同上 | `S P C V` | 同上 |
| `type` | string，如 `Monster` `Elite` `Shop` | 同上 | 同上 | `S P C V` | `null` → `P` 用 `"Unknown"`；`C` 画成未知图标 |
| `children` | array\<string\> | 同上 | 同上 | `S P C V` | 缺失 → 空数组；`C` 该节点不连边 |

---

## 4. `floors[]` 对象

写入时机有两段，**必须一起看**：

- **进入房间前**（`BeforeRoomEntered`）：新建整行，`SnapshotPlayer` 拍下"进这层时拥有什么"。
- **采集/导出前**（`FlushCapture` → `RefreshLiveFloor`）：**用当前活状态覆盖最后一层**的
  `hp / maxHp / gold / deck / relics / potions`。

| 字段 | 类型 | 何时写入 | 写入者 | 消费者 | 缺失时的表现 |
|---|---|---|---|---|---|
| `floor` | int | 进入时 | `OnEnter(before)` | `S M P C V` | 缺失 → `S` 取 0；`V` 按层筛选会错 |
| `act` | int（0 起） | 进入时 | 同上 | `S M P C V` | 缺失 → 0（第一幕），**与真实第一幕不可区分** |
| `type` | string \| null | 进入时，读 `run.CurrentMapPoint.PointType` | 同上 | `S V` | `null` → `V` 用 `roomType` 兜底 |
| `roomType` | string \| null | 进入时，读 `room.RoomType` | 同上 | `S V` | `null` → `V` 显示空 |
| `roomId` | string \| null | 进入时 / 进入后补 | 同上 | `S M P C V` | `null` → `M/P` 显示 `"?"` |
| `col` | int | 进入时，读 `MapLocation.coord.col` | 同上 | `S P C V` | 缺失 → **-1**；`P` 的 `HasMap` 仍为真但 `CurCol=-1`，**地图不画当前位置** |
| `row` | int | 同上 | 同上 | `S P C V` | 同上 |
| `hp` | int | 进入时 + `RefreshLiveFloor` 覆盖 | `SnapshotPlayer` / `RefreshLiveFloor` | `S M P C V` | 缺失 → **-1**；`C` 画成 `-1/-1`，`V` 显示 `-1` |
| `maxHp` | int | 同上 | 同上 | `S M P C V` | 同上 |
| `gold` | int | 同上 | 同上 | `S M P C V` | 缺失 → **-1** |
| `deck` | array\<Option\> | 进层时 + `RefreshLiveFloor` 覆盖 | `SnapshotPlayer` | `S M P C V` | 缺失 → 空数组；`C` 画"空牌组"，**与"真的没牌"不可区分** |
| `relics` | array\<Option\> | 同上 | 同上 | `S M P C V` | 同上 |
| `potions` | array\<Option\> | 同上 | 同上 | `S P C V` | 同上。**注意：这是"持有的药水"，不含空格位** |

**`Option` 子对象**（`deck` / `relics` / `potions` / `choices.options` / `shops.stock` 共用两种形态）：

| 字段 | 类型 | 何时写入 | 写入者 | 消费者 | 缺失时的表现 |
|---|---|---|---|---|---|
| `id` | string \| null | 采集时 | `ModelId` / `ModelIdOf` | `S P C V` | `null` → `V` 退化为用 `title` 当键；`P` 的归因匹配失败 |
| `title` | string \| null | 采集时 | `TitleOf` / `Localized` | `S M P C V` | `null` → 各消费者兜底 `"?"` |
| `kind` | string \| null | **仅 `shops.stock` 写** | `ReadShopStock` | `V` | 缺失 → `V` 商店不分类。**`S` 不解析** |
| `key` | string \| null | 仅 `choices.options` 写 | `RebuildOptionKeys` | `S M P` | 缺失 → `P/M` 的 `ChosenKey` 匹配失败，退回 `picked` 比较 |
| `occurrence` | int | 同上 | 同上 | `S P` | 缺失 → 0；同 id 多张牌无法区分 |

---

## 5. `choices[]` / `shops[]` / `potions[]`

### 5.1 `choices[]`

写入者（分散在 8 个钩子里，这是 `DATA-AUDIT` 里重复记录的根因）：
`OnCardReward` / `OnRewardsOffered` / `OnRewardTaken` / `OnOptionChosen` /
`ReadEventOptions` / `PollEventOptions` / `OnRestOptions` / `TrackRelics` / `OnAncient`。

| 字段 | 类型 | 何时写入 | 消费者 | 缺失时的表现 |
|---|---|---|---|---|
| `kind` | string，`card_reward` `event` `relic` `rest_site` `ancient` `other_reward` | 各钩子 | `S M P V` | 缺失 → `S` 取 `"unknown"`；`V/P` 显示原始串 |
| `floor` | int | 各钩子 | `S M P C V` | 缺失 → 0，**归属到第一层** |
| `roomId` | string \| null | 各钩子 | `S M P` | `null` → 显示 `"?"` |
| `picked` | string \| null | `OnRewardTaken` / `OnOptionChosen` / `OnRestUsed` | `S M P V` | `null` → `M/P/V` 均无法标出选中项（`DATA-AUDIT` R3 的 `no-picked` 110 条） |
| `chosenKey` | string \| null | `OnOptionChosen` | `S M P` | `null` → 退回用 `picked` 比较 |
| `chosenTitle` | string \| null | `OnOptionChosen` | `S M P` | `null` → `P` 用 `PrettyPick(picked)` 兜底 |
| `corrupt` | bool（只在 true 时写） | 解析旧档时 | `S M` | 缺失 → `false` |
| `note` | string \| null | 各钩子 | `S M V` | `null` → `V` 不显示备注；`M` 不打印 |
| `options` | array\<Option\> | 各钩子，**累积写入** | `S M P V` | 缺失 → 空数组；`DATA-AUDIT` 里 86 条无候选 |

> **`chosenKey` 与 `picked` 是两套并行语义**：`chosenKey` 对得上 `options[].key`，
> `picked` 对的是"另一个 id 空间"。`V`（viewer）**完全不读 `chosenKey`**，它用
> `isPicked()` 里的硬编码 `rest_site → HEAL/SMITH` 映射来猜。这是 H2 要查出的不一致之一。

### 5.2 `shops[]`

| 字段 | 类型 | 何时写入 | 写入者 | 消费者 | 缺失时的表现 |
|---|---|---|---|---|---|
| `floor` | int | 进入商店 | `EnsureShop` | `S P V` | 缺失 → 0 |
| `goldIn` | int | 关闭商店时 | `CloseShop` | `V` | 缺失 → `V` 渲染成 `undefined`。**`S` 不解析此字段**（`ShopSnap` 只有 `Floor/Stock/Purchases`） |
| `goldOut` | int | 同上 | `CloseShop` | `V` | 同上 |
| `stock` | array\<Option\> | `ReadShopStock` + `OnMerchantPrice` 补价 | 同上 | `S P V` | 缺失 → 空数组 |
| `stock[].price` | number \| null | `OnMerchantPrice` | 同上 | `S P V` | `null` → `S` 置 `null`，`P` 不显示价格，`V` 不显示 |
| `stock[].kind` | string \| null | `ReadShopStock` | 同上 | `V` | 缺失 → `V` 商店不分类。**`S` 不解析此字段** |
| `purchases` | array\<string\> | `OnItemPurchased` | 同上 | `S P V` | 缺失 → 空数组（= 什么都没买，**与"没采到"不可区分**） |

### 5.3 `potions[]`

| 字段 | 类型 | 何时写入 | 写入者 | 消费者 | 缺失时的表现 |
|---|---|---|---|---|---|
| `floor` | int | 药水事件发生时 | `OnPotion` | `V` | 缺失 → 0 |
| `action` | string，`procured` `used` `discarded` | 同上 | 同上 | `—` | 无影响 |
| `id` | string \| null | 同上 | 同上 | `—` | 无影响 |
| `title` | string \| null | 同上 | 同上 | `—` | 无影响 |
| `target` | string \| null | 仅 used 时 | 同上 | `—` | 无影响 |

> **整个 `potions[]` 数组没有任何 C# 消费者**：`RunSnapshot` 里没有对应字段，
> `M/P/C` 都不读。只有 `viewer.html` 按 `floor` 分组显示。
> 也就是说：药水事件目前**只对浏览器可见**，分享卡与 Markdown 复盘都看不到。

---

## 6. 现在拿不到 / 结构缺失（每条都给补法，不留"待定"）

| 缺口 | 现状 | 靠什么补 |
|---|---|---|
| **药水空格位**（SPEC S3 要求"有几格是空的要能看出来"） | `floors[].potions` 只列持有，无槽位总数 | 读 `player.Potions` 的容器容量（3），在快照里写 `potionSlots: 3` |
| **Boss 遗物选择** | 无字段，`kind` 里没有该类型 | 挂 Boss 遗物奖励钩子，新增 `kind: "boss_relic"` |
| **地图选路** | `map[]` 只有节点与边，没有"我走了哪条边" | `floors[].col/row` 相邻两点即隐含路径，需在快照里显式写 `from → to` |
| **决策点稳定身份** | 同层同房的多条 `choices` 无法归并（`DATA-AUDIT` 缺口 A） | 新增 `decisionId`，由写入者生成并在 `options` 的 `key` 里复用 |
| **候选冻结时刻** | `options` 累积写入，`R2-moment` 无法判定 | 新增 `committedAt` 字段；`options` 在 commit 后不再追加 |
| **`potions[]` 的下游** | 无 C# 消费者 | 在 `RunSnapshot` 加 `Potions` 集合，并让 `M/P` 使用 |
| **`schema` 版本校验** | 常量写了没人读 | `RunSnapshot.Parse` 读 `schema`，> 支持版本时抛错并降级为"只丢这张卡" |

---

## 7. 与 `ShareCardData` 的映射（多一个字段要有理由，少一个就是 bug）

| `ShareCardData` 字段 | 来源 | 理由 / 备注 |
|---|---|---|
| `Seed` | `meta.seed` | — |
| `Kicker` | 常量 `"一次抉择"` | 纯展示文案，无 schema 源 |
| `Title` | `floor + kind` 拼装 | 展示层派生 |
| `Meta` | `character + ascension + act + roomId` | 展示层派生 |
| `Hp` `MaxHp` `Gold` | `floors[^1]` | 用最后一层 |
| `Deck` `Relics` `Potions` | `floors[^1]` | **已被 `RefreshLiveFloor` 覆盖为当前状态** |
| `Section` | 常量 / 分支 | 展示层 |
| `Options` | `choices[^1].options` + `chosenKey`/`picked` | 归因逻辑在 `P` 里 |
| `PickedTitle` | 从 `Options` 派生 | — |
| `Decided` | 从 `Options` 派生 | — |
| `BossLine` | `meta.bossLine` | — |
| `DeckStat` | `meta.deckStat` | — |
| `PotionStat` | `meta.potionStat` | — |
| `Act` `Floor` | `floors[^1]` | — |
| `HasMap` `MapNodes` | `map[]`（按 `act` 过滤） | — |
| `Visited` `VisitedFloor` | `floors[]`（`act/col/row/floor`） | — |
| `CurCol` `CurRow` | `floors[^1].col/row` | 缺失时 `-1`，地图不画当前位置 |

**没有"多出来的字段"**（`ShareCardData` 每个字段都有唯一来源）。
反向的缺口在 §6。

---

## 8. 已知语义风险（冻结但不假装没问题）

| 风险 | 依据 | 影响 |
|---|---|---|
| `S9 同刻一致` 不成立 | `RefreshLiveFloor` 用"此刻"覆盖最后一层的 `deck/hp/gold` | 分享卡上的牌组与血是"最后时刻"，不是"该决策时刻"。**这是 SPEC S9 的直接违约** |
| `bossLine/deckStat/potionStat` 是活对象现算 | `BuildJson` 读 `_lastRun` | 对已结束的 run 重算，得到的是终局值，无法按层回看 |
| `-1` 与 `0` 都可能是真值 | `RunSnapshot.Int` 默认值不一致（`ascension/floor=0`，`hp/gold/col=-1`） | 消费者无法区分"缺失"与"真的 0 血 / 真的 0 金" |
| `schema` 版本无消费者 | grep `schema` 在 C# 侧 0 命中 | 格式升级时旧 viewer 不会报错，会静默画错 |

---

## 9. viewer 未使用的字段：逐条判定

由 `node tools/check-viewer-schema.mjs --verbose` 生成，本节是它的**人工结论**（清单变，本节跟着变）。

判定口径：

- **弃用** = viewer 永不需要该字段。字段**保留**给 C# / Markdown，只是 viewer 不读。
- **补渲染** = viewer 应该显示但当前没有。这是缺口，不是选择；对应条目已进 backlog。
- **保留** = 有非 viewer 的消费者，viewer 不用属正常。

| 字段 | 判定 | 理由 |
|---|---|---|
| `meta.seedNumber` | 弃用 | `seed` 字符串已足够展示；数字种子只对程序有意义 |
| `meta.gameMode` | 保留 | `M`（Markdown 复盘）在用；viewer 不需要 |
| `meta.startedAt` | 弃用 | 无任何界面需要显示开局时刻 |
| `meta.gameOver` | **补渲染** | 局是否已结束应当可见，否则复盘者不知道这是终局还是中途 |
| `meta.bossLine` | **补渲染** | **SPEC S6 要求「本幕 Boss」**。viewer 完全不显示 Boss，是硬缺口 |
| `meta.deckStat` | 弃用 | viewer 已列牌组明细，摘要重复 |
| `meta.potionStat` | 弃用 | 同上 |
| `meta.corruptCount` | 弃用 | 诊断数，不进界面 |
| `meta.warningCount` | 弃用 | 同上 |
| `option.key` | **补渲染** | viewer 现在用 `isPicked()` 里的硬编码 `rest_site → HEAL/SMITH` 猜选中项；应改用 `chosenKey` 与 `option.key` 对齐 |
| `option.occurrence` | **补渲染** | 同名卡（三张同名牌）在 viewer 里无法区分，需要 `occurrence` |
| `choices.roomId` | 弃用 | `floors[].roomId` 已覆盖同一信息 |
| `choices.chosenKey` | **补渲染** | 与 `option.key` 同一件事：替代硬编码归因 |
| `choices.chosenTitle` | **补渲染** | 归因失败时用于显示"选了但不在候选里"的兜底标题 |
| `choices.corrupt` | **补渲染** | 数据不完整时应显式标注，而不是画成正常 |

**合计**：弃用 8 / 保留 1 / 补渲染 6。

> 「补渲染」这 6 项与 `docs/DATA-AUDIT.md` 的 R3 缺口是同一批问题：
> viewer 现在靠硬编码猜归因，而数据里明明有 `chosenKey`。
> 修它属于架构层（统一关联键），不是 viewer 单独能修的。
