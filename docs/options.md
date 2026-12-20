# Options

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
| `report` | GitHub output on in GitHub Actions, no HTML or JSON | `false` or `{ github, html, json }`: annotations and job summary, and the paths of an [HTML](ci.md#html-report) and a JSON report |

Works with Astro 5, 6 and 7, on Node.js 22.12 or later.

Astro 7 is recommended. Several Astro security advisories, including [GHSA-26w7-cxv4-gfx2](https://github.com/advisories/GHSA-26w7-cxv4-gfx2) (remote code execution through AVIF image optimization), have a fix only in Astro 7 (7.4.7 or later covers all of them as of December 2026). AstroSuite SEO runs at build time only and does not change this either way.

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

## Troubleshooting

If the build fails with `failed to resolve import "astrosuite-seo:config"`, a page uses `<SEO />` or `<JsonLd />` but `seo()` is missing from `integrations` in `astro.config`.
