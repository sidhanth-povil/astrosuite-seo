import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import type { AstroIntegration, AstroIntegrationLogger } from 'astro';
import { build as astroBuild } from 'astro';
import { parse } from 'node-html-parser';
import { afterEach, describe, expect, test } from 'vitest';
import type { CheckedProblem } from '../src/build/problems';
import { htmlReport } from '../src/build/report-html';
import { runBuildChecks } from '../src/build/run';
import { siteScore } from '../src/build/score';
import { resolveConfig, type SeoOptions } from '../src/config';
import seo from '../src/index';

const problem = (extra: Partial<CheckedProblem> = {}): CheckedProblem => ({
  rule: 'title-long',
  level: 'warning',
  page: '/',
  message: 'Title is 70 characters',
  keys: [],
  line: '',
  fails: false,
  known: false,
  ...extra,
});

describe('the score', () => {
  test('is 100 only without any problem, and null when no page was audited', () => {
    expect(siteScore(['/', '/a/'], [])).toBe(100);
    expect(siteScore([], [])).toBeNull();
    // One small problem on a large site: 99.995 must not be shown as 100.
    expect(siteScore(Array.from({ length: 1000 }, (_, n) => `/${n}/`), [problem({ page: '/1/' })])).toBe(99);
  });

  test('is an average per page, so the same problem costs a small site more', () => {
    const missing = problem({ rule: 'title-missing', level: 'error' });
    expect(siteScore(['/'], [missing])).toBe(80);
    expect(siteScore(['/', '/a/', '/b/', '/c/'], [missing])).toBe(95);
  });

  test('counts a rule once per page and never drops a page below 0', () => {
    const link = problem({ rule: 'broken-link' });
    expect(siteScore(['/'], [link, link, link])).toBe(80);
    const all = ['title-missing', 'description-missing', 'structured-data-invalid', 'broken-link', 'broken-image', 'h1-missing'].map((rule) => problem({ rule }));
    expect(siteScore(['/', '/a/'], all)).toBe(50);
  });

  test('does not depend on levels, strict mode or the baseline', () => {
    const loose = siteScore(['/'], [problem({ rule: 'broken-link' }), problem()]);
    expect(loose).toBe(75);
    expect(siteScore(['/'], [problem({ rule: 'broken-link', level: 'error', fails: true }), problem({ level: 'error' })])).toBe(loose);
    expect(siteScore(['/'], [problem({ rule: 'broken-link', known: true }), problem({ known: true })])).toBe(loose);
  });

  test('leaves out old URLs and pages that are not scored', () => {
    expect(siteScore(['/'], [problem({ rule: 'migration-uncovered' }), problem({ rule: 'migration-homepage' }), problem({ page: '/hidden/' })])).toBe(100);
  });
});

const base = { siteName: 'x.test', date: new Date('2026-12-20T12:00:00Z'), result: { score: 88, pages: ['/a/', '/b/', '/c/', '/d/'], off: [] as string[] } };
const text = (html: string, selector: string) => parse(html).querySelectorAll(selector).map((e) => e.textContent.replace(/\s+/g, ' ').trim());

/** Runs the report's own script on its markup, with the few DOM methods the parser lacks. */
function runScript(html: string) {
  const dom = parse(html);
  const handlers = new Map<unknown, () => void>();
  for (const element of dom.querySelectorAll('*')) {
    const { classList } = element;
    Object.assign(classList, { toggle: (name: string, on: boolean) => (on ? classList.add(name) : classList.remove(name)) });
    Object.assign(element, { addEventListener: (type: string, run: () => void) => type === 'click' && handlers.set(element, run) });
  }
  const document = { querySelectorAll: (s: string) => dom.querySelectorAll(s), getElementById: (id: string) => dom.querySelector(`#${id}`) };
  runInNewContext(/<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? '', { document });
  const isHidden = (e: { classList: { contains(name: string): boolean } }) => e.classList.contains('is-hidden');
  return {
    click: (selector: string) => handlers.get(dom.querySelector(selector))?.(),
    /** The count shown, then each visible page with `+` for a visible problem and `-` for a hidden one. */
    state: () => [
      dom.querySelector('#visible-count')?.textContent,
      ...dom.querySelectorAll('tbody').filter((g) => !isHidden(g)).map((g) => `${g.querySelector('.group-toggle')?.textContent} ${g.querySelectorAll('.finding-row').map((row) => (isHidden(row) ? '-' : '+')).join('')}`),
    ],
  };
}

describe('the HTML report', () => {
  test('groups problems by page, the page with the most errors first and errors before warnings', () => {
    const html = htmlReport({
      ...base,
      problems: [problem({ page: '/a/' }), problem({ page: '/b/' }), problem({ page: '/b/', rule: 'title-missing', level: 'error' }), problem({ page: '/a/', known: true, rule: 'h1-missing' })],
    });
    expect(text(html, '.group-toggle')).toEqual(['/b/', '/a/']);
    expect(text(html, '.level-cell')).toEqual(['error', 'warning', 'warning', 'known']);
    expect(text(html, '.total-value')).toEqual(['4', '1', '2', '1']);
    expect(text(html, '.score-value')).toEqual(['88']);
    expect(html).toContain('--err:25.00%;--warn:25.00%;--ok:50.00%;--mark:50.00%');
    expect(html).toContain('Built on 20 December 2026.');
  });

  test('the bar only counts scored pages: not a noindex page with a broken link, nor the old URL warning on the homepage', () => {
    const problems = [problem({ page: '/a/' }), problem({ page: '/noindex/', rule: 'broken-link', level: 'error' }), problem({ page: '/b/', rule: 'migration-homepage' })];
    const html = htmlReport({ ...base, problems });
    expect(html).toContain('aria-label="0 pages with errors, 1 with only warnings or known problems, 3 without problems"');
    expect(html).toContain('--err:0.00%;--warn:25.00%;--ok:75.00%;--mark:25.00%');
    expect(text(html, '.finding-row')).toHaveLength(3);
  });

  test('its script filters by level, and opens and closes a page', () => {
    const html = htmlReport({ ...base, problems: [problem({ page: '/a/', level: 'error' }), problem({ page: '/a/' }), problem({ page: '/b/' }), problem({ page: '/c/', known: true })] });
    const { click, state } = runScript(html);
    expect(state()).toEqual(['4 problems', '/a/ ++', '/b/ +', '/c/ +']);
    click('[data-filter=error]');
    expect(state()).toEqual(['1 problem', '/a/ +-']);
    click('[data-filter=known]');
    expect(state()).toEqual(['1 problem', '/c/ +']);
    click('[data-filter=all]');
    click('.group-row');
    expect(state()).toEqual(['4 problems', '/a/ --', '/b/ +', '/c/ +']);
    click('.group-row');
    expect(state()).toEqual(['4 problems', '/a/ ++', '/b/ +', '/c/ +']);
  });

  test('site content stays text: no element, attribute or script comes out of a path, message, suggestion or name', () => {
    const evil = `"><img src=x onerror=alert(1)></script><script>alert(2)</script>'`;
    const problems = [problem({ page: evil, message: evil, rule: evil }), problem({ rule: 'migration-uncovered', page: evil, suggestion: evil }), problem({ rule: 'migration-target', page: evil, message: evil })];
    const build = (s: string) => parse(htmlReport({ ...base, siteName: s, result: { ...base.result, off: [s], oldUrls: { total: 2, covered: 0 } }, problems: problems.map((p) => ({ ...p, page: s, message: s, rule: p.rule === evil ? s : p.rule, suggestion: p.suggestion && s })) }));
    const shape = (root: ReturnType<typeof build>) => root.querySelectorAll('*').map((e) => [e.tagName, Object.keys(e.attributes)]);
    expect(shape(build(evil))).toEqual(shape(build('plain')));
    expect(build(evil).querySelectorAll('.finding-row td')[1]?.textContent).toContain('onerror=alert(1)');
  });

  test('loads nothing, and its policy allows exactly the script it carries', () => {
    const html = htmlReport({ ...base, problems: [problem()] });
    expect(html).not.toMatch(/https?:|\bsrc=|url\(|@import|<link/);
    const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? '';
    expect(script).toContain('addEventListener');
    expect(html).toContain(`script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'`);
  });

  test('old URLs have their own section, and only with the migration guard', () => {
    const problems = [
      problem({ rule: 'migration-uncovered', page: '/old/', suggestion: '/new/' }),
      problem({ rule: 'migration-target', page: '/gone/', message: 'Old URL leads nowhere: its redirect ends at /x/' }),
      problem({ rule: 'migration-homepage', page: '/', message: '4 old URLs redirect to the homepage' }),
    ];
    const html = htmlReport({ ...base, result: { ...base.result, oldUrls: { total: 58, covered: 56 } }, problems });
    expect(text(html, '.coverage-summary')).toEqual(['56 of 58old URLs covered. 2 without a page:']);
    expect(text(html, '.coverage-item')).toEqual(['/old/closest page: /new/', '/gone/Old URL leads nowhere: its redirect ends at /x/']);
    expect(text(html, '.finding-row')).toHaveLength(1);
    expect(htmlReport({ ...base, problems: [] })).not.toContain('id="coverage"');
  });

  test('says so when there is no score, no problem, or a check is off', () => {
    const html = htmlReport({ ...base, result: { score: null, pages: [], off: ['SEO audit'] }, problems: [] });
    expect(html).toContain('No page was audited, so there is no score.');
    expect(html).toContain('No problems found on the pages.');
    expect(htmlReport({ ...base, result: { score: null, pages: [], off: ['SEO audit', 'link check'] }, problems: [] })).toContain('so no page was checked.');
    expect(text(html, '.off-rule')).toEqual(['SEO audit']);
    expect(htmlReport({ ...base, problems: [] })).not.toContain('Checks turned off</h2>');
  });
});

let root: string | undefined;
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
  root = undefined;
});

const PAGE = (body: string, head = '') => `<html lang="en"><head><title>Home</title>${head}</head><body><h1>Hi</h1>${body}</body></html>`;

/** Runs the build checks on `dist/` of a project folder, and returns the log. */
async function build(options: SeoOptions, files: Record<string, string>, env = {}) {
  root ??= await mkdtemp(join(tmpdir(), 'astrosuite-seo-html-'));
  await mkdir(join(root, 'public'), { recursive: true });
  for (const [name, html] of Object.entries(files)) {
    await mkdir(join(root, 'dist', name), { recursive: true });
    await writeFile(join(root, 'dist', name, 'index.html'), html);
  }
  const log: string[] = [];
  const add = (m: string) => void log.push(m);
  const config = resolveConfig({ site: { name: 'S' }, llms: false, sitemap: false, ...options }, { site: 'https://x.test' }, env);
  const run = runBuildChecks(config, pathToFileURL(`${root}/dist/`), '/', { info: add, warn: add, error: add } as unknown as AstroIntegrationLogger, { root, publicDir: join(root, 'public'), redirects: [] });
  const error = await run.then(() => undefined, (e: Error) => e.message);
  return { log, error, read: (file: string) => readFile(join(root as string, file), 'utf8') };
}

describe('a build', () => {
  test('writes no HTML report unless asked', async () => {
    const { log } = await build({}, { '.': PAGE('') });
    expect(await readdir(root as string)).toEqual(['dist', 'public']);
    expect(log.filter((l) => l.startsWith('SEO score: '))).toHaveLength(1);
    expect(log.join()).not.toContain('report written');
  });

  test('gives the same score in the log, JSON and HTML, in strict mode too, and writes both before failing', async () => {
    const files = { '.': PAGE('<a href="/missing/">x</a>'), hidden: PAGE('', '<meta name="robots" content="noindex">'), 404: PAGE('') };
    const report = { json: 'r/seo.json', html: 'r/seo.html' };
    const loose = await build({ report }, files);
    const before = JSON.parse(await loose.read('r/seo.json'));
    const strict = await build({ report, linkCheck: { failOnBroken: true }, audit: { failOnError: true } }, files);
    expect(loose.error).toBeUndefined();
    expect(strict.error).toMatch(/Build failed/);
    const after = JSON.parse(await strict.read('r/seo.json'));
    expect(after.score).toBe(before.score);
    expect(after.pages).toBe(1);
    expect(after.score).toBeLessThan(100);
    expect(strict.log).toContain(`SEO score: ${after.score}/100 (average of 1 page, not a Google score).`);
    expect(text(await strict.read('r/seo.html'), '.score-value')).toEqual([String(after.score)]);
  });

  test('gives no score when the audit is off or ignores every page, and lists what is off', async () => {
    const report = { json: 'seo.json', html: 'seo.html' };
    const off = await build({ report, audit: false, linkCheck: { images: false, anchors: false } }, { '.': PAGE('') });
    expect(JSON.parse(await off.read('seo.json'))).toMatchObject({ score: null, pages: 0 });
    expect(off.log.join()).not.toContain('SEO score');
    expect(text(await off.read('seo.html'), '.off-rule')).toEqual(['SEO audit', 'broken-anchor', 'broken-image']);
    const ignored = await build({ report, audit: { ignore: ['/'] } }, {});
    expect(JSON.parse(await ignored.read('seo.json')).score).toBeNull();
    const rules = await build({ report, audit: { minWords: false, rules: { 'h1-missing': 'off', 'title-long': 'warn' } }, linkCheck: false }, {});
    expect(text(await rules.read('seo.html'), '.off-rule')).toEqual(['h1-missing', 'thin-content', 'link check']);
  });

  test('counts old URLs by address, with a dead redirect as not covered', async () => {
    const urls = ['https://a.test/', 'https://b.test/', '/old/', '/gone/'];
    await build({}, { '.': PAGE('') });
    await writeFile(join(root as string, 'public/_redirects'), '/gone/ /nowhere/ 301\n');
    const { read } = await build({ report: { json: 'seo.json' }, migration: { urls } }, {});
    const json = JSON.parse(await read('seo.json'));
    expect(json.problems.map((p: { rule: string }) => p.rule)).toEqual(expect.arrayContaining(['migration-uncovered', 'migration-target']));
    expect(json.oldUrls).toEqual({ total: 3, covered: 1 });
    const all = await build({ migration: { urls: urls.slice(0, 2) } }, {});
    expect(all.log).toContain('Migration guard: the old URL path is covered.');
  });

  test('refuses an HTML report that would be deployed or lies outside the project', async () => {
    await build({}, { '.': PAGE('') });
    await symlink(join(root as string, 'dist'), join(root as string, 'link'));
    for (const html of ['dist/seo.html', 'dist/a/b.html', './public/seo.html', 'link/seo.html']) {
      expect((await build({ report: { html } }, {})).error, html).toMatch(/is in a folder that is deployed with the site/);
    }
    expect((await build({ report: { html: '../seo.html' } }, {})).error).toMatch(/report\.html \.\.\/seo\.html is outside the project root/);
    expect((await build({ report: { html: 'dist-report/seo.html' } }, {})).error).toBeUndefined();
    expect(await readdir(join(root as string, 'dist'))).toEqual(['index.html']);
    expect(() => resolveConfig({ site: { name: 'S' }, report: { html: '' } }, {}, {})).toThrow(/report/);
    expect(() => resolveConfig({ site: { name: 'S' }, report: { json: 'r/seo.txt', html: './r/seo.txt' } }, {}, {})).toThrow(/Must not be the same file as json/);
  });

  test('in a real Astro build with a server, refuses the whole output folder and src/pages', async () => {
    // Astro resolves its own packages from the project, so this project lives inside this package.
    root = await mkdtemp(fileURLToPath(new URL('./fixtures/tmp-', import.meta.url)));
    const project = root;
    await mkdir(join(project, 'src/pages'), { recursive: true });
    await writeFile(join(project, 'package.json'), '{"type":"module"}');
    await writeFile(join(project, 'server.mjs'), 'export const createExports = () => ({});');
    await writeFile(join(project, 'src/pages/index.astro'), `---\nexport const prerender = true;\n---\n${PAGE('')}`);
    const adapter: AstroIntegration = {
      name: 'test-adapter',
      hooks: {
        'astro:config:done': ({ setAdapter }) =>
          setAdapter({ name: 'test-adapter', serverEntrypoint: join(project, 'server.mjs'), supportedAstroFeatures: { staticOutput: 'stable', serverOutput: 'stable', hybridOutput: 'stable' } }),
      },
    };
    const run = (html: string) =>
      astroBuild({ root: project, site: 'https://x.test', logLevel: 'silent', output: 'server', adapter, integrations: [seo({ indexable: true, report: { github: false, html } })] });
    await expect(run('dist/seo.html')).rejects.toThrow(/is in a folder that is deployed with the site/);
    await expect(run('src/pages/seo.html')).rejects.toThrow(/is in a folder that is deployed with the site/);
    expect(await readdir(join(project, 'src/pages'))).toEqual(['index.astro']);
    await run('seo.html');
    expect(await readdir(project)).toContain('seo.html');
  }, 60_000);
});
