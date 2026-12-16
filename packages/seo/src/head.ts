import type { ResolvedConfig } from './config';

export interface SeoProps {
  /** Page title; the site's titleTemplate is applied. */
  title?: string;
  description?: string;
  /** Social share image, absolute URL or path from the site root. Default: site.image. */
  image?: string;
  imageAlt?: string;
  /** Canonical URL or path. Default: the page URL without query string. `false` leaves it out. */
  canonical?: string | false;
  noindex?: boolean;
  type?: 'website' | 'article';
  article?: { publishedTime?: Date | string; modifiedTime?: Date | string; authors?: string[]; tags?: string[] };
}

export type MetaTag = { name: string; content: string } | { property: string; content: string };

export interface Head {
  title: string;
  meta: MetaTag[];
  links: { rel: string; href: string }[];
}

/** Open Graph wants `language_TERRITORY` (`en_US`); a bare language such as `en` is not a valid og:locale, so it is left out. */
const ogLocale = (locale: string): string | undefined => {
  const [, language, territory] = /^([a-z]{2,3})[-_]([a-z]{2})$/i.exec(locale) ?? [];
  return language && territory ? `${language.toLowerCase()}_${territory.toUpperCase()}` : undefined;
};

const iso = (d: Date | string) => (d instanceof Date ? d.toISOString() : d);

export function buildHead(props: SeoProps, config: ResolvedConfig, pageUrl: URL): Head {
  const { site } = config;
  const origin = config.url ?? pageUrl.origin;
  const absolute = (value: string) => new URL(value, origin).href;
  const pageHref = absolute(pageUrl.pathname);

  const title = props.title ? site.titleTemplate.replace('%s', () => props.title ?? '') : site.name;
  const description = props.description ?? site.description;
  const image = props.image ?? site.image;
  const canonical = props.canonical === false ? undefined : absolute(props.canonical ?? pageUrl.pathname);
  const type = props.type ?? 'website';

  const meta: MetaTag[] = [];
  const name = (n: string, content?: string) => content && meta.push({ name: n, content });
  const property = (p: string, content?: string) => content && meta.push({ property: p, content });

  name('description', description);
  if (props.noindex || !config.indexable) name('robots', 'noindex, nofollow');

  property('og:title', props.title ?? site.name);
  property('og:description', description);
  property('og:type', type);
  property('og:url', canonical ?? pageHref);
  property('og:image', image && absolute(image));
  property('og:image:alt', props.imageAlt);
  property('og:site_name', site.name);
  property('og:locale', ogLocale(site.locale));

  if (type === 'article' && props.article) {
    const { publishedTime, modifiedTime, authors = [], tags = [] } = props.article;
    property('article:published_time', publishedTime && iso(publishedTime));
    property('article:modified_time', modifiedTime && iso(modifiedTime));
    authors.forEach((a) => property('article:author', a));
    tags.forEach((t) => property('article:tag', t));
  }

  name('twitter:card', image ? 'summary_large_image' : 'summary');
  name('twitter:site', site.twitter);

  return { title, meta, links: canonical ? [{ rel: 'canonical', href: canonical }] : [] };
}
