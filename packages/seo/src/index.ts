import sitemap from '@astrojs/sitemap';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration, AstroIntegrationLogger } from 'astro';
import { onDemandPageRoutes, onDemandRoutes, pageKey, stripBase } from './build/links.js';
import type { MigrationProject } from './build/migration.js';
import { runBuildChecks } from './build/run.js';
import { resolveConfig, type ResolvedConfig, type SeoOptions } from './config.js';
import { isDisallowedPath } from './robots.js';

const VIRTUAL_ID = 'astrosuite-seo:config';

export default function seo(options: SeoOptions = {}): AstroIntegration {
  let config: ResolvedConfig;
  let project: MigrationProject | undefined;
  /** Patterns of routes with no built file (rendered on demand, or redirects), read in astro:build:done. */
  let routes: RegExp[] = [];
  let pageRoutes: RegExp[] = [];
  /** Noindex pages found in our astro:build:done, before the sitemap is written. */
  let noindex = new Set<string>();
  /**
   * @astrojs/sitemap's hooks, run from ours. Added as an integration of its own it would run last, after the ones an
   * adapter adds: @astrojs/vercel copies the built files before that, and the sitemap never reached the deployed site.
   */
  let sitemapHooks: AstroIntegration['hooks'] = {};
  const isNoindex = (page: string) => noindex.has(pageKey(stripBase(new URL(page).pathname, config.base)));

  return {
    name: 'astrosuite-seo',
    hooks: {
      'astro:config:setup': ({ config: astroConfig, injectRoute, updateConfig, logger }) => {
        config = resolveConfig(options, { site: astroConfig.site, base: astroConfig.base }, process.env);
        if (!config.indexable) logger.info('Preview build detected: pages are marked noindex.');
        if (config.undecidedBranch) {
          logger.warn(
            `Cloudflare does not say whether branch "${config.undecidedBranch.replace(/\s+/g, ' ')}" is your live site or a preview, so this build stays indexable. Set \`productionBranch\` in the options of seo().`,
          );
        }

        // A site that already lists @astrojs/sitemap keeps its own, with its own options: two would write the files twice.
        const hasOwnSitemap = astroConfig.integrations.some((i) => i.name === '@astrojs/sitemap');
        sitemapHooks = hasOwnSitemap ? {} : (sitemapIntegration(config, isNoindex, logger)?.hooks ?? {});
        updateConfig({ vite: { plugins: [configPlugin(config)] } });

        if (config.robots !== false) {
          injectRoute({ pattern: '/robots.txt', entrypoint: new URL(`./routes/robots.txt${extname(new URL(import.meta.url).pathname)}`, import.meta.url), prerender: true });
        }
      },
      'astro:routes:resolved': async (params) => {
        routes = onDemandRoutes(params.routes);
        pageRoutes = onDemandPageRoutes(params.routes);
        await sitemapHooks['astro:routes:resolved']?.(params);
      },
      'astro:config:done': async (params) => {
        const { config: astroConfig } = params;
        const hasServer = params.buildOutput === 'server';
        await sitemapHooks['astro:config:done']?.(params);
        // The final config, after every integration's updateConfig: redirects are read here, never by running a file.
        project = {
          root: fileURLToPath(astroConfig.root),
          publicDir: fileURLToPath(astroConfig.publicDir),
          redirects: Object.keys(astroConfig.redirects ?? {}),
          destinations: Object.fromEntries(Object.entries(astroConfig.redirects ?? {}).map(([from, to]) => [from, typeof to === 'string' ? to : to.destination])),
          serverSrcDir: hasServer ? fileURLToPath(astroConfig.srcDir) : undefined,
          hasServerFallback: hasServer && Boolean(astroConfig.i18n?.fallback),
          trailingSlash: astroConfig.trailingSlash,
          adapter: astroConfig.adapter?.name,
          deployedDirs: [fileURLToPath(astroConfig.outDir), fileURLToPath(new URL('pages/', astroConfig.srcDir))],
        };
      },
      'astro:build:done': async (params) => {
        const { dir, logger } = params;
        noindex = new Set((await runBuildChecks(config, dir, config.base, logger, project && { ...project, routes, pageRoutes })).map(pageKey));
        await sitemapHooks['astro:build:done']?.({ ...params, logger: logger.fork('@astrojs/sitemap') });
      },
    },
  };
}

/** @astrojs/sitemap, filtered to leave out disallowed and noindex pages on top of the user's own filter. */
function sitemapIntegration(config: ResolvedConfig, isNoindex: (page: string) => boolean, logger: AstroIntegrationLogger): AstroIntegration | undefined {
  if (config.sitemap === false) return undefined;
  if (!config.url) {
    logger.warn('Set `site` in astro.config to generate a sitemap.');
    return undefined;
  }
  const userFilter = config.sitemap.filter;
  const keep = (page: string) => !isDisallowed(page, config) && !isNoindex(page) && (typeof userFilter !== 'function' || Boolean(userFilter(page)));
  return sitemap({ ...config.sitemap, filter: keep });
}

/** Serves the resolved config to the robots.txt route and the components as `astrosuite-seo:config`. */
const configPlugin = (config: ResolvedConfig) => ({
  name: 'astrosuite-seo:config',
  resolveId: (id: string) => (id === VIRTUAL_ID ? `\0${VIRTUAL_ID}` : undefined),
  load: (id: string) => (id === `\0${VIRTUAL_ID}` ? `export default ${JSON.stringify(config)};` : undefined),
});

function isDisallowed(page: string, config: ResolvedConfig): boolean {
  if (config.robots === false) return false;
  return isDisallowedPath(new URL(page).pathname, config.robots.disallow);
}

export { resolveConfig } from './config.js';
export type { ResolvedConfig, SeoOptions } from './config.js';
export type { Rule, RuleSetting } from './build/audit.js';
export { AI_TRAINING_BOTS, buildRobotsTxt, isIndexable } from './robots.js';
export type { ContentSignal } from './robots.js';
