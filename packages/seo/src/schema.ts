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
    address: address && postalAddress(address),
  });
}

export const faqPage = (items: { question: string; answer: string }[]): Thing =>
  node('FAQPage', {
    mainEntity: items.map(({ question, answer }) => ({ '@type': 'Question', name: question, acceptedAnswer: { '@type': 'Answer', text: answer } })),
  });

/** An author: a name, or a name with the author's page (Google uses the URL to tell authors apart). */
export type Author = string | { name: string; url?: string };

const personNode = (author: Author) => ({ '@type': 'Person', ...(typeof author === 'string' ? { name: author } : author) });

export interface ArticleInput {
  headline: string;
  description?: string;
  image?: string;
  url?: string;
  datePublished?: Date | string;
  dateModified?: Date | string;
  authors?: Author[];
}

export const article = ({ datePublished, dateModified, authors, ...rest }: ArticleInput): Thing =>
  node('Article', {
    ...rest,
    datePublished: iso(datePublished),
    dateModified: iso(dateModified),
    author: authors?.map(personNode),
  });

export const breadcrumbs = (items: { name: string; url: string }[]): Thing =>
  node('BreadcrumbList', {
    itemListElement: items.map(({ name, url }, i) => ({ '@type': 'ListItem', position: i + 1, name, item: url })),
  });

const postalAddress = (address: Address) => ({
  '@type': 'PostalAddress',
  streetAddress: address.street,
  addressLocality: address.city,
  addressRegion: address.region,
  postalCode: address.postalCode,
  addressCountry: address.country,
});

export interface OfferInput {
  price: number | string;
  /** ISO 4217 code, e.g. `USD`. */
  currency: string;
  availability?: 'InStock' | 'OutOfStock' | 'PreOrder' | 'Discontinued';
  url?: string;
}

const offerNode = ({ price, currency, availability, url }: OfferInput) =>
  node('Offer', { price, priceCurrency: currency, availability: availability && `${CONTEXT}/${availability}`, url });

export interface RatingInput {
  value: number;
  /** Number of reviews. */
  count: number;
}

const ratingNode = ({ value, count }: RatingInput) => node('AggregateRating', { ratingValue: value, reviewCount: count });

/** A nested entity: the same fields, without its own `@context`. */
const nested = ({ '@context': _, ...rest }: Thing) => rest;

export interface ProductInput {
  name: string;
  description?: string;
  image?: string | string[];
  sku?: string;
  brand?: string;
  offer?: OfferInput;
  rating?: RatingInput;
}

export const product = ({ brand, offer, rating, ...rest }: ProductInput): Thing =>
  node('Product', {
    ...rest,
    brand: brand === undefined ? undefined : { '@type': 'Brand', name: brand },
    offers: offer && nested(offerNode(offer)),
    aggregateRating: rating && nested(ratingNode(rating)),
  });

export interface EventInput {
  name: string;
  startDate: Date | string;
  endDate?: Date | string;
  /** A place, or the URL of an online event. */
  location: { name: string; address?: Address } | string;
  description?: string;
  image?: string;
  url?: string;
}

export function event({ startDate, endDate, location, ...rest }: EventInput): Thing {
  const isOnline = typeof location === 'string';
  return node('Event', {
    ...rest,
    startDate: iso(startDate),
    endDate: iso(endDate),
    eventAttendanceMode: isOnline ? `${CONTEXT}/OnlineEventAttendanceMode` : undefined,
    location: isOnline
      ? { '@type': 'VirtualLocation', url: location }
      : { '@type': 'Place', name: location.name, ...(location.address ? { address: postalAddress(location.address) } : {}) },
  });
}

export interface PersonInput {
  name: string;
  url?: string;
  image?: string;
  jobTitle?: string;
  sameAs?: string[];
}

export const person = (input: PersonInput): Thing => node('Person', { ...input });

export interface VideoInput {
  name: string;
  description: string;
  thumbnailUrl: string | string[];
  uploadDate: Date | string;
  /** ISO 8601 duration, e.g. `PT1M30S`. */
  duration?: string;
  contentUrl?: string;
  embedUrl?: string;
}

export const videoObject = ({ uploadDate, ...rest }: VideoInput): Thing => node('VideoObject', { ...rest, uploadDate: iso(uploadDate) });

export interface SoftwareApplicationInput {
  name: string;
  operatingSystem?: string;
  /** e.g. `BusinessApplication`, `GameApplication`. */
  applicationCategory?: string;
  offer?: OfferInput;
  rating?: RatingInput;
}

export const softwareApplication = ({ offer, rating, ...rest }: SoftwareApplicationInput): Thing =>
  node('SoftwareApplication', { ...rest, offers: offer && nested(offerNode(offer)), aggregateRating: rating && nested(ratingNode(rating)) });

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
