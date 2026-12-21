# Live site check

The build checks your files. This command checks the site your host really serves, so run it after a deploy:

```sh
npx astrosuite-seo check https://example.com
```

Moved a site to Astro? Give it the old sitemap, and every old URL is visited too:

```sh
npx astrosuite-seo check https://example.com --old-urls old-sitemap.xml
```

```
Address (http and www of https://example.com/)
  ✓ No problems

Open to Google (homepage and robots.txt)
  ✗ The homepage is hidden from Google: the X-Robots-Tag header says noindex

Pages in the sitemap (37 of 37 visited)
  ! /about redirects to /about/; list the final address instead

Old URLs (66 of 66 visited)
  ✗ /services/ redirects to /service/, which answers 404

2 errors, 1 warning, 0 not checked.
```

It needs no configuration and does not change your build. Nothing is sent anywhere else: it only visits the site you name, with or without `www.`.

## What it checks

| | Error | Warning |
|---|---|---|
| **Address** | | `http://` or the `www` twin does not redirect to the site, redirects with a temporary status, or does not work |
| **Open to Google** | the homepage has `noindex` (in a meta tag or the `X-Robots-Tag` header) or is blocked by robots.txt; robots.txt answers with a server error | |
| **Pages in the sitemap** | a page is missing, fails, loops, has `noindex` or is blocked by robots.txt | a page redirects; there is no sitemap, it is empty, or it lists another site; a page that does not exist does not answer 404 |
| **Old URLs** | an old URL is missing, fails, loops or redirects to a page that does | a temporary redirect; a redirect that robots.txt keeps Google from seeing; old URLs that end at the homepage, which [Google may treat as missing pages](https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes): more than three, or any with a WordPress query that picks the page, such as `/?p=12` (`p`, `page_id`, `attachment_id`, `cat`, `tag`, `author` or `feed`); an old URL with such a query that shows the same page as without it, such as `/blog/?p=12` showing `/blog/` |

- **Old URLs** come from a sitemap or a text file, read the same way as [`migration.urls`](migration.md). Each path is visited on the site you name, with its query (`/?p=12`) if it has one. When you moved to a new domain, the old domain itself is not visited, so try a few of its addresses by hand.
- Some hosts answer every address with the same page. Made-up addresses are visited first, and an old URL or listed page that shows the same page counts as missing. When that page is the homepage, a listed page gets a warning instead, because it may be a real copy.
- An old URL whose WordPress query picks the page (see the table) is also visited without its query, to see if it shows the same page. If that address could not be checked, it is listed with `?`.
- An old URL that leads to another site is listed, and not followed there.
- robots.txt is read [the way Google reads it](https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt), with the rules for Googlebot.
- JavaScript is not run, so a redirect or `noindex` added by a script is not seen.

## Not checked is not broken

Hosts and firewalls sometimes refuse automated visits. An address that answers 202, 401, 403, 429 or 503, shows a Cloudflare bot check, is an HTML page over 10 MB, or does not answer in 15 seconds is listed with `?` as not checked. It is not an error, but do look at it in a browser. When half of the pages or old URLs or more could not be checked, the exit code is 2, so a blocked run does not pass.

Some file hosts, such as Amazon S3 without permission to list files, answer 403 for a file that does not exist. The command notices this, says that refused addresses may be missing pages, and ends with exit code 2 when an old URL is one of them.

The command is careful with your site: at most 5 requests at a time, one more try after a failure, and it stops after 10 addresses in a row, or 10 sitemap files, that could not be checked.

## Options

| Option | |
|---|---|
| `--old-urls <file>` | An old sitemap (not a `.gz` file), or a text file with one URL per line. All of them are visited. |
| `--pages <number>` | How many pages of the sitemap to visit, spread evenly over it. Default 50. |

| Exit code | |
|---|---|
| `0` | No errors. There can be warnings, or some addresses that could not be checked. |
| `1` | Errors were found. |
| `2` | No errors, but too little could be checked: the site, its whole sitemap, or half or more of the pages or old URLs. Also when all old URLs lead to another site, when a missing old URL can't be told from a real one, or when the command was used in a wrong way. |

## Before a launch

You can run it on a preview deploy to test the redirects on the real host before anyone sees them. A preview is meant to be hidden from Google, so expect that error there, and exit code 1. A preview behind a login can't be checked.

## In GitHub Actions

The check must run when the new version is live, or it looks at the old one. If a workflow of yours deploys the site, add it as the step after the deploy:

```yaml
- run: npx astrosuite-seo check https://example.com --old-urls old-sitemap.xml
```

If Vercel deploys it, Vercel [tells GitHub when a deployment is done](https://vercel.com/docs/git/vercel-for-github#repository-dispatch-events):

```yaml
name: Check the live site
on:
  repository_dispatch:
    types: ['vercel.deployment.success']
permissions:
  contents: read
jobs:
  check:
    if: github.event.client_payload.environment == 'production'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npm ci
      - run: npx astrosuite-seo check https://example.com --old-urls old-sitemap.xml
```

On Netlify, Cloudflare and other hosts that deploy by themselves, run it by hand after a launch, or every day with `on: schedule`.
