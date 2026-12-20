import { basename, dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadOldUrls } from '../build/migration.js';
import type { OldUrl } from '../build/url-forms.js';
import { checkSite, NotCheckedError, type Section } from './check.js';
import { createClient, type ClientOptions } from './client.js';

const DEFAULT_PAGES = 50;
const DOCS = 'https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/live-check.md';

const HELP = `Checks a deployed site: its address, whether Google may read it, the pages in its sitemap and its old URLs.

  npx astrosuite-seo check https://example.com

  --old-urls <file>  an old sitemap, or a text file with one URL per line: each must still lead to a page
  --pages <number>   how many pages of the sitemap to visit (default ${DEFAULT_PAGES})

Exit code: 0 no errors, 1 errors found, 2 the site could not be checked.
${DOCS}
`;

/** The result of a run, as exit codes. */
const OK = 0;
const FOUND_ERRORS = 1;
export const NOT_CHECKED = 2;

class UsageError extends Error {}

interface Arguments {
  url: string;
  pages: number;
  oldUrlsFile?: string | undefined;
}

function siteUrl(value: string): string {
  const text = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
  const url = URL.canParse(text) ? new URL(text) : undefined;
  if (!url || !/^https?:$/.test(url.protocol)) throw new UsageError(`"${value}" is not a web address.`);
  if (url.username || url.password) throw new UsageError('An address with a user name or password is not supported.');
  return `${url.origin}${url.pathname}`;
}

function readArguments(argv: readonly string[]): Arguments | undefined {
  const options = { help: { type: 'boolean', short: 'h' }, 'old-urls': { type: 'string' }, pages: { type: 'string' } } as const;
  const { values, positionals } = parseArgs({ args: [...argv], options, allowPositionals: true });
  if (values.help || argv.length === 0) return undefined;
  const [command, url, ...rest] = positionals;
  if (command !== 'check') throw new UsageError(`Unknown command "${command ?? ''}". The only command is "check".`);
  if (!url || rest.length > 0) throw new UsageError('Give one address to check, such as https://example.com.');
  const pages = values.pages ?? String(DEFAULT_PAGES);
  if (!/^[1-9]\d{0,5}$/.test(pages)) throw new UsageError('--pages must be a whole number of 1 or more.');
  return { url: siteUrl(url), pages: Number(pages), oldUrlsFile: values['old-urls'] };
}

async function readOldUrls(path: string, print: (text: string) => void): Promise<OldUrl[]> {
  const file = resolve(path);
  const own = (message: string) => message.replace('[astrosuite-seo] ', '').replace('migration.urls', '--old-urls').replace('Migration guard skipped', 'Skipped');
  if (file.endsWith('.gz')) throw new UsageError(`Unpack ${path} first.`);
  try {
    const oldUrls = await loadOldUrls(basename(file), dirname(file), (message) => print(`${own(message)}\n`), { isQueryKept: true });
    if (oldUrls.length === 0) throw new Error(`No URLs found in ${path}.`);
    return oldUrls;
  } catch (error) {
    throw new UsageError(own(error instanceof Error ? error.message : String(error)));
  }
}

const printable = (text: string): string => text.replace(/\p{Cc}+/gu, ' ');

function formatSection({ title, summary, errors, warnings, unknown }: Section): string {
  const lines = [...errors.map((text) => `✗ ${text}`), ...warnings.map((text) => `! ${text}`), ...unknown.map((text) => `? Not checked: ${text}`)];
  return [`${title} (${summary})`, ...(lines.length > 0 ? lines : ['✓ No problems']).map((line) => `  ${printable(line)}`), ''].join('\n');
}

const total = (sections: readonly Section[], key: 'errors' | 'warnings' | 'unknown'): number => sections.reduce((sum, section) => sum + section[key].length, 0);
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Runs the command line, and returns the exit code. */
export async function run(argv: readonly string[], print: (text: string) => void, clientOptions?: ClientOptions): Promise<number> {
  try {
    const args = readArguments(argv);
    if (!args) {
      print(HELP);
      return OK;
    }
    const oldUrls = args.oldUrlsFile === undefined ? undefined : await readOldUrls(args.oldUrlsFile, print);
    print(`Checking ${args.url}\n\n`);
    const { url, sections } = await checkSite({ ...args, oldUrls }, createClient(clientOptions));
    if (url !== args.url) print(`It leads to ${url}\n\n`);
    const errors = total(sections, 'errors');
    const isIncomplete = sections.some((section) => section.isIncomplete);
    print(`${sections.map(formatSection).join('\n')}\n`);
    print(`${plural(errors, 'error')}, ${plural(total(sections, 'warnings'), 'warning')}, ${total(sections, 'unknown')} not checked.\n`);
    if (isIncomplete) print('Too much could not be checked to say that the rest is fine.\n');
    return errors > 0 ? FOUND_ERRORS : isIncomplete ? NOT_CHECKED : OK;
  } catch (error) {
    const isExpected = error instanceof UsageError || error instanceof NotCheckedError || (error as NodeJS.ErrnoException).code?.startsWith('ERR_PARSE_ARGS');
    if (!isExpected) throw error;
    print(`${printable((error as Error).message)}\n`);
    return NOT_CHECKED;
  }
}
