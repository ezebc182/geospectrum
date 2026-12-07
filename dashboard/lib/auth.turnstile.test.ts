/** login() y getTurnstileSiteKey(): lo que viaja por la red, con fetch stubeado. */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { getTurnstileSiteKey, login } from './auth';

function stubFetch(body: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('login — turnstile_token', () => {
  it('manda el token en el body JSON', async () => {
    const fetchMock = stubFetch({ requires_2fa: true });
    await login('qa@example.com', 'secreta', 'tok-1');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      email: 'qa@example.com',
      password: 'secreta',
      turnstile_token: 'tok-1',
    });
  });

  it('sin token no agrega el campo', async () => {
    const fetchMock = stubFetch({ requires_2fa: true });
    await login('qa@example.com', 'secreta');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty('turnstile_token');
  });
});

describe('getTurnstileSiteKey', () => {
  it('devuelve la site key', async () => {
    stubFetch({ site_key: '0x-site' });
    expect(await getTurnstileSiteKey()).toBe('0x-site');
  });

  it('null si el backend la tiene deshabilitada o falla', async () => {
    stubFetch({ site_key: null });
    expect(await getTurnstileSiteKey()).toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')));
    expect(await getTurnstileSiteKey()).toBeNull();
  });
});
