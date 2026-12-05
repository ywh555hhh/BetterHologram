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

当前归因命中率（SPEC §5.1 口径，granted 不进分母）：**161 / 209 = 77.0%**
（按 kind：`card_reward` 91% · `rest_site` 69% · `event` 63% · `relic` 100%）。
无信号源 158 条（含 110 条连 `picked` 都没有），这是能力边界，不是待修项。
旧的 52.0% 是把 64 条 granted 当成了失败决策，见 `docs/SPEC.md` §5.1。

## 3. 怎么验证一次（按顺序，全是离线的）

```bash
dotnet build -c Release             # 先构建：第 6 道门要加载已构建的 dll
node tools/check-all.mjs            # 10 道门：判据 / viewer 契约 / 卡片预算 / 文档指标 / 分类 / 不变量 / 一致性自测 / 归因自测 / 归因回归 / decisions 一致性
node tools/check-all.mjs --full     # 12 道门：外加两个检查器的自测
node tools/dump-hooks.mjs           # 重生成 Hook 全集（需要游戏目录里的 sts2.dll）
```

当前 `check-all` 应在 **10/10 绿**；`--full` **12/12 绿**（归因门需要本机有跑局数据；数据集变了会显示 SKIP，那是正确行为）。

逐项含义：

- `tools/audit.mjs` —— 把 `docs/SPEC.md` 的判据跑在 `tests/fixtures/`（自测）与真实跑局上。
- `tools/check-viewer-schema.mjs` —— `viewer.html` 读的字段必须存在于 `docs/SNAPSHOT-SCHEMA.md`。
- `tools/check-card-budget.mjs` —— `docs/CARD-BUDGET.md` 的 6 条排版约束。
- `tools/dump-hooks.mjs` —— 反射 `sts2.dll`（临时工程，不进 mod）导出 158 个 Hook 方法。
- `tools/classify-decisions.mjs` —— 决策点 vs `granted` 的分类判据（`SPEC.md` §5.1 口径）。
- `tools/analyze-chosenkey.mjs` —— viewer 归因回归门：命中不倒退、无信号源不被减少、R2-moment 不增加。

接手请先读 [`docs/BH-REVIEW-GUIDE.md`](BH-REVIEW-GUIDE.md)（五分钟上手、先看哪三处、哪些别当 bug 报）。
- `tools/test-decision-invariants.mjs` —— `Decision` 聚合根的三条不变量（需要先 build）。

## 4. 需要进游戏才知道的事

- `%APPDATA%/SlayTheSpire2/BetterHologram/probe.jsonl` 里有 Hook 的真实参数形态；
  协议见 `docs/PROBE-GAPS.md` §4。
- **分享卡在真机上好不好看**，离线只能证明"数字符合预算"，不能证明观感。
- 药水槽位等 `docs/PROBE-GAPS.md` §1 的 ❌ 项，需要实机采一轮新数据。

## 5. 纪律

- 只记录，不改玩法（`affects_gameplay: false`）。
- 改了 schema / viewer / 卡片，必须让 `check-all` 重新变绿，且同步改对应的 `.md`。
- **判据先于结论**：不下"看起来像架构问题"的判断，先出数和逐条差异。
