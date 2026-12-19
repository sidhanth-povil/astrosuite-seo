import { describe, expect, test } from 'vitest';
import { buildRobotsTxt, isDisallowedPath, isIndexable, undecidedBranch } from '../src/robots';

describe('isIndexable', () => {
  test('is not indexable on Render and AWS Amplify pull request previews', () => {
    expect(isIndexable({ RENDER: 'true', IS_PULL_REQUEST: 'true' })).toBe(false);
    expect(isIndexable({ RENDER: 'true', IS_PULL_REQUEST: 'false' })).toBe(true);
    expect(isIndexable({ AWS_APP_ID: 'd123', AWS_BRANCH: 'pr-7', AWS_PULL_REQUEST_ID: '7' })).toBe(false);
    expect(isIndexable({ AWS_APP_ID: 'd123', AWS_BRANCH: 'main' })).toBe(true);
  });

  test('is indexable when no host preview env is set', () => {
    expect(isIndexable({})).toBe(true);
  });

  test('is not indexable on a Cloudflare Pages preview branch', () => {
    expect(isIndexable({ CF_PAGES: '1', CF_PAGES_BRANCH: 'feat/x', CF_PAGES_PRODUCTION_BRANCH: 'main' })).toBe(false);
  });

  test('is indexable on the Cloudflare Pages production branch', () => {
    expect(isIndexable({ CF_PAGES: '1', CF_PAGES_BRANCH: 'main', CF_PAGES_PRODUCTION_BRANCH: 'main' })).toBe(true);
  });

  // The variables Cloudflare really sets, from its docs. It never says which branch is the production one.
  const pages = (branch: string) => ({ CF_PAGES: '1', CF_PAGES_BRANCH: branch, CF_PAGES_COMMIT_SHA: 'abc', CF_PAGES_URL: 'https://abc.site.pages.dev' });
  const workers = (branch: string) => ({ WORKERS_CI: '1', WORKERS_CI_BRANCH: branch, WORKERS_CI_COMMIT_SHA: 'abc', WORKERS_CI_BUILD_UUID: 'u' });

  test.each([['Cloudflare Pages', pages], ['Cloudflare Workers Builds', workers]])('%s: productionBranch decides', (_, env) => {
    expect(isIndexable(env('feat/x'), 'main')).toBe(false);
    expect(isIndexable(env('main'), 'main')).toBe(true);
    expect(isIndexable(env('feat/home'), 'feat/home')).toBe(true);
  });

  test.each([['Cloudflare Pages', pages], ['Cloudflare Workers Builds', workers]])('%s: an unknown production branch is never guessed', (_, env) => {
    // A live site can deploy from any branch: guessing "preview" would take it out of search.
    expect(isIndexable(env('feat/x'))).toBe(true);
    expect(undecidedBranch(env('feat/x'))).toBe('feat/x');
    expect(undecidedBranch(env('main'))).toBeUndefined();
    expect(undecidedBranch(env('master'))).toBeUndefined();
    expect(undecidedBranch(env('feat/x'), 'main')).toBeUndefined();
    expect(undecidedBranch({ ...env('feat/x'), SEO_INDEXABLE: 'true' })).toBeUndefined();
  });

  test('productionBranch does not change hosts that name their previews', () => {
    expect(isIndexable({ VERCEL_ENV: 'preview' }, 'main')).toBe(false);
    expect(isIndexable({}, 'main')).toBe(true);
    expect(undecidedBranch({ VERCEL_ENV: 'preview' })).toBeUndefined();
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

  test('links the sitemap under the Astro base, where @astrojs/sitemap writes it (STR-6)', () => {
    const line = (base: string, sitemap?: string) =>
      buildRobotsTxt({ site: 'https://example.com', base, indexable: true, ...(sitemap ? { sitemap } : {}) }).split('\n').find((l) => l.startsWith('Sitemap:'));
    expect(line('/blog')).toBe('Sitemap: https://example.com/blog/sitemap-index.xml');
    expect(line('/blog/')).toBe('Sitemap: https://example.com/blog/sitemap-index.xml');
    expect(line('/')).toBe('Sitemap: https://example.com/sitemap-index.xml');
    expect(line('/blog', 'maps/custom.xml')).toBe('Sitemap: https://example.com/blog/maps/custom.xml');
    expect(line('/blog', '/root-sitemap.xml')).toBe('Sitemap: https://example.com/root-sitemap.xml');
    expect(line('/blog', 'https://cdn.example.com/s.xml')).toBe('Sitemap: https://cdn.example.com/s.xml');
  });

  test('with a path in site, links the sitemap at the base from the site origin, like @astrojs/sitemap (STR-6)', () => {
    const line = (base: string) => buildRobotsTxt({ site: 'https://example.com/sub', base, indexable: true }).split('\n').find((l) => l.startsWith('Sitemap:'));
    expect(line('/blog')).toBe('Sitemap: https://example.com/blog/sitemap-index.xml');
    expect(line('/')).toBe('Sitemap: https://example.com/sitemap-index.xml');
    expect(line('//evil.test')).toBe('Sitemap: https://example.com/evil.test/sitemap-index.xml');
  });

  test('omits the sitemap line when there is no site URL', () => {
    expect(buildRobotsTxt({ indexable: true })).not.toContain('Sitemap:');
  });

  test('does not double the slash when site ends with one', () => {
    expect(buildRobotsTxt({ site: 'https://example.com/', indexable: true })).toContain('Sitemap: https://example.com/sitemap-index.xml');
  });

  test('emits a Content-Signal line in the * group with only the keys given', () => {
    const txt = buildRobotsTxt({ indexable: true, contentSignal: { search: true, aiInput: true, aiTrain: false } });
    expect(txt).toBe('User-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=no\nAllow: /\n');
    expect(buildRobotsTxt({ indexable: true, contentSignal: { aiTrain: false } })).toContain('Content-Signal: ai-train=no\n');
  });

  test('emits no Content-Signal line for an empty signal object', () => {
    expect(buildRobotsTxt({ indexable: true, contentSignal: {} })).not.toContain('Content-Signal');
  });

  test('blockAiTraining disallows training-only crawlers but not search and answer bots', () => {
    const txt = buildRobotsTxt({ site: 'https://example.com', indexable: true, disallow: ['/admin/'], blockAiTraining: true });
    const bots = ['GPTBot', 'ClaudeBot', 'anthropic-ai', 'Google-Extended', 'CCBot', 'Applebot-Extended', 'Bytespider', 'meta-externalagent'];
    expect(txt).toBe(
      'User-agent: *\nAllow: /\nDisallow: /admin/\n\n' +
        bots.map((b) => `User-agent: ${b}\n`).join('') +
        'Disallow: /\n\nSitemap: https://example.com/sitemap-index.xml\n',
    );
    for (const bot of ['OAI-SearchBot', 'PerplexityBot', 'Claude-SearchBot']) expect(txt).not.toContain(bot);
  });

  test('preview builds still block everyone, ignoring the AI options', () => {
    const txt = buildRobotsTxt({ indexable: false, blockAiTraining: true, contentSignal: { search: true } });
    expect(txt).toBe('User-agent: *\nDisallow: /\n');
  });
});

describe('isDisallowedPath', () => {
  test('matches a plain prefix', () => {
    expect(isDisallowedPath('/admin/users/', ['/admin/'])).toBe(true);
    expect(isDisallowedPath('/administrator/', ['/admin/'])).toBe(false);
  });

  test('reads * and a trailing $ the way crawlers do (SEC-AI-2)', () => {
    expect(isDisallowedPath('/drafts/a/', ['/drafts/*'])).toBe(true);
    expect(isDisallowedPath('/a/b.pdf', ['/*.pdf$'])).toBe(true);
    expect(isDisallowedPath('/a/b.pdf/x', ['/*.pdf$'])).toBe(false);
    expect(isDisallowedPath('/a.b/', ['/a*b/'])).toBe(true);
    expect(isDisallowedPath('/axb/', ['/a.b/'])).toBe(false);
  });

  test('matches many-wildcard rules in linear time, with no regex backtracking (SEC-7)', () => {
    const start = performance.now();
    expect(isDisallowedPath(`/${'a'.repeat(5000)}`, ['/a*a*a*a*a*a*a*b', '/a*a*a*b$'])).toBe(false);
    expect(performance.now() - start).toBeLessThan(200);
  });

  test('wildcard matching agrees with the crawler regex reading of * and $ (SEC-7)', () => {
    const reference = (path: string, rule: string) => {
      const anchored = rule.endsWith('$');
      const body = (anchored ? rule.slice(0, -1) : rule).split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
      return new RegExp(`^${body}${anchored ? '$' : ''}`).test(path);
    };
    let seed = 7;
    const pick = (chars: string, max: number) =>
      Array.from({ length: (seed = (seed * 48271) % 2147483647) % max }, () => chars[(seed = (seed * 48271) % 2147483647) % chars.length]).join('');
    for (let n = 0; n < 3000; n++) {
      const rule = `/${pick('ab*$', 6)}${n % 2 ? '$' : ''}`;
      const path = `/${pick('ab$', 7)}`;
      expect(isDisallowedPath(path, [rule]), `${rule} on ${path}`).toBe(reference(path, rule));
    }
  });

  test('matches non-ASCII rules in encoded or plain form against the encoded path (AIR-R1)', () => {
    expect(isDisallowedPath('/caf%C3%A9/x/', ['/caf%C3%A9/'])).toBe(true);
    expect(isDisallowedPath('/caf%C3%A9/x/', ['/caf%c3%a9/'])).toBe(true);
    expect(isDisallowedPath('/caf%C3%A9/x/', ['/café/'])).toBe(true);
    expect(isDisallowedPath('/cafe/', ['/café/'])).toBe(false);
  });
});
