/**
 * Archivo de muro exportable (`geospectrum.wall` v1). Lib pura: serializar
 * para descargar y parsear lo que sube el usuario. El parseo es solo un
 * filtro temprano con mensajes legibles; la autoridad es el servidor
 * (`POST /walls/import`), que revalida todo.
 */

import type { WallLayout } from './types';
import { stripGroupKeys } from './wall-editor';

export const WALL_FILE_FORMAT = 'geospectrum.wall';
export const WALL_FILE_VERSION = 1;
// Mismo tope que el servidor (MAX_WALL_IMPORT_BYTES)
export const MAX_WALL_FILE_BYTES = 64 * 1024;

export interface WallFileV1 {
  format: typeof WALL_FILE_FORMAT;
  version: typeof WALL_FILE_VERSION;
  name: string;
  layout: WallLayout;
}

export type ParseFailure = 'tooLarge' | 'notJson' | 'badFormat' | 'badVersion' | 'badShape';
export type ParseResult = { ok: true; file: WallFileV1 } | { ok: false; reason: ParseFailure };

/** Solo nombre y layout: ni ids, ni timestamps, ni datos del usuario. */
export function serializeWall(wall: { name: string; layout: WallLayout }): string {
  const file: WallFileV1 = {
    format: WALL_FILE_FORMAT,
    version: WALL_FILE_VERSION,
    name: wall.name,
    layout: stripGroupKeys(wall.layout),
  };
  return JSON.stringify(file, null, 2);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function isLayout(value: unknown): value is WallLayout {
  if (!isObject(value) || typeof value.showMetrics !== 'boolean' || !Array.isArray(value.columns)) return false;
  return value.columns.every(
    (column) =>
      isObject(column) &&
      Array.isArray(column.groups) &&
      column.groups.every(
        (group) =>
          isObject(group) &&
          typeof group.title === 'string' &&
          Array.isArray(group.channels) &&
          group.channels.every(
            (strip) => isObject(strip) && typeof strip.channel === 'string' && typeof strip.label === 'string'
          )
      )
  );
}

export function parseWallFile(text: string): ParseResult {
  if (new TextEncoder().encode(text).length > MAX_WALL_FILE_BYTES) return { ok: false, reason: 'tooLarge' };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'notJson' };
  }
  if (!isObject(data) || data.format !== WALL_FILE_FORMAT) return { ok: false, reason: 'badFormat' };
  if (data.version !== WALL_FILE_VERSION) return { ok: false, reason: 'badVersion' };
  const { name, layout } = data;
  if (typeof name !== 'string' || !name.trim() || name.length > 120 || !isLayout(layout)) {
    return { ok: false, reason: 'badShape' };
  }
  return {
    ok: true,
    file: { format: WALL_FILE_FORMAT, version: WALL_FILE_VERSION, name, layout: stripGroupKeys(layout) },
  };
}
