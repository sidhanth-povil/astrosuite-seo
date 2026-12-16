import { describe, expect, test } from 'vitest';
import { article, breadcrumbs, event, faqPage, localBusiness, organization, person, product, serializeJsonLd, softwareApplication, videoObject, website } from '../src/schema';
import { checkStructuredData } from '../src/build/structured-data';
import { parsePage } from '../src/build/html';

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

  test('product nests brand, offer and rating', () => {
    expect(product({ name: 'Hat', sku: 'H1', brand: 'Sway', offer: { price: 19.5, currency: 'USD', availability: 'InStock', url: 'https://sway.test/hat' }, rating: { value: 4.5, count: 12 } })).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: 'Hat',
      sku: 'H1',
      brand: { '@type': 'Brand', name: 'Sway' },
      offers: { '@type': 'Offer', price: 19.5, priceCurrency: 'USD', availability: 'https://schema.org/InStock', url: 'https://sway.test/hat' },
      aggregateRating: { '@type': 'AggregateRating', ratingValue: 4.5, reviewCount: 12 },
    });
  });

  test('event takes a place or an online URL as its location', () => {
    const gig = event({ name: 'Gig', startDate: new Date('2027-01-02T20:00:00Z'), location: { name: 'The Hall', address: { city: 'Chicago', country: 'US' } } });
    expect(gig).toMatchObject({ '@type': 'Event', startDate: '2027-01-02T20:00:00.000Z', location: { '@type': 'Place', name: 'The Hall', address: { '@type': 'PostalAddress', addressLocality: 'Chicago' } } });
    expect(event({ name: 'Stream', startDate: '2027-01-02', location: 'https://sway.test/live' })).toMatchObject({
      location: { '@type': 'VirtualLocation', url: 'https://sway.test/live' },
      eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode',
    });
  });

  test('person, videoObject and softwareApplication', () => {
    expect(person({ name: 'Ana', url: 'https://ana.test', jobTitle: 'Singer' })).toMatchObject({ '@type': 'Person', name: 'Ana', jobTitle: 'Singer' });
    expect(videoObject({ name: 'Live', description: 'A set.', thumbnailUrl: 'https://sway.test/t.jpg', uploadDate: new Date('2026-05-01T00:00:00Z') })).toMatchObject({ '@type': 'VideoObject', uploadDate: '2026-05-01T00:00:00.000Z' });
    expect(softwareApplication({ name: 'App', operatingSystem: 'Web', applicationCategory: 'BusinessApplication', offer: { price: 0, currency: 'USD' } })).toMatchObject({
      '@type': 'SoftwareApplication',
      offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
    });
  });

  test('article authors can carry a URL', () => {
    expect(article({ headline: 'H', authors: ['Ana', { name: 'Ben', url: 'https://ben.test' }] }).author).toEqual([
      { '@type': 'Person', name: 'Ana' },
      { '@type': 'Person', name: 'Ben', url: 'https://ben.test' },
    ]);
  });

  test('the new builders pass the structured data checks', () => {
    const blocks = [
      product({ name: 'Hat', offer: { price: 1, currency: 'USD' } }),
      event({ name: 'Gig', startDate: '2027-01-02', location: 'https://sway.test/live' }),
    ].map((thing) => `<script type="application/ld+json">${serializeJsonLd(thing)}</script>`);
    expect(checkStructuredData(parsePage('/', `<html><head>${blocks.join('')}</head><body></body></html>`))).toEqual([]);
  });
});
