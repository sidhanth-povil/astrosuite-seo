---
"astrosuite-seo": patch
---

`npx astrosuite-seo check --old-urls` warns about every old URL with a WordPress query that picks the page, such as `/?p=12`, that leads to the homepage. A static host ignores the query and shows the homepage, so the old page is lost, but the check said nothing until there were more than three of them. Other old URLs may still lead to the homepage up to three times without a warning, and the exit code does not change.
