import type { Page } from './html';

export interface Issue {
  level: 'error' | 'warning';
  page: string;
  message: string;
}

const TITLE_MAX = 60;
const DESCRIPTION_MIN = 50;
const DESCRIPTION_MAX = 160;

function checkPage(p: Page): Issue[] {
  const issues: Issue[] = [];
  const add = (level: Issue['level'], message: string) => issues.push({ level, page: p.path, message });

  if (!p.title) add('error', 'Missing <title>');
  else if (p.title.length > TITLE_MAX) add('warning', `Title is ${p.title.length} characters (keep under ${TITLE_MAX})`);

  if (!p.description) add('error', 'Missing meta description');
  else if (p.description.length < DESCRIPTION_MIN || p.description.length > DESCRIPTION_MAX)
    add('warning', `Description is ${p.description.length} characters (aim for ${DESCRIPTION_MIN}-${DESCRIPTION_MAX})`);

  if (p.h1Count === 0) add('warning', 'No <h1>');
  if (p.h1Count > 1) add('warning', `${p.h1Count} <h1> elements (use one)`);
  if (!p.lang) add('warning', 'Missing lang on <html>');
  if (p.imagesWithoutAlt.length) {
    const n = p.imagesWithoutAlt.length;
    add('warning', `${n} image${n > 1 ? 's' : ''} without alt text: ${p.imagesWithoutAlt.slice(0, 3).join(', ')}`);
  }
  return issues;
}

function duplicates(pages: Page[], field: 'title' | 'description', label: string): Issue[] {
  const firstSeen = new Map<string, string>();
  return pages.flatMap((p) => {
    const value = p[field];
    if (!value) return [];
    const first = firstSeen.get(value);
    if (!first) {
      firstSeen.set(value, p.path);
      return [];
    }
    return [{ level: 'warning' as const, page: p.path, message: `Same ${label} as ${first}` }];
  });
}

/** SEO checks on indexable pages. */
export function auditPages(pages: Page[]): Issue[] {
  const indexable = pages.filter((p) => !p.noindex);
  return [...indexable.flatMap(checkPage), ...duplicates(indexable, 'title', 'title'), ...duplicates(indexable, 'description', 'description')];
}
