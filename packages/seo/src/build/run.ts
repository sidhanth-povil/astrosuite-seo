import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegrationLogger } from 'astro';
import type { ResolvedConfig } from '../config';
import { auditPages, type Issue } from './audit';
import { numberRepeats, openBaseline, problemKey } from './baseline';
import { parsePage, type Page } from './html';
import { findBrokenLinks } from './links';
import { buildLlmsFullTxt, buildLlmsTxt, llmsPages, type LlmsSite } from './llms';
import { checkMigration, type MigrationOptions, type MigrationProject } from './migration';

const MAX_LISTED = 20;

async function readSite(dir: URL) {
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
    if (rel.endsWith('.html')) pages.push(parsePage(path, await readFile(full, 'utf8')));
  }
  pages.sort((a, b) => a.path.localeCompare(b.path));
  return { files, pages };
}

function report(logger: AstroIntegrationLogger, lines: string[]) {
  lines.slice(0, MAX_LISTED).forEach((line) => logger.warn(line));
  if (lines.length > MAX_LISTED) logger.warn(`...and ${lines.length - MAX_LISTED} more`);
}

/** Baseline keys of each issue: one per item for multi-item issues, with identical keys numbered apart. */
function auditKeys(issues: readonly Issue[]): string[][] {
  const raw = issues.map((i) => (i.details ?? [i.detail]).map((detail) => problemKey(i.rule, i.page, detail)));
  const numbered = numberRepeats(raw.flat());
  let next = 0;
  return raw.map((keys) => keys.map(() => numbered[next++]));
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
  await writeFile(new URL('llms.txt', dir), buildLlmsTxt(site, pages, exclude, disallow));
  files.add('/llms.txt');
  logger.info(`llms.txt written (${plural(n, 'page')}).`);
  if (!options.full) return;
  const full = buildLlmsFullTxt(site, pages, exclude, disallow);
  await writeFile(new URL('llms-full.txt', dir), full);
  files.add('/llms-full.txt');
  logger.info(`llms-full.txt written (${plural(n, 'page')}, ${(Buffer.byteLength(full) / 1024).toFixed(1)} KB).`);
}

/** Warns about old URLs with no page and no redirect; returns a failure message when the build should fail. */
async function migrationGuard(
  options: MigrationOptions,
  project: MigrationProject,
  files: Set<string>,
  base: string,
  logger: AstroIntegrationLogger,
  isNew: (key: string) => boolean,
): Promise<string | undefined> {
  const { total, missing: all } = await checkMigration(options, project, files, base, (m) => logger.warn(m));
  if (total === 0) {
    // An empty list must not pass as "all covered": CI would go green having checked nothing.
    const where = typeof options.urls === 'string' ? options.urls : 'migration.urls';
    logger.warn(`[astrosuite-seo] Migration guard found no old URLs in ${where}, so nothing was checked.`);
    return options.failOnMissing ? `Migration guard: no old URLs found in ${where}` : undefined;
  }
  const missing = all.filter((p) => isNew(problemKey('migration-uncovered', '', p)));
  if (!all.length) {
    logger.info(`Migration guard: all ${plural(total, 'old URL')} are covered.`);
    return undefined;
  }
  if (!missing.length) return undefined;
  report(logger, missing.map((p) => `Old URL not covered: ${p} (no page and no redirect)`));
  return options.failOnMissing ? `${missing.length} old URL(s) not covered` : undefined;
}

/**
 * Runs the post-build checks and returns the site paths of noindex pages, for the sitemap filter.
 * `project` (root, public dir, Astro redirects) is needed by the migration guard.
 */
export async function runBuildChecks(
  config: ResolvedConfig,
  dir: URL,
  base: string,
  logger: AstroIntegrationLogger,
  project?: MigrationProject,
): Promise<string[]> {
  const isAllOff = config.llms === false && config.linkCheck === false && config.audit === false && config.migration === false;
  if (isAllOff && config.sitemap === false) return [];
  const { files, pages } = await readSite(dir);
  const failures: string[] = [];
  if (config.baseline !== false && !project) throw new Error('[astrosuite-seo] Baseline mode needs the Astro project paths.');
  const baseline = await openBaseline(config.baseline, project?.root ?? '', logger);

  if (config.llms !== false) {
    if (!config.url) logger.warn('Set `site` in astro.config to generate llms.txt.');
    else {
      // Pages that robots.txt disallows must not leak their text through /llms-full.txt.
      const disallow = config.robots === false ? [] : config.robots.disallow;
      await writeLlms({ ...config.llms, disallow }, { ...config.site, url: config.url, base }, pages, dir, files, logger);
    }
  }

  if (config.linkCheck !== false) {
    // @astrojs/sitemap writes its files after this hook runs.
    const generated = config.sitemap !== false && config.url ? ['/sitemap-'] : [];
    const all = findBrokenLinks(pages, files, [...config.linkCheck.ignore, ...generated], base);
    const broken = all.filter((b) => baseline.isNew(problemKey('broken-link', b.page, b.href)));
    if (broken.length) {
      report(logger, broken.map((b) => `Broken link on ${b.page}: ${b.href}`));
      if (config.linkCheck.failOnBroken) failures.push(`${broken.length} broken link(s)`);
    } else if (!all.length) logger.info('No broken internal links.');
  }

  if (config.audit !== false) {
    const all = auditPages(pages, { minWords: config.audit.minWords, base, site: config.url });
    const keys = auditKeys(all);
    // Every key must be recorded (no short-circuit), or a still-present known item would count as fixed.
    const issues = all.filter((_, n) => keys[n].map((key) => baseline.isNew(key)).includes(true));
    report(logger, issues.map((i) => `${i.level === 'error' ? 'Error' : 'Warning'} on ${i.page}: ${i.message} [${i.rule}]`));
    const errors = issues.filter((i) => i.level === 'error').length;
    if (!all.length) logger.info(`SEO audit passed for ${pages.length} page${pages.length === 1 ? '' : 's'}.`);
    if (errors && config.audit.failOnError) failures.push(`${errors} SEO error(s)`);
  }

  if (config.migration !== false) {
    if (!project) throw new Error('[astrosuite-seo] The migration guard needs the Astro project paths.');
    const failure = await migrationGuard(config.migration, project, files, base, logger, baseline.isNew);
    if (failure) failures.push(failure);
  }

  const isUpdating = await baseline.finish();
  if (failures.length && !isUpdating) throw new Error(`[astrosuite-seo] Build failed: ${failures.join(', ')}. See the warnings above.`);
  return pages.filter((p) => p.noindex).map((p) => p.path);
}
