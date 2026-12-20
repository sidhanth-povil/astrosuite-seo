import { parse, type Node, NodeType, type HTMLElement } from 'node-html-parser';
import { PREVIEW_ATTRIBUTE } from '../head.js';
import { toMarkdown } from './markdown.js';

export interface Page {
  /** Site path, always with a leading slash, e.g. `/about/`. */
  path: string;
  title?: string | undefined;
  description?: string | undefined;
  canonical?: string | undefined;
  lang?: string | undefined;
  noindex: boolean;
  /** True when `<SEO />` marked the page noindex only because this is a preview build; `noindex` stays false then. */
  isPreviewNoindex: boolean;
  h1Count: number;
  /** How many `<title>` elements, meta descriptions and canonical links the `<head>` has. */
  titleCount: number;
  descriptionCount: number;
  canonicalCount: number;
  hasViewport: boolean;
  /** True when an `og:image` meta tag has a value. */
  hasOgImage: boolean;
  /** True for a page that only redirects (`<meta http-equiv="refresh">`), as Astro writes for `redirects` in a static build. */
  isRedirect: boolean;
  /** Where an immediate `<meta http-equiv="refresh">` leads, as written. Not set for a page that is shown first. */
  redirectTo?: string | undefined;
  links: string[];
  /** `src` of every `<img>` that has one. */
  images: string[];
  /** Every `id`, and `name` of `<a name>`: what a `#fragment` link can point at. */
  ids: string[];
  imagesWithoutAlt: string[];
  /** Non-empty alt texts of images. */
  imageAlts: string[];
  /** Visible words in <body>, leaving out scripts, styles, navigation, header and footer. */
  wordCount: number;
  /** True for a form page (contact, login) or a list of links (a tag or archive page): few words is how it should be. */
  shortByDesign: boolean;
  /** Plain text of `<main>` minus scripts and styles (else `<body>` minus those, navigation, header and footer), whitespace collapsed. */
  mainText: string;
  /** The same content as Markdown (headings, lists, links, code blocks), for llms-full.txt. */
  mainMarkdown: string;
  /** `<link rel="alternate" hreflang>` entries: the language versions the page says it has. */
  alternates: { hreflang: string; href: string }[];
  /** Raw text of every `<script type="application/ld+json">` block, in page order. */
  jsonLd: string[];
}

// Leave `pre` out of node-html-parser's default raw-text elements so Shiki code blocks parse as markup, not text.
const RAW_TEXT = { script: true, noscript: true, style: true };

// Never visible text.
const NON_TEXT = new Set(['script', 'style', 'noscript', 'template', 'head']);
// Page chrome as well: left out when reading the whole <body>, but kept inside <main> (an article's <header>, say).
const HIDDEN = new Set([...NON_TEXT, 'nav', 'header', 'footer']);

// Elements that break words. Inline elements (a, code, span, ...) join their text without a gap, so "docs</a>," stays one word.
const BLOCK = new Set([
  'address', 'article', 'aside', 'blockquote', 'br', 'dd', 'details', 'dialog', 'div', 'dl', 'dt', 'fieldset', 'figcaption',
  'figure', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'li', 'main', 'ol', 'p', 'pre', 'section', 'summary', 'table',
  'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul',
]);

// Join inline pieces without a gap ("docs" + "," stays "docs,"), but keep two words apart when markup is all that
// separates them, e.g. `<a>FAQ</a><a>Blog</a>` after compressHTML removed the whitespace.
const WORD_END = /[\p{L}\p{N}]$/u;
const WORD_START = /^[\p{L}\p{N}]/u;
// Looks only at the two ends that meet: testing all text so far at every step made a page of some megabytes take minutes.
const joinInline = (pieces: readonly string[]): string =>
  pieces
    .filter(Boolean)
    .map((piece, i, all) => (i > 0 && WORD_END.test((all[i - 1] as string).slice(-2)) && WORD_START.test(piece) ? ` ${piece}` : piece))
    .join('');

function visibleText(node: Node, hidden: ReadonlySet<string> = HIDDEN): string {
  if (node.nodeType === NodeType.TEXT_NODE) return node.text;
  const tag = (node as HTMLElement).tagName?.toLowerCase();
  if (node.nodeType !== NodeType.ELEMENT_NODE || hidden.has(tag)) return '';
  const inner = joinInline(node.childNodes.map((child) => visibleText(child, hidden)));
  return BLOCK.has(tag) ? ` ${inner} ` : inner;
}

function countWords(root: HTMLElement): number {
  return visibleText(root).split(/\s+/).filter(Boolean).length;
}

const FIELDS = 'input:not([type=hidden]):not([type=submit]):not([type=button]), textarea, select';
const inChrome = (el: HTMLElement) => el.closest('nav, header, footer') !== null;

// ponytail: two rough signals, not a page classifier. A page they miss is handled with `ignore` or a `thin-content` rule setting.
function isShortByDesign(body: HTMLElement, wordCount: number): boolean {
  // One field is a newsletter signup under an article; two or more is a page made to be filled in.
  if (body.querySelectorAll('form').some((form) => !inChrome(form) && form.querySelectorAll(FIELDS).length > 1)) return true;
  const linkWords = body.querySelectorAll('a').filter((a) => !inChrome(a)).reduce((sum, a) => sum + countWords(a), 0);
  return wordCount > 0 && linkWords * 2 >= wordCount;
}

function mainContent(root: HTMLElement, body: HTMLElement): string {
  const main = root.querySelector('main');
  return main ? visibleText(main, NON_TEXT) : visibleText(body);
}

const collapse = (value: string) => value.replace(/\s+/g, ' ').trim();

const isJsonLd = (script: HTMLElement) => script.getAttribute('type')?.trim().toLowerCase() === 'application/ld+json';

const text = (value: string | undefined) => value?.trim() || undefined;

// `robots` applies to every crawler; a page hidden from Google or Bing is hidden from search too.
const ROBOTS_NAMES = new Set(['robots', 'googlebot', 'bingbot']);
const DESCRIPTION = new Set(['description']);
const VIEWPORT = new Set(['viewport']);
const NOINDEX_TOKENS = new Set(['noindex', 'none']);

/** Content of every `<meta name>` with this name, matched case-insensitively as crawlers do. */
const metaContents = (root: HTMLElement, names: ReadonlySet<string>): string[] =>
  root
    .querySelectorAll('meta[name]')
    .filter((m) => !m.hasAttribute(PREVIEW_ATTRIBUTE))
    .filter((m) => names.has(m.getAttribute('name')?.trim().toLowerCase() ?? ''))
    .map((m) => m.getAttribute('content') ?? '');

/** True when a robots meta tag says `noindex`, or `none` (noindex, nofollow). */
const isNoindex = (root: HTMLElement): boolean =>
  metaContents(root, ROBOTS_NAMES).some((content) =>
    content.split(/[\s,]+/).some((token) => NOINDEX_TOKENS.has(token.toLowerCase())),
  );

/** Astro waits 2 seconds for a 302 and 0 for other redirects; a longer wait is a real page, such as a thank-you page. */
const MAX_REFRESH_SECONDS = 2;

function refreshTarget(root: HTMLElement): string | undefined {
  const meta = root.querySelectorAll('meta[http-equiv]').find((m) => m.getAttribute('http-equiv')?.trim().toLowerCase() === 'refresh');
  const [, seconds, to] = /^\s*([\d.]+)\s*[;,]\s*(?:url\s*=\s*)?(.*)$/is.exec(meta?.getAttribute('content') ?? '') ?? [];
  return Number(seconds) <= MAX_REFRESH_SECONDS ? text(to?.replace(/^(['"])(.*)\1\s*$/s, '$2')) : undefined;
}

/** `pageUrl` is the page's public URL; with it, relative links in `mainMarkdown` become absolute. */
export function parsePage(path: string, html: string, pageUrl?: string): Page {
  const root = parse(html, { blockTextElements: RAW_TEXT });
  const body = root.querySelector('body') ?? root;
  const main = root.querySelector('main');
  const wordCount = countWords(body);
  return {
    path,
    title: text(root.querySelector('title')?.text),
    description: text(metaContents(root, DESCRIPTION)[0]),
    canonical: text(root.querySelector('link[rel="canonical"]')?.getAttribute('href')),
    lang: text(root.querySelector('html')?.getAttribute('lang')),
    noindex: isNoindex(root),
    isPreviewNoindex: root.querySelector(`meta[${PREVIEW_ATTRIBUTE}]`) !== null,
    h1Count: root.querySelectorAll('h1').length,
    // Only in <head>: an <svg><title> in the body is not a page title.
    titleCount: root.querySelectorAll('head title').length,
    descriptionCount: metaContents(root, DESCRIPTION).length,
    canonicalCount: root.querySelectorAll('link[rel="canonical"]').length,
    hasViewport: metaContents(root, VIEWPORT).length > 0,
    hasOgImage: root.querySelectorAll('meta[property="og:image"]').some((m) => Boolean(text(m.getAttribute('content')))),
    isRedirect: root.querySelectorAll('meta[http-equiv]').some((m) => m.getAttribute('http-equiv')?.trim().toLowerCase() === 'refresh'),
    redirectTo: refreshTarget(root),
    links: root.querySelectorAll('a[href]').map((a) => a.getAttribute('href') ?? ''),
    images: root.querySelectorAll('img[src]').map((img) => img.getAttribute('src') ?? ''),
    ids: [...root.querySelectorAll('[id]').map((e) => e.getAttribute('id') ?? ''), ...root.querySelectorAll('a[name]').map((a) => a.getAttribute('name') ?? '')],
    imagesWithoutAlt: root.querySelectorAll('img').filter((img) => !img.hasAttribute('alt')).map((img) => img.getAttribute('src') ?? ''),
    imageAlts: root.querySelectorAll('img').flatMap((img) => text(img.getAttribute('alt')) ?? []),
    wordCount,
    shortByDesign: isShortByDesign(body, wordCount),
    mainText: collapse(mainContent(root, body)),
    mainMarkdown: main ? toMarkdown(main, NON_TEXT, pageUrl) : toMarkdown(body, HIDDEN, pageUrl),
    alternates: root
      .querySelectorAll('link[hreflang]')
      .filter((l) => l.getAttribute('rel')?.trim().toLowerCase() === 'alternate')
      .map((l) => ({ hreflang: l.getAttribute('hreflang')?.trim() ?? '', href: l.getAttribute('href') ?? '' })),
    jsonLd: root.querySelectorAll('script').filter(isJsonLd).map((s) => s.rawText),
  };
}
