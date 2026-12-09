import { readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'astro';
import { afterEach, describe, expect, test } from 'vitest';
import seo, { type SeoOptions } from '../src/index';

type Opts = Omit<SeoOptions, 'site'>;

const root = fileURLToPath(new URL('./fixtures/basic/', import.meta.url));
const outDir = (name: string) => fileURLToPath(new URL(`./fixtures/basic/dist/${name}/`, import.meta.url));

async function buildFixture(name: string, options: Opts, site: string | null = 'https://example.com') {
  await build({ root, outDir: outDir(name), site: site ?? undefined, logLevel: 'error', integrations: [seo({ site: { name: 'Fixture' }, ...options })] });
  return (file: string) => readFile(`${outDir(name)}${file}`, 'utf8');
}

describe('astrosuite-seo integration', () => {
  afterEach(async () => {
    await rm(fileURLToPath(new URL('./fixtures/basic/.astro/', import.meta.url)), { recursive: true, force: true });
  });

  test('writes an indexable robots.txt with the sitemap', async () => {
    const read = await buildFixture('indexable', { indexable: true, robots: { disallow: ['/admin/'] } });
    expect(await read('robots.txt')).toBe('User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: https://example.com/sitemap-index.xml\n');
  }, 60_000);

  test('writes a blocking robots.txt when not indexable', async () => {
    const read = await buildFixture('preview', { indexable: false });
    expect(await read('robots.txt')).toBe('User-agent: *\nDisallow: /\n');
  }, 60_000);

  test('writes a sitemap that leaves out disallowed paths', async () => {
    const read = await buildFixture('sitemap', { indexable: true, robots: { disallow: ['/admin/'] } });
    const xml = await read('sitemap-0.xml');
    expect(xml).toContain('<loc>https://example.com/</loc>');
    expect(xml).not.toContain('/admin/');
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

  test('writes no robots.txt when robots is false', async () => {
    const read = await buildFixture('off', { robots: false });
    await expect(read('robots.txt')).rejects.toThrow();
  }, 60_000);
});
