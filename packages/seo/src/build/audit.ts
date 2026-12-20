import { isDisallowedPath } from '../robots.js';
import type { Page } from './html.js';
import { isStatusCodePage } from './links.js';
import { checkStructuredData } from './structured-data.js';
import { canonicalTargets, duplicates, hreflangIssues, linksToRedirects, orphanPages } from './site-rules.js';

/** Every audit rule id, as used in `audit.rules`, the build log, the baseline file and the CI report. */
export const RULES = [
  'title-missing',
  'title-long',
  'description-missing',
  'description-length',
  'description-truncated',
  'h1-missing',
  'h1-multiple',
  'lang-missing',
  'img-alt-missing',
  'img-alt-filename',
  'thin-content',
  'orphan-page',
  'canonical-target',
  'title-duplicate',
  'description-duplicate',
  'structured-data-invalid',
  'structured-data-missing',
  'canonical-missing',
  'canonical-multiple',
  'og-image-missing',
  'viewport-missing',
  'title-multiple',
  'description-multiple',
  'link-redirect',
  'hreflang-invalid',
  'hreflang-no-self',
  'hreflang-no-return',
] as const;

export type Rule = (typeof RULES)[number];

/** A setting in `audit.rules`: `off` drops the rule, `warn` and `error` set its level. */
export type RuleSetting = 'off' | 'warn' | 'error';

export interface Issue {
  level: 'error' | 'warning';
  /** Stable machine id of the check, e.g. `title-long`. */
  rule: Rule;
  page: string;
  message: string;
  /** Tells apart several issues of one rule on one page (stable across builds, no counts); unset for page-level rules. */
  detail?: string;
  /** For an issue that sums up several items (e.g. images): one baseline detail per item, used instead of `detail`. */
  details?: readonly string[];
}

export interface AuditOptions {
  /** Warn when a page has fewer visible words. `false` turns the check off. */
  minWords: number | false;
  /** Defaults: 60, and 50 to 160. */
  titleMax?: number | undefined;
  descriptionMin?: number | undefined;
  descriptionMax?: number | undefined;
  /** Astro `base`, used to resolve links and canonicals. */
  base?: string | undefined;
  /** Astro `site` URL, used to tell same-site canonicals apart. */
  site?: string | undefined;
  /** Per-rule settings; a rule left out keeps its own level. */
  rules?: Partial<Record<Rule, RuleSetting>> | undefined;
  /** Pages no issue is reported on: path prefixes or robots.txt-style patterns (`*`, trailing `$`), relative to the base. */
  ignore?: readonly string[] | undefined;
}

const TITLE_MAX = 60;
const DESCRIPTION_MIN = 50;
const DESCRIPTION_MAX = 160;
const TRUNCATED = /(?:\.\.\.|…|\[…\]|\[\.\.\.\])$/;
const FILENAME_ALT = [
  /\.(?:png|jpe?g|gif|webp|avif|svg|bmp|tiff?|heic|ico)$/i,
  /^(?:IMG|DSC|DSCN|DSCF|PXL|DJI)[_-]?\d+/i,
  /^(?:image|img|photo|picture|pic)[-_ ]?\d+$/i,
  /^screen ?shot[\s_-]*\d/i,
  /^(?:frame|group|rectangle|ellipse|layer|vector|component|instance)[\s_-]*\d+$/i,
  /^untitled(?:[\s_-]*(?:design|\d+))?$/i,
];

const isFilenameAlt = (alt: string) => FILENAME_ALT.some((re) => re.test(alt));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

type Add = (level: Issue['level'], rule: Rule, message: string, details?: readonly string[]) => void;

/** Rules about how a page shows up in search results: title length, description and word count. */
function checkSearchContent(p: Page, options: AuditOptions, add: Add): void {
  const { titleMax = TITLE_MAX, descriptionMin = DESCRIPTION_MIN, descriptionMax = DESCRIPTION_MAX } = options;
  if (p.title && p.title.length > titleMax) add('warning', 'title-long', `Title is ${p.title.length} characters (keep under ${titleMax})`);
  if (!p.description) add('error', 'description-missing', 'Missing meta description');
  else {
    const { length } = p.description;
    if (length < descriptionMin || length > descriptionMax)
      add('warning', 'description-length', `Description is ${length} characters (aim for ${descriptionMin}-${descriptionMax})`);
    if (TRUNCATED.test(p.description)) add('warning', 'description-truncated', 'Description looks cut off (ends with an ellipsis)');
  }
  if (options.minWords !== false && !p.shortByDesign && p.wordCount < options.minWords)
    add('warning', 'thin-content', `Only ${plural(p.wordCount, 'word')} of content (aim for at least ${options.minWords})`);
  if (!p.canonical) add('warning', 'canonical-missing', 'No canonical link');
  if (!p.hasOgImage) add('warning', 'og-image-missing', 'No og:image, so shared links show no preview image');
}

/** Error pages (404, 500) are never search results, so they only get the page-health rules. */
function checkPage(p: Page, options: AuditOptions): Issue[] {
  const issues: Issue[] = [];
  const add: Add = (level, rule, message, details) =>
    issues.push({ level, rule, page: p.path, message, ...(details === undefined ? {} : { details }) });

  if (!p.title) add('error', 'title-missing', 'Missing <title>');
  if (!isStatusCodePage(p.path)) checkSearchContent(p, options, add);
  if (p.h1Count === 0) add('warning', 'h1-missing', 'No <h1>');
  if (p.h1Count > 1) add('warning', 'h1-multiple', `${p.h1Count} <h1> elements (use one)`);
  if (!p.lang) add('warning', 'lang-missing', 'Missing lang on <html>');
  if (!p.hasViewport) add('warning', 'viewport-missing', 'No viewport meta tag, so the page is not mobile-friendly');
  if (p.titleCount > 1) add('warning', 'title-multiple', `${p.titleCount} <title> elements in <head> (use one)`);
  if (p.descriptionCount > 1) add('warning', 'description-multiple', `${p.descriptionCount} meta descriptions (use one)`);
  if (p.canonicalCount > 1) add('warning', 'canonical-multiple', `${p.canonicalCount} canonical links (use one)`);
  if (p.imagesWithoutAlt.length) {
    const n = p.imagesWithoutAlt.length;
    add('warning', 'img-alt-missing', `${plural(n, 'image')} without alt text: ${p.imagesWithoutAlt.slice(0, 3).join(', ')}`, p.imagesWithoutAlt);
  }
  const fileAlts = p.imageAlts.filter(isFilenameAlt);
  if (fileAlts.length) {
    const quoted = fileAlts.slice(0, 3).map((alt) => `"${alt}"`).join(', ');
    add('warning', 'img-alt-filename', `${plural(fileAlts.length, 'image')} with a file or layer name as alt text: ${quoted}`, fileAlts);
  }
  return issues;
}

const LEVEL = { warn: 'warning', error: 'error' } as const;

/** True for a page in `audit.ignore`. Patterns are matched like robots.txt rules, against the percent-encoded path. */
export const isIgnoredPage = (page: string, ignore: readonly string[]): boolean => isDisallowedPath(new URL(page, 'http://x').pathname, ignore);

/** Applies `audit.ignore` and `audit.rules`: drops issues on ignored pages and of rules that are off, and sets configured levels. */
function configured(issues: Issue[], { rules = {}, ignore = [] }: AuditOptions): Issue[] {
  return issues.flatMap((issue) => {
    const setting = rules[issue.rule];
    if (setting === 'off' || isIgnoredPage(issue.page, ignore)) return [];
    return [setting ? { ...issue, level: LEVEL[setting] } : issue];
  });
}

/** SEO checks on indexable pages. `pages` is every built page, noindex ones included. */
export function auditPages(pages: Page[], options: AuditOptions): Issue[] {
  const indexable = pages.filter((p) => !p.noindex);
  const searchable = indexable.filter((p) => !isStatusCodePage(p.path));
  const base = options.base ?? '/';
  const issues = [
    ...indexable.flatMap((p) => [...checkPage(p, options), ...checkStructuredData(p)]),
    ...orphanPages(pages, base, options.site),
    ...canonicalTargets(pages, base, options.site),
    ...linksToRedirects(pages, base, options.site),
    ...hreflangIssues(pages, base, options.site),
    ...duplicates(searchable, 'title', 'title-duplicate'),
    ...duplicates(searchable, 'description', 'description-duplicate'),
  ];
  return configured(issues, options);
}
