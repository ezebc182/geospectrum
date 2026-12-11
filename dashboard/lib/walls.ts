/**
 * Cliente del CRUD de muros (/walls). Mismo molde que lib/areas.ts:
 * 401 => null (no hay sesión, no es un error); otros !ok => ApiStatusError
 * para que la UI distinga 409 (nombre duplicado) de fallas genéricas.
 * El backend responde {"detail": "..."} (HTTPException del router).
 */

import { ApiStatusError } from './auth';
import type { Wall, WallLayout, WallPayload, WallResponse } from './types';
import type { WallFileV1 } from './wall-file';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

async function request<T>(path: string, init?: RequestInit): Promise<T | null> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    cache: 'no-store',
    ...init,
  });
  if (response.status === 401) return null;
  if (!response.ok) {
    let detail = `API Error: ${response.status} ${response.statusText}`;
    try {
      const body = (await response.json()) as { detail?: unknown } | null;
      if (body?.detail) detail = String(body.detail);
    } catch {
      // body no-JSON: queda el mensaje genérico
    }
    throw new ApiStatusError(response.status, detail);
  }
  if (response.status === 204) return null;
  return response.json() as Promise<T>;
}

export async function listWalls(): Promise<Wall[] | null> {
  return request<Wall[]>('/walls');
}

/** Plantillas del sistema (Global + regiones), públicas: `GET /walls/templates`. */
export async function getWallTemplates(): Promise<WallResponse[] | null> {
  return request<WallResponse[]>('/walls/templates');
}

/** Canal que el servidor quitó al sanear un layout ajeno (plantilla o import). */
export interface RejectedChannel {
  channel: string;
  reason: 'notAllowed' | 'duplicate';
}

/** Crea un muro propio desde una plantilla; el layout lo arma el servidor (el
 * cliente solo manda el id). null = sin sesión. No se llama `use*`: no es un hook. */
export async function copyWallTemplate(
  templateId: string
): Promise<(Wall & { rejected: RejectedChannel[] }) | null> {
  return request(`/walls/templates/${encodeURIComponent(templateId)}/use`, { method: 'POST' });
}

/** Lo que `dry_run` devuelve: el muro saneado que se crearía, sin crearlo. */
export interface WallImportPreview {
  name: string;
  layout: WallLayout;
  rejected: RejectedChannel[];
}

/** `POST /walls/import`: con `dryRun` solo previsualiza; sin él crea SIEMPRE un
 * muro nuevo (nombre tomado → sufijo). null = sin sesión. */
export async function importWall(file: WallFileV1, opts: { dryRun: true }): Promise<WallImportPreview | null>;
export async function importWall(
  file: WallFileV1,
  opts: { dryRun: false }
): Promise<(Wall & { rejected: RejectedChannel[] }) | null>;
export async function importWall(file: WallFileV1, { dryRun }: { dryRun: boolean }) {
  return request(`/walls/import${dryRun ? '?dry_run=true' : ''}`, { method: 'POST', body: JSON.stringify(file) });
}

export async function createWall(payload: WallPayload): Promise<Wall | null> {
  return request<Wall>('/walls', { method: 'POST', body: JSON.stringify(payload) });
}

/** `init` permite pasar `keepalive` para el flush del autoguardado al salir. */
export async function updateWall(id: string, payload: WallPayload, init?: RequestInit): Promise<Wall | null> {
  return request<Wall>(`/walls/${id}`, { ...init, method: 'PUT', body: JSON.stringify(payload) });
}

/** Borra un muro. Devuelve `true` si el backend confirmó el borrado (204) y
 * `false` cuando la sesión venció (401): no se borró nada del lado del
 * servidor. No reusa `request` porque ese helper mapea TANTO el 401 como el
 * 204 a `null` — acá el caller necesita distinguir ambos casos para no
 * simular un éxito que nunca ocurrió. Otros !ok siguen tirando
 * ApiStatusError, igual que el resto del CRUD. */
export async function deleteWall(id: string): Promise<boolean> {
  const response = await fetch(`${API_BASE_URL}/walls/${id}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    cache: 'no-store',
  });
  if (response.status === 401) return false;
  if (!response.ok) {
    let detail = `API Error: ${response.status} ${response.statusText}`;
    try {
      const body = (await response.json()) as { detail?: unknown } | null;
      if (body?.detail) detail = String(body.detail);
    } catch {
      // body no-JSON: queda el mensaje genérico
    }
    throw new ApiStatusError(response.status, detail);
  }
  return true;
}

/** Activa el enlace compartido o lo ROTA si ya existía (el anterior deja de
 * servir). Único lugar donde viaja el token. null = sin sesión. */
export async function shareWall(id: string): Promise<{ token: string } | null> {
  return request<{ token: string }>(`/walls/${id}/share`, { method: 'POST' });
}

/** Revoca el enlace. `false` = sin sesión (no se revocó nada). */
export async function unshareWall(id: string): Promise<boolean> {
  const response = await fetch(`${API_BASE_URL}/walls/${id}/share`, {
    method: 'DELETE',
    credentials: 'include',
    cache: 'no-store',
  });
  if (response.status === 401) return false;
  if (!response.ok) throw new ApiStatusError(response.status, `API Error: ${response.status}`);
  return true;
}

/** Muro compartido: solo `{name, layout}`. 404 genérico y 429 llegan como
 * ApiStatusError para que la UI los distinga. null = sin sesión. */
export async function getSharedWall(token: string): Promise<{ name: string; layout: WallLayout } | null> {
  return request(`/walls/shared/${encodeURIComponent(token)}`);
}

/** URL de la página del enlace: el token va en el FRAGMENTO, que no viaja al
 * servidor (logs de Vercel) ni en `Referer` (decisión 8.1). */
export function sharedWallUrl(origin: string, token: string): string {
  return `${origin}/spectrograms/shared#${token}`;
}
