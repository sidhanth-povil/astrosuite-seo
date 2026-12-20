# robots.txt, sitemap and llms.txt

## robots.txt

Allows everything and links the sitemap. On preview builds it disallows everything instead.

```js
seo({ site, robots: { disallow: ['/admin/'] } })
```

Disallowed paths and pages marked `noindex` are left out of the sitemap, `llms.txt` and `llms-full.txt` automatically. A page counts as `noindex` when a `robots`, `googlebot` or `bingbot` meta tag (in any letter case) says `noindex` or `none`. Your own `sitemap.filter` still runs on top.

`disallow` paths are full paths from the site root, so they include your Astro `base` (`/blog/admin/`). They are matched the way crawlers match them: `*` matches anything (`/drafts/*`), a trailing `$` ends the match (`/*.pdf$`), and non-ASCII paths can be written plainly (`/café/`) or percent-encoded (`/caf%C3%A9/`).

`sitemap` is the URL on the `Sitemap:` line (default `sitemap-index.xml`, the file `@astrojs/sitemap` writes). A relative value is resolved against your `site` and Astro `base`, so with `base: '/blog'` the line reads `https://example.com/blog/sitemap-index.xml`. Like `@astrojs/sitemap`, it takes the base from the domain of `site` and ignores any path in `site` itself: `site: 'https://example.com/sub'` with `base: '/blog'` also gives `https://example.com/blog/sitemap-index.xml`, so set the full path in `base`. A value starting with `/` is taken from the domain root, and a full URL is used as is.

### AI crawlers

Tell AI systems how they may use your content with a [Content Signals](https://contentsignals.org) line. Only the keys you give are written, into the `User-agent: *` group:

```js
seo({ site, robots: { contentSignal: { search: true, aiInput: true, aiTrain: false } } })
// Content-Signal: search=yes, ai-input=yes, ai-train=no
```

To keep your content out of AI training sets, set `blockAiTraining: true`. This adds a group that disallows `/` for crawlers that only collect training data:

`GPTBot`, `ClaudeBot`, `anthropic-ai`, `Google-Extended`, `CCBot`, `Applebot-Extended`, `Bytespider`, `meta-externalagent`

Search and answer bots such as `OAI-SearchBot`, `PerplexityBot` and `Claude-SearchBot` are not blocked, so your pages can still be found and cited in AI search. Both options are off by default, and preview builds keep disallowing everything for everyone.

## Sitemap

Built on the official [`@astrojs/sitemap`](https://docs.astro.build/en/guides/integrations-guide/sitemap/). Its options pass through:

```js
seo({ sitemap: { changefreq: 'weekly' } })
```

Don't add `@astrojs/sitemap` separately; AstroSuite SEO already includes it.

## llms.txt

Lists every indexable page with its title and description (error pages such as `404` and `500` are left out, as in the sitemap), following [llmstxt.org](https://llmstxt.org). Exclude sections with `llms: { exclude: ['/drafts/'] }`. Unlike `robots.disallow`, `exclude` paths are plain prefixes relative to your Astro `base`: with `base: '/blog'`, `exclude: ['/drafts/']` leaves out `/blog/drafts/...`.

It also writes `llms-full.txt`: the same pages, each as a `## Title` heading, its URL and the page's content as Markdown, so an AI tool can read your whole site in one file. Headings, lists, tables, code blocks and links are kept (links as absolute URLs); the page's own headings start at `###`, under its title. The content comes from `<main>` (everything in it except scripts and styles), or from `<body>` without scripts, styles, navigation, header and footer when there is no `<main>`. A line of page text that starts with `#` is escaped, so content can never add a heading of its own. Turn it off with `llms: { full: false }`.
