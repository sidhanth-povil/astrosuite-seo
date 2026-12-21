---
"astrosuite-seo": patch
---

The migration guard warns when an old URL picks its page with a WordPress query, such as `/?p=12`. A build has no pages per query, so these were checked as the homepage and passed without a word. The warning points to `npx astrosuite-seo check`, which visits them with their query. Which old URLs count as covered has not changed.
