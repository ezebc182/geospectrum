import fs from 'fs';
import path from 'path';
import { chromium, test as setup } from '@playwright/test';
import { STORAGE_STATE } from './playwright.mobile.config';

/**
 * Sesión de la cuenta QA para la auditoría. Turnstile detecta (con razón) el
 * browser automatizado y rechaza el login, así que el setup NO inicia sesión:
 * la persona entra a mano en un Chrome normal con el puerto de depuración
 * abierto y el setup solo copia esa sesión por CDP. No se evade la detección
 * de bots ni hay credenciales en el repo.
 *
 * Pasos (macOS, zsh), desde dashboard/ con el Node 22 de nvm en el PATH:
 *
 *   1. Chrome con un perfil DESCARTABLE (Chrome 136+ rechaza la depuración
 *      remota sobre el perfil por defecto):
 *        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
 *          --remote-debugging-port=9222 --user-data-dir="$HOME/.cache/geospectrum-audit-chrome"
 *   2. En esa ventana, entrar a https://geospectrum.org/login con la cuenta QA
 *      y resolver Turnstile.
 *   3. AUDIT_BASE_URL=https://geospectrum.org AUDIT_CHANNEL=chrome \
 *        ./node_modules/.bin/playwright test -c e2e/mobile/playwright.mobile.config.ts --project setup
 *   4. AUDIT_BASE_URL=https://geospectrum.org AUDIT_CHANNEL=chrome \
 *        ./node_modules/.bin/playwright test -c e2e/mobile/playwright.mobile.config.ts --project audit-mobile --project audit-desktop
 *   5. Cerrar ese Chrome: mientras tenga el puerto abierto, CUALQUIER proceso
 *      local puede controlarlo. e2e/.auth/qa.json tiene cookies de sesión
 *      (ignorado por git); borrarlo al terminar si se quiere.
 *
 * AUDIT_CDP_URL cambia el endpoint (por defecto http://127.0.0.1:9222).
 */
// /stations exige sesión: sin una válida, el middleware redirige a /login.
const PROTECTED_ROUTE = '/stations';
const CDP_URL = process.env.AUDIT_CDP_URL ?? 'http://127.0.0.1:9222';

const isLogin = (url: string) => new URL(url).pathname.startsWith('/login');

setup('sesión de la cuenta QA', async ({ browser, baseURL }) => {
  // Si la sesión guardada sigue viva, se reutiliza y el Chrome manual no hace falta
  // (los proyectos audit-* dependen de setup y lo vuelven a correr).
  if (fs.existsSync(STORAGE_STATE)) {
    const context = await browser.newContext({ storageState: STORAGE_STATE });
    const page = await context.newPage();
    await page.goto(PROTECTED_ROUTE);
    const alive = !isLogin(page.url());
    await context.close();
    if (alive) return;
  }

  const userBrowser = await chromium.connectOverCDP(CDP_URL).catch((error: Error) => {
    throw new Error(
      `No se pudo conectar por CDP a ${CDP_URL}. Abra Chrome con --remote-debugging-port=9222 ` +
        `y un --user-data-dir descartable (ver el encabezado de auth.setup.ts). Detalle: ${error.message}`,
    );
  });
  try {
    const context = userBrowser.contexts()[0];
    if (!context) throw new Error(`El Chrome de ${CDP_URL} no expone ningún contexto de navegación.`);

    const page = await context.newPage();
    try {
      await page.goto(new URL(PROTECTED_ROUTE, baseURL).toString());
      if (isLogin(page.url())) {
        throw new Error(
          `Sin sesión: ${PROTECTED_ROUTE} redirigió a /login en el Chrome de ${CDP_URL}. ` +
            `Inicie sesión a mano con la cuenta QA en ${baseURL}/login y vuelva a correr el setup.`,
        );
      }
    } finally {
      await page.close();
    }

    fs.mkdirSync(path.dirname(STORAGE_STATE), { recursive: true });
    await context.storageState({ path: STORAGE_STATE });
  } finally {
    // Con connectOverCDP, close() solo desconecta: el Chrome de la persona sigue abierto.
    await userBrowser.close();
  }
});
