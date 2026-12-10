import type { Page } from './html';

export interface BrokenLink {
  page: string;
  href: string;
}

const SKIP = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;

/**
 * Internal links that point at no built file.
 * `files` holds every built path: `/faq/` for faq/index.html, `/logo.png` for assets.
 */
export function findBrokenLinks(pages: Page[], files: Set<string>, ignore: string[], base = '/'): BrokenLink[] {
  const prefix = base.replace(/\/$/, '');
  const exists = (path: string) =>
    files.has(path) || files.has(`${path}/`) || files.has(path.replace(/\/$/, '')) || files.has(`${path}.html`);

  return pages.flatMap((page) =>
    page.links
      .filter((href) => href && !SKIP.test(href))
      .map((href) => {
        let path = new URL(href, `http://x${prefix}${page.path}`).pathname;
        if (prefix && path.startsWith(prefix)) path = path.slice(prefix.length) || '/';
        return { href, path: decodeURI(path) };
      })
      .filter(({ path }) => !ignore.some((p) => path.startsWith(p)) && !exists(path))
      .map(({ href }) => ({ page: page.path, href })),
  );
}
