# AstroSuite SEO

All-in-one SEO for [Astro](https://astro.build). One integration sets up robots.txt, a sitemap, structured data, `llms.txt`, a broken-link check and an SEO audit, with your site details configured once.

```sh
npx astro add astrosuite-seo
```

## Why

An Astro site usually needs four or five SEO packages, each configured on its own. AstroSuite SEO puts them behind one config and adds what none of them do:

- **Preview builds are never indexed.** On Cloudflare Pages, Vercel and Netlify preview deploys, robots.txt blocks crawlers and every page gets `noindex`, automatically.
- **It checks your work.** After each build it reports missing titles and descriptions, duplicate titles, missing `alt` text and broken internal links, and can fail the build on them.
- **`llms.txt`** is generated from your pages, so AI tools get a clean summary of your site.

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

That gives you `robots.txt`, `sitemap-index.xml`, `llms.txt`, and the link check and audit on every build. Every option is optional: `seo()` alone works and names the site after its hostname.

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

Disallowed paths are also left out of the sitemap.

### Sitemap

Built on the official [`@astrojs/sitemap`](https://docs.astro.build/en/guides/integrations-guide/sitemap/); its options pass through: `seo({ site, sitemap: { changefreq: 'weekly' } })`. Don't add `@astrojs/sitemap` separately.

### llms.txt

Lists every indexable page with its title and description, following [llmstxt.org](https://llmstxt.org). Exclude sections with `llms: { exclude: ['/drafts/'] }`.

### Broken-link check

After the build, every internal link and image is checked against the built files.

```js
seo({ site, linkCheck: { failOnBroken: true, ignore: ['/api/'] } })
```

### SEO audit

After the build, each indexable page is checked for:

- **Errors:** missing `<title>`, missing meta description
- **Warnings:** title over 60 characters, description outside 50-160 characters, no `<h1>` or several, missing `lang`, images without `alt`, titles or descriptions shared with another page

Set `audit: { failOnError: true }` to fail the build on errors.

## Options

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

Works with Astro 5 and later.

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
