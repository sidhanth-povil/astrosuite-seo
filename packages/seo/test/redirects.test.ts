import { describe, expect, test } from 'vitest';
import { astroRedirectPattern, matchesAny, parseNetlifyToml, parseRedirectsFile, parseVercelJson } from '../src/build/redirects';

describe('astroRedirectPattern', () => {
  test('matches static keys, [param] and [...rest] segments, trailing-slash tolerant', () => {
    expect(matchesAny(astroRedirectPattern('/old'), '/old/')).toBe(true);
    expect(matchesAny(astroRedirectPattern('/blog/[slug]'), '/blog/hello/')).toBe(true);
    expect(matchesAny(astroRedirectPattern('/blog/[slug]'), '/blog/a/b/')).toBe(false);
    expect(matchesAny(astroRedirectPattern('/docs/[...rest]'), '/docs/a/b/c')).toBe(true);
    expect(matchesAny(astroRedirectPattern('/docs/[...rest]'), '/docs')).toBe(true);
    expect(matchesAny(astroRedirectPattern('/a.b'), '/aXb')).toBe(false);
  });
});

describe('redirect source complexity (SEC-7)', () => {
  test('many one-segment params stay allowed; too many wildcards are skipped with a readable warning', () => {
    expect(matchesAny(astroRedirectPattern('/[a]/[b]/[c]/[d]/[e]'), '/1/2/3/4/5')).toBe(true);
    const warnings: string[] = [];
    expect(parseRedirectsFile('/*a*a*a /new 301\n/ok /new 301', (m) => warnings.push(m))).toHaveLength(1);
    expect(warnings).toEqual(['[astrosuite-seo] Skipped _redirects redirect source "/*a*a*a": it is too complex to match safely (nested or too many wildcards), so it covers no old URL.']);
  });
});

describe('parseRedirectsFile (_redirects)', () => {
  const patterns = parseRedirectsFile(['# comment', '', '/old-blog/*  /blog/:splat  301', '/news/:year/:slug /posts/:slug', '/gone /410.html 410', '/forced /x 301!'].join('\n'));

  test('supports * splats and :placeholders, and skips comments', () => {
    expect(matchesAny(patterns, '/old-blog/a/b/')).toBe(true);
    expect(matchesAny(patterns, '/news/2020/hello')).toBe(true);
    expect(matchesAny(patterns, '/news/2020')).toBe(false);
    expect(matchesAny(patterns, '/forced/')).toBe(true);
  });

  test('an absolute-URL from only matches its own host (TG-MIG-6, MIG-R1)', () => {
    const absolute = parseRedirectsFile('https://Old.example.com/blog/* /posts/:splat 301');
    expect(matchesAny(absolute, 'old.example.com/blog/x')).toBe(true);
    expect(matchesAny(absolute, '/blog/x')).toBe(false);
    expect(matchesAny(absolute, 'other.example.com/blog/x')).toBe(false);
    const toml = parseNetlifyToml('[[redirects]]\nfrom = "https://old.example.com/n/*"\nto = "/"\n');
    expect(matchesAny(toml, 'old.example.com/n/x')).toBe(true);
    expect(matchesAny(toml, '/n/x')).toBe(false);
  });

  test('a whole-domain move (www to apex) covers no path by itself (MIG-R1)', () => {
    const rules = parseRedirectsFile('https://www.example.com/* https://example.com/:splat 301!');
    expect(matchesAny(rules, 'www.example.com/gone')).toBe(false);
    expect(matchesAny(rules, '/gone')).toBe(false);
    const toml = parseNetlifyToml('[[redirects]]\nfrom = "https://old.example.net/*"\nto = "https://example.net/:splat"\nstatus = 301\n');
    expect(matchesAny(toml, 'old.example.net/gone')).toBe(false);
    expect(matchesAny(toml, '/gone')).toBe(false);
  });

  test('a literal dot only matches a dot (TG-VAL-MIG-1)', () => {
    expect(matchesAny(parseRedirectsFile('/feed.xml /rss.xml 301'), '/feedXxml')).toBe(false);
    expect(matchesAny(parseNetlifyToml('[[redirects]]\nfrom = "/feed.xml"\nto = "/rss.xml"\n'), '/feedXxml')).toBe(false);
  });

  test('a 4xx rule is not a redirect', () => {
    expect(matchesAny(patterns, '/gone')).toBe(false);
  });
});

describe('parseVercelJson', () => {
  const json = JSON.stringify({
    redirects: [
      { source: '/old/:slug', destination: '/new/:slug' },
      { source: '/docs/:path*', destination: '/guide/:path*' },
      { source: '/legacy/(.*)', destination: '/' },
      { source: '/plus/:p+', destination: '/' },
      { source: '/:path*', has: [{ type: 'host', value: 'www.example.com' }], destination: 'https://example.com/:path*' },
      { source: '/h/:p', has: [{ type: 'host', value: 'old.example.com' }], destination: '/' },
      { destination: '/no-source' },
    ],
  });

  test('supports :param, :param* and (.*) sources', () => {
    const patterns = parseVercelJson(json);
    expect(matchesAny(patterns, '/old/x/')).toBe(true);
    expect(matchesAny(patterns, '/old/x/y')).toBe(false);
    expect(matchesAny(patterns, '/docs')).toBe(true);
    expect(matchesAny(patterns, '/docs/a/b')).toBe(true);
    expect(matchesAny(patterns, '/legacy/anything/here')).toBe(true);
    expect(matchesAny(patterns, '/other')).toBe(false);
  });

  test(':param+ needs at least one segment (TG-VAL-MIG-3)', () => {
    const patterns = parseVercelJson(json);
    expect(matchesAny(patterns, '/plus/a/b')).toBe(true);
    expect(matchesAny(patterns, '/plus')).toBe(false);
  });

  test('a has: host condition limits the source to that host (MIG-R1)', () => {
    const patterns = parseVercelJson(json);
    expect(matchesAny(patterns, '/gone-page')).toBe(false);
    expect(matchesAny(patterns, 'www.example.com/gone-page')).toBe(true);
    expect(matchesAny(patterns, 'old.example.com/h/x')).toBe(true);
    expect(matchesAny(patterns, '/h/x')).toBe(false);
  });

  test('nested groups such as negative lookaheads are read whole (MIG-V1)', () => {
    const one = (source: string) => parseVercelJson(JSON.stringify({ redirects: [{ source }] }));
    expect(matchesAny(one('/((?!uk/).*)'), '/fr/page')).toBe(true);
    expect(matchesAny(one('/((?!uk/).*)'), '/uk/page')).toBe(false);
    expect(matchesAny(one('/x/:path((?!api/).*)'), '/x/a/b')).toBe(true);
    expect(matchesAny(one('/x/:path((?!api/).*)'), '/x/api/b')).toBe(false);
    expect(matchesAny(one('/old/:id(\\d+)'), '/old/12')).toBe(true);
    expect(matchesAny(one('/old/:id(\\d+)'), '/old/ab')).toBe(false);
    expect(matchesAny(one('/(blog|news)/:p?'), '/news')).toBe(true);
  });

  test('a source that cannot be read is skipped with a warning, not a crash (MIG-V1)', () => {
    const warnings: string[] = [];
    const patterns = parseVercelJson(JSON.stringify({ redirects: [{ source: '/(a' }, { source: '/ok' }] }), (m) => warnings.push(m));
    expect(warnings).toEqual([expect.stringMatching(/^\[astrosuite-seo\] Skipped vercel\.json redirect source "\/\(a"/)]);
    expect(matchesAny(patterns, '/ok')).toBe(true);
    expect(matchesAny(patterns, '/(a')).toBe(false);
  });

  test('skips sources that would backtrack catastrophically, so matching stays fast (SEC-7)', () => {
    const warnings: string[] = [];
    const sources = ['/:a((a+)+)', '/:a((a|aa)*)', '/:a*a:b*a:c*a:d*b', '/(blog|news)/:p((?!api/).*)'];
    const patterns = parseVercelJson(JSON.stringify({ redirects: sources.map((source) => ({ source })) }), (m) => warnings.push(m));
    expect(warnings).toEqual(sources.slice(0, 3).map((s) => expect.stringContaining(`"${s}"`)));
    expect(warnings[0]).toMatch(/too complex/);
    const start = performance.now();
    expect(matchesAny(patterns, `/${'a'.repeat(5000)}!`)).toBe(false);
    expect(matchesAny(patterns, '/news/x/y')).toBe(true);
    expect(performance.now() - start).toBeLessThan(200);
  });

  test('throws a readable error on invalid JSON', () => {
    expect(() => parseVercelJson('{ nope')).toThrow(/\[astrosuite-seo\] Could not parse vercel\.json/);
  });

  test('ignores a file without redirects', () => {
    expect(parseVercelJson('{"rewrites": []}')).toEqual([]);
  });
});

describe('parseNetlifyToml', () => {
  test('reads from = "..." under [[redirects]] only', () => {
    const toml = [
      '[build]',
      'from = "/not-a-redirect"',
      '',
      '[[redirects]]',
      '  from = "/old/*"',
      '  to = "/new/:splat"',
      '',
      '[[redirects]]',
      "from = '/gone'",
      'status = 404',
      '',
      '[[headers]]',
      'from = "/headers-not-redirects"',
    ].join('\n');
    const patterns = parseNetlifyToml(toml);
    expect(matchesAny(patterns, '/old/a')).toBe(true);
    expect(matchesAny(patterns, '/gone')).toBe(false);
    expect(matchesAny(patterns, '/not-a-redirect')).toBe(false);
    expect(matchesAny(patterns, '/headers-not-redirects')).toBe(false);
  });

  test('single-quoted literal strings cover a URL (TG-VAL-MIG-5)', () => {
    expect(matchesAny(parseNetlifyToml("[[redirects]]\nfrom = '/sq/*'\nto = '/'\n"), '/sq/a')).toBe(true);
  });

  test('a table header with a trailing comment still starts a block (MIG-2)', () => {
    const patterns = parseNetlifyToml('[build] # settings\nfrom = "/build"\n[[redirects]] # old blog\nfrom = "/old/*"\nto = "/new"\n');
    expect(matchesAny(patterns, '/old/a')).toBe(true);
    expect(matchesAny(patterns, '/build')).toBe(false);
  });

  test('a single-bracket [redirects] table is not a redirect block (TG-VAL-MIG-2)', () => {
    expect(matchesAny(parseNetlifyToml('[redirects]\nfrom = "/single"\n'), '/single')).toBe(false);
  });
});
