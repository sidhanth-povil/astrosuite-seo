import type { Page } from './html';

export interface BrokenLink {
  page: string;
  href: string;
}

const SKIP = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;

/** Strips the site base from a URL pathname, e.g. `/blog/faq/` with base `/blog` gives `/faq/`. */
export function stripBase(pathname: string, base = '/'): string {
  const prefix = base.replace(/\/$/, '');
  const underBase = prefix && (pathname === prefix || pathname.startsWith(`${prefix}/`));
  const path = underBase ? pathname.slice(prefix.length) || '/' : pathname;
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

/** Site path an internal link on `pagePath` points at, or undefined for external, mailto, hash-only and similar links, and links outside the base. */
export function resolveHref(href: string, pagePath: string, base = '/'): string | undefined {
  if (!href || SKIP.test(href)) return undefined;
  const prefix = base.replace(/\/$/, '');
  const { pathname } = new URL(href, `http://x${prefix}${pagePath}`);
  // A link that leaves the base goes to another site on the same domain: nothing built here can prove or disprove it.
  if (prefix && pathname !== prefix && !pathname.startsWith(`${prefix}/`)) return undefined;
  return stripBase(pathname, base);
}

/** One key for every spelling of a page path: `/faq`, `/faq/`, `/faq.html` and `/faq/index.html` all give `/faq`. */
export function pageKey(path: string): string {
  return path.replace(/(?:\/index)?\.html$/, '').replace(/\/$/, '') || '/';
}

/** Error pages (404, 500, also locale-prefixed) that @astrojs/sitemap leaves out; they are not indexable content. */
export function isStatusCodePage(path: string): boolean {
  return /(?:^|\/)(?:404|500)$/.test(pageKey(path));
}

/** True when a built file serves `path`: `/faq`, `/faq/` and `/faq.html` all find faq/index.html or faq.html. */
export function fileExists(files: ReadonlySet<string>, path: string, routes: readonly RegExp[] = []): boolean {
  if (files.has(path) || files.has(`${path}/`) || files.has(path.replace(/\/$/, '')) || files.has(`${path}.html`)) return true;
  // Whether the route wants a trailing slash depends on the Astro `trailingSlash` setting; a link in either spelling is not broken.
  const forms = [path, path.endsWith('/') ? path.slice(0, -1) || '/' : `${path}/`];
  return routes.some((route) => forms.some((form) => route.test(form)));
}

/**
 * Patterns of the routes that leave no file in the build output: pages and endpoints rendered on demand, and
 * redirects (an adapter may serve those itself). `routes` comes from Astro's `astro:routes:resolved` hook.
 */
export function onDemandRoutes(routes: readonly { patternRegex: RegExp; isPrerendered: boolean; type: string }[]): RegExp[] {
  return routes.filter((r) => !r.isPrerendered || r.type === 'redirect').map((r) => r.patternRegex);
}

/**
 * Internal links that point at no built file.
 * `files` holds every built path: `/faq/` for faq/index.html, `/logo.png` for assets. `routes` are the patterns
 * of routes with no built file (see `onDemandRoutes`).
 */
export function findBrokenLinks(pages: Page[], files: Set<string>, ignore: string[], base = '/', routes: readonly RegExp[] = []): BrokenLink[] {
  const exists = (path: string) => fileExists(files, path, routes);

  return pages.flatMap((page) =>
    page.links
      .map((href) => ({ href, path: resolveHref(href, page.path, base) }))
      .filter((link): link is { href: string; path: string } => link.path !== undefined)
      .filter(({ path }) => !ignore.some((p) => path.startsWith(p)) && !exists(path))
      .map(({ href }) => ({ page: page.path, href })),
  );
}
