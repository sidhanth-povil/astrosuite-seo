import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { parsePage } from '../src/build/html.js';
import { createClient, isSameSite, MAX_UNKNOWN_IN_A_ROW } from '../src/live/client.js';
import { run } from '../src/live/command.js';
import { isBlocked, isNoindexHeader, parseRobotsTxt } from '../src/live/robots.js';
import { PREVIEW_ROBOTS } from '../src/head.js';

const FAST = { retryDelayMs: 1, timeoutMs: 10_000 };
const SLOW_TEST = { timeout: 60_000 };

/** What an address answers: a status, headers and a body. A function can change its answer, or never give one. */
interface Reply {
  status?: number;
  headers?: Record<string, string>;
  body?: string | Buffer;
}
type Routes = Record<string, Reply | ((request: IncomingMessage, response: ServerResponse) => Reply | undefined)>;

const html = (body: string, head = ''): Reply => ({ headers: { 'content-type': 'text/html; charset=utf-8' }, body: `<html><head>${head}</head><body><main>${body}</main></body></html>` });
const to = (location: string, status = 301): Reply => ({ status, headers: { location } });
const xml = (tag: 'urlset' | 'sitemapindex', urls: string[]): Reply => ({
  headers: { 'content-type': 'application/xml' },
  body: `<?xml version="1.0"?><${tag}>${urls.map((url) => `<x><loc>${url}</loc></x>`).join('')}</${tag}>`,
});
const NOT_FOUND: Reply = { ...html('Not found', '<title>404</title>'), status: 404 };

let dir = '';
const servers: Server[] = [];
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'live-'));
});
afterEach(() => servers.splice(0).forEach((server) => (server.closeAllConnections(), server.close())));
afterAll(() => rm(dir, { recursive: true, force: true }));

interface TestSite {
  origin: string;
  requests: string[];
  /** The most requests that were open at the same time. */
  peak: () => number;
}

/** A real web server. `routes` gets its address, and `*` answers what has no route of its own. */
async function serve(routes: (origin: string) => Routes): Promise<TestSite> {
  const requests: string[] = [];
  let open = 0;
  let peak = 0;
  let table: Routes = {};
  const server = createServer((request, response) => {
    const path = request.url ?? '/';
    requests.push(path);
    open += 1;
    peak = Math.max(peak, open);
    response.on('close', () => (open -= 1));
    const route = table[path] ?? table['*'] ?? NOT_FOUND;
    const reply = typeof route === 'function' ? route(request, response) : route;
    if (reply) setTimeout(() => response.writeHead(reply.status ?? 200, reply.headers).end(reply.body), 2);
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  table = routes(origin);
  return { origin, requests, peak: () => peak };
}

const healthy = (origin: string): Routes => ({
  '/': html('Home', '<title>Home</title>'),
  '/about/': html('About', '<title>About</title>'),
  '/robots.txt': { headers: { 'content-type': 'text/plain' }, body: `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap-index.xml` },
  '/sitemap-index.xml': xml('sitemapindex', [`${origin}/sitemap-0.xml`]),
  '/sitemap-0.xml': xml('urlset', [`${origin}/`, `${origin}/about/`]),
});

async function check(url: string, ...args: string[]): Promise<{ code: number; output: string }> {
  let output = '';
  const code = await run(['check', url, ...args], (text) => (output += text), FAST);
  return { code, output };
}

let files = 0;
async function oldList(...urls: string[]): Promise<string[]> {
  const file = join(dir, `old-${(files += 1)}.txt`);
  await writeFile(file, urls.join('\n'));
  return ['--old-urls', file];
}

describe('a healthy site', () => {
  test('passes, and visits every page and old URL', async () => {
    const site = await serve((origin) => ({ ...healthy(origin), '/old/': to('/about/') }));
    const { code, output } = await check(site.origin, ...(await oldList('/old/', 'https://example.com/about/')));
    expect(output).toContain('0 errors, 0 warnings, 0 not checked.');
    expect(output).toContain('Pages in the sitemap (2 of 2 visited)');
    expect(output).toContain('Old URLs (2 of 2 visited; listed for example.com, checked on this site)');
    expect(code).toBe(0);
    expect(site.requests).toEqual(expect.arrayContaining(['/', '/about/', '/old/', '/robots.txt', '/sitemap-0.xml']));
  });

  test('asks for the same address once, and for a few at a time', async () => {
    const pages = Array.from({ length: 30 }, (_, i) => `/p${i}/`);
    // Answers only when five requests wait, and then a little later, so a sixth would be counted.
    let waiting: (() => void)[] = [];
    const together = (path: string) => (_request: IncomingMessage, response: ServerResponse) => {
      waiting.push(() => response.writeHead(200, { 'content-type': 'text/html' }).end(html(path).body));
      if (waiting.length < 5) return undefined;
      const ready = waiting;
      waiting = [];
      setTimeout(() => ready.forEach((answer) => answer()), 20);
      return undefined;
    };
    const site = await serve((origin) => ({
      ...healthy(origin),
      ...Object.fromEntries(pages.map((path) => [path, together(path)])),
      '/sitemap-0.xml': xml('urlset', pages.map((path) => `${origin}${path}`)),
    }));
    const { output } = await check(site.origin, ...(await oldList(...pages)));
    expect(output).toContain('0 errors, 0 warnings, 0 not checked.');
    expect(site.requests.filter((path) => path === '/p3/')).toHaveLength(1);
    expect(site.peak()).toBe(5);
  });

  test('visits a spread of the sitemap with --pages', async () => {
    const site = await serve((origin) => ({ ...healthy(origin), '*': html('x'), '/sitemap-0.xml': xml('urlset', Array.from({ length: 100 }, (_, i) => `${origin}/p${i}/`)) }));
    const { output } = await check(site.origin, '--pages', '4');
    expect(output).toContain('(4 of 100 visited)');
    expect(site.requests.filter((path) => /^\/p\d+\/$/.test(path)).sort()).toEqual(['/p0/', '/p25/', '/p50/', '/p75/']);
  });
});

describe('old URLs', () => {
  const problems = async (routes: Routes, ...urls: string[]) => {
    const site = await serve((origin) => ({ ...healthy(origin), ...routes }));
    return { ...(await check(site.origin, ...(await oldList(...urls)))), site };
  };

  test('reports a missing page, a redirect to a missing page, a server error and a loop', async () => {
    const { code, output } = await problems(
      { '/moved/': to('/gone/'), '/crash/': { status: 500 }, '/a/': to('/b/'), '/b/': to('/a/'), '/fine/': to('/about/') },
      '/nope/', '/moved/', '/crash/', '/a/', '/fine/',
    );
    expect(output).toContain('✗ /nope/ answers 404');
    expect(output).toContain('✗ /moved/ redirects to /gone/, which answers 404');
    expect(output).toContain('✗ /crash/ answers 500');
    expect(output).toContain('✗ /a/ redirects in a loop');
    expect(output).not.toContain('/fine/');
    expect(output).toContain('4 errors');
    expect(code).toBe(1);
  });

  test('follows the redirect pages of a static Astro build', async () => {
    const page = (path: string) => html('', `<meta http-equiv="refresh" content="0;url=${path}"><meta name="robots" content="noindex">`);
    const { output } = await problems({ '/old/': page('/about/'), '/bad/': page('/gone/') }, '/old/', '/bad/');
    expect(output).not.toContain('/old/');
    expect(output).toContain('✗ /bad/ redirects to /gone/, which answers 404');
  });

  test('is not fooled by a host that answers every address with the same page', async () => {
    const { code, output } = await problems({ '*': html('Home', '<title>Home</title>'), '/real/': html('A real page') }, '/nope/', '/real/', '/');
    expect(output).toContain('✗ /nope/ shows the same page as an address that does not exist');
    expect(output).not.toContain('✗ /real/');
    expect(output).not.toContain('✗ / ');
    expect(output).toContain('! A page that does not exist answers 200 instead of answering 404');
    expect(code).toBe(1);
  });

  test('is not fooled by a redirect to a "not found" page that answers 200', async () => {
    const { output } = await problems({ '*': to('/404/'), '/404/': html('Nothing here') }, '/nope/', '/about/');
    expect(output).toContain('✗ /nope/ shows the same page as an address that does not exist');
    expect(output).not.toContain('✗ /about/');
  });

  test('warns about temporary redirects, and about more than three that end at the homepage', async () => {
    const home = { '/1/': to('/'), '/2/': to('/'), '/3/': to('/'), '/4/': to('/') };
    const { code, output } = await problems({ ...home, '/temp/': to('/about/', 302) }, '/1/', '/2/', '/3/', '/4/', '/temp/');
    expect(output).toContain('! 4 old URLs lead to the homepage, which Google may treat as missing pages: /1/, /2/, /3/ and 1 more');
    expect(output).toContain('! 1 old URL redirects as a temporary move (302, 303 or 307); use 301 or 308: /temp/');
    expect(code).toBe(0);
    expect((await problems(home, '/1/', '/2/', '/3/', '/')).output).toContain('0 warnings');
  });

  test('a redirect to a place on the homepage ends at the homepage', async () => {
    const { output } = await problems({ '/1/': to('/#a'), '/2/': to('/#b'), '/3/': to('/#c'), '/4/': to('/#d') }, '/1/', '/2/', '/3/', '/4/');
    expect(output).toContain('! 4 old URLs lead to the homepage');
  });

  test('a copy of the homepage is a page, also when missing pages redirect to the homepage', async () => {
    const { output } = await problems({ '*': to('/'), '/index.html': healthy('')['/'] as Reply }, '/index.html');
    expect(output).toContain('! A page that does not exist redirects to / instead of answering 404');
    expect(output).toContain('0 errors, 1 warning,');
  });

  test('a "not found" page that repeats the address is still recognised', async () => {
    const lost = (request: IncomingMessage) => html(`Sorry, ${request.url} was not found`);
    const { output } = await problems({ '*': lost }, '/gone/', '/about/');
    expect(output).toContain('✗ /gone/ shows the same page as an address that does not exist');
    expect(output).not.toContain('✗ /about/');
  });

  test.each<[string, Routes, string]>([
    ['changes every time', { '*': () => html(String(Math.random())) }, 'answers 200 with a page that keeps changing'],
    ['is plain text', { '*': { headers: { 'content-type': 'text/plain' }, body: 'Not Found' } }, 'answers 200 with a page that keeps changing'],
    ['fails', { '*': { status: 503 } }, 'temporarily unavailable (503), so a missing page can look like a real one'],
  ])('does not pass when the page for a missing address %s', async (_name, routes, message) => {
    const { code, output } = await problems(routes, '/about/');
    expect(output).toContain(message);
    expect(code).toBe(2);
  });

  test('says so when a host refuses what it does not have, as some file hosts do', async () => {
    const refuse = { '*': { status: 403 } };
    const dead = await problems(refuse, '/gone/', '/about/', '/');
    expect(dead.output).toContain('? Not checked: /gone/: access was refused (403)');
    expect(dead.output).toContain('those refused above may be missing pages');
    expect(dead.code).toBe(2);
    expect((await problems(refuse, '/about/')).code).toBe(0);
  });

  test('keeps the query of an old URL: /?p=12 is a page, not the homepage', async () => {
    const list = ['/?p=1', '/?p=2', '/?p=3', 'https://example.com/?p=4'];
    const { output, site } = await problems({ '*': html('Home'), '/?p=3': to('/about/') }, ...list, '/?p=5');
    expect(site.requests).toEqual(expect.arrayContaining(['/?p=1', '/?p=4']));
    expect(output).toContain('5 of 5 visited');
    expect(output).toContain('! 4 old URLs lead to the homepage, which Google may treat as missing pages: /?p=1, /?p=2, /?p=4 and 1 more');
  });

  test('one old URL whose query picked its page is enough to warn when it shows the homepage', async () => {
    const { code, output } = await problems({ '*': html('Home') }, '/?p=12', '/about/');
    expect(output).toContain('! 1 old URL leads to the homepage, which Google may treat as a missing page: /?p=12');
    expect(code).toBe(0);
  });

  test('names only the old URLs with a page query when few lead to the homepage', async () => {
    const { output } = await problems({ '/1/': to('/'), '/?utm_source=mail': html('Home'), '/?cat=3': html('Home'), '/?page_id=4': to('/about/') }, '/1/', '/?utm_source=mail', '/?cat=3', '/?page_id=4');
    expect(output).toContain('! 1 old URL leads to the homepage, which Google may treat as a missing page: /?cat=3');
  });

  test('up to three ordinary old URLs may lead to the homepage', async () => {
    const { output } = await problems({ '/1/': to('/'), '/2/': to('/'), '/?utm_source=mail': html('Home') }, '/1/', '/2/', '/?utm_source=mail');
    expect(output).not.toContain('to the homepage');
  });

  test('warns when an old URL in a folder shows the same page as without its query', async () => {
    const { code, output, site } = await problems({ '/blog/': html('Blog'), '/blog/?p=12': html('Blog'), '/blog/?cat=3': html('Blog') }, '/blog/?p=12', '/blog/?cat=3');
    expect(output).toContain('! 2 old URLs show the same page as without the query, so the old pages may be lost: /blog/?p=12, /blog/?cat=3');
    expect(site.requests.filter((path) => path === '/blog/')).toHaveLength(1);
    expect(code).toBe(0);
  });

  test('says so when the address without the query could not be checked', async () => {
    const { code, output } = await problems({ '/blog/': { status: 503 }, '/blog/?p=12': html('Blog') }, '/blog/?p=12', '/about/');
    expect(output).toContain('? Not checked: /blog/: temporarily unavailable (503)');
    expect(code).toBe(2);
  });

  test('a query that still leads to its own page is fine', async () => {
    const routes = { '/blog/': html('Blog'), '/blog/?p=1': to('/about/'), '/blog/?p=2': html('A post'), '/blog/?utm_source=mail': html('Blog') };
    const { output } = await problems(routes, '/blog/?p=1', '/blog/?p=2', '/blog/?utm_source=mail');
    expect(output).not.toContain('without the query');
  });

  test('a missing or homepage old URL with a query is reported once', async () => {
    const { output } = await problems({ '/?p=12': html('Home', '<title>Home</title>'), '/gone/?p=1': NOT_FOUND }, '/?p=12', '/gone/?p=1');
    expect(output).toContain('✗ /gone/?p=1 answers 404');
    expect(output).toContain('1 old URL leads to the homepage');
    expect(output).not.toContain('without the query');
  });

  test('does not pass when every old URL leads to another site', async () => {
    const { code, output } = await problems({ '/a/': to('https://exmaple.test/a/'), '/b/': to('https://exmaple.test/b/') }, '/a/', '/b/');
    expect(output).toContain('2 old URLs lead to another site: /a/ to https://exmaple.test/a/, /b/ to https://exmaple.test/b/');
    expect(code).toBe(2);
  });

  test('warns about a redirect that robots.txt keeps Google from seeing', async () => {
    const robots: Reply = { headers: { 'content-type': 'text/plain' }, body: 'User-agent: *\nDisallow: /old' };
    const { output } = await problems({ '/robots.txt': robots, '/old/': to('/about/'), '/old-but-here/': html('Here') }, '/old/', '/old-but-here/', '/about/');
    expect(output).toContain('! robots.txt blocks 1 old URL that redirects, so Google does not see where to: /old/');
  });

  test('a line that is not an address is named, and never becomes part of a host name', async () => {
    const asked: string[] = [];
    const page = () => new Response('<title>Home</title>', { headers: { 'content-type': 'text/html' } });
    const fetchUrl = async (input: unknown) => (asked.push(String(input)), page());
    let output = '';
    const list = await oldList('Note: pages of the old site', 'x:.evil.test/a', 'mailto:a@example.com', '/');
    await run(['check', 'https://example.com', ...list], (text) => (output += text), { ...FAST, fetch: fetchUrl as typeof fetch });
    expect(output).toContain('? Not checked: 3 lines of the list are not a web address');
    expect(asked.map((url) => new URL(url).hostname).filter((host) => !['example.com', 'www.example.com'].includes(host))).toEqual([]);
    const site = await serve(healthy);
    expect((await check(site.origin, ...(await oldList('Note: nothing else')))).code).toBe(2);
    expect((await check(site.origin, ...(await oldList('Note: a', 'Note: b', '/about/')))).code).toBe(2);
    expect((await check(site.origin, ...(await oldList('Note: a', '/', '/about/')))).code).toBe(0);
  });

  test('does not visit another site, also not through a path that looks like one', async () => {
    const other = await serve(() => ({ '*': html('Other') }));
    const { code, output, site } = await problems({ '/shop/': to(`${other.origin}/shop/`) }, '/shop/', `${other.origin}//127.0.0.1/x/`);
    expect(output).toContain(`? Not checked: 1 old URL leads to another site: /shop/ to ${other.origin}/shop/`);
    expect(output).toContain('✗ //127.0.0.1/x/ answers 404');
    expect(site.requests).toContain('//127.0.0.1/x/');
    expect(other.requests).toEqual([]);
    expect(code).toBe(1);
  });

  test('reads a redirect written in UTF-8', async () => {
    const { output } = await problems({ '/cafe/': to(Buffer.from('/café/').toString('latin1')), '/caf%C3%A9/': html('Café') }, '/cafe/');
    expect(output).toContain('0 errors, 0 warnings');
  });
});

describe('what could not be checked', () => {
  const FINE = ['/1/', '/2/', '/3/', '/4/', '/5/', '/6/'];

  test('a refusal is not called broken', async () => {
    const challenge: Reply = { ...html('Just a moment'), headers: { 'content-type': 'text/html', 'cf-mitigated': 'challenge' } };
    const site = await serve((origin) => ({ ...healthy(origin), '/a/': { status: 403 }, '/b/': { status: 429 }, '/c/': { status: 401 }, '/d/': { status: 503 }, '/e/': challenge, ...Object.fromEntries(FINE.map((path) => [path, html(path)])) }));
    const { code, output } = await check(site.origin, ...(await oldList('/a/', '/b/', '/c/', '/d/', '/e/', ...FINE)));
    expect(output).toContain('? Not checked: /a/: access was refused (403)');
    expect(output).toContain('? Not checked: /e/: it shows a bot check');
    expect(output).toContain('0 errors, 0 warnings, 5 not checked.');
    expect(code).toBe(0);
  });

  test('never passes when no old URL could be checked', async () => {
    const site = await serve((origin) => ({ ...healthy(origin), '/a/': { status: 403 } }));
    const { code, output } = await check(site.origin, ...(await oldList('/a/')));
    expect(output).toContain('Too much could not be checked');
    expect(code).toBe(2);
  });

  test('does not pass when half of the pages refuse', async () => {
    const site = await serve((origin) => ({ ...healthy(origin), '/about/': { status: 403 } }));
    expect((await check(site.origin)).code).toBe(2);
  });

  test('an answer without a page (202) is a bot check, not a page', async () => {
    const site = await serve((origin) => ({ ...healthy(origin), '/about/': { status: 202 } }));
    expect((await check(site.origin)).output).toContain('? Not checked: /about/: it answered without a page, as bot checks do (202)');
  });

  test('stops asking a site that keeps refusing, and does not pass', async () => {
    const urls = Array.from({ length: 200 }, (_, i) => `/x${i}/`);
    const site = await serve((origin) => ({ ...healthy(origin), ...Object.fromEntries(urls.map((url) => [url, { status: 403 }])) }));
    const { code, output } = await check(site.origin, ...(await oldList('/about/', ...urls)));
    expect(site.requests.filter((path) => path.startsWith('/x')).length).toBeLessThan(MAX_UNKNOWN_IN_A_ROW + 5);
    expect(output).toMatch(/Stopped after 10 addresses in a row could not be checked; 1\d\d not visited/);
    expect(code).toBe(2);
  });

  test('goes on when refusals are not in a row', async () => {
    const urls = Array.from({ length: 60 }, (_, i) => `/x${i}/`);
    const site = await serve((origin) => ({ ...healthy(origin), ...Object.fromEntries(urls.map((url, i) => [url, i % 3 === 0 ? { status: 403 } : html(url)])) }));
    const { code, output } = await check(site.origin, ...(await oldList(...urls)));
    expect(output).toContain('Old URLs (60 of 60 visited');
    expect(output).toContain('20 not checked.');
    expect(code).toBe(0);
  });

  test('gives up on a page that is too large', SLOW_TEST, async () => {
    const megabyte = new Uint8Array(1024 * 1024).fill(97);
    let sent = 0;
    const body = () => new ReadableStream({ pull: (controller) => ((sent += 1) > 60 ? controller.close() : controller.enqueue(megabyte)) });
    const visit = await createClient({ ...FAST, timeoutMs: 20_000, fetch: async () => ((sent = 0), new Response(body(), { headers: { 'content-type': 'text/html' } })) }).visit('https://example.com/');
    expect(visit).toMatchObject({ kind: 'unknown', reason: 'it is larger than 10 MB' });
  });

  test('waits as long as the site asks before it tries again, and does not repeat a name that does not exist', SLOW_TEST, async () => {
    const times: number[] = [];
    const site = await serve(() => ({ '/': () => (times.push(Date.now()) === 1 ? { status: 429, headers: { 'retry-after': '1' } } : html('Home')) }));
    expect(await createClient(FAST).visit(`${site.origin}/`)).toMatchObject({ kind: 'page', status: 200 });
    expect((times[1] ?? 0) - (times[0] ?? 0)).toBeGreaterThanOrEqual(950);
    let asked = 0;
    const missing = async () => ((asked += 1), Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })));
    await createClient({ ...FAST, fetch: missing }).visit('https://example.com/');
    expect(asked).toBe(1);
  });

  test('a robots.txt that refuses is named', async () => {
    const site = await serve((origin) => ({ ...healthy(origin), '/robots.txt': { status: 403 } }));
    expect((await check(site.origin)).output).toContain('? Not checked: /robots.txt: access was refused (403)');
  });

  test('gives up on an address that never answers, or never ends', SLOW_TEST, async () => {
    const site = await serve((origin) => ({
      ...healthy(origin),
      ...Object.fromEntries(FINE.map((path) => [path, html(path)])),
      '/silent/': () => undefined,
      '/endless/': (_request, response) => {
        response.writeHead(200, { 'content-type': 'text/html' });
        const timer = setInterval(() => response.write('<p>more</p>'), 5);
        response.on('close', () => clearInterval(timer));
        return undefined;
      },
    }));
    let output = '';
    const code = await run(['check', site.origin, ...(await oldList('/silent/', '/endless/', ...FINE))], (text) => (output += text), { retryDelayMs: 1, timeoutMs: 1_500 });
    expect(output).toContain('? Not checked: /silent/: it did not answer in time');
    expect(output).toContain('? Not checked: /endless/: it did not answer in time');
    expect(code).toBe(0);
  });

  test('tries once more after an error that passes', async () => {
    let asked = 0;
    const site = await serve((origin) => ({ ...healthy(origin), '/about/': () => ((asked += 1) === 1 ? { status: 502 } : html('About')) }));
    expect((await check(site.origin)).output).toContain('0 errors, 0 warnings, 0 not checked.');
    expect(asked).toBe(2);
  });

  test('a homepage that refuses, or leads to a login elsewhere, is exit code 2', async () => {
    const refusing = await serve(() => ({ '*': { status: 403 } }));
    expect(await check(refusing.origin)).toMatchObject({ code: 2, output: expect.stringContaining('could not be checked: access was refused (403)') });
    const login = await serve(() => ({ '*': to('https://vercel.com/sso-api?url=x', 302) }));
    expect(await check(login.origin)).toMatchObject({ code: 2, output: expect.stringContaining('leads to another site, https://vercel.com/sso-api') });
  });

  test('a sitemap that refuses is exit code 2, because only the homepage was checked', async () => {
    const site = await serve((origin) => ({ ...healthy(origin), '/sitemap-index.xml': { status: 403 } }));
    const { code, output } = await check(site.origin);
    expect(output).toContain('? Not checked: Sitemap');
    expect(code).toBe(2);
  });

  test('a homepage with an error is an error', async () => {
    const site = await serve(() => ({ '*': { status: 500 } }));
    expect(await check(site.origin)).toMatchObject({ code: 1, output: expect.stringContaining('✗ The homepage answers 500') });
  });
});

describe('open to Google', () => {
  const output = async (routes: Routes) => {
    const site = await serve((origin) => ({ ...healthy(origin), ...routes }));
    return check(site.origin);
  };
  const tag = (attributes: string) => html('Home', `<meta ${attributes}>`);

  test('reports a hidden homepage, and how it is hidden', async () => {
    expect(await output({ '/': tag('name="robots" content="noindex"') })).toMatchObject({ code: 1, output: expect.stringContaining('✗ The homepage is hidden from Google: a robots meta tag says noindex') });
    const preview = Object.entries(PREVIEW_ROBOTS).map(([name, value]) => `${name}="${value}"`).join(' ');
    expect((await output({ '/': tag(preview) })).output).toContain('it was built as a preview, so astrosuite-seo added noindex');
    const header = { ...html('Home'), headers: { 'content-type': 'text/html', 'x-robots-tag': 'noindex' } };
    expect((await output({ '/': header })).output).toContain('the X-Robots-Tag header says noindex');
  });

  test('reports a blocked site once, and a blocked or hidden page by itself', async () => {
    const robots = (body: string): Reply => ({ headers: { 'content-type': 'text/plain' }, body });
    const blocked = await output({ '/robots.txt': robots('User-agent: *\nDisallow: /') });
    expect(blocked.output).toContain('✗ robots.txt blocks Google from the homepage');
    expect(blocked.output).toContain('1 error,');
    const hidden = tag('name="robots" content="noindex"');
    expect((await output({ '/': hidden, '/about/': hidden })).output).toContain('1 error,');
    expect((await output({ '/robots.txt': robots('User-agent: *\nDisallow: /about') })).output).toContain('✗ /about/ is blocked by robots.txt');
    const asHtml = await output({ '/robots.txt': { ...robots('User-agent: *\nDisallow: /'), headers: { 'content-type': 'text/html' } } });
    expect(asHtml.output).toContain('✗ robots.txt blocks Google from the homepage');
    expect((await output({ '/about/': html('About', '<meta name="robots" content="noindex">') })).output).toContain('✗ /about/ is hidden from Google: a robots meta tag says noindex');
  });

  test('looks at the page that a redirect in the sitemap leads to', async () => {
    const hidden = { ...html('About'), headers: { 'content-type': 'text/html', 'x-robots-tag': 'noindex' } };
    const site = (robots: string) => serve((origin) => ({ ...healthy(origin), '/about': to('/about/'), '/us': to('/about/'), '/about/': hidden, '/robots.txt': { body: robots }, '/sitemap-index.xml': xml('urlset', [`${origin}/about`, `${origin}/us`]) }));
    const text = (await check((await site('User-agent: *\nDisallow: /about/')).origin)).output;
    expect(text).toContain('✗ /about/ is hidden from Google: the X-Robots-Tag header says noindex');
    expect(text).toContain('✗ /about/ is blocked by robots.txt');
    expect(text).toContain('2 errors, 2 warnings,');
  });

  test('reads a homepage that does not say what it is', async () => {
    expect((await output({ '/': { body: '<html><head><meta name="robots" content="noindex"></head></html>' } })).output).toContain('a robots meta tag says noindex');
  });

  test('a robots.txt that leads nowhere is named', async () => {
    for (const location of ['/robots.txt', 'https://other.test/robots.txt']) {
      expect((await output({ '/robots.txt': to(location) })).output).toContain('? Not checked: /robots.txt: it redirects in a loop or to another site');
    }
  });

  test('a failing robots.txt is an error, a missing one is fine', async () => {
    expect((await output({ '/robots.txt': { status: 500 } })).output).toContain('✗ /robots.txt answers 500');
    expect((await output({ '/robots.txt': NOT_FOUND })).output).toContain('0 errors, 0 warnings');
  });
});

describe('the sitemap', () => {
  const output = async (routes: (origin: string) => Routes) => (await check((await serve((origin) => ({ ...healthy(origin), ...routes(origin) }))).origin)).output;

  test('reports listed pages that are gone or that redirect', async () => {
    const text = await output((origin) => ({ '/sitemap-0.xml': xml('urlset', [`${origin}/gone/`, `${origin}/about`, `${origin}/about/`]), '/about': to('/about/', 308) }));
    expect(text).toContain('✗ /gone/ answers 404');
    expect(text).toContain('! /about redirects to /about/; list the final address instead');
    expect(text).toContain('1 error, 1 warning');
  });

  test('reports a sitemap that is missing, empty or lists another site', async () => {
    expect(await output(() => ({ '/sitemap-index.xml': NOT_FOUND }))).toContain('! No sitemap found at');
    expect(await output(() => ({ '/sitemap-0.xml': xml('urlset', []) }))).toContain('! The sitemap lists no pages');
    const other = await output(() => ({ '/sitemap-0.xml': xml('urlset', ['https://example.com/about/', 'https://example.com/gone/']) }));
    expect(other).toContain('! The sitemap lists pages of example.com, not of this site; the same paths were checked here');
    expect(other).toContain('✗ /gone/ answers 404');
  });

  test('reads the sitemap that robots.txt names', async () => {
    const text = await output((origin) => ({ '/robots.txt': { body: `Sitemap: ${origin}/own.xml` }, '/own.xml': xml('urlset', [`${origin}/gone/`]) }));
    expect(text).toContain('✗ /gone/ answers 404');
    expect(text).toContain('(1 of 1 visited)');
  });

  test.each<[string, Reply]>([
    ['fails', { status: 500 }],
    ['is on another site', to('https://cdn.test/sitemap.xml')],
    ['redirects in a loop', to('/sitemap-0.xml')],
  ])('does not pass when a sitemap file %s', async (_name, reply) => {
    const site = await serve((origin) => ({ ...healthy(origin), '/sitemap-0.xml': reply }));
    const { code, output: text } = await check(site.origin);
    expect(text).toContain('? Not checked: Sitemap');
    expect(code).toBe(2);
  });

  test('one sitemap file that can not be read is listed, and the rest still counts', async () => {
    for (const blog of [(_: string) => 'https://blog.test/sitemap.xml', (origin: string) => `${origin}/blog.xml`]) {
      const site = await serve((origin) => ({ ...healthy(origin), '/blog.xml': { status: 503 }, '/robots.txt': { body: `Sitemap: ${origin}/sitemap-0.xml\nSitemap: ${blog(origin)}` } }));
      const { code, output: text } = await check(site.origin);
      expect(text).toContain('? Not checked: Sitemap');
      expect(text).toContain('(2 of 2 visited)');
      expect(code).toBe(0);
    }
  });

  test('reads every sitemap when the homepage sends visitors on to their language', async () => {
    const text = await output((origin) => ({
      '/': to('/en/', 302), '/en/': html('Home'), '/robots.txt': { body: `Sitemap: ${origin}/en/sitemap.xml\nSitemap: ${origin}/fr/sitemap.xml` },
      '/en/sitemap.xml': xml('urlset', [`${origin}/en/`]), '/fr/sitemap.xml': xml('urlset', [`${origin}/fr/gone/`, `${origin}/en/`]),
    }));
    expect(text).toContain('✗ /fr/gone/ answers 404');
    expect(text).toContain('(2 of 2 visited)');
  });

  test('names the failing sitemap of a site in a folder', async () => {
    const site = await serve((origin) => ({ ...healthy(origin), '/proj/': html('Project'), '/proj/sitemap-index.xml': { status: 500 } }));
    expect((await check(`${site.origin}/proj/`)).output).toMatch(/\? Not checked: Sitemap .*\/proj\/sitemap-index.xml: it answers 500/);
  });

  test('a listed page that shows the homepage is a warning when missing pages do too', async () => {
    const { '/': home = {} } = healthy('');
    const site = await serve((origin) => ({ ...healthy(origin), '*': home, '/sitemap-0.xml': xml('urlset', [`${origin}/en/`, `${origin}/about/`]) }));
    const { code, output: text } = await check(site.origin, ...(await oldList('/index.html', '/index.html?a=1')));
    expect(text).toContain('! /en/ shows the homepage, as every address that does not exist does here');
    expect(text).toContain('0 errors, 2 warnings, 0 not checked.');
    expect(code).toBe(0);
  });

  test('says when a missing page can not be recognised', async () => {
    const text = await output((origin) => ({ '*': { status: 403 }, '/sitemap-0.xml': xml('urlset', [`${origin}/`, `${origin}/about/`, `${origin}/gone/`]) }));
    expect(text).toContain('? Not checked: /gone/: access was refused (403)');
    expect(text).toContain('those refused above may be missing pages');
  });

  test('names a sitemap that robots.txt puts on another host', async () => {
    const text = await output(() => ({ '/robots.txt': { body: 'Sitemap: https://cdn.test/map.xml\nSitemap: x:.evil.test/a' } }));
    expect(text).toContain('? Not checked: Sitemap https://cdn.test/map.xml: it is on another site, which was not visited');
    expect(text).not.toContain('evil');
  });

  test('reads a sitemap sent as HTML, as a .gz file or as plain text', async () => {
    const replies: ((origin: string) => Reply)[] = [
      (origin) => ({ ...xml('urlset', [`${origin}/gone/`]), headers: { 'content-type': 'text/html' } }),
      (origin) => ({ headers: { 'content-type': 'application/gzip' }, body: gzipSync(xml('urlset', [`${origin}/gone/`]).body ?? '') }),
      (origin) => ({ headers: { 'content-type': 'text/plain' }, body: `${origin}/gone/\n` }),
    ];
    for (const reply of replies) expect(await output((origin) => ({ '/sitemap-0.xml': reply(origin) }))).toContain('✗ /gone/ answers 404');
  });

  test('reports a listed page that is gone on a host that answers every address', async () => {
    const text = await output((origin) => ({ '*': html('Lost'), '/sitemap-0.xml': xml('urlset', [`${origin}/gone/`, `${origin}/about/`]) }));
    expect(text).toContain('✗ /gone/ shows the same page as an address that does not exist');
    expect(text).toContain('1 error,');
  });

  test.each(['/proj', '/proj/'])('a site in the folder %s is checked with its own sitemap', async (folder) => {
    const site = await serve((origin) => ({ ...healthy(origin), [folder]: html('Project'), '/proj/sitemap-index.xml': xml('urlset', [`${origin}/proj/gone/`]) }));
    const { output: text } = await check(`${site.origin}${folder}`);
    expect(text).toContain('✗ /proj/gone/ answers 404');
    expect(text).toContain('(1 of 1 visited)');
  });

  test('reads a sitemap of any size, and stops after ten files that do not answer', SLOW_TEST, async () => {
    const many = Array.from({ length: 200_000 }, (_, i) => `/p${i}/`);
    const site = await serve((origin) => ({ ...healthy(origin), '*': html('x'), '/sitemap-0.xml': xml('urlset', many.map((path) => `${origin}${path}`)) }));
    expect((await check(site.origin, '--pages', '2')).output).toContain('(2 of 200000 visited)');
    const stuck = await serve((origin) => ({ ...healthy(origin), '/sitemap-index.xml': xml('sitemapindex', [`${origin}/sitemap-0.xml`, ...Array.from({ length: 40 }, (_, i) => `${origin}/s${i}.xml`)]), '*': { status: 403 } }));
    const { code, output: text } = await check(stuck.origin);
    expect(text).toContain('? Not checked: 30 more sitemap files');
    expect(code).toBe(2);
  });

  test('a page that refreshes itself is not a loop', async () => {
    const site = await serve((origin) => ({ ...healthy(origin), '/about/': html('About', '<meta http-equiv="refresh" content="1;url=/about/">') }));
    expect((await check(site.origin)).output).toContain('0 errors, 0 warnings, 0 not checked.');
  });

  test('finds sitemap.xml when robots.txt names none', async () => {
    const text = await output((origin) => ({ '/robots.txt': NOT_FOUND, '/sitemap-index.xml': NOT_FOUND, '/sitemap.xml': xml('urlset', [`${origin}/gone/`]) }));
    expect(text).toContain('✗ /gone/ answers 404');
  });

  test('ends on a sitemap index that lists itself, and on one without end', async () => {
    const self = await output((origin) => ({ '/sitemap-index.xml': xml('sitemapindex', [`${origin}/sitemap-index.xml`, `${origin}/sitemap-0.xml`]) }));
    expect(self).toContain('2 of 2 visited');
    expect(self).toContain('0 warnings');
    let n = 0;
    const endless = await output((origin) => ({ '/sitemap-index.xml': xml('sitemapindex', [`${origin}/s/`]), '*': (request) => (request.url?.startsWith('/s') ? xml('sitemapindex', [`${origin}/s${(n += 1)}/`]) : NOT_FOUND) }));
    expect(endless).toContain('! The sitemap has more than 50 files; the rest was not read.');
  });
});

describe('the address', () => {
  /** Answers for whole addresses, since a test server has no domain name. */
  const address = async (url: string, routes: Record<string, Response | string>) => {
    const fetchUrl = async (input: unknown) => {
      const reply = routes[String(input)];
      if (typeof reply === 'string') throw Object.assign(new TypeError('fetch failed'), { cause: { code: reply } });
      return reply?.clone() ?? new Response('', { status: 404 });
    };
    let output = '';
    await run(['check', url], (text) => (output += text), { ...FAST, fetch: fetchUrl as typeof fetch });
    return output.slice(output.indexOf('Address'), output.indexOf('Open to Google'));
  };
  const page = new Response('<title>Home</title>', { headers: { 'content-type': 'text/html' } });
  const move = (location: string, status = 301) => new Response(null, { status, headers: { location } });
  const HOME = 'https://example.com/';

  test('is fine when http and www lead to the site', async () => {
    const routes = { [HOME]: page, 'http://example.com/': move(HOME), 'https://www.example.com/': move(HOME, 308) };
    expect(await address('example.com', routes)).toContain('✓ No problems');
    const www = { 'https://www.example.com/': page, 'http://www.example.com/': move('https://www.example.com/'), 'https://example.com/': move('https://www.example.com/') };
    expect(await address('example.com', www)).toContain('✓ No problems');
  });

  test('a homepage that sends visitors on to their language is fine', async () => {
    const routes = { [HOME]: move('/en/', 302), 'https://example.com/en/': page, 'http://example.com/': move(HOME), 'https://www.example.com/': move(HOME) };
    expect(await address(HOME, routes)).toContain('✓ No problems');
    expect(await address(HOME, { ...routes, 'http://example.com/': move(HOME, 307) })).toContain('! http://example.com/ redirects with a temporary 307');
    const site = await serve((origin) => ({ ...healthy(origin), '/': to('/en/', 302), '/en/': html('Home'), '/old/': to('/') }));
    expect((await check(site.origin, ...(await oldList('/', '/old/')))).output).not.toContain('temporary');
  });

  test('warns when they do not', async () => {
    const twice = await address(HOME, { [HOME]: page, 'http://example.com/': page, 'https://www.example.com/': page });
    expect(twice).toContain('! http://example.com/ shows the site without redirecting to https://example.com/');
    expect(twice).toContain('! https://www.example.com/ shows the site without redirecting to https://example.com/');
    const mixed = await address(HOME, { [HOME]: page, 'http://example.com/': move(HOME, 302), 'https://www.example.com/': 'ENOTFOUND' });
    expect(mixed).toContain('! http://example.com/ redirects with a temporary 302; use 301 or 308');
    expect(mixed).toContain('! https://www.example.com/ does not work: the address does not exist (no DNS record)');
    const WWW = 'https://www.example.com/';
    expect(await address(WWW, { [WWW]: page, 'http://www.example.com/': move(WWW), [HOME]: 'ENOTFOUND' })).toContain('! https://example.com/ does not work');
    expect(await address(HOME, { [HOME]: page, 'http://example.com/': move(HOME), 'https://www.example.com/': move('https://parked.test/') })).toContain('leads to https://parked.test/, not to https://example.com/');
    expect(await address('http://example.com', { 'http://example.com/': page, 'http://www.example.com/': move('http://example.com/') })).toContain('! http://example.com/ does not redirect to https');
  });

  test('a site in a folder is asked for in its folder', async () => {
    const PROJECT = 'https://user.github.io/proj/';
    const routes = { [PROJECT]: page, 'http://user.github.io/proj/': move(PROJECT) };
    expect(await address(PROJECT, routes)).toBe(`Address (http and www of ${PROJECT})\n  ✓ No problems\n\n`);
    expect(await address(PROJECT, { [PROJECT]: page, 'http://user.github.io/proj/': page })).toContain('! http://user.github.io/proj/ shows the site without redirecting');
  });

  test('leaves an address with a port alone', async () => {
    expect(await address('https://example.com:8443', { 'https://example.com:8443/': page })).toBe('Address (only checked for a domain name without a port)\n  ✓ No problems\n\n');
  });

  test('says when it could not tell, and leaves www of a subdomain alone', async () => {
    expect(await address(HOME, { [HOME]: page, 'http://example.com/': 'ECONNREFUSED', 'https://www.example.com/': move(HOME) })).toContain('? Not checked: http://example.com/: the connection was refused');
    const blog = { 'https://blog.example.com/': page, 'http://blog.example.com/': move('https://blog.example.com/') };
    expect(await address('blog.example.com', { ...blog, 'https://www.blog.example.com/': 'ENOTFOUND' })).toContain('✓ No problems');
    const uk = { 'https://example.co.uk/': page, 'http://example.co.uk/': move('https://example.co.uk/'), 'https://www.example.co.uk/': 'ENOTFOUND' };
    expect(await address('example.co.uk', uk)).toContain('! https://www.example.co.uk/ does not work');
    expect(await address('blog.example.com', { ...blog, 'https://www.blog.example.com/': page })).toContain('! https://www.blog.example.com/ shows the site');
  });
});

describe('the command', () => {
  test('explains itself, and refuses what it cannot use with exit code 2', async () => {
    let help = '';
    expect(await run(['--help'], (text) => (help += text))).toBe(0);
    expect(help).toContain('npx astrosuite-seo check https://example.com');
    for (const [args, message] of [
      [['build'], 'Unknown command "build"'],
      [['check'], 'Give one address'],
      [['check', 'a.com', 'b.com'], 'Give one address'],
      [['check', 'ftp://a.com'], 'not a web address'],
      [['check', 'https://user:secret@a.com'], 'user name or password is not supported'],
      [['check', 'a.com', '--pages', '0'], '--pages must be'],
      [['check', 'a.com', '--page', '3'], "Unknown option '--page'"],
      [['check', 'a.com', '--old-urls', 'sitemap.xml.gz'], 'Unpack sitemap.xml.gz first'],
      [['check', 'a.com', '--old-urls', 'no-such-file.txt'], '--old-urls file not found: no-such-file.txt'],
    ] as const) {
      let output = '';
      expect(await run(args, (text) => (output += text)), args.join(' ')).toBe(2);
      expect(output).toContain(message);
      expect(output).not.toContain('secret');
    }
  });

  test('an empty list of old URLs is refused, not passed', async () => {
    const site = await serve(healthy);
    expect(await check(site.origin, ...(await oldList('# nothing')))).toMatchObject({ code: 2, output: expect.stringContaining('No URLs found in') });
  });

  test('prints no control characters from the site', async () => {
    const fetchUrl = async () => Promise.reject(Object.assign(new TypeError('x'), { cause: { message: 'bad\u001b[31m\nthing' } }));
    let output = '';
    await run(['check', 'example.com'], (text) => (output += text), { ...FAST, fetch: fetchUrl as typeof fetch });
    expect(output).toContain('bad [31m thing');
  });
});

describe('robots.txt', () => {
  const blocks = (text: string, path: string) => isBlocked(parseRobotsTxt(text), `https://example.com${path}`);

  test.each([
    // The examples in Google's documentation.
    ['allow: /p\ndisallow: /', '/page', false],
    ['allow: /folder\ndisallow: /folder', '/folder/page', false],
    ['allow: /page\ndisallow: /*.htm', '/page.htm', true],
    ['allow: /$\ndisallow: /', '/', false],
    ['allow: /$\ndisallow: /', '/page.htm', true],
    ['disallow:', '/', false],
    ['disallow: /*?', '/a?b=1', true],
    ['disallow: /caf%c3%a9', '/caf%C3%A9/', true],
    ['disallow: /caf%C3%A9', '/caf%c3%a9/', true],
  ])('%j and %s', (rules, path, expected) => {
    expect(blocks(`User-agent: *\n${rules}`, path)).toBe(expected);
  });

  test('follows the group for Googlebot and leaves others out', () => {
    expect(blocks('User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /', '/')).toBe(false);
    expect(blocks('User-agent: *\nDisallow: /\n\nUser-agent: Googlebot/2.1\nDisallow: /x', '/')).toBe(false);
    expect(blocks('User-agent: googlebot\nDisallow: /\n\nUser-agent: *\nAllow: /', '/')).toBe(true);
    expect(blocks('User-agent: GPTBot\nUser-agent: *\nDisallow: / # all', '/')).toBe(true);
    expect(blocks('User-agent: *\nDisallow:\nUser-agent: GPTBot\nDisallow: /', '/')).toBe(false);
  });
});

test.each([
  ['noindex', true],
  ['nofollow, NOINDEX', true],
  ['none', true],
  ['googlebot: noindex', true],
  ['unavailable_after: 25 Jun 2010 15:00:00 PST, noindex', true],
  ['otherbot: noindex, nofollow', false],
  ['googlebot: nofollow, otherbot: noindex', false],
  ['max-snippet:20, index', false],
  [null, false],
])('X-Robots-Tag %j hides the page: %s', (header, expected) => {
  expect(isNoindexHeader(header)).toBe(expected);
});

test('the same site is the same host, with or without www', () => {
  expect(isSameSite('https://www.example.com/a', 'http://example.com')).toBe(true);
  expect(isSameSite('https://example.com.evil.test/', 'https://example.com')).toBe(false);
  expect(isSameSite('https://example.com:8443/', 'https://example.com')).toBe(false);
  expect(isSameSite('ftp://example.com/', 'https://example.com')).toBe(false);
});

test('the time to read a page grows with its length, not with the square of it', { timeout: 120_000 }, () => {
  const read = (paragraphs: number): number => {
    const html = `<body><main>${'<p>Some <a href="/a">linked</a> words, <b>bold</b> and more.</p>'.repeat(paragraphs)}</main></body>`;
    const start = performance.now();
    expect(parsePage('/', html).wordCount).toBe(paragraphs * 6);
    return performance.now() - start;
  };
  const best = (paragraphs: number) => Math.min(...[1, 2, 3].map(() => read(paragraphs)));
  // Eight times the text: about 8 times as long, and about 40 times when every step looked at all text so far.
  expect(best(40_000) / best(5_000)).toBeLessThan(20);
});

test('a client can be made without options', () => {
  expect(createClient()).toHaveProperty('visit');
});
