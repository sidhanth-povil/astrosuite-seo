# Preview protection

**Your host may already cover you.** Vercel, Netlify (Deploy Previews), Cloudflare and Render send an `X-Robots-Tag: noindex` header on their standard preview URLs. They don't send it everywhere:

- [Vercel](https://vercel.com/docs/deployments/environments): not on a custom domain assigned to a branch, such as `staging.example.com`.
- [Netlify](https://docs.netlify.com/deploy/deploy-overview/): not on the latest deploy of a branch (branch deploys).
- [Cloudflare Workers](https://developers.cloudflare.com/workers/previews/custom-domains/): not on custom preview domains.

This feature marks the build itself, so it applies there too.

When a build runs as a preview on a known host, the site is marked not indexable:

| Host | Detected by | Indexable when |
|---|---|---|
| Cloudflare Pages | `CF_PAGES`, `CF_PAGES_BRANCH` | branch is your `productionBranch` |
| Cloudflare Workers Builds | `WORKERS_CI`, `WORKERS_CI_BRANCH` | branch is your `productionBranch` |
| Vercel | `VERCEL_ENV` | `production` |
| Netlify | `NETLIFY`, `CONTEXT` | `production` |
| Render | `RENDER`, `IS_PULL_REQUEST` | not a pull request preview |
| AWS Amplify (apps before Gen 3) | `AWS_APP_ID`, `AWS_PULL_REQUEST_ID` | not a pull request preview |

**On Cloudflare, set `productionBranch`.** Cloudflare tells a build its branch, but not which branch is your live site:

```js
seo({ productionBranch: 'main' })
```

Without it nothing is guessed, because a wrong guess would take a live site out of search: the build stays indexable, and on a branch other than `main` or `master` the log says so. (Cloudflare Pages also sends an `X-Robots-Tag: noindex` header on its preview deployments by default.)

**On AWS Amplify Gen 3, set `SEO_INDEXABLE=false` in the preview environment** (`aws amplifygen3 var set SEO_INDEXABLE false --env preview`). Its documented build variables do not say that a build is a preview, so it cannot be detected.

On a preview, robots.txt becomes `Disallow: /` and every built HTML page gets a `noindex` tag, whether or not it uses `<SEO />`. A page rendered on demand gets it only through `<SEO />`. Anywhere else, the site is indexable.

The audit, link check, sitemap and `llms.txt` work on a preview as they do in production, so `failOnError` catches a problem before you merge. Only pages you marked `noindex` yourself are skipped.

`Disallow: /` keeps crawlers, AI ones included, from reading a preview at all. It also keeps them from seeing a `noindex`, [because a blocked page is not read](https://developers.google.com/search/docs/crawling-indexing/block-indexing): a search engine can still list the bare address of a blocked page, without its content, when another site links to it. If a preview must stay private, put it behind your host's access protection.

On any other host, set the environment variable `SEO_INDEXABLE=false` for preview or staging builds (and `SEO_INDEXABLE=true` to force indexing). It wins over the host detection above. The `indexable: true` or `false` option wins over both.
