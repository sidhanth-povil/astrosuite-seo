import type { RedirectRule } from './match-worker.js';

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

/** Where a rule leads: see `RedirectRule`. */
type Target = Pick<RedirectRule, 'to' | 'isConditional' | 'isHostBound'>;

/** Wraps a placeholder's regex in a group called `p_<name>`, so the destination can be filled in. */
const capture = (name: string, regex: string): string => (/^\w+$/.test(name) ? `(?<p_${name}>${regex})` : regex);

/** Undefined for a regex that JavaScript rejects, such as one with a placeholder name used twice. */
function tryRegExp(source: string): RegExp | undefined {
  try {
    return new RegExp(source);
  } catch {
    return undefined;
  }
}

/**
 * Compiles one source. A source that is clearly too complex is skipped with a warning (a cheap fast path: matching
 * itself runs under a time budget, see match-worker.ts); a regex that does not compile throws.
 */
function compile(source: string, regex: string, file: string, warn: Warn, target: Target = {}): RedirectRule[] {
  const plain = regex.replace(/\(\?<p_\w+>/g, '(?:');
  if (isTooComplex(plain)) {
    warn(`Skipped ${file} redirect source "${source}": it ${TOO_COMPLEX}, so it covers no old URL.`);
    return [];
  }
  try {
    return [{ pattern: new RegExp(`^${plain}$`), capture: tryRegExp(`^${regex}$`), source, file, ...target }];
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

/** The `file` of rules from the Astro config. */
export const ASTRO_REDIRECTS = 'astro.config redirects';

/** An Astro `redirects` key: `[param]` matches one segment, `[...rest]` any number (including none). */
export function astroRedirectPattern(key: string, warn: Warn = () => {}, to?: string): RedirectRule[] {
  const regex = key.replace(/\[\.\.\.[^\]]+\]|\[[^\]]+\]|[.*+?^${}()|[\]\\]/g, (t) =>
    t.startsWith('[...') ? capture(t.slice(4, -1), '.*') : t.startsWith('[') && t.length > 1 ? capture(t.slice(1, -1), '[^/]+') : escape(t),
  );
  return compile(key, regex, ASTRO_REDIRECTS, warn, { to });
}

const ABSOLUTE = /^https?:\/\/([^/]+)/i;

/** Prefixes a path regex with its host, when the rule only applies to one host. */
const onHost = (host: string | undefined, regex: string): string => (host ? `${escape(host.toLowerCase())}${regex}` : regex);

/** Netlify/Cloudflare `from` syntax: `*` splat and `:placeholder` segments. Absolute URLs only match their own host. */
function hostPattern(from: string, file: string, warn: Warn, target: Target): RedirectRule[] {
  const path = from.replace(ABSOLUTE, '') || '/';
  const regex = path.replace(/\*|:\w+|[.+?^${}()|[\]\\]/g, (t) => (t === '*' ? capture('splat', '.*') : t.startsWith(':') ? capture(t.slice(1), '[^/]+') : escape(t)));
  return compile(from, onHost(from.match(ABSOLUTE)?.[1], regex), file, warn, { ...target, isHostBound: ABSOLUTE.test(from) });
}

/**
 * `https://www.example.com/* https://example.com/:splat`: a whole-domain move keeps every path as it is, so it only
 * covers an old URL when the new site has that path, which the page check already decides.
 */
const isDomainMove = (from: string, to: string | undefined): boolean =>
  /^https?:\/\/[^/]+\/\*$/i.test(from) && to !== undefined && /^https?:\/\/[^/]+\/:splat$/i.test(to);

/** A 4xx status ("gone", custom 404) answers the old URL with an error, so it is not a redirect. */
const isErrorStatus = (status: string | undefined): boolean => status !== undefined && /^4\d\d/.test(status);

/** Status 200 is a rewrite: it serves the destination in place, also when that is not a built file. */
const isRewriteStatus = (status: string | undefined): boolean => status !== undefined && /^200/.test(status);

/**
 * The destination of a `_redirects` line. Netlify allows query conditions before it (`/a id=:id /b/:id 301`) and visitor
 * conditions after it (`Country=de`); both make it apply to some requests only.
 */
function lineTarget(tokens: readonly string[]): Target {
  const comment = tokens.findIndex((t, i) => i > 0 && t.startsWith('#'));
  const rest = tokens.slice(1, comment === -1 ? undefined : comment);
  const at = rest.findIndex((t) => /^(?:\/|https?:\/\/)/i.test(t));
  if (at === -1) return {};
  return { to: rest[at], isConditional: at > 0 || rest.slice(at + 1).some((t) => t.includes('=') || isRewriteStatus(t)) };
}

/** `public/_redirects` (Netlify and Cloudflare Pages): `from to [status]` per line, `#` comments. */
export function parseRedirectsFile(text: string, warn: Warn = () => {}): RedirectRule[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .filter(([from]) => from && !from.startsWith('#'))
    .filter((tokens) => !isErrorStatus(tokens.slice(2).find((t) => /^\d{3}!?$/.test(t))))
    .filter(([from, to]) => !isDomainMove(from!, to))
    .flatMap((tokens) => hostPattern(tokens[0]!, '_redirects', warn, lineTarget(tokens)));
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
function vercelPattern(source: string, host: string | undefined, warn: Warn, target: Target): RedirectRule[] {
  let regex = '';
  for (let i = 0; i < source.length; ) {
    if (source[i] === ':' && /\w/.test(source[i + 1] ?? '')) {
      const param = vercelParam(source, i);
      regex += capture(/^\w+/.exec(source.slice(i + 1))![0], param.regex);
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
  return compile(source, onHost(host, regex), 'vercel.json', warn, target);
}

/** A source that cannot be read covers nothing: warn and skip it rather than fail the build over one rule. */
function tryVercelPattern(source: string, host: string | undefined, warn: Warn, target: Target): RedirectRule[] {
  try {
    return vercelPattern(source, host, warn, target);
  } catch {
    warn(`Skipped vercel.json redirect source "${source}": it could not be read, so it covers no old URL.`);
    return [];
  }
}

interface VercelRedirect {
  source?: unknown;
  destination?: unknown;
  has?: unknown;
  missing?: unknown;
}

/** The literal host of a `has: [{ type: 'host', value }]` condition, if any. */
function vercelHost(has: unknown): string | undefined {
  if (!Array.isArray(has)) return undefined;
  const condition = has.find((c: unknown) => (c as { type?: unknown } | null)?.type === 'host') as { value?: unknown } | undefined;
  return typeof condition?.value === 'string' ? condition.value : undefined;
}

/** A host condition with a literal value, which the pattern itself covers. A regex or an object is not one. */
function isPlainHost(condition: unknown): boolean {
  const { type, value } = (condition ?? {}) as { type?: unknown; value?: unknown };
  return type === 'host' && typeof value === 'string' && /^[\w.:-]+$/.test(value);
}

/** True when a rule has a condition other than a plain host. */
const isVercelConditional = ({ has, missing }: VercelRedirect): boolean =>
  missing !== undefined || (has !== undefined && !(Array.isArray(has) && has.every(isPlainHost)));

const vercelTarget = (r: VercelRedirect): Target => ({
  to: typeof r.destination === 'string' ? r.destination : undefined,
  isConditional: isVercelConditional(r),
  isHostBound: vercelHost(r.has) !== undefined,
});

/** vercel.json `redirects[].source` (and its `has` host condition), parsed as JSON. */
export function parseVercelJson(text: string, warn: Warn = () => {}, list: 'redirects' | 'rewrites' = 'redirects'): RedirectRule[] {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new Error(`[astrosuite-seo] Could not parse vercel.json: ${error instanceof Error ? error.message : String(error)}`);
  }
  const redirects = (json as Partial<Record<typeof list, unknown>> | null)?.[list];
  if (!Array.isArray(redirects)) return [];
  return redirects
    .map((r: unknown) => (r ?? {}) as VercelRedirect)
    .filter((r): r is VercelRedirect & { source: string } => typeof r.source === 'string')
    .flatMap((r) => tryVercelPattern(r.source, vercelHost(r.has), warn, vercelTarget(r)));
}

/** True when vercel.json (already parsed once) can serve a path in a way the rules above do not show. */
export function hasUnreadVercelRules(text: string): boolean {
  const json = (JSON.parse(text) ?? {}) as Record<string, unknown>;
  if (['routes', 'builds', 'bulkRedirectsPath', 'cleanUrls', 'proxy'].some((key) => json[key] !== undefined)) return true;
  const rules = [json.redirects, json.rewrites].flatMap((list) => (Array.isArray(list) ? (list as Array<VercelRedirect | null>) : []));
  return rules.some((r) => {
    // `{group}` and an optional segment before another one (`/a/:b?/c`, `/a/:b*/c`) are not matched the way Vercel does.
    const isUnreadSource = typeof r?.source === 'string' && /\{|[*?]\//.test(r.source);
    const hosts = Array.isArray(r?.has) ? r.has.filter((c: unknown) => (c as { type?: unknown } | null)?.type === 'host') : [];
    return isUnreadSource || !hosts.every(isPlainHost);
  });
}

/** True when netlify.toml has functions, or redirects written as a list, which are not read. */
export const hasUnreadNetlifyRules = (text: string): boolean => /^\s*(?:\[\[?\s*)?(?:(?:edge_)?functions\b|redirects\s*=)/m.test(text);

interface TomlRedirect {
  from?: string | undefined;
  to?: string | undefined;
  status?: string | undefined;
  isConditional?: boolean;
}

/** netlify.toml `[[redirects]]` blocks, read with a minimal line parser: `from`, `to`, `status`, and whether there are conditions. */
export function parseNetlifyToml(text: string, warn: Warn = () => {}): RedirectRule[] {
  const blocks: TomlRedirect[] = [];
  let current: TomlRedirect | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const table = line.match(/^\[(\[)?\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?$/);
    if (table) {
      // `[redirects.conditions]` and `[redirects.query]` belong to the block above them.
      const last = blocks.at(-1);
      if (last && /^redirects\.(?:conditions|query)$/.test(table[2]!)) last.isConditional = true;
      current = table[1] && table[2] === 'redirects' ? {} : undefined;
      if (current) blocks.push(current);
      continue;
    }
    const pair = current && line.match(/^(from|to|status)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\d+))/);
    if (current && pair) current[pair[1] as 'from' | 'to' | 'status'] = pair[2] ?? pair[3] ?? pair[4];
    if (current && /^(?:conditions|query)\s*[.=]/.test(line)) current.isConditional = true;
  }
  return blocks
    .filter((b): b is TomlRedirect & { from: string } => b.from !== undefined && !isErrorStatus(b.status) && !isDomainMove(b.from, b.to))
    .flatMap((b) => hostPattern(b.from, 'netlify.toml', warn, { to: b.to, isConditional: Boolean(b.isConditional) || isRewriteStatus(b.status) }));
}
