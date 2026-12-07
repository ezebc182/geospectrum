/** signupBeta(): lo que viaja por la red y el status que llega al form, con fetch stubeado. */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { signupBeta } from './api';
import { ApiStatusError } from './auth';

function stubFetch(status: number) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({}), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('signupBeta', () => {
  it('postea email, honeypot y locale', async () => {
    const fetchMock = stubFetch(201);
    await signupBeta('qa@example.com', '', 'en');
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/beta-signups$/);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      email: 'qa@example.com',
      website: '',
      locale: 'en',
    });
  });

  it('un 429 se propaga con su status para que el form lo distinga', async () => {
    stubFetch(429);
    const error = await signupBeta('qa@example.com', '', 'es').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiStatusError);
    expect((error as ApiStatusError).status).toBe(429);
  });
});
