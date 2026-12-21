---
"astrosuite-seo": patch
---

Two improvements for old WordPress addresses with a query:

- `npx astrosuite-seo check --old-urls` warns when an address such as `/blog/?p=12` shows the same page as `/blog/`, because the old page is then lost. It visits each such address once more without its query to find out, and lists that address as not checked if it can't be visited.
- The build now says `all 3 old URL paths are covered` instead of `all 3 old URLs are covered`, because it only checks paths.
