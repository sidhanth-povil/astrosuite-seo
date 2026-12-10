import type { Page } from './html';

export interface LlmsSite {
  name: string;
  description?: string;
  url: string;
}

/** Pages that llms.txt and llms-full.txt list: indexable and not under an excluded prefix. */
export function llmsPages(pages: Page[], exclude: string[]): Page[] {
  return pages.filter((p) => !p.noindex && !exclude.some((prefix) => p.path.startsWith(prefix)));
}

const header = (site: LlmsSite) => `# ${site.name}\n\n${site.description ? `> ${site.description}\n\n` : ''}`;

/** llms.txt (https://llmstxt.org): site summary plus a link list of indexable pages. */
export function buildLlmsTxt(site: LlmsSite, pages: Page[], exclude: string[]): string {
  const lines = llmsPages(pages, exclude).map((p) => {
    const link = `- [${p.title ?? p.path}](${new URL(p.path, site.url).href})`;
    return p.description ? `${link}: ${p.description}` : link;
  });
  return `${header(site)}## Pages\n\n${lines.map((l) => `${l}\n`).join('')}`;
}

/** llms-full.txt: the same pages as llms.txt, each with its main text inlined as plain text. */
export function buildLlmsFullTxt(site: LlmsSite, pages: Page[], exclude: string[]): string {
  const sections = llmsPages(pages, exclude).map((p) => {
    const title = (p.title ?? p.path).replace(/\s+/g, ' ');
    return [`## ${title}`, `URL: ${new URL(p.path, site.url).href}`, ...(p.mainText ? [p.mainText] : [])].join('\n\n');
  });
  const summary = site.description ? [`> ${site.description}`] : [];
  return `${[`# ${site.name}`, ...summary, ...sections].join('\n\n')}\n`;
}
