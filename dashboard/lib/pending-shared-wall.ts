/**
 * Vuelta al enlace compartido después del login (F8, decisión 8.1).
 *
 * El token viaja en el FRAGMENTO (`/spectrograms/shared#<token>`), que el
 * servidor nunca ve: el middleware no puede ponerlo en la URL de login. El
 * navegador sí arrastra el fragmento en el redirect (RFC 9110 §10.2.2), así
 * que /login lo recibe como `?resume=shared-wall#<token>` y lo guarda acá en
 * sessionStorage (de la pestaña, se borra al consumirlo). Sobrevive al ida y
 * vuelta de Google OAuth porque es la misma pestaña y el mismo origen.
 */

export const RESUME_PARAM = 'resume';
export const RESUME_SHARED_WALL = 'shared-wall';
export const SHARED_WALL_PATH = '/spectrograms/shared';

const STORAGE_KEY = 'geospectrum.pendingSharedWall';
// Mismo formato que valida el backend: lo demás ni se guarda
const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;

/** Token del fragmento (`#<token>`) si tiene el formato válido; si no, null. */
export function tokenFromHash(hash: string): string | null {
  const token = hash.startsWith('#') ? hash.slice(1) : hash;
  return TOKEN_RE.test(token) ? token : null;
}

/** En /login: guarda el token si la URL viene del redirect del enlace. */
export function stashPendingSharedWall(search: URLSearchParams, hash: string): void {
  if (search.get(RESUME_PARAM) !== RESUME_SHARED_WALL) return;
  const token = tokenFromHash(hash);
  if (token) sessionStorage.setItem(STORAGE_KEY, token);
}

/** Tras el login: URL del enlace pendiente (y lo borra), o null si no hay. */
export function takePendingSharedWallUrl(): string | null {
  const token = sessionStorage.getItem(STORAGE_KEY);
  sessionStorage.removeItem(STORAGE_KEY);
  return token && TOKEN_RE.test(token) ? `${SHARED_WALL_PATH}#${token}` : null;
}
