import { realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

/** True when `path` is `root` or lies inside it (lexically). */
const isInside = (root: string, path: string): boolean => {
  const rel = relative(root, path);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};

/** The real path of `path`: symlinks resolved in its nearest existing ancestor, the missing rest appended as is. */
async function realTarget(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || dirname(path) === path) throw error;
    return join(await realTarget(dirname(path)), basename(path));
  }
}

/**
 * Resolves `path` from the project root and returns its real path. Throws `outside()` when it lies outside the root,
 * lexically or through a symlink, whether or not the file exists yet.
 */
export async function pathInsideRoot(root: string, path: string, outside: () => Error): Promise<string> {
  const target = resolve(root, path);
  if (!isInside(root, target)) throw outside();
  const [realRoot, real] = await Promise.all([realpath(root), realTarget(target)]);
  if (!isInside(realRoot, real)) throw outside();
  return real;
}
