export type Env = Record<string, string | undefined>;

/**
 * False on known host preview builds (Cloudflare Pages, Vercel, Netlify, Render, AWS Amplify),
 * so preview URLs never get indexed. True everywhere else. `SEO_INDEXABLE=true|false` decides on any host.
 */
export function isIndexable(env: Env): boolean {
  if (env.SEO_INDEXABLE) {
    if (env.SEO_INDEXABLE !== 'true' && env.SEO_INDEXABLE !== 'false') throw new Error('[astrosuite-seo] SEO_INDEXABLE must be "true" or "false".');
    return env.SEO_INDEXABLE === 'true';
  }
  if (env.CF_PAGES && env.CF_PAGES_BRANCH && env.CF_PAGES_PRODUCTION_BRANCH) {
    return env.CF_PAGES_BRANCH === env.CF_PAGES_PRODUCTION_BRANCH;
  }
  if (env.VERCEL_ENV) return env.VERCEL_ENV === 'production';
  if (env.NETLIFY && env.CONTEXT) return env.CONTEXT === 'production';
  if (env.RENDER && env.IS_PULL_REQUEST === 'true') return false;
  if (env.AWS_APP_ID && env.AWS_PULL_REQUEST_ID) return false;
  return true;
}

/** Percent-encodes what a URL path would (non-ASCII, spaces, controls) and upper-cases existing escapes, per RFC 9309. */
const encodeRule = (rule: string): string =>
  rule.replace(/%[0-9a-f]{2}/gi, (e) => e.toUpperCase()).replace(/[^\x21-\x7E]/gu, (c) => encodeURIComponent(c));

/**
 * Whether a robots.txt path rule matches: `*` matches any run of characters, a trailing `$` ends the match.
 * Each literal part is found with indexOf, leftmost first, so a rule with many `*` can never backtrack.
 */
function matchesRule(pathname: string, rule: string): boolean {
  const anchored = rule.endsWith('$');
  const parts = encodeRule(anchored ? rule.slice(0, -1) : rule).split('*');
  const first = parts[0] ?? '';
  const last = parts.length > 1 ? (parts.pop() ?? '') : undefined;
  if (!pathname.startsWith(first)) return false;
  let at = first.length;
  for (const part of parts.slice(1)) {
    const found = pathname.indexOf(part, at);
    if (found === -1) return false;
    at = found + part.length;
  }
  if (last === undefined) return !anchored || at === pathname.length;
  if (!anchored) return pathname.includes(last, at);
  return pathname.length - last.length >= at && pathname.endsWith(last);
}

/**
 * Whether a percent-encoded URL path (e.g. `new URL(page).pathname`) is blocked by any robots.txt `Disallow` rule,
 * matched the way crawlers match them (RFC 9309): prefix match, `*` wildcard, trailing `$` anchor.
 */
export function isDisallowedPath(pathname: string, disallow: readonly string[]): boolean {
  return disallow.some((rule) => matchesRule(pathname, rule));
}

/** contentsignals.org preferences: `true` emits `yes`, `false` emits `no`, a missing key emits nothing. */
export interface ContentSignal {
  search?: boolean | undefined;
  aiInput?: boolean | undefined;
  aiTrain?: boolean | undefined;
}

export interface RobotsOptions {
  site?: string | undefined;
  /** Astro `base`: the sitemap is served under it. Default `/`. */
  base?: string | undefined;
  indexable: boolean;
  disallow?: string[] | undefined;
  sitemap?: string | undefined;
  contentSignal?: ContentSignal | undefined;
  /** Disallow `/` for crawlers that only collect AI training data. Search and answer bots stay allowed. */
  blockAiTraining?: boolean | undefined;
}

/** Training-only crawlers. Search and answer bots (OAI-SearchBot, PerplexityBot, Claude-SearchBot) are deliberately left out. */
export const AI_TRAINING_BOTS: readonly string[] = [
  'GPTBot',
  'ClaudeBot',
  'anthropic-ai',
  'Google-Extended',
  'CCBot',
  'Applebot-Extended',
  'Bytespider',
  'meta-externalagent',
];

const SIGNAL_KEYS = [
  ['search', 'search'],
  ['aiInput', 'ai-input'],
  ['aiTrain', 'ai-train'],
] as const;

function contentSignalLine(signal: ContentSignal = {}): string[] {
  const parts = SIGNAL_KEYS.flatMap(([key, name]) => {
    const value = signal[key];
    return value === undefined ? [] : [`${name}=${value ? 'yes' : 'no'}`];
  });
  return parts.length ? [`Content-Signal: ${parts.join(', ')}`] : [];
}

const asDir = (path: string): string => (path.endsWith('/') ? path : `${path}/`);

/**
 * `sitemap` resolved like a link on the home page, a full URL or `/path` as is. The home page is where
 * @astrojs/sitemap puts the site: `base` from the site's origin (`new URL(base, site)`), so a path in `site` is dropped.
 * Leading slashes are collapsed so a `//host` base cannot change the host.
 */
const sitemapUrl = (sitemap: string, site: string, base: string): string =>
  new URL(sitemap, new URL(`/${asDir(base).replace(/^\/+/, '')}`, site)).href;

export function buildRobotsTxt(options: RobotsOptions): string {
  const { site, base = '/', indexable, disallow = [], sitemap = 'sitemap-index.xml', contentSignal, blockAiTraining = false } = options;
  if (!indexable) return 'User-agent: *\nDisallow: /\n';

  const rules = ['User-agent: *', ...contentSignalLine(contentSignal), 'Allow: /', ...disallow.map((path) => `Disallow: ${path}`)];
  const groups = [rules, ...(blockAiTraining ? [[...AI_TRAINING_BOTS.map((bot) => `User-agent: ${bot}`), 'Disallow: /']] : [])];
  const sitemapLine = site ? `\nSitemap: ${sitemapUrl(sitemap, site, base)}\n` : '';
  return `${groups.map((g) => g.join('\n')).join('\n\n')}\n${sitemapLine}`;
}
