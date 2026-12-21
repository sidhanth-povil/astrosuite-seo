import { readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sitemap from '@astrojs/sitemap';
import { build } from 'astro';
import { afterAll, afterEach, describe, expect, test, vi } from 'vitest';
import seo, { type SeoOptions } from '../src/index';

type Opts = Omit<SeoOptions, 'site'>;

const root = fileURLToPath(new URL('./fixtures/basic/', import.meta.url));
const outDir = (name: string) => fileURLToPath(new URL(`./fixtures/basic/dist/${name}/`, import.meta.url));

async function buildFixture(name: string, options: Opts, site: string | null = 'https://example.com') {
  await build({ root, outDir: outDir(name), ...(site ? { site } : {}), logLevel: 'error', integrations: [seo({ site: { name: 'Fixture' }, ...options })] });
  return (file: string) => readFile(`${outDir(name)}${file}`, 'utf8');
}

// The fixture pages have bare heads; with these on, the 20-line cap per section would cut off the lines the tests look for.
const HEAD_RULES_OFF = { 'canonical-missing': 'off', 'og-image-missing': 'off', 'viewport-missing': 'off' } as const;

/** Builds a fixture (the basic one by default) with the audit on and returns everything it logged. */
async function buildOutput(name: string, fixture = root): Promise<string> {
  const lines: string[] = [];
  const capture = (chunk: unknown) => { lines.push(String(chunk)); return true; };
  const out = vi.spyOn(process.stdout, 'write').mockImplementation(capture);
  const err = vi.spyOn(process.stderr, 'write').mockImplementation(capture);
  const log = vi.spyOn(console, 'log').mockImplementation((...a) => { lines.push(a.join(' ')); });
  const warn = vi.spyOn(console, 'warn').mockImplementation((...a) => { lines.push(a.join(' ')); });
  try {
    await build({ root: fixture, outDir: `${fixture}dist/${name}/`, site: 'https://example.com', logLevel: 'warn', integrations: [seo({ site: { name: 'Fixture' }, indexable: true, audit: { rules: HEAD_RULES_OFF } })] });
  } finally {
    [out, err, log, warn].forEach((s) => s.mockRestore());
  }
  return lines.join('');
}

describe('astrosuite-seo integration', () => {
  afterEach(async () => {
    for (const fixture of ['basic', 'generated', 'injected']) {
      await rm(fileURLToPath(new URL(`./fixtures/${fixture}/.astro/`, import.meta.url)), { recursive: true, force: true });
    }
  });
  afterAll(() => {
    for (const fixture of ['basic', 'generated', 'injected', 'migration']) {
      expect(existsSync(fileURLToPath(new URL(`./fixtures/${fixture}/.astro/`, import.meta.url))), `${fixture}/.astro left behind`).toBe(false);
    }
  });

  test('writes an indexable robots.txt with the sitemap', async () => {
    const read = await buildFixture('indexable', { indexable: true, robots: { disallow: ['/admin/'] } });
    expect(await read('robots.txt')).toBe('User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: https://example.com/sitemap-index.xml\n');
  }, 60_000);

  test('robots.txt links the sitemap under the Astro base (STR-6)', async () => {
    await build({ root, base: '/blog', outDir: outDir('robots-base'), site: 'https://example.com', logLevel: 'error', integrations: [seo({ site: { name: 'F' }, indexable: true, audit: false, linkCheck: false })] });
    const robots = await readFile(`${outDir('robots-base')}robots.txt`, 'utf8');
    expect(robots).toContain('Sitemap: https://example.com/blog/sitemap-index.xml\n');
    await expect(readFile(`${outDir('robots-base')}sitemap-index.xml`, 'utf8')).resolves.toContain('https://example.com/blog/sitemap-0.xml');
  }, 60_000);

  test('robots.txt links the sitemap where @astrojs/sitemap puts it when site has a path (STR-6)', async () => {
    for (const [name, base] of [['robots-site-path-base', '/blog'], ['robots-site-path', '/']] as const) {
      await build({ root, base, outDir: outDir(name), site: 'https://example.com/sub', logLevel: 'error', integrations: [seo({ site: { name: 'F' }, indexable: true, audit: false, linkCheck: false })] });
      const index = await readFile(`${outDir(name)}sitemap-index.xml`, 'utf8');
      const child = /<loc>([^<]+sitemap-0\.xml)<\/loc>/.exec(index)?.[1];
      expect(child).toBeDefined();
      const robots = await readFile(`${outDir(name)}robots.txt`, 'utf8');
      expect(robots).toContain(`Sitemap: ${new URL('sitemap-index.xml', child).href}\n`);
    }
  }, 60_000);

  test('writes a blocking robots.txt when not indexable', async () => {
    const read = await buildFixture('preview', { indexable: false });
    expect(await read('robots.txt')).toBe('User-agent: *\nDisallow: /\n');
  }, 60_000);

  test('a preview build marks every page noindex, with or without <SEO />', async () => {
    const read = await buildFixture('preview-noindex', { indexable: false, sitemap: false, llms: false, linkCheck: false, audit: false, report: { json: 'dist/preview-noindex/report.json' } });
    // With every check off there is nothing to report, and nothing that may replace a committed baseline.
    await expect(read('report.json')).rejects.toThrow();
    for (const file of ['index.html', 'broken/index.html', 'seo/index.html', 'hidden/index.html']) {
      const html = await read(file);
      expect(html.match(/<meta name="robots" content="noindex/g), file).toHaveLength(1);
      expect(html.indexOf('noindex'), file).toBeLessThan(html.indexOf('</head>'));
    }
  }, 60_000);

  test('a preview build reports the same problems, sitemap and llms.txt as production', async () => {
    const production = await buildFixture('same-production', { indexable: true, report: { json: 'dist/same-production/report.json' } });
    const preview = await buildFixture('same-preview', { indexable: false, report: { json: 'dist/same-preview/report.json' } });
    const report = JSON.parse(await preview('report.json'));
    expect(report).toEqual(JSON.parse(await production('report.json')));
    expect(report.problems).toContainEqual(expect.objectContaining({ page: '/seo/', rule: 'thin-content' }));
    expect(report.problems.map((p: { page: string }) => p.page)).not.toContain('/hidden/');
    expect(await preview('sitemap-0.xml')).toBe(await production('sitemap-0.xml'));
    expect(await preview('llms.txt')).toBe(await production('llms.txt'));
  }, 60_000);

  test('failOnError fails a preview build too', async () => {
    // /seo/ uses <SEO /> and is the only page with a short description, so only an audit that reads it can fail here.
    const rules = { 'description-missing': 'off', 'structured-data-invalid': 'off', 'title-missing': 'off', 'description-length': 'error' } as const;
    await expect(buildFixture('preview-fails', { indexable: false, audit: { failOnError: true, rules } })).rejects.toThrow(/1 SEO error/);
  }, 60_000);

  test('writes a sitemap that leaves out disallowed paths', async () => {
    const read = await buildFixture('sitemap', { indexable: true, robots: { disallow: ['/admin/'] } });
    const xml = await read('sitemap-0.xml');
    expect(xml).toContain('<loc>https://example.com/</loc>');
    expect(xml).not.toContain('/admin/');
  }, 60_000);

  test('a site that already uses @astrojs/sitemap keeps its own: no second sitemap is added', async () => {
    const out = outDir('own-sitemap');
    const own = sitemap({ filter: (page) => !page.includes('/canonical') });
    await build({ root, outDir: out, site: 'https://example.com', logLevel: 'error', integrations: [own, seo({ site: { name: 'Fixture' }, indexable: true })] });
    const xml = await readFile(`${out}sitemap-0.xml`, 'utf8');
    expect(xml).toContain('<loc>https://example.com/</loc>');
    expect(xml).not.toContain('/canonical');
  }, 60_000);

  test('the sitemap is written before integrations an adapter adds run, so a copy of the output includes it', async () => {
    const out = outDir('sitemap-order');
    let seen = false;
    // What @astrojs/vercel does: listed first, it adds an integration that copies the built files when the build is done.
    const adapter = {
      name: 'adapter',
      hooks: {
        'astro:config:setup': ({ updateConfig }: { updateConfig: (config: object) => unknown }) => {
          updateConfig({ integrations: [{ name: 'copy', hooks: { 'astro:build:done': () => { seen = existsSync(`${out}sitemap-index.xml`); } } }] });
        },
      },
    };
    await build({ root, outDir: out, site: 'https://example.com', logLevel: 'error', integrations: [adapter, seo({ site: { name: 'Fixture' }, indexable: true })] });
    expect(seen).toBe(true);
  }, 60_000);

  test('sitemap matches robots.disallow like crawlers do: * wildcards and $ anchors (TG-VAL-1)', async () => {
    const read = await buildFixture('sitemap-wildcard', { indexable: true, robots: { disallow: ['/adm*/', '/*canonical/$'] } });
    const xml = await read('sitemap-0.xml');
    expect(xml).toContain('<loc>https://example.com/seo/</loc>');
    expect(xml).not.toContain('/admin/');
    expect(xml).not.toContain('/canonical/');
  }, 60_000);

  test('leaves noindex pages out of the sitemap, even with a user filter', async () => {
    const read = await buildFixture('sitemap-noindex', { indexable: true, sitemap: { filter: (page: string) => !page.includes('/broken/') } });
    const xml = await read('sitemap-0.xml');
    expect(xml).toContain('<loc>https://example.com/seo/</loc>');
    expect(xml).not.toContain('/hidden/');
    expect(xml).not.toContain('/broken/');
  }, 60_000);

  test('leaves noindex pages out of the sitemap when llms, linkCheck and audit are off', async () => {
    const read = await buildFixture('sitemap-only', { indexable: true, llms: false, linkCheck: false, audit: false });
    const xml = await read('sitemap-0.xml');
    expect(xml).toContain('<loc>https://example.com/seo/</loc>');
    expect(xml).not.toContain('/hidden/');
  }, 60_000);

  test('leaves noindex pages out of the sitemap when Astro base is set', async () => {
    await build({ root, outDir: outDir('sitemap-base'), site: 'https://example.com', base: '/blog', logLevel: 'error', integrations: [seo({ site: { name: 'Fixture' }, indexable: true })] });
    const xml = await readFile(`${outDir('sitemap-base')}sitemap-0.xml`, 'utf8');
    expect(xml).toContain('<loc>https://example.com/blog/seo/</loc>');
    expect(xml).not.toContain('/hidden/');
  }, 60_000);

  test('reports the deeper audit rules during a real build', async () => {
    const output = await buildOutput('rules');
    expect(output).toMatch(/Warning on \/seo\/: .*\[orphan-page\]/);
    expect(output).toMatch(/Warning on \/canonical\/: .*\/hidden\/.*\[canonical-target\]/);
    expect(output).toMatch(/\[thin-content\]/);
    expect(output).not.toMatch(/Warning on \/: .*\[orphan-page\]/);
  }, 60_000);

  test('page text in log lines can never start a GitHub workflow command (SEC-E2E-1)', async () => {
    const output = await buildOutput('injected', fileURLToPath(new URL('./fixtures/injected/', import.meta.url)));
    expect(output).toContain('::error::injectedalt');
    expect(output).toContain('::error::injectedhref');
    expect(output.split(/\r?\n|\r/).filter((line) => line.includes('::error::injected') && !line.includes('[WARN]'))).toEqual([]);
  }, 60_000);

  test('robots "none" in any letter case keeps a page out of the sitemap and llms files (SEC-4)', async () => {
    const read = await buildFixture('robots-none', { indexable: true });
    expect(await read('sitemap-0.xml')).not.toContain('/robots-none/');
    expect(await read('llms.txt')).not.toContain('/robots-none/');
    expect(await read('llms-full.txt')).not.toContain('Private robots-none text');
  }, 60_000);

  test('reports invalid and incomplete JSON-LD during a real build', async () => {
    const output = await buildOutput('structured');
    expect(output).toMatch(/Error on \/structured\/: JSON-LD block 1 is not valid JSON.*\[structured-data-invalid\]/);
    expect(output).toMatch(/Warning on \/structured\/: Event is missing location \[structured-data-missing\]/);
    expect(output).not.toMatch(/Warning on \/: .*\[structured-data-missing\]/);
  }, 60_000);

  test('skips the sitemap without a site URL', async () => {
    const read = await buildFixture('nosite', {}, null);
    await expect(read('sitemap-index.xml')).rejects.toThrow();
  }, 60_000);

  test('JsonLd renders safe structured data', async () => {
    const read = await buildFixture('jsonld', {});
    const html = await read('index.html');
    const json = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1];
    expect(json).toBeDefined();
    expect(JSON.parse(json!).mainEntity[0].name).toBe('</script><b>x</b>');
    expect(html).not.toContain('<b>x</b>');
  }, 60_000);

  test('writes llms.txt listing indexable pages', async () => {
    const read = await buildFixture('llms', { indexable: true, llms: { exclude: ['/admin/'] } });
    const txt = await read('llms.txt');
    expect(txt).toContain('# Fixture\n');
    expect(txt).toContain('- [Fixture](https://example.com/)');
    expect(txt).not.toContain('/admin/');
  }, 60_000);

  test('writes llms-full.txt with page text, and not when llms.full is false', async () => {
    const read = await buildFixture('llms-full', { indexable: true, llms: { exclude: ['/admin/'] } });
    const txt = await read('llms-full.txt');
    expect(txt).toContain('# Fixture\n');
    expect(txt).toContain('## Head test | Fixture\n\nURL: https://example.com/seo/\n\n### Head test');
    expect(txt).not.toContain('/admin/');
    expect(txt).not.toContain('URL: https://example.com/hidden/');
    const off = await buildFixture('llms-full-off', { indexable: true, llms: { full: false } });
    await expect(off('llms-full.txt')).rejects.toThrow();
    expect(await off('llms.txt')).toContain('# Fixture');
  }, 60_000);

  test('llms files use the Astro base and leave out robots.txt-disallowed pages (AIR-1, SEC-AI-1)', async () => {
    const options = { site: { name: 'Fixture' }, indexable: true, robots: { disallow: ['/blog/canonical/'] } };
    await build({ root, outDir: outDir('llms-base'), site: 'https://example.com', base: '/blog', logLevel: 'error', integrations: [seo(options)] });
    const read = (file: string) => readFile(`${outDir('llms-base')}${file}`, 'utf8');
    const full = await read('llms-full.txt');
    const txt = await read('llms.txt');
    expect(full).toContain('URL: https://example.com/blog/seo/\n');
    expect(txt).toContain('(https://example.com/blog/seo/)');
    expect(full).not.toContain('canonical/');
    expect(txt).not.toContain('canonical/');
  }, 60_000);

  test('writes AI crawler rules into robots.txt', async () => {
    const read = await buildFixture('robots-ai', { indexable: true, robots: { contentSignal: { search: true, aiTrain: false }, blockAiTraining: true } });
    const txt = await read('robots.txt');
    expect(txt).toMatch(/^User-agent: \*\nContent-Signal: search=yes, ai-train=no\nAllow: \/\n\nUser-agent: GPTBot\n/);
    expect(txt).toContain('User-agent: meta-externalagent\nDisallow: /\n');
    expect(txt).not.toContain('OAI-SearchBot');
  }, 60_000);

  test('fails the build on broken links when failOnBroken is set', async () => {
    await expect(buildFixture('links', { linkCheck: { failOnBroken: true } })).rejects.toThrow(/1 broken link/);
  }, 60_000);

  test('fails the build on SEO errors when failOnError is set', async () => {
    await expect(buildFixture('audit', { linkCheck: false, audit: { failOnError: true } })).rejects.toThrow(/SEO error/);
  }, 60_000);

  test('baseline mode: SEO_BASELINE=update writes the file, known problems then pass, new ones still fail', async () => {
    const path = 'dist/baseline/seo-baseline.json';
    const options: Opts = { linkCheck: { failOnBroken: true }, audit: { failOnError: true }, baseline: { path } };
    process.env.SEO_BASELINE = 'update';
    try {
      await expect(buildFixture('baseline-update', options)).resolves.toBeTypeOf('function');
    } finally {
      delete process.env.SEO_BASELINE;
    }
    const file = `${root}${path}`;
    const saved = JSON.parse(await readFile(file, 'utf8'));
    expect(saved.version).toBe(1);
    expect(saved.issues).toContain('broken-link|/broken/|/nope/');
    await expect(buildFixture('baseline-known', options)).resolves.toBeTypeOf('function');
    const dropped = saved.issues.filter((k: string) => !k.startsWith('broken-link|'));
    await writeFile(file, JSON.stringify({ version: 1, issues: dropped }));
    await expect(buildFixture('baseline-new', options)).rejects.toThrow(/Build failed: 1 broken link\(s\)\./);
  }, 120_000);

  test('report: GitHub annotations, job summary and JSON report from a real build', async () => {
    const summary = `${root}dist/report-summary.md`;
    await rm(summary, { force: true });
    const lines: string[] = [];
    const out = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => (lines.push(String(chunk)), true));
    process.env.GITHUB_ACTIONS = 'true';
    process.env.GITHUB_STEP_SUMMARY = summary;
    try {
      await buildFixture('report', { report: { json: 'dist/report/seo-report.json' } });
    } finally {
      out.mockRestore();
      process.env.GITHUB_ACTIONS = '';
      process.env.GITHUB_STEP_SUMMARY = '';
    }
    const annotations = lines.join('').split('\n').filter((l) => l.startsWith('::'));
    expect(annotations).toContain('::warning title=SEO broken-link::/broken/: Broken link: /nope/');
    expect(await readFile(summary, 'utf8')).toContain('| warning | broken-link | /broken/ | Broken link: /nope/ |');
    const report = JSON.parse(await readFile(`${root}dist/report/seo-report.json`, 'utf8'));
    expect(report.version).toBe(1);
    expect(report.problems).toContainEqual({ key: 'broken-link|/broken/|/nope/', rule: 'broken-link', level: 'warning', page: '/broken/', message: 'Broken link: /nope/', known: false });
    expect(report.problems.length).toBe(annotations.filter((l) => !l.includes('more new SEO problems')).length);
  }, 60_000);

  test('only warns by default', async () => {
    await expect(buildFixture('warn', {})).resolves.toBeTypeOf('function');
  }, 60_000);

  test('SEO component renders title, description, canonical and social tags', async () => {
    const read = await buildFixture('head', { indexable: true });
    const html = await read('seo/index.html');
    expect(html).toContain('<title>Head test | Fixture</title>');
    expect(html).toContain('<meta name="description" content="A page that tests the SEO component.">');
    expect(html).toContain('<link rel="canonical" href="https://example.com/seo/">');
    expect(html).toContain('<meta property="og:title" content="Head test">');
    expect(html).not.toContain('noindex');
  }, 60_000);

  test('links to generated files (llms.txt, sitemap, robots.txt) are not broken', async () => {
    const gen = fileURLToPath(new URL('./fixtures/generated/', import.meta.url));
    await expect(
      build({ root: gen, outDir: `${gen}dist/`, site: 'https://example.com', logLevel: 'error', integrations: [seo({ site: { name: 'G' }, linkCheck: { failOnBroken: true } })] }),
    ).resolves.toBeUndefined();
  }, 60_000);

  test('llms files leave out the 404 page, like the sitemap (AIR-404)', async () => {
    const gen = fileURLToPath(new URL('./fixtures/generated/', import.meta.url));
    await build({ root: gen, outDir: `${gen}dist/`, site: 'https://example.com', logLevel: 'error', integrations: [seo({ site: { name: 'G' }, indexable: true })] });
    const read = (file: string) => readFile(`${gen}dist/${file}`, 'utf8');
    expect(await read('sitemap-0.xml')).not.toContain('404');
    expect(await read('llms.txt')).not.toContain('404');
    expect(await read('llms-full.txt')).not.toContain('Page not found');
    expect(await read('llms.txt')).toContain('(https://example.com/)');
  }, 60_000);

  describe('migration guard', () => {
    const migrationRoot = fileURLToPath(new URL('./fixtures/migration/', import.meta.url));
    afterEach(async () => {
      await rm(`${migrationRoot}.astro/`, { recursive: true, force: true });
    });

    /** Builds the migration fixture (redirect pages off, so only redirect rules can cover old URLs) and returns its log. */
    async function buildMigration(name: string, migration: SeoOptions['migration'], redirects: Record<string, string>) {
      const lines: string[] = [];
      const capture = (chunk: unknown) => { lines.push(String(chunk)); return true; };
      const spies = [
        vi.spyOn(process.stdout, 'write').mockImplementation(capture),
        vi.spyOn(process.stderr, 'write').mockImplementation(capture),
        vi.spyOn(console, 'log').mockImplementation((...a) => { lines.push(a.join(' ')); }),
        vi.spyOn(console, 'warn').mockImplementation((...a) => { lines.push(a.join(' ')); }),
      ];
      try {
        const options = { site: { name: 'M' }, linkCheck: false, audit: false, llms: false, migration } as const;
        await build({ root: migrationRoot, outDir: `${migrationRoot}dist/${name}/`, site: 'https://example.com', logLevel: 'info', redirects, build: { redirects: false }, integrations: [seo(options)] });
        return { output: lines.join(''), error: undefined };
      } catch (error) {
        return { output: lines.join(''), error: error as Error };
      } finally {
        spies.forEach((s) => s.mockRestore());
      }
    }

    test('a text list: pages, Astro, _redirects, vercel.json and netlify.toml redirects cover old URLs; the rest fail the build', async () => {
      const { output, error } = await buildMigration('text', { urls: 'old-urls.txt', failOnMissing: true }, { '/archive/[year]/[slug]': '/news/[year]/[slug]' });
      expect(error?.message).toMatch(/\[astrosuite-seo\] Build failed: 1 old URL\(s\) not covered/);
      expect(output).toContain('Old URL not covered: /gone/ (no page and no redirect)');
      expect(output.match(/Old URL not covered/g)).toHaveLength(1);
    }, 60_000);

    test('a sitemap index with a local child: all covered, remote child skipped, one-line summary', async () => {
      const { output, error } = await buildMigration('sitemap', { urls: 'old/sitemap-index.xml', failOnMissing: true }, { '/old-news': '/' });
      expect(error).toBeUndefined();
      expect(output).toContain('Migration guard: all 3 old URL paths are covered.');
      expect(output).toContain('skipped the remote sitemap https://old.example.com/remote-sitemap.xml');
    }, 60_000);

    test('rejects a urls file outside the project root', async () => {
      const { error } = await buildMigration('outside', { urls: '../basic/src/pages/index.astro' }, {});
      expect(error?.message).toMatch(/outside the project root/);
    }, 60_000);
  });

  test('writes no robots.txt when robots is false', async () => {
    const read = await buildFixture('off', { robots: false });
    await expect(read('robots.txt')).rejects.toThrow();
  }, 60_000);
});
