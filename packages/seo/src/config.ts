import { normalize } from 'node:path';
import { z } from 'astro/zod';
import { RULES, type Rule, type RuleSetting } from './build/audit.js';
import { isIndexable, undecidedBranch, type ContentSignal, type Env } from './robots.js';

const path = z.string().startsWith('/', { message: 'Paths must start with /' });
/** A robots.txt value: a line break in it would start a directive of its own, and a lone surrogate cannot be percent-encoded. */
const robotsValue = (schema: z.ZodString) =>
  schema
    .regex(/^[^\x00-\x1F\x7F]*$/, { message: 'Must not contain line breaks or other control characters' })
    .regex(/^\P{Cs}*$/u, { message: 'Must not contain a lone surrogate (half of an emoji or other astral character)' });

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

const SETTINGS: readonly string[] = ['off', 'warn', 'error'] satisfies RuleSetting[];
/**
 * `audit.rules`: rule ids and settings are checked by hand, so the error names the rule (a plain enum inside the
 * feature union only reports `audit: Invalid input`), the same way with zod 3 and zod 4.
 */
const ruleSettings = z.record(z.string(), z.unknown()).superRefine((rules, ctx) => {
  for (const [rule, setting] of Object.entries(rules)) {
    const issue = (message: string) => ctx.addIssue({ code: 'custom', path: [rule], message });
    if (!(RULES as readonly string[]).includes(rule)) issue(`Unknown rule. Rules: ${RULES.join(', ')}`);
    else if (!SETTINGS.includes(setting as string)) issue(`Must be 'off', 'warn' or 'error'`);
  }
});

const off = z.literal(false);
/** `false` turns a feature off; leaving it out means on with defaults. Works with zod 3 (Astro 5) and zod 4. */
const feature = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((v) => v ?? {}, z.union([off, schema]));

export const optionsSchema = z.object({
  site: z.preprocess((v) => v ?? {}, siteSchema),
  /** Force indexing on or off. Default: off on host preview builds, on otherwise. */
  indexable: z.boolean().optional(),
  /** Needed on Cloudflare, which does not tell a build which branch is the production one. */
  productionBranch: z.string().min(1).optional(),
  robots: feature(
    z.object({
      disallow: z.array(robotsValue(path)).default([]),
      sitemap: robotsValue(z.string()).default('sitemap-index.xml'),
      contentSignal: z.object({ search: z.boolean(), aiInput: z.boolean(), aiTrain: z.boolean() }).partial().strict().optional(),
      blockAiTraining: z.boolean().default(false),
    }),
  ),
  /** Options passed through to @astrojs/sitemap. */
  sitemap: feature(z.record(z.string(), z.unknown())),
  llms: feature(z.object({ exclude: z.array(path).default([]), full: z.boolean().default(true) })),
  linkCheck: feature(
    z.object({
      failOnBroken: z.boolean().default(false),
      ignore: z.array(z.string()).default([]),
      anchors: z.boolean().default(true),
      images: z.boolean().default(true),
    }),
  ),
  audit: feature(
    z.object({
      failOnError: z.boolean().default(false),
      minWords: z.union([z.number().int().positive(), off]).default(150),
      titleMax: z.number().int().positive().default(60),
      descriptionMin: z.number().int().positive().default(50),
      descriptionMax: z.number().int().positive().default(160),
      rules: ruleSettings.default({}),
      ignore: z.array(robotsValue(path)).default([]),
    }).superRefine((audit, ctx) => {
      if (audit.descriptionMin > audit.descriptionMax) ctx.addIssue({ code: 'custom', path: ['descriptionMin'], message: 'Must not be larger than descriptionMax' });
    }),
  ),
  /** Off unless set: there is no sensible default list of old URLs. */
  migration: z
    .union([off, z.object({ urls: z.union([z.array(z.string()), z.string().min(1)]), failOnMissing: z.boolean().default(false) })])
    .default(false),
  /** Off unless set: `{}` compares against seo-baseline.json in the project root. */
  baseline: z.union([off, z.object({ path: z.string().min(1).default('seo-baseline.json') })]).default(false),
  /** Reports: `github` defaults to on inside GitHub Actions; `json` and `html` (paths from the project root) default to off. */
  report: feature(
    z.object({
      json: z.union([off, z.string().min(1)]).default(false),
      html: z.union([off, z.string().min(1)]).default(false),
      github: z.boolean().optional(),
    }).superRefine((report, ctx) => {
      const isSameFile = report.json !== false && report.html !== false && normalize(report.json) === normalize(report.html);
      if (isSameFile) ctx.addIssue({ code: 'custom', path: ['html'], message: 'Must not be the same file as json' });
    }),
  ),
});

/** Options for the astrosuite-seo integration. Every feature is on by default; pass `false` to turn one off. */
export interface SeoOptions {
  site?: {
    /** Default: the hostname of `site` in astro.config. */
    name?: string | undefined;
    description?: string | undefined;
    /** Default social share image, absolute URL or path from the site root. */
    image?: string | undefined;
    /** Default: `en`. */
    locale?: string | undefined;
    /** `%s` is replaced with the page title. Default: `%s | <name>`. */
    titleTemplate?: string | undefined;
    /** Twitter/X handle, e.g. `@astrodotbuild`. */
    twitter?: string | undefined;
  } | undefined;
  /**
   * Force indexing on or off. Default: off on Vercel, Netlify, Render and AWS Amplify preview builds, and on Cloudflare
   * builds of another branch than `productionBranch`; on otherwise. On any other host, set the `SEO_INDEXABLE` environment variable to `false` for preview builds.
   */
  indexable?: boolean | undefined;
  /**
   * The branch your live site is deployed from, e.g. `main`. Set it on Cloudflare Pages and Workers Builds, so builds of
   * any other branch are treated as previews. Other hosts say themselves whether a build is a preview.
   */
  productionBranch?: string | undefined;
  /**
   * `contentSignal` adds a contentsignals.org `Content-Signal` line, e.g. `{ search: true, aiTrain: false }`.
   * `blockAiTraining` disallows training-only AI crawlers (default `false`); search and answer bots stay allowed.
   */
  robots?: false | { disallow?: string[] | undefined; sitemap?: string | undefined; contentSignal?: ContentSignal | undefined; blockAiTraining?: boolean | undefined } | undefined;
  /** Options passed through to @astrojs/sitemap. */
  sitemap?: false | Record<string, unknown> | undefined;
  /** `full`: also write llms-full.txt with the text of every listed page (default `true`). */
  llms?: false | { exclude?: string[] | undefined; full?: boolean | undefined } | undefined;
  /**
   * `ignore`: path prefixes relative to the Astro `base` (e.g. `/api/`) whose links are never reported.
   * `anchors`: also check that a `#fragment` has an element with that id on the page it points at (default `true`).
   * `images`: also check that internal `<img src>` files were built (default `true`).
   */
  linkCheck?:
    | false
    | { failOnBroken?: boolean | undefined; ignore?: string[] | undefined; anchors?: boolean | undefined; images?: boolean | undefined }
    | undefined;
  /**
   * `minWords`: warn on pages with fewer visible words (default 150, `false` turns it off).
   * `rules`: per rule, `'off'` to skip it, or `'warn'` / `'error'` to set its level, e.g. `{ 'h1-multiple': 'off' }`.
   * `ignore`: pages the audit reports nothing on: path prefixes or patterns with `*`, relative to the Astro `base`.
   */
  audit?:
    | false
    | {
        failOnError?: boolean | undefined;
        minWords?: number | false | undefined;
        /** Longest title before `title-long` (default 60). */
        titleMax?: number | undefined;
        /** Description length range for `description-length` (default 50 to 160). */
        descriptionMin?: number | undefined;
        descriptionMax?: number | undefined;
        rules?: Partial<Record<Rule, RuleSetting>> | undefined;
        ignore?: string[] | undefined;
      }
    | undefined;
  /**
   * Migration guard (off by default): checks that every old URL still has a page or a redirect after the build.
   * `urls` is a list of old URLs/paths, or a sitemap XML or text file path relative to the project root.
   */
  migration?: false | { urls: string[] | string; failOnMissing?: boolean | undefined } | undefined;
  /**
   * Baseline mode (off by default): problems listed in the baseline file are "known" and never fail the build,
   * so only new problems are reported and fail. `path` is relative to the project root (default `seo-baseline.json`).
   * Create or refresh the file by building with `SEO_BASELINE=update`.
   */
  baseline?: false | { path?: string | undefined } | undefined;
  /**
   * CI report of the problems found. `github`: print GitHub annotations for new problems and add a table to the
   * job summary (default: on when `GITHUB_ACTIONS` is `true`). `json`: also write a machine-readable report to this
   * path, relative to the project root (default `false`). `html`: also write a report to open in a browser, the same way;
   * not inside the build output or `public/`, where it would be deployed with the site.
   */
  report?: false | { json?: string | false | undefined; html?: string | false | undefined; github?: boolean | undefined } | undefined;
}
type Parsed = z.output<typeof optionsSchema>;

/** A zod issue as zod 3 and zod 4 both give it: a failed union carries its branches' issues in `unionErrors` (zod 3) or `errors` (zod 4). */
interface OptionIssue {
  path: readonly PropertyKey[];
  message: string;
  errors?: readonly (readonly OptionIssue[])[];
  unionErrors?: readonly { issues: readonly OptionIssue[] }[];
}

/**
 * The issues to show for `issue`. A feature option is a union of `false` and an object, and a wrong value inside the
 * object fails the whole union with "Invalid input" on the feature. The branch that got deepest into the value knows
 * which option is wrong, so its issues are shown instead.
 */
function specificIssues(issue: OptionIssue): readonly OptionIssue[] {
  // zod 3 paths are absolute already; zod 4 paths are relative to the union.
  const branches = issue.unionErrors?.map((e) => e.issues) ?? issue.errors?.map((b) => b.map((i) => ({ ...i, path: [...issue.path, ...i.path] })));
  if (!branches?.length) return [issue];
  const depth = (issues: readonly OptionIssue[]) => Math.max(0, ...issues.map((i) => i.path.length));
  const deepest = branches.map((b) => b.flatMap(specificIssues)).reduce((a, b) => (depth(b) > depth(a) ? b : a));
  return depth(deepest) > issue.path.length ? deepest : [issue];
}

export interface ResolvedConfig extends Omit<Parsed, 'site' | 'indexable' | 'productionBranch' | 'baseline' | 'report' | 'audit'> {
  audit: false | (Omit<Exclude<Parsed['audit'], false>, 'rules'> & { rules: Partial<Record<Rule, RuleSetting>> });
  url?: string | undefined;
  /** Astro `base`, e.g. `/blog`; `/` without one. */
  base: string;
  /** `update` is true when the build runs with `SEO_BASELINE=update`. */
  baseline: false | { path: string; update: boolean };
  report: false | { json: string | false; html: string | false; github: boolean };
  indexable: boolean;
  /** A Cloudflare branch that may be a preview, when `productionBranch` is not set (see `undecidedBranch`). */
  undecidedBranch?: string | undefined;
  site: Parsed['site'] & { name: string; titleTemplate: string };
}

export function resolveConfig(
  options: SeoOptions = {},
  astro: { site?: string | undefined; base?: string | undefined },
  env: Env,
): ResolvedConfig {
  const result = optionsSchema.safeParse(options);
  if (!result.success) {
    const issues = (result.error.issues as readonly OptionIssue[])
      .flatMap(specificIssues)
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`[astrosuite-seo] Invalid options:\n${issues}`);
  }
  const { site, indexable, productionBranch, baseline, report, ...features } = result.data;
  const name = site.name ?? (astro.site ? new URL(astro.site).hostname : undefined);
  if (!name) throw new Error('[astrosuite-seo] Set `site.name` in the integration options, or `site` in astro.config.');
  return {
    ...features,
    // `ruleSettings` has checked every rule id and setting; the schema itself only knows them as strings.
    audit: features.audit as ResolvedConfig['audit'],
    baseline: baseline === false ? false : { ...baseline, update: env.SEO_BASELINE === 'update' },
    report: report === false ? false : { json: report.json, html: report.html, github: report.github ?? env.GITHUB_ACTIONS === 'true' },
    url: astro.site,
    base: astro.base ?? '/',
    indexable: indexable ?? isIndexable(env, productionBranch),
    undecidedBranch: indexable === undefined ? undecidedBranch(env, productionBranch) : undefined,
    site: { ...site, name, titleTemplate: site.titleTemplate ?? `%s | ${name}` },
  };
}
