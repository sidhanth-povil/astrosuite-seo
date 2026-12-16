import { describe, expect, test } from 'vitest';
import { parsePage } from '../src/build/html';
import { buildLlmsFullTxt } from '../src/build/llms';

const md = (body: string, url: string | null = 'https://x.test/docs/guide/') => parsePage('/docs/guide/', `<html><body>${body}</body></html>`, url ?? undefined).mainMarkdown;

describe('mainMarkdown', () => {
  test('keeps headings (one level under the page title), paragraphs, lists and bold', () => {
    expect(md('<main><h1>Guide</h1><p>Intro <strong>now</strong>.</p><h2>Steps</h2><ul><li>One</li><li>Two <code>x</code></li></ul></main>')).toBe(
      '### Guide\n\nIntro **now**.\n\n#### Steps\n\n- One\n- Two `x`',
    );
  });

  test('links become absolute Markdown links; hash and non-http links stay text', () => {
    expect(md('<main><p><a href="../api/">API</a>, <a href="/a(b)/">paren</a>, <a href="#top">top</a>, <a href="mailto:a@b.c">mail</a>, <a href="https://e.test/x">ext [1]</a></p></main>')).toBe(
      '[API](https://x.test/docs/api/), [paren](https://x.test/a%28b%29/), top, mail, [ext \\[1\\]](https://e.test/x)',
    );
    expect(md('<main><a href="/rel/">rel</a> <a href="https://e.test/">abs</a></main>', null)).toBe('rel [abs](https://e.test/)');
  });

  test('code blocks keep their lines, and backticks inside cannot close the fence', () => {
    expect(md('<main><pre><code>const a = 1;\n  b();</code></pre></main>')).toBe('```\nconst a = 1;\n  b();\n```');
    expect(md('<main><pre>```\n# not a heading\n```</pre><p>after</p></main>')).toBe('````\n```\n# not a heading\n```\n````\n\nafter');
  });

  test('tables become rows', () => {
    expect(md('<main><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table></main>')).toBe('| A | B |\n| 1 | 2 |');
  });

  test('page text can never add a heading of its own', () => {
    const out = md('<main><p># Fake</p><p>a<br>## Also fake</p><ul><li>## in list</li></ul></main>');
    expect(out.split('\n').filter((line) => line.startsWith('#'))).toEqual([]);
    expect(out).toContain('\\# Fake');
  });

  test('without <main>, navigation, header and footer are left out', () => {
    expect(md('<nav><a href="/">Home</a></nav><header>Top</header><h1>T</h1><p>Body</p><footer>F</footer><script>x()</script>')).toBe('### T\n\nBody');
  });

  test('llms-full.txt carries the Markdown', () => {
    const page = parsePage('/', '<html><head><title>Home</title></head><body><main><h2>Why</h2><p>See <a href="/docs/">docs</a>.</p></main></body></html>', 'https://x.test/');
    expect(buildLlmsFullTxt({ name: 'S', url: 'https://x.test' }, [page], [])).toBe('# S\n\n## Home\n\nURL: https://x.test/\n\n#### Why\n\nSee [docs](https://x.test/docs/).\n');
  });
});
