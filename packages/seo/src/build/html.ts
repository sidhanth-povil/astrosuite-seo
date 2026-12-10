import { parse, type Node, NodeType, type HTMLElement } from 'node-html-parser';

export interface Page {
  /** Site path, always with a leading slash, e.g. `/about/`. */
  path: string;
  title?: string;
  description?: string;
  canonical?: string;
  lang?: string;
  noindex: boolean;
  h1Count: number;
  links: string[];
  imagesWithoutAlt: string[];
  /** Non-empty alt texts of images. */
  imageAlts: string[];
  /** Visible words in <body>, leaving out scripts, styles, navigation, header and footer. */
  wordCount: number;
  /** Plain text of `<main>` (else `<body>` minus scripts, styles, navigation, header and footer), whitespace collapsed. */
  mainText: string;
  /** Raw text of every `<script type="application/ld+json">` block, in page order. */
  jsonLd: string[];
}

// Leave `pre` out of node-html-parser's default raw-text elements so Shiki code blocks parse as markup, not text.
const RAW_TEXT = { script: true, noscript: true, style: true };

const HIDDEN = new Set(['script', 'style', 'noscript', 'template', 'nav', 'header', 'footer', 'head']);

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
const joinInline = (left: string, right: string): string =>
  WORD_END.test(left) && WORD_START.test(right) ? `${left} ${right}` : left + right;

function visibleText(node: Node): string {
  if (node.nodeType === NodeType.TEXT_NODE) return node.text;
  const tag = (node as HTMLElement).tagName?.toLowerCase();
  if (node.nodeType !== NodeType.ELEMENT_NODE || HIDDEN.has(tag)) return '';
  const inner = node.childNodes.map(visibleText).reduce(joinInline, '');
  return BLOCK.has(tag) ? ` ${inner} ` : inner;
}

function countWords(root: HTMLElement): number {
  return visibleText(root).split(/\s+/).filter(Boolean).length;
}

const collapse = (value: string) => value.replace(/\s+/g, ' ').trim();

const isJsonLd = (script: HTMLElement) => script.getAttribute('type')?.trim().toLowerCase() === 'application/ld+json';

const text = (value: string | undefined) => value?.trim() || undefined;

export function parsePage(path: string, html: string): Page {
  const root = parse(html, { blockTextElements: RAW_TEXT });
  const body = root.querySelector('body') ?? root;
  const meta = (name: string) => text(root.querySelector(`meta[name="${name}"]`)?.getAttribute('content'));
  return {
    path,
    title: text(root.querySelector('title')?.text),
    description: meta('description'),
    canonical: text(root.querySelector('link[rel="canonical"]')?.getAttribute('href')),
    lang: text(root.querySelector('html')?.getAttribute('lang')),
    noindex: /noindex/i.test(meta('robots') ?? ''),
    h1Count: root.querySelectorAll('h1').length,
    links: root.querySelectorAll('a[href]').map((a) => a.getAttribute('href') ?? ''),
    imagesWithoutAlt: root.querySelectorAll('img').filter((img) => !img.hasAttribute('alt')).map((img) => img.getAttribute('src') ?? ''),
    imageAlts: root.querySelectorAll('img').flatMap((img) => text(img.getAttribute('alt')) ?? []),
    wordCount: countWords(body),
    mainText: collapse(visibleText(root.querySelector('main') ?? body)),
    jsonLd: root.querySelectorAll('script').filter(isJsonLd).map((s) => s.rawText),
  };
}
