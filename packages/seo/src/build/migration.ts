import { readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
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

const isInside = (root: string, path: string): boolean => {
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

/** Reads a sitemap (following local sitemap-index children) or a one-URL-per-line text file. Never fetches. */
async function readUrlFile(root: string, target: string, label: string, warn: Warn, depth = 0): Promise<string[]> {
  if (depth > MAX_INDEX_DEPTH) throw new Error(`[astrosuite-seo] migration.urls: sitemap indexes nest deeper than ${MAX_INDEX_DEPTH} levels at ${label}.`);
  const file = await safePath(root, target, label);
  const text = await readFile(file, 'utf8');
  if (!text.replace(/^﻿/, '').trimStart().startsWith('<')) {
    return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  }
  const locs = sitemapLocs(text);
  if (!/<sitemapindex[\s>]/.test(text)) return locs;
  const children = await Promise.all(
    locs.map((loc) => {
      if (!REMOTE.test(loc)) return readUrlFile(root, resolve(dirname(file), loc.replace(/^\/+/, '')), loc, warn, depth + 1);
      warn(`Migration guard skipped the remote sitemap ${loc} in ${label}: only local files are read.`);
      return [];
    }),
  );
  return children.flat();
}

function toPathname(entry: string): string {
  try {
    return new URL(entry.trim(), 'http://x').pathname;
  } catch {
    throw new Error(`[astrosuite-seo] migration.urls: "${entry}" is not a URL or path.`);
  }
}

/** The unique pathnames of the old URLs: a list, or a sitemap / text file path relative to the project root. */
export async function loadOldPaths(urls: string[] | string, root: string, warn: Warn): Promise<string[]> {
  if (Array.isArray(urls)) return [...new Set(urls.map(toPathname))];
  const realRoot = await realpath(root);
  const entries = await readUrlFile(realRoot, resolve(realRoot, urls), urls, warn);
  return [...new Set(entries.map(toPathname))];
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

async function loadRedirects(project: MigrationProject): Promise<Redirects> {
  const [redirectsFile, vercel, netlify] = await Promise.all([
    readOptional(join(project.publicDir, '_redirects')),
    readOptional(join(project.root, 'vercel.json')),
    readOptional(join(project.root, 'netlify.toml')),
  ]);
  return {
    host: [
      ...(redirectsFile === undefined ? [] : parseRedirectsFile(redirectsFile)),
      ...(vercel === undefined ? [] : parseVercelJson(vercel)),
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

function isCovered(path: string, files: ReadonlySet<string>, redirects: Redirects, base: string): boolean {
  const decoded = safeDecode(path);
  if (matchesAny(redirects.host, decoded)) return true;
  const prefix = base.replace(/\/$/, '');
  if (prefix && decoded !== prefix && !decoded.startsWith(`${prefix}/`)) return false;
  const sitePath = decoded.slice(prefix.length) || '/';
  const bare = sitePath.replace(/(.)\/$/, '$1');
  const dir = sitePath.replace(/\/index\.html$/, '/');
  return fileExists(files, sitePath) || fileExists(files, bare) || fileExists(files, dir) || matchesAny(redirects.site, sitePath);
}

/** Checks every old URL against the built files and the project's redirects. */
export async function checkMigration(
  options: MigrationOptions,
  project: MigrationProject,
  files: ReadonlySet<string>,
  base: string,
  warn: Warn,
): Promise<MigrationResult> {
  const paths = await loadOldPaths(options.urls, project.root, warn);
  const redirects = await loadRedirects(project);
  return { total: paths.length, missing: paths.filter((p) => !isCovered(p, files, redirects, base)) };
}
