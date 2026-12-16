---
'astrosuite-seo': minor
---

Seven new audit rules, all warnings:

- `canonical-missing` and `canonical-multiple`: no canonical link, or more than one.
- `og-image-missing`: no `og:image`, so shared links show no preview image.
- `viewport-missing`: no viewport meta tag.
- `title-multiple` and `description-multiple`: more than one `<title>` in `<head>`, or more than one meta description.
- `link-redirect`: a link to a page that only redirects (an Astro `redirects` entry in a static build).

Existing sites will see new warnings after updating. They do not fail a build with `failOnError`, which only counts errors. Turn any of them off with `audit.rules`, e.g. `{ 'og-image-missing': 'off' }`. Error pages (404, 500) are not asked for a canonical or a social image.

New audit options `titleMax` (default 60), `descriptionMin` (50) and `descriptionMax` (160) change the length limits of `title-long` and `description-length`.

Preview protection now also covers Render and AWS Amplify pull request previews. On any other host, set the environment variable `SEO_INDEXABLE=false` for preview or staging builds: it wins over host detection, and the `indexable` option wins over both.

An option with a wrong value now names the option, e.g. `audit.failOnError: ...`, instead of only `audit: Invalid input`.
