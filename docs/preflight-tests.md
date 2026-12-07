# preflight 否定的テスト記録

対象: `scripts/preflight.mjs`
実施日: 2026-12-07
実行環境: `~/workspace/affiliate-agent/site/g2agentlab`

## 手順

1. `src/data/pricing.json` と `src/data/pricing-checks.json` を `/var/tmp/g2preflight-backup/` に退避する。
2. 違反サンプルを一時的に `src/content/recipes/__neg-*.md` として置く、または pricing データを一時変更する。
3. `npm run check`（`astro build && node scripts/preflight.mjs`）を実行し、終了コードと `[FAIL]` 行を確認する。
4. 一時ファイルを削除し、pricing データを退避ファイルから戻す。
5. 最後に `npm run check` を再実行し、PASS に戻ることを確認する。

## 結果

### 基準状態

`npm run check` → exit 0、`結果: PASS（全検査）`。

### ケースA: アフィリエイトリンクあり + PR表記なし（M2）

- サンプル: `affiliate: false`、本文に `https://amzn.to/negtest1` のリンク（rel は正常）。
- 期待: PR表記なしで FAIL。
- 実際: exit 1。

```
[FAIL] PR表記（アフィリエイトリンクを含むページ）: recipes/__neg-no-pr/index.html に data-pr-disclosure 要素がない（検出: https://amzn.to/negtest1 / amazon短縮:amzn.to）
[PASS] アフィリエイトリンクの rel="sponsored nofollow": 1 リンク
結果: FAIL（1 件）
```

frontmatter の `affiliate: false` でも、実リンクを検出して PR表記を必須にできている。

### ケースB: アフィリエイトリンクの rel 欠落（M1）

- サンプル: `affiliate: true`、本文に `https://amzn.to/negtest2` のリンク（rel なし）。
- 期待: rel 検査で FAIL。
- 実際: exit 1。

```
[PASS] PR表記（アフィリエイトリンクを含むページ冒頭）: 1 ページ
[FAIL] アフィリエイトリンクの rel: recipes/__neg-no-pr/index.html の https://amzn.to/negtest2 に rel="sponsored nofollow" がない
結果: FAIL（1 件）
```

### ケースC: 未知ホスト + `tag=` パラメータ（M1）

- サンプル: `affiliate: false`、本文に `https://example.com/item?tag=negtest5` のリンク（rel は正常）。
- 期待: allowlist 外でも ASP 的特徴で検出し、PR表記なしで FAIL。
- 実際: exit 1。

```
[FAIL] PR表記（アフィリエイトリンクを含むページ）: recipes/__neg-unknown-tag/index.html に data-pr-disclosure 要素がない（検出: https://example.com/item?tag=negtest5 / ASPパラメータ:tag=）
[PASS] アフィリエイトリンクの rel="sponsored nofollow": 1 リンク
結果: FAIL（1 件）
```

### ケースD: PR表記が空要素（M2）

- サンプル: `affiliate: false`、本文に `<p data-pr-disclosure></p>` と `https://amzn.to/negtest6` のリンク。
- 期待: 文言なし・見出しより後で FAIL。
- 実際: exit 1。

```
[FAIL] PR表記の文言: recipes/__neg-empty-pr/index.html の data-pr-disclosure に「PR」「広告」「アフィリエイト」のいずれもない
[FAIL] PR表記（冒頭）: recipes/__neg-empty-pr/index.html のPR表記が最初の見出しより後にある
結果: FAIL（2 件）
```

### ケースE: 表示価格あり + `confirmedDate` なし（M3）

- サンプル: `pricing.json` の Claude の先頭プランに `price: "¥1,000"` を入れ、`confirmedDate: null` のまま。
- 期待: 価格確認日の検査で FAIL。
- 実際: exit 1。

```
[FAIL] pricing.json の価格確認日: claude に price があるが confirmedDate が YYYY-MM-DD でない（Free（確認候補））
[PASS] 価格表示ページの取得日時: 表示価格あり・両ページに日時あり
結果: FAIL（1 件）
```

### ケースF: 表示価格あり + `generatedAt: null`（M3）

- サンプル: ケースE の price に加えて `confirmedDate: "2026-12-07"`、`pricing-checks.json` の `generatedAt` を `null` に変更。
- 期待: `/pricing/` とトップの両方で FAIL（「未取得」で PASS しない）。
- 実際: exit 1。

```
[FAIL] 価格表示ページの取得日時: /pricing/ に表示価格があるが generatedAt が未取得（marker="none"）
[FAIL] 価格表示ページの取得日時: / に表示価格があるが generatedAt が未取得（marker="none"）
結果: FAIL（2 件）
```

## 復帰確認

一時ファイルを削除し、`pricing.json` / `pricing-checks.json` を退避ファイルから復元した後:

```
[PASS] PR表記（アフィリエイトリンクを含むページ冒頭）: 対象0件（実アフィリエイトリンクなし）
[PASS] アフィリエイトリンクの rel="sponsored nofollow": 対象0件（実アフィリエイトリンクなし）
[PASS] pricing.json の出典URL・確認日・price対応: 4 サービス
[PASS] 価格表示ページの取得日時: 表示価格なし（必須にしない）
結果: PASS（全検査）
```

---

## 再レビュー R1・R2・推奨b の追加否定的テスト（2026-12-07）

対象: `scripts/preflight.mjs`（再レビュー R1/R2/推奨b の修正後）
実施場所: `~/workspace/affiliate-agent/site/g2agentlab`

### R1: 文字参照でエンコードされた href（`tag=` が2番目の引数）

リンク: `https://www.amazon.co.jp/dp/B0EXAMPLE?linkCode=ll1&tag=example-22&linkId=abc`（PR表記なし・relなし）。
ビルド後の href は経路ごとに次の文字参照になるため、それぞれを別ページで確認した。

| 経路 | dist 上の href | 期待 | 実際 |
|---|---|---|---|
| Markdown 本文（通常リンク） | `...ll1&amp;tag=example-22&amp;linkId=abc` | FAIL | FAIL |
| Markdown 本文（生HTML `&#x26;`） | `...ll1&#x26;tag=example-22&#x26;linkId=abc` | FAIL | FAIL |
| Markdown 本文（生HTML `&#38;`） | `...ll1&#38;tag=example-22&#38;linkId=abc` | FAIL | FAIL |
| Astro テンプレート `href={url}` | `...ll1&amp;tag=example-22&amp;linkId=abc` | FAIL | FAIL |

主な出力:

```
[FAIL] PR表記（アフィリエイトリンクを含むページ）: recipes/__neg-md-entity/index.html に data-pr-disclosure 要素がない（検出: https://www.amazon.co.jp/dp/B0EXAMPLE?linkCode=ll1&tag=example-22&linkId=abc / amazon+tag:www.amazon.co.jp）
[FAIL] PR表記（アフィリエイトリンクを含むページ）: recipes/__neg-md-numeric/index.html に data-pr-disclosure 要素がない（検出: ... / amazon+tag:www.amazon.co.jp）
[FAIL] PR表記（アフィリエイトリンクを含むページ）: recipes/__neg-md-decimal/index.html に data-pr-disclosure 要素がない（検出: ... / amazon+tag:www.amazon.co.jp）
[FAIL] PR表記（アフィリエイトリンクを含むページ）: neg-astro-entity/index.html に data-pr-disclosure 要素がない（検出: ... / amazon+tag:www.amazon.co.jp）
[FAIL] アフィリエイトリンクの rel: 上記4ページの該当リンクに rel="sponsored nofollow" がない
結果: FAIL（10 件）
```

修正前は `&amp;` だとキーが `amp;tag` になり、`&#x26;` だと `#` 以降がフラグメント扱いになり、いずれも未検出だった。修正後は `attr()` が `&amp;` / `&#38;` / `&#x26;`（および一般の `&#NN;` / `&#xNN;`）を `&` に戻してから URL を解析するため、`tag` を2番目以降に置いても検出できている。

### R2: 見出しのないページの位置検査

- サンプル: 見出し（h1〜h6）なし。`https://amzn.to/neg-r2`（rel は正常）を先に置き、`data-pr-disclosure`（「【PR】広告」）をリンクの後に置いた。
- 期待: PR表記が最初のアフィリエイトリンクより後なので FAIL。
- 実際: exit 1。

```
[FAIL] PR表記（冒頭）: neg-noheading/index.html のPR表記が最初のアフィリエイトリンクより後にある
```

見出しがあるページにも同じ「PR表記 < 最初のアフィリエイトリンク」条件を追加した（見出し位置の検査は従来どおり併用）。

### 推奨b: PR文言の単語境界

- サンプル: 見出し前に `<p data-pr-disclosure>product price only</p>`、その後に `https://amzn.to/neg-b`（rel は正常）。
- 期待: "product" / "price" 内の "pr" では PASS せず、文言検査で FAIL。
- 実際: exit 1（PR文言のみ FAIL。位置検査は通過）。

```
[FAIL] PR表記の文言: neg-pr-word/index.html の data-pr-disclosure に「PR」「広告」「アフィリエイト」のいずれもない
```

判定は `(?<![A-Za-z])PR(?![A-Za-z])`（大小無視）または「広告」「アフィリエイト」の明示パターンに変更した。

### 誤検知しないことの確認（PASS 側）

- サンプル: 見出しあり、`https://www.amazon.co.jp/dp/B0EXAMPLE`（`tag` なし）と `https://developer.mozilla.org/` の2リンク、PR表記なし。
- 期待: どちらもアフィリエイト扱いせず PASS。
- 実際: exit 0。

```
[PASS] PR表記（アフィリエイトリンクを含むページ冒頭）: 対象0件（実アフィリエイトリンクなし）
[PASS] アフィリエイトリンクの rel="sponsored nofollow": 対象0件（実アフィリエイトリンクなし）
結果: PASS（全検査）
```

### 後片付けと復帰確認

一時ファイル（`src/content/recipes/__neg-*.md`、`src/pages/neg-*.astro`）をすべて削除し、再度 `npm run check` を実行した。

```
[PASS] PR表記（アフィリエイトリンクを含むページ冒頭）: 対象0件（実アフィリエイトリンクなし）
[PASS] アフィリエイトリンクの rel="sponsored nofollow": 対象0件（実アフィリエイトリンクなし）
[PASS] pricing.json の出典URL・確認日・price対応: 4 サービス
[PASS] 価格表示ページの取得日時: 表示価格なし（必須にしない）
結果: PASS（全検査）
```
