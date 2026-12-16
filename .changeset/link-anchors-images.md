---
'astrosuite-seo': minor
---

The broken-link check now also checks anchors and images.

- `broken-anchor`: a link with a `#fragment` needs an element with that `id` (or an `<a name>`) on the page it points at. `#`, `#top`, text fragments (`#:~:text=`) and client-router hashes (`#/settings`) are skipped, and so are links to pages rendered on demand.
- `broken-image`: an internal `<img src>` needs a built file. External images, `data:` URLs and `srcset` are not checked.

Both are on by default and follow `linkCheck.failOnBroken` and `linkCheck.ignore`. A site that builds with `failOnBroken: true` can now fail on a broken anchor or a missing image that was not reported before; fix them, turn a check off with `linkCheck: { anchors: false }` or `{ images: false }`, or use baseline mode. In the JSON report and the job summary, `brokenLinks` counts all three.
