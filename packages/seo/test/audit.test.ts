import { describe, expect, test } from 'vitest';
import { auditPages, type AuditOptions } from '../src/build/audit';
import { parsePage } from '../src/build/html';

/** Head tags every page needs, so a test page only shows the issues its test is about. */
const COMPLETE = '<meta name="viewport" content="width=device-width"><meta property="og:image" content="https://x.test/og.png">';
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const page = (path: string, { head = '', body = '' } = {}) =>
  parsePage(
    path,
    `<!doctype html><html lang="en"><head><title>Title for ${path}</title><meta name="description" content="A perfectly reasonable description for the page at ${path} here.">${COMPLETE}${head.includes('rel="canonical"') ? '' : `<link rel="canonical" href="https://x.test${path}">`}${head}</head><body><h1>H</h1>${body}</body></html>`,
  );
const opts: AuditOptions = { minWords: false, base: '/', site: 'https://x.test' };
const rules = (pages = [page('/')], o: Partial<AuditOptions> = {}) => auditPages(pages, { ...opts, ...o });
const rulesFor = (path: string, pages: ReturnType<typeof page>[], o: Partial<AuditOptions> = {}) =>
  rules(pages, o).filter((i) => i.page === path).map((i) => i.rule);

describe('rule ids', () => {
  test('every issue carries a rule id without numbers', () => {
    const pages = [parsePage('/', '<html><body><h1>a</h1><h1>b</h1><img src="/a.png"><img src="/b.png" alt="IMG_1234"></body></html>')];
    const issues = auditPages(pages, { ...opts, minWords: 150 });
    expect(issues.map((i) => i.rule).sort()).toEqual(
      ['canonical-missing', 'description-missing', 'h1-multiple', 'img-alt-filename', 'img-alt-missing', 'lang-missing', 'og-image-missing', 'thin-content', 'title-missing', 'viewport-missing'].sort(),
    );
    for (const i of issues) expect(i.rule.replace(/^h1-/, '')).toMatch(/^[a-z-]+$/);
  });
});

describe('title-long and description-length', () => {
  test('carry their own rule ids', () => {
    const p = parsePage('/', `<html lang="en"><head><title>${'T'.repeat(61)}</title><meta name="description" content="${'d'.repeat(20)}">${COMPLETE}<link rel="canonical" href="https://x.test/"></head><body><h1>H</h1></body></html>`);
    expect(rules([p]).map((i) => i.rule).sort()).toEqual(['description-length', 'title-long']);
  });
});

describe('thin-content with code blocks', () => {
  test('counts only the text inside Shiki-highlighted <pre>, not its markup', () => {
    const line = '<span class="line"><span style="color:#F97583">const</span><span style="color:#E1E4E8"> x </span></span>';
    const p = parsePage('/', `<html><body><p>one two three</p><pre class="astro-code" style="background-color:#24292e" tabindex="0"><code>${line}\n${line}</code></pre></body></html>`);
    expect(p.wordCount).toBe(7);
  });

  test('does not count punctuation after inline elements or Shiki token spans as words', () => {
    const p = parsePage(
      '/',
      '<html><body><p>Read the <a href="/docs/">docs</a>, the <a href="/faq/">FAQ</a>. Use <code>astro.config.mjs</code>.</p><pre class="astro-code"><code><span class="line"><span>console</span><span>.</span><span>log</span><span>(</span><span>"hi"</span><span>)</span></span></code></pre></body></html>',
    );
    expect(p.wordCount).toBe(8); // Read the docs, the FAQ. Use astro.config.mjs. + console.log("hi")
  });

  test('block elements still separate words when compressHTML removed the whitespace', () => {
    expect(parsePage('/', '<html><body><h2>One</h2><p>two</p><ul><li>three</li><li>four</li></ul>five<br>six</body></html>').wordCount).toBe(6);
  });
});

describe('description-truncated', () => {
  test.each(['Read more about our band and what we do...', 'Read more about our band and what we do…', 'Read more about our band and what we do […]'])(
    'flags %j',
    (description) => {
      const p = parsePage('/', `<html lang="en"><head><title>T</title><meta name="description" content="${description}"></head><body><h1>H</h1></body></html>`);
      expect(rules([p]).map((i) => i.rule)).toContain('description-truncated');
    },
  );

  test('a normal description passes', () => {
    expect(rulesFor('/', [page('/')])).not.toContain('description-truncated');
  });

  test.each(['Wait... our band plays weddings across Chicago and the Midwest', 'Wait… our band plays weddings across Chicago and the Midwest', 'Read more about our band and what we do..'])(
    'does not flag %j (ellipsis only counts at the end)',
    (description) => {
      const p = parsePage('/', `<html lang="en"><head><title>T</title><meta name="description" content="${description}"></head><body><h1>H</h1></body></html>`);
      expect(rules([p]).map((i) => i.rule)).not.toContain('description-truncated');
    },
  );
});

describe('img-alt-filename', () => {
  test.each(['photo.jpg', 'hero-banner.WEBP', 'IMG_1234', 'DSC0001', 'image-3', 'Screenshot 2024-05-01 at 10.00.00', 'Frame 12', 'Group 5', 'Rectangle 3', 'Untitled'])(
    'flags alt=%j',
    (alt) => {
      expect(rulesFor('/', [page('/', { body: `<img src="/a.png" alt="${alt}">` })])).toContain('img-alt-filename');
    },
  );

  test.each(['', 'A band playing on stage', 'Screenshot of the booking form', 'Group photo of the band', 'Download the .png version of our logo'])('does not flag alt=%j', (alt) => {
    expect(rulesFor('/', [page('/', { body: `<img src="/a.png" alt="${alt}">` })])).not.toContain('img-alt-filename');
  });

  test('quotes the offending alt text', () => {
    const [issue] = rules([page('/', { body: '<img src="/a.png" alt="IMG_1234">' })]).filter((i) => i.rule === 'img-alt-filename');
    expect(issue?.message).toContain('IMG_1234');
  });
});

describe('thin-content', () => {
  test('flags pages under minWords, counting only visible body text', () => {
    const hidden = `<script>${words(500)}</script><style>${words(500)}</style><noscript>${words(500)}</noscript><template>${words(500)}</template><nav>${words(500)}</nav><header>${words(500)}</header><footer>${words(500)}</footer>`;
    const issues = rules([page('/', { body: `${hidden}<p>${words(10)}</p>` })], { minWords: 150 });
    expect(issues.find((i) => i.rule === 'thin-content')?.message).toMatch(/11 words/);
  });

  test('passes pages at or over minWords and words split across elements count separately', () => {
    expect(rulesFor('/', [page('/', { body: `<p>${words(74)}</p><p>${words(75)}</p>` })], { minWords: 150 })).not.toContain('thin-content');
  });

  test('skips a form page, which is short on purpose', () => {
    const form = '<form><input name="email"><input type="password" name="p"><input type="hidden" name="t"><button>Sign in</button></form>';
    expect(rulesFor('/login/', [page('/login/', { body: form })], { minWords: 150 })).not.toContain('thin-content');
  });

  test('still flags a short page whose only form is a one-field signup or sits in the footer', () => {
    const signup = '<p>Short post.</p><form><input type="email" name="e"><button>Subscribe</button></form>';
    const footer = '<p>Short post.</p><footer><form><input name="a"><textarea name="b"></textarea></form></footer>';
    expect(rulesFor('/a/', [page('/a/', { body: signup })], { minWords: 150 })).toContain('thin-content');
    expect(rulesFor('/b/', [page('/b/', { body: footer })], { minWords: 150 })).toContain('thin-content');
  });

  test('skips a list of links, such as a tag or archive page', () => {
    const list = '<ul><li><a href="/a/">First post about cats</a></li><li><a href="/b/">Second post about dogs</a></li></ul>';
    expect(rulesFor('/tags/pets/', [page('/tags/pets/', { body: list })], { minWords: 150 })).not.toContain('thin-content');
  });

  test('still flags a short page with a few links in its text, and an empty page', () => {
    const body = `<p>${words(20)} <a href="/a/">read more here</a></p>`;
    expect(rulesFor('/a/', [page('/a/', { body })], { minWords: 150 })).toContain('thin-content');
    expect(rulesFor('/b/', [parsePage('/b/', '<html><body></body></html>')], { minWords: 150 })).toContain('thin-content');
  });

  test('minWords false turns the rule off', () => {
    expect(rulesFor('/', [page('/')], { minWords: false })).not.toContain('thin-content');
  });
});

describe('orphan-page', () => {
  test('flags indexable pages no other page links to', () => {
    const pages = [page('/', { body: '<a href="/about">About</a>' }), page('/about/'), page('/lonely/', { body: '<a href="/lonely/">self</a>' })];
    expect(rulesFor('/lonely/', pages)).toContain('orphan-page');
    expect(rulesFor('/about/', pages)).not.toContain('orphan-page');
  });

  test('never flags the home page or 404 pages, and skips noindex pages', () => {
    const pages = [page('/'), page('/404.html'), page('/404/'), page('/hidden/', { head: '<meta name="robots" content="noindex">' })];
    expect(rules(pages).filter((i) => i.rule === 'orphan-page')).toEqual([]);
  });

  test('links from noindex pages, relative links and .html links count', () => {
    const pages = [
      page('/'),
      page('/hidden/', { head: '<meta name="robots" content="noindex">', body: '<a href="../a/">a</a><a href="/b.html">b</a>' }),
      page('/a/'),
      page('/b.html'),
    ];
    expect(rules(pages).filter((i) => i.rule === 'orphan-page')).toEqual([]);
  });

  test('absolute links to the same site count, links to other sites do not', () => {
    const pages = [
      page('/', { body: '<a href="https://x.test/blog/about/">About</a><a href="https://other.test/blog/lonely/">x</a>' }),
      page('/about/', { body: '<a href="https://x.test/blog/">Home</a>' }),
      page('/lonely/'),
    ];
    expect(rulesFor('/about/', pages, { base: '/blog/' })).not.toContain('orphan-page');
    expect(rulesFor('/lonely/', pages, { base: '/blog/' })).toContain('orphan-page');
  });

  test('honours the site base', () => {
    const pages = [page('/', { body: '<a href="/blog/a/">a</a>' }), page('/a/')];
    expect(rulesFor('/a/', pages, { base: '/blog/' })).not.toContain('orphan-page');
    expect(rulesFor('/a/', pages, { base: '/' })).toContain('orphan-page');
  });
});

describe('canonical-target', () => {
  const linked = (path: string, head: string) => [page('/', { body: `<a href="${path}">x</a>` }), page(path, { head })];

  test('flags a same-site canonical that is not a built page', () => {
    const issues = rules(linked('/a/', '<link rel="canonical" href="https://x.test/missing/">'));
    expect(issues.find((i) => i.rule === 'canonical-target')).toMatchObject({ level: 'warning', page: '/a/' });
  });

  test('flags a canonical pointing at a noindex page', () => {
    const pages = [...linked('/a/', '<link rel="canonical" href="/hidden/">'), page('/hidden/', { head: '<meta name="robots" content="noindex">' })];
    expect(rulesFor('/a/', pages)).toContain('canonical-target');
  });

  test('accepts self, relative and trailing-slash variants, and ignores other sites', () => {
    for (const href of ['https://x.test/a/', '/a/', 'https://x.test/a', 'https://x.test/a/?ref=1', 'https://other.test/nope/']) {
      expect(rulesFor('/a/', linked('/a/', `<link rel="canonical" href="${href}">`))).not.toContain('canonical-target');
    }
  });

  test('honours the site base', () => {
    const pages = linked('/a/', '<link rel="canonical" href="https://x.test/blog/a/">');
    expect(rulesFor('/a/', pages, { base: '/blog/', site: 'https://x.test' })).not.toContain('canonical-target');
  });

  test('without a site URL only relative canonicals are checked', () => {
    expect(rulesFor('/a/', linked('/a/', '<link rel="canonical" href="https://x.test/missing/">'), { site: undefined })).not.toContain('canonical-target');
    expect(rulesFor('/a/', linked('/a/', '<link rel="canonical" href="/missing/">'), { site: undefined })).toContain('canonical-target');
  });
});

describe('error pages (AUD-1)', () => {
  test('404 and 500 pages skip content rules: thin content, description and title length, duplicates', () => {
    const errorPage = (path: string) =>
      parsePage(path, `<html lang="en"><head><title>${'Page not found '.repeat(5)}</title>${COMPLETE}</head><body><h1>Not found</h1><p>Sorry.</p></body></html>`);
    const issues = auditPages([page('/'), errorPage('/404.html'), errorPage('/fr/404/'), errorPage('/500.html')], { ...opts, minWords: 150 });
    expect(issues.filter((i) => i.page !== '/')).toEqual([]);
  });

  test('error pages still get page-health checks such as a missing title and invalid JSON-LD', () => {
    const broken = parsePage('/404.html', '<html><head><script type="application/ld+json">{bad</script></head><body></body></html>');
    expect(rules([broken]).map((i) => i.rule)).toEqual(['title-missing', 'h1-missing', 'lang-missing', 'viewport-missing', 'structured-data-invalid']);
  });
});

describe('audit.rules and audit.ignore', () => {
  const bad = (path: string) => parsePage(path, `<html lang="en"><head><title>T</title>${COMPLETE}<link rel="canonical" href="https://x.test/"></head><body><h1>a</h1><h1>b</h1></body></html>`);
  const levels = (o: Partial<AuditOptions>, pages = [bad('/')]) => Object.fromEntries(rules(pages, o).map((i) => [`${i.page} ${i.rule}`, i.level]));

  test('without settings every rule keeps its own level', () => {
    expect(levels({})).toEqual({ '/ description-missing': 'error', '/ h1-multiple': 'warning' });
  });

  test('off drops a rule, error and warn change its level', () => {
    expect(levels({ rules: { 'h1-multiple': 'off' } })).toEqual({ '/ description-missing': 'error' });
    expect(levels({ rules: { 'h1-multiple': 'error', 'description-missing': 'warn' } })).toEqual({ '/ description-missing': 'warning', '/ h1-multiple': 'error' });
  });

  test('rules apply to site-wide checks too', () => {
    const pages = [page('/'), page('/lonely/')];
    expect(rulesFor('/lonely/', pages)).toEqual(['orphan-page']);
    expect(rulesFor('/lonely/', pages, { rules: { 'orphan-page': 'off' } })).toEqual([]);
  });

  test('ignore skips pages by prefix or robots.txt-style pattern, relative to the base', () => {
    const pages = [bad('/'), bad('/legal/terms/'), bad('/blog/draft-x/'), bad('/café/')];
    const reported = (ignore: string[]) => [...new Set(rules(pages, { ignore, rules: { 'orphan-page': 'off', 'title-duplicate': 'off' } }).map((i) => i.page))];
    expect(reported([])).toEqual(['/', '/legal/terms/', '/blog/draft-x/', '/café/']);
    expect(reported(['/legal/'])).toEqual(['/', '/blog/draft-x/', '/café/']);
    expect(reported(['/*/draft-*', '/café/'])).toEqual(['/', '/legal/terms/']);
    expect(reported(['/'])).toEqual([]);
  });
});

describe('head rules', () => {
  const doc = (head: string, body = '<h1>H</h1>') => `<!doctype html><html lang="en"><head>${head}</head><body>${body}</body></html>`;
  const base = '<title>A title for this page</title><meta name="description" content="A perfectly reasonable description for this page, long enough.">';
  const full = `${base}<meta name="viewport" content="width=device-width"><link rel="canonical" href="https://x.test/"><meta property="og:image" content="https://x.test/og.png">`;
  const only = (html: string, path = '/') => rules([parsePage(path, html)]).map((i) => i.rule);

  test('a complete head has no issues', () => {
    expect(only(doc(full))).toEqual([]);
  });

  test('flags a missing canonical, social image and viewport', () => {
    expect(only(doc(base)).sort()).toEqual(['canonical-missing', 'og-image-missing', 'viewport-missing']);
  });

  test('error pages are not asked for a canonical or a social image', () => {
    expect(only(doc(base), '/404.html')).toEqual(['viewport-missing']);
  });

  test('flags a second title, description or canonical, but not an <svg><title>', () => {
    const twice = `${full}<title>Another</title><meta name="Description" content="Second one."><link rel="canonical" href="https://x.test/other/">`;
    expect(only(doc(twice)).sort()).toEqual(['canonical-multiple', 'description-multiple', 'title-multiple']);
    expect(only(doc(full, '<h1>H</h1><svg><title>Icon</title></svg>'))).toEqual([]);
  });

  test('flags links to a page that only redirects, one baseline detail per target', () => {
    const redirect = (path: string) => parsePage(path, '<!doctype html><title>Redirecting to: /new/</title><meta http-equiv="refresh" content="0;url=/new/"><meta name="robots" content="noindex">');
    const home = parsePage('/', doc(full, '<h1>H</h1><a href="/old/">a</a><a href="/old">again</a><a href="/older/">b</a><a href="/new/">c</a>'));
    const fresh = parsePage('/new/', doc(full.replace('x.test/"', 'x.test/new/"').replace('A title', 'New title').replace('A perfectly', 'Another perfectly'), '<h1>H</h1><a href="/">home</a>'));
    const found = rules([home, fresh, redirect('/old/'), redirect('/older/')]).filter((i) => i.rule === 'link-redirect');
    expect(found).toEqual([{ level: 'warning', rule: 'link-redirect', page: '/', message: '2 links to pages that redirect: /old/, /older/', details: ['/old/', '/older/'] }]);
  });
});

describe('audit thresholds', () => {
  const p = (title: string, description: string) =>
    parsePage('/', `<html lang="en"><head><title>${title}</title><meta name="description" content="${description}"><meta name="viewport" content="w"><link rel="canonical" href="/"><meta property="og:image" content="/o.png"></head><body><h1>H</h1></body></html>`);

  test('titleMax, descriptionMin and descriptionMax replace the defaults', () => {
    const page70 = p('T'.repeat(70), 'd'.repeat(200));
    expect(rules([page70]).map((i) => i.rule).sort()).toEqual(['description-length', 'title-long']);
    expect(rules([page70], { titleMax: 70, descriptionMax: 200 })).toEqual([]);
    expect(rules([p('Title', 'd'.repeat(60))], { descriptionMin: 70 }).map((i) => i.message)).toEqual(['Description is 60 characters (aim for 70-160)']);
  });
});

describe('hreflang rules', () => {
  const lang = (path: string, alternates: [string, string][]) =>
    page(path, { head: alternates.map(([hreflang, href]) => `<link rel="alternate" hreflang="${hreflang}" href="${href}">`).join(''), body: '<a href="/">en</a><a href="/fr/">fr</a>' });
  const hreflang = (pages: ReturnType<typeof page>[]) => rules(pages).filter((i) => i.rule.startsWith('hreflang')).map((i) => [i.page, i.rule, i.details]);

  test('a complete, reciprocal set has no issues', () => {
    const set: [string, string][] = [['en', '/'], ['fr', 'https://x.test/fr/'], ['x-default', '/']];
    expect(hreflang([lang('/', set), lang('/fr/', set)])).toEqual([]);
  });

  test('flags an invalid code, a set without the page itself, and a version that does not link back', () => {
    const pages = [lang('/', [['en_US', '/'], ['fr', '/fr/']]), lang('/fr/', [['fr', '/fr/']]), lang('/de/', [['en', '/']])];
    expect(hreflang(pages)).toEqual([
      ['/', 'hreflang-invalid', ['en_US']],
      ['/', 'hreflang-no-return', ['/fr']],
      ['/de/', 'hreflang-no-self', undefined],
      ['/de/', 'hreflang-no-return', ['/']],
    ]);
  });

  test('pages without hreflang links, and links to other sites, are left alone', () => {
    expect(hreflang([page('/'), lang('/fr/', [['fr', '/fr/'], ['en', 'https://other.test/']])])).toEqual([]);
  });
});
