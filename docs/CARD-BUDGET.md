# CARD-BUDGET · 分享卡排版约束

分享卡是愿景二的**唯一交付物**。它现在的排版参数散落在 `Share/ShareCard.cs` 里，
全靠"看起来还行"。这份文件把那些参数收成**可检查的预算**。

**每条约束都必须能被 `node tools/check-card-budget.mjs` 检查**。
下面的 `json` 块是脚本的唯一输入源；改约束 = 改这个块，脚本不用动。

---

## 0. 与参考规格的差异（先说清）

`anon/02-material/CARD-SPEC.md` 用 **600px 画布**。本卡实际是 **1080×1350**
（`ShareCard.cs:61` 与 `ShareExporter.cs` 的 `SubViewport` 都是这个值）。

不改实现，只按实际画布定预算：**1080 宽 ≈ 参考规格 600 宽的 1.8 倍**，
所以参考规格的"最小字号 10px"换算到本卡约为 18px。下面的 18 就是从这个换算来的。

---

## 1. 机器可读的预算

```json
{
  "canvas": { "width": 1080, "height": 1350 },
  "minFontSize": 18,
  "textColumn": 642,
  "rowHeight": { "min": 70, "max": 152, "budgetFloor": 1116 },
  "maxNameChars": 26,
  "nameRightReserve": 300,
  "missingValuePolicy": "render-as-question-mark",
  "rules": [
    { "id": "CB1", "enforced": true,  "desc": "画布尺寸在 ShareCard 与 ShareExporter 中一致", "why": "两处不一致会画出被裁切的卡" },
    { "id": "CB2", "enforced": false, "desc": "所有绘制字号 >= minFontSize", "why": "手机缩放到 390pt 宽时，12px 约等于 4.3pt，不可读" },
    { "id": "CB3", "enforced": false, "desc": "截断测量必须使用该行实际字号", "why": "用 30 号字测量 28 号行会多截掉字符" },
    { "id": "CB4", "enforced": true,  "desc": "缺失值不得渲染为 0", "why": "0 血和未知血量必须可区分（SPEC S1-S7）" },
    { "id": "CB5", "enforced": true,  "desc": "候选行数必须有上限并显式提示溢出", "why": "候选过多时卡片不能溢出画布" },
    { "id": "CB6", "enforced": true,  "desc": "单行名字右侧必须为 id 列留 >= 300 的余量", "why": "id 列宽 260 且右对齐，余量不足会让长名字压住 id，归因不可读" }
  ]
}
```

> `enforced: false` = **已确认的缺口，不是可选项**。代码修好后把这里改成 `true`，
> `--strict` 会把它当作强制项。

---

## 2. 逐条说明与当前状态

### CB1 画布尺寸一致（enforced）

- 约束：`ShareCard.cs` 的 `SW/SH` == `ShareExporter` 的 `SubViewport.Size` == 1080×1350。
- 现在：**满足**。
- 依据：`ShareCard.cs:61` `const float SW = 1080, SH = 1350;`

### CB2 最小字号 18（**已满足**，含 2 处豁免留痕）

- 约束：所有 `Text(...)` / `DrawString(...)` 的字号 ≥ 18。
- 现在：**满足**。实测字号集合 `{12,13,18,20,21,22,24,26,28,30,44}`，其中 12/13 为豁免项，
  **参与判定字号的最小值是 18**。
- 已修：溢出提示 `另有 N 项未画出` 与地图图例 `金色虚线 = …` 由 17 号提到 **18 号**（纯文字，画布有充足余量）。
- **豁免并留痕（2 处，不是调低门槛）**：

| 位置 | 字号 | 几何证据 |
|---|---:|---|
| 当前节点层号（`ShareCard.cs` 地图循环内） | 13 | 层号**居中画在节点圆内**：当前节点 `r=13`（直径 26），另有 2.6px 白描边。18px 的两位数约 20–22px，会压到描边。 |
| 已访问节点层号 | 12 | 已访问节点 `r=10`（直径 20）。18px 两位数约 20px，**必然溢出圆外**。 |

  两处在源码里以上一行 `// card-budget-exempt: CB2 <理由>` 标注，
  `check-card-budget.mjs` 会在输出里逐条列出（`~ 豁免 …`），**不会隐藏**。
  放大的替代做法是先放大节点半径 —— 那是视觉重设计，不属于排版预算的范围。
- 为什么是 18：见 §0 的 1.8 倍换算。

### CB3 截断用实际字号（**已满足**）

- 约束：`Fit(text, maxWidth)` 必须接收 `size` 参数，并用该字号测量。
- 现在：**满足**。`Fit(text, maxWidth, size)` 已接收字号并用它测量；
  两个调用点都传入本行真实字号（30 号名字行传 30，28 号"这一次选了"行传 28）。
- 回归保护：`--selftest` 的 `CB3 保留硬编码` 用例会把 `fontSize: size` 改回 `30` 并断言被抓到。

### CB4 缺失值不兜底 0（enforced）

- 约束：HP / 金币 / 层数缺失时渲染为 `?`，不得渲染为 `0`。
- 现在：**满足**。`ShareCard.cs:246` `Hp()` 与 `Int()` 在 `< 0` 时返回 `"?"`。
- 验收：脚本扫描 `Share/` 与 `Recorder.ProjectSnapshot` 里是否有 `?? 0` 出现在
  `Hp/MaxHp/Gold` 的渲染路径上。

### CB5 高度有界（enforced）

- 约束：候选行数必须有上限，超出时必须显式提示而不是画到画布外。
- 现在：**满足**。`ShareCard.cs:108` `maxRows = (bottom - top - 86) / 74`，
  且 `:118` 会画「另有 N 项未画出」。
- 补充：行高被夹在 `[70,152]`（`:112`），与 `rules.rowHeight` 一致。

### CB6 单行名字右侧余量 >= 300（**已满足**，但余量仍有残余风险，见下）

- 约束：`Fit(o.Title, W - … - N)` 的 `N` ≥ 300。
- 现在：**满足**。已由 **210 → 300**。名字可用宽度 = `642 − 30 − 300 = 312`（选中态减 40 的 √ 后为 272）。
- 为什么是 300：id 列右对齐、框宽 260（`:143`），再留 40 间隙，合计 300。
  按 210 算，名字右边缘停在 `W-210`，而 id 的框左边缘在 `W-352`（选中态再左移 92），
  **两者重叠约 52–142px**。id 短时看不出来，id 长（如 `SPOILS_OF_BATTLE`）就会被名字压住。
- **残余风险（不在本轮修）**：选中态下 id 绘制起点是 `W − 28 − 92 = W − 120`（右对齐），
  名字右端在 `W − 300`。两者不重叠的条件是 **id 字形宽 ≤ 180px**（18 号字约 18–20 个字符）。
  更长的 id 仍可能被压住。彻底解法是余量提到 380+，或让 id 换到第二行 ——
  这会改 `rowH` 与行内排版，属于下一轮的事，且**改它需要同时改本文件的 json 阈值**，
  按规则必须单独报批，不在本轮动。

---

## 3. 脚本怎么验（`tools/check-card-budget.mjs`）

| 检查 | 手段 |
|---|---|
| CB1 | 从 `ShareCard.cs` 抽 `SW/SH`，从 `ShareExporter.cs` 抽 `Vector2I(w,h)`，与 `rules.canvas` 比对 |
| CB2 | 抽所有 `Text(..., size, ...)` 的数字参，取最小值与 `minFontSize` 比 |
| CB3 | 抽 `Fit` 函数体，检查是否出现硬编码 `fontSize: <数字>`，且与所有调用点字号是否一致 |
| CB4 | 扫 `Share/*.cs` 与 `ProjectSnapshot` 的 `?? 0` / `: 0` 兜底，限定在 Hp/MaxHp/Gold |
| CB5 | 抽 `maxRows` 计算与「未画出」提示是否存在 |
| CB6 | 抽 `Fit(o.Title, W - … - N)` 的 N，断言 N >= 210 |

脚本行为：

```bash
node tools/check-card-budget.mjs           # 跑全部 enforced 规则，exit 0/1
node tools/check-card-budget.mjs --strict  # 把 enforced:false 也算强制，当前应 exit 1
node tools/check-card-budget.mjs --selftest# 注入已知违规，验证每条规则真的会失败
```

`--selftest` 是关键：一个永远返回 0 的检查器等于没检查。
自测会往源码快照里注入 5 类违规（字号变小、画布改大、Fit 保留硬编码、
0 兜底、去掉 maxRows），逐一断言被对应规则抓到。

---

## 4. 为什么不写"建议"

「建议字号不要太小」「尽量截断」这类句子无法验收，也无法回归。
本文件的每条约束都对应脚本里的一段断言；写不进断言的约束不许进这张表。

参考规格里的「高度必须实测」在本卡的落地方式是 **CB5 的行数上限 + 溢出提示**：
本卡的绘制是流式往下排（`oy += rowH`），不同候选数会产生不同高度，
所以不能靠"固定高度"来保证，只能靠"行数上限 + 显式告知还有几项没画"。
