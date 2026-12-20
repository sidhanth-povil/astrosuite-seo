---
'astrosuite-seo': patch
---

Adds a score and an HTML report.

- A build ends with a score from 0 to 100 in the log, the GitHub job summary and the JSON report. It is an average over the pages search engines can show, it does not change when you make the checks strict, and it never fails a build.
- `report: { html: 'seo-report.html' }` writes a report to open in a browser: the score, the problems grouped by page with a filter, the old URLs without a page, and the checks that are turned off. It is one file that loads nothing from the internet, and it is off by default.
- With the migration guard on, the job summary and the JSON report say how many old URLs are covered.
