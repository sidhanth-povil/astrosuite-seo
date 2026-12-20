import { isIP } from 'node:net';
import type { OldUrl } from '../build/url-forms.js';
import { isSameSite, MAX_UNKNOWN_IN_A_ROW, type Client, type HiddenBy, type Visit } from './client.js';
import { isBlocked, NO_ROBOTS, parseRobotsTxt, type RobotsTxt } from './robots.js';
import { onSite, readSitemap } from './sitemap.js';

/** One part of the result. `unknown` lists what could not be checked, which is neither good nor bad. */
export interface Section {
  title: string;
  summary: string;
  errors: string[];
  warnings: string[];
  unknown: string[];
  /** True when too little could be checked to call the rest fine. */
  isIncomplete?: boolean;
}

export interface LiveCheckOptions {
  url: string;
  /** How many pages of the sitemap to visit. */
  pages: number;
  oldUrls?: readonly OldUrl[] | undefined;
}

type Page = Extract<Visit, { kind: 'page' }>;

/** The homepage as it was found, and what applies to the whole site. */
interface Site {
  home: Page;
  origin: string;
  robots: RobotsTxt;
  isHomeBlocked: boolean;
  /** Where an address that does not exist leads. */
  missing: Visit;
}

/** As many old URLs may end at the homepage before it is worth a warning, as in the build's migration guard. */
const MAX_HOMEPAGE_LANDINGS = 3;
const MAX_EXAMPLES = 3;

const HIDDEN: Readonly<Record<HiddenBy, string>> = {
  meta: 'a robots meta tag says noindex',
  header: 'the X-Robots-Tag header says noindex',
  preview: 'it was built as a preview, so astrosuite-seo added noindex',
};

const isSuccess = (status: number): boolean => status >= 200 && status < 300;
const isOk = (visit: Visit): visit is Page => visit.kind === 'page' && isSuccess(visit.status);
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const examples = (paths: readonly string[]): string =>
  paths.slice(0, MAX_EXAMPLES).join(', ') + (paths.length > MAX_EXAMPLES ? ` and ${paths.length - MAX_EXAMPLES} more` : '');

/** The path of an address on the site, or the whole address elsewhere. */
function short(url: string, origin: string): string {
  const { origin: own, pathname, search } = new URL(url);
  return own === origin ? `${pathname}${search}` : url;
}

/** What is wrong with where an address leads, or undefined when it leads to a page. */
function failure(visit: Visit, origin: string): string | undefined {
  if (visit.kind === 'loop') return 'redirects in a loop';
  if (visit.kind !== 'page' || isSuccess(visit.status)) return undefined;
  return visit.hops > 0 ? `redirects to ${short(visit.url, origin)}, which answers ${visit.status}` : `answers ${visit.status}`;
}

const notChecked = (visits: readonly Visit[], origin: string): string[] =>
  visits.flatMap((visit) => (visit.kind === 'unknown' ? [`${short(visit.start, origin)}: ${visit.reason}`] : []));

/** Splits what was visited from what was skipped after the site stopped answering. */
function visited(all: readonly (Visit | undefined)[], origin: string): { visits: Visit[]; unknown: string[]; isIncomplete: boolean } {
  const visits = all.filter((visit) => visit !== undefined);
  const skipped = all.length - visits.length;
  const stopped = skipped > 0 ? [`Stopped after ${MAX_UNKNOWN_IN_A_ROW} addresses in a row could not be checked; ${skipped} not visited`] : [];
  const isNothingKnown = all.length > 0 && visits.every((visit) => visit.kind === 'unknown');
  return { visits, unknown: [...notChecked(visits, origin), ...stopped], isIncomplete: skipped > 0 || isNothingKnown };
}

interface Variant {
  url: string;
  /** True when the address may well not exist, such as `www.` in front of a subdomain. */
  isGuess: boolean;
}

/** The other ways people type the address: with http, and with or without `www.`. */
function variants(origin: string): Variant[] {
  const { hostname, protocol, port } = new URL(origin);
  if (port || !hostname.includes('.') || isIP(hostname.replace(/^\[|\]$/g, ''))) return [];
  const hasWww = hostname.startsWith('www.');
  const twin = hasWww ? hostname.slice(4) : `www.${hostname}`;
  const other = { url: `${protocol}//${twin}/`, isGuess: !hasWww && hostname.split('.').length > 2 };
  return [...(protocol === 'https:' ? [{ url: `http://${hostname}/`, isGuess: false }] : []), other];
}

/** Failures that visitors get too, so they are not the site keeping this check out. */
const VISITOR_FAILURES = new Set(['ENOTFOUND', 'ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_HAS_EXPIRED']);

function addressProblem({ url, isGuess }: Variant, visit: Visit, origin: string): { warning?: string; unknown?: string } {
  if (visit.kind === 'page' && new URL(visit.url).origin === origin) {
    return visit.temporaryStatus ? { warning: `${url} redirects with a temporary ${visit.temporaryStatus}; use 301 or 308` } : {};
  }
  if (isOk(visit)) return { warning: `${url} shows the site without redirecting to ${origin}/` };
  if (isGuess) return {};
  if (visit.kind === 'elsewhere') return { warning: `${url} leads to ${visit.url}, not to ${origin}/` };
  if (visit.kind !== 'unknown') return { warning: `${url} ${failure(visit, origin)} and does not lead to ${origin}/` };
  return VISITOR_FAILURES.has(visit.code ?? '') ? { warning: `${url} does not work: ${visit.reason}` } : { unknown: `${url}: ${visit.reason}` };
}

async function checkAddress({ origin }: Site, client: Client): Promise<Section> {
  const others = variants(origin);
  const problems = await Promise.all(others.map(async (variant) => addressProblem(variant, await client.visit(variant.url), origin)));
  const isInsecure = others.length > 0 && origin.startsWith('http:');
  return {
    title: 'Address',
    summary: others.length > 0 ? `http and www of ${origin}/` : 'only checked for a domain name without a port',
    errors: [],
    warnings: [...(isInsecure ? [`${origin}/ is not served over https`] : []), ...problems.flatMap(({ warning }) => warning ?? [])],
    unknown: problems.flatMap(({ unknown }) => unknown ?? []),
  };
}

function checkHomepage({ home, origin, isHomeBlocked }: Site, robotsFile: Visit): Section {
  const status = robotsFile.kind === 'page' ? robotsFile.status : 0;
  return {
    title: 'Open to Google',
    summary: 'homepage and robots.txt',
    errors: [
      ...(home.hiddenBy ? [`The homepage is hidden from Google: ${HIDDEN[home.hiddenBy]}`] : []),
      ...(isHomeBlocked ? ['robots.txt blocks Google from the homepage'] : []),
      ...(status >= 500 ? [`/robots.txt answers ${status}: Google stops reading a site while its robots.txt fails`] : []),
    ],
    warnings: [],
    unknown: notChecked([robotsFile], origin),
  };
}

/** `size` values spread evenly over the list. */
const sample = (values: readonly string[], size: number): string[] =>
  values.length <= size ? [...values] : Array.from({ length: size }, (_, i) => values[Math.floor((i * values.length) / size)] as string);

/** Errors of a page that the sitemap sends Google to. What is wrong on the whole site is not repeated for each page. */
function pageErrors(visit: Visit, { home, origin, robots, isHomeBlocked }: Site): string[] {
  const path = short(visit.start, origin);
  const problem = failure(visit, origin);
  const isHidden = isOk(visit) && visit.hops === 0 && visit.hiddenBy !== undefined && visit.hiddenBy !== home.hiddenBy;
  return [
    ...(problem ? [`${path} ${problem}`] : []),
    ...(isHidden && visit.hiddenBy ? [`${path} is hidden from Google: ${HIDDEN[visit.hiddenBy]}`] : []),
    ...(!isHomeBlocked && isBlocked(robots, visit.start) ? [`${path} is blocked by robots.txt`] : []),
  ];
}

async function checkPages(site: Site, limit: number, client: Client): Promise<Section> {
  const { home, origin, robots, missing } = site;
  const places = [new URL('sitemap-index.xml', home.url).href, `${origin}/sitemap-index.xml`, `${origin}/sitemap.xml`];
  const sitemap = await readSitemap(robots.sitemaps, [...new Set(places)], origin, client);
  const isForOtherSite = sitemap.pages.length > 0 && !sitemap.pages.some((url) => isSameSite(url, origin));
  const listed = sitemap.pages.filter((url) => isForOtherSite || isSameSite(url, origin)).map((url) => onSite(url, origin));
  const { visits, unknown, isIncomplete } = visited(await client.visitAll(sample([...new Set(listed)], limit)), origin);
  const redirecting = visits.filter((visit) => (isOk(visit) && visit.hops > 0) || visit.kind === 'elsewhere');
  const isEmpty = sitemap.pages.length === 0 && sitemap.warnings.length === 0 && sitemap.unknown.length === 0;
  return {
    title: 'Pages in the sitemap',
    summary: `${visits.length} of ${listed.length} visited`,
    errors: visits.flatMap((visit) => pageErrors(visit, site)),
    warnings: [
      ...sitemap.warnings,
      ...(isEmpty ? ['The sitemap lists no pages'] : []),
      ...(isForOtherSite ? [`The sitemap lists pages of ${new URL(sitemap.pages[0] as string).host}, not of this site; the same paths were checked here`] : []),
      ...redirecting.map((visit) => `${short(visit.start, origin)} redirects to ${'url' in visit ? short(visit.url, origin) : ''}; list the final address instead`),
      ...(isOk(missing) ? [`A page that does not exist ${missing.hops > 0 ? `redirects to ${short(missing.url, origin)}` : `answers ${missing.status}`} instead of answering 404`] : []),
    ],
    unknown: [...sitemap.unknown, ...unknown],
    isIncomplete: isIncomplete || sitemap.unknown.length > 0,
  };
}

async function checkOldUrls(oldUrls: readonly OldUrl[], { home, origin, missing }: Site, client: Client): Promise<Section> {
  // Not `new URL(path, origin)`: a path like `//x/` would lead to another site.
  const starts = [...new Set(oldUrls.map(({ path }) => `${origin}${path}`))];
  const { visits, unknown, isIncomplete } = visited(await client.visitAll(starts), origin);
  const isHome = (url: string) => url === home.url || url === `${origin}/`;
  const path = (visit: Visit) => short(visit.start, origin);
  const atHome = visits.filter((visit) => isOk(visit) && isHome(visit.url) && !isHome(visit.start));
  // A host that answers every address with the same page would make every old URL look fine.
  const nowhere = isOk(missing) && !isHome(missing.url) ? missing.fingerprint : undefined;
  const isNotFoundPage = (visit: Visit) => isOk(visit) && !isHome(visit.url) && nowhere !== undefined && visit.fingerprint === nowhere;
  const temporary = visits.filter((visit) => visit.temporaryStatus !== undefined && visit.kind !== 'unknown');
  const elsewhere = visits.filter((visit) => visit.kind === 'elsewhere');
  const hosts = [...new Set(oldUrls.flatMap(({ host }) => (host && !isSameSite(`https://${host}`, origin.replace(/^http:/, 'https:')) ? [host] : [])))];
  return {
    title: 'Old URLs',
    summary: [
      `${visits.length} of ${starts.length} visited`,
      ...(elsewhere.length > 0 ? [`${elsewhere.length} lead to another site, which was not visited`] : []),
      ...(hosts.length > 0 ? [`listed for ${examples(hosts)}, checked on this site`] : []),
    ].join('; '),
    errors: visits.flatMap((visit) => {
      const problem = isNotFoundPage(visit) ? 'shows the same page as an address that does not exist' : failure(visit, origin);
      return problem ? [`${path(visit)} ${problem}`] : [];
    }),
    warnings: [
      ...(atHome.length > MAX_HOMEPAGE_LANDINGS
        ? [`${atHome.length} old URLs lead to the homepage, which Google may treat as missing pages: ${examples(atHome.map(path))}`]
        : []),
      ...(temporary.length > 0
        ? [`${count(temporary.length, 'old URL redirects', 'old URLs redirect')} as a temporary move (302, 303 or 307); use 301 or 308: ${examples(temporary.map(path))}`]
        : []),
    ],
    unknown,
    isIncomplete,
  };
}

/** Says why the site could not be checked at all. */
export class NotCheckedError extends Error {}

/** Checks a deployed site over the network. Only addresses of that site are visited, with or without `www.`. */
export async function checkSite({ url, pages, oldUrls }: LiveCheckOptions, client: Client): Promise<{ url: string; sections: Section[] }> {
  const home = await client.visit(url);
  if (home.kind === 'unknown') throw new NotCheckedError(`${url} could not be checked: ${home.reason}.`);
  if (home.kind === 'elsewhere') {
    throw new NotCheckedError(`${url} leads to another site, ${home.url}. Check that address instead, or let this check in if it is a login page.`);
  }
  if (!isOk(home)) {
    const problem = `The homepage ${failure(home, new URL(url).origin)}`;
    return { url, sections: [{ title: 'Homepage', summary: 'nothing else was checked', errors: [problem], warnings: [], unknown: [] }] };
  }
  const { origin } = new URL(home.url);
  const [robotsFile, missing] = await Promise.all([
    client.visit(`${origin}/robots.txt`, { withText: true }),
    client.visit(new URL(`astrosuite-seo-check-${Math.random().toString(36).slice(2)}/`, home.url).href),
  ]);
  const robots = isOk(robotsFile) && robotsFile.text !== undefined ? parseRobotsTxt(robotsFile.text) : NO_ROBOTS;
  const site: Site = { home, origin, robots, isHomeBlocked: isBlocked(robots, home.url), missing };
  const sections = [await checkAddress(site, client), checkHomepage(site, robotsFile), await checkPages(site, pages, client)];
  return { url: home.url, sections: oldUrls ? [...sections, await checkOldUrls(oldUrls, site, client)] : sections };
}
