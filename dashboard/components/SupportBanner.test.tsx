/**
 * Banner "Colaborar" compacto en mobile (F1 de app-mobile-first, D3): una
 * línea a 360 px con texto corto, cierre de 44 px táctil y la MISMA clave de
 * descarte de siempre (quien ya lo cerró no lo vuelve a ver). jsdom no hace
 * layout: se afirman las clases declaradas; el alto real lo mide Playwright.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import es from '@/messages/es.json';

// Una plataforma configurada fija: el test no depende de qué URLs estén
// cargadas hoy en lib/support-links.ts.
vi.mock('@/lib/support-links', () => ({
  configuredSupportLinks: () => [{ id: 'cafecito', url: 'https://cafecito.app/x' }],
}));

import { SupportBanner } from './SupportBanner';

const KEY = 'geospectrum:support-banner-dismissed';
const T = es.supportBanner;

function renderBanner() {
  return render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <SupportBanner />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SupportBanner — compacto en mobile', () => {
  it('con localStorage vacío se muestra después del efecto', () => {
    renderBanner();
    expect(screen.getByText(T.textShort)).toBeInTheDocument();
  });

  it('texto corto solo en mobile, largo desde sm, y el párrafo se recorta', () => {
    renderBanner();
    const short = screen.getByText(T.textShort);
    const long = screen.getByText(T.text);
    expect(short).toHaveClass('sm:hidden');
    expect(long).toHaveClass('hidden', 'sm:block');
    const paragraph = short.closest('p');
    expect(paragraph).not.toBeNull();
    expect(paragraph).toContainElement(long);
    expect(paragraph).toHaveClass('truncate');
  });

  it('el enlace "Colaborar" mide 44 px de alto con puntero táctil (medía 28)', () => {
    renderBanner();
    expect(screen.getByRole('link', { name: T.cta })).toHaveClass('pointer-coarse:min-h-11');
  });

  it('el botón de cierre tiene nombre accesible y mide 44 px salvo con puntero fino', () => {
    renderBanner();
    expect(screen.getByRole('button', { name: T.dismiss })).toHaveClass('size-11', 'pointer-fine:size-7');
  });

  it('cerrarlo persiste el descarte y un re-montaje no lo renderiza', () => {
    renderBanner();
    fireEvent.click(screen.getByRole('button', { name: T.dismiss }));
    expect(screen.queryByText(T.textShort)).toBeNull();
    expect(localStorage.getItem(KEY)).not.toBeNull();

    cleanup();
    renderBanner();
    expect(screen.queryByText(T.textShort)).toBeNull();
  });

  it('si leer localStorage tira, no se renderiza y el error no se propaga', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage bloqueado');
    });
    expect(() => act(() => void renderBanner())).not.toThrow();
    expect(screen.queryByText(T.textShort)).toBeNull();
  });
});
