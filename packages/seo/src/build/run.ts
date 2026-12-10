import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegrationLogger } from 'astro';
import type { ResolvedConfig } from '../config';
import { auditPages } from './audit';
import { parsePage, type Page } from './html';
import { findBrokenLinks } from './links';
import { buildLlmsTxt } from './llms';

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

/** Runs the post-build checks and returns the site paths of noindex pages, for the sitemap filter. */
export async function runBuildChecks(config: ResolvedConfig, dir: URL, base: string, logger: AstroIntegrationLogger): Promise<string[]> {
  if (config.llms === false && config.linkCheck === false && config.audit === false && config.sitemap === false) return [];
  const { files, pages } = await readSite(dir);
  const failures: string[] = [];

  if (config.llms !== false) {
    if (!config.url) logger.warn('Set `site` in astro.config to generate llms.txt.');
    else {
      await writeFile(new URL('llms.txt', dir), buildLlmsTxt({ ...config.site, url: config.url }, pages, config.llms.exclude));
      files.add('/llms.txt');
      const n = pages.filter((p) => !p.noindex).length;
      logger.info(`llms.txt written (${n} page${n === 1 ? '' : 's'}).`);
    }
  }

  if (config.linkCheck !== false) {
    // @astrojs/sitemap writes its files after this hook runs.
    const generated = config.sitemap !== false && config.url ? ['/sitemap-'] : [];
    const broken = findBrokenLinks(pages, files, [...config.linkCheck.ignore, ...generated], base);
    if (broken.length) {
      report(logger, broken.map((b) => `Broken link on ${b.page}: ${b.href}`));
      if (config.linkCheck.failOnBroken) failures.push(`${broken.length} broken link(s)`);
    } else logger.info('No broken internal links.');
  }

  if (config.audit !== false) {
    const issues = auditPages(pages, { minWords: config.audit.minWords, base, site: config.url });
    report(logger, issues.map((i) => `${i.level === 'error' ? 'Error' : 'Warning'} on ${i.page}: ${i.message} [${i.rule}]`));
    const errors = issues.filter((i) => i.level === 'error').length;
    if (!issues.length) logger.info(`SEO audit passed for ${pages.length} page${pages.length === 1 ? '' : 's'}.`);
    if (errors && config.audit.failOnError) failures.push(`${errors} SEO error(s)`);
  }

  if (failures.length) throw new Error(`[astrosuite-seo] Build failed: ${failures.join(', ')}. See the warnings above.`);
  return pages.filter((p) => p.noindex).map((p) => p.path);
}
