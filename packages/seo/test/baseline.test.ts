import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AstroIntegrationLogger } from 'astro';
import { afterEach, expect, test } from 'vitest';
import { problemKey } from '../src/build/baseline';
import { runBuildChecks } from '../src/build/run';
import { checkStructuredData } from '../src/build/structured-data';
import { resolveConfig, type SeoOptions } from '../src/config';
import type { Page } from '../src/build/html';

let dir: string | undefined;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

const page = (path: string, extra: Partial<Page> = {}): Page =>
  ({ path, title: 'T', description: undefined, h1Count: 1, lang: 'en', imagesWithoutAlt: [], imageAlts: [], wordCount: 500, links: [], jsonLd: [], noindex: false, ...extra }) as Page;

/** A site with one page: no description (error), a broken link to /missing/, one image without alt (count in message). */
const HTML = '<html lang="en"><head><title>Home</title><meta name="viewport" content="width=device-width"><meta property="og:image" content="https://x.test/og.png"><link rel="canonical" href="https://x.test/"></head><body><h1>Hi</h1><img src="a.png"><a href="/missing/">x</a></body></html>';

async function setup(baseline?: string, html = HTML) {
  dir = await mkdtemp(join(tmpdir(), 'astrosuite-seo-baseline-'));
  await writeFile(join(dir, 'index.html'), html);
  if (baseline !== undefined) await writeFile(join(dir, 'seo-baseline.json'), baseline);
  return dir;
}

async function run(root: string, options: SeoOptions, env: Record<string, string> = {}) {
  const info: string[] = [];
  const warn: string[] = [];
  const logger = { info: (m: string) => info.push(m), warn: (m: string) => warn.push(m), error: () => {} } as unknown as AstroIntegrationLogger;
  const config = resolveConfig({ site: { name: 'S' }, llms: false, sitemap: false, ...options }, { site: 'https://x.test' }, env);
  const result = runBuildChecks(config, pathToFileURL(`${root}/`), '/', logger, { root, publicDir: join(root, 'public'), redirects: [] });
  return { result, info, warn };
}

const strict: SeoOptions = { baseline: {}, audit: { failOnError: true, minWords: false }, linkCheck: { failOnBroken: true, images: false } };
const ALL = ['broken-link|/|/missing/', 'description-missing|/|', 'img-alt-missing|/|a.png'];

test('keys leave out messages with counts and use a stable detail id', () => {
  expect(problemKey('img-alt-missing', '/a/')).toBe('img-alt-missing|/a/|');
  expect(problemKey('broken-link', '/a/', '/b/')).toBe('broken-link|/a/|/b/');
  const issues = checkStructuredData(page('/p/', { jsonLd: ['{bad', '{"@type":"Event"}'] }));
  expect(issues.map((i) => i.detail)).toEqual([undefined, 'Event.name', 'Event.startDate', 'Event.location']);
});

test('known problems never fail the build; one info line counts them', async () => {
  const root = await setup(JSON.stringify({ version: 1, issues: ALL }));
  const { result, info, warn } = await run(root, strict);
  await expect(result).resolves.toBeDefined();
  expect(info).toContain('3 known issues from seo-baseline.json');
  expect(warn).toEqual([]);
  // Known problems still exist, so the all-clear lines would be false (TG-BL-V1).
  expect(info).not.toContain('No broken internal links.');
  expect(info.some((m) => m.startsWith('SEO audit passed'))).toBe(false);
});

test('new problems are reported and fail; fixed baseline entries are counted', async () => {
  const original = JSON.stringify({ version: 1, issues: ['img-alt-missing|/|a.png', 'title-missing|/gone/|', 'title-missing|/old/|'] });
  const root = await setup(original);
  const { result, info, warn } = await run(root, strict);
  await expect(result).rejects.toThrow(/Build failed: 1 broken link\(s\), 1 SEO error\(s\)/);
  // A normal build never writes the baseline, or new problems would be accepted silently.
  expect(await readFile(join(root, 'seo-baseline.json'), 'utf8')).toBe(original);
  expect(warn).toContain('Broken link on /: /missing/');
  expect(warn.some((m) => m.includes('[img-alt-missing]'))).toBe(false);
  expect(info).toContain('1 known issue from seo-baseline.json');
  // 1 known and 2 gone, so a swapped "known" and "fixed" filter gives different numbers.
  expect(info).toContain('2 baseline issues fixed; update the baseline to lock them in');
});

test('one fixed baseline entry uses the singular', async () => {
  const root = await setup(JSON.stringify({ version: 1, issues: [...ALL, 'title-missing|/gone/|'] }));
  const { result, info } = await run(root, strict);
  await expect(result).resolves.toBeDefined();
  expect(info).toContain('3 known issues from seo-baseline.json');
  expect(info).toContain('1 baseline issue fixed; update the baseline to lock it in');
});

test('SEO_BASELINE=update writes the sorted problem list and does not fail', async () => {
  const root = await setup();
  const { result, info } = await run(root, strict, { SEO_BASELINE: 'update' });
  await expect(result).resolves.toBeDefined();
  const text = await readFile(join(root, 'seo-baseline.json'), 'utf8');
  expect(JSON.parse(text)).toEqual({ version: 1, issues: ALL });
  expect(text).toBe(`${JSON.stringify({ version: 1, issues: ALL }, null, 2)}\n`);
  expect(info).toContain('Wrote 3 issues to seo-baseline.json.');
});

test('update mode overwrites a corrupted baseline instead of failing on it', async () => {
  const root = await setup('not json');
  const { result } = await run(root, strict, { SEO_BASELINE: 'update' });
  await expect(result).resolves.toBeDefined();
  expect(JSON.parse(await readFile(join(root, 'seo-baseline.json'), 'utf8')).issues).toEqual(ALL);
});

test('a missing baseline file warns with the command to create it and never writes one', async () => {
  const root = await setup();
  const { result, warn } = await run(root, { ...strict, baseline: { path: 'ci/base.json' } });
  await expect(result).rejects.toThrow(/Build failed/);
  expect(warn).toContainEqual(expect.stringContaining('ci/base.json not found'));
  expect(warn).toContainEqual(expect.stringContaining('SEO_BASELINE=update astro build'));
  await expect(readFile(join(root, 'ci/base.json'), 'utf8')).rejects.toThrow();
});

test('a corrupted baseline file is a clear error', async () => {
  for (const bad of ['{oops', '{"version":1,"issues":"x"}', '[]', '{"version":2,"issues":[]}']) {
    const root = await setup(bad);
    const { result } = await run(root, strict);
    await expect(result).rejects.toThrow(/^\[astrosuite-seo\] seo-baseline\.json is not a valid baseline file/);
    await rm(root, { recursive: true, force: true });
  }
});

/** Writes the baseline from `before`, then checks `after` against it. */
async function baselineThenRebuild(before: string, after: string, pages: Record<string, string> = {}) {
  const root = await setup(undefined, before);
  for (const [path, html] of Object.entries(pages)) {
    await mkdir(join(root, path), { recursive: true });
    await writeFile(join(root, path, 'index.html'), html);
  }
  await (await run(root, strict, { SEO_BASELINE: 'update' })).result;
  await writeFile(join(root, 'index.html'), after);
  const { result, warn } = await run(root, strict);
  await result.catch(() => undefined);
  return warn;
}

test('a new image without alt on a page with a known one is a new problem', async () => {
  const warn = await baselineThenRebuild(HTML, HTML.replace('<img src="a.png">', '<img src="a.png"><img src="new-hero.png">'));
  expect(warn).toContainEqual(expect.stringContaining('new-hero.png'));
});

test('a new filename alt on a page with a known one is a new problem', async () => {
  const img = (alt: string) => `<img src="a.png" alt="${alt}">`;
  const warn = await baselineThenRebuild(HTML.replace('<img src="a.png">', img('IMG_1')), HTML.replace('<img src="a.png">', img('IMG_1') + img('IMG_2')));
  expect(warn).toContainEqual(expect.stringContaining('[img-alt-filename]'));
});

test('a canonical that moves to another missing page is a new problem', async () => {
  const canonical = (to: string) => HTML.replace('<title>', `<link rel="canonical" href="${to}"><title>`);
  const warn = await baselineThenRebuild(canonical('/gone/'), canonical('/other-gone/'));
  expect(warn).toContainEqual(expect.stringContaining('[canonical-target]'));
});

test('a canonical that moves from one noindex page to another is a new problem', async () => {
  const canonical = (to: string) => HTML.replace('<title>', `<link rel="canonical" href="${to}"><title>`);
  const noindex = '<html lang="en"><head><meta name="robots" content="noindex"><title>N</title></head><body></body></html>';
  const warn = await baselineThenRebuild(canonical('/a/'), canonical('/b/'), { a: noindex, b: noindex });
  expect(warn).toContainEqual(expect.stringContaining('/b/, which is noindex [canonical-target]'));
});

test('fixing one of two known images without alt is not a new problem', async () => {
  const two = HTML.replace('<img src="a.png">', '<img src="a.png"><img src="b.png">');
  expect(await baselineThenRebuild(two, HTML.replace('a.png', 'b.png'))).toEqual([]);
});

test('fixing one of two known filename alts is not a new problem', async () => {
  const img = (alt: string) => `<img src="a.png" alt="${alt}">`;
  const warn = await baselineThenRebuild(HTML.replace('<img src="a.png">', img('IMG_1') + img('IMG_2')), HTML.replace('<img src="a.png">', img('IMG_2')));
  expect(warn).toEqual([]);
});

test('swapping one of two known images reports only the swapped-in one as new', async () => {
  const two = (x: string) => HTML.replace('<img src="a.png">', `<img src="${x}"><img src="b.png">`);
  const warn = await baselineThenRebuild(two('a.png'), two('c.png'));
  expect(warn).toHaveLength(1);
  expect(warn[0]).toContain('c.png');
});

const LD = (json: string) => `<script type="application/ld+json">${json}</script>`;
const withLd = (...blocks: string[]) => HTML.replace('</head>', `${blocks.join('')}</head>`);

test('a valid JSON-LD block added before a known invalid one keeps it known', async () => {
  const bad = LD('{"@type": oops}');
  const good = LD('{"@type":"Organization","name":"S","url":"https://x.test"}');
  expect(await baselineThenRebuild(withLd(bad), withLd(good, bad))).toEqual([]);
});

test('editing the text of a known invalid JSON-LD block keeps it known (BL-REV-1)', async () => {
  const bad = (date: string) => LD(`{"@type":"BlogPosting","headline":"Hello","dateModified":"${date}",}`);
  expect(await baselineThenRebuild(withLd(bad('2026-01-01')), withLd(bad('2026-02-03')))).toEqual([]);
});

test('a second invalid JSON-LD block, even an identical one, is a new problem', async () => {
  const bad = LD('{"@type": oops}');
  const warn = await baselineThenRebuild(withLd(bad), withLd(bad, bad));
  expect(warn).toContainEqual(expect.stringContaining('[structured-data-invalid]'));
});

test('a second entity with the same missing property is a new problem', async () => {
  const event = LD('{"@type":"Event","name":"E","location":"x"}');
  const warn = await baselineThenRebuild(withLd(event), withLd(event, event));
  expect(warn).toContainEqual(expect.stringContaining('Event is missing startDate'));
});

test('unchanged pages produce no new problems after an update', async () => {
  const warn = await baselineThenRebuild(HTML, HTML);
  expect(warn).toEqual([]);
});

test('structured-data problems are keyed by their detail end to end', async () => {
  const html = '<html lang="en"><head><title>Home</title><script type="application/ld+json">{"@type":"Event","location":"x"}</script></head><body><h1>Hi</h1></body></html>';
  const root = await setup(JSON.stringify({ version: 1, issues: ['description-missing|/|', 'structured-data-missing|/|Event.name'] }), html);
  const { result, warn } = await run(root, strict);
  await expect(result).resolves.toBeDefined();
  expect(warn).toContainEqual(expect.stringContaining('Event is missing startDate'));
  expect(warn.some((m) => m.includes('Event is missing name'))).toBe(false);
});

test('structured-data keys have no list positions, so editing a breadcrumb or FAQ keeps known issues known (BL-1)', async () => {
  const doc = (jsonLd: object[]) =>
    `<html lang="en"><head><title>Home</title>${jsonLd.map((j) => `<script type="application/ld+json">${JSON.stringify(j)}</script>`).join('')}</head><body><h1>Hi</h1></body></html>`;
  const crumb = (name?: string) => ({ '@type': 'ListItem', position: 1, item: '/x/', ...(name ? { name } : {}) });
  const faq = (questions: object[]) => ({ '@type': 'FAQPage', mainEntity: questions });
  const answered = { '@type': 'Question', name: 'Q', acceptedAnswer: { text: 'A' } };
  const before = doc([{ '@type': 'BreadcrumbList', itemListElement: [crumb(), crumb('B')] }, faq([{ '@type': 'Question', name: 'Q' }])]);
  const breadcrumbs = { '@type': 'BreadcrumbList', itemListElement: [crumb('A'), crumb('B'), crumb()] };
  const after = doc([breadcrumbs, faq([answered, answered, { '@type': 'Question', name: 'Q' }])]);
  expect(checkStructuredData(page('/', { jsonLd: [JSON.stringify(breadcrumbs)] })).map((i) => i.detail)).toEqual(['BreadcrumbList.itemListElement.name']);
  const unnamed = faq([answered, { '@type': 'Question', acceptedAnswer: { text: 'A' } }]);
  expect(checkStructuredData(page('/', { jsonLd: [JSON.stringify(unnamed)] })).map((i) => i.detail)).toEqual(['FAQPage.mainEntity.name']);
  expect(await baselineThenRebuild(before, after)).toEqual([]);
  // A second item missing its name is a true repeat, so it is still new (`#2`).
  const repeat = doc([{ '@type': 'BreadcrumbList', itemListElement: [crumb(), crumb()] }, faq([{ '@type': 'Question', name: 'Q' }])]);
  expect(await baselineThenRebuild(before, repeat)).toEqual([expect.stringContaining('BreadcrumbList item 2 is missing name')]);
});

test('update mode sorts problems that are found out of order', async () => {
  const root = await setup();
  const migration = { urls: ['/z/', '/a/'], failOnMissing: true };
  const { result } = await run(root, { baseline: {}, audit: false, linkCheck: false, migration }, { SEO_BASELINE: 'update' });
  await expect(result).resolves.toBeDefined();
  const { issues } = JSON.parse(await readFile(join(root, 'seo-baseline.json'), 'utf8'));
  expect(issues).toEqual(['migration-uncovered||/a/', 'migration-uncovered||/z/']);
});

test('migration problems use the old path as the detail id', async () => {
  const root = await setup(JSON.stringify({ version: 1, issues: ['migration-uncovered||/old/'] }));
  const { result, info } = await run(root, { baseline: {}, audit: false, linkCheck: false, migration: { urls: ['/old/', '/older/'], failOnMissing: true } });
  await expect(result).rejects.toThrow(/1 old URL\(s\) not covered/);
  expect(info).toContain('1 known issue from seo-baseline.json');
});

test('known uncovered old URLs do not claim that all old URLs are covered (TG-BL-V2)', async () => {
  const root = await setup(JSON.stringify({ version: 1, issues: ['migration-uncovered||/old/'] }));
  const { result, info } = await run(root, { baseline: {}, audit: false, linkCheck: false, migration: { urls: ['/old/'], failOnMissing: true } });
  await expect(result).resolves.toBeDefined();
  expect(info).toContain('1 known issue from seo-baseline.json');
  expect(info.some((m) => /(?:is|are) covered/.test(m))).toBe(false);
});

test('the baseline option defaults to off and rejects bad values', () => {
  expect(resolveConfig({ site: { name: 'S' } }, {}, {}).baseline).toBe(false);
  expect(resolveConfig({ site: { name: 'S' }, baseline: {} }, {}, {}).baseline).toEqual({ path: 'seo-baseline.json', update: false });
  expect(() => resolveConfig({ site: { name: 'S' }, baseline: { path: '' } }, {}, {})).toThrow(/baseline/);
  // Update mode turns failures off, so only the exact value may enable it.
  for (const value of ['1', 'true', 'compare', 'UPDATE', ' update']) {
    expect(resolveConfig({ site: { name: 'S' }, baseline: {} }, {}, { SEO_BASELINE: value }).baseline).toEqual({ path: 'seo-baseline.json', update: false });
  }
  expect(resolveConfig({ site: { name: 'S' }, baseline: {} }, {}, { SEO_BASELINE: 'update' }).baseline).toEqual({ path: 'seo-baseline.json', update: true });
});

test('the baseline path must stay inside the project root, symlinks included (SEC-8)', async () => {
  const root = await setup();
  const outside = await mkdtemp(join(tmpdir(), 'astrosuite-seo-out-'));
  try {
    await symlink(outside, join(root, 'link'));
    for (const path of ['../seo-baseline.json', join(outside, 'seo-baseline.json'), 'link/seo-baseline.json']) {
      const { result } = await run(root, { baseline: { path } }, { SEO_BASELINE: 'update' });
      await expect(result).rejects.toThrow(/\[astrosuite-seo\] Baseline file .* is outside the project root/);
    }
    await expect(readFile(join(outside, 'seo-baseline.json'), 'utf8')).rejects.toThrow();
    // A dangling symlink at the file itself would create the file outside on write.
    await symlink(join(outside, 'not-yet.json'), join(root, 'dangling.json'));
    const { result } = await run(root, { baseline: { path: 'dangling.json' } }, { SEO_BASELINE: 'update' });
    await expect(result).rejects.toThrow(/\[astrosuite-seo\] Baseline file dangling\.json is outside the project root/);
    await expect(readFile(join(outside, 'not-yet.json'), 'utf8')).rejects.toThrow();
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
});
