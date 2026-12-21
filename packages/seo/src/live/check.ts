import { isIP } from 'node:net';
import { PAGE_QUERY, type OldUrl } from '../build/url-forms.js';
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
  /** The folder of the address that was asked for, `/` for a whole domain. */
  folder: string;
  robots: RobotsTxt;
  isHomeBlocked: boolean;
  /** Where an address that does not exist leads. */
  missing: Visit;
  /** True when another address that does not exist shows something else, so missing pages can't be recognised. */
  isMissingVaried: boolean;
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

const withoutIndex = (url: string): string => url.replace(/\?.*$/, '').replace(/\/index\.html?$/, '/');

/** True when `url` is the homepage, also as `/index.html`. A static host ignores the query, so `/?p=12` shows it too. */
const isHome = (url: string, { home, origin }: Site): boolean => [withoutIndex(home.url), `${origin}/`].includes(withoutIndex(url));

/** True when the visit shows what an address that does not exist shows. Some hosts answer every address with one page. */
const isNotFoundPage = (visit: Visit, site: Site): boolean =>
  isOk(visit) && isOk(site.missing) && !isHome(visit.url, site) && !isHome(site.missing.url, site) &&
  visit.fingerprint !== undefined && visit.fingerprint === site.missing.fingerprint;

/** What is wrong with where an address leads, also when the host says it is fine. */
const problemOf = (visit: Visit, site: Site): string | undefined =>
  isNotFoundPage(visit, site) ? 'shows the same page as an address that does not exist' : failure(visit, site.origin);

/** Splits what was visited from what was skipped after the site stopped answering. */
function visited(all: readonly (Visit | undefined)[], origin: string): { visits: Visit[]; unknown: string[]; isIncomplete: boolean } {
  const visits = all.filter((visit) => visit !== undefined);
  const skipped = all.length - visits.length;
  const stopped = skipped > 0 ? [`Stopped after ${MAX_UNKNOWN_IN_A_ROW} addresses in a row could not be checked; ${skipped} not visited`] : [];
  const unknown = notChecked(visits, origin);
  const isMostlyUnknown = all.length > 0 && unknown.length * 2 >= all.length;
  return { visits, unknown: [...unknown, ...stopped], isIncomplete: skipped > 0 || isMostlyUnknown };
}

interface Variant {
  url: string;
  /** True when the address may well not exist, such as `www.` in front of a subdomain. */
  isGuess: boolean;
}

/** Endings such as `.co.uk`, where the name in front is a main domain and not a subdomain. */
const SHARED_ENDING = /\.(?:ac|co|com|edu|gov|net|org)\.[a-z]{2}$/;

/** The other ways people type the address: with http, and with or without `www.`. */
function variants(origin: string, folder: string): Variant[] {
  const { hostname, protocol, port } = new URL(origin);
  if (port || !hostname.includes('.') || isIP(hostname.replace(/^\[|\]$/g, ''))) return [];
  const hasWww = hostname.startsWith('www.');
  const twin = hasWww ? hostname.slice(4) : `www.${hostname}`;
  const other = { url: `${protocol}//${twin}${folder}`, isGuess: !hasWww && hostname.replace(SHARED_ENDING, '.x').split('.').length > 2 };
  return [...(protocol === 'https:' ? [{ url: `http://${hostname}${folder}`, isGuess: false }] : []), other];
}

/** Failures that visitors get too, so they are not the site keeping this check out. */
const VISITOR_FAILURES = new Set(['ENOTFOUND', 'ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_HAS_EXPIRED']);

/** The status of a temporary redirect, except from `/` to a homepage in the visitor's language, which is how that is done. */
const temporaryStatus = ({ temporary }: Visit, origin: string): number | undefined => (temporary?.url === `${origin}/` ? undefined : temporary?.status);

function addressProblem({ url, isGuess }: Variant, visit: Visit, origin: string): { warning?: string; unknown?: string } {
  if (visit.kind === 'page' && new URL(visit.url).origin === origin) {
    const status = temporaryStatus(visit, origin);
    return status ? { warning: `${url} redirects with a temporary ${status}; use 301 or 308` } : {};
  }
  if (isOk(visit)) return { warning: `${url} shows the site without redirecting to ${origin}/` };
  if (isGuess) return {};
  if (visit.kind === 'elsewhere') return { warning: `${url} leads to ${visit.url}, not to ${origin}/` };
  if (visit.kind !== 'unknown') return { warning: `${url} ${failure(visit, origin)} and does not lead to ${origin}/` };
  return VISITOR_FAILURES.has(visit.code ?? '') ? { warning: `${url} does not work: ${visit.reason}` } : { unknown: `${url}: ${visit.reason}` };
}

async function checkAddress({ origin, folder }: Site, client: Client): Promise<Section> {
  const others = variants(origin, folder);
  const problems = await Promise.all(others.map(async (variant) => addressProblem(variant, await client.visit(variant.url), origin)));
  const isInsecure = others.length > 0 && origin.startsWith('http:');
  return {
    title: 'Address',
    summary: others.length > 0 ? `http and www of ${origin}${folder}` : 'only checked for a domain name without a port',
    errors: [],
    warnings: [...(isInsecure ? [`${origin}/ does not redirect to https`] : []), ...problems.flatMap(({ warning }) => warning ?? [])],
    unknown: problems.flatMap(({ unknown }) => unknown ?? []),
  };
}

function checkHomepage({ home, origin, isHomeBlocked }: Site, robotsFile: Visit): Section {
  const status = robotsFile.kind === 'page' ? robotsFile.status : 0;
  const isLost = robotsFile.kind === 'loop' || robotsFile.kind === 'elsewhere';
  return {
    title: 'Open to Google',
    summary: 'homepage and robots.txt',
    errors: [
      ...(home.hiddenBy ? [`The homepage is hidden from Google: ${HIDDEN[home.hiddenBy]}`] : []),
      ...(isHomeBlocked ? ['robots.txt blocks Google from the homepage'] : []),
      ...(status >= 500 ? [`/robots.txt answers ${status}: Google stops reading a site while its robots.txt fails`] : []),
    ],
    warnings: [],
    unknown: [...notChecked([robotsFile], origin), ...(isLost ? ['/robots.txt: it redirects in a loop or to another site'] : [])],
  };
}

/** `size` values spread evenly over the list. */
const sample = (values: readonly string[], size: number): string[] =>
  values.length <= size ? [...values] : Array.from({ length: size }, (_, i) => values[Math.floor((i * values.length) / size)] as string);

/** True when the host answers a missing page with the homepage, so this one is either missing or a real copy of it. */
const isLikeHome = (visit: Visit, site: Site): boolean => isNotFoundPage(visit, site) && isOk(site.missing) && site.missing.fingerprint === site.home.fingerprint;

/** Errors of a page that the sitemap sends Google to. What is wrong on the whole site is not repeated for each page. */
function pageErrors(visit: Visit, site: Site): string[] {
  const { home, origin, robots, isHomeBlocked } = site;
  const problem = isLikeHome(visit, site) ? undefined : problemOf(visit, site);
  const hiddenBy = isOk(visit) && visit.hiddenBy !== home.hiddenBy ? visit.hiddenBy : undefined;
  const addresses = [...new Set([visit.start, ...(visit.kind === 'page' ? [visit.url] : [])])];
  return [
    ...(problem ? [`${short(visit.start, origin)} ${problem}`] : []),
    ...(hiddenBy && isOk(visit) ? [`${short(visit.url, origin)} is hidden from Google: ${HIDDEN[hiddenBy]}`] : []),
    ...(isHomeBlocked ? [] : addresses.filter((url) => isBlocked(robots, url)).map((url) => `${short(url, origin)} is blocked by robots.txt`)),
  ];
}

async function checkPages(site: Site, limit: number, client: Client): Promise<Section> {
  const { origin, folder, robots, missing } = site;
  const sitemap = await readSitemap(robots.sitemaps, origin, folder, client);
  const isForOtherSite = sitemap.pages.length > 0 && !sitemap.pages.some((url) => isSameSite(url, origin));
  const listed = [...new Set(sitemap.pages.filter((url) => isForOtherSite || isSameSite(url, origin)).map((url) => onSite(url, origin)))];
  const { visits, unknown, isIncomplete } = visited(await client.visitAll(sample(listed, limit)), origin);
  const redirecting = visits.filter((visit) => (isOk(visit) && visit.hops > 0) || visit.kind === 'elsewhere');
  const uncertain = missing.kind === 'unknown' ? doubt(site, visits) : undefined;
  const isEmpty = sitemap.pages.length === 0 && sitemap.warnings.length === 0 && sitemap.unknown.length === 0;
  return {
    title: 'Pages in the sitemap',
    summary: `${visits.length} of ${listed.length} visited`,
    errors: [...new Set(visits.flatMap((visit) => pageErrors(visit, site)))],
    warnings: [
      ...sitemap.warnings,
      ...(isEmpty ? ['The sitemap lists no pages'] : []),
      ...(isForOtherSite ? [`The sitemap lists pages of ${new URL(sitemap.pages[0] as string).host}, not of this site; the same paths were checked here`] : []),
      ...redirecting.map((visit) => `${short(visit.start, origin)} redirects to ${'url' in visit ? short(visit.url, origin) : ''}; list the final address instead`),
      ...visits.filter((visit) => isLikeHome(visit, site)).map((visit) => `${short(visit.start, origin)} shows the homepage, as every address that does not exist does here`),
      ...(isOk(missing) ? [`A page that does not exist ${missing.hops > 0 ? `redirects to ${short(missing.url, origin)}` : `answers ${missing.status}`} instead of answering 404`] : []),
    ],
    unknown: [...sitemap.unknown, ...unknown, ...(uncertain ? [uncertain] : [])],
    isIncomplete: isIncomplete || sitemap.isIncomplete,
  };
}

/** Why a missing page may have gone unnoticed, or undefined when it can be told from a real one. */
function doubt({ missing, isMissingVaried }: Site, visits: readonly Visit[]): string | undefined {
  if (isMissingVaried) return 'an address that does not exist answers 200 with a page that keeps changing, so a missing page can look like a real one';
  if (missing.kind !== 'unknown') return undefined;
  // Some file hosts refuse what they do not have. That only matters when one of `visits` was refused too.
  if (missing.code === '403' && !visits.some((visit) => visit.kind === 'unknown' && visit.code === '403')) return undefined;
  const meaning = missing.code === '403' ? 'those refused above may be missing pages' : 'a missing page can look like a real one';
  return `for an address that does not exist, ${missing.reason}, so ${meaning}`;
}

/**
 * Pages that are the same without their query, so `/blog/?p=12` now shows `/blog/` and not the old post. An address
 * without its query that could not be visited is listed in `unknown`, so the page it was for does not pass unseen.
 */
async function ignoredQueries(pages: readonly Page[], site: Site, client: Client): Promise<{ ignored: Page[]; unknown: string[]; isIncomplete: boolean }> {
  const asked = pages.filter((page) => PAGE_QUERY.test(page.start) && page.fingerprint !== undefined);
  const bare = (page: Page) => page.start.replace(/\?.*$/, '');
  const starts = [...new Set(asked.map(bare))];
  const all = await client.visitAll(starts);
  const { unknown, isIncomplete } = visited(all, site.origin);
  const plain = new Map(starts.map((start, i) => [start, all[i]]));
  const ignored = asked.filter((page) => {
    const visit = plain.get(bare(page));
    return visit !== undefined && isOk(visit) && visit.fingerprint === page.fingerprint;
  });
  return { ignored, unknown, isIncomplete };
}

async function checkOldUrls(oldUrls: readonly OldUrl[], site: Site, client: Client): Promise<Section> {
  const { origin, robots, isHomeBlocked } = site;
  // A line such as "Note: old pages" has no path, and would become part of the host name.
  const paths = oldUrls.map(({ path }) => path).filter((path) => path.startsWith('/'));
  const unreadable = oldUrls.length - paths.length;
  // Not `new URL(path, origin)`: a path like `//x/` would lead to another site.
  const starts = [...new Set(paths.map((path) => `${origin}${path}`))];
  const { visits, unknown, isIncomplete } = visited(await client.visitAll(starts), origin);
  const path = (visit: Visit) => short(visit.start, origin);
  const atHome = visits.filter((visit) => isOk(visit) && isHome(visit.url, site) && ![site.home.url, `${origin}/`].includes(visit.start));
  // A few ordinary old URLs can be right to end there, but `/?p=12` was a page of its own, so it is lost.
  const lostAtHome = atHome.length > MAX_HOMEPAGE_LANDINGS ? atHome : atHome.filter((visit) => PAGE_QUERY.test(visit.start));
  const queries = await ignoredQueries(visits.filter(isOk).filter((visit) => !isHome(visit.url, site) && !isNotFoundPage(visit, site)), site, client);
  const { ignored } = queries;
  const temporary = visits.filter((visit) => temporaryStatus(visit, origin) !== undefined && visit.kind !== 'unknown');
  const blocked = isHomeBlocked ? [] : visits.filter((visit) => visit.hops > 0 && isBlocked(robots, visit.start));
  const elsewhere = visits.filter((visit) => visit.kind === 'elsewhere');
  const hosts = [...new Set(oldUrls.flatMap(({ host }) => (host && !isSameSite(`http://${host}`, origin.replace(/^https:/, 'http:')) ? [host] : [])))];
  const uncertain = doubt(site, visits);
  return {
    title: 'Old URLs',
    summary: [`${visits.length} of ${starts.length} visited`, ...(hosts.length > 0 ? [`listed for ${examples(hosts)}, checked on this site`] : [])].join('; '),
    errors: visits.flatMap((visit) => {
      const problem = problemOf(visit, site);
      return problem ? [`${path(visit)} ${problem}`] : [];
    }),
    warnings: [
      ...(lostAtHome.length > 0
        ? [`${count(lostAtHome.length, 'old URL leads', 'old URLs lead')} to the homepage, which Google may treat as ${lostAtHome.length === 1 ? 'a missing page' : 'missing pages'}: ${examples(lostAtHome.map(path))}`]
        : []),
      ...(ignored.length > 0
        ? [`${count(ignored.length, 'old URL shows', 'old URLs show')} the same page as without the query, so the old ${ignored.length === 1 ? 'page' : 'pages'} may be lost: ${examples(ignored.map(path))}`]
        : []),
      ...(temporary.length > 0
        ? [`${count(temporary.length, 'old URL redirects', 'old URLs redirect')} as a temporary move (302, 303 or 307); use 301 or 308: ${examples(temporary.map(path))}`]
        : []),
      ...(blocked.length > 0
        ? [`robots.txt blocks ${count(blocked.length, 'old URL that redirects', 'old URLs that redirect')}, so Google does not see where to: ${examples(blocked.map(path))}`]
        : []),
    ],
    unknown: [
      ...unknown,
      ...queries.unknown,
      ...(elsewhere.length > 0
        ? [`${count(elsewhere.length, 'old URL leads', 'old URLs lead')} to another site: ${examples(elsewhere.map((visit) => `${path(visit)} to ${visit.kind === 'elsewhere' ? visit.url : ''}`))}`]
        : []),
      ...(unreadable > 0 ? [`${count(unreadable, 'line')} of the list ${unreadable === 1 ? 'is' : 'are'} not a web address`] : []),
      ...(uncertain ? [uncertain] : []),
    ],
    isIncomplete: isIncomplete || queries.isIncomplete || uncertain !== undefined || elsewhere.length === visits.length || unreadable * 2 >= oldUrls.length,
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
  const madeUp = () => new URL(`astrosuite-seo-check-${Math.random().toString(36).slice(2)}/`, home.url).href;
  const [robotsFile, missing, alsoMissing] = await Promise.all([client.visit(`${origin}/robots.txt`, { withText: true }), client.visit(madeUp()), client.visit(madeUp())]);
  const robots = isOk(robotsFile) && robotsFile.text !== undefined ? parseRobotsTxt(robotsFile.text) : NO_ROBOTS;
  const isMissingVaried = isOk(missing) && (missing.fingerprint === undefined || !isOk(alsoMissing) || missing.fingerprint !== alsoMissing.fingerprint);
  const site: Site = { home, origin, folder: new URL(url).pathname, robots, isHomeBlocked: isBlocked(robots, home.url), missing, isMissingVaried };
  const sections = [await checkAddress(site, client), checkHomepage(site, robotsFile), await checkPages(site, pages, client)];
  return { url: home.url, sections: oldUrls ? [...sections, await checkOldUrls(oldUrls, site, client)] : sections };
}
