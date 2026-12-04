/**
 * "Analizar este sismo": las estaciones EN VIVO más cercanas al epicentro y
 * el link a la ventana de señal alrededor del origen (−60 / +15 min).
 *
 * Lib pura: coordenadas de la tabla estática de station-distance (una
 * estación sin coordenada queda afuera — nunca una distancia inventada) y
 * nombres de las ciudades del catálogo.
 */

import { HIGH_RISK_SEISMIC_CITIES } from './seismic-cities';
import { haversineKm, STATION_COORDS } from './station-distance';
import type { Alert, SeismicEvent } from './types';

export const ANALYSIS_BEFORE_MS = 60 * 60_000;
export const ANALYSIS_AFTER_MS = 15 * 60_000;
export const NEAREST_STATIONS = 3;

export interface NearbyStation {
  channel: string;
  station: string;
  name: string;
  distanceKm: number;
  href: string;
}

const CITY_NAME_BY_ID = new Map(HIGH_RISK_SEISMIC_CITIES.map((c) => [c.id, c.name]));

/** Link a la página de la estación con la ventana absoluta del evento. */
export function stationAnalysisHref(channel: string, event: SeismicEvent): string {
  const origin = Date.parse(event.hora_utc);
  const params = new URLSearchParams({
    start: new Date(origin - ANALYSIS_BEFORE_MS).toISOString(),
    end: new Date(origin + ANALYSIS_AFTER_MS).toISOString(),
  });
  return `/stations/${encodeURIComponent(channel)}?${params}`;
}

export function nearestLiveStations(
  event: SeismicEvent,
  liveChannels: { city_id: string; channel: string }[],
  limit = NEAREST_STATIONS,
): NearbyStation[] {
  const seen = new Set<string>();
  const out: NearbyStation[] = [];
  for (const { city_id, channel } of liveChannels) {
    const station = channel.split('.')[1] ?? '';
    const coords = STATION_COORDS[station];
    if (!coords || seen.has(station)) continue;
    seen.add(station);
    out.push({
      channel,
      station,
      name: CITY_NAME_BY_ID.get(city_id) ?? city_id,
      distanceKm: Math.round(haversineKm(event.lat, event.lon, coords.lat, coords.lon)),
      href: stationAnalysisHref(channel, event),
    });
  }
  return out.sort((a, b) => a.distanceKm - b.distanceKm).slice(0, limit);
}

/**
 * El evento a analizar desde una alerta: el de mayor magnitud entre los
 * relacionados que el reporte trae, y cuántos más agrupa la alerta.
 */
export function pickAlertEvent(
  alert: Alert,
  events: SeismicEvent[],
): { event: SeismicEvent; others: number } | null {
  const ids = new Set(alert.eventos_relacionados);
  const related = events.filter((e) => ids.has(e.id));
  if (related.length === 0) return null;
  const event = related.reduce((best, e) => (e.mag > best.mag ? e : best));
  return { event, others: alert.eventos_relacionados.length - 1 };
}
