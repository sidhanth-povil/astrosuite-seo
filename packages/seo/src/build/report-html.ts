import { createHash } from 'node:crypto';
import { sectionOf, type CheckedProblem } from './problems.js';
import { REPORT_CSS, REPORT_JS } from './report-assets.js';
import { AUDIT_OFF, LINKS_OFF, OTHER_POINTS, SERIOUS_POINTS, type OldUrls, type SiteResult } from './score.js';

export interface HtmlReportInput {
  /** Shown as the site's name, e.g. `example.com`. */
  siteName: string;
  date: Date;
  result: SiteResult;
  problems: readonly CheckedProblem[];
}

type Level = 'error' | 'warning' | 'known';

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Messages and paths quote the site's own content, which must show up as text here and never as markup. */
const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
const levelOf = (p: CheckedProblem): Level => (p.known ? 'known' : p.level === 'error' || p.fails ? 'error' : 'warning');
/** Old URLs have a section of their own; "many go to the homepage" is about the homepage and stays in the table. */
const isOldUrl = (p: CheckedProblem): boolean => sectionOf(p) === 'migration-uncovered' && p.rule !== 'migration-homepage';

const CARET =
  '<svg class="group-caret" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>';
const GLOBE =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><line x1="3" y1="12" x2="21" y2="12"></line><path d="M12 3a14 14 0 0 1 0 18"></path><path d="M12 3a14 14 0 0 0 0 18"></path></svg>';

const dot = (level: Level): string => `<span class="dot dot--${level}" aria-hidden="true"></span>`;

function findingRow(p: CheckedProblem): string {
  const level = levelOf(p);
  return `<tr class="finding-row" data-level="${level}">
<td><span class="level-cell">${dot(level)}${level}</span></td>
<td>${esc(p.message)}</td>
<td><span class="rule-code">${esc(p.rule)}</span></td>
</tr>`;
}

const pageGroup = ([page, problems]: [string, CheckedProblem[]]): string => `<tbody data-page>
<tr class="group-row" aria-expanded="true" tabindex="0">
<td><span class="group-toggle">${CARET}${esc(page)}</span></td>
<td><span class="group-count">${plural(problems.length, 'problem')}</span></td>
<td></td>
</tr>
${problems.map(findingRow).join('\n')}
</tbody>`;

const RANK: Record<Level, number> = { error: 0, warning: 1, known: 2 };

/** Problems by page, errors first in each page and the pages with the most errors first. */
function byPage(problems: readonly CheckedProblem[]): Array<[string, CheckedProblem[]]> {
  const groups = new Map<string, CheckedProblem[]>();
  for (const p of problems) {
    const list = groups.get(p.page);
    if (list) list.push(p);
    else groups.set(p.page, [p]);
  }
  const errors = (list: readonly CheckedProblem[]) => list.filter((p) => levelOf(p) === 'error').length;
  return [...groups]
    .map(([page, list]): [string, CheckedProblem[]] => [page, list.toSorted((a, b) => RANK[levelOf(a)] - RANK[levelOf(b)])])
    .toSorted(([a, x], [b, y]) => errors(y) - errors(x) || y.length - x.length || a.localeCompare(b));
}

/** The bar under the score: how many of the checked pages have an error, only warnings or known problems, or nothing. */
function scoreBar(pages: readonly string[], groups: ReadonlyArray<[string, readonly CheckedProblem[]]>): string {
  const total = pages.length;
  if (!total) return '';
  // Links are checked on pages without a score too (noindex ones), and old URLs never count: neither belongs in the bar.
  const scored = new Set(pages);
  const broken = groups.filter(([page, list]) => scored.has(page) && list.some((p) => sectionOf(p) !== 'migration-uncovered'));
  const withErrors = broken.filter(([, list]) => list.some((p) => levelOf(p) === 'error')).length;
  const share = (n: number) => `${((n / total) * 100).toFixed(2)}%`;
  const others = broken.length - withErrors;
  const clean = total - broken.length;
  const label = `${plural(withErrors, 'page')} with errors, ${others} with only warnings or known problems, ${clean} without problems`;
  return `<div class="score-bar-wrap" role="img" aria-label="${label}" title="${label}" style="--err:${share(withErrors)};--warn:${share(others)};--ok:${share(clean)};--mark:${share(broken.length)}">
<div class="score-bar"><div class="score-seg score-seg--err"></div><div class="score-seg score-seg--warn"></div><div class="score-seg score-seg--ok"></div></div>
<div class="score-baseline" aria-hidden="true"></div>
</div>`;
}

const tile = (label: string, value: number, kind = ''): string =>
  `<div class="total-tile"><span class="total-label${kind && ` total-label--${kind}`}">${label}</span><span class="total-value">${value}</span></div>`;

function overview({ score, pages }: SiteResult, groups: ReadonlyArray<[string, readonly CheckedProblem[]]>): string {
  const all = groups.flatMap(([, list]) => list);
  const count = (level: Level) => all.filter((p) => levelOf(p) === level).length;
  const note = score === null ? 'No page was audited, so there is no score.' : `An average over ${plural(pages.length, 'page')}. This is not a Google score.`;
  return `<section id="overview" aria-label="Score overview">
<div class="score-card">
<div class="score-top">
<div class="score-value-wrap"><span class="score-value">${score ?? '–'}</span>${score === null ? '' : '<span class="score-max">/100</span>'}</div>
<div><h2 class="score-meta-title">SEO score</h2><p class="score-meta-note">${note}</p></div>
</div>
${scoreBar(pages, groups)}
</div>
<div class="totals-grid">
${tile('Pages scored', pages.length)}
${tile('Errors', count('error'), 'err')}
${tile('Warnings', count('warning'), 'warn')}
${tile('Known problems (baseline)', count('known'), 'known')}
</div>
</section>`;
}

const pill = (filter: string, label: string, kind = ''): string =>
  `<button type="button" class="pill${kind && ` pill--${kind}`}" data-filter="${filter}" aria-pressed="${filter === 'all'}">${label}</button>`;

function findings(groups: ReadonlyArray<[string, CheckedProblem[]]>, off: readonly string[]): string {
  const total = groups.reduce((sum, [, list]) => sum + list.length, 0);
  const isUnchecked = off.includes(AUDIT_OFF) && off.includes(LINKS_OFF);
  const none = isUnchecked ? 'The SEO audit and the link check are off, so no page was checked.' : 'No problems found on the pages.';
  const table = `<table class="findings-table">
<thead><tr><th>Page / Level</th><th>Message</th><th>Rule</th></tr></thead>
${groups.map(pageGroup).join('\n')}
</table>`;
  return `<section id="findings" class="section" aria-label="Findings">
<div class="filter-bar">
<div class="filter-pills" role="group" aria-label="Filter problems by level">
${pill('all', 'All')}
${pill('error', 'Errors', 'err')}
${pill('warning', 'Warnings', 'warn')}
${pill('known', 'Known', 'known')}
</div>
<span class="filter-count" id="visible-count" role="status">${plural(total, 'problem')}</span>
</div>
<div class="findings-wrap">
${total ? table : `<p class="scoring-copy">${none}</p>`}
</div>
</section>`;
}

function oldUrlItem(p: CheckedProblem): string {
  // The message of a dead redirect says where it ends, and names the closest page itself.
  const closest = p.suggestion === undefined ? '' : `<span class="coverage-closest">closest page: <code>${esc(p.suggestion)}</code></span>`;
  const detail = p.rule === 'migration-uncovered' ? closest : `<span class="coverage-closest">${esc(p.message)}</span>`;
  return `<li class="coverage-item"><span class="coverage-path">${esc(p.page)}</span>${detail}${p.known ? '<span class="coverage-closest">known from the baseline</span>' : ''}</li>`;
}

function coverage({ total, covered }: OldUrls, problems: readonly CheckedProblem[], site: string): string {
  const left = total - covered;
  return `<section id="coverage" class="coverage-band" aria-label="Old URL coverage">
<div class="coverage-inner">
<h2 class="section-heading">Old URL coverage</h2>
<p class="coverage-site">${site}</p>
<div class="coverage-rule" aria-hidden="true"></div>
<p class="coverage-summary"><span class="coverage-ratio">${covered} of ${total}</span>old URLs covered.${left ? ` ${left} without a page:` : ''}</p>
<ul class="coverage-list">
${problems.map(oldUrlItem).join('\n')}
</ul>
</div>
</section>`;
}

const checksOffSection = (off: readonly string[]): string => `<section class="section" aria-label="Checks turned off">
<h2 class="section-heading">Checks turned off</h2>
<div class="off-grid">
${off.map((rule) => `<div class="off-row"><span class="off-rule">${esc(rule)}</span><span class="off-tag">Disabled</span></div>`).join('\n')}
</div>
</section>`;

const legend = (level: Level, text: string): string => `<li class="legend-item">${dot(level)}<span>${text}</span></li>`;

const SCORING = `<section id="scoring" class="section" aria-label="How the score works">
<h2 class="section-heading">How the score works</h2>
<p class="scoring-copy">Each page starts at 100 and loses points for each kind of problem on it: ${SERIOUS_POINTS} for a missing title or description, a broken link or image, or invalid structured data, and ${OTHER_POINTS} for anything else. The score is the average of those pages, rounded down. Known problems count. Old URLs do not, and neither do pages that search engines leave out (noindex, 404 and 500) or that <code>audit.ignore</code> lists.</p>
<div class="legend-rule" aria-hidden="true"></div>
<ul class="legend-list">
${legend('error', 'Error: fix before launch')}
${legend('warning', 'Warning: should be fixed')}
${legend('known', 'Known: tracked in the baseline')}
</ul>
</section>`;

/** Only our own script may run, and nothing is loaded: a second lock behind the escaping. */
const CSP = `default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${createHash('sha256').update(REPORT_JS).digest('base64')}'; base-uri 'none'; form-action 'none'`;

/** The whole report as one HTML file that needs nothing else. */
export function htmlReport({ siteName, date, result, problems }: HtmlReportInput): string {
  const site = esc(siteName);
  const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' }).format(date);
  const groups = byPage(problems.filter((p) => !isOldUrl(p)));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>SEO report — ${site} · AstroSuite SEO</title>
<style>${REPORT_CSS}</style>
</head>
<body>
<header class="topbar">
<div class="topbar-left"><span class="brand">AstroSuite SEO</span><span class="site-badge">${GLOBE}${site}</span></div>
<nav class="topbar-nav" aria-label="Report sections">
<a href="#overview">Overview</a>
<a href="#findings">Findings</a>
${result.oldUrls ? '<a href="#coverage">Old URLs</a>' : ''}
<a href="#scoring">Scoring</a>
</nav>
</header>
<main>
<section class="hero">
<div class="hero-title-wrap"><h1 class="hero-title">SEO report</h1></div>
<p class="hero-subtitle">Site: ${site}. Built on ${day}.</p>
</section>
<div class="report-col">
${overview(result, groups)}
${findings(groups, result.off)}
</div>
${result.oldUrls ? coverage(result.oldUrls, problems.filter(isOldUrl), site) : ''}
<div class="report-col">
${result.off.length ? checksOffSection(result.off) : ''}
${SCORING}
</div>
</main>
<footer class="footer">AstroSuite SEO &middot; ${site} &middot; ${day}</footer>
<script>${REPORT_JS}</script>
</body>
</html>
`;
}
