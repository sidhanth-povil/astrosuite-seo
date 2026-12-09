export type Env = Record<string, string | undefined>;

/**
 * False on known host preview builds (Cloudflare Pages, Vercel, Netlify),
 * so preview URLs never get indexed. True everywhere else.
 */
export function isIndexable(env: Env): boolean {
  if (env.CF_PAGES && env.CF_PAGES_BRANCH && env.CF_PAGES_PRODUCTION_BRANCH) {
    return env.CF_PAGES_BRANCH === env.CF_PAGES_PRODUCTION_BRANCH;
  }
  if (env.VERCEL_ENV) return env.VERCEL_ENV === 'production';
  if (env.NETLIFY && env.CONTEXT) return env.CONTEXT === 'production';
  return true;
}

export interface RobotsOptions {
  site?: string;
  indexable: boolean;
  disallow?: string[];
  sitemap?: string;
}

export function buildRobotsTxt({ site, indexable, disallow = [], sitemap = 'sitemap-index.xml' }: RobotsOptions): string {
  if (!indexable) return 'User-agent: *\nDisallow: /\n';

  const rules = ['User-agent: *', 'Allow: /', ...disallow.map((path) => `Disallow: ${path}`)];
  const sitemapLine = site ? `\nSitemap: ${new URL(sitemap, site.endsWith('/') ? site : `${site}/`).href}\n` : '';
  return `${rules.join('\n')}\n${sitemapLine}`;
}
