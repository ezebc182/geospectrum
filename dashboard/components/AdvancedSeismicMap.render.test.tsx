/**
 * Render de eventos del mapa principal (fix mobile, 2026-12).
 *
 * Mismo enfoque que map-locale-popups.test.tsx: Leaflet REAL con un renderer
 * inerte (jsdom no tiene SVG ni canvas 2D) y spies sobre el prototype.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import L from 'leaflet';

import es from '@/messages/es.json';
import { formats } from '@/i18n/request';
import { AdvancedSeismicMap, BASE_LAYER_STORAGE_KEY } from './AdvancedSeismicMap';
import type { SeismicEvent } from '@/lib/types';

const bound: { html: string; options: L.PopupOptions | undefined }[] = [];
const preferCanvasSeen: unknown[] = [];

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  bound.length = 0;
  preferCanvasSeen.length = 0;
  vi.spyOn(
    L.Map.prototype as unknown as { getRenderer: () => unknown },
    'getRenderer',
  ).mockImplementation(function (this: L.Map) {
    preferCanvasSeen.push(this.options.preferCanvas);
    return {
      options: { tolerance: 0, padding: 0 },
      _bounds: new L.Bounds(L.point(-1e7, -1e7), L.point(1e7, 1e7)),
      _initPath() {},
      _addPath() {},
      _removePath() {},
      _updatePath() {},
      _updateCircle() {},
      _updatePoly() {},
      _setPath() {},
      _bringToFront() {},
      _bringToBack() {},
      on() {},
      off() {},
    };
  });
  vi.spyOn(L.Layer.prototype, 'bindPopup').mockImplementation(function (
    this: L.Layer,
    html: unknown,
    options?: L.PopupOptions,
  ) {
    bound.push({ html: String(html), options });
    return this;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const REGION = { minlat: -35, maxlat: -30, minlon: -72, maxlon: -68 };

function evento(id: string): SeismicEvent {
  return {
    id,
    fuentes: ['USGS'],
    hora_utc: '2026-08-01T12:00:00Z',
    lat: -33.4,
    lon: -70.6,
    prof_km: 35,
    mag: 4.2,
    mag_tipo: 'mb',
    lugar: 'Santiago, Chile',
    sentido: false,
    revisado: true,
  };
}

function renderMap(eventos: SeismicEvent[]) {
  return render(
    <NextIntlClientProvider locale="es-AR" messages={es} formats={formats} timeZone="UTC">
      <AdvancedSeismicMap eventos={eventos} region={REGION} />
    </NextIntlClientProvider>,
  );
}

const eventPopups = () => bound.filter((b) => b.html.includes('Profundidad'));

describe('AdvancedSeismicMap — render de eventos', () => {
  it('dibuja los eventos que ya estaban al montar, sin esperar a otra actualización', async () => {
    // En `/` el reporte llega ANTES de que el import dinámico de Leaflet cree
    // el mapa: si el efecto de eventos no se re-ejecuta al existir el mapa,
    // los sismos no aparecen hasta el próximo evento en vivo o el polling.
    renderMap([evento('a'), evento('b'), evento('c')]);
    await waitFor(() => {
      expect(eventPopups()).toHaveLength(3);
    });
  });

  it('crea el mapa con preferCanvas (un canvas en vez de un <path> SVG por marcador)', async () => {
    renderMap([evento('a')]);
    await waitFor(() => {
      expect(eventPopups()).toHaveLength(1);
    });
    expect(preferCanvasSeen.length).toBeGreaterThan(0);
    expect(preferCanvasSeen.every((v) => v === true)).toBe(true);
  });

  it('los popups se reacomodan lejos de "Capas" (arriba) y de la leyenda (abajo)', async () => {
    renderMap([evento('a')]);
    await waitFor(() => {
      expect(eventPopups()).toHaveLength(1);
    });
    for (const { options } of bound) {
      expect(options?.autoPanPaddingTopLeft).toEqual([16, 72]);
      expect(options?.autoPanPaddingBottomRight).toEqual([16, 72]);
    }
  });
});

describe('capa base: la elección persiste', () => {
  it('elegir una capa la guarda y al volver a montar el mapa sigue elegida', async () => {
    localStorage.removeItem(BASE_LAYER_STORAGE_KEY);
    const { container } = renderMap([]);
    await waitFor(() => expect(container.querySelector('.leaflet-container')).not.toBeNull());
    fireEvent.click(screen.getByTitle(es.map.layersButton));
    const radios = screen.getAllByRole('radio') as HTMLInputElement[];
    const target = radios.find((r) => !r.checked)!;
    fireEvent.click(target);
    expect(localStorage.getItem(BASE_LAYER_STORAGE_KEY)).not.toBeNull();
    const chosenIndex = radios.indexOf(target);

    cleanup();
    renderMap([]);
    fireEvent.click(screen.getByTitle(es.map.layersButton));
    await waitFor(() =>
      expect((screen.getAllByRole('radio') as HTMLInputElement[])[chosenIndex].checked).toBe(true),
    );
    localStorage.removeItem(BASE_LAYER_STORAGE_KEY);
  });
});
