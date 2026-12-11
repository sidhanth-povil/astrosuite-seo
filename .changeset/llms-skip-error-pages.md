---
"astrosuite-seo": patch
---

Your 404 and 500 error pages are now treated as what they are, not as content:

- `llms.txt` no longer lists them, so it matches the sitemap.
- The audit no longer asks them for a meta description, a shorter title or more words, and leaves them out of the duplicate title and description checks. A missing title, headings, `lang`, image alt text and structured data are still checked.
