import { defineConfig } from 'astro/config';
import seo from 'astrosuite-seo';

export default defineConfig({
  site: 'https://example.com',
  integrations: [seo({ robots: { disallow: ['/admin/'] } })],
});
