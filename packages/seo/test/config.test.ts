import { describe, expect, test } from 'vitest';
import { resolveConfig } from '../src/config';

const astro = { site: 'https://example.com' };

describe('resolveConfig', () => {
  test('fills defaults from the Astro config', () => {
    const cfg = resolveConfig({ site: { name: 'Example' } }, astro, {});
    expect(cfg).toMatchObject({
      url: 'https://example.com',
      indexable: true,
      site: { name: 'Example', locale: 'en', titleTemplate: '%s | Example' },
      robots: { disallow: [], sitemap: 'sitemap-index.xml' },
      sitemap: {},
      llms: {},
      linkCheck: { failOnBroken: false },
      audit: { failOnError: false, minWords: 150 },
    });
  });

  test('audit.minWords accepts a number or false', () => {
    expect(resolveConfig({ site: { name: 'Example' }, audit: { minWords: 300 } }, astro, {}).audit).toMatchObject({ minWords: 300 });
    expect(resolveConfig({ site: { name: 'Example' }, audit: { minWords: false } }, astro, {}).audit).toMatchObject({ minWords: false });
    expect(() => resolveConfig({ site: { name: 'Example' }, audit: { minWords: -1 } }, astro, {})).toThrow(/audit\.minWords/);
  });

  test('turns preview builds into noindex', () => {
    expect(resolveConfig({ site: { name: 'Example' } }, astro, { VERCEL_ENV: 'preview' }).indexable).toBe(false);
  });

  test('an explicit indexable option wins over the environment', () => {
    expect(resolveConfig({ site: { name: 'Example' }, indexable: true }, astro, { VERCEL_ENV: 'preview' }).indexable).toBe(true);
  });

  test('false turns a feature off', () => {
    const cfg = resolveConfig({ site: { name: 'Example' }, robots: false, sitemap: false, llms: false, linkCheck: false, audit: false }, astro, {});
    expect(cfg).toMatchObject({ robots: false, sitemap: false, llms: false, linkCheck: false, audit: false });
  });

  test('defaults the AI options: llms-full.txt on, AI training crawlers allowed', () => {
    const cfg = resolveConfig({ site: { name: 'Example' } }, astro, {});
    expect(cfg.llms).toMatchObject({ full: true });
    expect(cfg.robots).toMatchObject({ blockAiTraining: false });
    expect(cfg.robots === false ? null : cfg.robots.contentSignal).toBeUndefined();
  });

  test('accepts robots.contentSignal and rejects unknown signal keys', () => {
    const cfg = resolveConfig({ site: { name: 'Example' }, robots: { contentSignal: { search: true, aiTrain: false } } }, astro, {});
    expect(cfg.robots).toMatchObject({ contentSignal: { search: true, aiTrain: false } });
    const typo = { site: { name: 'Example' }, robots: { contentSignal: { ai_train: false } } } as never;
    expect(() => resolveConfig(typo, astro, {})).toThrow(/robots\.contentSignal/);
    // ponytail: zod 4 reports type errors inside a feature() union only as "robots: Invalid input".
    expect(() => resolveConfig({ site: { name: 'Example' }, robots: { contentSignal: { search: 'yes' } } } as never, astro, {})).toThrow(/robots/);
  });

  test('works without an Astro site URL', () => {
    expect(resolveConfig({ site: { name: 'Example' } }, {}, {}).url).toBeUndefined();
  });

  test('works with no options, naming the site after its hostname', () => {
    const cfg = resolveConfig(undefined, { site: 'https://www.example.com/blog/' }, {});
    expect(cfg.site.name).toBe('www.example.com');
    expect(cfg.site.titleTemplate).toBe('%s | www.example.com');
  });

  test('rejects a missing site name when Astro has no site either', () => {
    expect(() => resolveConfig({}, {}, {})).toThrow(/site\.name/);
  });

  test('rejects a title template without %s', () => {
    expect(() => resolveConfig({ site: { name: 'Example', titleTemplate: 'Example' } }, astro, {})).toThrow(/%s/);
  });

  test('rejects disallow paths that do not start with /', () => {
    expect(() => resolveConfig({ site: { name: 'Example' }, robots: { disallow: ['admin'] } }, astro, {})).toThrow(/start with \//);
  });

  test('rejects robots values with line breaks or other control characters (SEC-6)', () => {
    const robots = (r: object) => () => resolveConfig({ site: { name: 'Example' }, robots: r }, astro, {});
    expect(robots({ disallow: ['/a\nUser-agent: evil'] })).toThrow(/\[astrosuite-seo\][\s\S]*robots\.disallow\.0: .*control characters/);
    expect(robots({ disallow: ['/a\tb'] })).toThrow(/robots\.disallow\.0/);
    expect(robots({ sitemap: 'sitemap.xml\r\nDisallow: /' })).toThrow(/robots\.sitemap: .*control characters/);
    expect(robots({ disallow: ['/café/'], sitemap: 'sitemap-index.xml' })).not.toThrow();
  });

  test('rejects robots values with a lone surrogate, which cannot be percent-encoded', () => {
    const robots = (r: object) => () => resolveConfig({ site: { name: 'Example' }, robots: r }, astro, {});
    expect(robots({ disallow: ['/\uD800'] })).toThrow(/\[astrosuite-seo\][\s\S]*robots\.disallow\.0: .*lone surrogate/);
    expect(robots({ disallow: ['/a\uDC00b'] })).toThrow(/robots\.disallow\.0/);
    expect(robots({ disallow: ['/😀/'] })).not.toThrow();
  });

  test('migration is off by default and needs urls when on', () => {
    expect(resolveConfig({ site: { name: 'Example' } }, astro, {}).migration).toBe(false);
    expect(resolveConfig({ site: { name: 'Example' }, migration: { urls: 'old.txt' } }, astro, {}).migration).toEqual({ urls: 'old.txt', failOnMissing: false });
    expect(resolveConfig({ site: { name: 'Example' }, migration: { urls: ['/a'], failOnMissing: true } }, astro, {}).migration).toEqual({ urls: ['/a'], failOnMissing: true });
    expect(() => resolveConfig({ site: { name: 'Example' }, migration: {} as never }, astro, {})).toThrow(/migration/);
    expect(() => resolveConfig({ site: { name: 'Example' }, migration: { urls: '' } }, astro, {})).toThrow(/migration/);
  });

  test('audit.rules and audit.ignore default to empty and accept known rules', () => {
    const audit = (a: object) => resolveConfig({ site: { name: 'Example' }, audit: a }, astro, {}).audit;
    expect(audit({})).toMatchObject({ rules: {}, ignore: [] });
    expect(audit({ rules: { 'h1-multiple': 'off', 'title-long': 'error' }, ignore: ['/legal/'] })).toMatchObject({
      rules: { 'h1-multiple': 'off', 'title-long': 'error' },
      ignore: ['/legal/'],
    });
  });

  test('rejects an unknown audit rule or level, naming it', () => {
    const audit = (a: object) => () => resolveConfig({ site: { name: 'Example' }, audit: a }, astro, {});
    expect(audit({ rules: { 'h1-mutiple': 'off' } })).toThrow(/\[astrosuite-seo\][\s\S]*audit\.rules\.h1-mutiple: Unknown rule/);
    expect(audit({ rules: { 'broken-link': 'off' } })).toThrow(/audit\.rules\.broken-link: Unknown rule/);
    expect(audit({ rules: { 'h1-multiple': 'warning' } })).toThrow(/audit\.rules\.h1-multiple: Must be 'off', 'warn' or 'error'/);
    expect(audit({ ignore: ['legal'] })).toThrow(/audit\.ignore\.0: .*start with \//);
    expect(audit({ ignore: ['/\uD800'] })).toThrow(/audit\.ignore\.0: .*lone surrogate/);
  });

  test('names the option when a value inside a feature has the wrong type', () => {
    const bad = (o: object) => () => resolveConfig({ site: { name: 'Example' }, ...o }, astro, {});
    expect(bad({ audit: { failOnError: 'yes' } })).toThrow(/audit\.failOnError: /);
    expect(bad({ linkCheck: { ignore: '/api/' } })).toThrow(/linkCheck\.ignore: /);
    expect(bad({ robots: { blockAiTraining: 1 } })).toThrow(/robots\.blockAiTraining: /);
    expect(bad({ audit: 'on' })).toThrow(/  - audit: /);
  });

  test('audit thresholds default to 60 and 50-160, and must make sense', () => {
    const audit = (a: object) => resolveConfig({ site: { name: 'Example' }, audit: a }, astro, {}).audit;
    expect(audit({})).toMatchObject({ titleMax: 60, descriptionMin: 50, descriptionMax: 160 });
    expect(audit({ titleMax: 70 })).toMatchObject({ titleMax: 70 });
    expect(() => audit({ titleMax: 0 })).toThrow(/audit\.titleMax/);
    expect(() => audit({ descriptionMin: 200 })).toThrow(/audit\.descriptionMin: .*descriptionMax/);
  });

  test('productionBranch is passed to the host detection and must not be empty', () => {
    const env = { CF_PAGES: '1', CF_PAGES_BRANCH: 'feat/x' };
    expect(resolveConfig({ productionBranch: 'main' }, astro, env).indexable).toBe(false);
    expect(resolveConfig({ productionBranch: 'feat/x' }, astro, env).indexable).toBe(true);
    expect(resolveConfig({ productionBranch: 'main', indexable: true }, astro, env).indexable).toBe(true);
    expect(() => resolveConfig({ productionBranch: '' }, astro, env)).toThrow(/productionBranch/);
  });

  test('SEO_INDEXABLE overrides host detection, and the indexable option overrides both', () => {
    const preview = { VERCEL_ENV: 'preview' };
    const indexable = (env: Record<string, string>, o: object = {}) => resolveConfig({ site: { name: 'Example' }, ...o }, astro, env).indexable;
    expect(indexable(preview)).toBe(false);
    expect(indexable({ ...preview, SEO_INDEXABLE: 'true' })).toBe(true);
    expect(indexable({ SEO_INDEXABLE: 'false' })).toBe(false);
    expect(indexable({ SEO_INDEXABLE: 'false' }, { indexable: true })).toBe(true);
    expect(indexable({ ...preview, SEO_INDEXABLE: '' })).toBe(false);
    expect(() => indexable({ SEO_INDEXABLE: 'yes' })).toThrow(/\[astrosuite-seo\] SEO_INDEXABLE must be "true" or "false"/);
  });
});
