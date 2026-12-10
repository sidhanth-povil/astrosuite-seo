---
"astrosuite-seo": minor
---

The SEO audit now checks your structured data. Any `<script type="application/ld+json">` block that is not valid JSON is reported as an error (`[structured-data-invalid]`), so `audit.failOnError` can fail the build on it. Organization, LocalBusiness (and subtypes like Restaurant or Hotel), Article, BlogPosting, NewsArticle, BreadcrumbList, FAQPage, Product and Event entities are checked for the properties Google needs to show rich results, and anything missing is reported as a warning (`[structured-data-missing]`) naming the type and the property, e.g. "Event is missing location". Other types are ignored.
