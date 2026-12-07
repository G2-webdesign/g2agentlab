#!/usr/bin/env node
// 公開前検査（ビルド後の dist を検査する）。
//  - アフィリエイトリンク（主要ASP/Amazon + 未知ホストのASP的特徴）を検出する
//  - 検出したリンクに rel="sponsored nofollow" があるか
//  - 検出したリンクを含むページにPR表記（冒頭・文言あり）があるか
//  - 価格表示に取得日時があるか（マーカー要素の中だけを見る）
//  - pricing.json の price と confirmedDate が結び付いているか
// リンク死活は今回の対象外（後工程）。
import { readFile, readdir, access } from 'node:fs/promises';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(root, 'dist');
const PRICING = join(root, 'src/data/pricing.json');
const SITE_HOST = 'g2agentlab.dev';

// 既知のアフィリエイト用ホスト（サブドメインも一致させる）。
// Amazon 本体は tag= が付いている場合だけアフィリエイトとみなす。
const SHORT_AMAZON_HOST = /^amzn\.(to|asia|eu)$/i;
const AMAZON_HOST = /(^|\.)amazon\.(co\.jp|com|co\.uk|de|fr|it|es|ca|com\.au|in|sg)$/i;
const KNOWN_AFFILIATE_HOSTS = [
  /(^|\.)a8\.net$/i,
  /(^|\.)moshimo\.com$/i,
  /(^|\.)valuecommerce\.com$/i,
  /(^|\.)afl\.rakuten\.co\.jp$/i,
  /(^|\.)linksynergy\.com$/i,
  /(^|\.)rakutenadvertising\.com$/i,
  /(^|\.)accesstrade\.net$/i,
  /(^|\.)afi-b\.com$/i,
  /(^|\.)rentracks\.jp$/i,
];

// 未知の外部ホストでも ASP らしい特徴があればアフィリエイト扱いにする。
// allowlist 方式にはしない（リスト漏れを FAIL 側に倒す）。
const ASP_QUERY_KEYS = new Set(['tag', 'a8mat', 'a8', 'aid', 'a_id', 'pid', 'scid', 'aff']);
const ASP_HOST_SEGMENT = /(^|[.-])(a8|affiliate|aff|asp)([.-]|$)/i;
const ASP_PATH_SEGMENT = /(^|\/)(affiliate|aff|asp)(\/|$)/i;

const failures = [];

function pass(label, detail = '') {
  console.log(`[PASS] ${label}${detail ? `: ${detail}` : ''}`);
}
function fail(label, detail = '') {
  console.log(`[FAIL] ${label}${detail ? `: ${detail}` : ''}`);
  failures.push(`${label}${detail ? ` (${detail})` : ''}`);
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function listHtml(dir) {
  const out = [];
  async function walk(current) {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith('.html')) out.push(full);
    }
  }
  await walk(dir);
  return out;
}

// HTML 文字参照を戻す。ビルド後の HTML では属性値の & が
// &amp;（Astro テンプレート経由）や &#x26;（Markdown 経由）になるため、
// URL 解析の前に & へ戻さないと tag= などの2番目以降の引数を見逃す。
function decodeEntities(value) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (whole, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    })
    .replace(/&#(\d+);/g, (whole, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    })
    .replace(/&amp;/gi, '&');
}

function attr(tag, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i');
  const m = tag.match(re);
  return m ? decodeEntities(m[2] ?? m[3] ?? '') : '';
}

function stripTags(html) {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function classifyLink(href) {
  let url;
  try {
    url = new URL(href, `https://${SITE_HOST}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const host = url.hostname.toLowerCase();
  if (host === SITE_HOST || host.endsWith(`.${SITE_HOST}`)) return null;

  const hasTag = url.searchParams.has('tag');

  if (SHORT_AMAZON_HOST.test(host)) {
    return { affiliate: true, reason: `amazon短縮:${host}` };
  }
  if (AMAZON_HOST.test(host)) {
    return hasTag
      ? { affiliate: true, reason: `amazon+tag:${host}` }
      : { affiliate: false, reason: '' };
  }
  for (const pattern of KNOWN_AFFILIATE_HOSTS) {
    if (pattern.test(host)) return { affiliate: true, reason: `ASPホスト:${host}` };
  }

  const aspQuery = [...url.searchParams.keys()].find((key) =>
    ASP_QUERY_KEYS.has(key.toLowerCase())
  );
  if (aspQuery) return { affiliate: true, reason: `ASPパラメータ:${aspQuery}=` };
  if (ASP_HOST_SEGMENT.test(host)) return { affiliate: true, reason: `ASP風ホスト:${host}` };
  if (ASP_PATH_SEGMENT.test(url.pathname)) {
    return { affiliate: true, reason: `ASP風パス:${url.pathname}` };
  }
  return { affiliate: false, reason: '' };
}

function affiliateLinks(html) {
  const links = [];
  const tagRe = /<a\b[^>]*>/gi;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    const tag = m[0];
    const href = attr(tag, 'href');
    if (!href) continue;
    const classified = classifyLink(href);
    if (!classified?.affiliate) continue;
    links.push({ href, rel: attr(tag, 'rel'), reason: classified.reason, index: m.index });
  }
  return links;
}

function findElement(html, attrName) {
  // 属性を持つ要素を、対応する閉じタグまで取り出す。
  const re = new RegExp(
    `<([a-zA-Z][\\w:-]*)\\b[^>]*\\b${attrName}\\b[^>]*>([\\s\\S]*?)<\\/\\1>`,
    'i'
  );
  const m = html.match(re);
  if (!m || m.index === undefined) return null;
  const openTag = m[0].slice(0, m[0].indexOf('>') + 1);
  return { index: m.index, openTag, inner: m[2] };
}

console.log('G2 Agent Lab preflight');
console.log(`dist: ${DIST}`);
console.log('');

if (!(await exists(DIST))) {
  console.error('dist が見つかりません。先に `npm run build` を実行してください。');
  process.exit(1);
}

const htmlFiles = await listHtml(DIST);

// ---- 1. アフィリエイトリンクを含むページのPR表記（M1 + M2） ----
{
  const before = failures.length;
  let targeted = 0;
  for (const file of htmlFiles) {
    const html = await readFile(file, 'utf8');
    const links = affiliateLinks(html);
    if (links.length === 0) continue;
    targeted += 1;
    const rel = relative(DIST, file);
    const disclosure = findElement(html, 'data-pr-disclosure');
    if (!disclosure) {
      fail(
        'PR表記（アフィリエイトリンクを含むページ）',
        `${rel} に data-pr-disclosure 要素がない（検出: ${links[0].href} / ${links[0].reason}）`
      );
      continue;
    }

    const text = stripTags(disclosure.inner);
    // 「PR」は単語として判定する（"product" や "price" に含まれる "pr" で PASS させない）。
    const hasPrText =
      /(?<![A-Za-z])PR(?![A-Za-z])/i.test(text) || /広告|アフィリエイト/.test(text);
    if (!hasPrText) {
      fail(
        'PR表記の文言',
        `${rel} の data-pr-disclosure に「PR」「広告」「アフィリエイト」のいずれもない`
      );
    }

    // PR表記は最初の見出しより前（見出しがあるページ）。
    // 見出しの有無にかかわらず、最初のアフィリエイトリンクより前であること。
    const headingIndex = html.search(/<h[1-6]\b/i);
    if (headingIndex !== -1 && disclosure.index > headingIndex) {
      fail('PR表記（冒頭）', `${rel} のPR表記が最初の見出しより後にある`);
    }
    if (disclosure.index > links[0].index) {
      fail('PR表記（冒頭）', `${rel} のPR表記が最初のアフィリエイトリンクより後にある`);
    }
  }
  if (failures.length === before) {
    pass(
      'PR表記（アフィリエイトリンクを含むページ冒頭）',
      targeted === 0 ? '対象0件（実アフィリエイトリンクなし）' : `${targeted} ページ`
    );
  }
}

// ---- 2. アフィリエイトリンクの rel（M1） ----
{
  const before = failures.length;
  let checked = 0;
  for (const file of htmlFiles) {
    const html = await readFile(file, 'utf8');
    const rel = relative(DIST, file);
    for (const link of affiliateLinks(html)) {
      checked += 1;
      const tokens = link.rel.toLowerCase().split(/\s+/);
      if (!tokens.includes('sponsored') || !tokens.includes('nofollow')) {
        fail(
          'アフィリエイトリンクの rel',
          `${rel} の ${link.href} に rel="sponsored nofollow" がない`
        );
      }
    }
  }
  if (failures.length === before) {
    pass(
      'アフィリエイトリンクの rel="sponsored nofollow"',
      checked === 0 ? '対象0件（実アフィリエイトリンクなし）' : `${checked} リンク`
    );
  }
}

// ---- 3. pricing.json の出典URL・確認日・price と confirmedDate の対応（M3） ----
let pricing = null;
{
  const before = failures.length;
  try {
    pricing = JSON.parse(await readFile(PRICING, 'utf8'));
    let bad = 0;
    for (const provider of pricing.providers ?? []) {
      const hasSource =
        typeof provider.sourceUrl === 'string' && /^https?:\/\//.test(provider.sourceUrl);
      const hasConfirmedField = Object.prototype.hasOwnProperty.call(
        provider,
        'confirmedDate'
      );
      if (!hasSource || !hasConfirmedField) {
        bad += 1;
        fail(
          'pricing.json の構造',
          `${provider.id ?? '(no id)'} に sourceUrl か confirmedDate がない`
        );
      }

      const pricedPlans = (provider.plans ?? []).filter((plan) => plan.price != null);
      if (pricedPlans.length > 0) {
        const confirmed = String(provider.confirmedDate ?? '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(confirmed)) {
          bad += 1;
          fail(
            'pricing.json の価格確認日',
            `${provider.id ?? '(no id)'} に price があるが confirmedDate が YYYY-MM-DD でない（${pricedPlans
              .map((p) => p.name)
              .join(', ')}）`
          );
        }
      }
    }
    if (bad === 0) {
      pass(
        'pricing.json の出典URL・確認日・price対応',
        `${(pricing.providers ?? []).length} サービス`
      );
    }
  } catch (error) {
    fail('pricing.json の構造', `読み込み失敗: ${error.message}`);
  }
}

// ---- 4. 価格を表示するページの取得日時（M3） ----
{
  const before = failures.length;
  const providers = pricing?.providers ?? [];
  const hasDisplayedPrice = providers.some((provider) =>
    (provider.plans ?? []).some((plan) => plan.price != null)
  );

  if (!hasDisplayedPrice) {
    pass('価格表示ページの取得日時', '表示価格なし（必須にしない）');
  } else {
    const targets = [
      ['/pricing/', join(DIST, 'pricing', 'index.html')],
      ['/', join(DIST, 'index.html')],
    ];
    for (const [label, path] of targets) {
      if (!(await exists(path))) {
        fail('価格表示ページの取得日時', `${label} が生成されていない`);
        continue;
      }
      const html = await readFile(path, 'utf8');
      const marker = findElement(html, 'data-pricing-updated');
      if (!marker) {
        fail('価格表示ページの取得日時', `${label} に data-pricing-updated 要素がない`);
        continue;
      }
      const attrValue = attr(marker.openTag, 'data-pricing-updated').trim();
      const text = stripTags(marker.inner);
      const combined = `${attrValue} ${text}`;
      const hasDate = /\d{4}-\d{2}-\d{2}/.test(combined);
      // 「未取得」という文字列だけでは PASS させない。date 属性が none/空でも FAIL。
      if (!hasDate || attrValue === '' || attrValue.toLowerCase() === 'none') {
        fail(
          '価格表示ページの取得日時',
          `${label} に表示価格があるが generatedAt が未取得（marker="${attrValue}"）`
        );
      }
    }
    if (failures.length === before) {
      pass('価格表示ページの取得日時', '表示価格あり・両ページに日時あり');
    }
  }
}

console.log('');
if (failures.length > 0) {
  console.log(`結果: FAIL（${failures.length} 件）`);
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
} else {
  console.log('結果: PASS（全検査）');
  process.exit(0);
}
