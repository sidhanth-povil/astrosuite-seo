import { describe, expect, test } from 'vitest';
import { astroRedirectPattern, matchesAny, parseNetlifyToml, parseRedirectsFile, parseVercelJson } from '../src/build/redirects';

describe('astroRedirectPattern', () => {
  test('matches static keys, [param] and [...rest] segments, trailing-slash tolerant', () => {
    expect(matchesAny([astroRedirectPattern('/old')], '/old/')).toBe(true);
    expect(matchesAny([astroRedirectPattern('/blog/[slug]')], '/blog/hello/')).toBe(true);
    expect(matchesAny([astroRedirectPattern('/blog/[slug]')], '/blog/a/b/')).toBe(false);
    expect(matchesAny([astroRedirectPattern('/docs/[...rest]')], '/docs/a/b/c')).toBe(true);
    expect(matchesAny([astroRedirectPattern('/docs/[...rest]')], '/docs')).toBe(true);
    expect(matchesAny([astroRedirectPattern('/a.b')], '/aXb')).toBe(false);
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

  test('an absolute-URL from keeps only its path (TG-MIG-6)', () => {
    const absolute = parseRedirectsFile('https://old.example.com/blog/* /posts/:splat 301');
    expect(matchesAny(absolute, '/blog/x')).toBe(true);
    expect(matchesAny(parseNetlifyToml('[[redirects]]\nfrom = "https://old.example.com/n/*"\nto = "/"\n'), '/n/x')).toBe(true);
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

  test('a table header with a trailing comment still starts a block (MIG-2)', () => {
    const patterns = parseNetlifyToml('[build] # settings\nfrom = "/build"\n[[redirects]] # old blog\nfrom = "/old/*"\nto = "/new"\n');
    expect(matchesAny(patterns, '/old/a')).toBe(true);
    expect(matchesAny(patterns, '/build')).toBe(false);
  });
});
