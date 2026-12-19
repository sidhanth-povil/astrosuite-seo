import type { Issue } from './audit.js';
import { numberRepeats, problemKey, type Baseline } from './baseline.js';
import type { DeadRedirect } from './landing.js';
import type { BrokenLink } from './links.js';

/** One problem found by the build checks, before the baseline is applied. */
export interface Problem {
  /** Audit rule id, or an id of the link check (`broken-link`, ...) or the migration guard (`migration-uncovered`, ...). */
  rule: string;
  level: 'error' | 'warning';
  /** Site path of the page; for `migration-uncovered`, the old URL path. */
  page: string;
  message: string;
  /** Baseline keys: several for an issue that sums up several items (e.g. images). */
  keys: readonly string[];
  /** The line printed in the build log. */
  line: string;
  /** True when this problem fails the build (unless it is known from the baseline). */
  fails: boolean;
  /** For an old URL that leads nowhere: the built page with the closest address. */
  suggestion?: string | undefined;
}

export interface CheckedProblem extends Problem {
  /** Listed in the baseline file, so it is not reported and never fails the build. */
  known: boolean;
}

export type Section = 'broken-link' | 'audit' | 'migration-uncovered';

/** What the link check reports: its rule ids, each with the words for its message. */
const LINK_RULES = {
  'broken-link': { label: 'Broken link', note: '' },
  'broken-anchor': { label: 'Broken anchor', note: ' (no element with that id)' },
  'broken-image': { label: 'Missing image', note: '' },
} as const;

export type LinkRule = keyof typeof LINK_RULES;

export const sectionOf = (p: Problem): Section => {
  if (p.rule in LINK_RULES) return 'broken-link';
  return p.rule.startsWith('migration-') ? 'migration-uncovered' : 'audit';
};

export function brokenLinkProblems(links: readonly BrokenLink[], fails: boolean, rule: LinkRule = 'broken-link'): Problem[] {
  const { label, note } = LINK_RULES[rule];
  return links.map((b) => ({
    rule,
    level: fails ? 'error' : 'warning',
    page: b.page,
    message: `${label}: ${b.href}${note}`,
    keys: [problemKey(rule, b.page, b.href)],
    line: `${label} on ${b.page}: ${b.href}${note}`,
    fails,
  }));
}

/** Baseline keys of each issue: one per item for multi-item issues, with identical keys numbered apart. */
function auditKeys(issues: readonly Issue[]): string[][] {
  const raw = issues.map((i) => (i.details ?? [i.detail]).map((detail) => problemKey(i.rule, i.page, detail)));
  const numbered = numberRepeats(raw.flat());
  let start = 0;
  return raw.map((keys) => {
    const own = numbered.slice(start, start + keys.length);
    start += keys.length;
    return own;
  });
}

export function auditProblems(issues: readonly Issue[], failOnError: boolean): Problem[] {
  const keys = auditKeys(issues);
  return issues.map((i, n) => ({
    rule: i.rule,
    level: i.level,
    page: i.page,
    message: i.message,
    keys: keys[n] ?? [],
    line: `${i.level === 'error' ? 'Error' : 'Warning'} on ${i.page}: ${i.message} [${i.rule}]`,
    fails: failOnError && i.level === 'error',
  }));
}

const hint = (suggestion: string | undefined): string => (suggestion === undefined ? '' : `. Closest page: ${suggestion}`);

export function migrationProblems(missing: readonly string[], fails: boolean, suggestions: ReadonlyMap<string, string> = new Map()): Problem[] {
  return missing.map((path) => ({
    rule: 'migration-uncovered',
    level: fails ? 'error' : 'warning',
    page: path,
    message: `Old URL not covered (no page and no redirect)${hint(suggestions.get(path))}`,
    keys: [problemKey('migration-uncovered', '', path)],
    line: `Old URL not covered: ${path} (no page and no redirect)${hint(suggestions.get(path))}`,
    fails,
    suggestion: suggestions.get(path),
  }));
}

/**
 * Old URLs whose redirect ends at a missing page or never ends. Always a warning: what a host or a later build step
 * serves is not all in the files this build can read, so a wrong one must not stop a deploy.
 */
export function deadRedirectProblems(dead: readonly DeadRedirect[], suggestions: ReadonlyMap<string, string> = new Map()): Problem[] {
  return dead.map(({ path, end, isLoop }) => {
    const why = `${isLoop ? `its redirects loop at ${end}` : `its redirect ends at ${end}, which is not a page in this build`}${hint(suggestions.get(path))}`;
    return {
      rule: 'migration-target',
      level: 'warning',
      page: path,
      message: `Old URL leads nowhere: ${why}`,
      keys: [problemKey('migration-target', '', path)],
      line: `Old URL leads nowhere: ${path} (${why})`,
      fails: false,
      suggestion: suggestions.get(path),
    };
  });
}

// ponytail: Google warns about sending "many" old URLs to the homepage and gives no number; make it an option if someone asks.
const MAX_HOME_REDIRECTS = 3;
const MAX_NAMED = 3;

/** One warning when many old URLs are sent to the homepage. Never fails the build: a few of them can be right. */
export function homeRedirectProblems(home: readonly string[]): Problem[] {
  if (home.length <= MAX_HOME_REDIRECTS) return [];
  const more = home.length > MAX_NAMED ? ` and ${home.length - MAX_NAMED} more` : '';
  const message = `${home.length} old URLs redirect to the homepage, which Google may treat as missing pages: ${home.slice(0, MAX_NAMED).join(', ')}${more}`;
  return [{ rule: 'migration-homepage', level: 'warning', page: '/', message, keys: home.map((path) => problemKey('migration-homepage', '', path)), line: message, fails: false }];
}

/** Marks problems the baseline knows. Every key is recorded (no short-circuit), or a still-present known item would count as fixed. */
export function applyBaseline(problems: readonly Problem[], baseline: Baseline): CheckedProblem[] {
  return problems.map((p) => ({ ...p, known: !p.keys.map((key) => baseline.isNew(key)).includes(true) }));
}

const FAILURE: Record<Section, string> = {
  'broken-link': 'broken link(s)',
  audit: 'SEO error(s)',
  'migration-uncovered': 'old URL(s) not covered',
};

/** One failure message per section with new failing problems, e.g. `2 broken link(s)`. */
export function failureMessages(problems: readonly CheckedProblem[]): string[] {
  return (Object.keys(FAILURE) as Section[]).flatMap((section) => {
    const n = problems.filter((p) => !p.known && p.fails && sectionOf(p) === section).length;
    return n ? [`${n} ${FAILURE[section]}`] : [];
  });
}
