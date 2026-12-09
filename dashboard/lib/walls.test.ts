import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiStatusError } from './auth';
import {
  copyWallTemplate,
  createWall,
  deleteWall,
  getSharedWall,
  getWallTemplates,
  importWall,
  listWalls,
  shareWall,
  sharedWallUrl,
  unshareWall,
  updateWall,
} from './walls';

const LAYOUT = { columns: [{ groups: [] }], showMetrics: false };

function mockFetch(status: number, body: unknown = null) {
  const response = {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    json: () => Promise.resolve(body),
  } as Response;
  const spy = vi.fn((_input: string, _init?: RequestInit) => Promise.resolve(response));
  vi.stubGlobal('fetch', spy);
  return spy;
}

afterEach(() => vi.unstubAllGlobals());

describe('walls client', () => {
  it('manda credentials include y content-type JSON', async () => {
    const spy = mockFetch(200, []);
    await listWalls();
    const [, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(init.credentials).toBe('include');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('401 devuelve null (sin sesión no es un error)', async () => {
    mockFetch(401);
    expect(await listWalls()).toBeNull();
  });

  it('409 lanza ApiStatusError con el detail del backend', async () => {
    mockFetch(409, { detail: "Wall 'Uno' already exists" });
    const error = await createWall({ name: 'Uno', layout: LAYOUT }).catch((e) => e);
    expect(error).toBeInstanceOf(ApiStatusError);
    expect(error.status).toBe(409);
    expect(error.message).toContain('already exists');
  });

  it('delete con 204 resuelve true (borrado exitoso)', async () => {
    mockFetch(204);
    await expect(deleteWall('abc')).resolves.toBe(true);
  });

  it('delete con 401 resuelve false (sesión vencida, no borró nada)', async () => {
    mockFetch(401);
    await expect(deleteWall('abc')).resolves.toBe(false);
  });
});

describe('updateWall init', () => {
  it('mezcla init (keepalive) sin perder método, body ni credenciales', async () => {
    const spy = mockFetch(200, { id: 'w1' });
    await updateWall('w1', { name: 'A', layout: LAYOUT }, { keepalive: true });
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/walls\/w1$/);
    expect(init.keepalive).toBe(true);
    expect(init.method).toBe('PUT');
    expect(init.credentials).toBe('include');
    expect(JSON.parse(init.body as string)).toEqual({ name: 'A', layout: LAYOUT });
  });

  it('sin init no manda keepalive (comportamiento por defecto intacto)', async () => {
    const spy = mockFetch(200, { id: 'w1' });
    await updateWall('w1', { name: 'A', layout: LAYOUT });
    const [, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(init.keepalive).toBeUndefined();
    expect(init.method).toBe('PUT');
  });
});

describe('plantillas', () => {
  it('getWallTemplates pide GET /walls/templates', async () => {
    const spy = mockFetch(200, [{ id: 'global', name: 'Global', layout: LAYOUT }]);
    expect(await getWallTemplates()).toHaveLength(1);
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/walls\/templates$/);
    expect(init.method).toBeUndefined();
  });

  it('copyWallTemplate hace POST al id SIN mandar layout (lo arma el servidor)', async () => {
    const spy = mockFetch(201, { id: 'w9', name: 'Sud', layout: LAYOUT, rejected: [] });
    const created = await copyWallTemplate('region-sudamerica');
    expect(created?.id).toBe('w9');
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/walls\/templates\/region-sudamerica\/use$/);
    expect(init.method).toBe('POST');
    expect(init.body).toBeUndefined();
  });

  it('copyWallTemplate sin sesión devuelve null; 404 lanza', async () => {
    mockFetch(401);
    expect(await copyWallTemplate('global')).toBeNull();
    mockFetch(404, { detail: 'Template x not found' });
    await expect(copyWallTemplate('x')).rejects.toBeInstanceOf(ApiStatusError);
  });

  it('importWall: dryRun va con ?dry_run=true y manda el archivo tal cual', async () => {
    const file = { format: 'geospectrum.wall', version: 1, name: 'Andes', layout: LAYOUT } as const;
    const spy = mockFetch(200, { name: 'Andes', layout: LAYOUT, rejected: [] });
    expect((await importWall(file, { dryRun: true }))?.rejected).toEqual([]);
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/walls\/import\?dry_run=true$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual(file);

    const spyCreate = mockFetch(201, { id: 'w9', name: 'Andes', layout: LAYOUT, rejected: [] });
    expect((await importWall(file, { dryRun: false }))?.id).toBe('w9');
    expect(spyCreate.mock.calls[0][0]).toMatch(/\/walls\/import$/);
  });

  it('importWall sin sesión devuelve null; 422 lanza con el detail', async () => {
    const file = { format: 'geospectrum.wall', version: 1, name: 'A', layout: LAYOUT } as const;
    mockFetch(401);
    expect(await importWall(file, { dryRun: true })).toBeNull();
    mockFetch(422, { detail: 'archivo inválido en version' });
    await expect(importWall(file, { dryRun: true })).rejects.toThrow('archivo inválido en version');
  });

  describe('enlace compartido', () => {
    it('shareWall hace POST /walls/{id}/share y devuelve el token', async () => {
      const spy = mockFetch(200, { token: 'T'.repeat(22) });
      expect(await shareWall('w1')).toEqual({ token: 'T'.repeat(22) });
      const [url, init] = spy.mock.calls[0] as [string, RequestInit];
      expect(url).toMatch(/\/walls\/w1\/share$/);
      expect(init.method).toBe('POST');
    });

    it('unshareWall: 204 → true, 401 → false, 404 → ApiStatusError', async () => {
      const spy = mockFetch(204);
      await expect(unshareWall('w1')).resolves.toBe(true);
      expect((spy.mock.calls[0] as [string, RequestInit])[1].method).toBe('DELETE');
      mockFetch(401);
      await expect(unshareWall('w1')).resolves.toBe(false);
      mockFetch(404);
      await expect(unshareWall('w1')).rejects.toMatchObject({ status: 404 });
    });

    it('getSharedWall: 404 y 429 llegan como ApiStatusError con su status', async () => {
      const spy = mockFetch(200, { name: 'A', layout: LAYOUT });
      expect(await getSharedWall('abc_-')).toEqual({ name: 'A', layout: LAYOUT });
      expect(spy.mock.calls[0][0]).toMatch(/\/walls\/shared\/abc_-$/);
      mockFetch(404, { detail: 'Shared wall not found' });
      await expect(getSharedWall('x')).rejects.toMatchObject({ status: 404 });
      mockFetch(429, { detail: 'Too many attempts' });
      await expect(getSharedWall('x')).rejects.toMatchObject({ status: 429 });
    });

    it('la URL del enlace lleva el token en el fragmento, no en el path', () => {
      expect(sharedWallUrl('https://geospectrum.org', 'TOK')).toBe('https://geospectrum.org/spectrograms/shared#TOK');
    });
  });
});
