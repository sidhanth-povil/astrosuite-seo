import type { Page } from './html';

export interface LlmsSite {
  name: string;
  description?: string;
  url: string;
}

/** llms.txt (https://llmstxt.org): site summary plus a link list of indexable pages. */
export function buildLlmsTxt(site: LlmsSite, pages: Page[], exclude: string[]): string {
  const lines = pages
    .filter((p) => !p.noindex && !exclude.some((prefix) => p.path.startsWith(prefix)))
    .map((p) => {
      const link = `- [${p.title ?? p.path}](${new URL(p.path, site.url).href})`;
      return p.description ? `${link}: ${p.description}` : link;
    });
  const summary = site.description ? `> ${site.description}\n\n` : '';
  return `# ${site.name}\n\n${summary}## Pages\n\n${lines.map((l) => `${l}\n`).join('')}`;
}
