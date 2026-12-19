import { defineConfig } from 'astro/config';
import seo from 'astrosuite-seo';

export default defineConfig({
  site: 'https://example.com',
  integrations: [
    seo({
      productionBranch: 'main',
      site: { name: 'AstroSuite Playground', description: 'Demo site for AstroSuite SEO.' },
      robots: { disallow: ['/admin/'] },
    }),
  ],
});
