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

This is real output from a small site with three pages:

```text
[astrosuite-seo] llms.txt written (3 pages).
[WARN] [astrosuite-seo] Broken link on /: /pricing/
[WARN] [astrosuite-seo] Error on /about/: Missing meta description
[WARN] [astrosuite-seo] Warning on /about/: 1 image without alt text: /team.jpg
[WARN] [astrosuite-seo] Warning on /blog/launch/: Description is 12 characters (aim for 50-160)
[WARN] [astrosuite-seo] Warning on /blog/launch/: 2 <h1> elements (use one)
[WARN] [astrosuite-seo] Warning on /blog/launch/: Same title as /
[@astrojs/sitemap] `sitemap-index.xml` created at `dist`
```

Six problems, each with the page it's on. Fix them, or set `failOnError: true` and the build refuses to ship them.

## What you get

| | What it does | You configure |
|---|---|---|
| **Preview protection** | On Cloudflare Pages, Vercel and Netlify preview deploys, robots.txt blocks all crawlers and every page gets `noindex`. Production is untouched. | Nothing |
| **robots.txt** | Allows crawling, links the sitemap, blocks paths you list. | Optional `disallow` |
| **Sitemap** | `sitemap-index.xml` from the official `@astrojs/sitemap`, without your blocked paths. | Nothing |
| **llms.txt** | A clean list of your pages with titles and descriptions for AI assistants ([llmstxt.org](https://llmstxt.org)). | Nothing |
| **Broken-link check** | Every internal link checked against the built site. | Optional `failOnBroken` |
| **SEO audit** | Missing or long titles, description length, `<h1>` count, `lang`, image `alt`, duplicate titles and descriptions. | Optional `failOnError` |
| **`<SEO />` component** | Title, description, canonical, Open Graph and Twitter tags, with site-wide defaults. | Per page |
| **`<JsonLd />` + schema builders** | Typed builders for Organization, WebSite, LocalBusiness, FAQPage, Article and Breadcrumbs, safely escaped. | Per page |

Works with Astro 5 and later, tested on Node 22 and 24.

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
| `canonical` | `string \| false` | page URL without query string |
| `noindex` | `boolean` | `false` (always `true` on preview builds) |
| `type` | `'website' \| 'article'` | `'website'` |
| `article` | `{ publishedTime, modifiedTime, authors, tags }` | |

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

Builders: `organization`, `website`, `localBusiness`, `faqPage`, `article`, `breadcrumbs`. Several entities go into one `@graph`. Output is escaped, so page content can never close the `<script>` tag.

### Preview protection

When a build runs as a preview on a known host, the site is marked not indexable:

| Host | Detected by | Indexable when |
|---|---|---|
| Cloudflare Pages | `CF_PAGES`, `CF_PAGES_BRANCH`, `CF_PAGES_PRODUCTION_BRANCH` | branch is the production branch |
| Vercel | `VERCEL_ENV` | `production` |
| Netlify | `NETLIFY`, `CONTEXT` | `production` |

On a preview, robots.txt becomes `Disallow: /` and `<SEO />` adds `noindex` to every page. Anywhere else, the site is indexable. Override with `indexable: true` or `false`.

### robots.txt

```js
seo({ robots: { disallow: ['/admin/'] } })
```

Allows everything else and links the sitemap. Disallowed paths are also left out of the sitemap.

### Sitemap

Built on the official [`@astrojs/sitemap`](https://docs.astro.build/en/guides/integrations-guide/sitemap/). Its options pass through:

```js
seo({ sitemap: { changefreq: 'weekly' } })
```

Don't add `@astrojs/sitemap` separately; AstroSuite SEO already includes it.

### llms.txt

Lists every indexable page with its title and description, following [llmstxt.org](https://llmstxt.org). Leave sections out with `llms: { exclude: ['/drafts/'] }`.

### Broken-link check

After the build, every internal link (`<a href>`) is checked against the built files, including links to assets like PDFs. External links aren't fetched, so the check is fast and works offline.

```js
seo({ linkCheck: { failOnBroken: true, ignore: ['/api/'] } })
```

### SEO audit

After the build, each indexable page is checked for:

- **Errors:** missing `<title>`, missing meta description
- **Warnings:** title over 60 characters, description outside 50-160 characters, no `<h1>` or several, missing `lang`, images without `alt`, titles or descriptions shared with another page

Pages marked `noindex` are skipped. Set `audit: { failOnError: true }` to fail the build on errors.

## Options

Every option is optional. Pass `false` to turn a feature off.

| Option | Default | |
|---|---|---|
| `site.name` | hostname of `site` | Used in titles, Open Graph, llms.txt |
| `site.description`, `site.image`, `site.twitter` | | Defaults for every page |
| `site.locale` | `'en'` | |
| `site.titleTemplate` | `'%s \| <name>'` | Must contain `%s` |
| `indexable` | auto | `false` on host preview builds |
| `robots` | on | `false` or `{ disallow, sitemap }` |
| `sitemap` | on | `false` or `@astrojs/sitemap` options |
| `llms` | on | `false` or `{ exclude }` |
| `linkCheck` | on, warn only | `false` or `{ failOnBroken, ignore }` |
| `audit` | on, warn only | `false` or `{ failOnError }` |

Invalid options stop the build with a message naming the option, e.g. `site.titleTemplate: titleTemplate must contain %s`.

## Roadmap

AstroSuite SEO aims to be the SEO check that runs on every Astro build and pull request. Next up:

- **Baseline mode:** adopt it on an existing site with many issues and fail only on new ones.
- **Pull request reports:** results as GitHub annotations and a job summary.
- **Migration guard:** moving from WordPress or another CMS? Give it your old sitemap and the build fails if an old URL has neither a page nor a redirect.
- **Deeper checks:** cut-off descriptions, file names used as alt text, thin pages, orphan pages, canonical and sitemap conflicts, rich-result requirements for structured data.
- **AI readiness:** `llms-full.txt` and robots.txt rules for AI crawlers.

Ideas and bug reports are welcome in [issues](https://github.com/sidhanth-povil/astrosuite-seo/issues).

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
