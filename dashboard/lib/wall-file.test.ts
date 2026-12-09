import { describe, expect, it } from 'vitest';
import type { WallLayout } from './types';
import { MAX_WALL_FILE_BYTES, parseWallFile, serializeWall } from './wall-file';

const LAYOUT: WallLayout = {
  columns: [
    { groups: [{ key: 'g1', title: 'ASIA', channels: [{ channel: 'IU.MAJO.00.BHZ', label: 'Tokyo' }] }] },
  ],
  showMetrics: true,
};

const valid = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({ format: 'geospectrum.wall', version: 1, name: 'Andes', layout: LAYOUT, ...overrides });

describe('serializeWall', () => {
  it('solo formato, versión, nombre y layout: sin ids, timestamps ni keys de grupo', () => {
    const text = serializeWall({ id: 'w1', name: 'Andes', layout: LAYOUT, created_at: 'x' } as never);
    const data = JSON.parse(text);
    expect(Object.keys(data).sort()).toEqual(['format', 'layout', 'name', 'version']);
    expect(data.layout.columns[0].groups[0]).toEqual({
      title: 'ASIA',
      channels: [{ channel: 'IU.MAJO.00.BHZ', label: 'Tokyo' }],
    });
  });

  it('ida y vuelta: parsear lo exportado devuelve el mismo muro', () => {
    const result = parseWallFile(serializeWall({ name: 'Andes', layout: LAYOUT }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.file.name).toBe('Andes');
    expect(result.file.layout.showMetrics).toBe(true);
    expect(result.file.layout.columns[0].groups[0]).toEqual({
      title: 'ASIA',
      channels: [{ channel: 'IU.MAJO.00.BHZ', label: 'Tokyo' }],
    });
  });
});

describe('parseWallFile', () => {
  it('quita las keys de grupo que trajera el archivo', () => {
    const result = parseWallFile(valid());
    expect(result.ok && result.file.layout.columns[0].groups[0]).not.toHaveProperty('key');
  });

  it.each([
    ['tooLarge', 'x'.repeat(MAX_WALL_FILE_BYTES + 1)],
    ['notJson', '{no es json'],
    ['badFormat', valid({ format: 'otro' })],
    ['badFormat', '[1, 2]'],
    ['badVersion', valid({ version: 2 })],
    ['badShape', valid({ name: '   ' })],
    ['badShape', valid({ name: 42 })],
    ['badShape', valid({ layout: { columns: 'x', showMetrics: false } })],
    ['badShape', valid({ layout: { ...LAYOUT, showMetrics: 'true' } })],
    ['badShape', valid({ layout: { columns: [{ groups: [{ title: 'A', channels: [{ channel: 1 }] }] }], showMetrics: false } })],
  ])('%s: %s', (reason, text) => {
    expect(parseWallFile(text)).toEqual({ ok: false, reason });
  });
});
