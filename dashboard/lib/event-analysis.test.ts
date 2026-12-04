import { describe, expect, it } from 'vitest';

import { nearestLiveStations, pickAlertEvent, stationAnalysisHref } from './event-analysis';
import type { SeismicEvent } from './types';

const event = (over: Partial<SeismicEvent> = {}): SeismicEvent => ({
  id: 'e1',
  fuentes: ['USGS'],
  hora_utc: '2026-12-01T12:00:00.000Z',
  lat: -12.0,
  lon: -77.0, // frente a Lima
  prof_km: 30,
  mag: 5,
  mag_tipo: 'mw',
  lugar: 'Lima',
  sentido: false,
  revisado: true,
  ...over,
});

describe('stationAnalysisHref', () => {
  it('abre la ventana de 60 min antes a 15 min después del origen', () => {
    const url = new URL(stationAnalysisHref('II.NNA.00.BHZ', event()), 'https://x');
    expect(url.pathname).toBe('/stations/II.NNA.00.BHZ');
    expect(url.searchParams.get('start')).toBe('2026-12-01T11:00:00.000Z');
    expect(url.searchParams.get('end')).toBe('2026-12-01T12:15:00.000Z');
  });
});

describe('nearestLiveStations', () => {
  const live = [
    { city_id: 'lima', channel: 'XX.ZZZZ..HHZ' }, // sin coordenada en la tabla: estaría a 0 km si se colara
    { city_id: 'santiago', channel: 'C1.MT14..HHZ' },
    { city_id: 'lima', channel: 'II.NNA.00.BHZ' },
    { city_id: 'quito', channel: 'EC.ANTS..HHZ' },
    { city_id: 'bogota', channel: 'CM.RUS..HHZ' },
  ];

  it('ordena por distancia, corta en 3 y descarta estaciones sin coordenada', () => {
    const got = nearestLiveStations(event(), live);
    expect(got.map((s) => s.station)).toEqual(['NNA', 'ANTS', 'RUS']);
    expect(got[0].distanceKm).toBeLessThan(30);
    expect(got.some((s) => s.station === 'ZZZZ')).toBe(false);
  });

  it('sin canales en vivo devuelve vacío', () => {
    expect(nearestLiveStations(event(), [])).toEqual([]);
  });
});

describe('pickAlertEvent', () => {
  it('elige el de mayor magnitud y cuenta los demás', () => {
    const events = [event({ id: 'a', mag: 4 }), event({ id: 'b', mag: 6 }), event({ id: 'c', mag: 5 })];
    const got = pickAlertEvent(
      { tipo: 'enjambre', descripcion: '', eventos_relacionados: ['a', 'b', 'c'] },
      events,
    );
    expect(got?.event.id).toBe('b');
    expect(got?.others).toBe(2);
  });

  it('null si el reporte no trae ninguno de los relacionados', () => {
    expect(
      pickAlertEvent({ tipo: 'enjambre', descripcion: '', eventos_relacionados: ['z'] }, [event()]),
    ).toBeNull();
  });
});
