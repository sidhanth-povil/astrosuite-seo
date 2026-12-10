import sitemap from '@astrojs/sitemap';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';
import { pageKey, stripBase } from './build/links';
import type { MigrationProject } from './build/migration';
import { runBuildChecks } from './build/run';
import { resolveConfig, type ResolvedConfig, type SeoOptions } from './config';
import { isDisallowedPath } from './robots';

const VIRTUAL_ID = 'astrosuite-seo:config';

export default function seo(options: SeoOptions = {}): AstroIntegration {
  let config: ResolvedConfig;
  let base = '/';
  let project: MigrationProject | undefined;
  /** Noindex pages found in our astro:build:done, which runs before @astrojs/sitemap's (it is added after us). */
  let noindex = new Set<string>();
  const isNoindex = (page: string) => noindex.has(pageKey(stripBase(new URL(page).pathname, base)));

  return {
    name: 'astrosuite-seo',
    hooks: {
      'astro:config:setup': ({ config: astroConfig, injectRoute, updateConfig, logger }) => {
        config = resolveConfig(options, { site: astroConfig.site }, process.env);
        base = astroConfig.base;
        if (!config.indexable) logger.info('Preview build detected: pages are marked noindex.');

        const integrations: AstroIntegration[] = [];
        if (config.sitemap !== false) {
          if (config.url) {
            const userFilter = config.sitemap.filter;
            const keep = (page: string) =>
              !isDisallowed(page, config) && !isNoindex(page) && (typeof userFilter !== 'function' || Boolean(userFilter(page)));
            integrations.push(sitemap({ ...config.sitemap, filter: keep }));
          }
          else logger.warn('Set `site` in astro.config to generate a sitemap.');
        }

        updateConfig({
          integrations,
          vite: {
            plugins: [
              {
                name: 'astrosuite-seo:config',
                resolveId: (id: string) => (id === VIRTUAL_ID ? `\0${VIRTUAL_ID}` : undefined),
                load: (id: string) => (id === `\0${VIRTUAL_ID}` ? `export default ${JSON.stringify(config)};` : undefined),
              },
            ],
          },
        });

        if (config.robots !== false) {
          injectRoute({ pattern: '/robots.txt', entrypoint: new URL('./routes/robots.txt.ts', import.meta.url), prerender: true });
        }
      },
      'astro:config:done': ({ config: astroConfig }) => {
        // The final config, after every integration's updateConfig: redirects are read here, never by running a file.
        project = {
          root: fileURLToPath(astroConfig.root),
          publicDir: fileURLToPath(astroConfig.publicDir),
          redirects: Object.keys(astroConfig.redirects ?? {}),
        };
      },
      'astro:build:done': async ({ dir, logger }) => {
        noindex = new Set((await runBuildChecks(config, dir, base, logger, project)).map(pageKey));
      },
    },
  };
}

function isDisallowed(page: string, config: ResolvedConfig): boolean {
  if (config.robots === false) return false;
  return isDisallowedPath(new URL(page).pathname, config.robots.disallow);
}

export { resolveConfig } from './config';
export type { ResolvedConfig, SeoOptions } from './config';
export { AI_TRAINING_BOTS, buildRobotsTxt, isIndexable } from './robots';
export type { ContentSignal } from './robots';
