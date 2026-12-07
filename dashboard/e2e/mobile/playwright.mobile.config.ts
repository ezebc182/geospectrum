import path from 'path';
import { defineConfig } from '@playwright/test';

/**
 * Auditoría mobile-first contra PRODUCCIÓN (F0 de app-mobile-first). No
 * levanta servidor: mide lo que está desplegado.
 *
 *   AUDIT_BASE_URL  obligatoria (p. ej. https://geospectrum.org).
 *   AUDIT_CHANNEL   canal del browser; 'chrome' si el chromium de Playwright
 *                   no está instalado.
 *   AUDIT_ANON=1    solo rutas públicas, sin sesión ni proyecto `setup`.
 *   AUDIT_CDP_URL   endpoint CDP del Chrome donde la persona inició sesión a mano
 *                (por defecto http://127.0.0.1:9222; ver auth.setup.ts).
 *
 * Ver el README de la carpeta (comentario de mobile-audit.spec.ts) para los
 * comandos completos.
 */
const baseURL = process.env.AUDIT_BASE_URL;
if (!baseURL) {
  throw new Error('Falta AUDIT_BASE_URL (p. ej. AUDIT_BASE_URL=https://geospectrum.org).');
}

const anon = process.env.AUDIT_ANON === '1';
export const STORAGE_STATE = path.resolve(__dirname, '../.auth/qa.json');
const authed = anon ? {} : { storageState: STORAGE_STATE };
const dependencies = anon ? [] : ['setup'];

export default defineConfig({
  testDir: '.',
  outputDir: path.resolve(__dirname, '../../test-results/playwright-mobile'),
  timeout: 300_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL,
    channel: process.env.AUDIT_CHANNEL,
    locale: 'es-AR',
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'audit-mobile',
      testMatch: /mobile-audit\.spec\.ts/,
      dependencies,
      use: {
        viewport: { width: 360, height: 780 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 3,
        ...authed,
      },
    },
    {
      name: 'audit-desktop',
      testMatch: /desktop-density\.spec\.ts/,
      dependencies,
      use: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, ...authed },
    },
  ],
});
