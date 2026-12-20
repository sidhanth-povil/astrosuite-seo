import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { gunzipSync } from 'node:zlib';
import { parsePage } from '../build/html.js';
import { safeDecode } from '../build/url-forms.js';
import { isNoindexHeader } from './robots.js';

/** How a page is kept out of search: a meta tag, the same tag added by a preview build of this package, or a header. */
export type HiddenBy = 'meta' | 'preview' | 'header';

interface Answer {
  status: number;
  hiddenBy?: HiddenBy | undefined;
  /** The same for two HTML pages with the same title and text. */
  fingerprint?: string | undefined;
  /** The body, when it was asked for. */
  text?: string | undefined;
}

interface Redirect {
  location: string;
  status?: number;
}

/** A redirect that says the move is temporary, and where it was. */
interface TemporaryMove {
  status: number;
  url: string;
}

interface Failure {
  reason: string;
  code?: string | undefined;
}

type Reply = { answer: Answer } | { redirect: Redirect } | { failure: Failure };

/** Where an address leads. `unknown` says nothing about the page: the site could not be asked, or did not let us in. */
export type Visit = { start: string; hops: number; temporary?: TemporaryMove | undefined } & (
  | ({ kind: 'page'; url: string } & Answer)
  | { kind: 'elsewhere'; url: string }
  | { kind: 'loop' }
  | ({ kind: 'unknown' } & Failure)
);

export interface Client {
  visit(url: string, options?: { withText?: boolean }): Promise<Visit>;
  /** Visits in order, a few at a time. Stops after too many unknown answers in a row; the rest is then missing. */
  visitAll(urls: readonly string[]): Promise<(Visit | undefined)[]>;
}

export interface ClientOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  retryDelayMs?: number;
}

const USER_AGENT = 'astrosuite-seo (+https://github.com/sidhanth-povil/astrosuite-seo)';
/** Google follows up to 10. */
const MAX_HOPS = 10;
const CONCURRENCY = 5;
export const MAX_UNKNOWN_IN_A_ROW = 10;
const MAX_RETRY_DELAY_MS = 10_000;
const MEGABYTE = 1024 * 1024;
/** The largest sitemap allowed. */
const MAX_FILE_MB = 50;
/** Reading a page can't be interrupted, so it gets a lower limit. */
const MAX_PAGE_MB = 10;

const TEMPORARY = new Set([302, 303, 307]);

/** Answers from something in front of the site, such as a bot check, a login or a rate limit. */
const NOT_LET_IN: Readonly<Record<number, string>> = {
  202: 'it answered without a page, as bot checks do (202)',
  401: 'it asks for a password (401)',
  403: 'access was refused (403)',
  407: 'a proxy asks for a password (407)',
  429: 'too many requests (429)',
  503: 'temporarily unavailable (503)',
};

const FAILURES: Readonly<Record<string, string>> = {
  ENOTFOUND: 'the address does not exist (no DNS record)',
  ECONNREFUSED: 'the connection was refused',
  ERR_TLS_CERT_ALTNAME_INVALID: 'its certificate is for another address',
  CERT_HAS_EXPIRED: 'its certificate has expired',
  UND_ERR_CONNECT_TIMEOUT: 'it did not answer in time',
};

/** The same site, with or without `www.` and on http or https. */
export function isSameSite(a: string, b: string): boolean {
  const [one, other] = [a, b].map((url) => new URL(url));
  const host = (url: URL | undefined) => url?.host.replace(/^www\./, '');
  return host(one) === host(other) && /^https?:$/.test(one?.protocol ?? '');
}

function describe(error: unknown): Failure {
  if (!(error instanceof Error)) return { reason: String(error) };
  if (error.name === 'TimeoutError') return { reason: 'it did not answer in time', code: 'TIMEOUT' };
  const cause = error.cause as { code?: string; message?: string } | undefined;
  return { reason: (cause?.code && FAILURES[cause.code]) || cause?.message || error.message, code: cause?.code };
}

async function readText(response: Response, maxMegabytes: number): Promise<string> {
  const limit = maxMegabytes * MEGABYTE;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > limit) throw new Error(`it is larger than ${maxMegabytes} MB`);
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  // A `.xml.gz` file, as opposed to a compressed answer, which fetch unpacks.
  const isGzip = bytes[0] === 0x1f && bytes[1] === 0x8b;
  return new TextDecoder().decode(isGzip ? gunzipSync(bytes, { maxOutputLength: limit }) : bytes);
}

/** A hash of what the page shows, without its own address, which "/x/ was not found" pages repeat. */
function fingerprint(shown: string, url: string): string {
  const { href, pathname } = new URL(url);
  const own = [href, pathname, safeDecode(pathname), pathname.replace(/\/$/, '')].filter((text) => text.length > 1);
  return createHash('sha256').update(own.reduce((text, address) => text.replaceAll(address, ''), shown)).digest('hex');
}

/** Headers are read as Latin-1, but hosts send non-ASCII addresses as UTF-8, and browsers read them so. */
const headerUrl = (value: string, base: string): string | undefined =>
  (URL.canParse(value, base) ? new URL(Buffer.from(value, 'latin1').toString('utf8'), base) : undefined)?.href;

async function read(response: Response, url: string, withText: boolean): Promise<Reply> {
  const { status, headers } = response;
  const location = headers.get('location');
  if (status >= 300 && status < 400 && location !== null) {
    await response.body?.cancel();
    const target = headerUrl(location, url);
    if (!target) return { failure: { reason: 'it redirects to something that is not an address' } };
    return { redirect: { location: target, status } };
  }
  const refusal = NOT_LET_IN[status] ?? (headers.get('cf-mitigated') === 'challenge' ? 'it shows a bot check' : undefined);
  // Browsers and crawlers look inside an answer that does not say what it is.
  const isHtml = /^\s*(?:text\/html|application\/xhtml\+xml)/i.test(headers.get('content-type') ?? 'text/html');
  if (refusal || !(isHtml || withText)) await response.body?.cancel();
  if (refusal) return { failure: { reason: refusal, code: String(status) } };
  const isNoindex = isNoindexHeader(headers.get('x-robots-tag'));
  const answer: Answer = { status, hiddenBy: isNoindex ? 'header' : undefined };
  if (withText) return { answer: { ...answer, text: await readText(response, MAX_FILE_MB) } };
  if (!isHtml) return { answer };
  const page = parsePage(new URL(url).pathname, await readText(response, MAX_PAGE_MB));
  // Astro writes the redirects of a static site as pages like this.
  const refresh = response.ok && page.redirectTo ? URL.parse(page.redirectTo, url)?.href : undefined;
  if (refresh && refresh !== url) return { redirect: { location: refresh } };
  const inPage = page.isPreviewNoindex ? 'preview' : page.noindex ? 'meta' : undefined;
  return { answer: { ...answer, hiddenBy: inPage ?? answer.hiddenBy, fingerprint: fingerprint(`${page.title ?? ''}\n${page.mainText}`, url) } };
}

const isWorthRetrying = (status: number): boolean => status === 429 || status >= 500;

export function createClient({ fetch: fetchUrl = fetch, timeoutMs = 15_000, retryDelayMs = 1_000 }: ClientOptions = {}): Client {
  const replies = new Map<string, Promise<Reply>>();
  let unknownInARow = 0;

  const request = (url: string): Promise<Response> =>
    fetchUrl(url, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': USER_AGENT, accept: 'text/html,*/*;q=0.8' } });

  /** Asks once more after a failure that may pass, waiting as long as the site says, within reason. */
  async function ask(url: string, withText: boolean): Promise<Reply> {
    try {
      const response = await request(url);
      if (!isWorthRetrying(response.status)) return await read(response, url, withText);
      await response.body?.cancel();
      const wait = Number(response.headers.get('retry-after')) * 1_000;
      await sleep(Math.min(wait > 0 ? wait : retryDelayMs, MAX_RETRY_DELAY_MS));
    } catch (error) {
      const failure = describe(error);
      if (failure.code === 'ENOTFOUND') return { failure };
      await sleep(retryDelayMs);
    }
    try {
      return await read(await request(url), url, withText);
    } catch (error) {
      return { failure: describe(error) };
    }
  }

  function askOnce(url: string, withText: boolean): Promise<Reply> {
    if (withText) return ask(url, true);
    const known = replies.get(url) ?? ask(url, false);
    replies.set(url, known);
    return known;
  }

  async function visit(start: string, { withText = false } = {}): Promise<Visit> {
    let url = start;
    let temporary: TemporaryMove | undefined;
    for (let hops = 0; hops <= MAX_HOPS; hops += 1) {
      const reply = await askOnce(url, withText);
      const trail = { start, hops, temporary };
      if ('failure' in reply) return { ...trail, kind: 'unknown', ...reply.failure };
      if ('answer' in reply) return { ...trail, kind: 'page', url, ...reply.answer };
      const { location, status = 0 } = reply.redirect;
      const next = new URL(location);
      next.hash = '';
      if (TEMPORARY.has(status)) temporary ??= { status, url };
      if (!isSameSite(next.href, start)) return { start, hops: hops + 1, temporary, kind: 'elsewhere', url: next.href };
      url = next.href;
    }
    return { start, hops: MAX_HOPS, temporary, kind: 'loop' };
  }

  async function visitAll(urls: readonly string[]): Promise<(Visit | undefined)[]> {
    const visits: (Visit | undefined)[] = urls.map(() => undefined);
    let next = 0;
    const work = async (): Promise<void> => {
      while (next < urls.length && unknownInARow < MAX_UNKNOWN_IN_A_ROW) {
        const index = next;
        next += 1;
        const result = await visit(urls[index] as string);
        unknownInARow = result.kind === 'unknown' ? unknownInARow + 1 : 0;
        visits[index] = result;
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, work));
    return visits;
  }

  return { visit, visitAll };
}
