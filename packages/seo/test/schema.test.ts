import { describe, expect, test } from 'vitest';
import { article, breadcrumbs, faqPage, localBusiness, organization, serializeJsonLd, website } from '../src/schema';

describe('schema helpers', () => {
  test('organization', () => {
    expect(organization({ name: 'Sway', url: 'https://sway.test', logo: 'https://sway.test/logo.png', sameAs: ['https://x.com/sway'] })).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'Sway',
      url: 'https://sway.test',
      logo: 'https://sway.test/logo.png',
      sameAs: ['https://x.com/sway'],
    });
  });

  test('website', () => {
    expect(website({ name: 'Sway', url: 'https://sway.test' })).toMatchObject({ '@type': 'WebSite', name: 'Sway' });
  });

  test('localBusiness nests the address as a PostalAddress', () => {
    const lb = localBusiness({
      name: 'Sway',
      url: 'https://sway.test',
      telephone: '+1 312 566 7464',
      address: { street: '1 Main St', city: 'Chicago', region: 'IL', postalCode: '60601', country: 'US' },
    });
    expect(lb['@type']).toBe('LocalBusiness');
    expect(lb.address).toEqual({
      '@type': 'PostalAddress',
      streetAddress: '1 Main St',
      addressLocality: 'Chicago',
      addressRegion: 'IL',
      postalCode: '60601',
      addressCountry: 'US',
    });
  });

  test('localBusiness accepts a more specific type', () => {
    expect(localBusiness({ name: 'Sway', type: 'EntertainmentBusiness' })['@type']).toBe('EntertainmentBusiness');
  });

  test('faqPage turns question/answer pairs into mainEntity', () => {
    expect(faqPage([{ question: 'Do you travel?', answer: 'Yes.' }])).toEqual({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [{ '@type': 'Question', name: 'Do you travel?', acceptedAnswer: { '@type': 'Answer', text: 'Yes.' } }],
    });
  });

  test('article formats dates as ISO strings and authors as Person', () => {
    const a = article({ headline: 'Hi', datePublished: new Date('2026-01-02T00:00:00Z'), authors: ['Ana'] });
    expect(a).toMatchObject({ '@type': 'Article', headline: 'Hi', datePublished: '2026-01-02T00:00:00.000Z', author: [{ '@type': 'Person', name: 'Ana' }] });
  });

  test('breadcrumbs numbers the items from 1', () => {
    const b = breadcrumbs([{ name: 'Home', url: 'https://sway.test/' }, { name: 'FAQ', url: 'https://sway.test/faq/' }]);
    expect(b.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://sway.test/' },
      { '@type': 'ListItem', position: 2, name: 'FAQ', item: 'https://sway.test/faq/' },
    ]);
  });

  test('helpers drop undefined fields', () => {
    expect(Object.keys(organization({ name: 'Sway' }))).toEqual(['@context', '@type', 'name']);
  });
});

describe('serializeJsonLd', () => {
  test('cannot close the script tag from inside the data', () => {
    const out = serializeJsonLd(faqPage([{ question: '</script><script>alert(1)</script>', answer: 'x' }]));
    expect(out).not.toContain('</script>');
    expect(out).not.toContain('<');
    expect(JSON.parse(out).mainEntity[0].name).toBe('</script><script>alert(1)</script>');
  });

  test('escapes line separators that break some parsers', () => {
    expect(serializeJsonLd({ text: 'a b c' })).toBe('{"text":"a\\u2028b\\u2029c"}');
  });

  test('wraps several entities in a @graph', () => {
    const out = JSON.parse(serializeJsonLd([organization({ name: 'A' }), website({ name: 'A' })]));
    expect(out['@context']).toBe('https://schema.org');
    expect(out['@graph']).toHaveLength(2);
    expect(out['@graph'][0]['@context']).toBeUndefined();
  });
});
