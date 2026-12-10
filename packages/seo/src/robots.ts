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

/** contentsignals.org preferences: `true` emits `yes`, `false` emits `no`, a missing key emits nothing. */
export interface ContentSignal {
  search?: boolean;
  aiInput?: boolean;
  aiTrain?: boolean;
}

export interface RobotsOptions {
  site?: string;
  indexable: boolean;
  disallow?: string[];
  sitemap?: string;
  contentSignal?: ContentSignal;
  /** Disallow `/` for crawlers that only collect AI training data. Search and answer bots stay allowed. */
  blockAiTraining?: boolean;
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

export function buildRobotsTxt(options: RobotsOptions): string {
  const { site, indexable, disallow = [], sitemap = 'sitemap-index.xml', contentSignal, blockAiTraining = false } = options;
  if (!indexable) return 'User-agent: *\nDisallow: /\n';

  const rules = ['User-agent: *', ...contentSignalLine(contentSignal), 'Allow: /', ...disallow.map((path) => `Disallow: ${path}`)];
  const groups = [rules, ...(blockAiTraining ? [[...AI_TRAINING_BOTS.map((bot) => `User-agent: ${bot}`), 'Disallow: /']] : [])];
  const sitemapLine = site ? `\nSitemap: ${new URL(sitemap, site.endsWith('/') ? site : `${site}/`).href}\n` : '';
  return `${groups.map((g) => g.join('\n')).join('\n\n')}\n${sitemapLine}`;
}
