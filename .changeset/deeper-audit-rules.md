---
"astrosuite-seo": minor
---

Deeper SEO audit. The build now also warns about meta descriptions that look cut off (ending in "..."), image alt text that is just a file or layer name (like `IMG_1234` or `Frame 12`), thin pages with too few words (new `audit.minWords` option, default 150, `false` to turn off), orphan pages that nothing links to, and canonical URLs that point to a missing or noindex page. Words are counted the way a reader sees them: navigation, header, footer and the markup of highlighted code blocks don't count. Links written as full URLs to your own site count for the orphan check, and the home page, 404 and 500 pages are never reported as orphans. Every audit finding now shows a stable rule id such as `[thin-content]`.

Pages marked `noindex` are now left out of the sitemap automatically, and a custom `sitemap.filter` you pass no longer replaces the built-in filtering of disallowed paths: both apply.
