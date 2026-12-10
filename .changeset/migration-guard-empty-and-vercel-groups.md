---
'astrosuite-seo': patch
---

Migration guard: a `vercel.json` source with nested groups, such as `/((?!api/).*)`, no longer fails the build; it is read correctly, and a source that still can't be read is skipped with a warning. `:param?` sources now treat the segment as optional. When no old URLs are found (an empty list or file, or a downloaded sitemap index whose children are all remote), the guard warns that nothing was checked instead of reporting success, and `failOnMissing: true` fails the build. A remote child of a sitemap index is now read from a file with the same name saved next to the index.
