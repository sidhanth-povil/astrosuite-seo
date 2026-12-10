---
"astrosuite-seo": patch
---

`robots.disallow` rules are now matched the way crawlers match them, for the sitemap, `llms.txt` and `llms-full.txt` alike:

- `*` and a trailing `$` work as wildcards, so `disallow: ['/drafts/*']` now keeps `/drafts/` pages out of `llms-full.txt` as well as out of robots.txt.
- Paths with non-ASCII characters match whether you write the rule plainly (`/café/`) or percent-encoded (`/caf%C3%A9/`). Before, one form missed the sitemap and the other missed `llms-full.txt`, so a disallowed page's text could still be published there.
