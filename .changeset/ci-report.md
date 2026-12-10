---
'astrosuite-seo': minor
---

New CI report. On GitHub Actions, every new SEO problem now shows up as an annotation on the pull request, and the job summary gets a table with the totals and the new problems; baseline problems are left out. This is on automatically in GitHub Actions; set `report: { github: false }` or `report: false` to turn it off. Set `report: { json: 'seo-report.json' }` to also write a machine-readable report for other CI systems or scripts; its path must stay inside your project root, symlinks included (a dangling symlink is checked by its target), and it is written through a temporary file and a rename, never through a symlink. Text from your pages is escaped, so site content cannot inject its own workflow commands, break the summary table or add links and images to it.
