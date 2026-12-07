import type { Page } from '@playwright/test';
import { pickLongest, redact, type RouteMeasure } from './audit-logic';

/** Mínimo táctil (spec dashboard-ui: "Target" ≥ 44×44 con puntero grueso). */
export const MIN_TARGET_PX = 44;
/** Debajo de 16 px iOS hace zoom al enfocar un campo. */
export const MIN_FONT_PX = 16;

const AREA_TRIGGER = '[data-tour-id="area-selector"]';

async function openAreaMenu(page: Page) {
  await page.locator(AREA_TRIGGER).click();
  await page.locator('[role="menuitem"]').first().waitFor();
}

async function chooseArea(page: Page, label: string) {
  await openAreaMenu(page);
  await page.locator('[role="menuitem"]').filter({ hasText: label }).first().click();
  // El trigger refleja el área nueva cuando el backend confirmó el cambio.
  await page.locator(`${AREA_TRIGGER} span.truncate`).filter({ hasText: label }).waitFor();
}

/**
 * Activa el área de nombre más ancho (medir con "Área por defecto" da un
 * verde falso) y devuelve la original para restaurarla. El cambio PERSISTE en
 * la cuenta QA: siempre llamar a `restoreArea` en un `finally`.
 */
export async function pickLongestArea(page: Page): Promise<{ original: string; longest: string }> {
  const original = (await page.locator(`${AREA_TRIGGER} span.truncate`).textContent())?.trim() ?? '';
  await openAreaMenu(page);
  const items = await page.locator('[role="menuitem"]').evaluateAll((nodes) =>
    nodes.map((node) => {
      const span = node.querySelector('span.truncate') ?? node;
      return { label: span.textContent?.trim() ?? '', width: span.scrollWidth };
    }),
  );
  await page.keyboard.press('Escape');
  const longest = pickLongest(items);
  if (!longest) throw new Error('El selector de área no tiene opciones.');
  if (longest.label !== original) await chooseArea(page, longest.label);
  return { original, longest: longest.label };
}

export async function restoreArea(page: Page, original: string) {
  const current = (await page.locator(`${AREA_TRIGGER} span.truncate`).textContent())?.trim();
  if (original && current !== original) await chooseArea(page, original);
}

/** Mide la página cargada según las definiciones de la spec. */
export async function measureRoute(
  page: Page,
  route: string,
  expectedWidth: number,
): Promise<RouteMeasure> {
  const raw = await page.evaluate(
    ({ minTarget, minFont }) => {
      const TARGETS =
        'a[href],button,input,select,textarea,[role=button],[role=tab],[role=menuitem],summary';
      const NON_TEXT_INPUTS = ['hidden', 'checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file', 'image'];

      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        // ≤1×1 es el patrón sr-only (y los inputs nativos ocultos de Radix):
        // no son targets que se toquen.
        if (r.width <= 1 && r.height <= 1) return false;
        const cs = getComputedStyle(el);
        return cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('[aria-hidden="true"]');
      };
      // Excepciones documentadas: UserWay (terceros) y lo marcado a mano.
      const exempt = (el: Element) =>
        !!el.closest('[data-touch-exempt], .uwy, [class*="userway"], [id*="userway"]');
      const name = (el: Element) =>
        (el.getAttribute('aria-label') ||
          (el.getAttribute('aria-labelledby') &&
            document.getElementById(el.getAttribute('aria-labelledby')!)?.textContent) ||
          (el as HTMLElement).innerText ||
          el.getAttribute('title') ||
          el.getAttribute('placeholder') ||
          ''
        ).replace(/\s+/g, ' ').trim();
      const describe = (el: Element, extra: string) =>
        `${el.tagName.toLowerCase()} "${name(el).slice(0, 40)}" ${extra}`;

      const all = [...document.querySelectorAll(TARGETS)].filter((el) => visible(el) && !exempt(el));

      const smallTargets = all.flatMap((el) => {
        const r = el.getBoundingClientRect();
        return r.width < minTarget || r.height < minTarget
          ? [describe(el, `${Math.round(r.width)}×${Math.round(r.height)}`)]
          : [];
      });
      const smallFonts = all
        .filter((el) => /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName))
        .filter((el) => !NON_TEXT_INPUTS.includes((el as HTMLInputElement).type))
        .flatMap((el) => {
          const size = parseFloat(getComputedStyle(el).fontSize);
          return size < minFont ? [describe(el, `${size}px`)] : [];
        });
      const unnamedButtons = all
        .filter((el) => el.matches('button,[role=button]') && !name(el))
        .map((el) => describe(el, el.outerHTML.slice(0, 80)));

      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        smallTargets,
        smallFonts,
        unnamedButtons,
      };
    },
    { minTarget: MIN_TARGET_PX, minFont: MIN_FONT_PX },
  );

  return {
    route,
    url: redact(page.url()),
    expectedWidth,
    scrollWidth: raw.scrollWidth,
    innerWidth: raw.innerWidth,
    smallTargets: raw.smallTargets.map(redact),
    smallFonts: raw.smallFonts.map(redact),
    unnamedButtons: raw.unnamedButtons.map(redact),
  };
}
