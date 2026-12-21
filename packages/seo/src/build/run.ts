import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegrationLogger } from 'astro';
import type { ResolvedConfig } from '../config.js';
import { PREVIEW_ATTRIBUTE, PREVIEW_ROBOTS } from '../head.js';
import { auditPages } from './audit.js';
import { openBaseline } from './baseline.js';
import { parsePage, type Page } from './html.js';
import { findBrokenAnchors, findBrokenImages, findBrokenLinks, resolveHref, type BrokenLink } from './links.js';
import { redirectPages } from './landing.js';
import { buildLlmsFullTxt, buildLlmsTxt, llmsPages, type LlmsSite } from './llms.js';
import { checkMigration, coveredByHostRedirect, type BuiltSite, type MigrationOptions, type MigrationProject } from './migration.js';
import {
  applyBaseline,
  auditProblems,
  brokenLinkProblems,
  deadRedirectProblems,
  failureMessages,
  homeRedirectProblems,
  migrationProblems,
  sectionOf,
  type CheckedProblem,
  type Problem,
} from './problems.js';
import { writeReport } from './report.js';
import { checksOff, scoredPages, siteScore, type OldUrls, type SiteResult } from './score.js';
import { suggestPages } from './suggest.js';

const MAX_LISTED = 20;
// ponytail: fixed 5 MB threshold for the llms-full.txt size warning; make it an option if someone asks.
const LARGE_LLMS_FULL = 5 * 1024 * 1024;

// GitHub Actions runs any log line that starts with `::` as a workflow command (::error, ::add-mask::, ::stop-commands::).
// Log text quotes site content (hrefs, alt text, redirect sources), so a line break in it must never start a new line.
const oneLine = (text: string): string => text.replace(/[\r\n]+/g, ' ');

/** The same logger, with every info, warn and error message kept on one line. */
function singleLineLogger(logger: AstroIntegrationLogger): AstroIntegrationLogger {
  return Object.assign(Object.create(logger) as AstroIntegrationLogger, {
    info: (message: string) => logger.info(oneLine(message)),
    warn: (message: string) => logger.warn(oneLine(message)),
    error: (message: string) => logger.error(oneLine(message)),
  });
}

/** `siteUrl` and `base` give each page its public URL, which makes the links in its Markdown absolute. */
async function readSite(dir: URL, siteUrl?: string, base = '/') {
  const root = fileURLToPath(dir);
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files = new Set<string>();
  const pages: Page[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const full = join(entry.parentPath, entry.name);
    const rel = `/${relative(root, full).split(sep).join('/')}`;
    const path = rel.endsWith('/index.html') ? rel.slice(0, -'index.html'.length) : rel;
    files.add(path);
    const pageUrl = siteUrl && new URL(`${base.replace(/\/$/, '')}${path}`, siteUrl).href;
    if (rel.endsWith('.html')) pages.push(parsePage(path, await readFile(full, 'utf8'), pageUrl));
  }
  pages.sort((a, b) => a.path.localeCompare(b.path));
  return { files, pages };
}

const PREVIEW_TAG = `<meta name="${PREVIEW_ROBOTS.name}" content="${PREVIEW_ROBOTS.content}" ${PREVIEW_ATTRIBUTE}>`;

/** Adds the preview `noindex` to the built pages that have none: the ones that do not use `<SEO />`. */
async function markPreviewPages(dir: URL, pages: readonly Page[]): Promise<void> {
  const root = fileURLToPath(dir);
  for (const page of pages.filter((p) => !p.noindex && !p.isPreviewNoindex)) {
    const file = join(root, page.path.endsWith('/') ? `${page.path}index.html` : page.path);
    const html = await readFile(file, 'utf8');
    // A page may leave out <head>; a <meta> after <html> or the doctype still lands in it.
    const start = /<head(?:\s[^>]*)?>/i.exec(html) ?? /<html(?:\s[^>]*)?>/i.exec(html) ?? /^\s*<!doctype[^>]*>/i.exec(html);
    const at = start ? start.index + start[0].length : 0;
    await writeFile(file, `${html.slice(0, at)}${PREVIEW_TAG}${html.slice(at)}`);
  }
}

function listLines(logger: AstroIntegrationLogger, lines: string[]) {
  lines.slice(0, MAX_LISTED).forEach((line) => logger.warn(line));
  if (lines.length > MAX_LISTED) logger.warn(`...and ${lines.length - MAX_LISTED} more`);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

async function writeLlms(
  options: { exclude: string[]; full: boolean; disallow: string[] },
  site: LlmsSite,
  pages: Page[],
  dir: URL,
  files: Set<string>,
  logger: AstroIntegrationLogger,
): Promise<void> {
  const { exclude, disallow } = options;
  const n = llmsPages(site, pages, exclude, disallow).length;
  // A file the site built itself (from public/ or a route) is the site's own: say so and leave it.
  const isOwn = (name: string) => {
    if (!files.has(`/${name}`)) return false;
    logger.warn(`${name} already exists in the build, so it was not generated. Remove yours, or turn this off with \`llms: false\`.`);
    return true;
  };
  if (!isOwn('llms.txt')) {
    await writeFile(new URL('llms.txt', dir), buildLlmsTxt(site, pages, exclude, disallow));
    files.add('/llms.txt');
    logger.info(`llms.txt written (${plural(n, 'page')}).`);
  }
  if (!options.full || isOwn('llms-full.txt')) return;
  const full = buildLlmsFullTxt(site, pages, exclude, disallow);
  await writeFile(new URL('llms-full.txt', dir), full);
  files.add('/llms-full.txt');
  const bytes = Buffer.byteLength(full);
  logger.info(`llms-full.txt written (${plural(n, 'page')}, ${(bytes / 1024).toFixed(1)} KB).`);
  if (bytes > LARGE_LLMS_FULL) {
    const mb = (bytes / 1024 / 1024).toFixed(1);
    logger.warn(`llms-full.txt is ${mb} MB, more than most AI tools read. Leave sections out with \`llms: { exclude: [...] }\`, or skip the file with \`llms: { full: false }\`.`);
  }
}

const withoutSlash = (path: string): string => path.replace(/(.)\/$/, '$1');

/** Uncovered old URLs, and old URLs whose redirect leads nowhere or home, as problems; warns when the list is empty and returns a failure message if that must fail. */
async function migrationGuard(
  options: MigrationOptions,
  project: MigrationProject,
  { files, pages }: { files: Set<string>; pages: Page[] },
  base: string,
  logger: AstroIntegrationLogger,
  links: Pick<BuiltSite, 'ignore' | 'url'>,
): Promise<{ problems: Problem[]; failure?: string | undefined; oldUrls?: OldUrls | undefined }> {
  const { total, paths, missing, dead, home } = await checkMigration(options, project, files, base, (m) => logger.warn(m), { ...links, redirectPages: redirectPages(pages, base) });
  const fails = Boolean(options.failOnMissing);
  if (total === 0) {
    // An empty list must not pass as "all covered": CI would go green having checked nothing.
    const where = typeof options.urls === 'string' ? options.urls : 'migration.urls';
    logger.warn(`Migration guard found no old URLs in ${where}, so nothing was checked.`);
    return { problems: [], failure: fails ? `Migration guard: no old URLs found in ${where}` : undefined };
  }
  if (!missing.length && !dead.length) logger.info(`Migration guard: ${paths.total === 1 ? 'the old URL path is' : `all ${paths.total} old URL paths are`} covered.`);
  const prefix = base.replace(/\/$/, '');
  const found = suggestPages([...missing, ...dead.map((d) => d.path)], pages);
  const suggestions = new Map([...found].map(([from, to]) => [from, `${prefix}${project.trailingSlash === 'never' ? withoutSlash(to) : to}`]));
  return { oldUrls: paths, problems: [...migrationProblems(missing, fails, suggestions), ...deadRedirectProblems(dead, suggestions), ...homeRedirectProblems(home)] };
}

/** The broken links left once those a host redirect file (`_redirects`, `vercel.json`, `netlify.toml`) serves are taken out. */
async function withoutRedirected(links: BrokenLink[], base: string, project?: MigrationProject, site?: string): Promise<BrokenLink[]> {
  if (!project || !links.length) return links;
  const prefix = base.replace(/\/$/, '');
  const paths = links.map((link) => `${prefix}${resolveHref(link.href, link.page, base, site) ?? ''}`);
  const covered = await coveredByHostRedirect(project, paths);
  return links.filter((_, i) => !covered.has(i));
}

/** An address that means the same in a JavaScript string, an Astro route and a URL. */
const PLAIN_PATH = /^[\w\-/~]+$/;

/**
 * The suggested redirects in a form to paste into astro.config, only where they work as printed. With a `base`, Astro reads
 * both sides differently. The Vercel adapter drops the last slash of the old URL unless `trailingSlash` is `always`, so
 * the address people have, with the slash, is not redirected.
 */
function logSuggestions(logger: AstroIntegrationLogger, problems: readonly CheckedProblem[], base: string, project: MigrationProject | undefined): void {
  if (base !== '/' || (project?.adapter === '@astrojs/vercel' && project.trailingSlash !== 'always')) return;
  const pasted = problems
    .filter((p) => !p.known && p.rule === 'migration-uncovered' && p.suggestion !== undefined && PLAIN_PATH.test(p.page) && PLAIN_PATH.test(p.suggestion))
    .map((p) => [withoutSlash(p.page), `  '${project?.trailingSlash === 'never' ? withoutSlash(p.page) : p.page}': '${p.suggestion}',`] as const);
  // `/x` and `/x/` are one route to Astro, which warns when both are listed.
  const lines = [...new Map(pasted).values()];
  if (!lines.length) return;
  logger.info('Suggested `redirects` for astro.config, matched on the words in the address. Check each one before you add it:');
  lines.slice(0, MAX_LISTED).forEach((line) => logger.info(line));
  if (lines.length > MAX_LISTED) logger.info(`  ...and ${lines.length - MAX_LISTED} more`);
}

/** Logs the new problems of each section, at most MAX_LISTED lines per section. */
function logProblems(logger: AstroIntegrationLogger, problems: readonly CheckedProblem[]): void {
  const fresh = problems.filter((p) => !p.known);
  for (const section of ['broken-link', 'audit', 'migration-uncovered'] as const) {
    listLines(logger, fresh.filter((p) => sectionOf(p) === section).map((p) => p.line));
  }
}

/** Runs the enabled checks and returns every problem found, plus failures that are not tied to a problem. */
async function collectProblems(
  config: ResolvedConfig,
  site: { files: Set<string>; pages: Page[] },
  base: string,
  logger: AstroIntegrationLogger,
  project?: MigrationProject,
): Promise<{ problems: Problem[]; failures: string[]; oldUrls: OldUrls | undefined }> {
  const { files, pages } = site;
  const problems: Problem[] = [];
  const failures: string[] = [];
  let oldUrls: OldUrls | undefined;
  if (config.linkCheck !== false) {
    // @astrojs/sitemap writes its files after this hook runs.
    const generated = config.sitemap !== false && config.url ? ['/sitemap-'] : [];
    const { failOnBroken, anchors, images } = config.linkCheck;
    const ignore = [...config.linkCheck.ignore, ...generated];
    const found = [
      ...brokenLinkProblems(await withoutRedirected(findBrokenLinks(pages, files, ignore, base, project?.routes, config.url), base, project, config.url), failOnBroken),
      ...(anchors ? brokenLinkProblems(findBrokenAnchors(pages, base, config.url), failOnBroken, 'broken-anchor') : []),
      ...(images ? brokenLinkProblems(findBrokenImages(pages, files, ignore, base, project?.routes, config.url), failOnBroken, 'broken-image') : []),
    ];
    if (!found.length) logger.info('No broken internal links.');
    problems.push(...found);
  }
  if (config.audit !== false) {
    const issues = auditPages(pages, { ...config.audit, base, site: config.url });
    if (!issues.length) logger.info(`SEO audit passed for ${plural(pages.length, 'page')}.`);
    problems.push(...auditProblems(issues, config.audit.failOnError));
  }
  if (config.migration !== false) {
    if (!project) throw new Error('[astrosuite-seo] The migration guard needs the Astro project paths.');
    const result = await migrationGuard(config.migration, project, site, base, logger, {
      ignore: config.linkCheck === false ? [] : config.linkCheck.ignore,
      url: config.url,
    });
    problems.push(...result.problems);
    if (result.failure) failures.push(result.failure);
    oldUrls = result.oldUrls;
  }
  return { problems, failures, oldUrls };
}

/**
 * Runs the post-build checks and returns the site paths of noindex pages, for the sitemap filter.
 * `project` (root, public dir, Astro redirects) is needed by the migration guard, baseline mode and the JSON and HTML reports.
 */
export async function runBuildChecks(
  config: ResolvedConfig,
  dir: URL,
  base: string,
  astroLogger: AstroIntegrationLogger,
  project?: MigrationProject,
): Promise<string[]> {
  const logger = singleLineLogger(astroLogger);
  const isAllOff = config.llms === false && config.linkCheck === false && config.audit === false && config.migration === false;
  const isNothingToCheck = isAllOff && config.sitemap === false;
  if (isNothingToCheck && config.indexable) return [];
  const site = await readSite(dir, config.url, base);
  if (!config.indexable) await markPreviewPages(dir, site.pages);
  if (isNothingToCheck) return [];
  if (config.baseline !== false && !project) throw new Error('[astrosuite-seo] Baseline mode needs the Astro project paths.');
  if (config.report !== false && (config.report.json !== false || config.report.html !== false) && !project) {
    throw new Error('[astrosuite-seo] The JSON and HTML reports need the Astro project paths.');
  }
  const baseline = await openBaseline(config.baseline, project?.root ?? '', logger);

  if (config.llms !== false) {
    if (!config.url) logger.warn('Set `site` in astro.config to generate llms.txt.');
    else {
      // Pages that robots.txt disallows must not leak their text through /llms-full.txt.
      const disallow = config.robots === false ? [] : config.robots.disallow;
      await writeLlms({ ...config.llms, disallow }, { ...config.site, url: config.url, base }, site.pages, dir, site.files, logger);
    }
  }

  const collected = await collectProblems(config, site, base, logger, project);
  const problems = applyBaseline(collected.problems, baseline);
  logProblems(logger, problems);
  logSuggestions(logger, problems, base, project);
  const failures = [...failureMessages(problems), ...collected.failures];
  const isUpdating = await baseline.finish();
  if (config.report !== false) {
    const print = (text: string) => void process.stdout.write(text);
    const pages = scoredPages(site.pages, config);
    const result: SiteResult = { score: siteScore(pages, problems), pages, off: checksOff(config), oldUrls: collected.oldUrls };
    if (result.score !== null) logger.info(`SEO score: ${result.score}/100 (average of ${plural(pages.length, 'page')}, not a Google score).`);
    const siteName = config.url ? new URL(config.url).host : config.site.name;
    const publicDirs = [fileURLToPath(dir), ...(project ? [project.publicDir, ...(project.deployedDirs ?? [])] : [])];
    await writeReport(problems, config.report, { root: project?.root ?? '', publicDirs, siteName, result, env: process.env, print });
    if (config.report.html !== false) logger.info(`SEO report written to ${config.report.html}.`);
  }
  if (failures.length && !isUpdating) throw new Error(`[astrosuite-seo] Build failed: ${failures.join(', ')}. See the warnings above.`);
  return site.pages.filter((p) => p.noindex).map((p) => p.path);
}
