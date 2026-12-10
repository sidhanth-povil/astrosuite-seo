import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AstroIntegrationLogger } from 'astro';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { checkMigration, loadOldPaths } from '../src/build/migration';
import { runBuildChecks } from '../src/build/run';
import { resolveConfig, type SeoOptions } from '../src/config';

let root: string;
const noop = () => {};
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
    expect(result).toEqual({ total: 4, missing: ['/missing/'] });
  });

  test('an old path is covered by Astro, _redirects, vercel.json or netlify.toml redirects', async () => {
    await mkdir(join(root, 'public'));
    await writeFile(join(root, 'public/_redirects'), '/shop/* /store/:splat 301\n');
    await writeFile(join(root, 'vercel.json'), JSON.stringify({ redirects: [{ source: '/v/:id', destination: '/' }] }));
    await writeFile(join(root, 'netlify.toml'), '[[redirects]]\nfrom = "/n/*"\nto = "/"\n');
    const urls = ['/blog/hello/', '/shop/a/b', '/v/1', '/n/x', '/lost'];
    expect(await checkMigration({ urls }, project(), files, '/', noop)).toEqual({ total: 5, missing: ['/lost'] });
  });

  test('page and Astro redirect matching is relative to the Astro base; host redirects see the full path', async () => {
    await mkdir(join(root, 'public'));
    await writeFile(join(root, 'public/_redirects'), '/docs/old /docs/new\n');
    const urls = ['/docs/about/', '/docs/blog/x', '/docs/old', '/about/'];
    expect(await checkMigration({ urls }, project(), files, '/docs', noop)).toEqual({ total: 4, missing: ['/about/'] });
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

  test('logs a one-line summary when every old URL is covered', async () => {
    const dist = join(root, 'dist');
    await mkdir(dist);
    await writeFile(join(dist, 'index.html'), '<html><head><title>Home</title></head><body></body></html>');
    const project = { root, publicDir: join(root, 'public'), redirects: ['/old'] };
    const { lines, logger } = capture();
    await runBuildChecks(resolveConfig(options(true), {}, {}), pathToFileURL(`${dist}/`), '/', logger, project);
    expect(lines).toEqual(['Migration guard: all 2 old URLs are covered.']);
  });
});
