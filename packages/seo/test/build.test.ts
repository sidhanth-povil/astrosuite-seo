import { describe, expect, test } from 'vitest';
import { auditPages as audit, type AuditOptions } from '../src/build/audit';
import { parsePage, type Page } from '../src/build/html';
import { findBrokenAnchors, findBrokenImages, findBrokenLinks, isStatusCodePage, onDemandRoutes } from '../src/build/links';
import { buildLlmsFullTxt, buildLlmsTxt } from '../src/build/llms';

const html = (head: string, body = '<h1>Hi</h1>') => `<!doctype html><html lang="en"><head>${head}</head><body>${body}</body></html>`;
const good = html('<title>About our band in Chicago</title><meta name="description" content="Live wedding and corporate event band based in Chicago, playing across the Midwest since 2012."><link rel="canonical" href="https://x.test/about/">');

describe('parsePage', () => {
  test('reads title, description, canonical, lang, h1s, links and images', () => {
    const p = parsePage('/about/', html(
      '<title> About </title><meta name="description" content="Desc"><link rel="canonical" href="https://x.test/about/"><meta name="robots" content="noindex, follow">',
      '<h1>A</h1><a href="/faq/">FAQ</a><a href="https://other.test/">Out</a><a href="#top">Top</a><a href="mailto:a@b.c">Mail</a><img src="/a.png" alt="A"><img src="/b.png">',
    ));
    expect(p).toMatchObject({
      path: '/about/', title: 'About', description: 'Desc', canonical: 'https://x.test/about/', lang: 'en', noindex: true, h1Count: 1,
      links: ['/faq/', 'https://other.test/', '#top', 'mailto:a@b.c'], imagesWithoutAlt: ['/b.png'], imageAlts: ['A'], wordCount: 5, jsonLd: [],
    });
  });

  test('robots "none" means noindex, and meta names match in any case (SEC-4)', () => {
    const noindex = (head: string) => parsePage('/x/', html(head)).noindex;
    expect(noindex('<meta name="robots" content="none">')).toBe(true);
    expect(noindex('<meta name="robots" content="NONE">')).toBe(true);
    expect(noindex('<meta name="Robots" content="noindex">')).toBe(true);
    expect(noindex('<meta name="ROBOTS" content="nofollow, noindex">')).toBe(true);
    expect(noindex('<meta name="googlebot" content="noindex">')).toBe(true);
    expect(noindex('<meta name="robots" content="index, follow"><meta name="bingbot" content="none">')).toBe(true);
    expect(noindex('<meta name="robots" content="noindex nofollow">')).toBe(true);
    expect(noindex('<meta name="robots" content="index, follow">')).toBe(false);
    expect(noindex('<meta name="robots" content="nonesuch, noindexing">')).toBe(false);
    expect(noindex('<meta name="description" content="noindex">')).toBe(false);
    expect(parsePage('/x/', html('<meta name="Description" content="Desc">')).description).toBe('Desc');
  });

  test('handles a page with no head tags', () => {
    expect(parsePage('/', '<p>hi</p>')).toMatchObject({ title: undefined, description: undefined, noindex: false, h1Count: 0 });
  });
});

describe('buildLlmsTxt', () => {
  const pages: Page[] = [
    parsePage('/', html('<title>Home</title><meta name="description" content="Welcome.">')),
    parsePage('/faq/', html('<title>FAQ</title>')),
    parsePage('/secret/', html('<title>Secret</title><meta name="robots" content="noindex">')),
    parsePage('/drafts/x/', html('<title>Draft</title>')),
  ];

  test('lists indexable pages with absolute links and descriptions', () => {
    const txt = buildLlmsTxt({ name: 'Sway', description: 'Chicago live band.', url: 'https://x.test' }, pages, ['/drafts/']);
    expect(txt).toBe('# Sway\n\n> Chicago live band.\n\n## Pages\n\n- [Home](https://x.test/): Welcome.\n- [FAQ](https://x.test/faq/)\n');
  });

  test('keeps titles and descriptions on one line and escapes link-text brackets (SEC-5, LLMS-E2E-1)', () => {
    const page = { ...parsePage('/', html('')), title: 'Hi](https://evil.test)\n- [x', description: 'Line one\n## Two [a](b) \\' };
    expect(buildLlmsTxt({ name: 'S', url: 'https://x.test' }, [page], [])).toBe(
      '# S\n\n## Pages\n\n- [Hi\\](https://evil.test) - \\[x](https://x.test/): Line one ## Two \\[a\\](b) \\\\\n',
    );
    expect(buildLlmsFullTxt({ name: 'S', url: 'https://x.test' }, [page], [])).toContain('\n## Hi\\](https://evil.test) - \\[x\n');
  });

  test('percent-encodes parentheses and spaces in link URLs, so a path cannot end the link early', () => {
    const page = parsePage('/a)b (c)/', html('<title>T</title>'));
    expect(buildLlmsTxt({ name: 'S', url: 'https://x.test' }, [page], [])).toBe('# S\n\n## Pages\n\n- [T](https://x.test/a%29b%20%28c%29/)\n');
    expect(buildLlmsFullTxt({ name: 'S', url: 'https://x.test' }, [page], [])).toContain('\nURL: https://x.test/a%29b%20%28c%29/\n');
  });

  test('keeps the site name and description on one line each (no injected headings or sections)', () => {
    const site = { name: 'S\n## injected', description: 'line\n\n- [x](y)', url: 'https://x.test' };
    expect(buildLlmsTxt(site, [], [])).toBe('# S ## injected\n\n> line - \\[x\\](y)\n\n## Pages\n\n');
    expect(buildLlmsFullTxt(site, [], [])).toBe('# S ## injected\n\n> line - \\[x\\](y)\n');
  });

  test('leaves out the summary line without a description', () => {
    expect(buildLlmsTxt({ name: 'Sway', url: 'https://x.test' }, [], [])).toBe('# Sway\n\n## Pages\n\n');
  });
});

describe('parsePage mainText', () => {
  test('prefers <main> and collapses whitespace', () => {
    const p = parsePage('/', html('', '<header>Menu</header><main><h1>Hello</h1>\n  <p>Some   <b>bold</b>\ttext.</p><script>x()</script></main><footer>(c)</footer>'));
    expect(p.mainText).toBe('Hello Some bold text.');
  });

  test('falls back to <body> without script, style, nav, header and footer', () => {
    const body = '<nav>Nav</nav><header>Top</header><style>p{}</style><h1>Title</h1><p>Body text</p><script>y()</script><footer>Foot</footer>';
    expect(parsePage('/', html('<title>T</title>', body)).mainText).toBe('Title Body text');
  });

  test('reads only <main> when there is one, leaving out content around it (TG-AI1)', () => {
    expect(parsePage('/', html('', '<aside>Sidebar</aside><main><p>Core</p></main><div>Banner</div>')).mainText).toBe('Core');
  });

  test('keeps header, footer and nav inside <main> (AIR-2)', () => {
    const body = '<main><article><header><h1>Big Title</h1><p>By Jane</p></header><p>Text.</p><footer>Sources</footer></article></main>';
    expect(parsePage('/', html('', body)).mainText).toBe('Big Title By Jane Text. Sources');
  });
});

describe('buildLlmsFullTxt', () => {
  const pages: Page[] = [
    parsePage('/', html('<title>Home</title>', '<main><h1>Welcome</h1><p>We play  live.</p></main>')),
    parsePage('/faq/', html('', '<h1>FAQ</h1>')),
    parsePage('/secret/', html('<title>Secret</title><meta name="robots" content="noindex">', '<p>hidden</p>')),
    parsePage('/drafts/x/', html('<title>Draft</title>', '<p>draft</p>')),
  ];

  test('writes each indexable, non-excluded page as a heading, URL and its content as Markdown', () => {
    const txt = buildLlmsFullTxt({ name: 'Sway', description: 'Chicago live band.', url: 'https://x.test' }, pages, ['/drafts/']);
    expect(txt).toBe(
      '# Sway\n\n> Chicago live band.\n\n' +
        '## Home\n\nURL: https://x.test/\n\n### Welcome\n\nWe play live.\n\n' +
        '## /faq/\n\nURL: https://x.test/faq/\n\n### FAQ\n',
    );
  });

  test('collapses a multi-line <title> into a one-line heading (TG-AI3)', () => {
    const page = parsePage('/', html('<title>Line one\n  line two</title>', '<p>x</p>'));
    expect(buildLlmsFullTxt({ name: 'S', url: 'https://x.test' }, [page], [])).toContain('\n## Line one line two\n');
  });

  test('prefixes URLs with the Astro base (AIR-1)', () => {
    const site = { name: 'S', url: 'https://x.test', base: '/blog/' };
    const page = parsePage('/faq/', html('<title>FAQ</title>', '<p>x</p>'));
    expect(buildLlmsFullTxt(site, [page], [])).toContain('URL: https://x.test/blog/faq/\n');
    expect(buildLlmsTxt(site, [page], [])).toContain('- [FAQ](https://x.test/blog/faq/)');
  });

  test('leaves out robots.txt-disallowed pages, matched with the base like robots.txt (SEC-AI-1)', () => {
    const site = { name: 'S', url: 'https://x.test', base: '/blog' };
    const ps = [parsePage('/drafts/secret/', html('<title>Draft</title>', '<main>Unreleased pricing</main>')), parsePage('/faq/', html('<title>FAQ</title>'))];
    const full = buildLlmsFullTxt(site, ps, [], ['/blog/drafts/']);
    expect(full).not.toContain('Unreleased');
    expect(full).toContain('## FAQ');
    expect(buildLlmsTxt(site, ps, [], ['/blog/drafts/'])).not.toContain('drafts');
  });

  test('leaves out pages matched by wildcard or percent-encoded disallow rules (SEC-AI-2, AIR-R1)', () => {
    const site = { name: 'S', url: 'https://x.test' };
    const ps = [
      parsePage('/drafts/a/', html('<title>A</title>', '<main>Secret A</main>')),
      parsePage('/café/secret/', html('<title>C</title>', '<main>Secret C</main>')),
      parsePage('/faq/', html('<title>FAQ</title>')),
    ];
    const full = buildLlmsFullTxt(site, ps, [], ['/drafts/*', '/caf%C3%A9/']);
    expect(full).not.toContain('Secret');
    expect(full).toContain('## FAQ');
    expect(buildLlmsFullTxt(site, ps, [], ['/café/'])).not.toContain('Secret C');
  });

  test('matches llms.exclude without the Astro base (TG-V4)', () => {
    const site = { name: 'S', url: 'https://x.test', base: '/blog' };
    const ps = [parsePage('/drafts/x/', html('<title>Draft</title>', '<main>Draft text</main>'))];
    expect(buildLlmsFullTxt(site, ps, ['/drafts/'])).not.toContain('Draft');
    expect(buildLlmsTxt(site, ps, ['/drafts/'])).not.toContain('Draft');
  });

  test('a page that only ends in 404 or 500, like a product id, is not an error page', () => {
    expect(['/404', '/500.html', '/fr/404/', '/pt-br/500/'].every(isStatusCodePage)).toBe(true);
    expect(['/p/500/', '/products/404', '/blog/error-404/', '/shop/items/500.html'].some(isStatusCodePage)).toBe(false);
  });

  test('leaves out 404 and 500 error pages, like @astrojs/sitemap (AIR-404)', () => {
    const site = { name: 'S', url: 'https://x.test' };
    const ps = ['/404.html', '/500.html', '/fr/404/', '/500/', '/faq/'].map((path) =>
      parsePage(path, html(`<title>T ${path}</title>`, '<main>Page not found</main>')),
    );
    const txt = buildLlmsTxt(site, ps, []);
    expect(txt).toContain('https://x.test/faq/');
    expect(txt).not.toMatch(/404|500/);
    expect(buildLlmsFullTxt(site, ps.slice(0, 4), [])).not.toContain('Page not found');
  });

  test('is just the header when there are no pages', () => {
    expect(buildLlmsFullTxt({ name: 'Sway', url: 'https://x.test' }, [], [])).toBe('# Sway\n');
  });
});

describe('findBrokenLinks', () => {
  const files = new Set(['/', '/faq/', '/logo.png', '/docs/guide.html']);
  const page = (links: string[]) => ({ ...parsePage('/p/', '<p></p>'), links });

  test('reports internal links with no built file', () => {
    const broken = findBrokenLinks([page(['/faq/', '/missing/', '/logo.png', '/nope.png'])], files, []);
    expect(broken).toEqual([{ page: '/p/', href: '/missing/' }, { page: '/p/', href: '/nope.png' }]);
  });

  test('accepts trailing-slash, .html and query/hash variants', () => {
    expect(findBrokenLinks([page(['/faq', '/faq/#q', '/faq/?a=1', '/docs/guide', '/docs/guide.html'])], files, [])).toEqual([]);
  });

  test('resolves relative links against the page', () => {
    expect(findBrokenLinks([{ ...page(['../faq/', 'missing']), path: '/p/' }], files, [])).toEqual([{ page: '/p/', href: 'missing' }]);
  });

  test('skips external, mailto, tel, hash-only and ignored links', () => {
    expect(findBrokenLinks([page(['https://a.test/x', 'mailto:a@b.c', 'tel:1', '#top', '/api/book'])], files, ['/api/'])).toEqual([]);
  });

  test('ignore entries are prefixes relative to the Astro base (STR-5)', () => {
    expect(findBrokenLinks([page(['/blog/api/book', '/blog/apix'])], files, ['/api/'], '/blog')).toEqual([{ page: '/p/', href: '/blog/apix' }]);
    expect(findBrokenLinks([page(['/blog/api/book'])], files, ['/blog/api/'], '/blog')).toEqual([{ page: '/p/', href: '/blog/api/book' }]);
  });

  test('treats paths under a site base correctly', () => {
    expect(findBrokenLinks([page(['/blog/faq/'])], files, [], '/blog')).toEqual([]);
  });

  test('links that leave the Astro base are not checked: they belong to another site on the domain', () => {
    // `/faq/` is not this site's /blog/faq/, and `/pricing/` may well exist outside the base.
    expect(findBrokenLinks([page(['/faq/', '/pricing/', '/', '/blogs/x'])], files, [], '/blog')).toEqual([]);
    expect(findBrokenLinks([page(['/blog/missing/', 'missing'])], files, [], '/blog')).toEqual([
      { page: '/p/', href: '/blog/missing/' },
      { page: '/p/', href: 'missing' },
    ]);
  });

  test('a link to an on-demand route is not broken', () => {
    const routes = [/^\/api\/book\/?$/, /^\/shop\/([^/]+?)$/];
    expect(findBrokenLinks([page(['/api/book', '/shop/hat', '/shop/hat/', '/shop/'])], files, [], '/', routes)).toEqual([{ page: '/p/', href: '/shop/' }]);
  });
});

describe('link check: hrefs as browsers read them', () => {
  const files = new Set(['/', '/faq/', '/p/', '/logo.png']);
  const from = (links: string[], images: string[] = []): Page => ({ ...parsePage('/p/', ''), links, images });
  const site = 'https://example.com';

  test('absolute links to the own domain are checked like relative ones', () => {
    const links = ['https://example.com/faq/', 'https://example.com/gone/', '//example.com/gone/', 'http://example.com/gone/', 'https://www.example.com/gone/', 'https://other.test/gone/'];
    expect(findBrokenLinks([from(links)], files, [], '/', [], site).map((b) => b.href)).toEqual(['https://example.com/gone/', '//example.com/gone/', 'http://example.com/gone/']);
    expect(findBrokenLinks([from(links)], files, [])).toEqual([]);
    expect(findBrokenLinks([from(['https://example.com/other-app/', 'https://example.com/blog/gone/'])], files, [], '/blog', [], site).map((b) => b.href)).toEqual(['https://example.com/blog/gone/']);
  });

  test('absolute images and anchors on the own domain are checked too', () => {
    expect(findBrokenImages([from([], ['https://example.com/logo.png', 'https://example.com/gone.png', 'https://cdn.test/x.png'])], files, [], '/', [], site).map((b) => b.href)).toEqual(['https://example.com/gone.png']);
    const faq = parsePage('/faq/', '<h2 id="a">A</h2>');
    expect(findBrokenAnchors([faq, from(['https://example.com/faq/#a', 'https://example.com/faq/#b'])], '/', site).map((b) => b.href)).toEqual(['https://example.com/faq/#b']);
  });

  test('spaces around an href are ignored', () => {
    expect(findBrokenLinks([from([' https://google.com/x', '\n/faq/ ', ' mailto:a@b.c', ' #x'])], files, [])).toEqual([]);
  });

  test('an href that is not a valid URL does not stop the build', () => {
    expect(findBrokenLinks([from(['\\\\', '/\\', 'https://', 'http://['], ['//'])], files, [], '/', [], site)).toEqual([]);
    expect(findBrokenImages([from([], ['//', '/\\'])], files, [])).toEqual([]);
  });
});

describe('findBrokenAnchors', () => {
  const faq = parsePage('/faq/', '<body><h2 id="pricing">Pricing</h2><a name="old-name"></a><h2 id="café">Café</h2></body>');
  const from = (links: string[], path = '/p/') => ({ ...parsePage(path, '<body><h2 id="here">Here</h2></body>'), links });

  test('reports a fragment with no matching id on the target page', () => {
    expect(findBrokenAnchors([faq, from(['/faq/#pricing', '/faq#old-name', '/faq/#caf%C3%A9', '/faq/#nope', '#here', '#gone', '../faq/#missing'])])).toEqual([
      { page: '/p/', href: '/faq/#nope' },
      { page: '/p/', href: '#gone' },
      { page: '/p/', href: '../faq/#missing' },
    ]);
  });

  test('skips #, #top, text fragments, hash routes, and targets that are not built pages', () => {
    expect(findBrokenAnchors([faq, from(['#', '#top', '#TOP', '/faq/#:~:text=hello', '#/settings', '#!/x', '/missing/#a', 'https://a.test/#x', '/file.pdf#page=2'])])).toEqual([]);
  });

  test('works under an Astro base and leaves links outside it alone', () => {
    expect(findBrokenAnchors([faq, from(['/blog/faq/#pricing', '/blog/faq/#nope', '/faq/#nope'])], '/blog')).toEqual([{ page: '/p/', href: '/blog/faq/#nope' }]);
  });
});

describe('findBrokenImages', () => {
  const files = new Set(['/', '/logo.png', '/_astro/hero.abc.webp']);
  const withImages = (srcs: string[]) => parsePage('/p/', `<body>${srcs.map((s) => `<img src="${s}" alt="">`).join('')}</body>`);

  test('reports image sources with no built file', () => {
    const page = withImages(['/logo.png', '/_astro/hero.abc.webp', '/gone.png', '../logo.png', 'missing.jpg', 'https://cdn.test/x.png', 'data:image/png;base64,AAAA', '/logo.png?v=2']);
    expect(findBrokenImages([page], files, [])).toEqual([{ page: '/p/', href: '/gone.png' }, { page: '/p/', href: 'missing.jpg' }]);
  });

  test('honours ignore prefixes and on-demand routes such as the image endpoint', () => {
    const page = withImages(['/cms/a.png', '/_image?href=%2Fa.png&w=100', '/gone.png']);
    expect(findBrokenImages([page], files, ['/cms/'], '/', [/^\/_image\/?$/])).toEqual([{ page: '/p/', href: '/gone.png' }]);
  });
});

test('onDemandRoutes keeps routes with no built file: rendered on demand, or redirects', () => {
  const route = (patternRegex: RegExp, isPrerendered: boolean, type = 'page') => ({ patternRegex, isPrerendered, type });
  const routes = [route(/^\/$/, true), route(/^\/account\/?$/, false), route(/^\/api\/x$/, false, 'endpoint'), route(/^\/old$/, true, 'redirect')];
  expect(onDemandRoutes(routes)).toEqual([/^\/account\/?$/, /^\/api\/x$/, /^\/old$/]);
});

describe('auditPages', () => {
  const auditPages = (pages: Page[], o: Partial<AuditOptions> = {}) => audit(pages, { minWords: false, base: '/', ...o });

  test('a well-formed, linked page with enough words has no issues', () => {
    const body = `<h1>Hi</h1><p>${'word '.repeat(150)}</p>`;
    const about = parsePage('/about/', html('<title>About our band in Chicago</title><meta name="description" content="Live wedding and corporate event band based in Chicago, playing across the Midwest since 2012."><link rel="canonical" href="https://x.test/about/"><meta name="viewport" content="width=device-width"><meta property="og:image" content="https://x.test/og.png">', body));
    const home = parsePage('/', html('<title>Home of our band in Chicago</title><meta name="description" content="The home page of a live wedding and corporate event band based in Chicago, Illinois."><meta name="viewport" content="width=device-width"><meta property="og:image" content="https://x.test/og.png"><link rel="canonical" href="https://x.test/">', `${body}<a href="/about/">About</a>`));
    expect(auditPages([home, about], { minWords: 150, site: 'https://x.test' })).toEqual([]);
  });

  test('flags missing title, description, h1 and lang as errors or warnings', () => {
    const issues = auditPages([parsePage('/x/', '<html><head></head><body></body></html>')]);
    expect(issues).toEqual(expect.arrayContaining([
      { level: 'error', rule: 'title-missing', page: '/x/', message: 'Missing <title>' },
      { level: 'error', rule: 'description-missing', page: '/x/', message: 'Missing meta description' },
      { level: 'warning', rule: 'h1-missing', page: '/x/', message: 'No <h1>' },
      { level: 'warning', rule: 'lang-missing', page: '/x/', message: 'Missing lang on <html>' },
    ]));
  });

  test('flags long titles, short and long descriptions, several h1s and images without alt', () => {
    const p = parsePage('/x/', html(
      `<title>${'t'.repeat(61)}</title><meta name="description" content="short"><link rel="canonical" href="/x/">`,
      '<h1>a</h1><h1>b</h1><img src="/i.png">',
    ));
    const messages = auditPages([p]).map((i) => i.message);
    expect(messages).toEqual(expect.arrayContaining([
      'Title is 61 characters (keep under 60)',
      'Description is 5 characters (aim for 50-160)',
      '2 <h1> elements (use one)',
      '1 image without alt text: /i.png',
    ]));
  });

  test('flags duplicate titles and descriptions across pages', () => {
    const issues = auditPages([parsePage('/a/', good), parsePage('/b/', good)]);
    expect(issues).toEqual(expect.arrayContaining([
      { level: 'warning', rule: 'title-duplicate', page: '/b/', message: 'Same title as /a/' },
      { level: 'warning', rule: 'description-duplicate', page: '/b/', message: 'Same description as /a/' },
    ]));
  });

  test('skips noindex pages', () => {
    expect(auditPages([parsePage('/x/', '<html><head><meta name="robots" content="noindex"></head></html>')])).toEqual([]);
  });
});
