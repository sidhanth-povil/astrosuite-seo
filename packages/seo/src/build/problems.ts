import type { Issue } from './audit';
import { numberRepeats, problemKey, type Baseline } from './baseline';
import type { BrokenLink } from './links';

/** One problem found by the build checks, before the baseline is applied. */
export interface Problem {
  /** Audit rule id, `broken-link` or `migration-uncovered`. */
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
}

export interface CheckedProblem extends Problem {
  /** Listed in the baseline file, so it is not reported and never fails the build. */
  known: boolean;
}

export type Section = 'broken-link' | 'audit' | 'migration-uncovered';

export const sectionOf = (p: Problem): Section =>
  p.rule === 'broken-link' || p.rule === 'migration-uncovered' ? p.rule : 'audit';

export function brokenLinkProblems(links: readonly BrokenLink[], fails: boolean): Problem[] {
  return links.map((b) => ({
    rule: 'broken-link',
    level: fails ? 'error' : 'warning',
    page: b.page,
    message: `Broken link: ${b.href}`,
    keys: [problemKey('broken-link', b.page, b.href)],
    line: `Broken link on ${b.page}: ${b.href}`,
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

export function migrationProblems(missing: readonly string[], fails: boolean): Problem[] {
  return missing.map((path) => ({
    rule: 'migration-uncovered',
    level: fails ? 'error' : 'warning',
    page: path,
    message: 'Old URL not covered (no page and no redirect)',
    keys: [problemKey('migration-uncovered', '', path)],
    line: `Old URL not covered: ${path} (no page and no redirect)`,
    fails,
  }));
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
