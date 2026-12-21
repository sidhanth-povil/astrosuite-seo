import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AstroIntegrationLogger } from 'astro';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { checkMigration as check, loadOldPaths, loadOldUrls } from '../src/build/migration';
import { runBuildChecks } from '../src/build/run';
import { resolveConfig, type SeoOptions } from '../src/config';

let root: string;
const noop = () => {};
/** The result without its `paths` count, which follows from the rest and is tested in report-html.test.ts. */
const checkMigration = async (...args: Parameters<typeof check>) => {
  const { paths: _paths, ...result } = await check(...args);
  return result;
};
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'astrosuite-seo-mig-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('loadOldPaths', () => {
  test('takes the pathname of each listed URL or path, deduplicated', async () => {
    const paths = await loadOldPaths(['https://old.example.com/a/?q=1', '/b', '/a/'], root, noop);
    expect(paths).toEqual(['/a/', '/b']);
  });

  test('warns once about WordPress addresses whose query picks the page, and still checks their path', async () => {
    const warnings: string[] = [];
    const paths = await loadOldPaths(['https://old.test/?p=12', '/?page_id=3', '/shop/?orderby=x&cat=5', '/?p=12', '/about/'], root, (m) => warnings.push(m));
    expect(paths).toEqual(['/', '/shop/', '/about/']);
    expect(warnings).toEqual([expect.stringMatching(/only the path of 3 old URLs .*\/\?p=12.*npx astrosuite-seo check .*--old-urls/)]);
  });

  test('does not warn about a query that leaves the page the same', async () => {
    const warnings: string[] = [];
    await loadOldPaths(['/?utm_source=mail', '/a/?ref=p', '/b/?top=1', '/c/#?p=1'], root, (m) => warnings.push(m));
    expect(warnings).toEqual([]);
  });

  test('does not warn when the query is kept, as in the live check', async () => {
    const warnings: string[] = [];
    expect(await loadOldUrls(['/?p=12'], root, (m) => warnings.push(m), { isQueryKept: true })).toEqual([{ path: '/?p=12' }]);
    expect(warnings).toEqual([]);
  });

  test('reads a text file with one URL per line and # comments', async () => {
    await writeFile(join(root, 'old.txt'), '# old site\nhttps://old.example.com/x/\n\n  /y  \n# /z\n');
    expect(await loadOldPaths('old.txt', root, noop)).toEqual(['/x/', '/y']);
  });

  test('reads every <loc> of a sitemap, decoding XML entities', async () => {
    await writeFile(join(root, 'sitemap.xml'), '<?xml version="1.0"?><urlset><url><loc>https://old.test/a/</loc></url><url><loc> https://old.test/b?x=1&amp;y=2 </loc></url></urlset>');
    expect(await loadOldPaths('sitemap.xml', root, noop)).toEqual(['/a/', '/b']);
  });

  test('follows local sitemap index children by relative path and never fetches remote ones', async () => {
    await mkdir(join(root, 'old'));
    await writeFile(join(root, 'old/index.xml'), '<sitemapindex><sitemap><loc>part-1.xml</loc></sitemap><sitemap><loc>https://old.test/remote.xml</loc></sitemap></sitemapindex>');
    await writeFile(join(root, 'old/part-1.xml'), '<urlset><url><loc>https://old.test/p/</loc></url></urlset>');
    const warnings: string[] = [];
    expect(await loadOldPaths('old/index.xml', root, (m) => warnings.push(m))).toEqual(['/p/']);
    expect(warnings).toEqual([expect.stringContaining('https://old.test/remote.xml')]);
  });

  test('decodes entities in loc paths and unwraps CDATA (TG-MIG-3, TG-MIG-4)', async () => {
    await writeFile(join(root, 'sitemap.xml'), '<urlset><url><loc>https://old.test/r&amp;d/</loc></url><url><loc><![CDATA[https://old.test/c/]]></loc></url></urlset>');
    expect(await loadOldPaths('sitemap.xml', root, noop)).toEqual(['/r&d/', '/c/']);
  });

  test('a malformed sitemap with an unclosed <loc> parses quickly (SEC-MIG-1)', async () => {
    await writeFile(join(root, 'bad.xml'), `<urlset><url><loc>https://old.test/ok/</loc></url><loc>${' '.repeat(50000)}x`);
    const start = performance.now();
    expect(await loadOldPaths('bad.xml', root, noop)).toEqual(['/ok/']);
    expect(performance.now() - start).toBeLessThan(200);
  });

  test('reads each sitemap once: self-listing indexes and cycles stop quickly (TG-MIG-2, SEC-MIG-2)', async () => {
    const entry = (loc: string) => `<sitemap><loc>${loc}</loc></sitemap>`;
    await writeFile(join(root, 'self.xml'), `<sitemapindex>${entry('self.xml').repeat(30)}${entry('part.xml')}</sitemapindex>`);
    await writeFile(join(root, 'a.xml'), `<sitemapindex>${entry('b.xml').repeat(30)}</sitemapindex>`);
    await writeFile(join(root, 'b.xml'), `<sitemapindex>${entry('a.xml').repeat(30)}${entry('part.xml')}</sitemapindex>`);
    await writeFile(join(root, 'part.xml'), '<urlset><url><loc>/p/</loc></url></urlset>');
    const start = performance.now();
    expect(await loadOldPaths('self.xml', root, noop)).toEqual(['/p/']);
    expect(await loadOldPaths('a.xml', root, noop)).toEqual(['/p/']);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  test('stops at sitemap indexes nested too deep', async () => {
    for (let i = 0; i < 7; i++) await writeFile(join(root, `i${i}.xml`), `<sitemapindex><sitemap><loc>i${i + 1}.xml</loc></sitemap></sitemapindex>`);
    await expect(loadOldPaths('i0.xml', root, noop)).rejects.toThrow(/nest deeper than 5 levels/);
  });

  test('a remote index child is read from a local copy with the same file name next to the index (MIG-V2)', async () => {
    await mkdir(join(root, 'old'));
    await writeFile(join(root, 'old/index.xml'), '<sitemapindex><sitemap><loc>https://old.test/sitemap-0.xml?v=2</loc></sitemap></sitemapindex>');
    await writeFile(join(root, 'old/sitemap-0.xml'), '<urlset><url><loc>https://old.test/p/</loc></url></urlset>');
    const warnings: string[] = [];
    expect(await loadOldPaths('old/index.xml', root, (m) => warnings.push(m))).toEqual(['/p/']);
    expect(warnings).toEqual([]);
  });

  test('rejects files outside the project root', async () => {
    await expect(loadOldPaths('../outside.txt', root, noop)).rejects.toThrow(/\[astrosuite-seo\] .*outside the project root/);
    await expect(loadOldPaths('/etc/hosts', root, noop)).rejects.toThrow(/outside the project root/);
  });

  test('rejects sitemap index children and symlinks that leave the project root', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'astrosuite-seo-out-'));
    try {
      await writeFile(join(outside, 'secret.txt'), '/secret\n');
      await symlink(join(outside, 'secret.txt'), join(root, 'link.txt'));
      await expect(loadOldPaths('link.txt', root, noop)).rejects.toThrow(/outside the project root/);
      await writeFile(join(root, 'index.xml'), '<sitemapindex><sitemap><loc>../escape.xml</loc></sitemap></sitemapindex>');
      await expect(loadOldPaths('index.xml', root, noop)).rejects.toThrow(/outside the project root/);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  test('reports a missing file clearly', async () => {
    await expect(loadOldPaths('nope.txt', root, noop)).rejects.toThrow(/\[astrosuite-seo\] migration\.urls file not found: nope\.txt/);
  });
});

describe('checkMigration', () => {
  const files = new Set(['/', '/about/', '/contact.html', '/logo.png']);
  const project = () => ({ root, publicDir: join(root, 'public'), redirects: ['/blog/[slug]'] });

  test('an old path is covered by a built page or file, trailing-slash tolerant', async () => {
    const result = await checkMigration({ urls: ['/about', '/contact', '/logo.png', '/missing/'] }, project(), files, '/', noop);
    expect(result).toEqual({ total: 4, missing: ['/missing/'], dead: [], home: [] });
  });

  test('an old path is covered by Astro, _redirects, vercel.json or netlify.toml redirects', async () => {
    await mkdir(join(root, 'public'));
    await writeFile(join(root, 'public/_redirects'), '/shop/* /store/:splat 301\n');
    await writeFile(join(root, 'vercel.json'), JSON.stringify({ redirects: [{ source: '/v/:id', destination: '/' }] }));
    await writeFile(join(root, 'netlify.toml'), '[[redirects]]\nfrom = "/n/*"\nto = "/"\n');
    const urls = ['/blog/hello/', '/shop/a/b', '/v/1', '/n/x', '/lost'];
    expect(await checkMigration({ urls }, project(), files, '/', noop)).toEqual({ total: 5, missing: ['/lost'], dead: [{ path: '/shop/a/b', end: '/store/a/b', isLoop: false }], home: ['/v/1', '/n/x'] });
  });

  test('page and Astro redirect matching is relative to the Astro base; host redirects see the full path', async () => {
    await mkdir(join(root, 'public'));
    await writeFile(join(root, 'public/_redirects'), '/docs/old /docs/new\n');
    const urls = ['/docs/about/', '/docs/blog/x', '/docs/old', '/about/', '/abcd/about/', '/docsabout/'];
    expect(await checkMigration({ urls }, project(), files, '/docs', noop)).toEqual({ total: 6, missing: ['/about/', '/abcd/about/', '/docsabout/'], dead: [{ path: '/docs/old', end: '/docs/new', isLoop: false }], home: [] });
  });

  test('an old .../index.html URL is covered by the built page (MIG-1)', async () => {
    const urls = ['/index.html', '/about/index.html', '/nope/index.html'];
    expect(await checkMigration({ urls }, project(), files, '/', noop)).toEqual({ total: 3, missing: ['/nope/index.html'], dead: [], home: [] });
  });

  test('percent-encoded old URLs match decoded pages and redirects; malformed ones are missing (TG-MIG-5)', async () => {
    const urls = ['/caf%C3%A9/', '/blog/%C3%BCber', '/bad%E0%A4%A'];
    const result = await checkMigration({ urls }, project(), new Set(['/', '/café/']), '/', noop);
    expect(result).toEqual({ total: 3, missing: ['/bad%E0%A4%A'], dead: [], home: [] });
  });

  test('percent-encoded redirect sources match (MIG-R2)', async () => {
    await mkdir(join(root, 'public'));
    await writeFile(join(root, 'public/_redirects'), '/caf%C3%A9 /cafe 301\n');
    const result = await checkMigration({ urls: ['/caf%C3%A9', '/caf%C3%A9/', '/na%C3%AFve'] }, { ...project(), redirects: ['/na%C3%AFve'] }, files, '/', noop);
    expect(result).toEqual({ total: 3, missing: [], dead: ['/caf%C3%A9', '/caf%C3%A9/'].map((path) => ({ path, end: '/cafe', isLoop: false })), home: [] });
  });

  test('another domain\'s redirect rules do not cover the new site\'s paths (MIG-R1)', async () => {
    await mkdir(join(root, 'public'));
    await writeFile(join(root, 'public/_redirects'), 'https://www.example.com/* https://example.com/:splat 301!\nhttps://old.example.net/blog/* /posts/:splat 301\n');
    await writeFile(join(root, 'netlify.toml'), '[[redirects]]\nfrom = "https://old.example.org/*"\nto = "/"\n');
    const urls = ['/about', '/gone-page/', 'https://www.example.com/old/blog/post', 'https://old.example.net/blog/x', '/blog/y/z', 'https://old.example.org/z', 'https://new.example.org/z'];
    const result = await checkMigration({ urls }, project(), files, '/', noop);
    expect(result).toEqual({ total: 7, missing: ['/gone-page/', '/old/blog/post', '/blog/y/z', '/z'], dead: [], home: ['/z'] });
  });

  test('an absolute old URL is covered by a host-scoped rule that nothing else covers (TG-VAL-MIG-4)', async () => {
    await mkdir(join(root, 'public'));
    await writeFile(join(root, 'public/_redirects'), 'https://old.example.net/legacy/* / 301\n');
    await writeFile(join(root, 'vercel.json'), JSON.stringify({ redirects: [{ source: '/v/:p', has: [{ type: 'host', value: 'old.example.net' }], destination: '/' }] }));
    const urls = ['https://old.example.net/legacy/x', '/legacy/y', 'https://old.example.net/v/1', '/v/2'];
    const result = await checkMigration({ urls }, { ...project(), redirects: [] }, files, '/', noop);
    expect(result).toEqual({ total: 4, missing: ['/legacy/y', '/v/2'], dead: [], home: ['/legacy/x', '/v/1'] });
  });

  test('a vercel.json source that cannot be read warns instead of failing (MIG-V1)', async () => {
    await writeFile(join(root, 'vercel.json'), JSON.stringify({ redirects: [{ source: '/:path((?!api/).*)', destination: '/new/:path' }, { source: '/(a' }] }));
    const warnings: string[] = [];
    const result = await checkMigration({ urls: ['/a', '/api/x'] }, project(), files, '/', (m) => warnings.push(m));
    expect(result).toEqual({ total: 2, missing: ['/api/x'], dead: [], home: [] });
    expect(warnings).toEqual([expect.stringContaining('Skipped vercel.json redirect source "/(a"')]);
  });

  test('documented vercel.json source forms cover old URLs through the matching worker', async () => {
    const sources = ['/a/:slug', '/b/:path*', '/c/:path+', '/d/(.*)', '/e/((?!api/).*)', '/f/:id(\\d+)'];
    await writeFile(join(root, 'vercel.json'), JSON.stringify({ redirects: sources.map((source) => ({ source, destination: '/' })) }));
    const urls = ['/a/x', '/a/x/y', '/b', '/b/x/y', '/c/x/y', '/c', '/d/x/y', '/e/x', '/e/api/x', '/f/12', '/f/ab'];
    const result = await checkMigration({ urls }, { ...project(), redirects: [] }, files, '/', noop);
    expect(result).toEqual({ total: 11, missing: ['/a/x/y', '/c', '/e/api/x', '/f/ab'], dead: [], home: ['/a/x', '/b', '/b/x/y', '/c/x/y', '/d/x/y', '/e/x', '/f/12'] });
  });

  test('a redirect source that takes too long to match is skipped with a warning; the others still match (SEC-7)', async () => {
    const slow = ['/([a-z]*[a-z]*[a-z]*[a-z]*[a-z]*)x', '/(\\w*\\w*\\w*\\w*\\w*)x', '/([^/]*[^/]*[^/]*[^/]*[^/]*)x', '/:a([a-z]*[a-z]*[a-z]*[a-z]*)x', '/(\\d+\\d+\\d+\\d+\\d+)x'];
    await writeFile(join(root, 'vercel.json'), JSON.stringify({ redirects: [...slow, '/ok/:slug'].map((source) => ({ source, destination: '/' })) }));
    const letters = `/${'a'.repeat(200)}`;
    const digits = `/${'1'.repeat(200)}`;
    const warnings: string[] = [];
    const start = performance.now();
    const result = await checkMigration({ urls: [letters, digits, '/ok/x', '/lost'] }, project(), files, '/', (m) => warnings.push(m));
    expect(performance.now() - start).toBeLessThan(5000);
    expect(result).toEqual({ total: 4, missing: [letters, digits, '/lost'], dead: [], home: ['/ok/x'] });
    expect(warnings).toEqual(slow.map((s) => expect.stringContaining(`"${s}" in vercel.json took too long to match and was skipped`)));
  });

  test('_redirects and Astro redirects with too many splats are skipped with a warning, not a failed build (SEC-7)', async () => {
    await mkdir(join(root, 'public'));
    await writeFile(join(root, 'public/_redirects'), '/a/*/b/*/c/* /x 301\n/ok/* /x 301\n');
    const warnings: string[] = [];
    const redirects = ['/[...a]/m/[...b]/n/[...c]'];
    const result = await checkMigration({ urls: ['/a/1/b/2/c/3', '/ok/1', '/1/m/2/n/3'] }, { ...project(), redirects }, files, '/', (m) => warnings.push(m));
    expect(result).toEqual({ total: 3, missing: ['/a/1/b/2/c/3', '/1/m/2/n/3'], dead: [], home: [] });
    expect(warnings).toEqual([
      expect.stringContaining('Skipped _redirects redirect source "/a/*/b/*/c/*": it is too complex'),
      expect.stringContaining('Skipped astro.config redirects redirect source "/[...a]/m/[...b]/n/[...c]": it is too complex'),
    ]);
  });
});

describe('runBuildChecks with migration', () => {
  const capture = () => {
    const lines: string[] = [];
    const logger = { info: (m: string) => lines.push(m), warn: (m: string) => lines.push(m), error: noop } as unknown as AstroIntegrationLogger;
    return { lines, logger };
  };
  const options = (failOnMissing: boolean): SeoOptions => ({ site: { name: 'S' }, llms: false, linkCheck: false, audit: false, sitemap: false, migration: { urls: ['/', '/old/'], failOnMissing } });

  test('warns about each uncovered old URL and fails with failOnMissing', async () => {
    const dist = join(root, 'dist');
    await mkdir(dist);
    await writeFile(join(dist, 'index.html'), '<html><head><title>Home</title></head><body></body></html>');
    const project = { root, publicDir: join(root, 'public'), redirects: [] };
    const warn = capture();
    await runBuildChecks(resolveConfig(options(false), {}, {}), pathToFileURL(`${dist}/`), '/', warn.logger, project);
    expect(warn.lines).toContain('Old URL not covered: /old/ (no page and no redirect)');
    await expect(runBuildChecks(resolveConfig(options(true), {}, {}), pathToFileURL(`${dist}/`), '/', capture().logger, project)).rejects.toThrow(/1 old URL\(s\) not covered/);
  });

  test('no old URLs found warns, and fails with failOnMissing (MIG-V2)', async () => {
    const dist = join(root, 'dist');
    await mkdir(dist);
    await writeFile(join(dist, 'index.html'), '<html><head><title>Home</title></head><body></body></html>');
    await writeFile(join(root, 'empty.txt'), '# nothing yet\n');
    const project = { root, publicDir: join(root, 'public'), redirects: [] };
    const empty = (urls: string[] | string, failOnMissing: boolean): SeoOptions => ({ ...options(failOnMissing), migration: { urls, failOnMissing } });
    const { lines, logger } = capture();
    await runBuildChecks(resolveConfig(empty([], false), {}, {}), pathToFileURL(`${dist}/`), '/', logger, project);
    expect(lines).toEqual([expect.stringMatching(/^Migration guard found no old URLs/)]);
    await expect(runBuildChecks(resolveConfig(empty('empty.txt', true), {}, {}), pathToFileURL(`${dist}/`), '/', capture().logger, project)).rejects.toThrow(/no old URLs found in empty\.txt/);
  });

  test('logs a one-line summary when every old URL is covered', async () => {
    const dist = join(root, 'dist');
    await mkdir(dist);
    await writeFile(join(dist, 'index.html'), '<html><head><title>Home</title></head><body></body></html>');
    const project = { root, publicDir: join(root, 'public'), redirects: ['/old'] };
    const { lines, logger } = capture();
    await runBuildChecks(resolveConfig(options(true), {}, {}), pathToFileURL(`${dist}/`), '/', logger, project);
    expect(lines).toEqual(['Migration guard: all 2 old URL paths are covered.']);
  });
});
