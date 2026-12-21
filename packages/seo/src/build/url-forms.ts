import { fileExists } from './links.js';
import { slashForms } from './redirects.js';

/** An old URL: its pathname, and its host when it was listed as an absolute URL. */
export interface OldUrl {
  host?: string;
  path: string;
}

/** WordPress query parameters that pick the page: `/?p=12` is a post, not the homepage. */
export const PAGE_QUERY = /[?&](?:p|page_id|attachment_id|cat|tag|author|feed)=/;

export const safeDecode = (path: string): string => {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
};

/** `path` relative to the Astro base, or undefined when it lies outside it. */
export function underBase(path: string, base: string): string | undefined {
  const prefix = base.replace(/\/$/, '');
  if (prefix && path !== prefix && !path.startsWith(`${prefix}/`)) return undefined;
  return path.slice(prefix.length) || '/';
}

/** Redirect rules are written either percent-encoded or decoded, so both forms of the path are tried. */
const pathForms = (path: string): string[] => [...new Set([path, safeDecode(path)])];

/** What host redirects are matched against: every form of the path, also prefixed with its host when it had one. */
export function hostInputs({ host, path }: OldUrl): string[] {
  const forms = pathForms(path);
  return [...forms, ...(host ? forms.map((f) => `${host}${f}`) : [])].flatMap(slashForms);
}

/** What Astro redirects are matched against: every form of the path relative to the base. */
export function siteInputs({ path }: OldUrl, base: string): string[] {
  return pathForms(path)
    .map((f) => underBase(f, base))
    .filter((f): f is string => f !== undefined)
    .flatMap(slashForms);
}

/** True when the old URL is a built page or file. */
export function isBuilt({ path }: OldUrl, files: ReadonlySet<string>, base: string, routes: readonly RegExp[] = []): boolean {
  const sitePath = underBase(safeDecode(path), base);
  if (sitePath === undefined) return false;
  const bare = sitePath.replace(/(.)\/$/, '$1');
  const dir = sitePath.replace(/\/index\.html$/, '/');
  return [sitePath, bare, dir].some((form) => fileExists(files, form, routes));
}
