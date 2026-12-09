import { readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'astro';
import { afterEach, describe, expect, test } from 'vitest';
import seo, { type SeoOptions } from '../src/index';

const root = fileURLToPath(new URL('./fixtures/basic/', import.meta.url));
const outDir = (name: string) => fileURLToPath(new URL(`./fixtures/basic/dist/${name}/`, import.meta.url));

async function buildFixture(name: string, options: SeoOptions) {
  await build({ root, outDir: outDir(name), site: 'https://example.com', logLevel: 'error', integrations: [seo(options)] });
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

  test('writes no robots.txt when robots is false', async () => {
    const read = await buildFixture('off', { robots: false });
    await expect(read('robots.txt')).rejects.toThrow();
  }, 60_000);
});
