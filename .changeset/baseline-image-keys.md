---
'astrosuite-seo': patch
---

Baseline mode: adding another image without alt text (or with a file name as alt text) to a page that already has one in the baseline now counts as a new problem, and so does a canonical that moves to a different missing page. Before, the whole page shared one baseline entry, so these new problems were hidden.
