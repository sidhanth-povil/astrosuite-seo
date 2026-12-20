# AstroSuite SEO

**SEO checks for every [Astro](https://astro.build) build.** Finds broken links, missing tags and old URLs you lose in a migration, and can fail the build before they go live.

[![npm](https://img.shields.io/npm/v/astrosuite-seo)](https://www.npmjs.com/package/astrosuite-seo)
[![CI](https://github.com/sidhanth-povil/astrosuite-seo/actions/workflows/ci.yml/badge.svg)](https://github.com/sidhanth-povil/astrosuite-seo/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/astrosuite-seo)](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/LICENSE)

![A terminal running astro build. AstroSuite SEO reports a broken link, a missing meta description and two old URLs without a page, then fails the build.](https://raw.githubusercontent.com/sidhanth-povil/astrosuite-seo/main/docs/demo.svg)

## Quick start

```sh
npx astro add astrosuite-seo
```

Set `site` in `astro.config.mjs` if you haven't yet, then build:

```sh
npx astro build
```

That's it. The build now checks every page and writes `robots.txt`, a sitemap and `llms.txt`. Problems are warnings until you [make it strict](#make-it-strict).

Works with Astro 5, 6 and 7 on Node.js 22.12 or later.

## Features

**Checks**

- **[Migration guard](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/migration.md)**: every URL of your old site must still have a page or a redirect. Suggests the closest page when one is missing.
- **[SEO audit](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/checks.md#seo-audit)**: 27 rules for titles, descriptions, headings, canonicals, alt text, hreflang, duplicates and more.
- **[Broken links](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/checks.md#broken-link-check)**: internal links, `#anchors` and images.
- **[Structured data](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/checks.md#structured-data-checks)**: JSON-LD checked against what Google needs for rich results.
- **[CI report](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/ci.md)**: annotations on GitHub pull requests, a JSON report, and a baseline so only new problems fail the build.
- **[Live site check](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/live-check.md)**: after a deploy, visits the real site: old URLs, sitemap pages, `noindex`, robots.txt, and http and www redirects.
- **[Preview protection](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/preview-protection.md)**: blocks crawlers and adds `noindex` on preview builds. Most hosts already send `noindex` on their standard preview URLs; this also marks custom preview domains and Netlify branch deploys, where they don't. Cloudflare needs [one setting](#on-cloudflare).

**Files and components**

- **[robots.txt, sitemap and llms.txt](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/generated-files.md)**: written on every build, with an optional AI training opt-out.
- **[`<SEO />`](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/components.md#meta-tags-seo-)**: title, description, canonical, Open Graph and Twitter tags.
- **[`<JsonLd />`](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/components.md#structured-data-jsonld-)**: typed builders for articles, products, events, local businesses and more.

## Configuration

Everything is optional. A typical setup:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import seo from 'astrosuite-seo';

export default defineConfig({
  site: 'https://example.com',
  integrations: [
    seo({
      site: {
        name: 'Example',
        description: 'What this site is about, in one sentence.',
        image: '/og.jpg',
      },
    }),
  ],
});
```

See [all options](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/options.md).

### Make it strict

Fail the build on a broken link, or on a page without a title or description:

```js
seo({
  linkCheck: { failOnBroken: true },
  audit: { failOnError: true },
})
```

Already have many issues? Use a [baseline](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/ci.md#baseline-mode), and only new ones fail.

### On Cloudflare

Cloudflare doesn't tell a build which branch is your live site, so name it. Other branches then count as previews:

```js
seo({ productionBranch: 'main' })
```

### Moving a site to Astro

Save the old site's sitemap in your project and point to it:

```js
seo({ migration: { urls: 'old-sitemap.xml' } })
```

After the launch, check that the old URLs work on the real site too:

```sh
npx astrosuite-seo check https://example.com --old-urls old-sitemap.xml
```

## Already have SEO set up?

Nothing of yours is replaced:

- Your own `@astrojs/sitemap`, `robots.txt` and `llms.txt` are kept.
- Already using [astro-seo](https://github.com/jonasmerlin/astro-seo) for meta tags? Keep it and skip `<SEO />`.
- Redirects in `_redirects`, `vercel.json` and `netlify.toml` are read, so links they cover are not reported as broken.

Only want the checks? Turn the files off:

```js
seo({ sitemap: false, robots: false, llms: false })
```

## How it compares

| | AstroSuite SEO | [astro-seo-audit](https://www.npmjs.com/package/astro-seo-audit) | [astro-seo-enforcer](https://www.npmjs.com/package/astro-seo-enforcer) | [astro-aeo](https://www.npmjs.com/package/astro-aeo) | [astro-seo](https://www.npmjs.com/package/astro-seo) |
|---|:---:|:---:|:---:|:---:|:---:|
| Checks old URLs after a migration | ✅ | | | | |
| Adds `noindex` to preview builds | ✅ | | | | |
| Audits built pages, can fail CI | ✅ | ✅ | ✅ | ✅ | |
| Baseline: fail only on new problems | ✅ | ✅ | | | |
| Writes robots.txt, sitemap, llms.txt | ✅ | | | ✅ | |
| Meta tag component | ✅ | | | ✅ | ✅ |
| HTML report and score | ✅ | ✅ | ✅ | ✅ | |
| Checks the live site after a deploy | ✅ | | ✅ | ✅ | |

Based on each package's own documentation in December 2026. Something wrong or out of date? [Open an issue](https://github.com/sidhanth-povil/astrosuite-seo/issues).

## Documentation

- [Checks: SEO audit, structured data and links](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/checks.md)
- [Migration guard](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/migration.md)
- [Live site check](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/live-check.md)
- [Preview protection](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/preview-protection.md)
- [CI: strict mode, baseline and reports](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/ci.md)
- [robots.txt, sitemap and llms.txt](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/generated-files.md)
- [Components: `<SEO />` and `<JsonLd />`](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/components.md)
- [All options and troubleshooting](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/docs/options.md)

## Contributing

Ideas and bug reports are welcome in [issues](https://github.com/sidhanth-povil/astrosuite-seo/issues). To work on the code, see [CONTRIBUTING.md](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/CONTRIBUTING.md).

Releases are published from GitHub Actions with [npm provenance](https://docs.npmjs.com/generating-provenance-statements).

## License

[MIT](https://github.com/sidhanth-povil/astrosuite-seo/blob/main/LICENSE)
