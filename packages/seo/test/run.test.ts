import { mkdtemp, rm, writeFile } from 'node:fs/promises';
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
