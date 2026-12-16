---
'astrosuite-seo': patch
---

- TypeScript projects that have no Node types of their own no longer get type errors from this package's files: it now brings `@types/node` itself.
- The build warns when `llms-full.txt` is larger than 5 MB, which is more than most AI tools read, and names the options that shrink it (`llms.exclude`, `llms.full`).
