---
'astrosuite-seo': minor
---

`llms-full.txt` is now Markdown, and the audit checks hreflang.

`llms-full.txt` keeps each page's structure instead of flattening it to one line of text: headings (starting at `###`, under the page's `## Title`), paragraphs, lists, tables, code blocks and links, with links written as absolute URLs. A line of page text that starts with `#` is escaped, so content cannot add a heading of its own, and a code block's fence is always longer than any run of backticks inside it.

Three new audit rules, all warnings, for pages with `<link rel="alternate" hreflang>`:

- `hreflang-invalid`: a value that is not a language code such as `en`, `pt-BR` or `x-default` (for example `en_US`).
- `hreflang-no-self`: the links leave out the page itself.
- `hreflang-no-return`: a listed language version does not link back. Search engines ignore one-way hreflang.
