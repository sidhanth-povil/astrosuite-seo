import type { Issue, Rule } from './audit.js';
import type { Page } from './html.js';
import { isStatusCodePage, pageKey, stripBase } from './links.js';

/** Stand-in origin for resolving relative canonicals when Astro has no `site`. */
const NO_SITE = 'http://astrosuite.invalid';

const warning = (rule: Rule, page: string, message: string, detail?: string): Issue =>
  ({ level: 'warning', rule, page, message, ...(detail === undefined ? {} : { detail }) });

const siteOrigin = (site?: string) => (site ? new URL(site).origin : NO_SITE);

/** Indexable pages that no other built page links to. The home page and error pages (404, 500) are never flagged. */
export function orphanPages(pages: Page[], base: string, site?: string): Issue[] {
  const origin = siteOrigin(site);
  const linked = new Set(
    pages.flatMap((p) =>
      p.links.flatMap((href) => {
        const path = sitePath(href, p, base, origin);
        const key = path === undefined ? undefined : pageKey(path);
        return key === undefined || key === pageKey(p.path) ? [] : [key];
      }),
    ),
  );
  return pages
    .filter((p) => !p.noindex && pageKey(p.path) !== '/' && !isStatusCodePage(p.path) && !linked.has(pageKey(p.path)))
    .map((p) => warning('orphan-page', p.path, 'No other page links here'));
}

/** Site path of a relative or same-origin absolute URL found on `page`; undefined for other sites, mailto: and the like. */
function sitePath(href: string, page: Page, base: string, origin: string): string | undefined {
  try {
    const url = new URL(href, `${origin}${base.replace(/\/$/, '')}${page.path}`);
    return url.origin === origin ? stripBase(url.pathname, base) : undefined;
  } catch {
    return undefined;
  }
}

/** Same-site canonicals that point at a page that was not built, or at a noindex page. */
export function canonicalTargets(pages: Page[], base: string, site?: string): Issue[] {
  const origin = siteOrigin(site);
  const byKey = new Map(pages.map((p) => [pageKey(p.path), p]));
  return pages.flatMap((p) => {
    if (p.noindex || !p.canonical) return [];
    const path = sitePath(p.canonical, p, base, origin);
    if (path === undefined) return [];
    const target = byKey.get(pageKey(path));
    if (!target) return [warning('canonical-target', p.path, `Canonical points to ${path}, which is not a built page`, path)];
    if (target.noindex) return [warning('canonical-target', p.path, `Canonical points to ${path}, which is noindex`, path)];
    return [];
  });
}

/** Indexable pages with links to a page that only redirects: the link should point at the new address. */
export function linksToRedirects(pages: Page[], base: string, site?: string): Issue[] {
  const origin = siteOrigin(site);
  const redirects = new Set(pages.filter((p) => p.isRedirect).map((p) => pageKey(p.path)));
  if (!redirects.size) return [];
  return pages.flatMap((p) => {
    if (p.noindex) return [];
    const targets = [...new Set(p.links.flatMap((href) => sitePath(href, p, base, origin) ?? []).filter((path) => redirects.has(pageKey(path))).map((path) => `${pageKey(path)}/`.replace('//', '/')))];
    if (!targets.length) return [];
    const message = `${targets.length} link${targets.length === 1 ? '' : 's'} to pages that redirect: ${targets.slice(0, 3).join(', ')}`;
    return [{ ...warning('link-redirect', p.path, message), details: targets }];
  });
}

// `x-default`, or a language with optional script and region: `en`, `pt-BR`, `zh-Hant-TW`.
const HREFLANG = /^(?:x-default|[a-z]{2,3}(?:-[a-z0-9]{2,8})*)$/i;

/**
 * hreflang mistakes that make search engines ignore the annotations: a value that is not a language code, a set that
 * leaves out the page itself, and a version that does not link back.
 */
export function hreflangIssues(pages: Page[], base: string, site?: string): Issue[] {
  const origin = siteOrigin(site);
  const byKey = new Map(pages.map((p) => [pageKey(p.path), p]));
  const targetsOf = (p: Page) => p.alternates.flatMap((a) => sitePath(a.href, p, base, origin) ?? []).map(pageKey);
  return pages.flatMap((p) => {
    if (p.noindex || !p.alternates.length) return [];
    const self = pageKey(p.path);
    const invalid = [...new Set(p.alternates.map((a) => a.hreflang).filter((value) => !HREFLANG.test(value)))];
    const targets = [...new Set(targetsOf(p))];
    const noReturn = targets.filter((key) => {
      const target = byKey.get(key);
      return key !== self && target !== undefined && !targetsOf(target).includes(self);
    });
    return [
      ...(invalid.length ? [{ ...warning('hreflang-invalid', p.path, `hreflang is not a language code: ${invalid.slice(0, 3).map((v) => `"${v}"`).join(', ')}`), details: invalid }] : []),
      ...(targets.includes(self) ? [] : [warning('hreflang-no-self', p.path, 'The hreflang links do not include this page itself')]),
      ...(noReturn.length ? [{ ...warning('hreflang-no-return', p.path, `hreflang points to ${noReturn.slice(0, 3).join(', ')}, which does not link back`), details: noReturn }] : []),
    ];
  });
}

/** Pages that repeat the title or description of an earlier page. */
export function duplicates(pages: Page[], field: 'title' | 'description', rule: Rule): Issue[] {
  const firstSeen = new Map<string, string>();
  return pages.flatMap((p) => {
    const value = p[field];
    if (!value) return [];
    const first = firstSeen.get(value);
    if (!first) {
      firstSeen.set(value, p.path);
      return [];
    }
    return [warning(rule, p.path, `Same ${field} as ${first}`)];
  });
}
