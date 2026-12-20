import type { ResolvedConfig } from '../config.js';
import { isIgnoredPage } from './audit.js';
import type { Page } from './html.js';
import { sectionOf, type Problem } from './problems.js';

/** How many old URLs the migration guard checked, and how many still lead to a page. */
export interface OldUrls {
  total: number;
  covered: number;
}

/** What the reports say about the whole site, next to the list of problems. */
export interface SiteResult {
  /** 0 to 100, or null when no page was audited. */
  score: number | null;
  /** Pages the score is an average of: the indexable ones, without `audit.ignore`. */
  pages: number;
  /** Checks that were turned off, so a high score is not read as "everything was checked". */
  off: readonly string[];
  /** Only with the migration guard on. */
  oldUrls?: OldUrls | undefined;
}

/**
 * Rules that cost a page the most. The weight belongs to the rule, not to its level in the report: `failOnBroken` and
 * `audit.rules` change levels, and a stricter setup must not lower the score of the same site.
 */
const SERIOUS: ReadonlySet<string> = new Set(['title-missing', 'description-missing', 'structured-data-invalid', 'broken-link', 'broken-image']);
export const SERIOUS_POINTS = 20;
export const OTHER_POINTS = 5;

/** The pages the audit looks at: noindex and ignored pages cannot gain or lose points. */
export function scoredPages(pages: readonly Page[], config: Pick<ResolvedConfig, 'audit'>): string[] {
  const { audit } = config;
  if (audit === false) return [];
  return pages.filter((p) => !p.noindex && !isIgnoredPage(p.path, audit.ignore)).map((p) => p.path);
}

/**
 * The average over `pages`. Each page starts at 100 and loses points once per rule, however often the rule is broken there.
 * Problems known from the baseline count too: they are still on the site. Rounded down, so 100 means no problem at all.
 */
export function siteScore(pages: readonly string[], problems: readonly Problem[]): number | null {
  if (!pages.length) return null;
  const rules = new Map<string, Set<string>>(pages.map((page) => [page, new Set()]));
  for (const p of problems) if (sectionOf(p) !== 'migration-uncovered') rules.get(p.page)?.add(p.rule);
  const points = [...rules.values()].map((broken) => Math.max(0, 100 - [...broken].reduce((sum, rule) => sum + (SERIOUS.has(rule) ? SERIOUS_POINTS : OTHER_POINTS), 0)));
  return Math.floor(points.reduce((sum, n) => sum + n, 0) / points.length);
}

/** Rule ids and checks the options turn off, as shown in the HTML report. */
export function checksOff({ audit, linkCheck }: Pick<ResolvedConfig, 'audit' | 'linkCheck'>): string[] {
  const rules = audit === false ? ['SEO audit'] : Object.entries(audit.rules ?? {}).flatMap(([rule, setting]) => (setting === 'off' ? [rule] : []));
  const words = audit !== false && audit.minWords === false && !rules.includes('thin-content') ? ['thin-content'] : [];
  const links = linkCheck === false ? ['link check'] : [...(linkCheck.anchors ? [] : ['broken-anchor']), ...(linkCheck.images ? [] : ['broken-image'])];
  return [...rules, ...words, ...links];
}
