---
"astrosuite-seo": minor
---

AI readiness. Next to `llms.txt`, the build now writes `llms-full.txt` with the text of every listed page (a `## Title` heading, the page URL and its main content as plain text), so AI tools can read your whole site in one file. The text comes from `<main>` (an article's own header, byline and footer included), or from `<body>` without navigation, header and footer. It lists the same pages as `llms.txt`, so `noindex` pages, `robots.disallow` paths and 404/500 pages are left out. Turn it off with `llms: { full: false }`.

robots.txt has two new options. `robots.contentSignal` writes a [Content Signals](https://contentsignals.org) line such as `Content-Signal: search=yes, ai-train=no`. `robots.blockAiTraining: true` disallows crawlers that only collect AI training data (GPTBot, ClaudeBot, anthropic-ai, Google-Extended, CCBot, Applebot-Extended, Bytespider, meta-externalagent) while leaving search and answer bots like OAI-SearchBot, PerplexityBot and Claude-SearchBot allowed. Both are off by default, and preview builds still block every crawler.
