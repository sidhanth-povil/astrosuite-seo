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

/**
 * Error pages that @astrojs/sitemap leaves out; they are not indexable content: `/404` and `/500`, also under one
 * locale folder (`/fr/404`, `/pt-br/500`). A deeper page that only ends in the number (`/products/500`) is content.
 */
export function isStatusCodePage(path: string): boolean {
  return /^\/(?:[a-z]{2,3}(?:-[a-z0-9]{2,8})?\/)?(?:404|500)$/i.test(pageKey(path));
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

/** Internal `<img src>` that point at no built file. `srcset` is not read. */
export function findBrokenImages(pages: Page[], files: Set<string>, ignore: string[], base = '/', routes: readonly RegExp[] = []): BrokenLink[] {
  return pages.flatMap((page) =>
    page.images
      .map((href) => ({ href, path: resolveHref(href, page.path, base) }))
      .filter(({ path }) => path !== undefined && !ignore.some((p) => path.startsWith(p)) && !fileExists(files, path, routes))
      .map(({ href }) => ({ page: page.path, href })),
  );
}

// `#top` and an empty fragment scroll to the top without an element; `#:~:text=` is a text fragment;
// `#/route` and `#!/route` belong to a client-side router.
const NOT_AN_ID = /^(?:$|top$|:~:|[/!])/i;

function decodeFragment(fragment: string): string {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

/**
 * Links whose `#fragment` matches no `id` (or `<a name>`) on the page they point at. Only links to built HTML pages
 * are checked: a missing page is a broken link already, and a page rendered on demand cannot be read here.
 */
export function findBrokenAnchors(pages: Page[], base = '/'): BrokenLink[] {
  const idsOf = new Map(pages.map((p) => [pageKey(p.path), new Set(p.ids)]));
  return pages.flatMap((page) =>
    page.links.flatMap((href) => {
      const hash = href.indexOf('#');
      if (hash === -1) return [];
      const fragment = decodeFragment(href.slice(hash + 1));
      if (NOT_AN_ID.test(fragment)) return [];
      const path = hash === 0 ? page.path : resolveHref(href, page.path, base);
      const ids = path === undefined ? undefined : idsOf.get(pageKey(path));
      return ids && !ids.has(fragment) ? [{ page: page.path, href }] : [];
    }),
  );
}
