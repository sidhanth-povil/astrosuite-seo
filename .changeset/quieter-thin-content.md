---
'astrosuite-seo': patch
---

`thin-content` no longer fires on pages that are short on purpose: a page with a form of two or more fields (contact, login, sign-up), and a page where links make up half the words or more (a tag or archive list). A form or links inside `nav`, `header` or `footer` do not count, and an empty page is still reported.
