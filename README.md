# AstroSuite SEO

[![npm](https://img.shields.io/npm/v/astrosuite-seo)](https://www.npmjs.com/package/astrosuite-seo)
[![CI](https://github.com/sidhanth-povil/astrosuite-seo/actions/workflows/ci.yml/badge.svg)](https://github.com/sidhanth-povil/astrosuite-seo/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/astrosuite-seo)](LICENSE)

**SEO for [Astro](https://astro.build) that checks itself.** One integration sets up robots.txt, a sitemap, structured data and `llms.txt`. After every build it also checks your pages and tells you what's broken before search engines find it.

```sh
npx astro add astrosuite-seo
```

That's the whole setup. Your next `astro build` writes the files and runs the checks.

---

## Why this exists

Most SEO problems aren't missing features. They're small mistakes nobody notices:

- A page ships without a meta description, or with the same title as another page.
- A link points at a page that was renamed last month.
- Images go up without `alt` text.
- A **preview deploy gets indexed by Google** and starts competing with your real site.

None of these break the build, so they go live and stay live until an audit months later. Meanwhile an Astro site usually needs four or five separate packages (sitemap, robots.txt, meta tags, structured data), each configured on its own, and none of them checks the result.

AstroSuite SEO puts the setup behind **one config** and adds the part that's usually missing: **checks on every build**, with an option to fail the build so problems never reach production.

## What a build looks like

This is real output from a small site with three pages, plus a list of the old site's URLs:

```text
[astrosuite-seo] llms.txt written (3 pages).
[astrosuite-seo] llms-full.txt written (3 pages, 0.2 KB).
[WARN] [astrosuite-seo] Broken link on /: /pricing/
[WARN] [astrosuite-seo] Error on /about/: Missing meta description [description-missing]
[WARN] [astrosuite-seo] Warning on /about/: 1 image without alt text: /team.jpg [img-alt-missing]
[WARN] [astrosuite-seo] Warning on /about/: Only 1 word of content (aim for at least 150) [thin-content]
[WARN] [astrosuite-seo] Warning on /blog/launch/: Description is 12 characters (aim for 50-160) [description-length]
[WARN] [astrosuite-seo] Warning on /blog/launch/: 2 <h1> elements (use one) [h1-multiple]
[WARN] [astrosuite-seo] Warning on /blog/launch/: Same title as / [title-duplicate]
[WARN] [astrosuite-seo] Old URL not covered: /services/ (no page and no redirect)
[@astrojs/sitemap] `sitemap-index.xml` created at `dist`
```

(Shortened: the real run also flagged the home page as thin.) Every problem names its page and a rule id you can filter on. Fix them, or set `failOnError: true` and the build refuses to ship them. On an existing site with many issues, [baseline mode](#baseline-mode) fails only on new ones.

## What you get

| | What it does | You configure |
|---|---|---|
| **Preview protection** | On Vercel, Netlify, Render, AWS Amplify and Cloudflare preview deploys, robots.txt blocks all crawlers and every built page gets `noindex`. Production is untouched. | Nothing (Cloudflare and Amplify Gen 3: [one setting](#preview-protection)) |
| **SEO audit** | 27 rules: titles, descriptions (including cut-off ones), `<h1>`, `lang`, viewport, canonical, social image, image `alt` (including file names used as alt), thin pages, orphan pages, links to redirects, hreflang, duplicates. Each rule can be turned off or made an error. | Optional `failOnError`, `rules`, `ignore`, thresholds |
| **Structured data checks** | JSON-LD parsed and checked against Google's rich-result requirements. | Nothing |
| **Broken-link check** | Every internal link, `#anchor` and image checked against the built site. | Optional `failOnBroken` |
| **Migration guard** | Old URLs from your previous site must keep a page or a redirect (`_redirects`, `vercel.json`, `netlify.toml`, Astro `redirects`). Warns when a redirect ends at a missing page, and suggests the closest page. | Old sitemap or URL list |
| **Baseline mode** | Adopt on a site with existing issues: only new problems fail the build. | `baseline: {}` |
| **CI report** | GitHub annotations and a job summary on pull requests, or a JSON report for any CI. | Nothing on GitHub |
| **robots.txt** | Links the sitemap, blocks paths you list, optional AI training opt-out and Content Signals. | Optional |
| **Sitemap** | `sitemap-index.xml` from the official `@astrojs/sitemap`, without blocked or `noindex` pages. | Nothing |
| **llms.txt + llms-full.txt** | Your pages for AI assistants ([llmstxt.org](https://llmstxt.org)): a list, and the full content as Markdown in one file. | Nothing |
| **`<SEO />` component** | Title, description, canonical, hreflang, Open Graph and Twitter tags, with site-wide defaults. | Per page |
| **`<JsonLd />` + schema builders** | Typed builders for Organization, WebSite, LocalBusiness, FAQPage, Article, Breadcrumbs, Product, Event, Person, VideoObject and SoftwareApplication, safely escaped. | Per page |

Works with Astro 5, 6 and 7 on Node.js 22.12 or later.

## Quick start

### 1. Install

```sh
npx astro add astrosuite-seo
```

Or install it yourself with `npm i astrosuite-seo` and add it to `astro.config.mjs`.

### 2. Configure (optional)

With no options, the site name comes from your `site` URL. Add your details to get better titles, social cards and `llms.txt`:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import seo from 'astrosuite-seo';

export default defineConfig({
  site: 'https://example.com', // needed for the sitemap, llms.txt and absolute URLs
  integrations: [
    seo({
      site: {
        name: 'Example',
        description: 'What this site is about, in one sentence.',
        image: '/og.jpg',
        twitter: '@example',
      },
    }),
  ],
});
```

### 3. Build

```sh
npx astro build
```

You get `robots.txt`, `sitemap-index.xml` and `llms.txt` in `dist/`, plus the audit and link report in your terminal.

### 4. Make it strict (recommended for CI)

```js
seo({
  site: { name: 'Example' },
  linkCheck: { failOnBroken: true },
  audit: { failOnError: true },
})
```

Now a broken link or a page without a title or description fails the build, so it can't be deployed.

## Adding it to a site that already has SEO

Nothing of yours is replaced:

- **Your own `@astrojs/sitemap`** in `astro.config` is kept, with its options. No second sitemap is written.
- **Your own `robots.txt`** (in `public/` or a route) wins; Astro logs that the generated one was skipped.
- **Your own `llms.txt` or `llms-full.txt`** is kept, and the build log says the generated one was skipped.
- **Redirects in `public/_redirects`, `vercel.json` or `netlify.toml`** count: a link they cover is not reported as broken.

To run only the checks and write no files, turn the generators off:

```js
seo({ sitemap: false, robots: false, llms: false })
```

If the build fails with `failed to resolve import "astrosuite-seo:config"`, a page uses `<SEO />` or `<JsonLd />` but `seo()` is missing from `integrations` in `astro.config`.

## Features in detail

### Meta tags: `<SEO />`

```astro
---
import SEO from 'astrosuite-seo/SEO.astro';
---
<head>
  <SEO title="About" description="Who we are." />
</head>
```

Renders the title (through `titleTemplate`, default `%s | <name>`), description, canonical URL, Open Graph and Twitter tags. Anything you leave out falls back to the site config. Relative image and canonical paths become absolute URLs.

| Prop | Type | Default |
|---|---|---|
| `title` | `string` | site name |
| `description` | `string` | `site.description` |
| `image`, `imageAlt` | `string` | `site.image` |
| `imageWidth`, `imageHeight` | `number` | Written as `og:image:width` and `og:image:height` |
| `canonical` | `string \| false` | page URL without query string |
| `noindex` | `boolean` | `false` (always `true` on preview builds) |
| `maxImagePreview` | `'none' \| 'standard' \| 'large' \| false` | `'large'`: indexable pages get `<meta name="robots" content="max-image-preview:large">`, which Google needs to show large images. `false` writes nothing. |
| `twitterCreator` | `string` | |
| `alternates` | `{ hreflang, href }[]` | Other language versions, see below |
| `type` | `'website' \| 'article'` | `'website'` |
| `article` | `{ publishedTime, modifiedTime, authors, tags }` | |

For a page that exists in several languages, list every version, this page included, and each one gets a `<link rel="alternate" hreflang>`:

```astro
<SEO
  title="About"
  alternates={[
    { hreflang: 'en', href: '/about/' },
    { hreflang: 'fr', href: '/fr/about/' },
    { hreflang: 'x-default', href: '/about/' },
  ]}
/>
```

Already using [astro-seo](https://github.com/jonasmerlin/astro-seo) for meta tags? Keep it. Skip `<SEO />`, and the rest of AstroSuite SEO still works.

### Structured data: `<JsonLd />`

```astro
---
import JsonLd from 'astrosuite-seo/JsonLd.astro';
import { faqPage, localBusiness } from 'astrosuite-seo/schema';
---
<JsonLd schema={[
  localBusiness({ name: 'Example', type: 'EntertainmentBusiness', telephone: '+1 312 555 0100', address: { city: 'Chicago', region: 'IL', country: 'US' } }),
  faqPage([{ question: 'Do you travel?', answer: 'Yes, across the Midwest.' }]),
]} />
```

Builders: `organization`, `website`, `localBusiness`, `faqPage`, `article`, `breadcrumbs`, `product`, `event`, `person`, `videoObject`, `softwareApplication`. An `article` author can be a name or `{ name, url }`. Several entities go into one `@graph`. Output is escaped, so page content can never close the `<script>` tag.

### Preview protection

When a build runs as a preview on a known host, the site is marked not indexable:

| Host | Detected by | Indexable when |
|---|---|---|
| Cloudflare Pages | `CF_PAGES`, `CF_PAGES_BRANCH` | branch is your `productionBranch` |
| Cloudflare Workers Builds | `WORKERS_CI`, `WORKERS_CI_BRANCH` | branch is your `productionBranch` |
| Vercel | `VERCEL_ENV` | `production` |
| Netlify | `NETLIFY`, `CONTEXT` | `production` |
| Render | `RENDER`, `IS_PULL_REQUEST` | not a pull request preview |
| AWS Amplify (apps before Gen 3) | `AWS_APP_ID`, `AWS_PULL_REQUEST_ID` | not a pull request preview |

**On Cloudflare, set `productionBranch`.** Cloudflare tells a build its branch, but not which branch is your live site:

```js
seo({ productionBranch: 'main' })
```

Without it nothing is guessed, because a wrong guess would take a live site out of search: the build stays indexable, and on a branch other than `main` or `master` the log says so. (Cloudflare Pages also sends an `X-Robots-Tag: noindex` header on its preview deployments by default.)

**On AWS Amplify Gen 3, set `SEO_INDEXABLE=false` in the preview environment** (`aws amplifygen3 var set SEO_INDEXABLE false --env preview`). Its documented build variables do not say that a build is a preview, so it cannot be detected.

On a preview, robots.txt becomes `Disallow: /` and every built HTML page gets a `noindex` tag, whether or not it uses `<SEO />`. A page rendered on demand gets it only through `<SEO />`. Anywhere else, the site is indexable.

The audit, link check, sitemap and `llms.txt` work on a preview as they do in production, so `failOnError` catches a problem before you merge. Only pages you marked `noindex` yourself are skipped.

`Disallow: /` keeps crawlers, AI ones included, from reading a preview at all. A search engine can still list the bare address of a blocked page, without its content, when another site links to it. If a preview must stay private, put it behind your host's access protection.

On any other host, set the environment variable `SEO_INDEXABLE=false` for preview or staging builds (and `SEO_INDEXABLE=true` to force indexing). It wins over the host detection above. The `indexable: true` or `false` option wins over both.

### robots.txt

Allows everything and links the sitemap. On preview builds it disallows everything instead.

```js
seo({ site, robots: { disallow: ['/admin/'] } })
```

Disallowed paths and pages marked `noindex` are left out of the sitemap, `llms.txt` and `llms-full.txt` automatically. A page counts as `noindex` when a `robots`, `googlebot` or `bingbot` meta tag (in any letter case) says `noindex` or `none`. Your own `sitemap.filter` still runs on top.

`disallow` paths are full paths from the site root, so they include your Astro `base` (`/blog/admin/`). They are matched the way crawlers match them: `*` matches anything (`/drafts/*`), a trailing `$` ends the match (`/*.pdf$`), and non-ASCII paths can be written plainly (`/café/`) or percent-encoded (`/caf%C3%A9/`).

`sitemap` is the URL on the `Sitemap:` line (default `sitemap-index.xml`, the file `@astrojs/sitemap` writes). A relative value is resolved against your `site` and Astro `base`, so with `base: '/blog'` the line reads `https://example.com/blog/sitemap-index.xml`. Like `@astrojs/sitemap`, it takes the base from the domain of `site` and ignores any path in `site` itself: `site: 'https://example.com/sub'` with `base: '/blog'` also gives `https://example.com/blog/sitemap-index.xml`, so set the full path in `base`. A value starting with `/` is taken from the domain root, and a full URL is used as is.

#### AI crawlers

Tell AI systems how they may use your content with a [Content Signals](https://contentsignals.org) line. Only the keys you give are written, into the `User-agent: *` group:

```js
seo({ site, robots: { contentSignal: { search: true, aiInput: true, aiTrain: false } } })
// Content-Signal: search=yes, ai-input=yes, ai-train=no
```

To keep your content out of AI training sets, set `blockAiTraining: true`. This adds a group that disallows `/` for crawlers that only collect training data:

`GPTBot`, `ClaudeBot`, `anthropic-ai`, `Google-Extended`, `CCBot`, `Applebot-Extended`, `Bytespider`, `meta-externalagent`

Search and answer bots such as `OAI-SearchBot`, `PerplexityBot` and `Claude-SearchBot` are not blocked, so your pages can still be found and cited in AI search. Both options are off by default, and preview builds keep disallowing everything for everyone.

### Sitemap

Built on the official [`@astrojs/sitemap`](https://docs.astro.build/en/guides/integrations-guide/sitemap/). Its options pass through:

```js
seo({ sitemap: { changefreq: 'weekly' } })
```

Don't add `@astrojs/sitemap` separately; AstroSuite SEO already includes it.

### llms.txt

Lists every indexable page with its title and description (error pages such as `404` and `500` are left out, as in the sitemap), following [llmstxt.org](https://llmstxt.org). Exclude sections with `llms: { exclude: ['/drafts/'] }`. Unlike `robots.disallow`, `exclude` paths are plain prefixes relative to your Astro `base`: with `base: '/blog'`, `exclude: ['/drafts/']` leaves out `/blog/drafts/...`.

It also writes `llms-full.txt`: the same pages, each as a `## Title` heading, its URL and the page's content as Markdown, so an AI tool can read your whole site in one file. Headings, lists, tables, code blocks and links are kept (links as absolute URLs); the page's own headings start at `###`, under its title. The content comes from `<main>` (everything in it except scripts and styles), or from `<body>` without scripts, styles, navigation, header and footer when there is no `<main>`. A line of page text that starts with `#` is escaped, so content can never add a heading of its own. Turn it off with `llms: { full: false }`.

### Broken-link check

After the build, every internal link (`<a href>`) is checked against the built files, also one written in full with your own domain (`https://example.com/about/`, on the host of `site`). Two more checks run with it:

- **Anchors** (`broken-anchor`): a link with a `#fragment` needs an element with that `id` (or an `<a name>`) on the page it points at. `#`, `#top`, text fragments (`#:~:text=`) and client-router hashes (`#/settings`) are skipped, and so are links to pages rendered on demand. Turn it off with `anchors: false`, for example when ids are added by JavaScript.
- **Images** (`broken-image`): an internal `<img src>` needs a built file. External images, `data:` URLs and `srcset` are not checked. Turn it off with `images: false`.

On sites with an adapter, a link to a page or endpoint that is rendered on demand (`prerender = false`) or to an Astro redirect is fine too: it is matched against the route's pattern, so `/shop/hat` passes when `src/pages/shop/[slug].astro` exists. With an Astro `base` such as `/blog`, only links under `/blog/` are checked. A link that leaves the base (`/pricing/`) goes to another site on the same domain, so nothing in this build can tell whether it works.

```js
seo({ site, linkCheck: { failOnBroken: true, ignore: ['/api/'] } })
```

Broken links, anchors and images are warnings, or errors that fail the build with `failOnBroken: true`; their rule ids in the baseline and CI report are `broken-link`, `broken-anchor` and `broken-image`. `ignore` entries are path prefixes relative to your Astro `base`, like `llms.exclude`: with `base: '/blog'`, `ignore: ['/api/']` skips links to `/blog/api/...`. Links to the sitemap files are never reported, because `@astrojs/sitemap` writes them after the check runs.

### SEO audit

After the build, each indexable page is checked. Every finding has a stable rule id, shown in brackets in the build output so you can search for it or filter on it in CI.

| Rule | Level | Flags |
|---|---|---|
| `title-missing` | error | no `<title>` |
| `title-multiple` | warning | more than one `<title>` in `<head>` |
| `title-long` | warning | title over 60 characters (`titleMax`) |
| `description-missing` | error | no meta description |
| `description-multiple` | warning | more than one meta description |
| `description-length` | warning | description outside 50-160 characters (`descriptionMin`, `descriptionMax`) |
| `description-truncated` | warning | description ends in `...`, `…` or `[…]` (a cut-off auto excerpt) |
| `h1-missing`, `h1-multiple` | warning | no `<h1>`, or more than one |
| `lang-missing` | warning | no `lang` on `<html>` |
| `viewport-missing` | warning | no viewport meta tag |
| `canonical-missing`, `canonical-multiple` | warning | no canonical link, or more than one |
| `og-image-missing` | warning | no `og:image`, so shared links show no preview image |
| `img-alt-missing` | warning | `<img>` without an `alt` attribute |
| `img-alt-filename` | warning | alt text that is a file or design-tool layer name, like `IMG_1234`, `photo.jpg`, `Screenshot 2024...`, `Frame 12` or `Untitled`. Empty `alt=""` is fine for decorative images. |
| `thin-content` | warning | fewer than `minWords` visible words (scripts, styles, `nav`, `header` and `footer` don't count). Skipped on pages that are short on purpose: a page with a form of two or more fields (contact, login), and a page where links make up half the words or more (a tag or archive list). |
| `orphan-page` | warning | no other page links here (never the home page, 404 or 500) |
| `canonical-target` | warning | the canonical URL points to a page on this site that wasn't built, or is `noindex` |
| `link-redirect` | warning | a link to a page that only redirects (an Astro `redirects` entry in a static build); link to the new address instead |
| `hreflang-invalid` | warning | a `<link rel="alternate" hreflang>` value that is not a language code (`en`, `pt-BR`, `x-default`) |
| `hreflang-no-self` | warning | a page's hreflang links leave out the page itself |
| `hreflang-no-return` | warning | a page lists a language version that does not link back; search engines ignore one-way hreflang |
| `title-duplicate`, `description-duplicate` | warning | same title or description as another page |
| `structured-data-invalid` | error | a `<script type="application/ld+json">` block that is not valid JSON |
| `structured-data-missing` | warning | a JSON-LD entity missing a property Google needs for rich results (see below) |

More rule ids are used in the baseline file and the CI report (annotations, job summary and JSON): `broken-link`, `broken-anchor` and `broken-image` from the [broken-link check](#broken-link-check), and three from the [migration guard](#migration-guard): `migration-uncovered` (an old URL with no page and no redirect), `migration-target` (its redirect leads nowhere) and `migration-homepage` (many old URLs redirect to the homepage). They are warnings. With `linkCheck.failOnBroken` the first three are errors, and with `migration.failOnMissing` `migration-uncovered` is.

```js
seo({ site, audit: { failOnError: true, minWords: 300 } })
```

`failOnError: true` fails the build on errors. `minWords` defaults to 150; set it to `false` to skip the thin-content check. `titleMax` (60), `descriptionMin` (50) and `descriptionMax` (160) change the length limits.

#### Turning rules off, or making them stricter

`rules` sets one rule at a time: `'off'` skips it, `'warn'` makes it a warning and `'error'` makes it an error, so `failOnError` fails the build on it. A rule you leave out keeps the level in the table above.

```js
seo({
  site,
  audit: {
    failOnError: true,
    rules: {
      'h1-multiple': 'off',        // this design uses several <h1>
      'img-alt-missing': 'error',  // fail the build on a missing alt
      'description-missing': 'warn',
    },
    ignore: ['/legal/', '/*/print/'],
  },
})
```

`ignore` lists pages the audit reports nothing on. Entries are path prefixes relative to your Astro `base` (`/legal/` covers every page under it), and `*` and a trailing `$` work as in `robots.disallow`. An ignored page still counts for the other pages: its links keep a page from being an orphan, and a page with the same title is still told so. A rule id that does not exist stops the build with a message listing the valid ones. `broken-link` and `migration-uncovered` are not audit rules; use `linkCheck` and `migration` for those.

Error pages (`404` and `500`, also under a locale such as `/fr/404/`) never appear in search results, so they skip `title-long`, `description-missing`, `description-length`, `description-truncated`, `thin-content`, `canonical-missing`, `og-image-missing`, `orphan-page` and the duplicate checks. They still get the page-health rules: a missing or repeated title, headings, `lang`, viewport, image alt text and structured data.

#### Structured data checks

Every JSON-LD block is parsed, and each top-level entity (including arrays and `@graph`) is checked against Google's rich-result requirements. `@type` can be a string or an array; other types are ignored.

| Type | Needs |
|---|---|
| `Organization` | `name`, `url` |
| `LocalBusiness` and subtypes (`Restaurant`, `Dentist`, `Hotel`, any `...Business` or `...Store`) | `name`, `address` |
| `Article`, `BlogPosting`, `NewsArticle` | `headline`; `image` and `datePublished` are recommended and warned about too |
| `BreadcrumbList` | `itemListElement`, each with `position`, `name`, and an `item` URL (except the last) |
| `FAQPage` | `mainEntity` questions, each with `name` and `acceptedAnswer.text` |
| `Product` | `name`, plus one of `offers`, `review` or `aggregateRating` |
| `Event` | `name`, `startDate`, `location` |

The `astrosuite-seo/schema` builders pass these checks when you give them the fields above.

### Migration guard

Moving a site to Astro? List the old site's URLs and the build checks that each one still lands somewhere: a built page or file, or a redirect. Off by default.

```js
seo({ site, migration: { urls: 'old-sitemap.xml', failOnMissing: true } })
```

`urls` is either a list (`['/about', 'https://old.example.com/blog/hello/']`) or a file path relative to your project root:

- a sitemap XML: every `<loc>` is read. In a sitemap index, children given as relative paths (`<loc>part-1.xml</loc>`, resolved next to the index file) are read too; remote children are never fetched from the network. Sitemap indexes list children as full URLs (`https://old.example.com/sitemap-0.xml`), so save each child next to the index under the same file name (`sitemap-0.xml`) and it is read from there; a remote child with no local copy is skipped with a warning.
- a text file with one URL or path per line; lines starting with `#` are comments.

For pages, only the path of each URL matters, and a trailing slash doesn't. An old path is covered when:

- a built page or file exists for it, or a route rendered on demand matches it (the same matching as the broken-link check, relative to your Astro `base`), or
- a redirect matches it, from any of:
  - `redirects` in `astro.config` (`[param]` and `[...rest]` segments work; relative to `base`),
  - `public/_redirects` (Netlify and Cloudflare Pages: `*` splats and `:placeholder` segments; `4xx` rules don't count),
  - `vercel.json` `redirects[].source` (`:param`, `:param*`, `:param+`, `:param?`, `:param(regex)` and `(regex)` groups, nested ones like `/((?!api/).*)` included; a source that can't be read is skipped with a warning),
  - `netlify.toml` `[[redirects]]` `from = "..."`.

A redirect for one host (an absolute `from` like `https://old.example.com/blog/*`, or a `vercel.json` `has` host condition) only covers old URLs listed with that host. A whole-domain move such as `https://www.example.com/* https://example.com/:splat` covers nothing by itself, because each path still needs a page on the new site. Redirect sources can be written percent-encoded (`/caf%C3%A9`) or not (`/café`).

A redirect source can never hang the build. Matching runs in a worker thread, and a source that takes more than 250 ms to match all the old URLs is stopped and skipped with a warning: `The redirect source "..." in vercel.json took too long to match and was skipped, so it covers no old URL.` A source that is clearly too complex (a repeated group that itself repeats, like `(a+)+`, or more than two `*` / `.*`-style wildcards) is skipped with a warning before it runs, from any of the files above. A skipped source covers no old URL; the other sources still count.

**Where the redirects end.** A redirect only helps when it ends at a real page, so each one is followed, through chains of up to 10 hops and with `:splat` and parameters filled in (a rule that makes the address longer on every hop is given up on):

- one that ends at a page that does not exist, or that loops, is reported as `Old URL leads nowhere: /x/ (its redirect ends at /gone/, which is not a page in this build)`.
- when more than three old URLs end at the homepage you get one warning, because [Google may treat those as missing pages](https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes).

Both are warnings and never fail the build, also with `failOnMissing`: a host can serve paths that are not in the build's files.

What the build cannot prove is not reported: redirects to another domain, rules with conditions (a country, cookie or query string), rewrites (status 200), targets rendered on demand or matched by a `vercel.json` rewrite, `.xml`, `.txt`, `.json` and `.gz` files, targets under `/api/`, `/.netlify/`, `/_vercel/` or `/cdn-cgi/`, and targets outside your Astro `base`. An old URL that a route rendered on demand also matches is not followed either. Functions in `functions/` hide only the paths they are named after. When something that is not read may answer any path, no redirect is reported as leading nowhere: Netlify functions, `_worker.js`, a `main` worker of your own in the wrangler file, `middleware.ts`, `vercel.ts`, `routes`, `cleanUrls` or `proxy` in `vercel.json`, or, on a server, Astro middleware and the i18n `fallback`. If another app serves part of your domain, list its paths in `linkCheck.ignore` and redirects to them are left alone too. The check reads the files and does not run your host, so it can miss a redirect that fails there. For example, Cloudflare matches a trailing slash exactly, and follows a redirect even when a page exists at the same address. Try a few old URLs on a preview deploy before you launch.

**Suggestions.** When a built page has nearly the same words in its address, the report names it (`Closest page: /careers/`), and for old URLs without a page or redirect the log ends with a `redirects` block to paste into `astro.config`. Addresses with a dot, such as `/career.php`, get a suggestion but are not in the block. There is no block when the site has a `base`, or with the Vercel adapter unless `trailingSlash` is `always`: that adapter then does not redirect an old URL that ends in a slash. Nothing is redirected for you. The match uses only the words in the address, so check each one.

Each uncovered path is reported as `Old URL not covered: /x/ (no page and no redirect)`; when everything is covered you get a one-line summary. If no old URLs are found at all (an empty list or file, or a sitemap index whose children were all skipped), you get a warning that nothing was checked. `failOnMissing: true` fails the build instead of only warning, in both cases. Files are only read, never run: `vercel.json` is parsed as JSON, `netlify.toml` with a small line reader, and Astro redirects come from the resolved Astro config. The `urls` file must be inside your project root.

### Baseline mode

Adopting the checks on a site that already has many issues? Turn on baseline mode and the build fails only on problems that are **new**:

```js
seo({ baseline: {}, audit: { failOnError: true }, linkCheck: { failOnBroken: true } })
```

Create the baseline once, and commit it:

```sh
SEO_BASELINE=update astro build
```

This writes every current problem (audit issues including structured data, broken links, uncovered migration URLs, redirects that lead nowhere) to `seo-baseline.json` in your project root (sorted, so diffs stay readable) and does not fail the build. Change the file with `baseline: { path: 'ci/seo-baseline.json' }`; the path is relative to the project root and must stay inside it, also through symlinks. A symlink at the file itself is followed only when its target is inside the root, even if that target does not exist yet, and the file is replaced through a temporary file and a rename, so it is never written through a symlink.

On later builds, problems listed in the baseline are summarised in one line (`12 known issues from seo-baseline.json`) and never fail the build. New problems are reported as usual, and `failOnError`, `failOnBroken` and `failOnMissing` apply to them only. When baseline problems are gone you get `3 baseline issues fixed; update the baseline to lock them in`: run the update command again so they cannot come back unnoticed.

The baseline file is only written with `SEO_BASELINE=update`. If it is missing you get a warning with that command; if it is not a valid baseline file the build stops with an error saying so. Each problem is stored as `<rule>|<page>|<detail>` (for example `broken-link|/blog/|/old-post/` or `title-long|/about/|`), so changing a count in a message, like a title's length, does not make it a new problem. Image alt problems get one entry per image (`img-alt-missing|/|hero.png`), invalid JSON-LD is keyed by its order among the page's invalid blocks (so editing a known broken block keeps it known), missing structured data by its type and property path without list positions (`structured-data-missing|/faq/|FAQPage.mainEntity.acceptedAnswer.text`, so adding or reordering breadcrumb items or FAQ questions keeps known ones known), and a broken canonical keeps its target. So a new image without alt text, or a canonical pointing somewhere else, is still new, while fixing one known image or adding a valid JSON-LD block does not make the others look new. When the same problem appears twice on a page (for example two events both missing `startDate`), the second is stored as `...#2`, so adding another copy is new too. Count-only rules such as `h1-multiple` stay one entry per page.

### CI report

On GitHub Actions the checks report straight into the pull request, with no setup: each **new** problem (known baseline problems are left out) becomes an annotation, `::error` for errors and for problems that fail the build, `::warning` otherwise, at most 50 plus one "...and N more" line. The job summary gets a short section with the totals (errors, warnings, broken links, uncovered old URLs, known from the baseline) and a table of up to 50 new problems. Page titles, links and messages come from your site's content, so they are escaped before they are printed (in the job summary table, `\`, `|`, `[` and `]` too, so they cannot break a column or add links and images), and line breaks in them are removed from the build log lines: content can never start a workflow command of its own.

This turns on by itself when `GITHUB_ACTIONS` is `true`. Turn it on elsewhere with `report: { github: true }`, off with `report: { github: false }`, or turn the whole report off with `report: false`.

For other CI systems, dashboards or scripts, write a JSON report:

```js
seo({ report: { json: 'seo-report.json' } })
```

The path is relative to the project root and must stay inside it, also through symlinks (the same rules as the baseline file). The file is written on every build, also when the build fails, and lists every problem, known ones included:

```json
{
  "version": 1,
  "totals": { "errors": 1, "warnings": 3, "brokenLinks": 1, "uncoveredUrls": 0, "known": 12 },
  "problems": [
    { "key": "broken-link|/blog/|/old-post/", "rule": "broken-link", "level": "warning", "page": "/blog/", "message": "Broken link: /old-post/", "known": false }
  ]
}
```

`totals` counts new problems, except `known`. `key` is the problem's baseline key; an issue that sums up several items (such as images without alt text) also has `keys`, one per item. `level` is `error` for a broken link or uncovered old URL when `failOnBroken` or `failOnMissing` is on. For an uncovered old URL, `page` is the old URL, and `suggestion` is the closest page when there is one.

## Options

Every option is optional. Pass `false` to turn a feature off. Invalid options stop the build with a message naming the option.

| Option | Default | |
|---|---|---|
| `site.name` | hostname of `site` | Used in titles, Open Graph, llms.txt |
| `site.description`, `site.image`, `site.twitter` | | Defaults for every page |
| `site.locale` | `'en'` | Written as `og:locale` when it has a territory: `en-US` or `en_US` gives `en_US`. A bare language like `en` is not a valid `og:locale`, so the tag is left out. |
| `site.titleTemplate` | `'%s \| <name>'` | Must contain `%s` |
| `indexable` | auto | `false` on host preview builds, or with `SEO_INDEXABLE=false` |
| `productionBranch` | | The branch of your live site. Needed on Cloudflare, so other branches count as previews |
| `robots` | on | `false` or `{ disallow, sitemap, contentSignal, blockAiTraining }` |
| `sitemap` | on | `false` or `@astrojs/sitemap` options |
| `llms` | on, with `llms-full.txt` | `false` or `{ exclude, full }` |
| `linkCheck` | on, warn only | `false` or `{ failOnBroken, ignore, anchors, images }` |
| `audit` | on, warn only | `false` or `{ failOnError, minWords, titleMax, descriptionMin, descriptionMax, rules, ignore }` |
| `migration` | off | `{ urls, failOnMissing }`: old URLs that must keep a page or a redirect |
| `baseline` | off | `{}` or `{ path }`: fail only on problems not in the baseline file (`SEO_BASELINE=update` writes it) |
| `report` | GitHub output on in GitHub Actions, no JSON | `false` or `{ github, json }`: annotations and job summary, and a JSON report path |

Works with Astro 5, 6 and 7, on Node.js 22.12 or later.

Astro 7 is recommended. Several Astro security advisories, including [GHSA-26w7-cxv4-gfx2](https://github.com/advisories/GHSA-26w7-cxv4-gfx2) (remote code execution through AVIF image optimization), have a fix only in Astro 7 (7.4.7 or later covers all of them as of December 2026). AstroSuite SEO runs at build time only and does not change this either way.

## Roadmap

AstroSuite SEO aims to be the SEO check that runs on every Astro build and pull request. Ideas and bug reports are welcome in [issues](https://github.com/sidhanth-povil/astrosuite-seo/issues).

## Develop

```sh
pnpm install
pnpm test                               # unit tests + real Astro builds
pnpm --filter astrosuite-seo typecheck
pnpm dev                                # playground at localhost:4321
```

See [CONTRIBUTING.md](CONTRIBUTING.md). Releases are published from GitHub Actions with [npm provenance](https://docs.npmjs.com/generating-provenance-statements) and approved by a maintainer.

## License

MIT
