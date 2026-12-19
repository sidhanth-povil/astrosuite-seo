import type { ResolvedConfig } from './config.js';

export interface SeoProps {
  /** Page title; the site's titleTemplate is applied. */
  title?: string;
  description?: string;
  /** Social share image, absolute URL or path from the site root. Default: site.image. */
  image?: string;
  imageAlt?: string;
  /** Pixel size of the share image, so the first share shows it without waiting for a fetch. */
  imageWidth?: number;
  imageHeight?: number;
  /** Canonical URL or path. Default: the page URL without query string. `false` leaves it out. */
  canonical?: string | false;
  noindex?: boolean;
  /** How large an image preview search results may show for this page. Default `'large'`; `false` writes nothing. */
  maxImagePreview?: 'none' | 'standard' | 'large' | false;
  /** Twitter/X handle of the author, e.g. `@ana`. */
  twitterCreator?: string;
  /** Other language versions of this page, e.g. `{ hreflang: 'fr', href: '/fr/about/' }`. List this page itself too. */
  alternates?: { hreflang: string; href: string }[];
  type?: 'website' | 'article';
  article?: { publishedTime?: Date | string; modifiedTime?: Date | string; authors?: string[]; tags?: string[] };
}

/**
 * Marks a `noindex` that is only there because this is a preview build, so the checks still read the page as production
 * would. Without it every page of a preview looks hidden on purpose, and the audit skips them all.
 */
export const PREVIEW_ATTRIBUTE = 'data-astrosuite-preview';
export const PREVIEW_ROBOTS = { name: 'robots', content: 'noindex, nofollow', [PREVIEW_ATTRIBUTE]: '' } as const;

export type MetaTag = { name: string; content: string; [PREVIEW_ATTRIBUTE]?: '' } | { property: string; content: string };

export interface Head {
  title: string;
  meta: MetaTag[];
  links: { rel: string; href: string; hreflang?: string }[];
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
  if (props.noindex) name('robots', 'noindex, nofollow');
  else if (!config.indexable) meta.push(PREVIEW_ROBOTS);
  else if (props.maxImagePreview !== false) name('robots', `max-image-preview:${props.maxImagePreview ?? 'large'}`);

  property('og:title', props.title ?? site.name);
  property('og:description', description);
  property('og:type', type);
  property('og:url', canonical ?? pageHref);
  property('og:image', image && absolute(image));
  property('og:image:alt', props.imageAlt);
  property('og:image:width', image && props.imageWidth?.toString());
  property('og:image:height', image && props.imageHeight?.toString());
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
  name('twitter:creator', props.twitterCreator);

  const alternates = (props.alternates ?? []).map(({ hreflang, href }) => ({ rel: 'alternate', hreflang, href: absolute(href) }));
  return { title, meta, links: [...(canonical ? [{ rel: 'canonical', href: canonical }] : []), ...alternates] };
}
