import { sitemapLocs } from '../build/migration.js';
import { isSameSite, MAX_UNKNOWN_IN_A_ROW, type Client } from './client.js';

export interface LiveSitemap {
  /** Page addresses, as listed. */
  pages: string[];
  warnings: string[];
  unknown: string[];
  /** True when no page could be read, or reading stopped early. One file that fails is only listed. */
  isIncomplete: boolean;
}

const MAX_FILES = 50;

/** `url` on the checked site: a preview deploy lists the addresses of the real site. */
export const onSite = (url: string, origin: string): string => {
  const { pathname, search } = new URL(url);
  return isSameSite(url, origin) ? url : `${origin}${pathname}${search}`;
};

const isWebAddress = (url: string): boolean => URL.canParse(url) && /^https?:$/.test(new URL(url).protocol);

const unique = (values: readonly string[]): string[] => [...new Set(values)];

interface SitemapFile {
  isIndex: boolean;
  locs: string[];
}

/** Reads an XML sitemap, or a text file with one address per line. Undefined for anything else, such as an error page. */
function parseSitemap(text: string): SitemapFile | undefined {
  const root = /<(?:[\w-]+:)?(urlset|sitemapindex)[\s>]/.exec(text)?.[1];
  if (root) return { isIndex: root === 'sitemapindex', locs: sitemapLocs(text).filter(isWebAddress) };
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return lines.length > 0 && lines.every(isWebAddress) ? { isIndex: false, locs: lines } : undefined;
}

/** The first candidate that is a sitemap, or why one of them could not be read. */
async function readFirst(candidates: readonly string[], client: Client): Promise<SitemapFile | { problem: string | undefined }> {
  const problems: string[] = [];
  for (const url of candidates) {
    const visit = await client.visit(url, { withText: true });
    const file = visit.kind === 'page' && visit.status === 200 ? parseSitemap(visit.text ?? '') : undefined;
    if (file) return file;
    if (visit.kind === 'unknown') problems.push(`${url}: ${visit.reason}`);
    if (visit.kind === 'elsewhere') problems.push(`${url}: it is on another site, ${visit.url}`);
    if (visit.kind === 'loop') problems.push(`${url}: it redirects in a loop`);
    if (visit.kind === 'page' && visit.status >= 500) problems.push(`${url}: it answers ${visit.status}`);
  }
  return { problem: problems[0] };
}

/** Reads every sitemap file, starting with `queue`: places where one may be, as alternatives for each other. */
async function readAll(queue: (readonly string[])[], origin: string, client: Client): Promise<Omit<LiveSitemap, 'isIncomplete'>> {
  const seen = new Set(queue.flat());
  let result: Omit<LiveSitemap, 'isIncomplete'> = { pages: [], warnings: [], unknown: [] };
  for (let files = 0; queue.length > 0; files += 1) {
    if (files === MAX_FILES) return { ...result, warnings: [...result.warnings, `The sitemap has more than ${MAX_FILES} files; the rest was not read.`] };
    if (result.unknown.length >= MAX_UNKNOWN_IN_A_ROW) return { ...result, unknown: [...result.unknown, `${queue.length} more sitemap files`] };
    const candidates = queue.shift() ?? [];
    // Asked for on this site, also when it is listed for another one.
    const file = await readFirst(candidates.map((url) => onSite(url, origin)), client);
    if ('problem' in file) {
      const other = candidates.find((url) => !isSameSite(url, origin));
      const problem = file.problem ?? (other && `${other}: it is on another site, which was not visited`);
      if (problem) result = { ...result, unknown: [...result.unknown, `Sitemap ${problem}`] };
      else result = { ...result, warnings: [...result.warnings, `No sitemap found at ${candidates.join(' or ')}`] };
      continue;
    }
    if (!file.isIndex) {
      result = { ...result, pages: result.pages.concat(file.locs) };
      continue;
    }
    for (const child of unique(file.locs).filter((url) => !seen.has(url))) {
      seen.add(child);
      queue.push([child]);
    }
  }
  return result;
}

const withVerdict = (sitemap: Omit<LiveSitemap, 'isIncomplete'>): LiveSitemap => {
  const { pages, unknown } = sitemap;
  return { ...sitemap, isIncomplete: unknown.length > 0 && (pages.length === 0 || unknown.length > MAX_UNKNOWN_IN_A_ROW) };
};

/** Reads the sitemap of the site in `folder`, from where robots.txt says it is or from the usual places. */
export async function readSitemap(listed: readonly string[], origin: string, folder: string, client: Client): Promise<LiveSitemap> {
  const places = (path: string) => [`${origin}${path}sitemap-index.xml`, `${origin}${path}sitemap.xml`];
  // A site in a folder shares its robots.txt with other sites on the domain, so its own sitemap comes first.
  const own = folder === '/' ? undefined : await readAll([places(folder.replace(/\/?$/, '/'))], origin, client);
  if (own && own.pages.length > 0) return withVerdict(own);
  const named = unique(listed.map((url) => URL.parse(url, origin)?.href ?? '').filter(isWebAddress));
  const shared = await readAll(named.length > 0 ? named.map((url) => [url]) : [places('/')], origin, client);
  return withVerdict({ ...shared, unknown: [...(own?.unknown ?? []), ...shared.unknown] });
}
