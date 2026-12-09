import { describe, expect, test } from 'vitest';
import { buildRobotsTxt, isIndexable } from '../src/robots';

describe('isIndexable', () => {
  test('is indexable when no host preview env is set', () => {
    expect(isIndexable({})).toBe(true);
  });

  test('is not indexable on a Cloudflare Pages preview branch', () => {
    expect(isIndexable({ CF_PAGES: '1', CF_PAGES_BRANCH: 'feat/x', CF_PAGES_PRODUCTION_BRANCH: 'main' })).toBe(false);
  });

  test('is indexable on the Cloudflare Pages production branch', () => {
    expect(isIndexable({ CF_PAGES: '1', CF_PAGES_BRANCH: 'main', CF_PAGES_PRODUCTION_BRANCH: 'main' })).toBe(true);
  });

  test('is not indexable on Vercel preview, indexable on Vercel production', () => {
    expect(isIndexable({ VERCEL_ENV: 'preview' })).toBe(false);
    expect(isIndexable({ VERCEL_ENV: 'production' })).toBe(true);
  });

  test('is not indexable on Netlify deploy previews and branch deploys', () => {
    expect(isIndexable({ NETLIFY: 'true', CONTEXT: 'deploy-preview' })).toBe(false);
    expect(isIndexable({ NETLIFY: 'true', CONTEXT: 'branch-deploy' })).toBe(false);
    expect(isIndexable({ NETLIFY: 'true', CONTEXT: 'production' })).toBe(true);
  });
});

describe('buildRobotsTxt', () => {
  test('allows everything and links the sitemap when indexable', () => {
    const txt = buildRobotsTxt({ site: 'https://example.com', indexable: true });
    expect(txt).toBe('User-agent: *\nAllow: /\n\nSitemap: https://example.com/sitemap-index.xml\n');
  });

  test('blocks everything and omits the sitemap when not indexable', () => {
    const txt = buildRobotsTxt({ site: 'https://example.com', indexable: false });
    expect(txt).toBe('User-agent: *\nDisallow: /\n');
  });

  test('lists extra disallowed paths', () => {
    const txt = buildRobotsTxt({ site: 'https://example.com', indexable: true, disallow: ['/admin/', '/styleguide/'] });
    expect(txt).toContain('Disallow: /admin/\nDisallow: /styleguide/\n');
  });

  test('omits the sitemap line when there is no site URL', () => {
    expect(buildRobotsTxt({ indexable: true })).not.toContain('Sitemap:');
  });

  test('does not double the slash when site ends with one', () => {
    expect(buildRobotsTxt({ site: 'https://example.com/', indexable: true })).toContain('Sitemap: https://example.com/sitemap-index.xml');
  });
});
