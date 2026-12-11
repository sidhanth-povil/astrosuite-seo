/** Small typed builders for the schema.org types most sites need. */

export type Thing = { '@context'?: string; '@type': string; [key: string]: unknown };

const CONTEXT = 'https://schema.org';

function node<T extends Record<string, unknown>>(type: string, fields: T): Thing {
  const defined = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
  return { '@context': CONTEXT, '@type': type, ...defined };
}

const iso = (d?: Date | string): string | undefined => (d instanceof Date ? d.toISOString() : d);

export interface OrganizationInput {
  name: string;
  url?: string;
  logo?: string;
  sameAs?: string[];
}

export const organization = ({ name, url, logo, sameAs }: OrganizationInput): Thing => node('Organization', { name, url, logo, sameAs });

export const website = ({ name, url }: { name: string; url?: string }): Thing => node('WebSite', { name, url });

export interface Address {
  street?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  country?: string;
}

export interface LocalBusinessInput extends OrganizationInput {
  /** A LocalBusiness subtype such as Restaurant or EntertainmentBusiness. */
  type?: string;
  telephone?: string;
  email?: string;
  priceRange?: string;
  address?: Address;
  image?: string;
}

export function localBusiness({ type = 'LocalBusiness', address, ...rest }: LocalBusinessInput): Thing {
  return node(type, {
    ...rest,
    address: address && {
      '@type': 'PostalAddress',
      streetAddress: address.street,
      addressLocality: address.city,
      addressRegion: address.region,
      postalCode: address.postalCode,
      addressCountry: address.country,
    },
  });
}

export const faqPage = (items: { question: string; answer: string }[]): Thing =>
  node('FAQPage', {
    mainEntity: items.map(({ question, answer }) => ({ '@type': 'Question', name: question, acceptedAnswer: { '@type': 'Answer', text: answer } })),
  });

export interface ArticleInput {
  headline: string;
  description?: string;
  image?: string;
  url?: string;
  datePublished?: Date | string;
  dateModified?: Date | string;
  authors?: string[];
}

export const article = ({ datePublished, dateModified, authors, ...rest }: ArticleInput): Thing =>
  node('Article', {
    ...rest,
    datePublished: iso(datePublished),
    dateModified: iso(dateModified),
    author: authors?.map((name) => ({ '@type': 'Person', name })),
  });

export const breadcrumbs = (items: { name: string; url: string }[]): Thing =>
  node('BreadcrumbList', {
    itemListElement: items.map(({ name, url }, i) => ({ '@type': 'ListItem', position: i + 1, name, item: url })),
  });

/**
 * JSON for a <script type="application/ld+json"> tag. Escapes `<`, `>`, `&` and
 * U+2028/2029 so page content can never close the script tag.
 */
export function serializeJsonLd(data: Thing | Thing[] | Record<string, unknown>): string {
  const value = Array.isArray(data)
    ? { '@context': CONTEXT, '@graph': data.map(({ '@context': _, ...rest }) => rest) }
    : data;
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
