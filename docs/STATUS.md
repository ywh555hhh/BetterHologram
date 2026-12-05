# 现状：现在能做什么 / 不能做什么

给下一个人（包括明天的我）的一页纸。每条都指向具体文件，不写"大概""应该"。

---

## 1. 现在**记得到**什么（有证据）

| 记得到 | 证据在哪 |
|---|---|
| 每层的血量 / 最大血量 / 金币 / 牌组 / 遗物 / 药水 | `runs/<seed>.json` 的 `floors[]`；字段契约见 `docs/SNAPSHOT-SCHEMA.md` §4 |
| 卡牌奖励三选一的**全部三张** | 实测 68/75 条能唯一命中被选项（`docs/DATA-AUDIT.md` §7.3） |
| 休息处的全部候选 | 同上，35/51 命中 |
| 事件房的选择结果 | `chosenKey` 精确指向选项；`docs/DATA-AUDIT.md` §7.2 |
| 整局种子 / 角色 / 进阶 / 本幕 Boss | `meta`；同 §2 |
| 分享卡（PNG）与整局 Markdown 复盘 | `Share/ShareCard.cs`、`Recorder.BuildRunDigest` |

## 2. 现在**记不到**什么（已确认为能力边界，不是 bug）

| 记不到 | 为什么 | 依据 |
|---|---|---|
| 遗物的**候选**（三选一里没拿的两个） | `Hook` 里遗物类 hook **一个都没有** | `docs/HOOKS.md` §2 |
| Boss 遗物选择的候选 | 同上 | 同上 |
| 事件房的选项本身 | 无选项 hook，只能轮询 | `docs/HOOKS.md` §2 |
| 休息处/商店/三选一的"选中项"信号 | 唯一的选择回调只覆盖事件房 | `docs/HOOKS.md` §3 结论 B |
| 药水的空格位（几格是空的） | 快照没写槽位总数；`Player.MaxPotionCount` 可补 | `docs/PROBE-GAPS.md` §1.3 |
| 地图选路"我走了哪条边" | 只能由相邻两层坐标反推 | `docs/DECISION-MODEL.md` §3 |

当前整体归因命中率：**142 / 273 = 52.0%**（分 kind 见 `docs/DATA-AUDIT.md` §7.3）。

## 3. 怎么验证一次（按顺序，全是离线的）

```bash
node tools/check-all.mjs            # 3 道门：数据判据 / viewer 契约 / 分享卡预算
node tools/check-all.mjs --full     # 5 道门：外加两个检查器自测
node tools/dump-hooks.mjs           # 重生成 Hook 全集（需要游戏目录里的 sts2.dll）
```

逐项含义：

- `tools/audit.mjs` —— 把 `docs/SPEC.md` 的判据跑在 `tests/fixtures/`（自测）与真实跑局上。
- `tools/check-viewer-schema.mjs` —— `viewer.html` 读的字段必须存在于 `docs/SNAPSHOT-SCHEMA.md`。
- `tools/check-card-budget.mjs` —— `docs/CARD-BUDGET.md` 的 6 条排版约束。
- `tools/dump-hooks.mjs` —— 反射 `sts2.dll`（临时工程，不进 mod）导出 158 个 Hook 方法。

## 4. 需要进游戏才知道的事

- `%APPDATA%/SlayTheSpire2/BetterHologram/probe.jsonl` 里有 Hook 的真实参数形态；
  协议见 `docs/PROBE-GAPS.md` §4。
- **分享卡在真机上好不好看**，离线只能证明"数字符合预算"，不能证明观感。
- 药水槽位等 `docs/PROBE-GAPS.md` §1 的 ❌ 项，需要实机采一轮新数据。

## 5. 纪律

- 只记录，不改玩法（`affects_gameplay: false`）。
- 改了 schema / viewer / 卡片，必须让 `check-all` 重新变绿，且同步改对应的 `.md`。
- **判据先于结论**：不下"看起来像架构问题"的判断，先出数和逐条差异。
