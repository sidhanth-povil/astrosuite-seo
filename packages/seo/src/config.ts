import { z } from 'astro/zod';
import { isIndexable, type ContentSignal, type Env } from './robots';

const path = z.string().startsWith('/', { message: 'Paths must start with /' });

const siteSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  /** Default social share image, absolute URL or path from the site root. */
  image: z.string().optional(),
  locale: z.string().default('en'),
  /** `%s` is replaced with the page title. Default: `%s | <name>`. */
  titleTemplate: z.string().includes('%s', { message: 'titleTemplate must contain %s' }).optional(),
  twitter: z.string().optional(),
});

const off = z.literal(false);
/** `false` turns a feature off; leaving it out means on with defaults. Works with zod 3 (Astro 5) and zod 4. */
const feature = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((v) => v ?? {}, z.union([off, schema]));

export const optionsSchema = z.object({
  site: z.preprocess((v) => v ?? {}, siteSchema),
  /** Force indexing on or off. Default: off on host preview builds, on otherwise. */
  indexable: z.boolean().optional(),
  robots: feature(
    z.object({
      disallow: z.array(path).default([]),
      sitemap: z.string().default('sitemap-index.xml'),
      contentSignal: z.object({ search: z.boolean(), aiInput: z.boolean(), aiTrain: z.boolean() }).partial().strict().optional(),
      blockAiTraining: z.boolean().default(false),
    }),
  ),
  /** Options passed through to @astrojs/sitemap. */
  sitemap: feature(z.record(z.string(), z.unknown())),
  llms: feature(z.object({ exclude: z.array(path).default([]), full: z.boolean().default(true) })),
  linkCheck: feature(z.object({ failOnBroken: z.boolean().default(false), ignore: z.array(z.string()).default([]) })),
  audit: feature(
    z.object({
      failOnError: z.boolean().default(false),
      minWords: z.union([z.number().int().positive(), off]).default(150),
    }),
  ),
  /** Off unless set: there is no sensible default list of old URLs. */
  migration: z
    .union([off, z.object({ urls: z.union([z.array(z.string()), z.string().min(1)]), failOnMissing: z.boolean().default(false) })])
    .default(false),
});

/** Options for the astrosuite-seo integration. Every feature is on by default; pass `false` to turn one off. */
export interface SeoOptions {
  site?: {
    /** Default: the hostname of `site` in astro.config. */
    name?: string;
    description?: string;
    /** Default social share image, absolute URL or path from the site root. */
    image?: string;
    /** Default: `en`. */
    locale?: string;
    /** `%s` is replaced with the page title. Default: `%s | <name>`. */
    titleTemplate?: string;
    /** Twitter/X handle, e.g. `@astrodotbuild`. */
    twitter?: string;
  };
  /** Force indexing on or off. Default: off on Cloudflare Pages, Vercel and Netlify preview builds, on otherwise. */
  indexable?: boolean;
  /**
   * `contentSignal` adds a contentsignals.org `Content-Signal` line, e.g. `{ search: true, aiTrain: false }`.
   * `blockAiTraining` disallows training-only AI crawlers (default `false`); search and answer bots stay allowed.
   */
  robots?: false | { disallow?: string[]; sitemap?: string; contentSignal?: ContentSignal; blockAiTraining?: boolean };
  /** Options passed through to @astrojs/sitemap. */
  sitemap?: false | Record<string, unknown>;
  /** `full`: also write llms-full.txt with the text of every listed page (default `true`). */
  llms?: false | { exclude?: string[]; full?: boolean };
  linkCheck?: false | { failOnBroken?: boolean; ignore?: string[] };
  /** `minWords`: warn on pages with fewer visible words (default 150, `false` turns it off). */
  audit?: false | { failOnError?: boolean; minWords?: number | false };
  /**
   * Migration guard (off by default): checks that every old URL still has a page or a redirect after the build.
   * `urls` is a list of old URLs/paths, or a sitemap XML or text file path relative to the project root.
   */
  migration?: false | { urls: string[] | string; failOnMissing?: boolean };
}
type Parsed = z.output<typeof optionsSchema>;

export interface ResolvedConfig extends Omit<Parsed, 'site' | 'indexable'> {
  url?: string;
  indexable: boolean;
  site: Parsed['site'] & { name: string; titleTemplate: string };
}

export function resolveConfig(options: SeoOptions = {}, astro: { site?: string }, env: Env): ResolvedConfig {
  const result = optionsSchema.safeParse(options);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`).join('\n');
    throw new Error(`[astrosuite-seo] Invalid options:\n${issues}`);
  }
  const { site, indexable, ...features } = result.data;
  const name = site.name ?? (astro.site ? new URL(astro.site).hostname : undefined);
  if (!name) throw new Error('[astrosuite-seo] Set `site.name` in the integration options, or `site` in astro.config.');
  return {
    ...features,
    url: astro.site,
    indexable: indexable ?? isIndexable(env),
    site: { ...site, name, titleTemplate: site.titleTemplate ?? `%s | ${name}` },
  };
}
