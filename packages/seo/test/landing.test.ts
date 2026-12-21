import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { AstroIntegration, AstroIntegrationLogger } from 'astro';
import { build } from 'astro';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { parsePage } from '../src/build/html';
import { checkMigration, type BuiltSite, type MigrationProject } from '../src/build/migration';
import { redirectPages } from '../src/build/landing';
import { runBuildChecks } from '../src/build/run';
import { resolveConfig, type SeoOptions } from '../src/config';
import seo from '../src/index';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'astrosuite-seo-land-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const put = async (file: string, text: string) => {
  await mkdir(dirname(join(root, file)), { recursive: true });
  await writeFile(join(root, file), text);
};

const FILES = new Set(['/', '/about/', '/news/', '/news/hello/', '/news/2024/hello/', '/contact.html', '/doc.pdf', '/404.html']);

interface Site {
  _redirects?: string;
  vercel?: object;
  netlify?: string;
  project?: Partial<MigrationProject>;
  built?: Partial<BuiltSite>;
  base?: string;
}

/** The old URLs that lead nowhere, as `old -> end`, and the ones that end at the homepage. */
async function land(urls: string[], { _redirects, vercel, netlify, project, built, base = '/' }: Site, files = FILES) {
  if (_redirects !== undefined) await put('public/_redirects', _redirects);
  if (vercel) await put('vercel.json', JSON.stringify(vercel));
  if (netlify !== undefined) await put('netlify.toml', netlify);
  const warnings: string[] = [];
  const result = await checkMigration({ urls }, { root, publicDir: join(root, 'public'), redirects: [], ...project }, files, base, (m) => warnings.push(m), {
    redirectPages: new Map(), ignore: [], url: 'https://example.com', ...built,
  });
  return { missing: result.missing, dead: result.dead.map((d) => `${d.path} -> ${d.end}${d.isLoop ? ' (loop)' : ''}`), home: result.home, warnings };
}

describe('redirects that lead nowhere', () => {
  test('a redirect to a page that was not built is dead; one to a built page or file is not', async () => {
    const result = await land(['/a/', '/b', '/c', '/d', '/e'], { _redirects: '/a/ /gone/ 301\n/b /about 301\n/c /doc.pdf\n/d /contact/ 302\n/e /about/?ref=1#team 301\n' });
    expect(result).toMatchObject({ missing: [], dead: ['/a/ -> /gone/'], home: [] });
  });

  test('splats and placeholders are filled in, so one rule can lead to pages and to nothing', async () => {
    const _redirects = '/blog/* /news/:splat\n/post/:year/:slug /news/:year/:slug 301\n';
    const { dead } = await land(['/blog/hello/', '/blog/lost/', '/blog', '/post/2024/hello', '/post/2023/hello'], { _redirects });
    expect(dead).toEqual(['/blog/lost/ -> /news/lost/', '/post/2023/hello -> /news/2023/hello']);
  });

  test('only the first matching rule applies, as Cloudflare and Netlify document', async () => {
    const { dead } = await land(['/x', '/y'], { _redirects: '/x /gone\n/x /about/\n/y /about/\n/y /gone\n' });
    expect(dead).toEqual(['/x -> /gone']);
  });

  test('chains are followed to their end, and loops are reported', async () => {
    const { dead } = await land(['/a', '/d', '/p', '/self'], { _redirects: '/a /b\n/b /about/\n/d /e\n/e /gone\n/p /q\n/q /p\n/self /self\n' });
    expect(dead).toEqual(['/d -> /gone', expect.stringMatching(/^\/p -> \/[pq] \(loop\)$/), '/self -> /self (loop)']);
  });

  test('a chain of 10 hops is followed; a longer one, or one that grows forever, is left alone', async () => {
    const chain = (name: string, hops: number) => Array.from({ length: hops }, (_, i) => `/${name}${i} /${name}${i + 1}`).join('\n');
    const _redirects = `${chain('ten', 10)}\n${chain('far', 12)}\n/grow/* /grow/x/:splat\n`;
    expect((await land(['/ten0', '/far0', '/grow/a'], { _redirects })).dead).toEqual(['/ten0 -> /ten10']);
  });

  test('a redirect to the error page leads nowhere', async () => {
    expect((await land(['/a'], { _redirects: '/a /404\n' })).dead).toEqual(['/a -> /404']);
  });

  test('an absolute address on the own domain is checked; one on another domain is not', async () => {
    const _redirects = '/a https://example.com/gone\n/b https://example.com/about/\n/c https://shop.example.com/gone\n/d //cdn.test/gone\n';
    expect((await land(['/a', '/b', '/c', '/d'], { _redirects })).dead).toEqual(['/a -> /gone']);
  });

  test('percent-encoded and plain spellings meet', async () => {
    const { dead } = await land(['/caf%C3%A9/', '/blog/caf%C3%A9'], { _redirects: '/café/ /news/ 301\n/blog/* /:splat\n' });
    expect(dead).toEqual([]);
  });

  test('netlify.toml and vercel.json destinations are read, with each host’s own placeholders', async () => {
    const netlify = '[[redirects]]\n  from = "/n/*"\n  to = "/news/:splat"\n[[redirects]]\nfrom = "/n2"\nto = "/gone"\nstatus = 301\n';
    const vercel = { redirects: [{ source: '/v/:path*', destination: '/news/:path*' }, { source: '/w/:id(\\d+)', destination: '/gone/:id' }, { source: '/old-blog/:slug', destination: '/news/:slug' }] };
    expect((await land(['/n/hello/', '/n/lost', '/n2', '/v/2024/hello', '/v/lost', '/w/7', '/old-blog/hello'], { netlify, vercel })).dead).toEqual([
      '/n/lost -> /news/lost', '/n2 -> /gone', '/v/lost -> /news/lost', '/w/7 -> /gone/7',
    ]);
  });

  test('Astro redirects kept by an adapter (no built page) are followed, with their parameters', async () => {
    const destinations = { '/a': '/gone', '/b': '/about/', '/old/[slug]': '/news/[slug]', '/all/[...path]': '/news/[...path]' };
    const { dead } = await land(['/a', '/b', '/old/hello', '/old/lost', '/all/2024/hello', '/all/2024/lost'], { project: { redirects: Object.keys(destinations), destinations } });
    expect(dead).toEqual(['/a -> /gone', '/old/lost -> /news/lost', '/all/2024/lost -> /news/2024/lost']);
  });

  test('Astro picks the most specific redirect, not the first, so one good match is enough', async () => {
    const destinations = { '/old/[...rest]': '/gone', '/old/team': '/about/' };
    expect((await land(['/old/team', '/old/x'], { project: { redirects: Object.keys(destinations), destinations } })).dead).toEqual(['/old/x -> /gone']);
  });

  test('a page that refreshes to a missing page at once is a redirect; one shown for a few seconds first is a page', async () => {
    const redirectTo = (content: string) => parsePage('/a/', `<html><head><meta http-equiv="Refresh" content="${content}"></head></html>`).redirectTo;
    expect(['0;url=/x', '2;url=/x', '0; URL=\'/x\'', '0,/x'].map(redirectTo)).toEqual(['/x', '/x', '/x', '/x']);
    expect(['5;url=/x', '3;url=/x', '30', '0', '', 'x'].map(redirectTo)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
  });

  test('a base is part of host redirects, and pages are looked up under it', async () => {
    const { dead } = await land(['/old', '/old2', '/old3'], { base: '/docs', _redirects: '/old /docs/about/\n/old2 /docs/gone/\n/old3 /elsewhere/\n' });
    expect(dead).toEqual(['/old2 -> /docs/gone/']);
  });
});

describe('what cannot be proven is not reported', () => {
  test.each<[string, string[], Site]>([
    ['the sitemap, written after this check', ['/sitemap.xml', '/wp-sitemap.xml'], { _redirects: '/sitemap.xml /sitemap-index.xml 301\n/wp-sitemap.xml /sitemap-index.xml 301\n' }],
    ['functions and host paths', ['/a', '/b'], { _redirects: '/a /api/old\n/b /.netlify/functions/x\n' }],
    ['paths the link check ignores', ['/a'], { _redirects: '/a /app/login\n', built: { ignore: ['/app/'] } }],
    ['pages rendered on demand', ['/a'], { _redirects: '/a /shop/shoes\n', project: { pageRoutes: [/^\/shop\/([^/]+?)\/?$/] } }],
    ['paths a vercel.json rewrite serves', ['/a'], { vercel: { redirects: [{ source: '/a', destination: '/blog/x' }], rewrites: [{ source: '/blog/:path*', destination: 'https://blog.test/:path*' }] } }],
    ['Netlify rules for some visitors', ['/a', '/b', '/c', '/d'], { _redirects: '/a /gone 302 Country=au,nz\n/b id=:id /gone/:id 301\n/c /gone 301! Language=en\n/d id=1 /gone 301\n' }],
    ['netlify.toml conditions, inline or as a table', ['/a', '/b', '/c'], { netlify: '[[redirects]]\nfrom = "/a"\nto = "/gone"\nconditions = {Language = ["en"]}\n[[redirects]]\nfrom = "/b"\nto = "/gone"\n[redirects.conditions]\nCountry = ["US"]\n[[redirects]]\nfrom = "/c"\nto = "/gone"\nquery = {path = ":path"}\n' }],
    ['vercel.json has and missing conditions', ['/a', '/b'], { vercel: { redirects: [{ source: '/a', destination: '/gone', has: [{ type: 'query', key: 'p' }] }, { source: '/b', destination: '/gone', missing: [{ type: 'cookie', key: 'c' }] }] } }],
    ['unnamed groups and unknown placeholders', ['/a/x', '/b'], { vercel: { redirects: [{ source: '/a/(.*)', destination: '/gone/$1' }] }, _redirects: '/b /gone/:what\n' }],
    ['a rule without a destination', ['/a'], { _redirects: '/a\n' }],
    ['a placeholder used twice', ['/a/1/1'], { _redirects: '/a/:id/:id /about/\n' }],
    ['a target only a skipped rule might serve', ['/a'], { _redirects: '/a /z/1/z/2/z/3\n/z/*/z/*/z/* /about/\n' }],
  ])('%s', async (_, urls, site) => {
    const result = await land(urls, site);
    expect(result.dead).toEqual([]);
    expect(result.missing).toEqual([]);
  });

  test('one good redirect is enough when two hosts’ files disagree', async () => {
    expect((await land(['/a'], { _redirects: '/a /gone\n', vercel: { redirects: [{ source: '/a', destination: '/about/' }] } })).dead).toEqual([]);
  });

  test('a comment after a rule is not a condition', async () => {
    expect((await land(['/a'], { _redirects: '/a /gone # moved, see x=1\n' })).dead).toEqual(['/a -> /gone']);
  });
});

describe('cases an independent review found', () => {
  const builtPage = (path: string, content: string) => parsePage(path, `<html><head><meta http-equiv="refresh" content="${content}"></head></html>`);

  test.each<[string, string[], Site, string[]?]>([
    ['a query string after a placeholder', ['/blog/hello', '/w/hello'], { _redirects: '/blog/* /news/:splat?ref=old 301\n/w/:slug /news/:slug?ref=old#top 301\n' }],
    ['a query string after a placeholder in vercel.json', ['/blog/hello', '/w/hello'], { vercel: { redirects: [{ source: '/blog/:slug', destination: '/news/:slug?ref=old' }, { source: '/w/:p*', destination: '/news/:p*?a=:p*' }] } }],
    ['a rule that adds a slash, then one for the address with the slash', ['/old'], { _redirects: '/old /old/ 301\n/old/ /about/ 301\n' }],
    ['different rules with and without the slash', ['/old', '/old/'], { _redirects: '/old/ /gone/ 301\n/old /about/ 301\n' }],
    ['a vercel.json rule that adds slashes', ['/old'], { vercel: { redirects: [{ source: '/:path((?!.*\\.).*[^/])', destination: '/:path/' }, { source: '/old/', destination: '/about/' }] } }],
    ['encoded reserved characters', ['/a', '/b', '/c'], { _redirects: '/a /tags/r%26d/ 301\n/b /tags/c%23/ 301\n/c /x%2Cy/ 301\n' }, ['/tags/r&d/', '/tags/c#/', '/x,y/']],
    ['a page whose address ends in 500', ['/fiat'], { _redirects: '/fiat /car/500/ 301\n' }, ['/car/500/']],
    ['an error page address that a rule redirects on', ['/a', '/b'], { _redirects: '/a /500 301\n/b /404/ 301\n/500 /about/ 301\n/404 /news/ 301\n' }],
    ['a sitemap or feed written by another integration', ['/sitemap.xml', '/feed'], { _redirects: '/sitemap.xml /mysite-index.xml 301\n/feed /rss.xml 301\n' }],
    ['http to https on the same host', ['https://example.com/blog/x'], { _redirects: 'http://example.com/blog/* https://example.com/blog/:splat 301!\n/blog/x /about/ 301\n' }],
    ['vercel.json routes', ['/old'], { project: { redirects: ['/old'], destinations: { '/old': '/shop/x' } }, vercel: { routes: [{ src: '/shop/(.*)', dest: 'https://shop.test/$1' }] } }],
    ['netlify.toml edge functions', ['/old'], { netlify: '[[redirects]]\nfrom = "/old"\nto = "/shop/x"\n[[edge_functions]]\npath = "/shop/*"\nfunction = "shop"\n' }],
    ['netlify.toml redirects written as a list', ['/old'], { project: { redirects: ['/old'], destinations: { '/old': '/mid' } }, netlify: 'redirects = [\n {from="/mid", to="/about/"}\n]\n' }],
    ['vercel.json groups in braces', ['/old'], { vercel: { redirects: [{ source: '/old', destination: '/fr/team' }, { source: '/{fr/}?team', destination: '/about/' }] } }],
    ['http to https, when the next rule names the host too', ['https://example.com/x'], { _redirects: 'http://example.com/x https://example.com/x 301!\nhttps://example.com/x https://example.com/about/ 301\n' }],
    ['a vercel.json destination with an optional segment in the middle', ['/a/2024'], { vercel: { redirects: [{ source: '/a/:y', destination: '/news/:y?/hello' }] } }],
    ['vercel.json optional segments', ['/old'], { vercel: { redirects: [{ source: '/old', destination: '/x/z' }, { source: '/x/:y?/z', destination: '/about/' }] } }],
    ['a vercel.json host written as a regex', ['/old'], { vercel: { redirects: [{ source: '/old', destination: '/mid' }, { source: '/mid', has: [{ type: 'host', value: '(www\\.)?example\\.com' }], destination: '/about/' }] } }],
    ['a vercel.json host written as an object', ['/old'], { vercel: { redirects: [{ source: '/old', has: [{ type: 'host', value: { eq: 'other.test' } }], destination: '/gone' }] } }],
    ['a rule for one host when the site address is unknown', ['/old'], { built: { url: undefined }, vercel: { redirects: [{ source: '/old', destination: '/mid' }, { source: '/mid', has: [{ type: 'host', value: 'example.com' }], destination: '/about/' }] } }],
    ['the image endpoint', ['/old'], { _redirects: '/old /_image?href=x 301\n' }],
    ['a page addressed as .html, with cleanUrls in vercel.json', ['/old'], { _redirects: '/old /about.html 301\n', vercel: { cleanUrls: true } }],
    ['a page in another language that a server falls back from', ['/old'], { _redirects: '/old /fr/live/ 301\n', project: { hasServerFallback: true } }],
    ['vercel.json proxy', ['/old'], { _redirects: '/old /shop/x 301\n', vercel: { proxy: { entrypoint: 'proxy.ts' } } }],
    ['a vercel.json segment that may be left out before another one', ['/old'], { vercel: { redirects: [{ source: '/old', destination: '/a/c' }, { source: '/a/:p*/c', destination: '/about/' }] } }],
    ['a rewrite (status 200) to a path that is not built', ['/old', '/older'], { _redirects: '/old /gone 200\n', netlify: '[[redirects]]\nfrom = "/older"\nto = "/gone"\nstatus = 200\n' }],
  ])('not reported: %s', async (_, urls, site, extra = []) => {
    const result = await land(urls, site, new Set([...FILES, ...extra]));
    expect(result.dead).toEqual([]);
    expect(result.missing).toEqual([]);
  });

  test.each([
    ['functions/shop/[id].js', 'shop'],
    ['functions/_middleware.ts', 'shop'],
    ['functions/[[path]].ts', 'shop'],
    ['public/_worker.js', 'shop'],
    ['middleware.js', 'shop'],
    ['middleware.ts', 'shop'],
    ['netlify/functions/shop.mjs', 'shop'],
    ['netlify/edge-functions/shop.ts', 'shop'],
    ['vercel.ts', 'shop'],
    ['vercel.mjs', 'shop'],
  ])('not reported: a target that %s may serve', async (file) => {
    await put(file, 'export default {}');
    expect((await land(['/old'], { _redirects: '/old /shop/x 301\n' })).dead).toEqual([]);
  });

  test.each([
    ['wrangler.jsonc', '{\n  // the site\n  "main": "src/worker.ts"\n}', []],
    ['wrangler.toml', 'name = "site"\nmain = "src/worker.ts"\n', []],
    ['wrangler.jsonc', '{ "main": "@astrojs/cloudflare/entrypoints/server" }', ['/old -> /shop/x']],
    ['wrangler.json', '{ "main": "./dist/_worker.js/index.js" }', ['/old -> /shop/x']],
    ['wrangler.jsonc', '{ "assets": { "directory": "./dist" } }', ['/old -> /shop/x']],
  ])('%s %j: only a worker of your own may serve a target', async (file, text, dead) => {
    await put(file, text);
    expect((await land(['/old'], { _redirects: '/old /shop/x 301\n' })).dead).toEqual(dead);
  });

  test('a redirect that seems to loop is not reported when code that is not read may answer first', async () => {
    const urls = ['https://example.com/shop/1', '/a', '/p'];
    const _redirects = 'http://example.com/shop/* https://example.com/shop/:splat 301!\n/a /a/ 301\n/p /q\n/q /p\n';
    expect((await land(urls, { _redirects })).dead).toHaveLength(3);
    await put('public/_worker.js', 'export default {}');
    expect((await land(urls, { _redirects })).dead).toEqual([]);
  });

  test('a single-page app fallback (status 200) is not a redirect to the homepage', async () => {
    const urls = ['/a', '/b', '/c', '/d'];
    expect(await land(urls, { _redirects: '/* /index.html 200\n' })).toMatchObject({ missing: [], dead: [], home: [] });
    expect(await land(urls, { _redirects: '', netlify: '[[redirects]]\nfrom = "/*"\nto = "/"\nstatus = 200\n' })).toMatchObject({ missing: [], dead: [], home: [] });
  });

  test('a pattern that is slow on one form of the address only does not hang the build', async () => {
    const vercel = { redirects: [{ source: '/([a-z]*[a-z]*[a-z]*[a-z]*[a-z]*)x', destination: '/about/' }] };
    const start = performance.now();
    expect(await land([`/${'a'.repeat(200)}x`], { vercel })).toMatchObject({ missing: [], dead: [], home: [] });
    expect(performance.now() - start).toBeLessThan(2_000);
  }, 60_000);

  test.each(['middleware.ts', 'middleware.mjs', 'middleware/index.js'])('Astro %s may serve a target on a server, but not on a static site', async (file) => {
    await put(`src/${file}`, 'export const onRequest = (_, next) => next();');
    const _redirects = '/old /mw/x 301\n';
    expect((await land(['/old'], { _redirects, project: { serverSrcDir: join(root, 'src') } })).dead).toEqual([]);
    expect((await land(['/old'], { _redirects })).dead).toEqual(['/old -> /mw/x']);
  });

  test('a page addressed as .html is missing: Cloudflare and Netlify answer 404', async () => {
    expect((await land(['/old'], { _redirects: '/old /about.html 301\n' })).dead).toEqual(['/old -> /about.html']);
  });

  test('a function for one folder does not hide a missing page elsewhere', async () => {
    await put('functions/api/contact.ts', 'export default {}');
    expect((await land(['/old'], { _redirects: '/old /gone 301\n' })).dead).toEqual(['/old -> /gone']);
  });

  test('an old URL listed for several hosts is reported once', async () => {
    const urls = ['https://a.test/x', 'https://b.test/x', 'https://a.test/y', 'https://b.test/y'];
    expect(await land(urls, { _redirects: '/x /gone\n/y /\n' })).toMatchObject({ dead: ['/x -> /gone'], home: ['/y'] });
  });

  test('a refresh is resolved from its own page, and a page that reloads itself is a page', () => {
    const pages = [builtPage('/guide/', '0; url=start/'), builtPage('/status/', '2;url=/status/'), builtPage('/old/', '0;url=/about/'), builtPage('/out/', '0;url=https://other.test/x')];
    expect([...redirectPages(pages, '/')]).toEqual([['/guide', '/guide/start/'], ['/old', '/about/'], ['/out', 'https://other.test/x']]);
    expect([...redirectPages([builtPage('/guide/', '0; url=start/')], '/docs')]).toEqual([['/guide', '/docs/guide/start/']]);
  });

  test('following redirects never changes which old URLs are covered, also for a long list', async () => {
    const urls = Array.from({ length: 150_000 }, (_, i) => `/old/a${i}/b/c/d`);
    expect((await land(urls, { _redirects: '/old/:a/:b/:c/:d /about/ 301\n' })).missing).toEqual([]);
  }, 60_000);

  test('a rule that is too slow is tried once, not again on every hop', async () => {
    const slow = Array.from({ length: 4 }, (_, i) => ({ source: `/:a${i}(.*x.*y)${i}`, destination: '/about/' }));
    await put('public/_redirects', `${Array.from({ length: 9 }, (_, i) => `/s${i}/* /s${i + 1}/:splat`).join('\n')}\n/s9/* /about/\n`);
    const start = performance.now();
    const { warnings } = await land([`/s0/${'x'.repeat(60_000)}`], { vercel: { redirects: slow } });
    expect(warnings.filter((w) => w.includes('took too long'))).toHaveLength(4);
    expect(performance.now() - start).toBeLessThan(5_000);
  }, 60_000);

  test('a target that only a too slow rule might serve is not reported', async () => {
    // The time budget is for all addresses together: many targets within the length limit, not one long one.
    const _redirects = `/old/* /${'x'.repeat(1_900)}/:splat 301\n`;
    const urls = Array.from({ length: 3_000 }, (_, i) => `/old/${i}`);
    const rule = (source: string) => ({ _redirects, vercel: { redirects: [{ source, destination: '/about/' }] } });
    expect((await land(urls, rule('/:a(.*z.*y)'))).dead).toHaveLength(3_000);
    const { dead, warnings } = await land(urls, rule('/:a(.*x.*y)'));
    expect({ dead, warnings }).toEqual({ dead: [], warnings: [] });
  }, 60_000);

  test('a rule that makes the address several times longer on every hop does not use up the memory', async () => {
    const _redirects = '/a/* /a/:splat/:splat/:splat/:splat/:splat/:splat 301\n/lost /gone 301\n';
    const urls = Array.from({ length: 20 }, (_, i) => `/a/post-${i}`);
    expect(await land([...urls, '/lost'], { _redirects })).toMatchObject({ missing: [], dead: ['/lost -> /gone'] });
  }, 60_000);

  test('a destination that becomes very long does not stop the other old URLs from being checked', async () => {
    const _redirects = `/a/* /a/${':splat/'.repeat(1_000)} 301\n/lost /gone 301\n`;
    expect(await land([`/a/${'x'.repeat(900)}`, '/lost'], { _redirects })).toMatchObject({ missing: [], dead: ['/lost -> /gone'] });
  }, 60_000);

  test('catch-all rules that multiply the addresses on every hop do not use up the memory', async () => {
    const destinations = { '/a/[...r]': '/a/[...r]/x', '/a/[b]/[...r]': '/a/[b]/[...r]/y', '/a/post-[c]/[...r]': '/a/post-[c]/[...r]/z' };
    const site: Site = {
      _redirects: '/a/* /a/:splat/c 301\n/lost /gone 301\n',
      vercel: { redirects: [{ source: '/a/:p*', destination: '/a/:p*/v' }] },
      netlify: '[[redirects]]\nfrom = "/a/*"\nto = "/a/:splat/n"\n',
      project: { redirects: Object.keys(destinations), destinations },
    };
    const urls = Array.from({ length: 20 }, (_, i) => `/a/post-${i}/b`);
    expect(await land([...urls, '/lost'], site)).toMatchObject({ missing: [], dead: ['/lost -> /gone'] });
  }, 60_000);

  test('the query string of a destination plays no part in where it leads', async () => {
    expect((await land(['/old'], { _redirects: '/old /gone?q=(x) 301\n' })).dead).toEqual(['/old -> /gone']);
  });
});

describe('old URLs sent to the homepage', () => {
  test('are found through chains, and the homepage under its old names is not one', async () => {
    const _redirects = '/a /\n/b /c\n/c /\n/home/ /\n/index.php / 301\n/d /about/\n';
    expect((await land(['/', '/a', '/b', '/home/', '/index.php', '/d'], { _redirects })).home).toEqual(['/a', '/b']);
  });
});

describe('runBuildChecks', () => {
  const page = (title: string) => `<html><head><title>${title}</title></head><body></body></html>`;
  const run = async (migration: SeoOptions['migration'], extra: Partial<SeoOptions> = {}, base = '/', project: Partial<MigrationProject> = {}) => {
    const lines: string[] = [];
    const log = (m: string) => lines.push(m);
    const logger = { info: log, warn: log, error: log } as unknown as AstroIntegrationLogger;
    const config = resolveConfig({ site: { name: 'S' }, llms: false, linkCheck: false, audit: false, sitemap: false, report: { github: false, json: 'r.json' }, migration, ...extra }, { base }, {});
    const done = runBuildChecks(config, pathToFileURL(`${join(root, 'dist')}/`), base, logger, { root, publicDir: join(root, 'public'), redirects: [], ...project });
    const error = await done.then(() => undefined, (e: Error) => e.message);
    return { lines, error, report: JSON.parse(await readFile(join(root, 'r.json'), 'utf8')) };
  };
  beforeEach(async () => {
    await put('dist/index.html', page('Home'));
    await put('dist/careers/index.html', page('Careers'));
    await put('dist/blog/index.html', page('Blog'));
  });

  test('a dead redirect is a warning, also with failOnMissing, and is not counted as uncovered', async () => {
    await put('public/_redirects', '/old/ /gone/ 301\n');
    const { error, lines, report } = await run({ urls: ['/old/', '/blog/'], failOnMissing: true });
    expect(error).toBeUndefined();
    expect(lines).toEqual(['Old URL leads nowhere: /old/ (its redirect ends at /gone/, which is not a page in this build)']);
    expect(report.totals).toMatchObject({ errors: 0, warnings: 1, uncoveredUrls: 0 });
    expect(report.problems).toEqual([expect.objectContaining({ rule: 'migration-target', page: '/old/', key: 'migration-target||/old/', level: 'warning' })]);
  });

  test('up to three redirects to the homepage are fine; more give one warning and never fail', async () => {
    await put('public/_redirects', '/a /\n/b /\n/c /\n/d /\n/e /\n');
    const few = await run({ urls: ['/a', '/b', '/c'], failOnMissing: true });
    expect(few).toMatchObject({ error: undefined, lines: ['Migration guard: all 3 old URL paths are covered.'] });
    const many = await run({ urls: ['/a', '/b', '/c', '/d', '/e'], failOnMissing: true });
    expect(many.error).toBeUndefined();
    expect(many.lines).toContain('5 old URLs redirect to the homepage, which Google may treat as missing pages: /a, /b, /c and 2 more');
    expect(many.report.problems).toHaveLength(1);
    expect(many.report.problems[0].keys).toHaveLength(5);
  });

  test('suggests the closest page in the message, the report and a block to paste; only for addresses safe to paste', async () => {
    const { lines, report } = await run({ urls: ['/career/', '/lost/', "/career.php", '/x/'] });
    expect(lines).toContain('Old URL not covered: /career/ (no page and no redirect). Closest page: /careers/');
    expect(lines).toContain('Old URL not covered: /lost/ (no page and no redirect)');
    expect(lines.filter((l) => l.startsWith('  '))).toEqual(["  '/career/': '/careers/',"]);
    expect(report.problems.map((p: { suggestion?: string }) => p.suggestion)).toEqual(['/careers/', undefined, '/careers/', undefined]);
  });

  test('the block to paste follows trailingSlash, lists an address once, and is left out where it would not work', async () => {
    const pasted = async (urls: string[], project: Partial<MigrationProject>) => (await run({ urls }, {}, '/', project)).lines.filter((l) => l.startsWith('  '));
    expect(await pasted(['/career/'], { trailingSlash: 'never' })).toEqual(["  '/career': '/careers',"]);
    expect(await pasted(['/career/'], { trailingSlash: 'always' })).toEqual(["  '/career/': '/careers/',"]);
    expect(await pasted(['/career', '/career/'], {})).toHaveLength(1);
    expect(await pasted(['/career/'], { adapter: '@astrojs/vercel', trailingSlash: 'ignore' })).toEqual([]);
    expect(await pasted(['/career/'], { adapter: '@astrojs/vercel', trailingSlash: 'always' })).toHaveLength(1);
  });

  test('nothing to paste for an old URL the baseline knows, or under a base, where the message still names the full path', async () => {
    await put('b.json', JSON.stringify({ version: 1, issues: ['migration-uncovered||/career/'] }));
    const known = await run({ urls: ['/career/', '/lost/'] }, { baseline: { path: 'b.json' } });
    expect(known.lines.join('\n')).not.toMatch(/Suggested|career/);
    const based = await run({ urls: ['/docs/career/'] }, {}, '/docs');
    expect(based.lines).toEqual(['Old URL not covered: /docs/career/ (no page and no redirect). Closest page: /docs/careers/']);
  });

  test('baseline: a known dead redirect is not reported again, a new one is', async () => {
    await put('public/_redirects', '/old/ /gone/ 301\n/old2/ /gone/ 301\n');
    await put('b.json', JSON.stringify({ version: 1, issues: ['migration-target||/old/'] }));
    const { report } = await run({ urls: ['/old/', '/old2/'] }, { baseline: { path: 'b.json' } });
    expect(report.problems.map((p: { page: string; known: boolean }) => [p.page, p.known])).toEqual([['/old/', true], ['/old2/', false]]);
  });
});

describe('a real Astro build', () => {
  const html = (title: string) => `<html lang="en"><head><title>${title}</title></head><body><h1>${title}</h1></body></html>`;
  // Astro resolves its own packages from the project, so these projects live inside this package.
  beforeEach(async () => {
    await rm(root, { recursive: true, force: true });
    root = await mkdtemp(fileURLToPath(new URL('./fixtures/tmp-', import.meta.url)));
  });
  const buildSite = async (astro: Parameters<typeof build>[0], urls: string[]) => {
    await put('package.json', '{"type":"module"}');
    await put('src/pages/index.astro', html('Home'));
    await put('src/pages/about.astro', html('About'));
    await build({
      root, site: 'https://example.com', logLevel: 'silent', ...astro,
      integrations: [seo({ indexable: true, audit: false, linkCheck: false, report: { github: false, json: 'r.json' }, migration: { urls } })],
    });
    const { problems } = JSON.parse(await readFile(join(root, 'r.json'), 'utf8')) as { problems: { rule: string; page: string }[] };
    return problems.map((p) => `${p.rule} ${p.page}`);
  };

  test('static redirects: built redirect pages are followed, also for 302 and dynamic ones, and the sitemap is left alone', async () => {
    // Only here: Astro 6 cannot build a `[slug]` page with `trailingSlash: 'always'` and `format: 'file'`.
    await put('src/pages/news/[slug].astro', `---\nexport const getStaticPaths = () => [{ params: { slug: 'hello' } }];\n---\n${html('News')}`);
    const redirects = { '/old': '/gone', '/ok': '/about', '/temp': { status: 302 as const, destination: '/gone' }, '/ext': 'https://other.test/x', '/sitemap.xml': '/sitemap-index.xml', '/post/[slug]': '/news/[slug]' };
    const problems = await buildSite({ redirects }, ['/old/', '/ok/', '/temp/', '/ext/', '/sitemap.xml', '/post/hello/', '/post/lost/', '/about/', '/nothing/']);
    expect(problems.sort()).toEqual(['migration-target /old/', 'migration-target /post/lost/', 'migration-target /temp/', 'migration-uncovered /nothing/']);
  }, 60_000);

  test('with middleware: a target it may serve is left alone on a server, and reported on a static site', async () => {
    await put('src/middleware.ts', 'export const onRequest = (_: unknown, next: () => unknown) => next();');
    await put('server.mjs', 'export const createExports = () => ({});');
    const adapter: AstroIntegration = {
      name: 'test-adapter',
      hooks: {
        'astro:config:done': ({ setAdapter }) =>
          setAdapter({ name: 'test-adapter', serverEntrypoint: join(root, 'server.mjs'), supportedAstroFeatures: { staticOutput: 'stable', serverOutput: 'stable', hybridOutput: 'stable' } }),
      },
    };
    const redirects = { '/old': '/mw/x' };
    expect(await buildSite({ redirects, output: 'server', adapter }, ['/old/'])).toEqual([]);
    expect(await buildSite({ redirects }, ['/old/'])).toEqual(['migration-target /old/']);
  }, 60_000);

  test('with a base', async () => {
    const problems = await buildSite({ base: '/docs', redirects: { '/old': '/docs/about', '/bad': '/docs/gone' } }, ['/docs/old/', '/docs/bad/', '/docs/about/']);
    expect(problems).toEqual(['migration-target /docs/bad/']);
  }, 60_000);

  test.each(['always', 'never', 'ignore'] as const)('trailingSlash %s: a pasted suggestion covers the old URL in both formats', async (trailingSlash) => {
    for (const format of ['directory', 'file'] as const) {
      const problems = await buildSite({ trailingSlash, build: { format }, redirects: { '/about-us/': '/about/' } }, ['/about-us/', '/about/']);
      expect(problems, format).toEqual([]);
    }
  }, 60_000);
});
