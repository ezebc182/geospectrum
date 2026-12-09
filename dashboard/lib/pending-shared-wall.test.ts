import { afterEach, describe, expect, it } from 'vitest';
import { stashPendingSharedWall, takePendingSharedWallUrl, tokenFromHash } from './pending-shared-wall';

const TOKEN = 'AbCdEfGhIjKlMnOpQrSt_-';

afterEach(() => sessionStorage.clear());

describe('vuelta al enlace compartido tras el login', () => {
  it('guarda el token del fragmento si /login viene del redirect del enlace, y se consume una sola vez', () => {
    stashPendingSharedWall(new URLSearchParams('resume=shared-wall'), `#${TOKEN}`);

    expect(takePendingSharedWallUrl()).toBe(`/spectrograms/shared#${TOKEN}`);
    expect(takePendingSharedWallUrl()).toBeNull();
  });

  it('sin la marca de vuelta no guarda nada (un #algo en /login no redirige)', () => {
    stashPendingSharedWall(new URLSearchParams(), `#${TOKEN}`);
    expect(takePendingSharedWallUrl()).toBeNull();
  });

  it.each(['#corto', `#${TOKEN}x`, '#../../admin_____________', '', `#${TOKEN.slice(0, 21)}/`])(
    'un fragmento con formato inválido no se guarda: %s',
    (hash) => {
      stashPendingSharedWall(new URLSearchParams('resume=shared-wall'), hash);
      expect(takePendingSharedWallUrl()).toBeNull();
    }
  );

  it('un valor manipulado en sessionStorage no se usa como URL', () => {
    sessionStorage.setItem('geospectrum.pendingSharedWall', '//evil.example/x');
    expect(takePendingSharedWallUrl()).toBeNull();
  });

  it('tokenFromHash acepta con o sin #', () => {
    expect(tokenFromHash(`#${TOKEN}`)).toBe(TOKEN);
    expect(tokenFromHash(TOKEN)).toBe(TOKEN);
    expect(tokenFromHash('#')).toBeNull();
  });
});
