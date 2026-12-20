# Components

## Meta tags: `<SEO />`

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

## Structured data: `<JsonLd />`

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
