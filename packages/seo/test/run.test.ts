import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AstroIntegrationLogger } from 'astro';
import { afterEach, expect, test } from 'vitest';
import { resolveConfig } from '../src/config';
import { runBuildChecks } from '../src/build/run';

let dir: string | undefined;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

test('logs the llms-full.txt page count and size (TG-AI2)', async () => {
  dir = await mkdtemp(join(tmpdir(), 'astrosuite-seo-'));
  await writeFile(join(dir, 'index.html'), '<html><head><title>Home</title></head><body><main>Hello</main></body></html>');
  const info: string[] = [];
  const logger = { info: (m: string) => info.push(m), warn: () => {}, error: () => {} } as unknown as AstroIntegrationLogger;
  const config = resolveConfig({ site: { name: 'S' }, linkCheck: false, audit: false }, { site: 'https://x.test' }, {});
  await runBuildChecks(config, pathToFileURL(`${dir}/`), '/', logger);
  expect(info).toContainEqual(expect.stringMatching(/^llms-full\.txt written \(1 page, \d+\.\d KB\)\.$/));
});

test('counts the written llms files as built files for the link check (TG-V3)', async () => {
  dir = await mkdtemp(join(tmpdir(), 'astrosuite-seo-'));
  const body = '<main>Hello <a href="/llms.txt">llms</a> <a href="/llms-full.txt">full</a></main>';
  await writeFile(join(dir, 'index.html'), `<html><head><title>Home</title></head><body>${body}</body></html>`);
  const warn: string[] = [];
  const logger = { info: () => {}, warn: (m: string) => warn.push(m), error: () => {} } as unknown as AstroIntegrationLogger;
  const config = resolveConfig({ site: { name: 'S' }, linkCheck: { failOnBroken: true }, audit: false, sitemap: false }, { site: 'https://x.test' }, {});
  await expect(runBuildChecks(config, pathToFileURL(`${dir}/`), '/', logger)).resolves.toBeDefined();
  expect(warn.filter((m) => m.startsWith('Broken link'))).toEqual([]);
});

// GitHub Actions reads any stdout line that starts with `::` as a workflow command.
const isSingleLine = (m: string) => !/[\r\n]/.test(m);

test('page content with line breaks never splits a build log line (SEC-1, SEC-E2E-1)', async () => {
  dir = await mkdtemp(join(tmpdir(), 'astrosuite-seo-'));
  const body = '<main><a href="/nope&#10;::error title=pwn::injected">x</a><img src="/a.png" alt="IMG_99&#13;&#10;::add-mask::secret"><img src="/b&#10;::error::src.png"></main>';
  await writeFile(join(dir, 'index.html'), `<html lang="en"><head><title>Home</title></head><body>${body}</body></html>`);
  const warn: string[] = [];
  const logger = { info: () => {}, warn: (m: string) => warn.push(m), error: () => {} } as unknown as AstroIntegrationLogger;
  const config = resolveConfig({ site: { name: 'S' }, llms: false, sitemap: false, report: false }, { site: 'https://x.test' }, {});
  await runBuildChecks(config, pathToFileURL(`${dir}/`), '/', logger);
  expect(warn.some((m) => m.includes('::error title=pwn::injected'))).toBe(true);
  expect(warn.some((m) => m.includes('::add-mask::secret'))).toBe(true);
  expect(warn.some((m) => m.includes('::error::src.png'))).toBe(true);
  expect(warn.filter((m) => !isSingleLine(m))).toEqual([]);
});

test('migration guard warnings that quote site files stay on one line (SEC-E2E-1)', async () => {
  dir = await mkdtemp(join(tmpdir(), 'astrosuite-seo-'));
  const out = join(dir, 'dist');
  await mkdir(out);
  await writeFile(join(out, 'index.html'), '<html><head><title>Home</title></head><body><main>Hi</main></body></html>');
  await writeFile(join(dir, 'vercel.json'), JSON.stringify({ redirects: [{ source: '/(a\n::error::vercel', destination: '/' }] }));
  const sitemap = '<sitemapindex><sitemap><loc>https://old.test/s\n::error::loc.xml</loc></sitemap></sitemapindex>';
  await writeFile(join(dir, 'old.xml'), sitemap);
  const warn: string[] = [];
  const logger = { info: () => {}, warn: (m: string) => warn.push(m), error: () => {} } as unknown as AstroIntegrationLogger;
  const config = resolveConfig(
    { site: { name: 'S' }, llms: false, sitemap: false, report: false, linkCheck: false, audit: false, migration: { urls: 'old.xml' } },
    { site: 'https://x.test' },
    {},
  );
  await runBuildChecks(config, pathToFileURL(`${out}/`), '/', logger, { root: dir, publicDir: join(dir, 'public'), redirects: [] });
  expect(warn.some((m) => m.includes('::error::vercel'))).toBe(true);
  expect(warn.filter((m) => !isSingleLine(m))).toEqual([]);
});

test('on-demand routes count as built for the link check and the migration guard', async () => {
  dir = await mkdtemp(join(tmpdir(), 'astrosuite-seo-'));
  const out = join(dir, 'dist');
  await mkdir(out);
  const body = '<main><a href="/account/">Account</a> <a href="/gone/">Gone</a></main>';
  await writeFile(join(out, 'index.html'), `<html><head><title>Home</title></head><body>${body}</body></html>`);
  const warn: string[] = [];
  const logger = { info: () => {}, warn: (m: string) => warn.push(m), error: () => {} } as unknown as AstroIntegrationLogger;
  const config = resolveConfig(
    { site: { name: 'S' }, llms: false, sitemap: false, report: false, audit: false, migration: { urls: ['/account', '/old'] } },
    { site: 'https://x.test' },
    {},
  );
  await runBuildChecks(config, pathToFileURL(`${out}/`), '/', logger, { root: dir, publicDir: join(dir, 'public'), redirects: [], routes: [/^\/account\/?$/] });
  expect(warn).toEqual(['Broken link on /: /gone/', 'Old URL not covered: /old (no page and no redirect)']);
});

test('a rule raised to error fails the build with failOnError; turned off, it does not', async () => {
  dir = await mkdtemp(join(tmpdir(), 'astrosuite-seo-'));
  const html = '<html lang="en"><head><title>Home</title><meta name="description" content="A perfectly reasonable description for the home page of this site."></head><body><h1>a</h1><h1>b</h1></body></html>';
  await writeFile(join(dir, 'index.html'), html);
  const logger = { info: () => {}, warn: () => {}, error: () => {} } as unknown as AstroIntegrationLogger;
  const run = (rule: 'error' | 'off') => {
    const audit = { failOnError: true, minWords: false as const, rules: { 'h1-multiple': rule } };
    const config = resolveConfig({ site: { name: 'S' }, llms: false, sitemap: false, report: false, linkCheck: false, audit }, { site: 'https://x.test' }, {});
    return runBuildChecks(config, pathToFileURL(`${dir}/`), '/', logger);
  };
  await expect(run('error')).rejects.toThrow(/1 SEO error/);
  await expect(run('off')).resolves.toEqual([]);
});

test('broken anchors and missing images are reported with their own rule ids, and can be turned off', async () => {
  dir = await mkdtemp(join(tmpdir(), 'astrosuite-seo-'));
  const body = '<main><h2 id="a">A</h2><a href="#a">ok</a><a href="#b">bad</a><img src="/gone.png" alt=""></main>';
  await writeFile(join(dir, 'index.html'), `<html><head><title>Home</title></head><body>${body}</body></html>`);
  const run = async (linkCheck: object) => {
    const warn: string[] = [];
    const logger = { info: () => {}, warn: (m: string) => warn.push(m), error: () => {} } as unknown as AstroIntegrationLogger;
    const config = resolveConfig({ site: { name: 'S' }, llms: false, sitemap: false, report: false, audit: false, linkCheck }, { site: 'https://x.test' }, {});
    const result = await runBuildChecks(config, pathToFileURL(`${dir}/`), '/', logger).then(() => 'ok', (e: Error) => e.message);
    return { warn, result };
  };
  expect((await run({})).warn).toEqual(['Broken anchor on /: #b (no element with that id)', 'Missing image on /: /gone.png']);
  expect((await run({ anchors: false, images: false })).warn).toEqual([]);
  expect((await run({ failOnBroken: true })).result).toMatch(/2 broken link\(s\)/);
});

const html = (body: string) => `<html lang="en"><head><title>Home</title></head><body><main>${body}</main></body></html>`;
const collect = () => {
  const info: string[] = [];
  const warn: string[] = [];
  const logger = { info: (m: string) => info.push(m), warn: (m: string) => warn.push(m), error: () => {} } as unknown as AstroIntegrationLogger;
  return { info, warn, logger };
};

test('keeps an llms.txt the site already built and says so', async () => {
  dir = await mkdtemp(join(tmpdir(), 'astrosuite-seo-'));
  await writeFile(join(dir, 'index.html'), html('Hello'));
  await writeFile(join(dir, 'llms.txt'), '# mine');
  const { info, warn, logger } = collect();
  const config = resolveConfig({ site: { name: 'S' }, linkCheck: false, audit: false }, { site: 'https://x.test' }, {});
  await runBuildChecks(config, pathToFileURL(`${dir}/`), '/', logger);
  expect(await readFile(join(dir, 'llms.txt'), 'utf8')).toBe('# mine');
  expect(warn).toContainEqual(expect.stringContaining('llms.txt already exists'));
  expect(info).toContainEqual(expect.stringMatching(/^llms-full\.txt written/));
});

test('a link that a host redirect file covers is not a broken link', async () => {
  dir = await mkdtemp(join(tmpdir(), 'astrosuite-seo-'));
  const out = join(dir, 'dist');
  await mkdir(join(dir, 'public'));
  await mkdir(out);
  await writeFile(join(out, 'index.html'), html('<a href="/old">old</a> <a href="/blog/x/">splat</a> <a href="/gone">gone</a>'));
  await writeFile(join(dir, 'public', '_redirects'), '/old /new 301\n/blog/* /news/:splat 301\n');
  const { warn, logger } = collect();
  const config = resolveConfig({ site: { name: 'S' }, llms: false, audit: false, sitemap: false, report: false }, { site: 'https://x.test' }, {});
  await runBuildChecks(config, pathToFileURL(`${out}/`), '/', logger, { root: dir, publicDir: join(dir, 'public'), redirects: [] });
  expect(warn.filter((m) => m.startsWith('Broken link'))).toEqual(['Broken link on /: /gone']);
});

test('warns when llms-full.txt is too large for AI tools to read', async () => {
  dir = await mkdtemp(join(tmpdir(), 'astrosuite-seo-'));
  await writeFile(join(dir, 'index.html'), html('Hello'));
  await writeFile(join(dir, 'big.html'), html(`<p>${'word '.repeat(1_100_000)}</p>`));
  const { warn, logger } = collect();
  const config = resolveConfig({ site: { name: 'S' }, linkCheck: false, audit: false }, { site: 'https://x.test' }, {});
  await runBuildChecks(config, pathToFileURL(`${dir}/`), '/', logger);
  expect(warn).toContainEqual(expect.stringMatching(/^llms-full\.txt is 5\.\d MB/));
}, 30_000); // 1 s on its own, but more than the default 5 s on a busy machine.
