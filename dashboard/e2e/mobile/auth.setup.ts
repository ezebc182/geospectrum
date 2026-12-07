import fs from 'fs';
import path from 'path';
import { expect, test as setup } from '@playwright/test';
import { STORAGE_STATE } from './playwright.mobile.config';

/**
 * Sesión de la cuenta QA para la auditoría. Turnstile bloquea el login
 * automatizado: la primera vez se corre con `--headed` y la persona resuelve
 * el desafío a mano (hay 120 s). Después se reutiliza el storageState mientras
 * la sesión siga viva. Las credenciales se leen SOLO del entorno y nunca se
 * imprimen.
 */
// /stations exige sesión: sin una válida, el middleware redirige a /login.
const PROTECTED_ROUTE = '/stations';

setup('sesión de la cuenta QA', async ({ browser }) => {
  setup.setTimeout(180_000);

  if (fs.existsSync(STORAGE_STATE)) {
    const context = await browser.newContext({ storageState: STORAGE_STATE });
    const page = await context.newPage();
    await page.goto(PROTECTED_ROUTE);
    const alive = !new URL(page.url()).pathname.startsWith('/login');
    await context.close();
    if (alive) return;
  }

  const email = process.env.QA_EMAIL;
  const password = process.env.QA_PASSWORD;
  if (!email || !password) {
    throw new Error('Faltan QA_EMAIL y/o QA_PASSWORD en el entorno (no hay sesión reutilizable en e2e/.auth/).');
  }

  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.locator('form').filter({ has: page.locator('#password') }).locator('button[type="submit"]').click();
  // Si Turnstile pide interacción, la persona la resuelve en la ventana.
  await expect(page).not.toHaveURL(/\/login/, { timeout: 120_000 });

  fs.mkdirSync(path.dirname(STORAGE_STATE), { recursive: true });
  await context.storageState({ path: STORAGE_STATE });
  await context.close();
});
