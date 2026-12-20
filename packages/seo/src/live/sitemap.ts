import { sitemapLocs } from '../build/migration.js';
import { isSameSite, type Client } from './client.js';

export interface LiveSitemap {
  /** Page addresses, as listed. */
  pages: string[];
  warnings: string[];
  unknown: string[];
}

const MAX_FILES = 50;

/** `url` on the checked site: a preview deploy lists the addresses of the real site. */
export const onSite = (url: string, origin: string): string => {
  const { pathname, search } = new URL(url);
  return isSameSite(url, origin) ? url : `${origin}${pathname}${search}`;
};

const unique = (values: readonly string[]): string[] => [...new Set(values)];

async function readFirst(candidates: readonly string[], client: Client): Promise<{ url: string; text: string } | { unknown: string | undefined }> {
  const problems: string[] = [];
  for (const url of candidates) {
    const visit = await client.visit(url, { withText: true });
    if (visit.kind === 'page' && visit.status === 200 && visit.text !== undefined) return { url, text: visit.text };
    if (visit.kind === 'unknown') problems.push(`${url}: ${visit.reason}`);
  }
  return { unknown: problems[0] };
}

/** Reads the first sitemap that exists and, for an index, the files it lists. */
export async function readSitemap(listed: readonly string[], fallbacks: readonly string[], origin: string, client: Client): Promise<LiveSitemap> {
  const own = listed.filter((url) => URL.canParse(url, origin)).map((url) => onSite(new URL(url, origin).href, origin));
  // Every sitemap robots.txt names counts; without any, the usual places are tried until one answers.
  const queue: (readonly string[])[] = own.length > 0 ? own.map((url) => [url]) : [fallbacks];
  const result: LiveSitemap = { pages: [], warnings: [], unknown: [] };
  const seen = new Set<string>();
  for (let files = 0; queue.length > 0; files += 1) {
    if (files === MAX_FILES) {
      result.warnings.push(`The sitemap has more than ${MAX_FILES} files; the rest was not read.`);
      break;
    }
    const candidates = queue.shift() ?? [];
    const file = await readFirst(candidates, client);
    if (!('text' in file)) {
      if (file.unknown) result.unknown.push(`Sitemap ${file.unknown}`);
      else result.warnings.push(`No sitemap found at ${candidates.join(' or ')}`);
      continue;
    }
    seen.add(file.url);
    const locs = sitemapLocs(file.text).filter((loc) => URL.canParse(loc));
    if (!/<sitemapindex[\s>]/.test(file.text)) {
      result.pages.push(...locs);
      continue;
    }
    for (const child of unique(locs.map((loc) => onSite(loc, origin)))) {
      if (seen.has(child)) continue;
      seen.add(child);
      queue.push([child]);
    }
  }
  return { ...result, pages: unique(result.pages) };
}
