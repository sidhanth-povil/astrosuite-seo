import { isDisallowedPath } from '../robots.js';
import { isStatusCodePage } from './links.js';
import type { Page } from './html.js';

export interface LlmsSite {
  name: string;
  description?: string | undefined;
  url: string;
  /** Astro `base`, e.g. `/blog`; page paths are relative to it. Defaults to `/`. */
  base?: string | undefined;
}

/** Path from the site root, base included: what robots.txt rules and URLs see. */
const rootPath = (site: LlmsSite, p: Page): string => `${(site.base ?? '/').replace(/\/$/, '')}${p.path}`;
const pageUrl = (site: LlmsSite, p: Page): string => new URL(rootPath(site, p), site.url).href;
/** The page URL as written into the files: `(` and `)` percent-encoded too (URL already encodes spaces), so it cannot end a Markdown link early. */
const linkUrl = (site: LlmsSite, p: Page): string => pageUrl(site, p).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * Pages that llms.txt and llms-full.txt list: indexable, not under an `exclude` prefix (base-relative) and not blocked by
 * a robots.txt `disallow` rule (matched like crawlers and the sitemap: against the encoded path, base included).
 */
export function llmsPages(site: LlmsSite, pages: Page[], exclude: string[], disallow: string[] = []): Page[] {
  return pages.filter(
    (p) => !p.noindex && !isStatusCodePage(p.path) && !exclude.some((prefix) => p.path.startsWith(prefix)) && !isDisallowedPath(new URL(pageUrl(site, p)).pathname, disallow),
  );
}

/** Page text as one Markdown line: whitespace runs (line breaks too) become one space, and `\`, `[`, `]` are escaped. */
const inline = (text: string): string => text.replace(/\s+/g, ' ').trim().replace(/[\\[\]]/g, '\\$&');
const titleOf = (p: Page): string => inline(p.title ?? p.path);

/** The `# name` heading and the `> description` summary, each kept on one line. */
const intro = (site: LlmsSite): string[] => [`# ${inline(site.name)}`, ...(site.description ? [`> ${inline(site.description)}`] : [])];

/** llms.txt (https://llmstxt.org): site summary plus a link list of indexable pages. */
export function buildLlmsTxt(site: LlmsSite, pages: Page[], exclude: string[], disallow: string[] = []): string {
  const lines = llmsPages(site, pages, exclude, disallow).map((p) => {
    const link = `- [${titleOf(p)}](${linkUrl(site, p)})`;
    return p.description ? `${link}: ${inline(p.description)}` : link;
  });
  return `${[...intro(site), '## Pages'].join('\n\n')}\n\n${lines.map((l) => `${l}\n`).join('')}`;
}

/** llms-full.txt: the same pages as llms.txt, each with its main content inlined as Markdown. */
export function buildLlmsFullTxt(site: LlmsSite, pages: Page[], exclude: string[], disallow: string[] = []): string {
  const sections = llmsPages(site, pages, exclude, disallow).map((p) =>
    [`## ${titleOf(p)}`, `URL: ${linkUrl(site, p)}`, ...(p.mainMarkdown ? [p.mainMarkdown] : [])].join('\n\n'),
  );
  return `${[...intro(site), ...sections].join('\n\n')}\n`;
}
