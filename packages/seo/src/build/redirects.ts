import type { RedirectRule } from './match-worker';

/**
 * Redirect sources turned into path matchers, for the migration guard. Files are parsed as text, never executed.
 * Every pattern is anchored and matched against a URL pathname (`/a/b`). A rule tied to one host (an absolute `from`,
 * or a vercel.json `has` host condition) is matched against `host/a/b` instead, so it never covers a bare path.
 */

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** More `.*`-like wildcards than this make matching polynomial in the path length: a long old URL could hang the build. */
const MAX_WILDCARDS = 2;
const TOO_COMPLEX = 'is too complex to match safely (nested or too many wildcards)';

interface Group {
  /** Holds a quantifier or an alternation, so repeating the whole group can backtrack exponentially. */
  isAmbiguous: boolean;
}

/**
 * True when a regex source could backtrack catastrophically: a repeated group that holds a quantifier or `|`
 * (`(a+)+`, `(a|aa)*`), or more than MAX_WILDCARDS repeated `.` or groups (`.*a.*a.*a`). Character classes such as
 * `[^/]+` stop at a slash, so they do not count.
 */
function isTooComplex(regex: string): boolean {
  const stack: Group[] = [{ isAmbiguous: false }];
  let wildcards = 0;
  for (let i = 0; i < regex.length; i++) {
    const c = regex[i];
    const repeated = /[*+{]/.test(regex[i + 1] ?? '');
    if (c === '\\') i++;
    else if (c === '[') i = classEnd(regex, i);
    else if (c === '(') stack.push({ isAmbiguous: false });
    else if (c === '|') stack[stack.length - 1]!.isAmbiguous = true;
    else if (c === '*' || c === '+' || c === '{') stack[stack.length - 1]!.isAmbiguous = true;
    else if (c === ')' && stack.length > 1) {
      const group = stack.pop()!;
      if (repeated && group.isAmbiguous) return true;
      if (group.isAmbiguous || repeated) stack[stack.length - 1]!.isAmbiguous = true;
    }
    if ((c === '.' || c === ')') && repeated && ++wildcards > MAX_WILDCARDS) return true;
  }
  return false;
}

/** The index of the `]` closing the character class that opens at `open`. */
function classEnd(regex: string, open: number): number {
  for (let i = open + 1; i < regex.length; i++) {
    if (regex[i] === '\\') i++;
    else if (regex[i] === ']' && i > open + 1) return i;
  }
  return regex.length;
}

type Warn = (message: string) => void;

/**
 * Compiles one source. A source that is clearly too complex is skipped with a warning (a cheap fast path: matching
 * itself runs under a time budget, see match-worker.ts); a regex that does not compile throws.
 */
function compile(source: string, regex: string, file: string, warn: Warn): RedirectRule[] {
  if (isTooComplex(regex)) {
    warn(`[astrosuite-seo] Skipped ${file} redirect source "${source}": it ${TOO_COMPLEX}, so it covers no old URL.`);
    return [];
  }
  try {
    return [{ pattern: new RegExp(`^${regex}$`), source, file }];
  } catch {
    throw new Error(`[astrosuite-seo] Could not read the redirect source "${source}" in ${file}.`);
  }
}

/** A path and its form with the trailing slash toggled: redirects match either. */
export const slashForms = (path: string): string[] => [path, path.endsWith('/') ? path.slice(0, -1) : `${path}/`];

/** True when a rule matches the path, with or without its trailing slash. In-thread, for trusted or tested rules. */
export function matchesAny(rules: readonly RedirectRule[], path: string): boolean {
  return rules.some((r) => slashForms(path).some((form) => r.pattern.test(form)));
}

/** An Astro `redirects` key: `[param]` matches one segment, `[...rest]` any number (including none). */
export function astroRedirectPattern(key: string, warn: Warn = () => {}): RedirectRule[] {
  const regex = key.replace(/\[\.\.\.[^\]]+\]|\[[^\]]+\]|[.*+?^${}()|[\]\\]/g, (t) =>
    t.startsWith('[...') ? '.*' : t.startsWith('[') && t.length > 1 ? '[^/]+' : escape(t),
  );
  return compile(key, regex, 'astro.config redirects', warn);
}

const ABSOLUTE = /^https?:\/\/([^/]+)/i;

/** Prefixes a path regex with its host, when the rule only applies to one host. */
const onHost = (host: string | undefined, regex: string): string => (host ? `${escape(host.toLowerCase())}${regex}` : regex);

/** Netlify/Cloudflare `from` syntax: `*` splat and `:placeholder` segments. Absolute URLs only match their own host. */
function hostPattern(from: string, file: string, warn: Warn): RedirectRule[] {
  const path = from.replace(ABSOLUTE, '') || '/';
  const regex = path.replace(/\*|:\w+|[.+?^${}()|[\]\\]/g, (t) => (t === '*' ? '.*' : t.startsWith(':') ? '[^/]+' : escape(t)));
  return compile(from, onHost(from.match(ABSOLUTE)?.[1], regex), file, warn);
}

/**
 * `https://www.example.com/* https://example.com/:splat`: a whole-domain move keeps every path as it is, so it only
 * covers an old URL when the new site has that path, which the page check already decides.
 */
const isDomainMove = (from: string, to: string | undefined): boolean =>
  /^https?:\/\/[^/]+\/\*$/i.test(from) && to !== undefined && /^https?:\/\/[^/]+\/:splat$/i.test(to);

/** A 4xx status ("gone", custom 404) answers the old URL with an error, so it is not a redirect. */
const isErrorStatus = (status: string | undefined): boolean => status !== undefined && /^4\d\d/.test(status);

/** `public/_redirects` (Netlify and Cloudflare Pages): `from to [status]` per line, `#` comments. */
export function parseRedirectsFile(text: string, warn: Warn = () => {}): RedirectRule[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .filter(([from]) => from && !from.startsWith('#'))
    .filter((tokens) => !isErrorStatus(tokens.slice(2).find((t) => /^\d{3}!?$/.test(t))))
    .filter(([from, to]) => !isDomainMove(from!, to))
    .flatMap(([from]) => hostPattern(from!, '_redirects', warn));
}

/** The index just past the `)` closing the `(` at `open` (escapes and nesting respected), or -1 when unbalanced. */
function groupEnd(source: string, open: number): number {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '\\') i++;
    else if (source[i] === '(') depth++;
    else if (source[i] === ')' && --depth === 0) return i + 1;
  }
  return -1;
}

/** One `:param[(regex)][*+?]` token starting at `i`, as regex source, and where it ends. */
function vercelParam(source: string, i: number): { regex: string; end: number } {
  const name = /^:\w+/.exec(source.slice(i))![0];
  let end = i + name.length;
  let group: string | undefined;
  if (source[end] === '(') {
    const close = groupEnd(source, end);
    if (close === -1) throw new Error('unbalanced group');
    group = source.slice(end + 1, close - 1);
    end = close;
  }
  const mod = /[*+?]/.test(source[end] ?? '') ? source[end++] : undefined;
  const one = group === undefined ? '[^/]+' : `(?:${group})`;
  if (mod === '*') return { regex: group === undefined ? '.*' : `${one}*`, end };
  if (mod === '+') return { regex: group === undefined ? '.+' : `${one}+`, end };
  return { regex: mod === '?' ? `(?:${one})?` : one, end };
}

/** A vercel.json `source` (path-to-regexp): `:param`, `:param*`, `:param+`, `:param?`, `:param(regex)` and `(regex)` groups. */
function vercelPattern(source: string, host: string | undefined, warn: Warn): RedirectRule[] {
  let regex = '';
  for (let i = 0; i < source.length; ) {
    if (source[i] === ':' && /\w/.test(source[i + 1] ?? '')) {
      const param = vercelParam(source, i);
      regex += param.regex;
      i = param.end;
    } else if (source[i] === '(') {
      const close = groupEnd(source, i);
      if (close === -1) throw new Error('unbalanced group');
      regex += `(?:${source.slice(i + 1, close - 1)})`;
      i = close;
    } else {
      regex += escape(source[i]!);
      i++;
    }
  }
  return compile(source, onHost(host, regex), 'vercel.json', warn);
}

/** A source that cannot be read covers nothing: warn and skip it rather than fail the build over one rule. */
function tryVercelPattern(source: string, host: string | undefined, warn: Warn): RedirectRule[] {
  try {
    return vercelPattern(source, host, warn);
  } catch {
    warn(`[astrosuite-seo] Skipped vercel.json redirect source "${source}": it could not be read, so it covers no old URL.`);
    return [];
  }
}

interface VercelRedirect {
  source?: unknown;
  has?: unknown;
}

/** The literal host of a `has: [{ type: 'host', value }]` condition, if any. */
function vercelHost(has: unknown): string | undefined {
  if (!Array.isArray(has)) return undefined;
  const condition = has.find((c: unknown) => (c as { type?: unknown } | null)?.type === 'host') as { value?: unknown } | undefined;
  return typeof condition?.value === 'string' ? condition.value : undefined;
}

/** vercel.json `redirects[].source` (and its `has` host condition), parsed as JSON. */
export function parseVercelJson(text: string, warn: Warn = () => {}): RedirectRule[] {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new Error(`[astrosuite-seo] Could not parse vercel.json: ${error instanceof Error ? error.message : String(error)}`);
  }
  const redirects = (json as { redirects?: unknown } | null)?.redirects;
  if (!Array.isArray(redirects)) return [];
  return redirects
    .map((r: unknown) => (r ?? {}) as VercelRedirect)
    .filter((r): r is VercelRedirect & { source: string } => typeof r.source === 'string')
    .flatMap((r) => tryVercelPattern(r.source, vercelHost(r.has), warn));
}

interface TomlRedirect {
  from?: string | undefined;
  to?: string | undefined;
  status?: string | undefined;
}

/** netlify.toml `[[redirects]]` blocks, read with a minimal line parser: only `from`, `to` and `status` matter. */
export function parseNetlifyToml(text: string, warn: Warn = () => {}): RedirectRule[] {
  const blocks: TomlRedirect[] = [];
  let current: TomlRedirect | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const table = line.match(/^\[(\[)?\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?$/);
    if (table) {
      current = table[1] && table[2] === 'redirects' ? {} : undefined;
      if (current) blocks.push(current);
      continue;
    }
    const pair = current && line.match(/^(from|to|status)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\d+))/);
    if (current && pair) current[pair[1] as keyof TomlRedirect] = pair[2] ?? pair[3] ?? pair[4];
  }
  return blocks
    .filter((b): b is TomlRedirect & { from: string } => b.from !== undefined && !isErrorStatus(b.status) && !isDomainMove(b.from, b.to))
    .flatMap((b) => hostPattern(b.from, 'netlify.toml', warn));
}
