# Checks

These run after every `astro build`. They only warn, until you tell them to [fail the build](ci.md#make-it-strict).

## SEO audit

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

More rule ids are used in the baseline file and the CI report (annotations, job summary and JSON): `broken-link`, `broken-anchor` and `broken-image` from the [broken-link check](#broken-link-check), and three from the [migration guard](migration.md): `migration-uncovered` (an old URL with no page and no redirect), `migration-target` (its redirect leads nowhere) and `migration-homepage` (many old URLs redirect to the homepage). They are warnings. With `linkCheck.failOnBroken` the first three are errors, and with `migration.failOnMissing` `migration-uncovered` is.

```js
seo({ site, audit: { failOnError: true, minWords: 300 } })
```

`failOnError: true` fails the build on errors. `minWords` defaults to 150; set it to `false` to skip the thin-content check. `titleMax` (60), `descriptionMin` (50) and `descriptionMax` (160) change the length limits.

### Turning rules off, or making them stricter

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

### Structured data checks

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

## Broken-link check

After the build, every internal link (`<a href>`) is checked against the built files, also one written in full with your own domain (`https://example.com/about/`, on the host of `site`). Two more checks run with it:

- **Anchors** (`broken-anchor`): a link with a `#fragment` needs an element with that `id` (or an `<a name>`) on the page it points at. `#`, `#top`, text fragments (`#:~:text=`) and client-router hashes (`#/settings`) are skipped, and so are links to pages rendered on demand. Turn it off with `anchors: false`, for example when ids are added by JavaScript.
- **Images** (`broken-image`): an internal `<img src>` needs a built file. External images, `data:` URLs and `srcset` are not checked. Turn it off with `images: false`.

On sites with an adapter, a link to a page or endpoint that is rendered on demand (`prerender = false`) or to an Astro redirect is fine too: it is matched against the route's pattern, so `/shop/hat` passes when `src/pages/shop/[slug].astro` exists. With an Astro `base` such as `/blog`, only links under `/blog/` are checked. A link that leaves the base (`/pricing/`) goes to another site on the same domain, so nothing in this build can tell whether it works.

```js
seo({ site, linkCheck: { failOnBroken: true, ignore: ['/api/'] } })
```

Broken links, anchors and images are warnings, or errors that fail the build with `failOnBroken: true`; their rule ids in the baseline and CI report are `broken-link`, `broken-anchor` and `broken-image`. `ignore` entries are path prefixes relative to your Astro `base`, like `llms.exclude`: with `base: '/blog'`, `ignore: ['/api/']` skips links to `/blog/api/...`. Links to the sitemap files are never reported, because `@astrojs/sitemap` writes them after the check runs.
