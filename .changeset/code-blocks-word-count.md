---
"astrosuite-seo": patch
---

The thin-content check no longer counts the HTML markup inside code blocks as words. Pages with syntax-highlighted code (Markdown and MDX code fences) were getting about three times their real word count for the code, so thin pages could slip past the check. Only the code text itself is counted now.
