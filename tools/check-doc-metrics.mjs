#!/usr/bin/env node
/**
 * tools/check-doc-metrics.mjs — 文档里的"命中率 X%"必须紧跟 `（R2-moment=N）`。
 *
 * 为什么：命中率会被"候选越攒越多"抬高（relic 100% 就是这么来的）。
 * 一个能自己变好看的指标，必须配一个反向指标；否则引用它就是在给结论化妆。
 * 光写进规范没用——人总会忘记，所以做成门。
 *
 * 例外：明确标注为历史/作废的行（含"已作废""历史注记""旧口径"）不要求跟反向指标，
 * 因为它们本就不该被当结论引用。
 *
 * 用法：
 *   node tools/check-doc-metrics.mjs
 *   node tools/check-doc-metrics.mjs --json
 *   node tools/check-doc-metrics.mjs --selftest   # 注入违规，必须报红
 *
 * 退出码：0 通过；1 有违规；2 输入错误。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');

const TARGETS = [
  'README.md',
  'docs/SPEC.md',
  'docs/STATUS.md',
  'docs/DATA-AUDIT.md',
  'docs/CARD-BUDGET.md',
  'docs/HOOKS.md',
  'docs/PROBE-GAPS.md',
  'docs/DECISION-MODEL.md',
  'docs/SNAPSHOT-SCHEMA.md',
  'docs/BH-REVIEW-GUIDE.md',
  'tools/README.md',
];

const HISTORY = /已作废|历史注记|旧口径|仅历史/;
const METRIC = /命中率[^\n]{0,40}?\d+(\.\d+)?\s*%/;
// 可回答率（SPEC R4）同样会自己变好看：并上更多候选就能抬。必须带两个反向数。
const ANSWERABLE = /可回答率[^\n]{0,40}?\d+(\.\d+)?\s*%/;
const ANSWERABLE_PAIRED = /R2-moment\s*=\s*\d+[\s\S]{0,40}R1-dedup\s*=\s*\d+/;
const PAIRED = /[（(]\s*R2-moment\s*=/;

/** 返回违规行：{file, line, text} */
export function scan(files, read = (p) => fs.readFileSync(p, 'utf8')) {
  const bad = [];
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    const lines = read(f).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (HISTORY.test(line)) continue;
      if (METRIC.test(line) && !PAIRED.test(line)) {
        bad.push({ file: path.relative(ROOT, f).replace(/\\/g, '/'), line: i + 1, kind: '命中率', text: line.trim().slice(0, 120) });
        continue;
      }
      if (ANSWERABLE.test(line) && !ANSWERABLE_PAIRED.test(line)) {
        bad.push({ file: path.relative(ROOT, f).replace(/\\/g, '/'), line: i + 1, kind: '可回答率', text: line.trim().slice(0, 120) });
      }
    }
  }
  return bad;
}

function selftest() {
  const cases = [];
  const chk = (name, pass) => cases.push([name, !!pass]);

  // 用真实临时文件：scan 会检查文件存在，纯内存 mock 会被跳过（第一版就栽在这）
  const dir = path.join(process.env.TEMP || process.env.TMPDIR || '/tmp', 'bh-doc-metrics');
  fs.mkdirSync(dir, { recursive: true });
  const fake = {
    'ok.md': '命中率 77.0%（R2-moment=8）',
    'bad.md': '命中率 77.0%',
    'history.md': '命中率 52.0% —— 已作废，仅历史注记',
    'halfwidth.md': '命中率 64.6% (R2-moment=8)',
    'no-percent.md': '命中率看起来不错',
    'answerable-ok.md': '可回答率 49.5%（R2-moment=6，R1-dedup=24）',
    'answerable-bad.md': '可回答率 49.5%',
  };
  const files = Object.keys(fake).map((n) => {
    const f = path.join(dir, n);
    fs.writeFileSync(f, fake[n]);
    return f;
  });
  const bad = scan(files);

  chk('带 R2-moment 的通过', !bad.some((b) => b.file.endsWith('ok.md')));
  chk('不带 R2-moment 的报红（注入违规）', bad.some((b) => b.file.endsWith('bad.md')));
  chk('历史/作废行豁免', !bad.some((b) => b.file.endsWith('history.md')));
  chk('半角括号也认', !bad.some((b) => b.file.endsWith('halfwidth.md')));
  chk('没有百分比的"命中率"不算', !bad.some((b) => b.file.endsWith('no-percent.md')));
  chk('可回答率带两个反向数才通过', !bad.some((b) => b.file.endsWith('answerable-ok.md')));
  chk('可回答率缺反向数要报红（注入违规）', bad.some((b) => b.file.endsWith('answerable-bad.md')));

  let fail = 0;
  for (const [n, ok] of cases) { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}`); }
  console.log(`\n${cases.length - fail}/${cases.length} 通过`);
  return fail === 0;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--selftest')) { process.exitCode = selftest() ? 0 : 1; return; }

  const files = TARGETS.map((t) => path.join(ROOT, t));
  const bad = scan(files);

  if (argv.includes('--json')) {
    console.log(JSON.stringify({ violations: bad, checked: TARGETS.length }, null, 2));
  } else if (bad.length === 0) {
    console.log(`✅ ${TARGETS.length} 个文档里，"命中率 X%" 全部紧跟 R2-moment`);
  } else {
    console.log(`❌ ${bad.length} 处命中率缺反向指标：`);
    for (const b of bad) console.log(`   ${b.file}:${b.line}  ${b.text}`);
    console.log('\n修法：在百分比后加 （R2-moment=N），或标注"已作废/历史注记"。');
  }
  process.exitCode = bad.length ? 1 : 0;
}

main();
