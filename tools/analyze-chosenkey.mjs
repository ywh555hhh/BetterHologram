#!/usr/bin/env node
/**
 * tools/analyze-chosenkey.mjs — 只读量化：viewer 的 isPicked() 与 chosenKey 的一致率。
 *
 * 背景：viewer.html:392 的 isPicked() 用硬编码（rest_site → HEAL/SMITH）猜选中项，
 * 而数据里其实有 chosenKey。要判断这是"viewer 单点改造"还是"必须等统一关联键"，
 * 不能靠观感，必须有数和逐条差异。
 *
 * 本脚本**只读**：不改 viewer、不改数据、不写仓库文件（除非 --markdown 输出到 stdout）。
 *
 * 用法：
 *   node tools/analyze-chosenkey.mjs <runs 目录>
 *   node tools/analyze-chosenkey.mjs --markdown <runs 目录>   # 输出可直接贴进文档的表格
 *
 * 退出码：0 = 正常；2 = 输入错误。
 */
import fs from 'node:fs';
import path from 'node:path';

/** viewer.html:392 的原样复刻 */
function isPicked(c, o) {
  if (c.picked == null) return false;
  if (o.id === c.picked || o.title === c.picked) return true;
  if (c.kind === 'rest_site')
    return (c.picked === 'rest' && o.id === 'HEAL') || (c.picked === 'rest_site' && o.id === 'HEAL')
      || (c.picked === 'smith' && o.id === 'SMITH');
  return false;
}

/** C# 侧 ProjectSnapshot / BuildRunDigest 的判定：o.key == chosenKey */
const byChosenKey = (o, ck) => o.key != null && o.key === ck;

function loadRuns(targets) {
  const files = [];
  for (const t of targets) {
    if (!fs.existsSync(t)) continue;
    if (fs.statSync(t).isDirectory()) {
      for (const f of fs.readdirSync(t)) if (f.endsWith('.json') && f !== 'latest.json') files.push(path.join(t, f));
    } else if (t.endsWith('.json')) files.push(t);
  }
  return files.sort();
}

function analyze(files, { minFloors = 20 } = {}) {
  const stat = {
    files: 0, choices: 0,
    withChosenKey: 0, withChosenKeyByKind: {},
    compared: 0, agree: 0, disagree: 0, choseKeyOrphan: 0,
    mismatches: [],
    orphanSamples: [],
    choicesByKind: {},
    optionsTotal: 0, optionsWithKey: 0,
    perKind: {},
  };

  for (const f of files) {
    let doc;
    try { doc = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { continue; }
    if ((doc.floors || []).length < minFloors) continue;

    stat.files++;
    for (const c of doc.choices || []) {
      stat.choices++;
      const kind = c.kind || 'unknown';
      stat.choicesByKind[kind] = (stat.choicesByKind[kind] || 0) + 1;
      (stat.perKind[kind] ||= { n: 0, picked: 0, exact: 0, none: 0, multi: 0, hasCk: 0, ckFix: 0 }).n++;

      const opts = c.options || [];
      stat.optionsTotal += opts.length;
      stat.optionsWithKey += opts.filter((o) => o.key != null).length;

      if (c.picked != null) {
        const st = stat.perKind[kind];
        st.picked++;
        const vp0 = opts.filter((o) => isPicked(c, o));
        if (vp0.length === 1) st.exact++;
        else if (vp0.length === 0) st.none++;
        else st.multi++;
        if (c.chosenKey) {
          st.hasCk++;
          const kp0 = opts.filter((o) => o.key === c.chosenKey);
          if (kp0.length === 1 && (vp0.length !== 1 || vp0[0] !== kp0[0])) st.ckFix++;
        }
      }

      const ck = c.chosenKey;
      if (!ck) continue;
      stat.withChosenKey++;
      stat.withChosenKeyByKind[kind] = (stat.withChosenKeyByKind[kind] || 0) + 1;

      const viewerPicked = opts.filter((o) => isPicked(c, o));
      const keyPicked = opts.filter((o) => byChosenKey(o, ck));

      // chosenKey 不在候选里 → 数据侧问题，单独计
      if (keyPicked.length === 0) {
        stat.choseKeyOrphan++;
        if (stat.orphanSamples.length < 5) {
          stat.orphanSamples.push({ file: path.basename(f), floor: c.floor, kind, ck, viewerCount: viewerPicked.length });
        }
        continue;
      }

      stat.compared++;
      const sameOne =
        viewerPicked.length === 1 && keyPicked.length === 1 && viewerPicked[0] === keyPicked[0];
      if (sameOne) stat.agree++;
      else {
        stat.disagree++;
        stat.mismatches.push({
          file: path.basename(f),
          floor: c.floor,
          kind,
          chosenKey: ck,
          keyPicked: keyPicked.map((o) => o.title ?? o.id ?? '?').join(' / '),
          viewerPicked: viewerPicked.length ? viewerPicked.map((o) => o.title ?? o.id ?? '?').join(' / ') : '（未选中任何项）',
          picked: c.picked ?? null,
        });
      }
    }
  }
  return stat;
}

// ---------- 输出 ----------

function report(stat) {
  const rate = stat.compared ? (stat.agree / stat.compared) * 100 : null;
  const lines = [];
  lines.push(`# chosenKey 一致性量化`);
  lines.push('');
  lines.push(`样本：${stat.files} 局（floors >= 20），${stat.choices} 条抉择，${stat.optionsTotal} 个候选。`);
  lines.push('');
  lines.push(`## 1. chosenKey 覆盖率`);
  lines.push('');
  lines.push(`- 非空 chosenKey：**${stat.withChosenKey}** / ${stat.choices}（${((stat.withChosenKey / stat.choices) * 100).toFixed(1)}%）`);
  lines.push(`- 按 kind：${Object.entries(stat.withChosenKeyByKind).map(([k, v]) => `${k} ${v}`).join(' · ') || '无'}`);
  lines.push(`- 候选带 key：${stat.optionsWithKey} / ${stat.optionsTotal}（${((stat.optionsWithKey / stat.optionsTotal) * 100).toFixed(1)}%）`);
  lines.push('');
  lines.push(`## 2. isPicked() vs chosenKey 一致率（仅 chosenKey 非空且 key 能命中候选）`);
  lines.push('');
  lines.push(`- 可比对：**${stat.compared}** 条`);
  lines.push(`- 一致：${stat.agree}　不一致：${stat.disagree}　chosenKey 不在候选里：${stat.choseKeyOrphan}`);
  lines.push(`- **一致率：${rate === null ? 'N/A（无可比对样本）' : rate.toFixed(1) + '%'}**`);
  lines.push('');
  lines.push(`## 3. viewer 当前的实际命中率（只看有 picked 的）`);
  lines.push('');
  lines.push('| kind | 条数 | 有 picked | 命中 1 项 | 未命中 | 有 chosenKey | 改用 chosenKey 可纠正 |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|');
  const tot = { n: 0, picked: 0, exact: 0, none: 0, multi: 0, hasCk: 0, ckFix: 0 };
  for (const [k, v] of Object.entries(stat.perKind).sort((a, b) => b[1].n - a[1].n)) {
    const pct = v.picked ? ((v.exact / v.picked) * 100).toFixed(0) + '%' : '—';
    lines.push('| `' + k + '` | ' + v.n + ' | ' + v.picked + ' | ' + v.exact + '（' + pct + '） | ' + v.none + ' | ' + v.hasCk + ' | **' + v.ckFix + '** |');
    for (const key of Object.keys(tot)) tot[key] += v[key];
  }
  const pctAll = tot.picked ? ((tot.exact / tot.picked) * 100).toFixed(1) + '%' : '—';
  lines.push(`| **合计** | **${tot.n}** | **${tot.picked}** | **${tot.exact}（${pctAll}）** | **${tot.none}** | ${tot.hasCk} | **${tot.ckFix}** |`);
  lines.push('');
  lines.push('→ 若 viewer 改用 `chosenKey` 优先，命中数 ' + tot.exact + ' → **' + (tot.exact + tot.ckFix) + '**（' + (tot.picked ? (((tot.exact + tot.ckFix) / tot.picked) * 100).toFixed(1) + '%' : '—') + '），仍有 **' + (tot.picked - tot.exact - tot.ckFix) + '** 条无信号源。');
  lines.push('');
  lines.push(`## 4. 不一致明细`);
  lines.push('');
  if (stat.mismatches.length === 0) {
    lines.push('无。');
  } else {
    lines.push('| 文件 | 层 | kind | chosenKey | chosenKey 指向 | isPicked 指向 | picked |');
    lines.push('|---|---|---|---|---|---|---|');
    for (const m of stat.mismatches) {
      lines.push(`| ${m.file} | ${m.floor} | ${m.kind} | \`${m.chosenKey}\` | ${m.keyPicked} | ${m.viewerPicked} | ${m.picked ?? 'null'} |`);
    }
  }
  lines.push('');
  if (stat.orphanSamples.length) {
    lines.push(`### chosenKey 不在候选里的样例`);
    lines.push('');
    lines.push('| 文件 | 层 | kind | chosenKey | isPicked 命中数 |');
    lines.push('|---|---|---|---|---|');
    for (const o of stat.orphanSamples) {
      lines.push(`| ${o.file} | ${o.floor} | ${o.kind} | \`${o.ck}\` | ${o.viewerCount} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

// ---------- CLI ----------

const argv = process.argv.slice(2);
const targets = argv.filter((a) => !a.startsWith('--'));
if (targets.length === 0) {
  console.error('用法：node tools/analyze-chosenkey.mjs [--markdown] <runs 目录>');
  process.exitCode = 2;
} else {
  const files = loadRuns(targets);
  if (files.length === 0) {
    console.error(`没找到 json：${targets.join(', ')}`);
    process.exitCode = 2;
  } else {
    const stat = analyze(files);
    if (argv.includes('--markdown')) console.log(report(stat));
    else console.log(JSON.stringify(stat, null, 2));
  }
}
