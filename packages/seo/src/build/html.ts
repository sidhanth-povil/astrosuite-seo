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
}

// Leave `pre` out of node-html-parser's default raw-text elements so Shiki code blocks parse as markup, not text.
const RAW_TEXT = { script: true, noscript: true, style: true };

const HIDDEN = new Set(['script', 'style', 'noscript', 'template', 'nav', 'header', 'footer', 'head']);

function visibleText(node: Node): string {
  if (node.nodeType === NodeType.TEXT_NODE) return node.text;
  if (node.nodeType !== NodeType.ELEMENT_NODE || HIDDEN.has((node as HTMLElement).tagName?.toLowerCase())) return '';
  return node.childNodes.map(visibleText).join(' ');
}

function countWords(root: HTMLElement): number {
  return visibleText(root).split(/\s+/).filter(Boolean).length;
}

const text = (value: string | undefined) => value?.trim() || undefined;

export function parsePage(path: string, html: string): Page {
  const root = parse(html, { blockTextElements: RAW_TEXT });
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
    wordCount: countWords(root.querySelector('body') ?? root),
  };
}
