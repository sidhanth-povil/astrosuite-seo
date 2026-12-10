import { lstat, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { pathInsideRoot, writeFileInside } from '../src/build/paths';

let root: string;
let outside: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'astrosuite-seo-paths-'));
  outside = await mkdtemp(join(tmpdir(), 'astrosuite-seo-out-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

const OUTSIDE = () => new Error('OUTSIDE');
const real = (path: string) => pathInsideRoot(root, '.', OUTSIDE).then((r) => join(r, path));

test('a dangling symlink that points outside the root is refused (SEC-8)', async () => {
  await symlink(join(outside, 'not-yet.json'), join(root, 'dangling.json'));
  await expect(pathInsideRoot(root, 'dangling.json', OUTSIDE)).rejects.toThrow('OUTSIDE');
});

test('a symlink to a file inside the root, existing or not yet, resolves to its target', async () => {
  await symlink(join(root, 'target.json'), join(root, 'dangling.json'));
  expect(await pathInsideRoot(root, 'dangling.json', OUTSIDE)).toBe(await real('target.json'));
  await writeFile(join(root, 'target.json'), '{}');
  expect(await pathInsideRoot(root, 'dangling.json', OUTSIDE)).toBe(await real('target.json'));
});

test('a normal new file, with missing parent folders, resolves inside the root', async () => {
  expect(await pathInsideRoot(root, 'a/b/new.json', OUTSIDE)).toBe(await real('a/b/new.json'));
});

test('writeFileInside replaces a symlink planted after the check instead of following it', async () => {
  const file = await pathInsideRoot(root, 'sub/report.json', OUTSIDE);
  await writeFileInside(file, 'first');
  await rm(file);
  await symlink(join(outside, 'planted.json'), file);
  await writeFileInside(file, 'second');
  await expect(readFile(join(outside, 'planted.json'), 'utf8')).rejects.toThrow();
  expect((await lstat(file)).isSymbolicLink()).toBe(false);
  expect(await readFile(file, 'utf8')).toBe('second');
});
