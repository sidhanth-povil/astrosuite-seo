# AstroSuite SEO

The build-time SEO checker for [Astro](https://astro.build). After every `astro build` it audits each built page, checks internal links, JSON-LD and the URLs of your old site, and reports the problems straight into your CI, so SEO regressions are caught before they ship. The same integration also writes robots.txt, the sitemap, `llms.txt` and `llms-full.txt`.

```sh
npx astro add astrosuite-seo
```

## Why

Most SEO packages for Astro render `<head>` tags. AstroSuite SEO checks what you actually built, on every build and in CI:

- **SEO audit of every built page.** Missing or overlong titles and descriptions, duplicates, `<h1>` problems, missing or file-name `alt` text, thin content, orphan pages and broken canonicals, each with a stable rule id.
- **Rich-result checks.** Invalid JSON-LD is an error, and Organization, LocalBusiness, Article, BreadcrumbList, FAQPage, Product and Event entities are checked for the properties Google needs.
- **Broken internal links** are found against the built files.
- **Migration guard.** Moving to Astro? Every old URL must still have a page or a redirect, read from your Astro config, `_redirects`, `vercel.json` or `netlify.toml`.
- **Baseline mode.** Adopt the checks on an existing site and fail the build only on **new** problems.
- **Made for CI.** GitHub annotations on the pull request, a job summary table, and a JSON report for any other CI. Each check can warn or fail the build.
- **Preview builds are never indexed.** On Cloudflare Pages, Vercel and Netlify preview deploys, robots.txt blocks crawlers and every page gets `noindex`, automatically.
- **Ready for AI crawlers.** `llms.txt` and `llms-full.txt` are generated from your pages, robots.txt can carry a Content Signals line and block AI-training-only crawlers.

Already using [astro-seo](https://github.com/jonasmerlin/astro-seo) for meta tags? Keep it. Turn off nothing; just don't use our `<SEO />` component.

## Setup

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

That gives you `robots.txt`, `sitemap-index.xml`, `llms.txt`, `llms-full.txt`, and the link check and audit on every build. Every option is optional: `seo()` alone works and names the site after its hostname.

## Features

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
| `canonical` | `string \| false` | page URL without query string |
| `noindex` | `boolean` | `false` (always `true` on preview builds) |
| `type` | `'website' \| 'article'` | `'website'` |
| `article` | `{ publishedTime, modifiedTime, authors, tags }` | |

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

Builders: `organization`, `website`, `localBusiness`, `faqPage`, `article`, `breadcrumbs`. Several entities go into one `@graph`. Output is escaped so page content can never close the script tag.

### robots.txt

Allows everything and links the sitemap. On preview builds it disallows everything instead.

```js
seo({ site, robots: { disallow: ['/admin/'] } })
```

Disallowed paths and pages marked `noindex` are left out of the sitemap, `llms.txt` and `llms-full.txt` automatically. A page counts as `noindex` when a `robots`, `googlebot` or `bingbot` meta tag (in any letter case) says `noindex` or `none`. Your own `sitemap.filter` still runs on top.

`disallow` paths are full paths from the site root, so they include your Astro `base` (`/blog/admin/`). They are matched the way crawlers match them: `*` matches anything (`/drafts/*`), a trailing `$` ends the match (`/*.pdf$`), and non-ASCII paths can be written plainly (`/café/`) or percent-encoded (`/caf%C3%A9/`).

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

Built on the official [`@astrojs/sitemap`](https://docs.astro.build/en/guides/integrations-guide/sitemap/); its options pass through: `seo({ site, sitemap: { changefreq: 'weekly' } })`. Don't add `@astrojs/sitemap` separately.

### llms.txt

Lists every indexable page with its title and description (error pages such as `404` and `500` are left out, as in the sitemap), following [llmstxt.org](https://llmstxt.org). Exclude sections with `llms: { exclude: ['/drafts/'] }`. Unlike `robots.disallow`, `exclude` paths are plain prefixes relative to your Astro `base`: with `base: '/blog'`, `exclude: ['/drafts/']` leaves out `/blog/drafts/...`.

It also writes `llms-full.txt`: the same pages, each as a `## Title` heading, its URL and the page's text, so an AI tool can read your whole site in one file. The text comes from `<main>` (everything in it except scripts and styles), or from `<body>` without scripts, styles, navigation, header and footer when there is no `<main>`. Turn it off with `llms: { full: false }`.

### Broken-link check

After the build, every internal link (`<a href>`) is checked against the built files. Image sources are not checked.

```js
seo({ site, linkCheck: { failOnBroken: true, ignore: ['/api/'] } })
```

### SEO audit

After the build, each indexable page is checked. Every finding has a stable rule id, shown in brackets in the build output so you can search for it or filter on it in CI.

| Rule | Level | Flags |
|---|---|---|
| `title-missing` | error | no `<title>` |
| `title-long` | warning | title over 60 characters |
| `description-missing` | error | no meta description |
| `description-length` | warning | description outside 50-160 characters |
| `description-truncated` | warning | description ends in `...`, `…` or `[…]` (a cut-off auto excerpt) |
| `h1-missing`, `h1-multiple` | warning | no `<h1>`, or more than one |
| `lang-missing` | warning | no `lang` on `<html>` |
| `img-alt-missing` | warning | `<img>` without an `alt` attribute |
| `img-alt-filename` | warning | alt text that is a file or design-tool layer name, like `IMG_1234`, `photo.jpg`, `Screenshot 2024...`, `Frame 12` or `Untitled`. Empty `alt=""` is fine for decorative images. |
| `thin-content` | warning | fewer than `minWords` visible words (scripts, styles, `nav`, `header` and `footer` don't count) |
| `orphan-page` | warning | no other page links here (never the home page, 404 or 500) |
| `canonical-target` | warning | the canonical URL points to a page on this site that wasn't built, or is `noindex` |
| `title-duplicate`, `description-duplicate` | warning | same title or description as another page |
| `structured-data-invalid` | error | a `<script type="application/ld+json">` block that is not valid JSON |
| `structured-data-missing` | warning | a JSON-LD entity missing a property Google needs for rich results (see below) |

```js
seo({ site, audit: { failOnError: true, minWords: 300 } })
```

`failOnError: true` fails the build on errors. `minWords` defaults to 150; set it to `false` to skip the thin-content check.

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

- a built page or file exists for it (the same matching as the broken-link check, relative to your Astro `base`), or
- a redirect matches it, from any of:
  - `redirects` in `astro.config` (`[param]` and `[...rest]` segments work; relative to `base`),
  - `public/_redirects` (Netlify and Cloudflare Pages: `*` splats and `:placeholder` segments; `4xx` rules don't count),
  - `vercel.json` `redirects[].source` (`:param`, `:param*`, `:param+`, `:param?`, `:param(regex)` and `(regex)` groups, nested ones like `/((?!api/).*)` included; a source that can't be read is skipped with a warning),
  - `netlify.toml` `[[redirects]]` `from = "..."`.

A redirect for one host (an absolute `from` like `https://old.example.com/blog/*`, or a `vercel.json` `has` host condition) only covers old URLs listed with that host. A whole-domain move such as `https://www.example.com/* https://example.com/:splat` covers nothing by itself, because each path still needs a page on the new site. Redirect sources can be written percent-encoded (`/caf%C3%A9`) or not (`/café`).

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

This writes every current problem (audit issues including structured data, broken links, uncovered migration URLs) to `seo-baseline.json` in your project root (sorted, so diffs stay readable) and does not fail the build. Change the file with `baseline: { path: 'ci/seo-baseline.json' }`; the path is relative to the project root.

On later builds, problems listed in the baseline are summarised in one line (`12 known issues from seo-baseline.json`) and never fail the build. New problems are reported as usual, and `failOnError`, `failOnBroken` and `failOnMissing` apply to them only. When baseline problems are gone you get `3 baseline issues fixed; update the baseline to lock them in`: run the update command again so they cannot come back unnoticed.

The baseline file is only written with `SEO_BASELINE=update`. If it is missing you get a warning with that command; if it is not a valid baseline file the build stops with an error saying so. Each problem is stored as `<rule>|<page>|<detail>` (for example `broken-link|/blog/|/old-post/` or `title-long|/about/|`), so changing a count in a message, like a title's length, does not make it a new problem. Image alt problems get one entry per image (`img-alt-missing|/|hero.png`), invalid JSON-LD is keyed by its order among the page's invalid blocks (so editing a known broken block keeps it known), and a broken canonical keeps its target. So a new image without alt text, or a canonical pointing somewhere else, is still new, while fixing one known image or adding a valid JSON-LD block does not make the others look new. When the same problem appears twice on a page (for example two events both missing `startDate`), the second is stored as `...#2`, so adding another copy is new too. Count-only rules such as `h1-multiple` stay one entry per page.

### CI report

On GitHub Actions the checks report straight into the pull request, with no setup: each **new** problem (known baseline problems are left out) becomes an annotation, `::error` for errors and for problems that fail the build, `::warning` otherwise, at most 50 plus one "...and N more" line. The job summary gets a short section with the totals (errors, warnings, broken links, uncovered old URLs, known from the baseline) and a table of up to 50 new problems. Page titles, links and messages come from your site's content, so they are escaped before they are printed, and line breaks in them are removed from the build log lines: content can never start a workflow command of its own.

This turns on by itself when `GITHUB_ACTIONS` is `true`. Turn it on elsewhere with `report: { github: true }`, off with `report: { github: false }`, or turn the whole report off with `report: false`.

For other CI systems, dashboards or scripts, write a JSON report:

```js
seo({ report: { json: 'seo-report.json' } })
```

The path is relative to the project root and must stay inside it. The file is written on every build, also when the build fails, and lists every problem, known ones included:

```json
{
  "version": 1,
  "totals": { "errors": 1, "warnings": 3, "brokenLinks": 1, "uncoveredUrls": 0, "known": 12 },
  "problems": [
    { "key": "broken-link|/blog/|/old-post/", "rule": "broken-link", "level": "warning", "page": "/blog/", "message": "Broken link: /old-post/", "known": false }
  ]
}
```

`totals` counts new problems, except `known`. `key` is the problem's baseline key; an issue that sums up several items (such as images without alt text) also has `keys`, one per item. `level` is `error` for a broken link or uncovered old URL when `failOnBroken` or `failOnMissing` is on. For an uncovered old URL, `page` is the old URL.

## Options

| Option | Default | |
|---|---|---|
| `site.name` | hostname of `site` | Used in titles, Open Graph, llms.txt |
| `site.description`, `site.image`, `site.twitter` | | Defaults for every page |
| `site.locale` | `'en'` | |
| `site.titleTemplate` | `'%s \| <name>'` | Must contain `%s` |
| `indexable` | auto | `false` on host preview builds |
| `robots` | on | `false` or `{ disallow, sitemap, contentSignal, blockAiTraining }` |
| `sitemap` | on | `false` or `@astrojs/sitemap` options |
| `llms` | on, with `llms-full.txt` | `false` or `{ exclude, full }` |
| `linkCheck` | on, warn only | `false` or `{ failOnBroken, ignore }` |
| `audit` | on, warn only | `false` or `{ failOnError, minWords }` |
| `migration` | off | `{ urls, failOnMissing }`: old URLs that must keep a page or a redirect |
| `baseline` | off | `{}` or `{ path }`: fail only on problems not in the baseline file (`SEO_BASELINE=update` writes it) |
| `report` | GitHub output on in GitHub Actions, no JSON | `false` or `{ github, json }`: annotations and job summary, and a JSON report path |

Works with Astro 5, 6 and 7, on Node.js 22.12 or later.

## Develop

```sh
pnpm install
pnpm test                               # unit tests + real Astro builds
pnpm --filter astrosuite-seo typecheck
pnpm dev                                # playground at localhost:4321
```

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT
