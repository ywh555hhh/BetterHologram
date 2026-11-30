# BetterHologram · 更好的全息影像

《杀戮尖塔 2》记录型 mod：**把「当时摆了哪些选项、你选了哪个」完整记录下来**，然后按两种场景导出。

> 原版游戏只会告诉你「最后拿了什么」。
> 它**不会留下三选一里你没选的那两张**，也不会留事件里你放掉的那几个遗物。
> 而这个 mod 的全部意义，就是补上这一段缺失的上下文。

---

## 为什么做这个

这个项目只为解决两个真实痛点，别无其他。

### 痛点一：想找大佬复盘整局，但整局上下文传不过去

一局打完，想请人看看哪里打错了，你手上只有：

- 「打包每层详细信息」那种汇总，**只有结果，没有候选**
- 一堆截图，而且三选一里没选的那两张根本没地方补

所以复盘时对方看到的是「你选了 X」，永远看不到「当时还可以选 Y 和 Z」，
于是所有「这里该不该选 X」的判断都无从谈起。

**这个 mod 的做法**：一条命令导出整局复盘 Markdown——
每一层、每一次抉择的**完整候选清单**（`[x]` 已选 / `[ ]` 没选）、当时的血量金币、
牌组与遗物变化、整幕地图走向，全在里面，可以直接丢给大佬或 LLM。

### 痛点二：局内遇到纠结的一手，想把「这一手的上下文」一起发出去

截图只能截到画面，对方不知道你的牌组、遗物、药水、血量、金币、
本幕 Boss 是什么、地图走到哪了，也不知道这手摆出来的是哪三个。

**这个 mod 的做法**：游戏内一个可拖动的分享按钮，点一下生成一张 1080×1350 的
「一次抉择」卡：本层信息 + 血量金币 + 当时的牌组/遗物/药水 + 本幕 Boss +
本次抉择的全部候选与已选高亮 + 整幕地图与已走路线。卡片直接落盘并写进剪贴板。

---

## 两种产物

| 产物 | 触发方式 | 输出 | 用途 |
|---|---|---|---|
| 决策瞬间卡（PNG） | 游戏内分享按钮 | `%APPDATA%\SlayTheSpire2\BetterHologram\share\抉择-<seed>-第N层-<HHmmss>.png` | 发群/发帖问「这手选哪个」 |
| 整局复盘（Markdown） | 模组配置页「导出整局复盘」 | `...\share\整局-<seed>-<HHmmss>.md` | 交给大佬/LLM 复盘整局 |

整局复盘形如：

```markdown
# 杀戮尖塔 2 · 整局复盘 · 种子 BT9H94DFKAKR

- 角色：愚者
- 难度：进阶 6
- 本幕 Boss：墨影幻灵
- 血量/金币：41/77 · 128 金

## 逐层抉择（候选 → 选择）

### 第 1 层 · NEOW

**先古存在**
- [x] 巨大扭蛋
- [ ] 药水腰带
- [ ] 意外光滑的石头

### 第 3 层 · 问号事件
...
```

## 安装

1. 安装 [BaseLib](https://steamcommunity.com/sharedfiles/filedetails/?id=3737335127)（配置页依赖它；没有它 mod 仍能记录与导出，只是没有配置界面）
2. 把 `BetterHologram.dll` 与 `BetterHologram.json` 放进
   `Slay the Spire 2\mods\BetterHologram\`
3. 通过 Steam 启动游戏（直接启动 exe 会报 `No appID found`）

## 配置

在 BaseLib 的统一模组配置页里：

- `CopyAfterExport`：导出后是否把图片写入剪贴板（默认开）
- `ShowShareButton`：是否显示游戏内分享按钮（默认开）
- 按钮「复制最近一张分享图」
- 按钮「导出整局复盘（Markdown，并复制到剪贴板）」

分享按钮可鼠标拖动，位置写入 `...\BetterHologram\ui.json`（归一化坐标，换分辨率不跑偏），全局记忆。

## 数据文件

| 路径 | 内容 |
|---|---|
| `%APPDATA%\SlayTheSpire2\BetterHologram\runs\<seed>.json` | 整局快照（口径唯一） |
| `...\share\抉择-*.png` / `整局-*.md` | 导出产物 |
| `...\ui.json` | 分享按钮位置 |
| `...\%APPDATA%\SlayTheSpire2\logs\godot.log` | 游戏日志（排查用） |

## 架构

单向数据流，三层各管一件事：

```
游戏钩子  ──采集──▶  内存账本（只追加、候选带稳定键 Id#Occurrence）
                          │
                          ├─ Save() ──▶ runs/<seed>.json（唯一快照，schema:2）
                          │
导出流程：FlushCapture() → Save() → RunSnapshot.Parse() → ProjectSnapshot() → 卡片
```

- **采集层**：事件候选来自 `EventModel.CurrentOptions` 轮询观察；选择事实由
  `BeforeOptionChosen` 写入 `chosenKey`；卡牌奖励来自 `TryModifyCardRewardOptions`；
  遗物奖励来自 `BeforeCombatRewardOffered` 的 `RewardsSet.Rewards`；商店来自
  `ModifyMerchantPrice`；休息来自 `ModifyRestSiteOptions`。
- **持久层**：一份 JSON 全量快照；关键钩子同步写，UI 高频钩子标脏、防抖写。
- **渲染层**：只读 `RunSnapshot`，不做任何修数据；`已选/未选`由 `chosenKey` 判定，
  不再从候选反推。

## 构建

```bash
dotnet build -c Release
```

依赖 .NET 9 SDK，`csproj` 里 `SteamLibraryDir` 指向 Steam 库根目录。
`sts2.dll` / `0Harmony.dll` / `BaseLib.dll` 均为 `Private=false` 引用，不随产物分发。

## 已知限制

- 事件的候选在屏幕出现那一刻才存在于游戏内存中；存档与日志只记结果，不记 offered。
  因此候选靠「事件房驻留轮询 + 导出前补救」采集，不是精确事件流。
- 旧档（`schema < 2` 或 `picked=PROCEED`）会被标记为 `corrupt`，只展示异常快照，
  不做猜测修复。
- 地图节点从 `ActMap` 起点 BFS，失败时回落到 `ActModel.SavedMap.Points`。
- 只记录，不改玩法（`affects_gameplay: false`）。

## License

MIT
