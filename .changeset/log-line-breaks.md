---
"astrosuite-seo": patch
---

Build log lines can no longer be split by your site's content. A link, image `alt` text or redirect source containing a line break used to start a new line in the build output, and on GitHub Actions a line that starts with `::` runs as a workflow command (fake errors, hidden log output). Line breaks in quoted content are now replaced with spaces.
