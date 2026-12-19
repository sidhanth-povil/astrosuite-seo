import { describe, expect, test } from 'vitest';
import { parsePage } from '../src/build/html';
import { slugWords, suggestPages } from '../src/build/suggest';

const page = (path: string, head = '') => parsePage(path, `<html><head>${head}</head><body></body></html>`);
const suggest = (old: string[], paths: string[]) => Object.fromEntries(suggestPages(old, paths.map((p) => page(p))));

describe('suggestPages', () => {
  test('finds renamed, moved and shortened pages', () => {
    const old = ['/career/', '/about-us/', '/case-studies/mission-inbox/', '/iphone-duo-ux-design-the-new-mobile-experience-apple-created/', '/team.html', '/Services/index.html'];
    expect(suggest(old, ['/', '/careers/', '/about/', '/work/mission-inbox/', '/blog/iphone-duo-ux-design/', '/team/', '/services/'])).toEqual({
      '/career/': '/careers/',
      '/about-us/': '/about/',
      '/case-studies/mission-inbox/': '/work/mission-inbox/',
      '/iphone-duo-ux-design-the-new-mobile-experience-apple-created/': '/blog/iphone-duo-ux-design/',
      '/team.html': '/team/',
      '/Services/index.html': '/services/',
    });
  });

  test('says nothing when half the words differ, when two pages fit equally, or when a slug is only numbers', () => {
    const pages = ['/services/usability-testing/', '/en/team/', '/fr/team/', '/blog/2/', '/services/mobile-app-design/'];
    expect(suggest(['/testing/', '/team/', '/page/2/', '/2024/05/', '/oscar-link-mobile-app/', '/', '/the/'], pages)).toEqual({});
  });

  test('never suggests a noindex, redirect or error page, or the homepage', () => {
    const pages = [page('/team/', '<meta name="robots" content="noindex">'), page('/jobs/', '<meta http-equiv="refresh" content="0;url=/x/">'), page('/404.html'), page('/')];
    expect(suggestPages(['/team', '/jobs', '/404', '/index.html'], pages).size).toBe(0);
  });

  test('reads other alphabets and malformed addresses', () => {
    expect([...slugWords('/%D0%BE-%D0%BD%D0%B0%D1%81/')]).toEqual(['о', 'нас']);
    expect(() => slugWords('/%E0%A4%A/')).not.toThrow();
  });

  test('20,000 old URLs against 3,000 pages stay quick', () => {
    const pages = Array.from({ length: 3000 }, (_, i) => page(`/blog/post-number-${i}-about-topic-${i % 50}/`));
    const old = Array.from({ length: 20_000 }, (_, i) => `/old-topic-${i % 50}-number-${i}/`);
    const start = performance.now();
    suggestPages(old, pages);
    expect(performance.now() - start).toBeLessThan(10_000);
  }, 30_000);
});
