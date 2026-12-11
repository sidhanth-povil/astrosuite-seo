---
"astrosuite-seo": patch
---

Projects that use Astro's `strictest` TypeScript settings no longer get type errors from inside astrosuite-seo when they type-check an `astro.config.ts` that imports it. Options also accept an explicit `undefined`, e.g. `migration: isCI ? { urls } : undefined`.
