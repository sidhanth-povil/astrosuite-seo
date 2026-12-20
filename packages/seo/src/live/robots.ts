import { isDisallowedPath } from '../robots.js';

interface Rule {
  isAllowed: boolean;
  path: string;
}

/** What a live robots.txt tells Google. */
export interface RobotsTxt {
  rules: readonly Rule[];
  sitemaps: readonly string[];
}

export const NO_ROBOTS: RobotsTxt = { rules: [], sitemaps: [] };

/** Google ignores what comes after 500 KiB. */
const MAX_LENGTH = 500 * 1024;

/** `Googlebot/2.1` and `googlebot*` both mean `googlebot`. */
const agentName = (value: string): string => (value.startsWith('*') ? '*' : (/^[a-z_-]+/i.exec(value)?.[0] ?? '').toLowerCase());

/** Reads the rules for Googlebot: every group that names it, or else every `*` group. */
export function parseRobotsTxt(text: string): RobotsTxt {
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  const sitemaps: string[] = [];
  for (const line of text.slice(0, MAX_LENGTH).split(/\r\n|\r|\n/)) {
    const [, rawKey = '', rawValue = ''] = /^([^:]*):(.*)$/.exec(line.replace(/#.*/, '')) ?? [];
    const key = rawKey.trim().toLowerCase();
    const value = rawValue.trim();
    const group = groups.at(-1);
    if (key === 'sitemap' && value) sitemaps.push(value);
    if (key === 'user-agent') {
      // Agents on lines that follow each other share the rules below them.
      if (group && group.rules.length === 0) group.agents.push(agentName(value));
      else groups.push({ agents: [agentName(value)], rules: [] });
    }
    // An empty rule still ends the list of agents, so it is kept; it matches nothing.
    if (key === 'allow' || key === 'disallow') group?.rules.push({ isAllowed: key === 'allow', path: value });
  }
  const rulesFor = (agent: string) => groups.filter((group) => group.agents.includes(agent));
  const own = rulesFor('googlebot');
  return { rules: (own.length > 0 ? own : rulesFor('*')).flatMap((group) => group.rules).filter((rule) => rule.path), sitemaps };
}

/** True when robots.txt keeps Google from reading `url`: the longest matching rule decides, and `Allow` wins a tie. */
export function isBlocked({ rules }: RobotsTxt, url: string): boolean {
  const { pathname, search } = new URL(url);
  const path = `${pathname}${search}`.replace(/%[0-9a-f]{2}/gi, (escape) => escape.toUpperCase());
  const matching = rules.filter((rule) => isDisallowedPath(path, [rule.path]));
  const longest = Math.max(...matching.map((rule) => rule.path.length));
  return matching.length > 0 && !matching.some((rule) => rule.isAllowed && rule.path.length === longest);
}

const SEARCH_BOTS = new Set(['googlebot', 'bingbot']);
/** Directives that are written with a colon themselves, so their name is not a crawler's. */
const VALUE_DIRECTIVES = new Set(['unavailable_after', 'max-snippet', 'max-image-preview', 'max-video-preview']);

/**
 * True when an `X-Robots-Tag` header hides the page from search. `otherbot: noindex` is only for that crawler.
 * Several headers arrive joined by commas, so what follows a crawler's name is read as meant for that crawler.
 */
export function isNoindexHeader(header: string | null): boolean {
  let isForSearch = true;
  for (const part of (header ?? '').toLowerCase().split(',')) {
    const [, name = '', rest = ''] = /^\s*([\w-]+)\s*:(.*)$/.exec(part) ?? [];
    if (VALUE_DIRECTIVES.has(name)) continue;
    if (name) isForSearch = SEARCH_BOTS.has(name);
    if (isForSearch && /^(?:noindex|none)$/.test((name ? rest : part).trim())) return true;
  }
  return false;
}
