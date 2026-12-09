import { z } from 'astro/zod';
import { isIndexable, type Env } from './robots';

const path = z.string().startsWith('/', { message: 'Paths must start with /' });

const siteSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  /** Default social share image, absolute URL or path from the site root. */
  image: z.string().optional(),
  locale: z.string().default('en'),
  /** `%s` is replaced with the page title. Default: `%s | <name>`. */
  titleTemplate: z.string().includes('%s', { message: 'titleTemplate must contain %s' }).optional(),
  twitter: z.string().optional(),
});

const toggle = <T extends z.ZodTypeAny>(schema: T) => z.union([z.literal(false), schema]).prefault({});

export const optionsSchema = z.object({
  site: siteSchema,
  /** Force indexing on or off. Default: off on host preview builds, on otherwise. */
  indexable: z.boolean().optional(),
  robots: toggle(z.object({ disallow: z.array(path).default([]), sitemap: z.string().default('sitemap-index.xml') })),
  /** Options passed through to @astrojs/sitemap. */
  sitemap: toggle(z.record(z.string(), z.unknown())),
  llms: toggle(z.object({ exclude: z.array(path).default([]) })),
  linkCheck: toggle(z.object({ failOnBroken: z.boolean().default(false), ignore: z.array(z.string()).default([]) })),
  audit: toggle(z.object({ failOnError: z.boolean().default(false) })),
});

export type SeoOptions = z.input<typeof optionsSchema>;
type Parsed = z.output<typeof optionsSchema>;

export interface ResolvedConfig extends Omit<Parsed, 'site' | 'indexable'> {
  url?: string;
  indexable: boolean;
  site: Parsed['site'] & { titleTemplate: string };
}

export function resolveConfig(options: SeoOptions, astro: { site?: string }, env: Env): ResolvedConfig {
  const result = optionsSchema.safeParse(options);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`).join('\n');
    throw new Error(`[astrosuite-seo] Invalid options:\n${issues}`);
  }
  const { site, indexable, ...features } = result.data;
  return {
    ...features,
    url: astro.site,
    indexable: indexable ?? isIndexable(env),
    site: { ...site, titleTemplate: site.titleTemplate ?? `%s | ${site.name}` },
  };
}
