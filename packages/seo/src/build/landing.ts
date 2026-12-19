import type { Page } from './html.js';
import { pageKey } from './links.js';
import { matchRules, type RedirectRule } from './match-worker.js';
import { ASTRO_REDIRECTS } from './redirects.js';
import { hostInputs, isBuilt, safeDecode, siteInputs, underBase, type OldUrl } from './url-forms.js';

/**
 * Follows the redirects of the old URLs to where they end. A wrong report sends people looking for a problem that is not there, so anything that cannot be
 * proven from the built files and the redirect files counts as fine: another domain, a rule with conditions, a path
 * rendered on demand or served by a function.
 */

/** Googlebot follows up to 10 hops; a longer chain is left undecided. */
const MAX_HOPS = 10;

/**
 * Rules such as `/a/* /a/:splat/:splat` make an address longer on every hop, and overlapping catch-all rules multiply the
 * addresses. Without these two limits that uses up all memory. What lies past them is left undecided.
 */
const MAX_PATH_LENGTH = 2_000;
/** Roughly the bytes one address takes besides its characters, and what the whole walk may take: some, and more for each old URL. */
const ADDRESS_COST = 200;
const WALK_BUDGET = 1_000_000;
const WALK_BUDGET_PER_URL = 4_000;

/** Served by the host or an adapter, never a built file. */
const NOT_IN_BUILD = ['/api/', '/.netlify/', '/_vercel/', '/cdn-cgi/', '/_image'];

/** Sitemaps, feeds and the like are often written after this check runs (@astrojs/sitemap is one). */
const WRITTEN_LATER = /\.(?:xml|txt|json|gz)$/i;

/** Only at the root: `/car/500/` is a page. */
const IS_ERROR_PAGE = /^\/(?:404|500)$/;

/** `/home/`, `/index.php`: these are the homepage under an old name. */
const IS_HOME_NAME = /^\/(?:home|homepage|index|default)(?:\.\w+)?\/?$/i;

export interface DeadRedirect {
  /** The old URL's path, as listed. */
  path: string;
  /** Where its redirect ends: a page that does not exist, or a path that is already part of the loop. */
  end: string;
  isLoop: boolean;
}

export interface Landings {
  dead: DeadRedirect[];
  /** Old paths whose redirect ends at the homepage. */
  home: string[];
}

export interface LandingSite {
  files: ReadonlySet<string>;
  /** Built pages that only redirect (Astro's static `redirects`): see `redirectPages`. */
  redirectPages: ReadonlyMap<string, string>;
  host: readonly RedirectRule[];
  site: readonly RedirectRule[];
  /** vercel.json rewrites: a path one matches is served, by something this build cannot see. */
  rewrites: readonly RedirectRule[];
  /** Routes rendered on demand, without the redirects. */
  pageRoutes: readonly RegExp[];
  /** Path prefixes the link check ignores: not reported here either. */
  ignore: readonly string[];
  base: string;
  /** Astro `site`. */
  url?: string | undefined;
  /** True when something this build cannot read may serve any path, so "no page and no rule" proves nothing. */
  isIncomplete: boolean;
}

/** One form of an address, with the rules that match it in file order. */
interface FormMatch {
  form: string;
  rules: readonly RedirectRule[];
}

/** What one path does: shows a page, is the homepage, cannot be told, does not exist, or redirects (any of `to` may apply). */
type Step = { kind: 'fine' | 'home' | 'missing' } | { kind: 'redirect'; to: OldUrl[] };

const FINE: Step = { kind: 'fine' };
const keyOf = ({ host, path }: OldUrl): string => `${host ?? ''}${path}`;
const NO_SITE = 'http://astrosuite.invalid';

/** `%26` and `%2C` decoded too, unlike `decodeURI`: built files carry the plain character. */
function fullyDecoded(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** The address written in the ways a file or a rule may have it. */
const spellings = (url: OldUrl): OldUrl[] => [url, { ...url, path: fullyDecoded(url.path) }];

/** Fills in `:splat`, `:name`, `[name]` and `[...name]`, without the query string. Undefined when the destination is not certain. */
function fillIn({ to, file, capture, isConditional }: RedirectRule, form: string): string | undefined {
  if (to === undefined || isConditional || /:\w+\?\//.test(to)) return undefined;
  const path = to.replace(/[?#].*$/s, '');
  const groups = capture?.exec(form)?.groups ?? {};
  const placeholder = file === ASTRO_REDIRECTS ? /\[(?:\.\.\.)?([^\]]+)\]/g : /:([A-Za-z_]\w*)[*+]?/g;
  if ([...path.matchAll(placeholder)].some(([, name]) => !(`p_${name}` in groups)) || /[\\$(){}*]/.test(path.replace(placeholder, ''))) return undefined;
  return path.replace(placeholder, (_, name: string) => groups[`p_${name}`] ?? '');
}

/** The path on this site that `to` leads to, or undefined when it leads elsewhere or cannot be read. */
function ownPath(to: string | undefined, from: string, url: string | undefined): OldUrl | undefined {
  if (to === undefined) return undefined;
  const own = new URL(url ?? NO_SITE);
  try {
    const target = new URL(to, `${own.origin}${from}`);
    if (target.host !== own.host || !/^https?:$/.test(target.protocol) || target.pathname.length > MAX_PATH_LENGTH) return undefined;
    return url ? { host: own.host, path: target.pathname } : { path: target.pathname };
  } catch {
    return undefined;
  }
}

/**
 * Where the matching rules may send the address: the first match in each host file, and every Astro redirect (Astro orders those
 * itself). Hosts differ on whether `/a` and `/a/` are the same, so each form of the address is looked up on its own. A
 * rule that leads back to the same address (http to https) is passed over, unless there is nothing else.
 */
function destinations(url: OldUrl, matches: readonly FormMatch[], site: LandingSite): Array<OldUrl | undefined> {
  const found: Array<OldUrl | undefined> = [];
  const toItself: OldUrl[] = [];
  for (const { form, rules } of matches) {
    const decided = new Set<string>();
    for (const rule of rules) {
      if (decided.has(rule.file)) continue;
      const to = ownPath(fillIn(rule, form), url.path, site.url);
      if (to && keyOf(to) === keyOf(url)) {
        toItself.push(to);
        continue;
      }
      found.push(to);
      if (rule.file !== ASTRO_REDIRECTS) decided.add(rule.file);
    }
  }
  return found.length ? found : toItself;
}

/** True when the path is, or may be, served: a built file, a route rendered on demand, or something outside this build. */
function isServed(url: OldUrl, sitePath: string | undefined, site: LandingSite): boolean {
  if (spellings(url).some((u) => isBuilt(u, site.files, site.base, site.pageRoutes))) return true;
  return WRITTEN_LATER.test(url.path) || [...NOT_IN_BUILD, ...site.ignore].some((prefix) => sitePath?.startsWith(prefix) || url.path.startsWith(prefix));
}

/** What each of the given paths does. A rule that runs past its time budget is added to `slow`, and the next hop leaves it out. */
async function stepsFor(urls: readonly OldUrl[], site: LandingSite, slow: Set<RedirectRule>): Promise<Step[]> {
  // Each form is an input of its own: which one matched is decided in the worker, where a slow pattern is stopped.
  const match = async (rules: readonly RedirectRule[], inputs: readonly string[][]): Promise<FormMatch[][]> => {
    const matched = await matchRules(rules.filter((r) => !slow.has(r)), inputs.flat().map((form) => [form]), (_, rule) => void slow.add(rule));
    let at = 0;
    return inputs.map((forms) => forms.map((form) => ({ form, rules: matched.get(at++) ?? [] })).filter(({ rules: own }) => own.length));
  };
  const hostForms = urls.map((u) => [...new Set(spellings(u).flatMap(hostInputs))]);
  const siteForms = urls.map((u) => [...new Set(spellings(u).flatMap((s) => siteInputs(s, site.base)))]);
  const [byHost, bySite, rewritten] = await Promise.all([match(site.host, hostForms), match(site.site, siteForms), match(site.rewrites, hostForms)]);

  return urls.map((url, i): Step => {
    // Outside the base nothing is built here, but a host redirect can still start there.
    const sitePath = underBase(safeDecode(url.path), site.base);
    const key = sitePath === undefined ? undefined : pageKey(sitePath);
    if (key === '/') return { kind: 'home' };
    // An error page is built, but no page to land on. A rule can still redirect from its address.
    const isErrorPage = key !== undefined && IS_ERROR_PAGE.test(key);
    const redirectPage = key === undefined ? undefined : site.redirectPages.get(key);
    if (rewritten[i]!.length || (redirectPage === undefined && !isErrorPage && isServed(url, sitePath, site))) return FINE;

    const to = [
      ...destinations(url, byHost[i]!, site),
      ...destinations(url, bySite[i]!, site),
      ...(redirectPage === undefined ? [] : [ownPath(redirectPage, url.path, site.url)]),
    ];
    if (!to.length) return site.isIncomplete || slow.size > 0 || sitePath === undefined ? FINE : { kind: 'missing' };
    return to.includes(undefined) ? FINE : { kind: 'redirect', to: to as OldUrl[] };
  });
}

/** Follows every path hop by hop, all of them at once, so each hop costs one round of matching. */
async function walk(starts: readonly OldUrl[], site: LandingSite): Promise<Map<string, Step>> {
  const steps = new Map<string, Step>();
  const slow = new Set<RedirectRule>();
  const costOf = (urls: readonly OldUrl[]): number => urls.reduce((sum, u) => sum + ADDRESS_COST + u.path.length, 0);
  let frontier = [...new Map(starts.map((u) => [keyOf(u), u])).values()];
  let budget = costOf(frontier) + WALK_BUDGET + frontier.length * WALK_BUDGET_PER_URL;
  for (let hop = 0; hop <= MAX_HOPS && frontier.length; hop++) {
    budget -= costOf(frontier);
    if (budget < 0) break;
    const found = await stepsFor(frontier, site, slow);
    frontier.forEach((url, i) => steps.set(keyOf(url), found[i]!));
    const next = found.flatMap((step) => (step.kind === 'redirect' ? step.to : []));
    frontier = [...new Map(next.map((u) => [keyOf(u), u])).values()].filter((u) => !steps.has(keyOf(u)));
  }
  return steps;
}

/** The paths from which some redirect reaches a step that `isGoal` accepts, found by working backwards until nothing is added. */
function reaching(steps: ReadonlyMap<string, Step>, isGoal: (step: Step | undefined) => boolean): Set<string> {
  const reached = new Set([...steps].filter(([, step]) => isGoal(step)).map(([key]) => key));
  for (let size = -1; size !== reached.size; ) {
    size = reached.size;
    for (const [key, step] of steps) {
      // A target that was never looked at lies past MAX_HOPS.
      if (step.kind === 'redirect' && step.to.some((to) => reached.has(keyOf(to)) || (!steps.has(keyOf(to)) && isGoal(undefined)))) reached.add(key);
    }
  }
  return reached;
}

/** Where a dead redirect ends, following its first destination. */
function deadEnd(start: OldUrl, steps: ReadonlyMap<string, Step>): Omit<DeadRedirect, 'path'> {
  const seen = new Set<string>();
  let url = start;
  for (let step = steps.get(keyOf(url)); step?.kind === 'redirect'; step = steps.get(keyOf(url))) {
    if (seen.has(keyOf(url))) return { end: url.path, isLoop: true };
    seen.add(keyOf(url));
    url = step.to[0]!;
  }
  return { end: url.path, isLoop: false };
}

/** Checks where each of the covered old URLs ends up. */
export async function findLandings(covered: readonly OldUrl[], site: LandingSite): Promise<Landings> {
  const steps = await walk(covered, site);
  const fine = reaching(steps, (step) => step === undefined || step.kind === 'fine');
  const home = reaching(steps, (step) => step?.kind === 'home');
  // Only redirects: an old URL that is covered in a way this walk cannot see is not a problem.
  const redirected = covered.filter((u) => steps.get(keyOf(u))?.kind === 'redirect' && !fine.has(keyOf(u)));
  const isHome = (u: OldUrl) => home.has(keyOf(u));
  // By path: the same path can be listed for several hosts.
  // When something unread may answer first, even a loop proves nothing.
  const dead = new Map((site.isIncomplete ? [] : redirected).filter((u) => !isHome(u)).map((u) => [u.path, { path: u.path, ...deadEnd(u, steps) }]));
  const atHome = new Set(redirected.filter((u) => isHome(u) && !IS_HOME_NAME.test(u.path)).map((u) => u.path));
  return { dead: [...dead.values()], home: [...atHome] };
}

/**
 * The built pages that send the visitor on at once, by page key, with the destination resolved from the page's own
 * address (`start/` on `/guide/` is `/guide/start/`). A page that only reloads itself is a page.
 */
export function redirectPages(pages: ReadonlyArray<Pick<Page, 'path' | 'redirectTo'>>, base: string): Map<string, string> {
  const prefix = base.replace(/\/$/, '');
  return new Map(
    pages.flatMap(({ path, redirectTo }) => {
      if (redirectTo === undefined || !URL.canParse(redirectTo, NO_SITE)) return [];
      const to = new URL(redirectTo, `${NO_SITE}${prefix}${path}`);
      const isOwn = to.origin === NO_SITE;
      if (isOwn && pageKey(to.pathname) === pageKey(`${prefix}${path}`)) return [];
      return [[pageKey(path), isOwn ? to.pathname : to.href] as const];
    }),
  );
}
