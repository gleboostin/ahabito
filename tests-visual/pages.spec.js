// Every key page at three widths in both themes: renders real content, no
// horizontal overflow, no script errors, readable text. Screenshots are kept
// as CI artifacts for review.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const guestState = readFileSync(new URL('./fixtures/guest-state.json', import.meta.url), 'utf8');

const pages = [
  ['home', 'today', '.sky-today'],
  ['courses', 'courses', '.sky-courses'],
  ['lesson', 'lesson/algebra-8-square-roots', '.sky-lesson'],
  ['subject', 'subject/algebra', '.subject-space'],
  ['grade', 'class/8', '.subject-section'],
  ['topics', 'topics', '.library-grid'],
  ['review', 'review', '.section-intro'],
  ['progress', 'progress', '.profile-stats'],
  ['plan', 'plan', '.personal-plan'],
  ['account', 'account', '.account-profile'],
  ['rating', 'rating', '.rating-page'],
  ['chat', 'chat', '.student-chat'],
  ['lessons-chat', 'classes', '.tutor-space'],
  ['theory', 'theory/algebra-8-rational-expressions', '.theory-reader'],
  ['exam-stub', 'exam/nct', '.exam-space'],
];
const widths = [['desktop', 1440, 900], ['tablet', 820, 1100], ['phone', 390, 844], ['phone-375', 375, 812], ['small-phone', 320, 640]];
const themes = ['light', 'dark'];

for (const theme of themes) {
  for (const [device, width, height] of widths) {
    test.describe(`${theme} · ${device}`, () => {
      test.use({ viewport: { width, height }, colorScheme: theme });

      for (const [name, route, selector] of pages) {
        test(name, async ({ page }, testInfo) => {
          const errors = [];
          page.on('pageerror', error => errors.push(error.message));
          // The static preview has no API; answer like a signed-out backend.
          await page.route('**/api/**', routeRequest => routeRequest.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not_found"}' }));
          await page.addInitScript(([state, chosen]) => {
            localStorage.setItem('ahabito.progress.v1', state);
            localStorage.setItem('ahabito.theme', chosen);
          }, [guestState, theme]);

          await page.goto(`/#${route}`);
          await expect(page.locator(selector).first()).toBeVisible();
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          await page.waitForLoadState('networkidle');

          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          expect(overflow, 'no horizontal scrolling').toBeLessThanOrEqual(1);

          const lowContrast = await page.evaluate(() => {
            const parse = value => (value.match(/[\d.]+/g) || []).map(Number);
            const luminance = ([r, g, b]) => {
              const channel = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
              return .2126 * channel(r) + .7152 * channel(g) + .0722 * channel(b);
            };
            const background = element => {
              for (let node = element; node; node = node.parentElement) {
                const style = getComputedStyle(node);
                if (style.backgroundImage !== 'none') return null; // gradients/images: skip
                const color = parse(style.backgroundColor);
                if ((color[3] ?? 1) > .6) return color;
              }
              return parse(getComputedStyle(document.body).backgroundColor);
            };
            const found = [];
            for (const element of document.querySelectorAll('#main-content *')) {
              if (![...element.childNodes].some(node => node.nodeType === 3 && node.textContent.trim())) continue;
              const rect = element.getBoundingClientRect();
              const style = getComputedStyle(element);
              if (!rect.width || !rect.height || style.visibility === 'hidden' || Number(style.opacity) < .5) continue;
              if (element.closest('.sr-only, .home-search-prompt')) continue;
              const back = background(element);
              if (!back) continue;
              const a = luminance(parse(style.color)), b = luminance(back);
              const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
              if (ratio < 3) found.push(`${ratio.toFixed(2)} ${element.tagName.toLowerCase()} "${element.textContent.trim().slice(0, 30)}"`);
            }
            return found;
          });
          expect(lowContrast, 'text contrast ≥ 3:1').toEqual([]);
          expect(errors, 'no script errors').toEqual([]);

          await testInfo.attach(`${theme}-${device}-${name}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
        });
      }
    });
  }
}
