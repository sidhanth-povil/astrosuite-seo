---
"astrosuite-seo": patch
---

`robots.disallow` rules are now matched the way crawlers match them, for the sitemap and `llms.txt` alike:

- `*` and a trailing `$` work as wildcards, so `disallow: ['/drafts/*']` keeps `/drafts/` pages out of the sitemap and `llms.txt` as well as out of robots.txt.
- Rules with many `*` stay fast: they are matched without regular expressions, so no rule can make the build hang.
- Paths with non-ASCII characters match whether you write the rule plainly (`/café/`) or percent-encoded (`/caf%C3%A9/`).
- `robots.disallow` and `robots.sitemap` values with a line break, another control character or a lone surrogate (half of an emoji) are now rejected with a clear `[astrosuite-seo]` error, instead of writing extra, unintended lines into robots.txt.
