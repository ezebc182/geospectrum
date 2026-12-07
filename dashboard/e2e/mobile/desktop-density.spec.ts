/**
 * Densidad de escritorio (1280×800, puntero fino): la referencia para probar
 * que las fases mobile-first no agrandan nada en escritorio. Escribe
 * test-results/mobile-audit/desktop-density.json. Con AUDIT_COMPARE=<json>
 * compara contra esa medición con ±1 px y falla si difiere.
 */
import fs from 'fs';
import path from 'path';
import { expect, test, type Locator } from '@playwright/test';
import { compareDensity } from './audit-logic';

const OUT_DIR = path.resolve(__dirname, '../../test-results/mobile-audit');

async function box(locator: Locator) {
  const first = locator.first();
  if ((await first.count()) === 0 || !(await first.isVisible())) return null;
  const b = await first.boundingBox();
  return b && { width: Math.round(b.width), height: Math.round(b.height) };
}

test('densidad de escritorio', async ({ page }) => {
  const route = process.env.AUDIT_ANON === '1' ? '/landing' : '/';
  await page.goto(route);
  await page.waitForLoadState('load');
  await page.waitForTimeout(2500);

  const button = (size: string) => page.locator(`[data-slot="button"][data-size="${size}"]`);
  const density = {
    header: await box(page.locator('header')),
    sidebarTrigger: await box(page.locator('[data-sidebar="trigger"]')),
    buttons: {
      default: await box(button('default')),
      sm: await box(button('sm')),
      'icon-sm': await box(button('icon-sm')),
    },
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'desktop-density.json'), JSON.stringify({ route, ...density }, null, 2) + '\n');

  const compareWith = process.env.AUDIT_COMPARE;
  if (compareWith) {
    const { route: baseRoute, ...base } = JSON.parse(fs.readFileSync(compareWith, 'utf8'));
    expect(baseRoute, 'la referencia se midió en otra ruta').toBe(route);
    expect(compareDensity(base, density)).toEqual([]);
  }
});
