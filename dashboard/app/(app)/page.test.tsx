/**
 * `/` a 360 px (F4: 4.1, 4.5 y D23). jsdom no hace layout: se afirman las
 * clases que cada contenedor DECLARA y la lógica de "activar una fila muestra
 * el mapa". El mapa y la tabla se mockean: acá importa el layout de la página.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import es from '@/messages/es.json';

const report = {
  kpis: {
    total_eventos: 3,
    tasa_eventos_por_hora: 0.5,
    magnitud_max: 4.2,
    magnitud_promedio_ponderada_por_energia: 3.1,
    profundidad_media_M_ge_4: 35,
    eventos_sentidos: 1,
    porcentaje_eventos_sentidos: 0.33,
  },
  eventos: [],
  timestamp_utc_generacion: '2026-12-07T12:00:00Z',
  data_source_errors: [],
  region_monitorizada: null,
};

let reportLoading = false;
vi.mock('swr', () => ({
  default: (key: string) =>
    key === '/report'
      ? reportLoading
        ? { data: undefined, error: undefined, isLoading: true, mutate: () => Promise.resolve() }
        : { data: report, error: undefined, isLoading: false, mutate: () => Promise.resolve() }
      : { data: null, mutate: () => Promise.resolve() },
}));
vi.mock('@/hooks/use-live-events', () => ({
  useLiveEvents: () => ({ status: 'live', isLive: true }),
}));
vi.mock('@/lib/use-area-refresh', () => ({ useAreaRefresh: () => false }));
vi.mock('@/components/AdvancedSeismicMap', () => ({
  AdvancedSeismicMap: ({ className }: { className?: string }) => (
    <div data-testid="map" className={className} />
  ),
}));
vi.mock('@/components/EventsTable', () => ({
  EventsTable: ({ onRowClick }: { onRowClick?: (id: string) => void }) => (
    <button type="button" onClick={() => onRowClick?.('evt-123')}>
      fila evt-123
    </button>
  ),
}));

import DashboardPage from './page';

const scrollIntoView = vi.fn();

function renderPage() {
  render(
    <NextIntlClientProvider locale="es-AR" messages={es} now={new Date('2026-12-07T12:05:00Z')}>
      <DashboardPage />
    </NextIntlClientProvider>,
  );
}

function stubViewport(maxWidthMatches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: maxWidthMatches,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

beforeEach(() => {
  scrollIntoView.mockClear();
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('/ — mapa y eventos apilados debajo de lg (4.1, D23)', () => {
  it('el contenedor apila en columna y pasa a fila desde lg', () => {
    renderPage();
    const row = screen.getByTestId('map-events-row');
    expect(row).toHaveClass('flex-col', 'lg:flex-row');
  });

  it('el mapa usa dvh, no 100vh', () => {
    renderPage();
    const map = screen.getByTestId('map');
    expect(map).toHaveClass('h-[60dvh]', 'lg:h-[calc(100dvh-20rem)]');
    expect(map.className).not.toMatch(/100vh/);
  });

  it('el toggle "Ocultar panel" solo existe desde lg y mide 44 con puntero táctil', () => {
    renderPage();
    const toggle = screen.getByRole('button', { name: es.dashboard.hideEventsPanel });
    expect(toggle.parentElement).toHaveClass('hidden', 'lg:flex');
    expect(toggle).toHaveClass('pointer-coarse:size-11');
  });

  it('debajo de lg el panel de eventos se fuerza visible y a todo el ancho', () => {
    renderPage();
    const panel = screen.getByTestId('events-panel');
    expect(panel).toHaveClass('w-full', 'lg:max-w-sm', 'max-lg:w-full', 'max-lg:max-w-none');
    expect(panel.firstElementChild).toHaveClass('max-lg:translate-x-0', 'max-lg:opacity-100');
  });

  it('el título del mapa y el conteo pueden partirse en dos líneas', () => {
    renderPage();
    const heading = screen.getByRole('heading', { name: es.dashboard.mapTitle });
    expect(heading.parentElement).toHaveClass('flex-wrap');
  });
});

describe('/ — activar una fila muestra el mapa (4.5)', () => {
  it('debajo de lg, activar una fila desplaza hasta el mapa', () => {
    stubViewport(true);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'fila evt-123' }));
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(screen.getByTestId('map').parentElement);
  });

  it('en escritorio (lado a lado) no desplaza nada', () => {
    stubViewport(false);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'fila evt-123' }));
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

describe('/ — carga progresiva: no espera a /report para pintar', () => {
  afterEach(() => {
    reportLoading = false;
  });

  it('mientras /report carga, el título y el mapa ya están y KPIs/tabla muestran su skeleton', () => {
    reportLoading = true;
    stubViewport(true);
    renderPage();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getByTestId('map')).toBeInTheDocument();
    expect(screen.getAllByTestId('kpi-skeleton')).toHaveLength(4);
    expect(screen.getAllByTestId('events-skeleton').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'fila evt-123' })).not.toBeInTheDocument();
  });

  it('cuando llega /report, los skeletons desaparecen', () => {
    stubViewport(true);
    renderPage();
    expect(screen.queryByTestId('kpi-skeleton')).not.toBeInTheDocument();
    expect(screen.queryByTestId('events-skeleton')).not.toBeInTheDocument();
  });
});
