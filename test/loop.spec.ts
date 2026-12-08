import { test, expect } from './support/fixtures';
import { AxeBuilder } from '@axe-core/playwright';

// /loop is a wall-screen carousel: not in the nav, footer, sitemap or search,
// no header or footer, and it is not in ALL_PAGES (those specs expect both).

test('/loop is unlisted: noindex, no header or footer, absent from sitemap and search', async ({ page, request }) => {
  await page.goto('/loop.html');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
  await expect(page.locator('header.site')).toHaveCount(0);
  await expect(page.locator('footer.site')).toHaveCount(0);
  expect(await (await request.get('/sitemap.xml')).text()).not.toContain('/loop');
  expect(await (await request.get('/search-index.json')).text()).not.toContain('"/loop');
  await page.goto('/index.html');
  await expect(page.locator('header.site a[href*="loop"], footer.site a[href*="loop"]')).toHaveCount(0);
});

test('/loop shows the noticeboard posters and next three weeks of events, then loops', async ({ page }) => {
  // Pin "today" so the calendar window is known: 1 Dec 2026 + 21 days.
  await page.clock.install({ time: new Date('2026-12-08T09:00:00') });
  await page.goto('/loop.html?seconds=1');
  const main = page.locator('main.loop');
  await expect(main).toHaveAttribute('data-state', 'ready');

  const seen: string[] = [];
  const total = Number((await page.locator('#loop-count').textContent())!.split(' of ')[1]);
  expect(total).toBeGreaterThan(2);
  for (let i = 0; i < total + 1; i++) {
    seen.push((await page.locator('.loop-slide .loop-title').textContent())!.trim());
    await page.clock.runFor(1000);
  }
  // Wrapped round to the first slide again: it loops.
  expect(seen[total]).toBe(seen[0]);
  // The one-off poster still current on 8 Dec appears; an expired one does not.
  expect(seen).toContain('Winter Evening Photography Workshop');
  expect(seen.join('|')).not.toContain('Organ Recital');
  // Events are only from the next three weeks, and a poster's event isn't repeated.
  expect(seen.filter((title) => /Photography Workshop/.test(title))).toHaveLength(1);
  expect(seen).toContain('Choral Evensong');
  expect(seen).toContain('Carols at the Oxford');
  expect(seen).not.toContain('Third Sunday of Advent');
});

test('/loop offers full screen from a button, since browsers need a click to allow it', async ({ page }) => {
  await page.goto('/loop.html');
  await expect(page.locator('#loop-fullscreen')).toBeVisible();
});

test('axe: /loop has no accessibility violations', async ({ page }) => {
  await page.goto('/loop.html');
  await expect(page.locator('main.loop')).toHaveAttribute('data-state', 'ready');
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
