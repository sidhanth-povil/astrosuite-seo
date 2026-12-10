import { parse } from 'node-html-parser';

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
}

const text = (value: string | undefined) => value?.trim() || undefined;

export function parsePage(path: string, html: string): Page {
  const root = parse(html);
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
  };
}
