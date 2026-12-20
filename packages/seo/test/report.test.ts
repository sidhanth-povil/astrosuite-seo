import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AstroIntegrationLogger } from 'astro';
import { afterEach, expect, test, vi } from 'vitest';
import type { CheckedProblem } from '../src/build/problems';
import { annotations, escapeData, escapeProperty, jsonReport, stepSummary, totals, writeReport } from '../src/build/report';
import { runBuildChecks } from '../src/build/run';
import { resolveConfig, type SeoOptions } from '../src/config';

let dir: string | undefined;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

const problem = (extra: Partial<CheckedProblem> = {}): CheckedProblem => ({
  rule: 'title-long',
  level: 'warning',
  page: '/',
  message: 'Title is 70 characters',
  keys: ['title-long|/|'],
  line: 'Warning on /: Title is 70 characters [title-long]',
  fails: false,
  known: false,
  ...extra,
});

const noop = () => {};
const result = { score: 95, pages: ['/'], off: [] };
const site = { siteName: 'x.test', publicDirs: [], result };

test('escapes annotation data and properties exactly as GitHub requires', () => {
  expect(escapeData('100%\r\n::error::x')).toBe('100%25%0D%0A::error::x');
  expect(escapeProperty('a:b,c%\n')).toBe('a%3Ab%2Cc%25%0A');
});

test('one annotation per new problem: errors and failing problems are ::error, the rest ::warning', () => {
  const lines = annotations([
    problem({ rule: 'title-missing', level: 'error', message: 'Missing <title>' }),
    problem({ rule: 'broken-link', page: '/a/', message: 'Broken link: /b/', fails: true }),
    problem(),
    problem({ rule: 'h1-missing', known: true }),
  ]);
  expect(lines).toEqual([
    '::error title=SEO title-missing::/: Missing <title>',
    '::error title=SEO broken-link::/a/: Broken link: /b/',
    '::warning title=SEO title-long::/: Title is 70 characters',
  ]);
});

test('site content cannot inject a workflow command through an annotation', () => {
  const evil = problem({ page: '/x/\n::add-mask::', message: 'Title "a\r\n::error title=pwned::owned" is long', rule: 'title-long,x:y' });
  const [line] = annotations([evil]);
  expect(line).toBe('::warning title=SEO title-long%2Cx%3Ay::/x/%0A::add-mask::: Title "a%0D%0A::error title=pwned::owned" is long');
  expect(line?.split('\n')).toHaveLength(1);
});

test('annotations are capped at 50 plus one summary line', () => {
  const lines = annotations(Array.from({ length: 53 }, (_, n) => problem({ page: `/${n}/` })));
  expect(lines).toHaveLength(51);
  expect(lines[50]).toBe('::warning title=SEO::...and 3 more new SEO problems');
});

test('totals count new problems by level and kind, and known ones apart', () => {
  const t = totals([
    problem({ level: 'error' }),
    problem({ rule: 'broken-link', fails: true }),
    problem({ rule: 'migration-uncovered' }),
    problem({ known: true }),
    problem({ rule: 'broken-link', known: true }),
  ]);
  expect(t).toEqual({ errors: 1, warnings: 2, brokenLinks: 1, uncoveredUrls: 1, known: 2 });
});

test('step summary cells escape backslashes before pipes and neutralise links and images (SEC-9, RPT-1)', () => {
  const md = stepSummary([problem({ page: '/a\\|b/', message: 'x \\| y ![img](https://evil.test/p.png) [a](https://evil.test)' })], result);
  expect(md).toContain('| warning | title-long | /a\\\\\\|b/ | x \\\\\\| y !\\[img\\](https://evil.test/p.png) \\[a\\](https://evil.test) |');
});

test('the step summary has the totals and a table of new problems with escaped cells', () => {
  const md = stepSummary([problem({ page: '/a|b/', message: 'Line one\nline <two> | three' }), problem({ known: true })], result);
  expect(md).toContain('| Errors | Warnings | Broken links | Uncovered old URLs | Known (baseline) |');
  expect(md).toContain('| 0 | 1 | 0 | 0 | 1 |');
  expect(md).toContain('| warning | title-long | /a\\|b/ | Line one line &lt;two> \\| three |');
  expect(md.split('\n').filter((l) => l.startsWith('| warning'))).toHaveLength(1);
});

test('the step summary starts with the score and the old URLs, and leaves out what was not checked', () => {
  const md = stepSummary([], { score: 88, pages: Array.from({ length: 24 }, (_, n) => `/${n}/`), off: [], oldUrls: { total: 58, covered: 55 } });
  expect(md).toContain('**SEO score: 88/100** (average of 24 pages, not a Google score)');
  expect(md).toContain('55 of 58 old URLs covered.');
  const none = stepSummary([], { score: null, pages: [], off: ['SEO audit'] });
  expect(none).not.toContain('SEO score');
  expect(none).not.toContain('old URLs covered');
});

test('the step summary table stops at 50 rows and says so; no table without new problems', () => {
  const md = stepSummary(Array.from({ length: 52 }, (_, n) => problem({ page: `/${n}/` })), result);
  expect(md.split('\n').filter((l) => l.startsWith('| warning'))).toHaveLength(50);
  expect(md).toContain('...and 2 more new problems.');
  expect(stepSummary([problem({ known: true })], result)).toContain('No new SEO problems.');
});

test('the JSON report lists every problem, known ones included', () => {
  const report = jsonReport([problem(), problem({ rule: 'img-alt-missing', keys: ['img-alt-missing|/|a.png', 'img-alt-missing|/|b.png'], known: true })], result);
  expect(report).toEqual({
    version: 1,
    score: 95,
    pages: 1,
    totals: { errors: 0, warnings: 1, brokenLinks: 0, uncoveredUrls: 0, known: 1 },
    problems: [
      { key: 'title-long|/|', rule: 'title-long', level: 'warning', page: '/', message: 'Title is 70 characters', known: false },
      { key: 'img-alt-missing|/|a.png', keys: ['img-alt-missing|/|a.png', 'img-alt-missing|/|b.png'], rule: 'img-alt-missing', level: 'warning', page: '/', message: 'Title is 70 characters', known: true },
    ],
  });
});


test('writeReport prints annotations, appends the step summary and writes the JSON file', async () => {
  dir = await mkdtemp(join(tmpdir(), 'astrosuite-seo-report-'));
  const summary = join(dir, 'summary.md');
  await writeFile(summary, 'before\n');
  const out: string[] = [];
  await writeReport([problem()], { json: 'reports/seo.json', html: false, github: true }, { ...site, root: dir, env: { GITHUB_STEP_SUMMARY: summary }, print: (s) => out.push(s) });
  expect(out.join('')).toBe('::warning title=SEO title-long::/: Title is 70 characters\n');
  const md = await readFile(summary, 'utf8');
  expect(md.startsWith('before\n')).toBe(true);
  expect(md).toContain('| warning | title-long | / |');
  expect(JSON.parse(await readFile(join(dir, 'reports/seo.json'), 'utf8')).problems).toHaveLength(1);
});

test('writeReport does nothing for GitHub when github is off, and skips the summary without GITHUB_STEP_SUMMARY', async () => {
  dir = await mkdtemp(join(tmpdir(), 'astrosuite-seo-report-'));
  const out: string[] = [];
  await writeReport([problem()], { json: false, html: false, github: false }, { ...site, root: dir, env: { GITHUB_STEP_SUMMARY: join(dir, 's.md') }, print: (s) => out.push(s) });
  expect(out).toEqual([]);
  await writeReport([problem()], { json: false, html: false, github: true }, { ...site, root: dir, env: {}, print: noop });
  await expect(readFile(join(dir, 's.md'), 'utf8')).rejects.toThrow();
});

test('the JSON report path must stay inside the project root', async () => {
  dir = await mkdtemp(join(tmpdir(), 'astrosuite-seo-report-'));
  for (const json of ['../seo.json', '/etc/seo.json', 'a/../../seo.json']) {
    await expect(writeReport([], { json, html: false, github: false }, { ...site, root: dir, env: {}, print: noop })).rejects.toThrow(
      /\[astrosuite-seo\] report\.json .* is outside the project root/,
    );
  }
});

test('the report option: on by default with github following GITHUB_ACTIONS, json off; bad values rejected', () => {
  const opts = { site: { name: 'S' } };
  expect(resolveConfig(opts, {}, {}).report).toEqual({ json: false, html: false, github: false });
  expect(resolveConfig(opts, {}, { GITHUB_ACTIONS: 'true' }).report).toEqual({ json: false, html: false, github: true });
  expect(resolveConfig({ ...opts, report: { github: false } }, {}, { GITHUB_ACTIONS: 'true' }).report).toEqual({ json: false, html: false, github: false });
  expect(resolveConfig({ ...opts, report: { json: 'seo-report.json' } }, {}, {}).report).toEqual({ json: 'seo-report.json', html: false, github: false });
  expect(resolveConfig({ ...opts, report: false }, {}, { GITHUB_ACTIONS: 'true' }).report).toBe(false);
  expect(() => resolveConfig({ ...opts, report: { json: '' } }, {}, {})).toThrow(/report/);
});

/** A site with one page: no description (error), a broken link to /missing/, one image without alt. */
const HTML = '<html lang="en"><head><title>Home</title><meta name="viewport" content="width=device-width"><meta property="og:image" content="https://x.test/og.png"><link rel="canonical" href="https://x.test/"></head><body><h1>Hi</h1><img src="a.png"><a href="/missing/">x</a></body></html>';

async function runChecks(options: SeoOptions, root: string) {
  const logger = { info: noop, warn: noop, error: noop } as unknown as AstroIntegrationLogger;
  const config = resolveConfig({ site: { name: 'S' }, llms: false, sitemap: false, ...options }, { site: 'https://x.test' }, {});
  return runBuildChecks(config, pathToFileURL(`${root}/`), '/', logger, { root, publicDir: join(root, 'public'), redirects: [] });
}

test('the build writes the report before failing, with known baseline problems marked', async () => {
  dir = await mkdtemp(join(tmpdir(), 'astrosuite-seo-report-'));
  await writeFile(join(dir, 'index.html'), HTML);
  await writeFile(join(dir, 'seo-baseline.json'), JSON.stringify({ version: 1, issues: ['img-alt-missing|/|a.png'] }));
  const out: string[] = [];
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation((s) => (out.push(String(s)), true));
  const options: SeoOptions = { baseline: {}, audit: { failOnError: true, minWords: false }, linkCheck: { failOnBroken: true, images: false }, report: { json: 'seo-report.json', github: true } };
  try {
    await expect(runChecks(options, dir)).rejects.toThrow(/Build failed: 1 broken link\(s\), 1 SEO error\(s\)\./);
  } finally {
    spy.mockRestore();
  }
  const report = JSON.parse(await readFile(join(dir, 'seo-report.json'), 'utf8'));
  expect(report.totals).toEqual({ errors: 2, warnings: 0, brokenLinks: 1, uncoveredUrls: 0, known: 1 });
  expect(report.problems.map((p: { key: string; known: boolean }) => [p.key, p.known])).toEqual([
    ['broken-link|/|/missing/', false],
    ['description-missing|/|', false],
    ['img-alt-missing|/|a.png', true],
  ]);
  const annotationLines = out.join('').split('\n').filter((l) => l.startsWith('::'));
  expect(annotationLines).toEqual([
    '::error title=SEO broken-link::/: Broken link: /missing/',
    expect.stringMatching(/^::error title=SEO description-missing::\/: /),
  ]);
});

test('the JSON report path may not leave the project root through a symlink (SEC-8)', async () => {
  dir = await mkdtemp(join(tmpdir(), 'astrosuite-seo-report-'));
  const outside = await mkdtemp(join(tmpdir(), 'astrosuite-seo-out-'));
  try {
    await symlink(outside, join(dir, 'link'));
    await expect(writeReport([], { json: 'link/sub/seo.json', html: false, github: false }, { ...site, root: dir, env: {}, print: noop })).rejects.toThrow(
      /\[astrosuite-seo\] report\.json link\/sub\/seo\.json is outside the project root/,
    );
    await expect(readFile(join(outside, 'sub/seo.json'), 'utf8')).rejects.toThrow();
    await symlink(join(outside, 'not-yet.json'), join(dir, 'dangling.json'));
    await expect(writeReport([], { json: 'dangling.json', html: false, github: false }, { ...site, root: dir, env: {}, print: noop })).rejects.toThrow(
      /\[astrosuite-seo\] report\.json dangling\.json is outside the project root/,
    );
    await expect(readFile(join(outside, 'not-yet.json'), 'utf8')).rejects.toThrow();
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
});
