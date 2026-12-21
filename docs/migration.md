# Migration guard

Moving a site to Astro? List the old site's URLs and the build checks that each one still lands somewhere: a built page or file, or a redirect. Off by default.

```js
seo({ site, migration: { urls: 'old-sitemap.xml', failOnMissing: true } })
```

`urls` is either a list (`['/about', 'https://old.example.com/blog/hello/']`) or a file path relative to your project root:

- a sitemap XML: every `<loc>` is read. In a sitemap index, children given as relative paths (`<loc>part-1.xml</loc>`, resolved next to the index file) are read too; remote children are never fetched from the network. Sitemap indexes list children as full URLs (`https://old.example.com/sitemap-0.xml`), so save each child next to the index under the same file name (`sitemap-0.xml`) and it is read from there; a remote child with no local copy is skipped with a warning.
- a text file with one URL or path per line; lines starting with `#` are comments.

For pages, only the path of each URL matters, and a trailing slash doesn't. A build has no pages per query, so `/?p=12` is checked as `/`. When your list has WordPress addresses like that (`p`, `page_id`, `attachment_id`, `cat`, `tag`, `author` or `feed` in the query) you get one warning; the [live site check](live-check.md) visits them with their query. An old path is covered when:

- a built page or file exists for it, or a route rendered on demand matches it (the same matching as the broken-link check, relative to your Astro `base`), or
- a redirect matches it, from any of:
  - `redirects` in `astro.config` (`[param]` and `[...rest]` segments work; relative to `base`),
  - `public/_redirects` (Netlify and Cloudflare Pages: `*` splats and `:placeholder` segments; `4xx` rules don't count),
  - `vercel.json` `redirects[].source` (`:param`, `:param*`, `:param+`, `:param?`, `:param(regex)` and `(regex)` groups, nested ones like `/((?!api/).*)` included; a source that can't be read is skipped with a warning),
  - `netlify.toml` `[[redirects]]` `from = "..."`.

A redirect for one host (an absolute `from` like `https://old.example.com/blog/*`, or a `vercel.json` `has` host condition) only covers old URLs listed with that host. A whole-domain move such as `https://www.example.com/* https://example.com/:splat` covers nothing by itself, because each path still needs a page on the new site. Redirect sources can be written percent-encoded (`/caf%C3%A9`) or not (`/café`).

A redirect source can never hang the build. Matching runs in a worker thread, and a source that takes more than 250 ms to match all the old URLs is stopped and skipped with a warning: `The redirect source "..." in vercel.json took too long to match and was skipped, so it covers no old URL.` A source that is clearly too complex (a repeated group that itself repeats, like `(a+)+`, or more than two `*` / `.*`-style wildcards) is skipped with a warning before it runs, from any of the files above. A skipped source covers no old URL; the other sources still count.

**URLs the sitemap leaves out.** A sitemap lists the pages a site wants in Google, not every address that works. WordPress also answers on feeds (`/feed/`), page 2 and up of an archive (`/page/2/`), short links (`/?p=12`), attachment pages and files in `/wp-content/uploads/`, and other sites may link to those. To check them too, put all old URLs in one text file, one per line:

- **Sitemap:** copy the addresses out of it, because `urls` takes one file.
- **Google Search Console:** export the Pages table of the performance report and the "Top linked pages" of the links report, and copy only the column with the addresses. Each export stops at 1,000 rows. The guard does not read CSV files.
- **Access log of the old server:** this prints every address that was visited at least 10 times and gave a page or a redirect (WordPress redirects `/?p=12` to the post), for the usual Apache and nginx log format:

  ```sh
  awk '$9 ~ /^(200|301|302)$/ && $7 ~ /^\/([^\/]|$)/ { print $7 }' access.log | grep -vE '^/(wp-(admin|includes|json|login|cron)|xmlrpc)' | sort | uniq -c | awk '$1 >= 10 { print $2 }'
  ```

Read the list before you use it, and remove what does not need a new home. After the launch, keep an eye on the 404s in your host's log or in Search Console for a few weeks: no list is complete.

**Where the redirects end.** A redirect only helps when it ends at a real page, so each one is followed, through chains of up to 10 hops and with `:splat` and parameters filled in (a rule that makes the address longer on every hop is given up on):

- one that ends at a page that does not exist, or that loops, is reported as `Old URL leads nowhere: /x/ (its redirect ends at /gone/, which is not a page in this build)`.
- when more than three old URLs end at the homepage you get one warning, because [Google may treat those as missing pages](https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes).

Both are warnings and never fail the build, also with `failOnMissing`: a host can serve paths that are not in the build's files.

What the build cannot prove is not reported: redirects to another domain, rules with conditions (a country, cookie or query string), rewrites (status 200), targets rendered on demand or matched by a `vercel.json` rewrite, `.xml`, `.txt`, `.json` and `.gz` files, targets under `/api/`, `/.netlify/`, `/_vercel/` or `/cdn-cgi/`, and targets outside your Astro `base`. An old URL that a route rendered on demand also matches is not followed either. Functions in `functions/` hide only the paths they are named after. When something that is not read may answer any path, no redirect is reported as leading nowhere: Netlify functions, `_worker.js`, a `main` worker of your own in the wrangler file, `middleware.ts`, `vercel.ts`, `routes`, `cleanUrls` or `proxy` in `vercel.json`, or, on a server, Astro middleware and the i18n `fallback`. If another app serves part of your domain, list its paths in `linkCheck.ignore` and redirects to them are left alone too. The check reads the files and does not run your host, so it can miss a redirect that fails there. For example, Cloudflare matches a trailing slash exactly, and follows a redirect even when a page exists at the same address. Before you launch, run the [live site check](live-check.md) with `--old-urls` on a preview deploy: it asks the host itself for every old URL.

**Suggestions.** When a built page has nearly the same words in its address, the report names it (`Closest page: /careers/`), and for old URLs without a page or redirect the log ends with a `redirects` block to paste into `astro.config`. Addresses with a dot, such as `/career.php`, get a suggestion but are not in the block. There is no block when the site has a `base`, or with the Vercel adapter unless `trailingSlash` is `always`: that adapter then does not redirect an old URL that ends in a slash. Nothing is redirected for you. The match uses only the words in the address, so check each one.

Each uncovered path is reported as `Old URL not covered: /x/ (no page and no redirect)`; when everything is covered you get a one-line summary. If no old URLs are found at all (an empty list or file, or a sitemap index whose children were all skipped), you get a warning that nothing was checked. `failOnMissing: true` fails the build instead of only warning, in both cases. Files are only read, never run: `vercel.json` is parsed as JSON, `netlify.toml` with a small line reader, and Astro redirects come from the resolved Astro config. The `urls` file must be inside your project root.
