# tools/ — 检查器与回归

这里的脚本是**判据**，不是辅助工具。判据坏了会安静地把违规报成通过，所以有硬规矩。

## 硬规矩

1. **每个检查器都必须有 `--selftest`。**
2. **`--selftest` 必须包含"故意注入违规 → 必须报红"的用例。**
   只验证"正常样本通过"不叫自测——那只能证明它不会误报，证明不了它能抓到错。
3. **没有 `--selftest` 的脚本不许进 `tools/check-all.mjs`。**
   例外：本身就是测试的脚本（如 `test-decision-invariants.mjs`），在 `check-all` 里标 `selfTesting: true`。
4. `check-all` 会用**静态检查**验证第 3 条：每个 gate 的源码里必须出现 `--selftest` 处理，
   或有 `selfTesting` 标记。违反则整条命令 exit 1——不靠自觉。

## 为什么这么严

真实教训（都是检查器自己坏了，不是被检查的代码坏了）：

| 事故 | 后果 | 现在怎么防 |
|---|---|---|
| CRLF 下 `(.*)$` 永不匹配（JS 的 `.` 不匹配 `\r`） | 豁免解析全部失效，`~ 豁免` 一条都不打印 | 按 `\r?\n` 切行；豁免有 selftest 用例 |
| selftest 替换 `, 24,` 先命中了 `Box` 的圆角参数 | 字号改小的用例"通过"，其实没改到字号 | 改成替换具体 `Text(..., 24, ...)` |
| CB3 用正则抓调用点，参数一多就错位 | 违规被报成通过 | 改为括号配平 + 校验不变量（Fit 传入字号 == 该行 Text 字号） |
| `RESERVED` 误把 `meta`/`floors` 当保留字跳过 | 等于从没检查过这些对象 | selftest 注入 `meta.__bogus` 必须被抓到 |

共同点：**它们都返回过绿灯**。所以自测的重点不是"正常路径能跑"，而是"注入违规一定红"。

## 一条指标只能有一个定义

同一个指标出现两套分母，每次对账都要先确认"我们说的是同一个分母吗"——今天为此浪费过两次。

- 基线里只存**生效口径**的字段。
- 历史口径的字段必须改名成 `xxxForHistoryOnly`，并在旁边写死「已作废，任何门都不许用它」。
- 文档里提到指标只写生效口径；确实需要提历史值时，括号注一次换算，不重复引用。

## 现有脚本

| 脚本 | 作用 | 数据源 | `--selftest` |
|---|---|---|---|
| `audit.mjs` | SPEC 判据（R1/R2/R3/R5） | `tests/fixtures/` + 真实跑局 | ✅ 10 个夹具 |
| `check-viewer-schema.mjs` | viewer 读的字段 ⊆ `SNAPSHOT-SCHEMA.md` | `viewer.html` + 文档 | ✅ 注入 3 个坏字段 |
| `check-card-budget.mjs` | 分享卡排版预算 CB1–CB7 | `Share/ShareCard.cs` + 文档 json | ✅ 注入 6 类违规 |
| `classify-decisions.mjs` | 决策点 vs `granted` 分类 | `tests/fixtures/` + 真实跑局 | ✅ 5 条判据 |
| `analyze-chosenkey.mjs` | viewer 归因回归（命中不倒退 / 无信号源不减少） | 真实跑局 | ✅ 9 条（含歧义不猜、chosenKey 权威） |
| `test-decision-invariants.mjs` | `Decision` 聚合根三条不变量 | 已构建的 dll | 本身就是测试 |
| `dump-hooks.mjs` | 导出 Hook 全集 | `sts2.dll`（反射）/ `sts2.xml` | ❌ 未接入 check-all（需游戏目录） |
| `check-all.mjs` | 串起所有门 | — | 自身做门数统计 |

## 自测不许骗自己：涉及文件系统的自测必须用真实临时文件

真实事故：`check-doc-metrics` 的自测用内存 mock 传文件名，而 `scan()` 里有 `fs.existsSync`
→ 假文件全被**静默跳过** → "注入违规"那条用例其实什么都没测。

**规矩**：任何涉及 `fs.existsSync` / `statSync` 的自测，必须写真实临时文件（`os.tmpdir()`），
不许用 mock 路径。否则"注入违规"会变成空转，而自测仍然报通过。

这条与「自测必须能报红」「失败拒绝写」是同一族：**让检查器无法自欺**。

## 谁在写文件（普查表）

规矩：**会写仓库文件的脚本，默认不许写；写必须显式开关；失败时禁止写。**
空字符串不是"没有错误"，是**错误信息被吞了**（`spawnSync` 在 ENOENT 时
`stdout`/`stderr` 都是 `null`，`(r.stderr || r.stdout || '')` 会拼出 `""`）。

| 脚本 | 写什么 | 默认写吗 | 失败时 |
|---|---|---|---|
| `dump-hooks.mjs` | `docs/HOOKS.md`、`--out <file>`、`%TEMP%/bh-hookprobe/`（临时工程） | 只在**反射成功**时写 `docs/HOOKS.md` | **exit 2 拒绝写**；`--allow-degraded` 也只到 stdout/`--out` |
| `classify-decisions.mjs` | 仅 `--write-baseline <file>` | **不写** | 计算失败不写（退出码 1/2/3 先于写） |
| `analyze-chosenkey.mjs` | 仅 `--write-baseline <file>` | **不写** | 同上 |
| `test-decision-invariants.mjs` | 仅 `%TEMP%/bh-decision-tests/`（仓库外） | 写临时工程 | 断言失败照写临时文件，不影响仓库 |
| `audit.mjs` | 无 | — | — |
| `check-viewer-schema.mjs` | 无 | — | — |
| `check-card-budget.mjs` | 无 | — | — |
| `check-all.mjs` | 无 | — | — |

> 任何新增脚本若需要写仓库文件，必须遵守同一模式：
> 默认不写 + 显式开关 + 失败拒绝写，并回到本表登记。

## 常用命令

```bash
dotnet build -c Release        # test-decision-invariants 需要已构建的 dll
node tools/check-all.mjs       # 全部门
node tools/check-all.mjs --full
node tools/check-card-budget.mjs --strict
node tools/classify-decisions.mjs --min-floors=20 --expect tests/baselines/decision-baseline.json <runs>
node tools/analyze-chosenkey.mjs --gate <runs>
```

## 写脚本的两条经验

- **含反引号的代码不要用 `node -e`**：bash 会把反引号当命令替换**真的执行**。
  用 `node - <<'EOF'`（引号定界）或先写到临时文件。
- **改文件前先 `diff` 一眼**：尤其批量编辑，先确认匹配到的位置就是你想要的那一处。
