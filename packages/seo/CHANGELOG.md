# astrosuite-seo

## 0.6.4

### Patch Changes

- 8848de6: `npx astrosuite-seo check --old-urls` warns about every old URL with a WordPress query that picks the page, such as `/?p=12`, that leads to the homepage. A static host ignores the query and shows the homepage, so the old page is lost, but the check said nothing until there were more than three of them. Other old URLs may still lead to the homepage up to three times without a warning, and the exit code does not change.
- 2d43908: Two improvements for old WordPress addresses with a query:
  
  - `npx astrosuite-seo check --old-urls` warns when an address such as `/blog/?p=12` shows the same page as `/blog/`, because the old page is then lost. It visits each such address once more without its query to find out, and lists that address as not checked if it can't be visited.
  - The build now says `all 3 old URL paths are covered` instead of `all 3 old URLs are covered`, because it only checks paths.

## 0.6.3

### Patch Changes

- 563165a: The migration guard warns when an old URL picks its page with a WordPress query, such as `/?p=12`. A build has no pages per query, so these were checked as the homepage and passed without a word. The warning points to `npx astrosuite-seo check`, which visits them with their query. Which old URLs count as covered has not changed.

## 0.6.2

### Patch Changes

- a7591a2: Adds a command that checks the deployed site: `npx astrosuite-seo check https://example.com`.
  
  - It visits the homepage, robots.txt, up to 50 pages of the sitemap and, with `--old-urls old-sitemap.xml`, every old URL, and reports what is broken, hidden from Google or redirected in the wrong way. It also checks that http and www lead to the site.
  - An address that refuses the visit or does not answer is listed as not checked, never as broken, and the command does not pass when half or more of the pages or old URLs could not be checked.
  - Builds check the same things as before, and nothing is checked over the network unless you run the command. Pages with a lot of text are read much faster.

## 0.6.1

### Patch Changes

- 75f0afb: Adds a score and an HTML report.
  
  - A build ends with a score from 0 to 100 in the log, the GitHub job summary and the JSON report. It is an average over the pages search engines can show, it does not change when you make the checks strict, and it never fails a build.
  - `report: { html: 'seo-report.html' }` writes a report to open in a browser: the score, the problems grouped by page with a filter, the old URLs without a page, and the checks that are turned off. It is one file that loads nothing from the internet, and it is off by default.
  - With the migration guard on, the job summary and the JSON report say how many old URLs are covered.

## 0.6.0

### Minor Changes

- c2903df: The migration guard follows redirects to where they end, and suggests pages for old URLs that lead nowhere.
  
  - An old URL whose redirect ends at a page that is not in the build, or that loops, gets a `migration-target` warning. Before, any matching redirect counted as fine.
  - When more than three old URLs redirect to the homepage you get one `migration-homepage` warning, because Google may treat them as missing pages.
  - Both are warnings only: they never fail the build, also with `migration.failOnMissing`. Which old URLs count as covered has not changed.
  - For an old URL that leads nowhere, the closest built page is named in the message and in the JSON report (`suggestion`). For old URLs without a page or redirect the log also ends with a `redirects` block to paste into `astro.config`. Nothing is redirected automatically.
  - What the build cannot prove is not reported: other domains, rules with conditions, rewrites, pages rendered on demand, paths that functions or middleware may serve, and paths in `linkCheck.ignore`.

## 0.5.0

### Minor Changes

- 4689bfa: The package now ships compiled JavaScript with type declarations instead of TypeScript source. Projects set to `node16` or `nodenext` no longer get type errors from its files, and `@types/node` is no longer one of its dependencies. Import paths stay the same.
- 568d714: Preview builds are detected on Cloudflare and checked like production, and the link check reads more links.
  
  Previews:
  
  - New option `productionBranch`. Cloudflare does not tell a build which branch is the live one, and the `CF_PAGES_PRODUCTION_BRANCH` variable this package looked for is not one Cloudflare sets, so Cloudflare Pages previews were built as indexable. Set `productionBranch: 'main'` and builds of other branches are treated as previews, on Cloudflare Pages and on Workers Builds. Without it the build stays indexable and, on a branch other than `main` or `master`, says so in the log. A `CF_PAGES_PRODUCTION_BRANCH` you set yourself still works.
  - The audit now runs on preview builds. Before, `<SEO />` marked every page of a preview `noindex` and the audit skips such pages, so it passed without checking anything, also with `failOnError`. A preview build that passed before can now fail on a real error.
  - Every built page of a preview gets `noindex`, also one that does not use `<SEO />`.
  - The sitemap, `llms.txt` and `llms-full.txt` of a preview list the same pages as in production, instead of none.
  
  Link check:
  
  - Absolute links, anchors and images on your own domain (`https://example.com/about/`) are checked like relative ones, so a site can see new `broken-link`, `broken-anchor` and `broken-image` problems after updating. Use `linkCheck.ignore` for paths another app serves on the same domain.
  - An `href` that is not a valid URL no longer stops the build.
  - Spaces around an `href` are ignored, as browsers do. An external link with a leading space is no longer reported as broken.

## 0.4.3

### Patch Changes

- f0b0338: The sitemap now reaches the deployed site on Vercel. With the `@astrojs/vercel` adapter the built files were copied to `.vercel/output/static` before the sitemap was written, so `sitemap-index.xml` and `sitemap-0.xml` were missing there while `robots.txt` pointed at them. The sitemap is now written in this integration's own build step, before anything an adapter adds.

## 0.4.2

### Patch Changes

- 56f27ac: `thin-content` no longer fires on pages that are short on purpose: a page with a form of two or more fields (contact, login, sign-up), and a page where links make up half the words or more (a tag or archive list). A form or links inside `nav`, `header` or `footer` do not count, and an empty page is still reported.
- 3869d40: - TypeScript projects that have no Node types of their own no longer get type errors from this package's files: it now brings `@types/node` itself.
  - The build warns when `llms-full.txt` is larger than 5 MB, which is more than most AI tools read, and names the options that shrink it (`llms.exclude`, `llms.full`).

## 0.4.1

### Patch Changes

- 25dea64: Safer on a site that already has its own SEO files.
  
  - An `llms.txt` or `llms-full.txt` the site already builds (from `public/` or a route) is kept. Before, it was overwritten without a word; now the build log says the generated file was skipped.
  - A site that already lists `@astrojs/sitemap` keeps its own, with its options. Before, a second one was added and the sitemap was written twice.
  - A link covered by a redirect in `public/_redirects`, `vercel.json` or `netlify.toml` is no longer reported as broken.
  - A page whose address only ends in `404` or `500`, such as `/products/500/`, is no longer treated as an error page. Only `/404` and `/500`, also under one locale folder (`/fr/404`), are.

## 0.4.0

### Minor Changes

- 0d2c7a6: `llms-full.txt` is now Markdown, and the audit checks hreflang.
  
  `llms-full.txt` keeps each page's structure instead of flattening it to one line of text: headings (starting at `###`, under the page's `## Title`), paragraphs, lists, tables, code blocks and links, with links written as absolute URLs. A line of page text that starts with `#` is escaped, so content cannot add a heading of its own, and a code block's fence is always longer than any run of backticks inside it.
  
  Three new audit rules, all warnings, for pages with `<link rel="alternate" hreflang>`:
  
  - `hreflang-invalid`: a value that is not a language code such as `en`, `pt-BR` or `x-default` (for example `en_US`).
  - `hreflang-no-self`: the links leave out the page itself.
  - `hreflang-no-return`: a listed language version does not link back. Search engines ignore one-way hreflang.
- f693e2b: `<SEO />` and the schema builders cover more.
  
  `<SEO />`:
  
  - `alternates` writes `<link rel="alternate" hreflang>` for the other language versions of a page.
  - `imageWidth` and `imageHeight` write `og:image:width` and `og:image:height`.
  - `twitterCreator` writes `twitter:creator`.
  - Indexable pages now get `<meta name="robots" content="max-image-preview:large">`, which Google needs to show large image previews. Change it with `maxImagePreview="standard"` or `"none"`, or leave the tag out with `maxImagePreview={false}`. Pages with `noindex`, and preview builds, are unchanged.
  
  `astrosuite-seo/schema`:
  
  - New builders: `product`, `event` (a place or an online URL as location), `person`, `videoObject` and `softwareApplication`.
  - `article` authors can be `{ name, url }` as well as a name.

### Patch Changes

- db8d0eb: Require node-html-parser 9.0.22 or newer, which moves to domutils 4 and dom-serializer 3 and drops the older versions that security scanners flag.

## 0.3.0

### Minor Changes

- 58bf827: The SEO audit can now be tuned per rule and per page.
  
  `audit.rules` sets one rule at a time: `'off'` skips it, `'warn'` makes it a warning and `'error'` makes it an error, so `audit.failOnError` fails the build on it. For example `rules: { 'h1-multiple': 'off', 'img-alt-missing': 'error' }`. Rules you leave out keep their level. A rule id that does not exist stops the build with a message listing the valid ones.
  
  `audit.ignore` lists pages the audit reports nothing on, such as `ignore: ['/legal/', '/*/print/']`. Entries are path prefixes relative to your Astro `base`, and `*` and a trailing `$` work as in `robots.disallow`.
  
  The `Rule` and `RuleSetting` types are exported for typed configs.
- c0d428c: Seven new audit rules, all warnings:
  
  - `canonical-missing` and `canonical-multiple`: no canonical link, or more than one.
  - `og-image-missing`: no `og:image`, so shared links show no preview image.
  - `viewport-missing`: no viewport meta tag.
  - `title-multiple` and `description-multiple`: more than one `<title>` in `<head>`, or more than one meta description.
  - `link-redirect`: a link to a page that only redirects (an Astro `redirects` entry in a static build).
  
  Existing sites will see new warnings after updating. They do not fail a build with `failOnError`, which only counts errors. Turn any of them off with `audit.rules`, e.g. `{ 'og-image-missing': 'off' }`. Error pages (404, 500) are not asked for a canonical or a social image.
  
  New audit options `titleMax` (default 60), `descriptionMin` (50) and `descriptionMax` (160) change the length limits of `title-long` and `description-length`.
  
  Preview protection now also covers Render and AWS Amplify pull request previews. On any other host, set the environment variable `SEO_INDEXABLE=false` for preview or staging builds: it wins over host detection, and the `indexable` option wins over both.
  
  An option with a wrong value now names the option, e.g. `audit.failOnError: ...`, instead of only `audit: Invalid input`.
- e6e820c: The broken-link check now also checks anchors and images.
  
  - `broken-anchor`: a link with a `#fragment` needs an element with that `id` (or an `<a name>`) on the page it points at. `#`, `#top`, text fragments (`#:~:text=`) and client-router hashes (`#/settings`) are skipped, and so are links to pages rendered on demand.
  - `broken-image`: an internal `<img src>` needs a built file. External images, `data:` URLs and `srcset` are not checked.
  
  Both are on by default and follow `linkCheck.failOnBroken` and `linkCheck.ignore`. A site that builds with `failOnBroken: true` can now fail on a broken anchor or a missing image that was not reported before; fix them, turn a check off with `linkCheck: { anchors: false }` or `{ images: false }`, or use baseline mode. In the JSON report and the job summary, `brokenLinks` counts all three.

### Patch Changes

- 13ece43: Fixes for sites with an adapter, a `base`, and for `<SEO />`:
  
  - Sites with pages rendered on demand: a link to a page or endpoint with `prerender = false`, or to an Astro redirect, is no longer reported as a broken link, and the migration guard counts such a route as covering an old URL. They are matched against the route's pattern, so `/shop/hat` passes when `src/pages/shop/[slug].astro` exists. Before, only files in the build output counted, so every such link was "broken".
  - Sites with an Astro `base` (for example `base: '/blog'`): a link that leaves the base, like `/pricing/`, is no longer checked. It goes to another site on the same domain, so this build cannot tell whether it works. Before, it was compared with this site's own pages: `/about` passed when `/blog/about` existed, and a working link to the main site was reported as broken.
  - `<SEO />`: a page title containing `$&`, `$1` or another `$` pattern is now written as it is. Before, `Save $& more` became `Save %s more`.
  - `<SEO />`: `og:locale` is now written in the form Open Graph asks for: `site.locale: 'en-US'` (or `en_US`) gives `en_US`. A bare language such as the default `en` is not a valid `og:locale`, so the tag is left out instead of written wrongly.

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
