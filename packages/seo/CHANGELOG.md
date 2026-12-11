# astrosuite-seo

## 0.2.0

### Minor Changes

- 04f04de: AI readiness. Next to `llms.txt`, the build now writes `llms-full.txt` with the text of every listed page (a `## Title` heading, the page URL and its main content as plain text), so AI tools can read your whole site in one file. The text comes from `<main>` (an article's own header, byline and footer included), or from `<body>` without navigation, header and footer. It lists the same pages as `llms.txt`, so `noindex` pages, `robots.disallow` paths and 404/500 pages are left out. Turn it off with `llms: { full: false }`.
  
  robots.txt has two new options. `robots.contentSignal` writes a [Content Signals](https://contentsignals.org) line such as `Content-Signal: search=yes, ai-train=no`. `robots.blockAiTraining: true` disallows crawlers that only collect AI training data (GPTBot, ClaudeBot, anthropic-ai, Google-Extended, CCBot, Applebot-Extended, Bytespider, meta-externalagent) while leaving search and answer bots like OAI-SearchBot, PerplexityBot and Claude-SearchBot allowed. Both are off by default, and preview builds still block every crawler.
- f5f09b4: New baseline mode for sites that already have SEO issues: set `baseline: {}` and build once with `SEO_BASELINE=update` to save today's problems to `seo-baseline.json`. From then on, problems listed there are summarised in one line and never fail the build; only new audit issues, broken links and uncovered migration URLs are reported and count toward `failOnError`, `failOnBroken` and `failOnMissing`. Each image without alt text, each invalid JSON-LD block and each repeat of the same problem on a page has its own entry, so a new one is still caught while fixing or editing a known one does not make the others look new. Missing structured data is stored by type and property path (like `BreadcrumbList.itemListElement.name`), not by list position, so editing a breadcrumb trail or an FAQ keeps its known problems known. The build also tells you how many baseline problems you have fixed, so you can update the file and lock them in. The baseline file must be inside your project root; a path that leaves it, directly or through a symlink (dangling ones included), is an error, and the file is written through a temporary file and a rename, never through a symlink.
- b5b2e37: New CI report. On GitHub Actions, every new SEO problem now shows up as an annotation on the pull request, and the job summary gets a table with the totals and the new problems; baseline problems are left out. This is on automatically in GitHub Actions; set `report: { github: false }` or `report: false` to turn it off. Set `report: { json: 'seo-report.json' }` to also write a machine-readable report for other CI systems or scripts; its path must stay inside your project root, symlinks included (a dangling symlink is checked by its target), and it is written through a temporary file and a rename, never through a symlink. Text from your pages is escaped, so site content cannot inject its own workflow commands, break the summary table or add links and images to it.
- a601aa3: Deeper SEO audit. The build now also warns about meta descriptions that look cut off (ending in "..."), image alt text that is just a file or layer name (like `IMG_1234` or `Frame 12`), thin pages with too few words (new `audit.minWords` option, default 150, `false` to turn off), orphan pages that nothing links to, and canonical URLs that point to a missing or noindex page. Words are counted the way a reader sees them: navigation, header, footer and the markup of highlighted code blocks don't count. Links written as full URLs to your own site count for the orphan check, and the home page, 404 and 500 pages are never reported as orphans. Every audit finding now shows a stable rule id such as `[thin-content]`.
  
  Pages marked `noindex` are now left out of the sitemap automatically, and a custom `sitemap.filter` you pass no longer replaces the built-in filtering of disallowed paths: both apply.
- 9ecc55f: New migration guard: give `migration: { urls }` a list of your old site's URLs, or a sitemap or text file listing them, and every build checks that each old URL still has a page or a redirect. Redirects are read from `redirects` in your Astro config, `public/_redirects`, `vercel.json` (including `:param?` and regex groups such as `/((?!api/).*)`) and `netlify.toml`. Redirects for another domain only cover old URLs listed on that host, so a www-to-apex rule does not hide missing pages. Sitemap indexes are followed through local files only; save a remote child sitemap next to the index under the same name and it is read from there. Uncovered URLs are listed as warnings, or fail the build with `failOnMissing: true`. If no old URLs are found at all, the build warns that nothing was checked (and fails with `failOnMissing: true`). It is off by default, and never fetches anything from the network.
  
  Redirect sources can never hang the build: matching runs in a worker thread, and a source that takes more than 250 ms to match every old URL is stopped and skipped with a warning naming it and its file. A source that is clearly too complex (a repeated group that itself repeats, like `(a+)+`, or more than two `.*`-style wildcards) is skipped with a warning before it runs, in `vercel.json`, `_redirects`, `netlify.toml` and Astro `redirects` alike. A skipped source covers no old URL.
- 2c08c24: The SEO audit now checks your structured data. Any `<script type="application/ld+json">` block that is not valid JSON is reported as an error (`[structured-data-invalid]`), so `audit.failOnError` can fail the build on it. Organization, LocalBusiness (and subtypes like Restaurant or Hotel), Article, BlogPosting, NewsArticle, BreadcrumbList, FAQPage, Product and Event entities are checked for the properties Google needs to show rich results, and anything missing is reported as a warning (`[structured-data-missing]`) naming the type and the property, e.g. "Event is missing location". Other types are ignored.
- ef67329: Supported versions are now stated exactly and tested: Astro 5, 6 and 7 (`peerDependencies` no longer accepts untested future majors), on Node.js 22.12 or later. Node.js 20 is no longer supported; it has reached end of life, and Astro 7 needs Node.js 22 too.

### Patch Changes

- 0b99e9a: `llms.txt` fixes:
  
  - On sites with an Astro `base` (for example `base: '/blog'`), page URLs now include the base, so they match the sitemap instead of pointing to pages that do not exist.
  - Pages under a `robots.disallow` path are now left out, like in the sitemap.
  - Page titles and descriptions stay on their own list entry: line breaks become spaces, and `[`, `]` and `\` are escaped, so a title can no longer break the link or add its own Markdown links and headings. `llms-full.txt` headings get the same treatment, and so do the site name and description at the top of both files.
  - `(` and `)` in page URLs are percent-encoded (spaces already were), so a path like `/a)b/` no longer ends its link early.
- 23e80cd: Your 404 and 500 error pages are now treated as what they are, not as content:
  
  - `llms.txt` no longer lists them, so it matches the sitemap.
  - The audit no longer asks them for a meta description, a shorter title or more words, and leaves them out of the duplicate title and description checks. A missing title, headings, `lang`, image alt text and structured data are still checked.
- ef67329: Build log lines can no longer be split by your site's content. A link, image `alt` text or redirect source containing a line break used to start a new line in the build output, and on GitHub Actions a line that starts with `::` runs as a workflow command (fake errors, hidden log output). Line breaks in quoted content are now replaced with spaces.
- ef67329: More `noindex` pages are recognised, so they stay out of the sitemap, `llms.txt` and `llms-full.txt` and are skipped by the audit: a robots meta tag with `content="none"`, a meta name in any letter case (`<meta name="Robots">`), and `googlebot` or `bingbot` meta tags that say `noindex`. The meta description is also read whatever the letter case of its name.
- fd6278b: `robots.disallow` rules are now matched the way crawlers match them, for the sitemap and `llms.txt` alike:
  
  - `*` and a trailing `$` work as wildcards, so `disallow: ['/drafts/*']` keeps `/drafts/` pages out of the sitemap and `llms.txt` as well as out of robots.txt.
  - Rules with many `*` stay fast: they are matched without regular expressions, so no rule can make the build hang.
  - Paths with non-ASCII characters match whether you write the rule plainly (`/café/`) or percent-encoded (`/caf%C3%A9/`).
  - `robots.disallow` and `robots.sitemap` values with a line break, another control character or a lone surrogate (half of an emoji) are now rejected with a clear `[astrosuite-seo]` error, instead of writing extra, unintended lines into robots.txt.
- f2b58e2: On sites with an Astro `base` (for example `base: '/blog'`), the `Sitemap:` line in robots.txt now points to `https://example.com/blog/sitemap-index.xml`, where the sitemap actually is, instead of a missing file at the domain root. Like `@astrojs/sitemap`, the base is taken from the domain of `site`, so a path in `site` (`https://example.com/sub`) is not added to it. A `robots.sitemap` value starting with `/` or a full URL is still used as written.
- ef67329: Projects that use Astro's `strictest` TypeScript settings no longer get type errors from inside astrosuite-seo when they type-check an `astro.config.ts` that imports it. Options also accept an explicit `undefined`, e.g. `migration: isCI ? { urls } : undefined`.

## 0.1.1

### Patch Changes

- 3436cf3: `seo()` now works with no options, so `npx astro add astrosuite-seo` gives a project that builds. `site.name` defaults to the hostname of `site` in astro.config.

## 0.1.0

### Minor Changes

- ee66ab4: First release: site config, robots.txt with preview-build protection, sitemap, schema.org helpers and `<JsonLd />`, llms.txt, broken-link check, build-time SEO audit and the `<SEO />` component.
