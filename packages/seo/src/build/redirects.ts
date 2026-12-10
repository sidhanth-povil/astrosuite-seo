/**
 * Redirect sources turned into path matchers, for the migration guard. Files are parsed as text, never executed.
 * Every pattern is anchored and matched against a URL pathname (`/a/b`). A rule tied to one host (an absolute `from`,
 * or a vercel.json `has` host condition) is matched against `host/a/b` instead, so it never covers a bare path.
 */

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(source: string, regex: string, file: string): RegExp {
  try {
    return new RegExp(`^${regex}$`);
  } catch {
    throw new Error(`[astrosuite-seo] Could not read the redirect source "${source}" in ${file}.`);
  }
}

/** True when a pattern matches the path, with or without its trailing slash. */
export function matchesAny(patterns: RegExp[], path: string): boolean {
  const other = path.endsWith('/') ? path.slice(0, -1) : `${path}/`;
  return patterns.some((p) => p.test(path) || p.test(other));
}

/** An Astro `redirects` key: `[param]` matches one segment, `[...rest]` any number (including none). */
export function astroRedirectPattern(key: string): RegExp {
  const regex = key.replace(/\[\.\.\.[^\]]+\]|\[[^\]]+\]|[.*+?^${}()|[\]\\]/g, (t) =>
    t.startsWith('[...') ? '.*' : t.startsWith('[') && t.length > 1 ? '[^/]+' : escape(t),
  );
  return compile(key, regex, 'astro.config redirects');
}

const ABSOLUTE = /^https?:\/\/([^/]+)/i;

/** Prefixes a path regex with its host, when the rule only applies to one host. */
const onHost = (host: string | undefined, regex: string): string => (host ? `${escape(host.toLowerCase())}${regex}` : regex);

/** Netlify/Cloudflare `from` syntax: `*` splat and `:placeholder` segments. Absolute URLs only match their own host. */
function hostPattern(from: string, file: string): RegExp {
  const path = from.replace(ABSOLUTE, '') || '/';
  const regex = path.replace(/\*|:\w+|[.+?^${}()|[\]\\]/g, (t) => (t === '*' ? '.*' : t.startsWith(':') ? '[^/]+' : escape(t)));
  return compile(from, onHost(from.match(ABSOLUTE)?.[1], regex), file);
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
export function parseRedirectsFile(text: string): RegExp[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .filter(([from]) => from && !from.startsWith('#'))
    .filter((tokens) => !isErrorStatus(tokens.slice(2).find((t) => /^\d{3}!?$/.test(t))))
    .filter(([from, to]) => !isDomainMove(from!, to))
    .map(([from]) => hostPattern(from!, '_redirects'));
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
function vercelPattern(source: string, host: string | undefined): RegExp {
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
  return compile(source, onHost(host, regex), 'vercel.json');
}

/** A source that cannot be read covers nothing: warn and skip it rather than fail the build over one rule. */
function tryVercelPattern(source: string, host: string | undefined, warn: (message: string) => void): RegExp[] {
  try {
    return [vercelPattern(source, host)];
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
export function parseVercelJson(text: string, warn: (message: string) => void = () => {}): RegExp[] {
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
export function parseNetlifyToml(text: string): RegExp[] {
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
    .map((b) => hostPattern(b.from, 'netlify.toml'));
}
