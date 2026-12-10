/**
 * Redirect sources turned into path matchers, for the migration guard. Files are parsed as text, never executed.
 * Every pattern is anchored and matched against a decoded URL pathname.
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

/** Netlify/Cloudflare `from` syntax: `*` splat and `:placeholder` segments. Absolute URLs keep only their path. */
function hostPattern(from: string, file: string): RegExp {
  const path = from.replace(/^https?:\/\/[^/]+/i, '') || '/';
  const regex = path.replace(/\*|:\w+|[.+?^${}()|[\]\\]/g, (t) => (t === '*' ? '.*' : t.startsWith(':') ? '[^/]+' : escape(t)));
  return compile(from, regex, file);
}

/** A 4xx status ("gone", custom 404) answers the old URL with an error, so it is not a redirect. */
const isErrorStatus = (status: string | undefined): boolean => status !== undefined && /^4\d\d/.test(status);

/** `public/_redirects` (Netlify and Cloudflare Pages): `from to [status]` per line, `#` comments. */
export function parseRedirectsFile(text: string): RegExp[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .filter(([from]) => from && !from.startsWith('#'))
    .filter((tokens) => !isErrorStatus(tokens.slice(2).find((t) => /^\d{3}!?$/.test(t))))
    .map(([from]) => hostPattern(from!, '_redirects'));
}

/** A vercel.json `source` (path-to-regexp): `:param`, `:param*`, `:param+`, `:param?`, `:param(regex)` and `(regex)` groups. */
function vercelPattern(source: string): RegExp {
  const token = /:(\w+)(\([^)]*\))?([*+?])?|\(([^)]*)\)|[.*+?^${}()|[\]\\]/g;
  const regex = source.replace(token, (t, name?: string, group?: string, mod?: string, bare?: string) => {
    if (bare !== undefined) return `(?:${bare})`;
    if (name === undefined) return escape(t);
    const one = group ? `(?:${group.slice(1, -1)})` : '[^/]+';
    if (mod === '*') return group ? `${one}*` : '.*';
    if (mod === '+') return group ? `${one}+` : '.+';
    return mod === '?' ? `${one}?` : one;
  });
  return compile(source, regex, 'vercel.json');
}

/** vercel.json `redirects[].source`, parsed as JSON. */
export function parseVercelJson(text: string): RegExp[] {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new Error(`[astrosuite-seo] Could not parse vercel.json: ${error instanceof Error ? error.message : String(error)}`);
  }
  const redirects = (json as { redirects?: unknown } | null)?.redirects;
  if (!Array.isArray(redirects)) return [];
  return redirects
    .map((r: unknown) => (r as { source?: unknown } | null)?.source)
    .filter((source): source is string => typeof source === 'string')
    .map(vercelPattern);
}

interface TomlRedirect {
  from?: string;
  status?: string;
}

/** netlify.toml `[[redirects]]` blocks, read with a minimal line parser: only `from = "..."` and `status = ...` matter. */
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
    const pair = current && line.match(/^(from|status)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\d+))/);
    if (current && pair) current[pair[1] as keyof TomlRedirect] = pair[2] ?? pair[3] ?? pair[4];
  }
  return blocks
    .filter((b): b is TomlRedirect & { from: string } => b.from !== undefined && !isErrorStatus(b.status))
    .map((b) => hostPattern(b.from, 'netlify.toml'));
}
