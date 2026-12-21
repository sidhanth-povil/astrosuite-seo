import { access, readdir, readFile, realpath } from 'node:fs/promises';
import { basename, dirname, join, parse, resolve } from 'node:path';
import { findLandings, type Landings, type LandingSite } from './landing.js';
import { pathInsideRoot } from './paths.js';
import { matchRules, type RedirectRule } from './match-worker.js';
import { astroRedirectPattern, hasUnreadNetlifyRules, hasUnreadVercelRules, parseNetlifyToml, parseRedirectsFile, parseVercelJson } from './redirects.js';
import { hostInputs, isBuilt, siteInputs, type OldUrl } from './url-forms.js';
import type { OldUrls } from './score.js';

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
  /** Patterns of routes with no built file (on-demand pages and endpoints): a path one matches exists. */
  routes?: readonly RegExp[] | undefined;
  /** The destination of each Astro redirect, by key. */
  destinations?: Readonly<Record<string, string>> | undefined;
  /** `routes` without the redirects: pages and endpoints rendered on demand. */
  pageRoutes?: readonly RegExp[] | undefined;
  /** Astro `srcDir`, when a server runs the site: its middleware can then answer paths that have no page. */
  serverSrcDir?: string | undefined;
  /** True when a server falls back to the page in another language (i18n `fallback`), which no route shows. */
  hasServerFallback?: boolean;
  trailingSlash?: 'always' | 'never' | 'ignore' | undefined;
  /** The name of the Astro adapter. */
  adapter?: string | undefined;
  /** Other folders whose files end up on the site: Astro `outDir`, and `src/pages`, where a file becomes a page. */
  deployedDirs?: readonly string[] | undefined;
}

/** What the landing check needs to know about the built site, besides its files. */
export type BuiltSite = Pick<LandingSite, 'redirectPages' | 'ignore' | 'url'>;

export interface MigrationResult extends Landings {
  total: number;
  /** Old paths checked, each counted once, and how many of them still lead to a page. */
  paths: OldUrls;
  /** Old paths with no built page and no redirect, as listed (pathname only). */
  missing: string[];
}

type Warn = (message: string) => void;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const MAX_INDEX_DEPTH = 5;
const REMOTE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/** Resolves `target` and refuses anything outside the project root, symlinks included. */
async function safePath(root: string, target: string, label: string): Promise<string> {
  const file = await pathInsideRoot(root, target, () => new Error(`[astrosuite-seo] migration.urls file ${label} is outside the project root.`));
  try {
    await access(file);
  } catch {
    throw new Error(`[astrosuite-seo] migration.urls file not found: ${label}`);
  }
  return file;
}

function decodeXml(text: string): string {
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

/** Every `<loc>` value, CDATA unwrapped. A linear indexOf scan: a regex here backtracks badly on an unclosed `<loc>`. */
export function sitemapLocs(xml: string): string[] {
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

function toOldUrl(entry: string, isQueryKept: boolean): OldUrl {
  const trimmed = entry.trim();
  let url: URL;
  try {
    url = new URL(trimmed, 'http://x');
  } catch {
    throw new Error(`[astrosuite-seo] migration.urls: "${entry}" is not a URL or path.`);
  }
  const path = isQueryKept ? `${url.pathname}${url.search}` : url.pathname;
  return REMOTE.test(trimmed) && url.host ? { host: url.host, path } : { path };
}

/** WordPress query parameters that pick the page: `/?p=12` is a post, not the homepage. */
const PAGE_QUERY = /[?&](?:p|page_id|attachment_id|cat|tag|author|feed)=/;

/** A build has no pages per query, so `/?p=12` passes as the homepage: say so, and name the check that can tell. */
function warnOfPageQueries(entries: readonly string[], warn: Warn): void {
  const paths = [...new Set(entries.map((entry) => toOldUrl(entry, true).path))].filter((path) => PAGE_QUERY.test(path));
  if (!paths.length) return;
  warn(`Migration guard checked only the path of ${plural(paths.length, 'old URL')} where the query picks the page, such as ${paths[0]}. To check the full address, run this after a deploy: npx astrosuite-seo check <site> --old-urls <file>`);
}

/** The unique old URLs: a list, or a sitemap / text file path relative to the project root. A build has no pages per query, so it is dropped unless asked for. */
export async function loadOldUrls(urls: string[] | string, root: string, warn: Warn, { isQueryKept = false } = {}): Promise<OldUrl[]> {
  const realRoot = Array.isArray(urls) ? root : await realpath(root);
  const entries = Array.isArray(urls) ? urls : await readUrlFile(realRoot, resolve(realRoot, urls), urls, warn, new Set());
  if (!isQueryKept) warnOfPageQueries(entries, warn);
  const unique = new Map(entries.map((entry) => toOldUrl(entry, isQueryKept)).map((u) => [`${u.host ?? ''}${u.path}`, u]));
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

/** Code in the project that the host runs and that can answer any path, and Vercel settings written as code, which are not read. */
const SERVES_ANY_PATH = [
  ...['netlify/functions', 'netlify/edge-functions', 'middleware.js', 'middleware.ts'],
  ...['ts', 'js', 'mjs', 'cjs', 'mts'].map((extension) => `vercel.${extension}`),
];

const WRANGLER_FILES = ['wrangler.jsonc', 'wrangler.json', 'wrangler.toml'];

/** True when a Cloudflare worker of the project's own (not the one the Astro adapter builds) may answer any path. */
async function hasOwnWorker(root: string): Promise<boolean> {
  const configs = await Promise.all(WRANGLER_FILES.map((name) => readOptional(join(root, name))));
  const mains = configs.map((text) => text?.match(/(?:^|[\s{,])"?main"?\s*[:=]\s*["']([^"']+)["']/)?.[1]);
  return mains.some((main) => main !== undefined && !/@astrojs\/cloudflare|(?:^|\/)dist\//.test(main));
}

/** Astro middleware, from `srcDir`. On a static site it runs during the build only. */
const ASTRO_MIDDLEWARE = ['middleware', 'middleware/index'].flatMap((name) => ['js', 'ts', 'mjs', 'mts'].map((extension) => `${name}.${extension}`));

const exists = (path: string): Promise<boolean> => access(path).then(() => true, () => false);

/** What functions next to the site may serve: path prefixes (Cloudflare's `functions/shop.ts` is `/shop`), or any path. */
async function servedByFunctions({ root, publicDir, serverSrcDir }: MigrationProject): Promise<{ prefixes: string[]; isAnyPath: boolean }> {
  const names = (await readdir(join(root, 'functions')).catch(() => [])).map((name) => parse(name).name);
  const middleware = serverSrcDir === undefined ? [] : ASTRO_MIDDLEWARE.map((path) => join(serverSrcDir, path));
  const files = [...SERVES_ANY_PATH.map((path) => join(root, path)), join(publicDir, '_worker.js'), ...middleware];
  const found = await Promise.all([...files.map(exists), hasOwnWorker(root)]);
  // `[[path]].ts` and `_middleware.ts` run for every path.
  return { prefixes: names.filter((name) => /^\w/.test(name)).map((name) => `/${name}`), isAnyPath: found.includes(true) || names.some((name) => /^[[_]/.test(name)) };
}

interface Redirects {
  /** Host redirects (_redirects, vercel.json, netlify.toml) see the full path. */
  host: RedirectRule[];
  /** Astro redirects, like pages, are relative to the Astro base. */
  site: RedirectRule[];
  /** vercel.json rewrites: they serve a path, but never cover an old URL. */
  rewrites: RedirectRule[];
  /** True when a source was skipped, or a file holds something that is not read. */
  isIncomplete: boolean;
}

async function loadRedirects(project: MigrationProject, report: Warn): Promise<Redirects> {
  let isIncomplete = false;
  const warn: Warn = (message) => {
    isIncomplete = true;
    report(message);
  };
  const [redirectsFile, vercel, netlify] = await Promise.all([
    readOptional(join(project.publicDir, '_redirects')),
    readOptional(join(project.root, 'vercel.json')),
    readOptional(join(project.root, 'netlify.toml')),
  ]);
  const rules = {
    host: [
      ...(redirectsFile === undefined ? [] : parseRedirectsFile(redirectsFile, warn)),
      ...(vercel === undefined ? [] : parseVercelJson(vercel, warn)),
      ...(netlify === undefined ? [] : parseNetlifyToml(netlify, warn)),
    ],
    site: project.redirects.flatMap((key) => astroRedirectPattern(key, warn, project.destinations?.[key])),
    // Quiet: a rewrite never covers an old URL, so one that cannot be read is no news to the reader.
    rewrites: vercel === undefined ? [] : parseVercelJson(vercel, () => void (isIncomplete = true), 'rewrites'),
  };
  if ((vercel !== undefined && hasUnreadVercelRules(vercel)) || (netlify !== undefined && hasUnreadNetlifyRules(netlify))) isIncomplete = true;
  return { ...rules, isIncomplete };
}

/**
 * Indexes of the `paths` (full URL paths, Astro base included) that a host redirect file covers:
 * `public/_redirects`, `vercel.json` or `netlify.toml`. A link to one of these is served, so it is not broken.
 */
export async function coveredByHostRedirect(project: MigrationProject, paths: readonly string[]): Promise<Set<number>> {
  // The migration guard reports rules it cannot read; here they are skipped quietly, so nothing is warned twice.
  const quiet: Warn = () => {};
  const { host } = await loadRedirects({ ...project, redirects: [] }, quiet);
  return new Set((await matchRules(host, paths.map((path) => hostInputs({ path })), quiet)).keys());
}

/** Checks every old URL against the built files and the project's redirects, and follows those redirects to where they end. */
export async function checkMigration(
  options: MigrationOptions,
  project: MigrationProject,
  files: ReadonlySet<string>,
  base: string,
  warn: Warn,
  built: BuiltSite = { redirectPages: new Map(), ignore: [] },
): Promise<MigrationResult> {
  const urls = await loadOldUrls(options.urls, project.root, warn);
  const redirects = await loadRedirects(project, warn);
  const unbuilt = urls.filter((u) => !isBuilt(u, files, base, project.routes));
  const [byHost, bySite] = await Promise.all([
    matchRules(redirects.host, unbuilt.map(hostInputs), warn),
    matchRules(redirects.site, unbuilt.map((u) => siteInputs(u, base)), warn),
  ]);
  const uncovered = new Set(unbuilt.filter((_, i) => !byHost.has(i) && !bySite.has(i)));
  const missing = [...uncovered].map((u) => u.path);
  const functions = await servedByFunctions(project);
  // Without the site's address, a rule for one host cannot be matched to it.
  const hasUnknownHost = built.url === undefined && redirects.host.some((r) => r.isHostBound);
  const landings = await findLandings(
    urls.filter((u) => !uncovered.has(u)),
    {
      ...redirects,
      ...built,
      files,
      base,
      pageRoutes: project.pageRoutes ?? [],
      ignore: [...built.ignore, ...functions.prefixes],
      isIncomplete: redirects.isIncomplete || functions.isAnyPath || hasUnknownHost || Boolean(project.hasServerFallback),
    },
  );
  const lost = new Set([...missing, ...landings.dead.map((d) => d.path)]);
  const count = new Set(urls.map((u) => u.path)).size;
  return { total: urls.length, paths: { total: count, covered: count - lost.size }, missing: [...new Set(missing)], ...landings };
}
