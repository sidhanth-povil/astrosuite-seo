# Use it in CI

## Make it strict

```js
seo({
  site: { name: 'Example' },
  linkCheck: { failOnBroken: true },
  audit: { failOnError: true },
})
```

Now a broken link or a page without a title or description fails the build, so it can't be deployed.

## Baseline mode

Adopting the checks on a site that already has many issues? Turn on baseline mode and the build fails only on problems that are **new**:

```js
seo({ baseline: {}, audit: { failOnError: true }, linkCheck: { failOnBroken: true } })
```

Create the baseline once, and commit it:

```sh
SEO_BASELINE=update astro build
```

This writes every current problem (audit issues including structured data, broken links, uncovered migration URLs, redirects that lead nowhere) to `seo-baseline.json` in your project root (sorted, so diffs stay readable) and does not fail the build. Change the file with `baseline: { path: 'ci/seo-baseline.json' }`; the path is relative to the project root and must stay inside it, also through symlinks. A symlink at the file itself is followed only when its target is inside the root, even if that target does not exist yet, and the file is replaced through a temporary file and a rename, so it is never written through a symlink.

On later builds, problems listed in the baseline are summarised in one line (`12 known issues from seo-baseline.json`) and never fail the build. New problems are reported as usual, and `failOnError`, `failOnBroken` and `failOnMissing` apply to them only. When baseline problems are gone you get `3 baseline issues fixed; update the baseline to lock them in`: run the update command again so they cannot come back unnoticed.

The baseline file is only written with `SEO_BASELINE=update`. If it is missing you get a warning with that command; if it is not a valid baseline file the build stops with an error saying so. Each problem is stored as `<rule>|<page>|<detail>` (for example `broken-link|/blog/|/old-post/` or `title-long|/about/|`), so changing a count in a message, like a title's length, does not make it a new problem. Image alt problems get one entry per image (`img-alt-missing|/|hero.png`), invalid JSON-LD is keyed by its order among the page's invalid blocks (so editing a known broken block keeps it known), missing structured data by its type and property path without list positions (`structured-data-missing|/faq/|FAQPage.mainEntity.acceptedAnswer.text`, so adding or reordering breadcrumb items or FAQ questions keeps known ones known), and a broken canonical keeps its target. So a new image without alt text, or a canonical pointing somewhere else, is still new, while fixing one known image or adding a valid JSON-LD block does not make the others look new. When the same problem appears twice on a page (for example two events both missing `startDate`), the second is stored as `...#2`, so adding another copy is new too. Count-only rules such as `h1-multiple` stay one entry per page.

## Score

A build ends with a score from 0 to 100 in the log. The job summary, the JSON report and the HTML report show the same number:

```
SEO score: 88/100 (average of 24 pages, not a Google score).
```

Each page starts at 100 and loses points once for each kind of problem on it, however often it occurs there:

- **20 points**: `title-missing`, `description-missing`, `structured-data-invalid`, `broken-link`, `broken-image`.
- **5 points**: every other rule.

The score is the average of those pages, rounded down, so 100 means no problem was found on any of them. It never fails a build. Good to know:

- Making the checks strict, or changing a rule's level, does not change the score. Turning a rule off does; the HTML report lists what is off.
- Problems known from the baseline count, because they are still on the site.
- Pages that are `noindex` or in `audit.ignore`, and the 404 and 500 pages, are left out. A broken link on one of them is still reported, and can still fail the build.
- There is no score with `audit: false` or `report: false`.
- Old URLs are not part of it. With the [migration guard](migration.md) on, they are counted on their own, like `55 of 58 old URLs covered`.

## HTML report

```js
seo({ report: { html: 'seo-report.html' } })
```

Writes one file to open in a browser: the score, the problems grouped by page with a filter for errors, warnings and known ones, the old URLs without a page, and the checks that are turned off. It loads nothing from the internet, so you can send it to someone as it is. It is also written when the checks fail the build.

The path is relative to the project root and must stay inside it, also through symlinks. A path in the build output, `public/` or `src/pages/` stops the build, because the report would end up on your site. Add the file to `.gitignore`.

To get it from a GitHub Actions run, upload it after the build:

```yaml
- run: npm run build
- uses: actions/upload-artifact@v7
  if: ${{ !cancelled() }}
  with:
    name: seo-report
    path: seo-report.html
```

`!cancelled()` uploads it when the build failed too, which is when you need it most.

## CI report

On GitHub Actions the checks report straight into the pull request, with no setup: each **new** problem (known baseline problems are left out) becomes an annotation, `::error` for errors and for problems that fail the build, `::warning` otherwise, at most 50 plus one "...and N more" line. The job summary gets a short section with the score, the totals (errors, warnings, broken links, uncovered old URLs, known from the baseline) and a table of up to 50 new problems. Page titles, links and messages come from your site's content, so they are escaped before they are printed (in the job summary table, `\`, `|`, `[` and `]` too, so they cannot break a column or add links and images), and line breaks in them are removed from the build log lines: content can never start a workflow command of its own.

This turns on by itself when `GITHUB_ACTIONS` is `true`. Turn it on elsewhere with `report: { github: true }`, off with `report: { github: false }`, or turn the whole report off with `report: false`.

For other CI systems, dashboards or scripts, write a JSON report:

```js
seo({ report: { json: 'seo-report.json' } })
```

The path is relative to the project root and must stay inside it, also through symlinks (the same rules as the baseline file). The file is written on every build, also when the build fails, and lists every problem, known ones included:

```json
{
  "version": 1,
  "score": 88,
  "pages": 24,
  "oldUrls": { "total": 58, "covered": 58 },
  "totals": { "errors": 1, "warnings": 3, "brokenLinks": 1, "uncoveredUrls": 0, "known": 12 },
  "problems": [
    { "key": "broken-link|/blog/|/old-post/", "rule": "broken-link", "level": "warning", "page": "/blog/", "message": "Broken link: /old-post/", "known": false }
  ]
}
```

`score` is `null` when no page was audited, and `pages` is the number of pages it is an average of. `oldUrls` is only there with the migration guard on. `totals` counts new problems, except `known`. `key` is the problem's baseline key; an issue that sums up several items (such as images without alt text) also has `keys`, one per item. `level` is `error` for a broken link or uncovered old URL when `failOnBroken` or `failOnMissing` is on. For an uncovered old URL, `page` is the old URL, and `suggestion` is the closest page when there is one.
