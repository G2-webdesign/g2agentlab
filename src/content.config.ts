import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const sourceSchema = z.object({
  label: z.string(),
  url: z.string().url(),
});

const scoreSchema = z.object({
  reproducibility: z.number().int().min(1).max(5),
  cost: z.number().int().min(1).max(5),
  safety: z.number().int().min(1).max(5),
});

const recipes = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/recipes' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    // 目的
    purpose: z.string(),
    // 構成: 使用ツール配列
    stack: z.array(z.string()),
    // 設定の要点
    settings: z.string(),
    // 実測コスト（未計測なら「未計測」と明記する）
    measuredCost: z.string(),
    // 所要時間
    duration: z.string(),
    // 失敗と復旧
    failureRecovery: z.string(),
    // 出典
    sources: z.array(sourceSchema).min(1),
    // 採点: reproducibility / cost / safety 各 1-5
    score: scoreSchema,
    // 動作確認日 (YYYY-MM-DD)。実測前の暫定レシピは「未確認」を許容する。
    verifiedDate: z.string().regex(/^(\d{4}-\d{2}-\d{2}|未確認)$/),
    tags: z.array(z.string()).default([]),
    // アフィリエイトを含む記事か（既定 false）
    affiliate: z.boolean().default(false),
  }),
});

const bench = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/bench' }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    product: z.string(),
    // 実測値の項目 {name, value, unit, method}
    measured: z
      .array(
        z.object({
          name: z.string(),
          value: z.string(),
          unit: z.string().default(''),
          method: z.string(),
        })
      )
      .min(1),
    sources: z.array(sourceSchema).min(1),
    verifiedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    affiliate: z.boolean().default(false),
  }),
});

export const collections = { recipes, bench };
