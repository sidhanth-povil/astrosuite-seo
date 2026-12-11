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

/** Site path an internal link on `pagePath` points at, or undefined for external, mailto, hash-only and similar links. */
export function resolveHref(href: string, pagePath: string, base = '/'): string | undefined {
  if (!href || SKIP.test(href)) return undefined;
  const prefix = base.replace(/\/$/, '');
  return stripBase(new URL(href, `http://x${prefix}${pagePath}`).pathname, base);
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
export function fileExists(files: ReadonlySet<string>, path: string): boolean {
  return files.has(path) || files.has(`${path}/`) || files.has(path.replace(/\/$/, '')) || files.has(`${path}.html`);
}

/**
 * Internal links that point at no built file.
 * `files` holds every built path: `/faq/` for faq/index.html, `/logo.png` for assets.
 */
export function findBrokenLinks(pages: Page[], files: Set<string>, ignore: string[], base = '/'): BrokenLink[] {
  const exists = (path: string) => fileExists(files, path);

  return pages.flatMap((page) =>
    page.links
      .map((href) => ({ href, path: resolveHref(href, page.path, base) }))
      .filter((link): link is { href: string; path: string } => link.path !== undefined)
      .filter(({ path }) => !ignore.some((p) => path.startsWith(p)) && !exists(path))
      .map(({ href }) => ({ page: page.path, href })),
  );
}
