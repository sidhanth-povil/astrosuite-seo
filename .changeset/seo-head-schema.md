---
'astrosuite-seo': minor
---

`<SEO />` and the schema builders cover more.

`<SEO />`:

- `alternates` writes `<link rel="alternate" hreflang>` for the other language versions of a page.
- `imageWidth` and `imageHeight` write `og:image:width` and `og:image:height`.
- `twitterCreator` writes `twitter:creator`.
- Indexable pages now get `<meta name="robots" content="max-image-preview:large">`, which Google needs to show large image previews. Change it with `maxImagePreview="standard"` or `"none"`, or leave the tag out with `maxImagePreview={false}`. Pages with `noindex`, and preview builds, are unchanged.

`astrosuite-seo/schema`:

- New builders: `product`, `event` (a place or an online URL as location), `person`, `videoObject` and `softwareApplication`.
- `article` authors can be `{ name, url }` as well as a name.
