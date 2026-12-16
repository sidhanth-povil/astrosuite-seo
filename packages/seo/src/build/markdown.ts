import { type HTMLElement, type Node, NodeType } from 'node-html-parser';

// Stands in for the `#` of a heading we write, so a text line that starts with `#` can be told apart and escaped.
const HEADING = '\u0000';

const BLOCK = new Set([
  'address', 'article', 'aside', 'blockquote', 'dd', 'details', 'dialog', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure',
  'form', 'hr', 'main', 'ol', 'p', 'section', 'summary', 'table', 'tbody', 'tfoot', 'thead', 'ul',
]);

/** `href` resolved against the page, when that gives an http(s) URL; `(` and `)` encoded so it cannot end the link early. */
function linkTarget(href: string | undefined, pageUrl: string | undefined): string | undefined {
  if (!href || href.startsWith('#')) return undefined;
  try {
    const url = new URL(href, pageUrl);
    return /^https?:$/.test(url.protocol) ? url.href.replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`) : undefined;
  } catch {
    return undefined;
  }
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

function render(node: Node, hidden: ReadonlySet<string>, pageUrl: string | undefined): string {
  if (node.nodeType === NodeType.TEXT_NODE) return node.text.replace(/\s+/g, ' ');
  if (node.nodeType !== NodeType.ELEMENT_NODE) return '';
  const el = node as HTMLElement;
  const tag = el.tagName?.toLowerCase() ?? '';
  if (hidden.has(tag)) return '';
  // A code block keeps its line breaks; a longer fence than any run of backticks inside it cannot be closed early.
  if (tag === 'pre') {
    const code = el.text.replace(/^\n+|\s+$/g, '');
    const fence = '`'.repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map((m) => m[0].length + 1)));
    return `\n\n${fence}\n${code}\n${fence}\n\n`;
  }
  const inner = el.childNodes.map((child) => render(child, hidden, pageUrl)).join('');
  const text = oneLine(inner);
  const heading = /^h([1-6])$/.exec(tag);
  // Page headings sit under the page's own `## Title` in llms-full.txt, so they start one level below it.
  if (heading) return text ? `\n\n${HEADING.repeat(Math.min(6, Number(heading[1]) + 2))} ${text}\n\n` : '';
  if (tag === 'br') return '\n';
  if (tag === 'li') return text ? `\n- ${text}` : '';
  if (tag === 'tr') return `\n| ${el.childNodes.map((cell) => oneLine(render(cell, hidden, pageUrl))).filter(Boolean).join(' | ')} |`;
  if (tag === 'a') {
    const target = linkTarget(el.getAttribute('href'), pageUrl);
    return target && text ? `[${text.replace(/[\\[\]]/g, '\\$&')}](${target})` : inner;
  }
  if (tag === 'code') return text ? `\`${text}\`` : '';
  if (tag === 'strong' || tag === 'b') return text ? `**${text}**` : '';
  return BLOCK.has(tag) ? `\n\n${inner}\n\n` : inner;
}

/**
 * The content under `root` as Markdown: headings, paragraphs, lists, links, tables and code blocks. Elements named in
 * `hidden` are left out. `pageUrl` makes relative links absolute; without it only absolute links stay links.
 * A text line that starts with `#` is escaped, so page text can never add a heading of its own.
 */
export function toMarkdown(root: Node, hidden: ReadonlySet<string>, pageUrl?: string): string {
  let inFence = '';
  return render(root, hidden, pageUrl)
    .split('\n')
    .map((line) => {
      const fence = /^`{3,}$/.exec(line)?.[0];
      if (fence && (!inFence || fence === inFence)) inFence = inFence ? '' : fence;
      if (inFence || fence) return line;
      return line.trim().replace(/^#/, '\\#');
    })
    .join('\n')
    .replaceAll(HEADING, '#')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
