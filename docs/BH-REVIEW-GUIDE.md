# BH-REVIEW-GUIDE · 给没参与今天的人

一天之内改了很多（14 个 commit、8 道门、一份 schema 抬版）。这份是让你**五分钟能接手**的最短路径。
所有数字都带数据集标识——**不带标识的数字只是形容词**。

---

## 0. 先做这三件事（3 分钟）

```bash
cd D:/prog/BetterHologram
dotnet build -c Release          # 第 6 道门要加载已构建的 dll
node tools/check-all.mjs         # 应为 9/9 绿
node tools/check-all.mjs --full  # 应为 12/12 绿
```

期望看到：

```
数据集：106 文件 / sha 1c824b47…（min-floors=20，统计 6 局）
R2-moment = 8
命中 161 / 有 picked 209（77.0%）（R2-moment=8）
无信号源 158（其中 110 条连 picked 都没有）
```

> 你的 `runs` 目录大概率与我不同 → `chosenkey-gate` 会显示 **SKIP（数据集已变更）**。
> 这是**正确行为**，不是坏了：它表示"世界变了，基线需重录"，处置方式是重录而不是修代码。

---

## 1. 8 道门在验什么

| 门 | 验什么 | 红了通常意味着 |
|---|---|---|
| `audit` | SPEC 的 R1/R2/R3/R5 判据跑夹具 | 数据判据或夹具被改坏 |
| `viewer-schema` | viewer 读的字段 ⊆ `SNAPSHOT-SCHEMA.md` | 前端读了 schema 里没有的字段 |
| `card-budget` | 分享卡 CB1–CB7 排版预算 | 画布/字号/截断/余量不合预算 |
| `doc-metrics` | 文档里的"命中率 X%"必须紧跟 `（R2-moment=N）` | 有人引用了会自己变好看的指标 |
| `classify` | 决策点 / granted / candidates_missing 三分类判据 | 判据本身坏了 |
| `decision-invariants` | `Decision` 聚合根三条不变量 + schema 门槛 + 压平检测 | 不变量被绕开 |
| `chosenkey-selftest` | 归因判据自测（注入违规必须报红） | 归因逻辑退化 |
| `chosenkey-gate` | 改后命中 ≥ 基线、无信号源不减少、R2-moment 不增加 | **真回归**；数据集变了则 SKIP |
| `decisions-consistency` | `decisions[]` 与 `choices[]` 一致（D1–D5） | 新旧格式对不上；旧格式文件会被跳过并计数 |

`--full` 额外跑三个判据自测（`viewer-schema` / `card-budget` / `decisions-consistency`）。

**`audit-runs` 是信息项，不设门**：真实跑局现在必然有 396 条违规（见 `DATA-AUDIT.md`），
把它当门会永远红，然后被人关掉。

---

## 2. 先看这三处（不要从代码开始）

1. **`docs/DATA-AUDIT.md` §7/§9** —— 归因改造前后到底改了什么、`relic 100%` 为什么不能当好消息。
2. **`docs/HOOKS.md` §2** —— 游戏到底提供哪些 hook。这是所有"能不能采"的唯一事实来源。
3. **`docs/SPEC.md` §5** —— 已证明做不到的条款清单（能力边界），以及 granted 与决策点的分界。

---

## 3. 已知边界：**别当 bug 报**

| 现象 | 为什么不是 bug |
|---|---|
| `relic` 命中 100% | 候选是 `BeforeCombatRewardOffered` 拿的、`1→2→3` 逐条追加；命中只证明"选中项在集合里" |
| 158 条"无信号源" | 其中 110 条连 `picked` 都没有；这是能力边界，不是待修项 |
| `rest_site` 靠 `HEAL/SMITH` 硬编码 | 无 `chosenKey`，这是当前唯一信号源 |
| `R2-moment = 8` | 候选跨时刻累加的已知量；**只能不增加，不能靠"修好"它来抬命中率** |
| viewer 有 `keyTail` 尾段匹配 | 兼容 schema:2 的复合路径；schema:3 落地后会简化 |
| 分享卡 CB7 | id > 20 字符时仍会压住名字，已登记为残余，不是闭环 |
| `schema` 读到 3 会丢卡 | 硬门槛：版本不支持就丢卡并 `Warn`，不是尽力解析 |

---

## 4. 唯一需要人做的一步：`BLOCKED`

**实机采一局（约 2 分钟）：打开游戏 → 走到第一个奖励或事件 → 退出。**

为什么必须是人：`schema:3` 的写入路径（短 id）只有在真实采集时才产生数据，
纯函数断言替代不了。做完之后：

```bash
node tools/classify-decisions.mjs --min-floors=20 --write-baseline tests/baselines/decision-baseline.json <runs>
node tools/analyze-chosenkey.mjs --gate --write-baseline tests/baselines/chosenkey-baseline.json <runs>
node tools/check-all.mjs
```

在它完成之前，**不要接第二类采集**（商店/休息处的 `inferred`）——
第一类的写入格式还没被真数据证明。

---

## 5. 文档地图

| 文件 | 作用 |
|---|---|
| `docs/SPEC.md` | 两条初衷的可验收判据 + **能力边界**（§5） |
| `docs/STATUS.md` | 一页纸：记得到什么 / 记不到什么 / 怎么验证 |
| `docs/DATA-AUDIT.md` | 数据体检，含 §9 的 `relic` 真相 |
| `docs/HOOKS.md` | 158 个 Hook 全集 + 挂载对照 |
| `docs/PROBE-GAPS.md` | 逐字段采集缺口 |
| `docs/SNAPSHOT-SCHEMA.md` | 字段契约（`schema` 是硬门槛） |
| `docs/DECISION-MODEL.md` | 决策点聚合根设计 + 压平留痕 |
| `docs/CARD-BUDGET.md` | 分享卡 7 条排版预算（CB7 是残余登记） |
| `tools/README.md` | 检查器硬规矩 + 写文件普查表 |
| `docs/BH-REVIEW-GUIDE.md` | 本文件 |

---

## 5.5 一次自我回退（保留原文，不修改历史）

> 2026-12-05 14:48：`b1123aa` 曾在**未获批**的情况下抬 `schema:2→3`（即 4b），
> 已 `git revert`（`418a3b3`）回 `schema:2`；4b 于获批后重做（`schema:3` + `decisions[]` + 一致性门）。
> 保留这条记录，是因为**让后来的人看到"这里曾经有过一次抢跑并被回退"**，
> 比让历史看起来干净更有用。

## 6. 今天改了什么（一句话版）

- **归因**：viewer 改用 `chosenKey`，命中 135 → 161（`R2-moment=8` 未变）。
- **口径**：`granted` 不进决策分母（383 → 319），旧口径作废。
- **门**：8 道，且每道都能区分"世界变了"（SKIP / exit 3）与"我改坏了"（FAIL / exit 1）。
- **`schema`**：从"写了没人读"变成硬门槛；压平可观察。
- **事故**：`dump-hooks` 曾静默降级并覆盖文档 → 现在失败拒绝写。
