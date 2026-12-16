import { describe, expect, test } from 'vitest';
import { resolveConfig } from '../src/config';
import { buildHead } from '../src/head';

const config = resolveConfig(
  { site: { name: 'Sway', description: 'Chicago live band.', image: '/og.jpg', twitter: '@sway' } },
  { site: 'https://sway.test' },
  {},
);
const page = new URL('https://sway.test/about/?ref=ad');

describe('buildHead', () => {
  test('uses the title template and site defaults', () => {
    const head = buildHead({ title: 'About' }, config, page);
    expect(head.title).toBe('About | Sway');
    expect(head.meta).toEqual(expect.arrayContaining([
      { name: 'description', content: 'Chicago live band.' },
      { property: 'og:title', content: 'About' },
      { property: 'og:type', content: 'website' },
      { property: 'og:url', content: 'https://sway.test/about/' },
      { property: 'og:image', content: 'https://sway.test/og.jpg' },
      { property: 'og:site_name', content: 'Sway' },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:site', content: '@sway' },
    ]));
    expect(head.links).toEqual([{ rel: 'canonical', href: 'https://sway.test/about/' }]);
  });

  test('uses the site name alone when there is no page title', () => {
    expect(buildHead({}, config, page).title).toBe('Sway');
  });

  test('page props override the defaults', () => {
    const head = buildHead({ title: 'FAQ', description: 'Answers.', image: 'https://cdn.test/x.png', imageAlt: 'Band', canonical: '/faq/' }, config, page);
    expect(head.meta).toEqual(expect.arrayContaining([
      { name: 'description', content: 'Answers.' },
      { property: 'og:image', content: 'https://cdn.test/x.png' },
      { property: 'og:image:alt', content: 'Band' },
    ]));
    expect(head.links).toEqual([{ rel: 'canonical', href: 'https://sway.test/faq/' }]);
  });

  test('canonical false leaves the link out', () => {
    expect(buildHead({ canonical: false }, config, page).links).toEqual([]);
  });

  test('noindex comes from the page prop or a preview build', () => {
    expect(buildHead({ noindex: true }, config, page).meta).toContainEqual({ name: 'robots', content: 'noindex, nofollow' });
    const preview = { ...config, indexable: false };
    expect(buildHead({}, preview, page).meta).toContainEqual({ name: 'robots', content: 'noindex, nofollow' });
    expect(buildHead({}, config, page).meta.find((m) => 'name' in m && m.name === 'robots')).toBeUndefined();
  });

  test('article pages get article tags', () => {
    const head = buildHead({ type: 'article', article: { publishedTime: new Date('2026-01-02T00:00:00Z'), authors: ['Ana'], tags: ['music'] } }, config, page);
    expect(head.meta).toEqual(expect.arrayContaining([
      { property: 'og:type', content: 'article' },
      { property: 'article:published_time', content: '2026-01-02T00:00:00.000Z' },
      { property: 'article:author', content: 'Ana' },
      { property: 'article:tag', content: 'music' },
    ]));
  });

  test('without an image the card is a plain summary', () => {
    const bare = resolveConfig({ site: { name: 'Sway' } }, { site: 'https://sway.test' }, {});
    expect(buildHead({}, bare, page).meta).toContainEqual({ name: 'twitter:card', content: 'summary' });
  });

  test('a title with $ patterns is inserted as written', () => {
    expect(buildHead({ title: 'Save $& more $1' }, config, page).title).toBe('Save $& more $1 | Sway');
  });

  test('og:locale is written as language_TERRITORY, and left out without a territory', () => {
    const withLocale = (locale: string) => buildHead({}, resolveConfig({ site: { name: 'S', locale } }, { site: 'https://sway.test' }, {}), page).meta;
    expect(withLocale('en-US')).toContainEqual({ property: 'og:locale', content: 'en_US' });
    expect(withLocale('pt_br')).toContainEqual({ property: 'og:locale', content: 'pt_BR' });
    expect(withLocale('en').find((m) => 'property' in m && m.property === 'og:locale')).toBeUndefined();
  });
});
