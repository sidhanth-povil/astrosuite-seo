import { appendFile } from 'node:fs/promises';
import { isInside, pathInsideRoot, realTarget, writeFileInside } from './paths.js';
import type { CheckedProblem } from './problems.js';
import { sectionOf } from './problems.js';
import { htmlReport } from './report-html.js';
import type { OldUrls, SiteResult } from './score.js';

/** Report options, resolved: `json` and `html` are paths relative to the project root, or false. */
export interface ReportOptions {
  json: string | false;
  html: string | false;
  github: boolean;
}

export interface Totals {
  /** New problems by level. */
  errors: number;
  warnings: number;
  /** New broken links and new uncovered old URLs. */
  brokenLinks: number;
  uncoveredUrls: number;
  /** Problems listed in the baseline file. */
  known: number;
}

export interface JsonReport {
  version: number;
  /** 0 to 100, or null when no page was audited. */
  score: number | null;
  /** Pages the score is an average of. */
  pages: number;
  /** Only with the migration guard on. */
  oldUrls?: OldUrls;
  totals: Totals;
  problems: Array<{ key: string; keys?: readonly string[]; rule: string; level: string; page: string; message: string; known: boolean; suggestion?: string }>;
}

export interface ReportContext {
  root: string;
  /** Folders that are deployed with the site or built into it: the HTML report may not go there. */
  publicDirs: readonly string[];
  /** Shown in the HTML report, e.g. `example.com`. */
  siteName: string;
  result: SiteResult;
  env: Record<string, string | undefined>;
  /** Writes raw text to stdout (workflow commands must not carry a logger prefix). */
  print: (text: string) => void;
}

const MAX_ANNOTATIONS = 50;
const MAX_ROWS = 50;
const REPORT_VERSION = 1;

/** Escapes workflow command data, so site content can never end the line and start a new command. */
export const escapeData = (s: string): string => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

/** Escapes a workflow command property value. */
export const escapeProperty = (s: string): string => escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

const fresh = (problems: readonly CheckedProblem[]) => problems.filter((p) => !p.known);

/** One `::error`/`::warning` workflow command per new problem, capped at 50 plus a summary line. */
export function annotations(problems: readonly CheckedProblem[]): string[] {
  const all = fresh(problems);
  const lines = all.slice(0, MAX_ANNOTATIONS).map((p) => {
    const command = p.level === 'error' || p.fails ? 'error' : 'warning';
    return `::${command} title=${escapeProperty(`SEO ${p.rule}`)}::${escapeData(`${p.page}: ${p.message}`)}`;
  });
  const more = all.length - MAX_ANNOTATIONS;
  return more > 0 ? [...lines, `::warning title=SEO::...and ${more} more new SEO problems`] : lines;
}

export function totals(problems: readonly CheckedProblem[]): Totals {
  const all = fresh(problems);
  const count = (test: (p: CheckedProblem) => boolean) => all.filter(test).length;
  return {
    errors: count((p) => p.level === 'error'),
    warnings: count((p) => p.level === 'warning'),
    brokenLinks: count((p) => sectionOf(p) === 'broken-link'),
    uncoveredUrls: count((p) => p.rule === 'migration-uncovered'),
    known: problems.length - all.length,
  };
}

/**
 * A Markdown table cell: no line breaks, no raw HTML, and `\`, `|`, `[`, `]` escaped in one pass (a backslash in site
 * content can then never cancel the escape of a pipe), so content cannot break a column or add links and images.
 */
const cell = (s: string) => s.replace(/\r?\n|\r/g, ' ').replace(/</g, '&lt;').replace(/[\\|[\]]/g, '\\$&');

/** The Markdown section appended to the GitHub step summary. */
export function stepSummary(problems: readonly CheckedProblem[], { score, pages, oldUrls }: SiteResult): string {
  const t = totals(problems);
  const all = fresh(problems);
  const head = [
    '## AstroSuite SEO',
    '',
    ...(score === null ? [] : [`**SEO score: ${score}/100** (average of ${pages.length} ${pages.length === 1 ? 'page' : 'pages'}, not a Google score)`, '']),
    ...(oldUrls ? [`${oldUrls.covered} of ${oldUrls.total} old URLs covered.`, ''] : []),
    '| Errors | Warnings | Broken links | Uncovered old URLs | Known (baseline) |',
    '|---|---|---|---|---|',
    `| ${t.errors} | ${t.warnings} | ${t.brokenLinks} | ${t.uncoveredUrls} | ${t.known} |`,
    '',
  ];
  if (!all.length) return [...head, 'No new SEO problems.', ''].join('\n');
  const rows = all.slice(0, MAX_ROWS).map((p) => `| ${p.level} | ${cell(p.rule)} | ${cell(p.page)} | ${cell(p.message)} |`);
  const more = all.length - MAX_ROWS;
  const tail = more > 0 ? ['', `...and ${more} more new problems.`] : [];
  return [...head, '| Level | Rule | Page | Message |', '|---|---|---|---|', ...rows, ...tail, ''].join('\n');
}

export function jsonReport(problems: readonly CheckedProblem[], { score, pages, oldUrls }: SiteResult): JsonReport {
  return {
    version: REPORT_VERSION,
    score,
    pages: pages.length,
    ...(oldUrls ? { oldUrls } : {}),
    totals: totals(problems),
    problems: problems.map((p) => ({
      key: p.keys[0] ?? '',
      ...(p.keys.length > 1 ? { keys: p.keys } : {}),
      rule: p.rule,
      level: p.level,
      page: p.page,
      message: p.message,
      known: p.known,
      ...(p.suggestion === undefined ? {} : { suggestion: p.suggestion }),
    })),
  };
}

async function writeJson(problems: readonly CheckedProblem[], path: string, { root, result }: ReportContext): Promise<void> {
  const file = await pathInsideRoot(root, path, () => new Error(`[astrosuite-seo] report.json ${path} is outside the project root.`));
  await writeFileInside(file, `${JSON.stringify(jsonReport(problems, result), null, 2)}\n`);
}

async function writeHtml(problems: readonly CheckedProblem[], path: string, { root, publicDirs, siteName, result }: ReportContext): Promise<void> {
  const file = await pathInsideRoot(root, path, () => new Error(`[astrosuite-seo] report.html ${path} is outside the project root.`));
  const deployed = await Promise.all(publicDirs.map((folder) => realTarget(folder)));
  if (deployed.some((folder) => isInside(folder, file))) {
    throw new Error(`[astrosuite-seo] report.html ${path} is in a folder that is deployed with the site, so anyone could read it. Use a path outside it, like seo-report.html.`);
  }
  await writeFileInside(file, htmlReport({ siteName, date: new Date(), result, problems }));
}

/** Prints GitHub annotations, appends the step summary and writes the JSON and HTML reports, as configured. */
export async function writeReport(problems: readonly CheckedProblem[], options: ReportOptions, context: ReportContext): Promise<void> {
  if (options.json !== false) await writeJson(problems, options.json, context);
  if (options.html !== false) await writeHtml(problems, options.html, context);
  if (!options.github) return;
  const lines = annotations(problems);
  if (lines.length) context.print(`${lines.join('\n')}\n`);
  const summary = context.env.GITHUB_STEP_SUMMARY;
  if (summary) await appendFile(summary, `${stepSummary(problems, context.result)}\n`);
}
