---
'astrosuite-seo': patch
---

Adds a command that checks the deployed site: `npx astrosuite-seo check https://example.com`.

- It visits the homepage, robots.txt, up to 50 pages of the sitemap and, with `--old-urls old-sitemap.xml`, every old URL, and reports what is broken, hidden from Google or redirected in the wrong way. It also checks that http and www lead to the site.
- An address that refuses the visit or does not answer is listed as not checked, never as broken, and the command does not pass when half or more of the pages or old URLs could not be checked.
- Builds check the same things as before, and nothing is checked over the network unless you run the command. Pages with a lot of text are read much faster.
