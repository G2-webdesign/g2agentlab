# G2 Agent Lab

AIエージェント運用の実践レシピ（主軸a）と、学生の作業環境の実測ベンチ（並走b）を、
出典付きで集めるデータベース。エージェントが下書き・更新を行い、人間がPRをマージして公開する。

- サイト名: G2 Agent Lab
- ドメイン: g2agentlab.dev（取得手続き中）
- スタック: Astro（静的生成）＋ TypeScript、Markdown/MDX
- ホスティング: Cloudflare Pages（後工程）
- CI: GitHub Actions（後工程。検査スクリプトはローカル実行可能）

## 公開フロー

1. エージェントがブランチを切り、コンテンツ・データを更新する。
2. `npm run build` と `npm run preflight` を通す。
3. PR を作成する。**マージは人間が行う。**
4. 人間のマージ後に Cloudflare Pages へデプロイ（後工程）。
5. デプロイ後、`docs/ledger.md` の計測台帳を週次で更新する。

原則:
- 完全自動公開はしない。
- 価格は人間が公式ページで確認した値、スペックは実測値のみ。LLMに数値を書かせない。
- 未計測・未確認は「未計測」「未確認」とそのまま表記する。

## 開発

```bash
npm install
npm run dev        # ローカル開発サーバ
npm run build      # 静的ビルド（dist/）
npm run preview    # ビルド成果物のプレビュー
```

## 検査

```bash
npm run check-pricing   # 公式ページを取得し、ハッシュ差分を検知（失敗しても異常終了しない）
npm run build           # 先にビルド
npm run preflight       # ビルド後の dist/ を公開前検査
npm run check           # build + preflight をまとめて実行
```

`preflight` は次を検査する（リンク死活は後工程）:
- アフィリエイトリンク（主要ASP/Amazon、未知ホストでも `tag=` や `a8` などASPらしい特徴）を検出する。
- 検出したリンクに `rel="sponsored nofollow"` があるか。
- 検出したリンクを含むページに `data-pr-disclosure`（最初の見出しより前、PR/広告/アフィリエイトの文言入り）があるか。frontmatter の `affiliate` 値には依存しない。
- 価格を表示するページ（`/pricing/` とトップの要約）に、`data-pricing-updated` マーカー内の取得日時があるか。`未取得` だけでは通さない。
- `src/data/pricing.json` の各サービスに出典URLと確認日フィールドがあり、`price != null` のプランに `confirmedDate`（YYYY-MM-DD）があるか。

## ディレクトリ

```
src/
  content.config.ts        # コンテンツコレクション定義（recipes / bench）
  content/recipes/         # レシピ（Markdown / MDX）
  content/bench/           # 実測ベンチ（Markdown / MDX）
  data/pricing.json        # 料金トラッカー（人間が確認して更新する値）
  data/pricing-checks.json # check-pricing の取得結果（自動生成）
  layouts/BaseLayout.astro
  pages/                   # /, /recipes, /bench, /pricing, /about, /disclosure
scripts/
  check-pricing.mjs        # 公式ページ取得＋ハッシュ差分
  preflight.mjs            # 公開前検査
docs/ledger.md             # 週次計測台帳
```

## コンテンツの追加

- レシピは `src/content/recipes/` に Markdown を追加。frontmatter の必須項目は
  `src/content.config.ts` を参照（目的・構成・設定・実測コスト・所要時間・失敗と復旧・出典・採点・確認日 など）。
- ベンチは `src/content/bench/` に追加。実測値は `{name, value, unit, method}` の配列で書く。
- 未計測の項目は `measuredCost: 未計測`、ベンチの `value: 計測予定` のように明示する。

## 料金トラッカーの更新

`src/data/pricing.json` の数値は**人間が公式ページを確認して**更新する。`check-pricing` は
ハッシュ差分の検知と巡回日時の記録のみを行い、数値を生成しない。取得に失敗した場合は
「届かなかった」と記録し、異常終了しない。プロバイダごとに `lastSuccessAt`（最後に取得成功した日時）を
保持し、全件失敗のときは `generatedAt` を前回の値のまま残す。

## アフィリエイト

- 実リンクはまだ掲載しない。プレースホルダのホストは `affiliate.example.com`。
- 広告を含む記事は冒頭にPR表記、リンク近くにも広告表示を置く。
- アフィリエイトリンクには `rel="sponsored nofollow noopener"` を付ける。
- 表記の定型文は `/disclosure`、方針は `/about` に置く。
