/**
 * La campanita con estado de leídas: el badge cuenta lo NO LEÍDO, marcar
 * una o todas limpia el contador, y el estado persiste en localStorage.
 *
 * El dropdown de Radix se abre por TECLADO (Enter): en jsdom los pointer
 * events de Radix son poco confiables y el teclado es el camino estable.
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { SWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';

import es from '@/messages/es.json';
import {
  READ_ALERTS_STORAGE_KEY,
  alertFingerprint,
  loadReadFingerprints,
} from '@/lib/alert-read-state';
import { reportFetcher } from '@/lib/api';
import { NotificationBell } from './NotificationBell';

vi.mock('@/lib/api', () => ({
  reportFetcher: vi.fn(),
  seismicAPI: { getLiveChannels: vi.fn().mockResolvedValue([{ city_id: 'lima', channel: 'II.NNA.00.BHZ' }]) },
}));

const SWARM = {
  tipo: 'enjambre' as const,
  descripcion: '3 eventos M>=3 en <=15min y <=20km',
  eventos_relacionados: ['emsc_a', 'emsc_b'],
};

const FELT = {
  tipo: 'actividad_sentida' as const,
  descripcion: 'Evento sentido cerca de Lima',
  eventos_relacionados: ['usgs_x'],
};

function arrange(alertas: unknown[] = [SWARM, FELT]) {
  vi.mocked(reportFetcher).mockResolvedValue({ alertas } as never);
}

function renderBell() {
  return render(
    <NextIntlClientProvider locale="es-AR" messages={es} timeZone="UTC">
      {/* Cache de SWR NUEVO por test: sin esto, el /report de un test se
          filtra al siguiente y los asertos mienten. */}
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <NotificationBell />
      </SWRConfig>
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.mocked(reportFetcher).mockReset();
});

describe('NotificationBell — leídas', () => {
  it('el badge cuenta las alertas sin leer, no todas las activas', async () => {
    localStorage.setItem(
      READ_ALERTS_STORAGE_KEY,
      JSON.stringify([alertFingerprint(SWARM)]),
    );
    arrange();
    renderBell();

    // 2 activas, 1 leída ⇒ el badge dice 1.
    await waitFor(() =>
      expect(screen.getByLabelText('Alertas sin leer: 1')).toBeTruthy(),
    );
  });

  it('con todas leídas la campanita queda limpia (sin badge)', async () => {
    localStorage.setItem(
      READ_ALERTS_STORAGE_KEY,
      JSON.stringify([alertFingerprint(SWARM), alertFingerprint(FELT)]),
    );
    arrange();
    renderBell();

    await waitFor(() =>
      expect(screen.getByLabelText('Alertas sin leer: 0')).toBeTruthy(),
    );
    // Sin no-leídas el badge numérico no se renderiza.
    expect(screen.queryByText('0')).toBeNull();
  });

  it('marcar UNA como leída baja el contador y persiste en localStorage', async () => {
    arrange();
    renderBell();
    const trigger = await screen.findByLabelText('Alertas sin leer: 2');
    fireEvent.click(trigger);

    const [firstMark] = await screen.findAllByLabelText('Marcar como leída');
    fireEvent.click(firstMark);

    await waitFor(() =>
      expect(screen.getByLabelText('Alertas sin leer: 1')).toBeTruthy(),
    );
    expect(loadReadFingerprints().size).toBe(1);
  });

  it('«Marcar todas» limpia el badge y guarda todas las huellas', async () => {
    arrange();
    renderBell();
    const trigger = await screen.findByLabelText('Alertas sin leer: 2');
    fireEvent.click(trigger);

    fireEvent.click(await screen.findByText('Marcar todas'));

    await waitFor(() =>
      expect(screen.getByLabelText('Alertas sin leer: 0')).toBeTruthy(),
    );
    expect(loadReadFingerprints()).toEqual(
      new Set([alertFingerprint(SWARM), alertFingerprint(FELT)]),
    );
  });

  it('una alerta leída se atenúa pero SIGUE en la lista: activa es activa', async () => {
    localStorage.setItem(
      READ_ALERTS_STORAGE_KEY,
      JSON.stringify([alertFingerprint(SWARM)]),
    );
    arrange();
    renderBell();
    const trigger = await screen.findByLabelText('Alertas sin leer: 1');
    fireEvent.click(trigger);

    // La leída no desaparece: el backend la sigue reportando activa.
    const row = (await screen.findByText(SWARM.descripcion)).closest('[data-read]');
    expect(row).not.toBeNull();
  });

  // Tocar la alerta abre el análisis del sismo de MAYOR magnitud que agrupa.
  it('tocar una alerta abre la hoja de análisis con la estación más cercana', async () => {
    const evento = (id: string, mag: number) => ({
      id, mag, hora_utc: '2026-12-01T12:00:00Z', lat: -12, lon: -77, prof_km: 30,
      fuentes: ['USGS'], mag_tipo: 'mw', lugar: `Sismo ${id}`, sentido: false, revisado: true,
    });
    vi.mocked(reportFetcher).mockResolvedValue({
      alertas: [SWARM],
      eventos: [evento('emsc_a', 4), evento('emsc_b', 5.5)],
    } as never);
    renderBell();
    fireEvent.click(await screen.findByLabelText('Alertas sin leer: 1'));
    fireEvent.click(await screen.findByRole('button', { name: /3 eventos M>=3/ }));

    expect(await screen.findByText('Sismo emsc_b')).toBeTruthy();
    expect(await screen.findByRole('link', { name: /NNA/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver en el globo' }).getAttribute('href')).toBe('/globe?event=emsc_b');
    expect(loadReadFingerprints().size).toBe(1);
  });

  it('una alerta cuyos sismos no vienen en el reporte no se puede abrir', async () => {
    arrange([FELT]);
    renderBell();
    fireEvent.click(await screen.findByLabelText('Alertas sin leer: 1'));
    const row = await screen.findByRole('button', { name: /Evento sentido cerca de Lima/ });
    expect((row as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('NotificationBell — target táctil (F1 de app-mobile-first)', () => {
  it('la campanita mide 44 × 44 px con puntero táctil', async () => {
    arrange([]);
    renderBell();
    const trigger = await waitFor(() => screen.getByLabelText('Alertas sin leer: 0'));
    expect(trigger).toHaveClass('pointer-coarse:size-11', 'inline-flex', 'items-center', 'justify-center');
  });
});

describe('NotificationBell — panel lateral', () => {
  it('la campana abre un panel lateral derecho, no un menú flotante', async () => {
    renderBell();
    fireEvent.click(await screen.findByLabelText(/Alertas sin leer/));
    const panel = await screen.findByRole('dialog');
    expect(panel).toHaveAttribute('data-side', 'right');
  });
});
