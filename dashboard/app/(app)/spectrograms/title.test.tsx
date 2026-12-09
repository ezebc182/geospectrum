/**
 * Título visible de /spectrograms (C1: la pantalla se renombró de
 * "spectrograms-live" a "spectrograms" y el título pasó a "Espectrogramas").
 * Nadie cubría el texto literal — una mutación de charts.spectrogramsPage.title
 * no hacía fallar ningún test existente (ver task-C1-report.md, fix round 1).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';

import es from '@/messages/es.json';
import en from '@/messages/en.json';
import SpectrogramsLivePage from './page';

const { searchParamsMock, routerMock, pathnameMock } = vi.hoisted(() => ({
  // Referencias ESTABLES (trampa documentada del repo: un mock de router con
  // identidad inestable en deps cuelga vitest — ver globe/broadcast-default.test.tsx).
  searchParamsMock: { current: new URLSearchParams() },
  routerMock: { replace: vi.fn() },
  pathnameMock: { current: '/spectrograms' },
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => searchParamsMock.current,
  useRouter: () => routerMock,
  usePathname: () => pathnameMock.current,
}));

vi.mock('@/lib/api', () => ({
  seismicAPI: {
    getLiveChannels: vi.fn().mockResolvedValue([]),
    getSpectrogram: vi.fn().mockResolvedValue({ success: false, image: null, metadata: null }),
  },
}));

// El Muro (default desde F3) pide muros por red: fuera de este test.
vi.mock('@/components/WallView', () => ({ WallView: () => null }));

function renderPage(locale: 'es-AR' | 'en', messages: typeof es | typeof en) {
  render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <SpectrogramsLivePage />
    </NextIntlClientProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  searchParamsMock.current = new URLSearchParams();
});

describe('SpectrogramsLivePage — título', () => {
  it('muestra "Espectrogramas" en es', async () => {
    renderPage('es-AR', es);
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'Espectrogramas' })).toBeTruthy()
    );
  });

  it('muestra "Spectrograms" en en', async () => {
    renderPage('en', en);
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'Spectrograms' })).toBeTruthy()
    );
  });
});

describe('SpectrogramsLivePage — columnas (mobile)', () => {
  // El selector de columnas es de la pestaña Tarjetas (transitoria en F3).
  beforeEach(() => {
    searchParamsMock.current = new URLSearchParams('tab=cards');
  });
  const stubPhone = (phone: boolean) =>
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: phone && q.includes('max-width'),
      media: q,
      addEventListener() {},
      removeEventListener() {},
    }));

  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.removeItem('geospectrum:spectrogram-grid-cols');
  });

  it('ofrece 1 columna y en un teléfono es el valor inicial', async () => {
    stubPhone(true);
    renderPage('es-AR', es);
    const select = screen.getByRole('combobox', { name: 'Columnas' }) as HTMLSelectElement;
    expect(screen.getByRole('option', { name: '1 columna' })).toBeTruthy();
    await waitFor(() => expect(select.value).toBe('1'));
  });

  it('en pantallas anchas arranca en 3 y la elección se recuerda', async () => {
    stubPhone(false);
    renderPage('es-AR', es);
    const select = screen.getByRole('combobox', { name: 'Columnas' }) as HTMLSelectElement;
    expect(select.value).toBe('3');
    fireEvent.change(select, { target: { value: '2' } });
    expect(window.localStorage.getItem('geospectrum:spectrogram-grid-cols')).toBe('2');
    cleanup();
    stubPhone(true);
    renderPage('es-AR', es);
    await waitFor(() =>
      expect((screen.getByRole('combobox', { name: 'Columnas' }) as HTMLSelectElement).value).toBe('2'),
    );
  });
});
