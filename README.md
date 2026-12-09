# AstroSuite SEO

All-in-one SEO for [Astro](https://astro.build): one integration for the things every site needs.

> Work in progress. Not yet published to npm.

## Features

- [x] `robots.txt`, with automatic `Disallow: /` on Cloudflare Pages, Vercel and Netlify preview builds
- [ ] Site config: name, URL, default social image, language
- [ ] `<SEO />` component: title, description, canonical, Open Graph, Twitter
- [ ] Sitemap (built on `@astrojs/sitemap`)
- [ ] Schema.org helpers: Organization, LocalBusiness, FAQPage, Article
- [ ] `llms.txt` generated from your pages
- [ ] Broken-link check at build time

## Usage

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import seo from 'astrosuite-seo';

export default defineConfig({
  site: 'https://example.com',
  integrations: [seo({ robots: { disallow: ['/admin/'] } })],
});
```

## Repo layout

- `packages/seo`: the `astrosuite-seo` package
- `playground`: demo Astro site

## Develop

```sh
pnpm install
pnpm test   # unit + build tests
pnpm dev    # playground at localhost:4321
```

## License

MIT
