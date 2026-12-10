import sitemap from '@astrojs/sitemap';
import type { AstroIntegration } from 'astro';
import { runBuildChecks } from './build/run';
import { resolveConfig, type ResolvedConfig, type SeoOptions } from './config';

const VIRTUAL_ID = 'astrosuite-seo:config';

export default function seo(options: SeoOptions = {}): AstroIntegration {
  let config: ResolvedConfig;
  let base = '/';

  return {
    name: 'astrosuite-seo',
    hooks: {
      'astro:config:setup': ({ config: astroConfig, injectRoute, updateConfig, logger }) => {
        config = resolveConfig(options, { site: astroConfig.site }, process.env);
        base = astroConfig.base;
        if (!config.indexable) logger.info('Preview build detected: pages are marked noindex.');

        const integrations: AstroIntegration[] = [];
        if (config.sitemap !== false) {
          if (config.url) integrations.push(sitemap({ filter: (page) => !isDisallowed(page, config), ...config.sitemap }));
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
      'astro:build:done': async ({ dir, logger }) => {
        await runBuildChecks(config, dir, base, logger);
      },
    },
  };
}

function isDisallowed(page: string, config: ResolvedConfig): boolean {
  if (config.robots === false) return false;
  const { pathname } = new URL(page);
  return config.robots.disallow.some((path) => pathname.startsWith(path));
}

export { resolveConfig } from './config';
export type { ResolvedConfig, SeoOptions } from './config';
export { buildRobotsTxt, isIndexable } from './robots';
