import { test, expect } from '@playwright/test';

import type { Page } from '@playwright/test';

// The swatches are read off the live stylesheet; a cached copy must not stand in for it.
test.use({ serviceWorkers: 'block' });

async function openPage(page: Page) {
  await page.locator('#appearance').click();
  await page.locator('#settings-theme').click();
  await expect(page.locator('#settings-themepage')).toBeVisible();
}

/** A colour as a `color` property computes it, so a hex and an rgb() compare equal. */
const rootBg = (page: Page): Promise<string> => page.evaluate(() => {
  const probe = document.body.appendChild(document.createElement('i'));
  probe.style.color = 'var(--bg)';
  const c = getComputedStyle(probe).color;
  probe.remove();
  return c;
});

test('the Theme row opens a Dark mode switch and a swatch per theme, the current one focused', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await openPage(page);
  await expect(page.locator('#settings-body')).toBeHidden();
  await expect(page.locator('#theme-dark')).toHaveAccessibleName('Dark mode');
  await expect(page.locator('#theme-dark')).toHaveRole('switch');
  await expect(page.locator('#theme-dark')).toBeChecked();
  await expect(page.locator('#theme-tiles')).toHaveRole('radiogroup');
  await expect(page.locator('#theme-tiles .swatch')).toHaveCount(7);
  await expect(page.locator('#theme-tiles input[type="radio"]')).toHaveCount(7);
  await expect(page.locator('.swatch[data-swatch="lagoon"] input')).toHaveAccessibleName('Lagoon');
  await expect(page.locator('.swatch[data-swatch="tangerine"] input')).toBeFocused();
  await expect(page.locator('.swatch[data-swatch="tangerine"] input')).toBeChecked();
  for (const r of await page.locator('.swatch').evaluateAll(ts => ts.map(t => t.getBoundingClientRect()))) {
    expect(r.height).toBeGreaterThanOrEqual(44);
    expect(r.width).toBeGreaterThanOrEqual(44);
  }
  expect((await page.locator('#theme-dark').boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(30);
  expect((await page.locator('.themedark').boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  // Every id in the page once, now that both pages' markup is in.
  const dupes = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map(e => e.id);
    return ids.filter((id, i) => ids.indexOf(id) !== i);
  });
  expect(dupes).toEqual([]);
});

test('a swatch keeps the flavour, Dark mode keeps the theme, and both are remembered', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await openPage(page);
  await page.locator('.swatch[data-swatch="meadow"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'meadow');
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'dark');
  await page.locator('#theme-dark').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'meadow');
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'light');
  await expect(page.locator('#theme-dark')).not.toBeChecked();
  await expect(page.locator('#settings-themepage')).toBeVisible();   // stays, to compare others
  await page.locator('#theme-back').click();
  await expect(page.locator('#settings-theme')).toBeFocused();
  await expect(page.locator('#settings-theme')).toHaveAccessibleName('Theme Meadow');
  // The card's switch is the same setting.
  await expect(page.locator('#settings-dark')).toHaveAccessibleName('Dark mode');
  await expect(page.locator('#settings-dark')).not.toBeChecked();
  await page.locator('#settings-dark').click();
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'dark');
  await page.locator('#settings-dark').click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'meadow');
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'light');
  await openPage(page);
  await expect(page.locator('.swatch[data-swatch="meadow"] input')).toBeChecked();
  await expect(page.locator('#theme-dark')).not.toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.locator('#settings')).toBeHidden();
});

test('the arrow keys move through the swatches and pick as they go', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await openPage(page);
  await expect(page.locator('.swatch[data-swatch="tangerine"] input')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.swatch[data-swatch="lagoon"] input')).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'lagoon');
  // The checked swatch is ringed in the accent, and the focused one outlined.
  const chip = page.locator('.swatch[data-swatch="lagoon"] .swatchchip');
  expect(await chip.evaluate(c => getComputedStyle(c).outlineStyle)).toBe('solid');
  expect(await chip.evaluate(c => getComputedStyle(c).boxShadow)).toContain('0px 0px 0px 6px');
});

test('each swatch shows the grounds its theme really has, light on the left and dark on the right', async ({ page }) => {
  await page.goto('/?seed=1&subject=space/jupiter');
  await openPage(page);
  const before = await page.evaluate(() => ({ ...document.documentElement.dataset }));
  const shown = await page.locator('.swatch').evaluateAll(ts => ts.map(t => [
    (t as HTMLElement).dataset.swatch, getComputedStyle((t.querySelector('.swatchchip') as Element)).backgroundImage]));
  // Reading them left the page in its own look.
  expect(await page.evaluate(() => ({ ...document.documentElement.dataset }))).toEqual(before);
  expect(new Set(shown.map(([, img]) => img)).size, 'every theme has its own grounds').toBe(shown.length);
  for (const [theme, img] of shown) {
    await page.locator(`.swatch[data-swatch="${theme}"]`).click();
    await page.locator('#theme-dark').setChecked(false);
    const light = await rootBg(page);
    await page.locator('#theme-dark').setChecked(true);
    const dark = await rootBg(page);
    expect(img, theme).toBe(`linear-gradient(90deg, ${light} 50%, ${dark} 50%)`);
  }
});
