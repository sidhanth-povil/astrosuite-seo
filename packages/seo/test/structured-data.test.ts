import { describe, expect, test } from 'vitest';
import { auditPages } from '../src/build/audit';
import { parsePage } from '../src/build/html';
import { checkStructuredData } from '../src/build/structured-data';
import { article, breadcrumbs, faqPage, localBusiness, organization, serializeJsonLd, website } from '../src/schema';

const ld = (json: string) => `<script type="application/ld+json">${json}</script>`;
const pageWith = (...blocks: string[]) => parsePage('/p/', `<html><head>${blocks.join('')}</head><body></body></html>`);
const check = (...data: unknown[]) => checkStructuredData(pageWith(...data.map((d) => ld(JSON.stringify(d)))));
const messages = (...data: unknown[]) => check(...data).map((i) => i.message);

describe('extraction', () => {
  test('collects every ld+json block and ignores other scripts', () => {
    const p = pageWith(ld('{"a":1}'), '<script>var x = 1</script>', '<script type="application/json">{}</script>', ld('[]'), '<script type=" Application/LD+JSON ">{"a":2}</script>');
    expect(p.jsonLd).toEqual(['{"a":1}', '[]', '{"a":2}']);
  });

  test('invalid JSON is an error', () => {
    const issues = checkStructuredData(pageWith(ld('{"@type": "Organization",}')));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ level: 'error', rule: 'structured-data-invalid', page: '/p/' });
    expect(issues[0]?.message).toMatch(/^JSON-LD block 1 is not valid JSON/);
  });

  test('a valid block next to an invalid one is still checked', () => {
    const issues = checkStructuredData(pageWith(ld('nope'), ld('{"@type":"Organization","name":"A"}')));
    expect(issues.map((i) => i.rule)).toEqual(['structured-data-invalid', 'structured-data-missing']);
    expect(issues[0]?.message).toMatch(/block 1/);
  });
});

describe('entity walking', () => {
  test('walks top-level arrays and @graph', () => {
    expect(messages([{ '@type': 'Organization', name: 'A' }], { '@graph': [{ '@type': 'Event', name: 'E', startDate: '2026-01-01' }] })).toEqual([
      'Organization is missing url',
      'Event is missing location',
    ]);
  });

  test('@type may be an array, a schema.org URL, and unknown types are ignored', () => {
    expect(messages({ '@type': ['Thing', 'Organization'], name: 'A' })).toEqual(['Organization is missing url']);
    expect(messages({ '@type': 'https://schema.org/Organization', url: 'https://a.test' })).toEqual(['Organization is missing name']);
    expect(messages({ '@type': ' Organization ', name: 'A' })).toEqual(['Organization is missing url']);
    expect(messages({ '@type': 'WebSite' }, { '@type': 'Recipe' }, { name: 'no type' }, 42, null)).toEqual([]);
  });

  test('non-string @type values are ignored without throwing', () => {
    const run = () => messages({ '@type': 5, name: 'X' }, { '@type': [null, { '@id': 'x' }, 7, 'Organization'], name: 'A' }, { '@type': { '@id': 'y' } }, { '@type': [['Organization']] });
    expect(run).not.toThrow();
    expect(run()).toEqual(['Organization is missing url']);
  });

  test('empty strings and empty arrays count as missing; every issue is a warning', () => {
    const issues = check({ '@type': 'Organization', name: '  ', url: [] });
    expect(issues.map((i) => [i.level, i.rule, i.message])).toEqual([
      ['warning', 'structured-data-missing', 'Organization is missing name'],
      ['warning', 'structured-data-missing', 'Organization is missing url'],
    ]);
  });
});

describe('LocalBusiness', () => {
  test.each(['LocalBusiness', 'EntertainmentBusiness', 'Restaurant', 'FastFoodRestaurant', 'HardwareStore', 'Dentist', 'Hotel'])('%s needs name and address', (type) => {
    expect(messages({ '@type': type })).toEqual([`${type} is missing name`, `${type} is missing address`]);
  });

  test('online-only businesses do not need an address', () => {
    expect(messages({ '@type': 'OnlineStore', name: 'A' }, { '@type': 'OnlineBusiness', name: 'B' })).toEqual([]);
  });
});

describe('Article', () => {
  test.each(['Article', 'BlogPosting', 'NewsArticle'])('%s needs a headline and should have image and datePublished', (type) => {
    expect(messages({ '@type': type })).toEqual([`${type} is missing headline`, `${type} is missing image (recommended)`, `${type} is missing datePublished (recommended)`]);
  });
});

describe('BreadcrumbList', () => {
  test('needs itemListElement', () => {
    expect(messages({ '@type': 'BreadcrumbList' })).toEqual(['BreadcrumbList is missing itemListElement']);
  });

  test('each item needs position and name, and an item URL except the last', () => {
    const list = { '@type': 'BreadcrumbList', itemListElement: [{ name: 'Home' }, { position: 2, item: 'https://a.test/b/' }, { position: 3, name: 'Here' }] };
    expect(messages(list)).toEqual([
      'BreadcrumbList item 1 is missing position',
      'BreadcrumbList item 1 is missing item (URL)',
      'BreadcrumbList item 2 is missing name',
    ]);
  });

  test('a blank item URL counts as missing', () => {
    const list = { '@type': 'BreadcrumbList', itemListElement: [{ position: 1, name: 'Home', item: '' }, { position: 2, name: 'Mid', item: '  ' }, { position: 3, name: 'Here' }] };
    expect(messages(list)).toEqual(['BreadcrumbList item 1 is missing item (URL)', 'BreadcrumbList item 2 is missing item (URL)']);
  });

  test('accepts the name and URL on a nested item object', () => {
    const list = { '@type': 'BreadcrumbList', itemListElement: [
      { position: 1, item: { '@id': 'https://a.test/', name: 'Home' } },
      { position: 2, item: { url: 'https://a.test/b/', name: 'Section' } },
      { position: 3, name: 'Here' },
    ] };
    expect(messages(list)).toEqual([]);
  });
});

describe('FAQPage', () => {
  test('needs mainEntity', () => {
    expect(messages({ '@type': 'FAQPage' })).toEqual(['FAQPage is missing mainEntity']);
  });

  test('each Question needs name and acceptedAnswer.text', () => {
    const faq = { '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', acceptedAnswer: { text: 'Yes' } }, { '@type': 'Question', name: 'Q?', acceptedAnswer: {} }, { name: 'Q?' }] };
    expect(messages(faq)).toEqual(['FAQPage question 1 is missing name', 'FAQPage question 2 is missing acceptedAnswer.text', 'FAQPage question 3 is missing acceptedAnswer.text']);
  });

  test('a single Question object is accepted', () => {
    expect(messages({ '@type': 'FAQPage', mainEntity: { '@type': 'Question', name: 'Q?', acceptedAnswer: { '@type': 'Answer', text: 'A' } } })).toEqual([]);
  });
});

describe('unknown types', () => {
  test.each(['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'https://schema.org/constructor'])(
    '@type %s is ignored, not looked up on Object.prototype',
    (type) => {
      expect(check({ '@type': type, name: 'X' })).toEqual([]);
    },
  );
});

describe('Product and Event', () => {
  test('Product needs a name and one of offers, review or aggregateRating', () => {
    expect(messages({ '@type': 'Product' })).toEqual(['Product is missing name', 'Product is missing offers, review or aggregateRating']);
  });

  test.each(['offers', 'review', 'aggregateRating'])('Product with a name and only %s passes', (prop) => {
    expect(messages({ '@type': 'Product', name: 'P', [prop]: { '@type': 'Thing' } })).toEqual([]);
  });

  test('Event needs name, startDate and location', () => {
    expect(messages({ '@type': 'Event' })).toEqual(['Event is missing name', 'Event is missing startDate', 'Event is missing location']);
  });
});

describe('audit wiring', () => {
  const html = (robots: string) =>
    `<html lang="en"><head><title>T</title><meta name="description" content="A perfectly reasonable description for this page here, long enough."><meta name="robots" content="${robots}">${ld('{')}</head><body><h1>H</h1></body></html>`;

  test('runs on indexable pages only', () => {
    const rules = (robots: string) => auditPages([parsePage('/', html(robots))], { minWords: false }).map((i) => i.rule);
    expect(rules('index')).toContain('structured-data-invalid');
    expect(rules('noindex')).not.toContain('structured-data-invalid');
  });
});

describe('schema.ts builders', () => {
  test('produce structured data that passes every check', () => {
    const graph = serializeJsonLd([
      organization({ name: 'Sway', url: 'https://sway.test' }),
      website({ name: 'Sway', url: 'https://sway.test' }),
      localBusiness({ name: 'Sway', address: { street: '1 Main St', city: 'Chicago' } }),
      localBusiness({ name: 'Sway', type: 'EntertainmentBusiness', address: { city: 'Chicago' } }),
      article({ headline: 'H', image: 'https://sway.test/a.png', datePublished: new Date('2026-01-01') }),
      breadcrumbs([{ name: 'Home', url: 'https://sway.test/' }, { name: 'Blog', url: 'https://sway.test/blog/' }]),
      faqPage([{ question: 'Q?', answer: '</script> A' }]),
    ]);
    const single = serializeJsonLd(organization({ name: 'Sway', url: 'https://sway.test' }));
    expect(checkStructuredData(pageWith(ld(graph), ld(single)))).toEqual([]);
  });
});
