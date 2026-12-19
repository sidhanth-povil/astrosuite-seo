---
'astrosuite-seo': minor
---

The package now ships compiled JavaScript with type declarations instead of TypeScript source. Projects set to `node16` or `nodenext` no longer get type errors from its files, and `@types/node` is no longer one of its dependencies. Import paths stay the same.
