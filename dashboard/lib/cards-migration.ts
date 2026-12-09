/**
 * Migración Tarjetas → muro "Mis estaciones" (F4). Puro: lo usa WallView.
 * Se migran SOLO las tarjetas con canal vivo; lo demás se reporta con motivo.
 * La clave de tarjetas se LEE y nunca se escribe ni se borra (rollback de F3+F4).
 */

import { HIGH_RISK_SEISMIC_CITIES, type SeismicCity } from './seismic-cities';
import type { WallColumn, WallLayout } from './types';
import { MAX_WALL_CHANNELS, MAX_WALL_COLUMNS, MAX_WALL_TEXT_LEN } from './wall-editor';

export const CARDS_STORAGE_KEY = 'spectrograms.selectedCities.v1';
export const CARDS_MIGRATED_KEY = 'spectrograms.cardsMigrated.v1';
export const MIGRATION_MAX_ATTEMPTS = 5;

const STRIPS_PER_COLUMN = 20;
// 20 × 8 = 160 > 120: el tope efectivo es MAX_WALL_CHANNELS.
const MAX_MIGRATED = Math.min(MAX_WALL_CHANNELS, STRIPS_PER_COLUMN * MAX_WALL_COLUMNS);

export type SkipReason = 'noLiveChannel' | 'customPlace' | 'duplicateChannel' | 'overLimit';

export interface CardsMigrationPlan {
  layout: WallLayout;
  migrated: SeismicCity[];
  skipped: { city: SeismicCity; reason: SkipReason }[];
}

/** JSON roto, ausente o con forma inesperada → []; entradas sin id/nombre se ignoran. */
export function parseStoredCities(raw: string | null): SeismicCity[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SeismicCity =>
        typeof item === 'object' && item !== null && typeof item.id === 'string' && typeof item.name === 'string'
    );
  } catch {
    return [];
  }
}

/** La página vieja guardaba las 12 ciudades por defecto en cada visita: eso no es una elección del usuario. */
export function isDefaultSelection(cities: SeismicCity[]): boolean {
  const defaults = HIGH_RISK_SEISMIC_CITIES.slice(0, 12);
  return cities.length === defaults.length && cities.every((c, i) => c.id === defaults[i].id);
}

export function planCardsMigration(cities: SeismicCity[], liveByCity: Map<string, string>): CardsMigrationPlan {
  const migrated: SeismicCity[] = [];
  const skipped: CardsMigrationPlan['skipped'] = [];
  const columns: WallColumn[] = [];
  const seen = new Set<string>();

  for (const city of cities) {
    // Mismo prefijo que createCustomLocation (lugar geocodificado libre).
    if (city.id.startsWith('custom-')) {
      skipped.push({ city, reason: 'customPlace' });
      continue;
    }
    const channel = liveByCity.get(city.id);
    if (!channel) {
      skipped.push({ city, reason: 'noLiveChannel' });
      continue;
    }
    if (seen.has(channel)) {
      skipped.push({ city, reason: 'duplicateChannel' });
      continue;
    }
    if (migrated.length >= MAX_MIGRATED) {
      skipped.push({ city, reason: 'overLimit' });
      continue;
    }
    seen.add(channel);
    if (migrated.length % STRIPS_PER_COLUMN === 0) columns.push({ groups: [] });
    migrated.push(city);
    const name = city.name.slice(0, MAX_WALL_TEXT_LEN);
    columns[columns.length - 1].groups.push({ title: name, channels: [{ channel, label: name }] });
  }

  return { layout: { columns, showMetrics: false }, migrated, skipped };
}

/** Intento 1 → "Mis estaciones"; 2 → "Mis estaciones (2)"… (ante 409 de nombre tomado). */
export function migrationWallName(base: string, attempt: number): string {
  return attempt <= 1 ? base : `${base} (${attempt})`;
}
