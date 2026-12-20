import { randomBytes } from 'node:crypto';
import { lstat, mkdir, readlink, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

/** True when `path` is `root` or lies inside it (lexically). */
export const isInside = (root: string, path: string): boolean => {
  const rel = relative(root, path);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};

/** True when `path` itself exists, symlinks not followed: a dangling symlink exists. */
const exists = (path: string): Promise<boolean> => lstat(path).then(() => true, () => false);

/**
 * The real path of `path`: symlinks resolved in its nearest existing ancestor, the missing rest appended as is.
 * A dangling symlink is followed to the file it would create, so its target is what gets checked.
 */
export async function realTarget(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || dirname(path) === path) throw error;
    if (await exists(path)) return realTarget(resolve(dirname(path), await readlink(path)));
    return join(await realTarget(dirname(path)), basename(path));
  }
}

/**
 * Resolves `path` from the project root and returns its real path. Throws `outside()` when it lies outside the root,
 * lexically or through a symlink (dangling ones included), whether or not the file exists yet.
 */
export async function pathInsideRoot(root: string, path: string, outside: () => Error): Promise<string> {
  const target = resolve(root, path);
  if (!isInside(root, target)) throw outside();
  const [realRoot, real] = await Promise.all([realpath(root), realTarget(target)]);
  if (!isInside(realRoot, real)) throw outside();
  return real;
}

/**
 * Writes `file` (a path from `pathInsideRoot`) through a fresh temp file in the same folder and a rename, so a
 * symlink planted at `file` after the check is replaced, never followed.
 */
export async function writeFileInside(file: string, content: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const temp = join(dirname(file), `.${basename(file)}.${randomBytes(6).toString('hex')}.tmp`);
  try {
    await writeFile(temp, content, { flag: 'wx' });
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}
