/**
 * Migración Tarjetas → "Mis estaciones" (F4): el plan es puro. Lo que no se
 * migra se REPORTA con motivo, nunca se descarta en silencio.
 */
import { describe, expect, it } from 'vitest';
import type { SeismicCity } from './seismic-cities';
import { createCustomLocation } from './seismic-cities';
import { MAX_WALL_CHANNELS, MAX_WALL_COLUMNS, MAX_WALL_TEXT_LEN } from './wall-editor';
import { migrationWallName, parseStoredCities, planCardsMigration } from './cards-migration';

const city = (id: string, name = id): SeismicCity => ({
  id,
  name,
  country: 'X',
  lat: 0,
  lon: 0,
  population: 0,
  riskLevel: 'high',
});

describe('planCardsMigration', () => {
  it('un grupo por ciudad con canal vivo; sin canal y lugar libre quedan reportados', () => {
    const custom = createCustomLocation({ name: 'Mi casa', lat: -32.9, lon: -68.8 });
    const cities = [city('santiago', 'Santiago'), city('tokyo', 'Tokio'), city('lima', 'Lima'), city('nada'), custom];
    const live = new Map([
      ['santiago', 'C1.MT05.00.HHZ'],
      ['tokyo', 'IU.MAJO.00.BHZ'],
      ['lima', 'IU.NNA.00.BHZ'],
    ]);
    const plan = planCardsMigration(cities, live);

    expect(plan.migrated.map((c) => c.id)).toEqual(['santiago', 'tokyo', 'lima']);
    expect(plan.layout.columns).toHaveLength(1);
    expect(plan.layout.columns[0].groups).toEqual([
      { title: 'Santiago', channels: [{ channel: 'C1.MT05.00.HHZ', label: 'Santiago' }] },
      { title: 'Tokio', channels: [{ channel: 'IU.MAJO.00.BHZ', label: 'Tokio' }] },
      { title: 'Lima', channels: [{ channel: 'IU.NNA.00.BHZ', label: 'Lima' }] },
    ]);
    expect(plan.skipped).toEqual([
      { city: cities[3], reason: 'noLiveChannel' },
      { city: custom, reason: 'customPlace' },
    ]);
  });

  it('dos ciudades con el mismo canal: la segunda se reporta como duplicada', () => {
    const cities = [city('a'), city('b')];
    const plan = planCardsMigration(cities, new Map([['a', 'C1.X.00.HHZ'], ['b', 'C1.X.00.HHZ']]));
    expect(plan.migrated).toEqual([cities[0]]);
    expect(plan.skipped).toEqual([{ city: cities[1], reason: 'duplicateChannel' }]);
  });

  it('nombres > 40 caracteres se recortan para que el backend no responda 422', () => {
    const long = 'N'.repeat(60);
    const plan = planCardsMigration([city('a', long)], new Map([['a', 'C1.X.00.HHZ']]));
    const group = plan.layout.columns[0].groups[0];
    expect(group.title).toHaveLength(MAX_WALL_TEXT_LEN);
    expect(group.channels[0].label).toHaveLength(MAX_WALL_TEXT_LEN);
  });

  it('empaqueta de a 20 tiras por columna y corta en 120 reportando el resto', () => {
    const cities = Array.from({ length: 130 }, (_, i) => city(`c${i}`));
    const live = new Map(cities.map((c, i) => [c.id, `C1.S${i}.00.HHZ`]));
    const plan = planCardsMigration(cities, live);

    expect(plan.migrated).toHaveLength(MAX_WALL_CHANNELS);
    expect(plan.layout.columns.length).toBeLessThanOrEqual(MAX_WALL_COLUMNS);
    expect(plan.layout.columns.every((col) => col.groups.length <= 20)).toBe(true);
    expect(plan.skipped).toHaveLength(10);
    expect(plan.skipped.every((s) => s.reason === 'overLimit')).toBe(true);
  });

  it('sin nada migrable devuelve un layout sin columnas', () => {
    const plan = planCardsMigration([city('nada')], new Map());
    expect(plan.migrated).toEqual([]);
    expect(plan.layout.columns).toEqual([]);
  });
});

describe('parseStoredCities', () => {
  it('JSON roto, no-array o ausente → [] (sin tirar)', () => {
    expect(parseStoredCities(null)).toEqual([]);
    expect(parseStoredCities('{roto')).toEqual([]);
    expect(parseStoredCities('{"a":1}')).toEqual([]);
  });

  it('descarta entradas sin id/nombre de texto y conserva las válidas', () => {
    const raw = JSON.stringify([city('ok', 'Ok'), null, { id: 3 }, 'x']);
    expect(parseStoredCities(raw).map((c) => c.id)).toEqual(['ok']);
  });
});

describe('migrationWallName', () => {
  it('primer intento sin sufijo; los siguientes (2), (3)…', () => {
    expect(migrationWallName('Mis estaciones', 1)).toBe('Mis estaciones');
    expect(migrationWallName('Mis estaciones', 2)).toBe('Mis estaciones (2)');
    expect(migrationWallName('Mis estaciones', 5)).toBe('Mis estaciones (5)');
  });
});
