import { access, readFile, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileExists } from './links';
import { astroRedirectPattern, matchesAny, parseNetlifyToml, parseRedirectsFile, parseVercelJson } from './redirects';

/** Old URLs (or a project file listing them) that must still resolve after the move to Astro. */
export interface MigrationOptions {
  urls: string[] | string;
  failOnMissing?: boolean;
}

/** Where the migration guard looks for redirects: absolute paths, plus the Astro `redirects` keys. */
export interface MigrationProject {
  root: string;
  publicDir: string;
  redirects: string[];
}

export interface MigrationResult {
  total: number;
  /** Old paths with no built page and no redirect, as listed (pathname only). */
  missing: string[];
}

type Warn = (message: string) => void;

const MAX_INDEX_DEPTH = 5;
const REMOTE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/** True when `path` is `root` or lies inside it (lexically). */
export const isInside = (root: string, path: string): boolean => {
  const rel = relative(root, path);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};

/** Resolves `target` and refuses anything outside the project root (already a real path), symlinks included. */
async function safePath(root: string, target: string, label: string): Promise<string> {
  const outside = new Error(`[astrosuite-seo] migration.urls file ${label} is outside the project root.`);
  if (!isInside(root, target)) throw outside;
  let real: string;
  try {
    real = await realpath(target);
  } catch {
    throw new Error(`[astrosuite-seo] migration.urls file not found: ${label}`);
  }
  if (!isInside(root, real)) throw outside;
  return real;
}

function decodeXml(text: string): string {
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

/** Every `<loc>` value, CDATA unwrapped. A linear indexOf scan: a regex here backtracks badly on an unclosed `<loc>`. */
function sitemapLocs(xml: string): string[] {
  const locs: string[] = [];
  for (let start = xml.indexOf('<loc>'); start !== -1; start = xml.indexOf('<loc>', start)) {
    const end = xml.indexOf('</loc>', start + 5);
    if (end === -1) break;
    const raw = xml.slice(start + 5, end).trim();
    const cdata = raw.startsWith('<![CDATA[') && raw.endsWith(']]>') ? raw.slice(9, -3).trim() : undefined;
    locs.push(cdata ?? decodeXml(raw));
    start = end + 6;
  }
  return locs;
}

/** The file name of a remote sitemap URL (`https://old.com/sitemap-0.xml` -> `sitemap-0.xml`), if it has one. */
function remoteName(loc: string): string | undefined {
  try {
    return basename(new URL(loc).pathname) || undefined;
  } catch {
    return undefined;
  }
}

/**
 * A remote index child is never fetched, but a copy saved next to the index under the same file name is read instead:
 * sitemap indexes must list absolute URLs, so a downloaded index otherwise yields nothing.
 */
async function localCopy(loc: string, dir: string): Promise<string | undefined> {
  const name = remoteName(loc);
  if (!name) return undefined;
  const path = join(dir, name);
  try {
    await access(path);
    return path;
  } catch {
    return undefined;
  }
}

/**
 * Reads a sitemap (following local sitemap-index children) or a one-URL-per-line text file. Never fetches.
 * Each file is read once (`seen` holds real paths), so an index that lists itself or another index in a cycle stops.
 */
async function readUrlFile(root: string, target: string, label: string, warn: Warn, seen: Set<string>, depth = 0): Promise<string[]> {
  if (depth > MAX_INDEX_DEPTH) throw new Error(`[astrosuite-seo] migration.urls: sitemap indexes nest deeper than ${MAX_INDEX_DEPTH} levels at ${label}.`);
  const file = await safePath(root, target, label);
  if (seen.has(file)) return [];
  seen.add(file);
  const text = await readFile(file, 'utf8');
  if (!text.replace(/^﻿/, '').trimStart().startsWith('<')) {
    return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  }
  const locs = sitemapLocs(text);
  if (!/<sitemapindex[\s>]/.test(text)) return locs;
  const children = await Promise.all(
    [...new Set(locs)].map(async (loc) => {
      if (!REMOTE.test(loc)) return readUrlFile(root, resolve(dirname(file), loc.replace(/^\/+/, '')), loc, warn, seen, depth + 1);
      const copy = await localCopy(loc, dirname(file));
      if (copy) return readUrlFile(root, copy, `${basename(copy)} (local copy of ${loc})`, warn, seen, depth + 1);
      warn(`Migration guard skipped the remote sitemap ${loc} in ${label}: only local files are read, and no ${remoteName(loc) ?? 'file'} was found next to it.`);
      return [];
    }),
  );
  return children.flat();
}

/** An old URL: its pathname, and its host when it was listed as an absolute URL. */
export interface OldUrl {
  host?: string;
  path: string;
}

function toOldUrl(entry: string): OldUrl {
  const trimmed = entry.trim();
  let url: URL;
  try {
    url = new URL(trimmed, 'http://x');
  } catch {
    throw new Error(`[astrosuite-seo] migration.urls: "${entry}" is not a URL or path.`);
  }
  return REMOTE.test(trimmed) && url.host ? { host: url.host, path: url.pathname } : { path: url.pathname };
}

/** The unique old URLs: a list, or a sitemap / text file path relative to the project root. */
export async function loadOldUrls(urls: string[] | string, root: string, warn: Warn): Promise<OldUrl[]> {
  const realRoot = Array.isArray(urls) ? root : await realpath(root);
  const entries = Array.isArray(urls) ? urls : await readUrlFile(realRoot, resolve(realRoot, urls), urls, warn, new Set());
  const unique = new Map(entries.map(toOldUrl).map((u) => [`${u.host ?? ''}${u.path}`, u]));
  return [...unique.values()];
}

/** The unique pathnames of the old URLs. */
export async function loadOldPaths(urls: string[] | string, root: string, warn: Warn): Promise<string[]> {
  return [...new Set((await loadOldUrls(urls, root, warn)).map((u) => u.path))];
}

async function readOptional(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

interface Redirects {
  /** Host redirects (_redirects, vercel.json, netlify.toml) see the full path. */
  host: RegExp[];
  /** Astro redirects, like pages, are relative to the Astro base. */
  site: RegExp[];
}

async function loadRedirects(project: MigrationProject, warn: Warn): Promise<Redirects> {
  const [redirectsFile, vercel, netlify] = await Promise.all([
    readOptional(join(project.publicDir, '_redirects')),
    readOptional(join(project.root, 'vercel.json')),
    readOptional(join(project.root, 'netlify.toml')),
  ]);
  return {
    host: [
      ...(redirectsFile === undefined ? [] : parseRedirectsFile(redirectsFile)),
      ...(vercel === undefined ? [] : parseVercelJson(vercel, warn)),
      ...(netlify === undefined ? [] : parseNetlifyToml(netlify)),
    ],
    site: project.redirects.map(astroRedirectPattern),
  };
}

const safeDecode = (path: string): string => {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
};

/** `path` relative to the Astro base, or undefined when it lies outside it. */
function underBase(path: string, base: string): string | undefined {
  const prefix = base.replace(/\/$/, '');
  if (prefix && path !== prefix && !path.startsWith(`${prefix}/`)) return undefined;
  return path.slice(prefix.length) || '/';
}

/** Redirect rules are written either percent-encoded or decoded, so both forms of the path are tried. */
function isCovered({ host, path }: OldUrl, files: ReadonlySet<string>, redirects: Redirects, base: string): boolean {
  const decoded = safeDecode(path);
  const forms = [...new Set([path, decoded])];
  const hostForms = host ? forms.map((f) => `${host}${f}`) : [];
  if ([...forms, ...hostForms].some((f) => matchesAny(redirects.host, f))) return true;
  const sitePath = underBase(decoded, base);
  if (sitePath === undefined) return false;
  const bare = sitePath.replace(/(.)\/$/, '$1');
  const dir = sitePath.replace(/\/index\.html$/, '/');
  if (fileExists(files, sitePath) || fileExists(files, bare) || fileExists(files, dir)) return true;
  return forms.some((f) => {
    const site = underBase(f, base);
    return site !== undefined && matchesAny(redirects.site, site);
  });
}

/** Checks every old URL against the built files and the project's redirects. */
export async function checkMigration(
  options: MigrationOptions,
  project: MigrationProject,
  files: ReadonlySet<string>,
  base: string,
  warn: Warn,
): Promise<MigrationResult> {
  const urls = await loadOldUrls(options.urls, project.root, warn);
  const redirects = await loadRedirects(project, warn);
  const missing = urls.filter((u) => !isCovered(u, files, redirects, base)).map((u) => u.path);
  return { total: urls.length, missing: [...new Set(missing)] };
}
