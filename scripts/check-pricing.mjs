#!/usr/bin/env node
// 公式ページを取得し、本文ハッシュの差分を検知する。
// 設計方針:
//  - 取得に失敗しても非ゼロ終了しない（「届かなかった」と記録するだけ）。
//  - 表示する数値は src/data/pricing.json の値だけ。ここで数値を生成しない。
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PRICING = join(root, 'src/data/pricing.json');
const CHECKS = join(root, 'src/data/pricing-checks.json');
const TIMEOUT_MS = 15000;

async function loadJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return fallback;
  }
}

async function fetchWithTimeout(url, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'user-agent': 'g2agentlab-pricing-check/0.1 (+https://g2agentlab.dev)',
        accept: 'text/html,application/xhtml+xml',
      },
    });
    const body = await res.text();
    return { ok: res.ok, status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

const pricing = await loadJson(PRICING, null);
if (!pricing || !Array.isArray(pricing.providers)) {
  console.error('pricing.json が読めません:', PRICING);
  process.exit(1);
}

const prev = await loadJson(CHECKS, { generatedAt: null, results: [] });
const prevByUrl = new Map(
  (Array.isArray(prev.results) ? prev.results : []).map((r) => [r.url, r])
);

const checkedAt = new Date().toISOString();
const results = [];
const lines = [];
let successCount = 0;

for (const provider of pricing.providers) {
  const url = provider.sourceUrl;
  const before = prevByUrl.get(url);
  // 前回の最後に取得成功した日時を引き継ぐ（全件失敗でも「今」に見せない）。
  const previousSuccess =
    before?.lastSuccessAt ??
    (before && before.status !== '届かなかった' ? before.checkedAt : null) ??
    null;
  const entry = {
    provider: provider.id,
    name: provider.name,
    url,
    checkedAt,
    status: '届かなかった',
    httpStatus: null,
    hash: before?.hash ?? null,
    lastSuccessAt: previousSuccess,
  };

  try {
    const res = await fetchWithTimeout(url, TIMEOUT_MS);
    entry.httpStatus = res.status;
    if (res.ok) {
      const hash = createHash('sha256').update(res.body).digest('hex');
      entry.hash = hash;
      entry.lastSuccessAt = checkedAt;
      successCount += 1;
      if (!before || !before.hash) entry.status = '初回取得';
      else if (before.hash !== hash) entry.status = '変化あり';
      else entry.status = '変化なし';
    }
  } catch (error) {
    entry.error = error?.name || String(error);
  }

  results.push(entry);

  // JSON の値だけを表示する。ここで数値を作らない。
  lines.push(`- ${provider.name} [${entry.status}] ${url}`);
  for (const plan of provider.plans || []) {
    const price = plan.price == null ? '未確認' : plan.price;
    const limit = plan.limit == null ? '未確認' : plan.limit;
    lines.push(`    ${plan.name}: 価格=${price} / 上限=${limit}`);
  }
}

// 全件失敗のときは前回の取得日時を残し、成功した日時だけを新しい generatedAt にする。
const generatedAt = successCount > 0 ? checkedAt : prev.generatedAt ?? null;

await writeFile(
  CHECKS,
  JSON.stringify({ generatedAt, results }, null, 2) + '\n',
  'utf8'
);

const changed = results.filter((r) => r.status === '変化あり').length;
const unreachable = results.filter((r) => r.status === '届かなかった').length;

console.log('料金トラッカー取得チェック');
console.log('巡回日時:', generatedAt ?? '未取得');
console.log('※ 表示する数値は src/data/pricing.json の値のみ（未確認は「未確認」）。');
console.log('');
console.log(lines.join('\n'));
console.log('');
console.log(
  `結果: ${changed} 件変化 / ${unreachable} 件届かず / 全 ${results.length} 件（失敗しても異常終了しない）`
);
process.exit(0);
