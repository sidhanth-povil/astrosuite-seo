import type { Page } from './html';
import { checkStructuredData } from './structured-data';
import { canonicalTargets, duplicates, orphanPages } from './site-rules';

export type Rule =
  | 'title-missing'
  | 'title-long'
  | 'description-missing'
  | 'description-length'
  | 'description-truncated'
  | 'h1-missing'
  | 'h1-multiple'
  | 'lang-missing'
  | 'img-alt-missing'
  | 'img-alt-filename'
  | 'thin-content'
  | 'orphan-page'
  | 'canonical-target'
  | 'title-duplicate'
  | 'description-duplicate'
  | 'structured-data-invalid'
  | 'structured-data-missing';

export interface Issue {
  level: 'error' | 'warning';
  /** Stable machine id of the check, e.g. `title-long`. */
  rule: Rule;
  page: string;
  message: string;
  /** Tells apart several issues of one rule on one page (stable across builds, no counts); unset for page-level rules. */
  detail?: string;
}

export interface AuditOptions {
  /** Warn when a page has fewer visible words. `false` turns the check off. */
  minWords: number | false;
  /** Astro `base`, used to resolve links and canonicals. */
  base?: string;
  /** Astro `site` URL, used to tell same-site canonicals apart. */
  site?: string;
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
/** Baseline detail for a per-page rule that covers several images: one more image gives a new key. */
const listDetail = (items: readonly string[]) => [...items].sort().join(', ');

function checkPage(p: Page, options: AuditOptions): Issue[] {
  const issues: Issue[] = [];
  const add = (level: Issue['level'], rule: Rule, message: string, detail?: string) =>
    issues.push({ level, rule, page: p.path, message, ...(detail === undefined ? {} : { detail }) });

  if (!p.title) add('error', 'title-missing', 'Missing <title>');
  else if (p.title.length > TITLE_MAX) add('warning', 'title-long', `Title is ${p.title.length} characters (keep under ${TITLE_MAX})`);

  if (!p.description) add('error', 'description-missing', 'Missing meta description');
  else {
    const { length } = p.description;
    if (length < DESCRIPTION_MIN || length > DESCRIPTION_MAX)
      add('warning', 'description-length', `Description is ${length} characters (aim for ${DESCRIPTION_MIN}-${DESCRIPTION_MAX})`);
    if (TRUNCATED.test(p.description)) add('warning', 'description-truncated', 'Description looks cut off (ends with an ellipsis)');
  }

  if (p.h1Count === 0) add('warning', 'h1-missing', 'No <h1>');
  if (p.h1Count > 1) add('warning', 'h1-multiple', `${p.h1Count} <h1> elements (use one)`);
  if (!p.lang) add('warning', 'lang-missing', 'Missing lang on <html>');
  if (p.imagesWithoutAlt.length) {
    const n = p.imagesWithoutAlt.length;
    add('warning', 'img-alt-missing', `${plural(n, 'image')} without alt text: ${p.imagesWithoutAlt.slice(0, 3).join(', ')}`, listDetail(p.imagesWithoutAlt));
  }
  const fileAlts = p.imageAlts.filter(isFilenameAlt);
  if (fileAlts.length) {
    const quoted = fileAlts.slice(0, 3).map((alt) => `"${alt}"`).join(', ');
    add('warning', 'img-alt-filename', `${plural(fileAlts.length, 'image')} with a file or layer name as alt text: ${quoted}`, listDetail(fileAlts));
  }
  if (options.minWords !== false && p.wordCount < options.minWords)
    add('warning', 'thin-content', `Only ${plural(p.wordCount, 'word')} of content (aim for at least ${options.minWords})`);
  return issues;
}

/** SEO checks on indexable pages. `pages` is every built page, noindex ones included. */
export function auditPages(pages: Page[], options: AuditOptions): Issue[] {
  const indexable = pages.filter((p) => !p.noindex);
  const base = options.base ?? '/';
  return [
    ...indexable.flatMap((p) => [...checkPage(p, options), ...checkStructuredData(p)]),
    ...orphanPages(pages, base, options.site),
    ...canonicalTargets(pages, base, options.site),
    ...duplicates(indexable, 'title', 'title-duplicate'),
    ...duplicates(indexable, 'description', 'description-duplicate'),
  ];
}
