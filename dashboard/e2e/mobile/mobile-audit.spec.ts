/**
 * Auditoría 360 px contra producción (F0 de app-mobile-first).
 *
 * Por ruta: `scrollWidth` del documento === ancho del viewport, 0 targets
 * < 44 px, 0 campos < 16 px y 0 botones sin nombre. Con `expect.soft` una
 * corrida reporta todas las rutas. Deja capturas y `summary.json` en
 * dashboard/test-results/mobile-audit/ (ignorado por git).
 *
 * Desde dashboard/ (con el Node 22 de nvm en el PATH):
 *
 *   # Anónimo (solo rutas públicas)
 *   AUDIT_ANON=1 AUDIT_BASE_URL=https://geospectrum.org AUDIT_CHANNEL=chrome \
 *     ./node_modules/.bin/playwright test -c e2e/mobile/playwright.mobile.config.ts --project audit-mobile
 *
 *   # Con la cuenta QA: Turnstile rechaza el login automatizado, así que la
 *   # persona inicia sesión a mano en un Chrome con el puerto de depuración
 *   # (perfil descartable) y el setup copia la sesión por CDP. Pasos completos
 *   # y advertencias de seguridad en el encabezado de auth.setup.ts.
 *   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
 *     --remote-debugging-port=9222 --user-data-dir="$HOME/.cache/geospectrum-audit-chrome"
 *   #   ...login a mano en https://geospectrum.org/login, y después:
 *   AUDIT_BASE_URL=https://geospectrum.org AUDIT_CHANNEL=chrome \
 *     ./node_modules/.bin/playwright test -c e2e/mobile/playwright.mobile.config.ts --project setup
 *   AUDIT_BASE_URL=https://geospectrum.org AUDIT_CHANNEL=chrome \
 *     ./node_modules/.bin/playwright test -c e2e/mobile/playwright.mobile.config.ts --project audit-mobile --project audit-desktop
 */
import fs from 'fs';
import path from 'path';
import { expect, test, type Page, type WebSocket } from '@playwright/test';
import { measureRoute, pickLongestArea, restoreArea } from './audit-helpers';
import { routeSlug, summarize, type RouteMeasure } from './audit-logic';

export const OUT_DIR = path.resolve(__dirname, '../../test-results/mobile-audit');

const anon = process.env.AUDIT_ANON === '1';
const INVITE = '/invite/token-invalido-de-auditoria';
const PUBLIC_ROUTES = ['/globe', '/landing', '/login', INVITE];
const AUTH_ROUTES = [
  '/',
  '/spectrograms',
  '/spectrograms?tab=wall',
  '/spectrograms?tab=editor',
  '/globe',
  '/feedback',
  '/explore',
  '/analytics',
  '/stations',
  'STATION', // se resuelve en runtime
  '/settings',
  '/admin/access',
  '/landing',
  '/login',
  INVITE,
];

async function stationRoute(page: Page): Promise<string> {
  if (process.env.AUDIT_STATION) return `/stations/${process.env.AUDIT_STATION}`;
  await page.goto('/stations');
  const href = await page.locator('a[href^="/stations/"]').first().getAttribute('href', { timeout: 30_000 });
  if (!href) throw new Error('No hay ninguna estación enlazada en /stations.');
  return href;
}

async function settle(page: Page) {
  await page.waitForLoadState('load');
  // shortcut: espera fija para hidratación y datos; si da mediciones
  // inestables, esperar un selector propio de cada pantalla.
  await page.waitForTimeout(2500);
}

test('auditoría mobile 360', async ({ page }, testInfo) => {
  const expectedWidth = testInfo.project.use.viewport?.width ?? 360;
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const measures: RouteMeasure[] = [];
  let area: { original: string; longest: string } | null = null;

  try {
    if (!anon) {
      await page.goto('/stations');
      await settle(page);
      area = await pickLongestArea(page);
    }

    for (const entry of anon ? PUBLIC_ROUTES : AUTH_ROUTES) {
      const route = entry === 'STATION' ? await stationRoute(page) : entry;
      await test.step(route, async () => {
        await page.goto(route);
        await settle(page);
        const m = await measureRoute(page, route, expectedWidth);
        measures.push(m);
        await page.screenshot({ path: path.join(OUT_DIR, `${routeSlug(route)}.png`), fullPage: true });

        expect.soft(m.scrollWidth, `${route}: el documento desborda`).toBe(expectedWidth);
        expect.soft(m.smallTargets, `${route}: targets < 44 px`).toEqual([]);
        expect.soft(m.smallFonts, `${route}: campos < 16 px`).toEqual([]);
        expect.soft(m.unnamedButtons, `${route}: botones sin nombre`).toEqual([]);
      });
    }
    if (!anon) {
      // F3: en el teléfono el muro no debe tener más de 12 tiras vivas a la vez
      // (cada una = un WebSocket). Global tiene ~116 canales: se scrollea todo.
      const route = '/spectrograms?tab=wall&wall=global';
      await test.step(`${route}: tope de WebSockets`, async () => {
        let open = 0;
        let maxOpen = 0;
        const onSocket = (ws: WebSocket) => {
          open += 1;
          maxOpen = Math.max(maxOpen, open);
          ws.on('close', () => (open -= 1));
        };
        page.on('websocket', onSocket);
        try {
          await page.goto(route);
          await settle(page);
          for (let i = 0; i < 10; i += 1) {
            await page.mouse.wheel(0, 600);
            await page.waitForTimeout(400);
          }
        } finally {
          page.off('websocket', onSocket);
        }
        expect.soft(maxOpen, `${route}: WebSockets simultáneos`).toBeLessThanOrEqual(12);
      });
    }
  } finally {
    if (area) await restoreArea(page, area.original).catch(() => {
      // No se tapa: el área queda cambiada en la cuenta QA y hay que saberlo.
      console.error(`No se pudo restaurar el área "${area!.original}" de la cuenta QA.`);
    });
    const summary = {
      mode: anon ? 'anonymous' : 'authenticated',
      measuredAt: new Date().toISOString(),
      baseURL: testInfo.project.use.baseURL,
      viewport: testInfo.project.use.viewport,
      longestArea: area?.longest ?? null,
      ...summarize(measures),
    };
    fs.writeFileSync(path.join(OUT_DIR, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  }
});
