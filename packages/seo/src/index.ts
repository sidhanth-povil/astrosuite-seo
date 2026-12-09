import type { AstroIntegration } from 'astro';
import { isIndexable, type RobotsOptions } from './robots';

export interface SeoOptions {
  /** Force indexing on or off. Default: off on host preview builds, on otherwise. */
  indexable?: boolean;
  robots?: Pick<RobotsOptions, 'disallow' | 'sitemap'> | false;
}

const VIRTUAL_ID = 'virtual:astrosuite-seo/config';

export default function seo(options: SeoOptions = {}): AstroIntegration {
  return {
    name: 'astrosuite-seo',
    hooks: {
      'astro:config:setup': ({ config, injectRoute, updateConfig }) => {
        const resolved = {
          site: config.site,
          indexable: options.indexable ?? isIndexable(process.env),
          robots: options.robots === false ? false : { ...options.robots },
        };

        updateConfig({
          vite: {
            plugins: [
              {
                name: 'astrosuite-seo:config',
                resolveId: (id: string) => (id === VIRTUAL_ID ? `\0${VIRTUAL_ID}` : undefined),
                load: (id: string) => (id === `\0${VIRTUAL_ID}` ? `export default ${JSON.stringify(resolved)};` : undefined),
              },
            ],
          },
        });

        if (resolved.robots !== false) {
          injectRoute({ pattern: '/robots.txt', entrypoint: new URL('./routes/robots.txt.ts', import.meta.url), prerender: true });
        }
      },
    },
  };
}

export { buildRobotsTxt, isIndexable } from './robots';
