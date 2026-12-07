/**
 * Login por email + contraseña (vuelve el 2026-12-06). Se mockea `@/lib/auth`
 * conservando `ApiStatusError` REAL: la página decide por `instanceof`.
 */

import * as React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { ToastProvider } from '@/components/ui/toast';
import { afterEach, describe, expect, it, vi } from 'vitest';

import es from '@/messages/es.json';

const { searchParams, routerMock } = vi.hoisted(() => ({
  searchParams: new URLSearchParams(),
  routerMock: { refresh: vi.fn(), push: vi.fn() },
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => searchParams,
  useRouter: () => routerMock,
}));

vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ user: null }),
}));

vi.mock('@/lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth')>();
  return {
    ...actual,
    login: vi.fn(),
    verifyTotpLogin: vi.fn(),
    getTurnstileSiteKey: vi.fn().mockResolvedValue(null),
  };
});

// next/script real no ejecuta nada en jsdom: este doble avisa "listo" al montar.
vi.mock('next/script', () => ({
  default: ({ onReady }: { onReady?: () => void }) => {
    React.useEffect(() => {
      onReady?.();
    }, [onReady]);
    return null;
  },
}));

import { ApiStatusError, getTurnstileSiteKey, login, verifyTotpLogin } from '@/lib/auth';

import LoginPage from './page';

const mockedLogin = vi.mocked(login);
const mockedVerify = vi.mocked(verifyTotpLogin);
const mockedSiteKey = vi.mocked(getTurnstileSiteKey);

function renderPage() {
  return render(
    <NextIntlClientProvider locale="es" messages={es}>
      <ToastProvider>
        <LoginPage />
      </ToastProvider>
    </NextIntlClientProvider>,
  );
}

function submitCredentials(email: string, password: string) {
  fireEvent.change(screen.getByLabelText(es.auth.emailLabel), { target: { value: email } });
  fireEvent.change(screen.getByLabelText(es.auth.passwordLabel), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: es.auth.signIn }));
}

afterEach(() => {
  vi.clearAllMocks();
  mockedSiteKey.mockResolvedValue(null);
  delete window.turnstile;
});

describe('LoginPage — email y contraseña', () => {
  it('envía las credenciales tipeadas', async () => {
    mockedLogin.mockRejectedValue(new ApiStatusError(401, 'invalid credentials'));
    renderPage();
    submitCredentials('qa@example.com', 'secreta');
    await waitFor(() => expect(mockedLogin).toHaveBeenCalledWith('qa@example.com', 'secreta', undefined));
  });

  it.each([
    [401, es.auth.passwordErrors.invalidCredentials],
    [403, es.auth.oauthErrors.accountDeactivated],
    [429, es.auth.passwordErrors.tooManyAttempts],
    [500, es.auth.passwordErrors.generic],
  ])('un %i muestra su mensaje', async (status, message) => {
    mockedLogin.mockRejectedValue(new ApiStatusError(status, 'x'));
    renderPage();
    submitCredentials('qa@example.com', 'mala');
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('con 2FA pide el código y lo verifica', async () => {
    mockedLogin.mockResolvedValue({ requiresTwoFactor: true });
    mockedVerify.mockRejectedValue(new ApiStatusError(401, 'invalid code'));
    renderPage();
    submitCredentials('qa@example.com', 'correcta');

    const codeInput = await screen.findByLabelText(es.auth.codeLabel);
    fireEvent.change(codeInput, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: es.auth.verify }));

    await waitFor(() => expect(mockedVerify).toHaveBeenCalledWith('123456'));
    expect(await screen.findByRole('alert')).toHaveTextContent(es.auth.passwordErrors.invalidCode);
  });
});

describe('LoginPage — Turnstile', () => {
  function installTurnstile() {
    const api = {
      callback: null as ((token: string) => void) | null,
      render: vi.fn((_el: HTMLElement, opts: { callback: (token: string) => void }) => {
        api.callback = opts.callback;
        return 'widget-1';
      }),
      reset: vi.fn(),
      remove: vi.fn(),
    };
    window.turnstile = api as unknown as NonNullable<typeof window.turnstile>;
    return api;
  }

  it('sin site key no dibuja el widget y el login no espera token', async () => {
    const api = installTurnstile();
    mockedLogin.mockRejectedValue(new ApiStatusError(401, 'invalid credentials'));
    renderPage();
    await waitFor(() => expect(mockedSiteKey).toHaveBeenCalled());
    submitCredentials('qa@example.com', 'secreta');
    await waitFor(() =>
      expect(mockedLogin).toHaveBeenCalledWith('qa@example.com', 'secreta', undefined),
    );
    expect(api.render).not.toHaveBeenCalled();
  });

  it('con site key: botón deshabilitado hasta el token, lo envía y resetea tras el fallo', async () => {
    const api = installTurnstile();
    mockedSiteKey.mockResolvedValue('0x-site');
    mockedLogin.mockRejectedValue(new ApiStatusError(403, 'turnstile failed'));
    renderPage();

    await waitFor(() => expect(api.render).toHaveBeenCalledTimes(1));
    expect(api.render.mock.calls[0][1]).toMatchObject({
      sitekey: '0x-site',
      action: 'login',
      size: 'flexible',
    });
    expect(screen.getByRole('button', { name: es.auth.signIn })).toBeDisabled();

    React.act(() => api.callback?.('tok-1'));
    expect(screen.getByRole('button', { name: es.auth.signIn })).toBeEnabled();

    submitCredentials('qa@example.com', 'secreta');
    await waitFor(() =>
      expect(mockedLogin).toHaveBeenCalledWith('qa@example.com', 'secreta', 'tok-1'),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      es.auth.passwordErrors.turnstileFailed,
    );
    expect(api.reset).toHaveBeenCalledWith('widget-1');
    // Token consumido: hay que resolver el desafío otra vez.
    expect(screen.getByRole('button', { name: es.auth.signIn })).toBeDisabled();
  });
});
