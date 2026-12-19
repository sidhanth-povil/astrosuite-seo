import type { Page } from './html.js';
import { isStatusCodePage, pageKey } from './links.js';
import { safeDecode } from './url-forms.js';

/** Words that say nothing about what a page is about. */
const STOP_WORDS = new Set(['a', 'an', 'and', 'are', 'at', 'by', 'for', 'from', 'how', 'in', 'is', 'it', 'of', 'on', 'or', 'our', 'the', 'to', 'us', 'we', 'what', 'why', 'with', 'you', 'your']);

/** Share of all the words of both slugs that they have in common. Half is not enough: `/testing/` is not `/usability-testing/`. */
const MIN_OVERLAP = 0.6;
/** Or: the old slug is a long title that holds (nearly) every word of a page's slug, at least this many. */
const MIN_CONTAINED_WORDS = 3;

const singular = (word: string): string => (word.length > 3 && /[^s]s$/.test(word) ? word.slice(0, -1) : word);

/** The telling words of the last path segment: `/blog/The-New-Offices.html` gives `new`, `office`. */
export function slugWords(path: string): Set<string> {
  const segments = safeDecode(path).replace(/\/index\.\w+$/, '/').split('/').filter(Boolean);
  const words = (segments.at(-1) ?? '').replace(/\.\w{2,5}$/, '').toLowerCase().split(/[^\p{L}\p{N}]+/u);
  const telling = new Set(words.filter((w) => w && !STOP_WORDS.has(w)).map(singular));
  // A slug of only numbers (`/page/2/`, `/2024/05/`) matches pages that have nothing to do with it.
  return [...telling].some((w) => /\p{L}/u.test(w)) ? telling : new Set();
}

/**
 * The built page whose address is closest to each old path, for the ones where a single page clearly is. Only a hint for
 * a person to check: it compares words in the address, not the content.
 */
export function suggestPages(oldPaths: readonly string[], pages: readonly Page[]): Map<string, string> {
  const candidates = pages
    .filter((p) => !p.noindex && !p.isRedirect && !isStatusCodePage(p.path) && pageKey(p.path) !== '/')
    .map((p) => ({ path: p.path, words: slugWords(p.path) }));
  // Looked up by word, so a large site does not compare every old URL with every page.
  const byWord = new Map<string, number[]>();
  candidates.forEach(({ words }, i) => {
    for (const word of words) {
      const list = byWord.get(word);
      if (list) list.push(i);
      else byWord.set(word, [i]);
    }
  });

  // Counts the shared words per page; one array for every old URL, so a large site does not create millions of objects.
  const shared = new Uint16Array(candidates.length);
  const suggest = (oldPath: string): string | undefined => {
    const words = slugWords(oldPath);
    const touched: number[] = [];
    for (const word of words) for (const i of byWord.get(word) ?? []) if (shared[i]!++ === 0) touched.push(i);
    let best = 0;
    let page: string | undefined;
    for (const i of touched) {
      const count = shared[i]!;
      shared[i] = 0;
      const { path, words: pageWords } = candidates[i]!;
      const score = count / (words.size + pageWords.size - count);
      const isContained = count >= MIN_CONTAINED_WORDS && count === pageWords.size;
      if ((score < MIN_OVERLAP && !isContained) || score < best) continue;
      // Two pages that fit equally well (`/en/team/`, `/fr/team/`): no telling which, so say nothing.
      page = score === best ? undefined : path;
      best = score;
    }
    return page;
  };
  return new Map(
    oldPaths.flatMap((path) => {
      const page = suggest(path);
      return page === undefined ? [] : [[path, page] as const];
    }),
  );
}
