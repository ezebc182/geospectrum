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

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  signupBeta: vi.fn(),
}));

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

import { signupBeta } from '@/lib/api';

import LoginPage from './page';

const mockedLogin = vi.mocked(login);
const mockedVerify = vi.mocked(verifyTotpLogin);
const mockedSiteKey = vi.mocked(getTurnstileSiteKey);
const mockedSignupBeta = vi.mocked(signupBeta);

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

describe('LoginPage — lista de espera', () => {
  const beta = es.landing.footer.beta;

  function joinWaitlist(email: string) {
    fireEvent.change(screen.getByLabelText(beta.emailLabel), { target: { value: email } });
    fireEvent.click(screen.getByRole('button', { name: beta.button }));
  }

  it('muestra el form debajo del login, con un input de email apto para móvil', () => {
    renderPage();
    expect(screen.getByText(es.auth.noInvitation)).toBeInTheDocument();
    const input = screen.getByLabelText(beta.emailLabel);
    expect(input).toHaveAttribute('type', 'email');
    expect(input).toHaveAttribute('inputmode', 'email');
    expect(input).toHaveAttribute('autocomplete', 'email');
    expect(input).toHaveAttribute('enterkeyhint', 'send');
    // Form propio: no debe ser el mismo <form> que el de credenciales.
    expect(input.closest('form')).not.toBe(
      screen.getByLabelText(es.auth.passwordLabel).closest('form'),
    );
  });

  it('envía el email con el locale y el honeypot vacío, y confirma sin enumerar', async () => {
    mockedSignupBeta.mockResolvedValue(undefined);
    renderPage();
    joinWaitlist('  nueva@ejemplo.org ');
    expect(await screen.findByRole('status')).toHaveTextContent(beta.success);
    expect(mockedSignupBeta).toHaveBeenCalledWith('nueva@ejemplo.org', '', 'es');
    expect(mockedLogin).not.toHaveBeenCalled();
  });

  it('manda lo que haya en el honeypot para que el backend descarte al bot', async () => {
    mockedSignupBeta.mockResolvedValue(undefined);
    const { container } = renderPage();
    const honeypot = container.querySelector('input[name="website"]') as HTMLInputElement;
    fireEvent.change(honeypot, { target: { value: 'http://spam.example' } });
    joinWaitlist('bot@ejemplo.org');
    await waitFor(() =>
      expect(mockedSignupBeta).toHaveBeenCalledWith('bot@ejemplo.org', 'http://spam.example', 'es'),
    );
  });

  it('ante un 429 avisa que hubo demasiados intentos', async () => {
    mockedSignupBeta.mockRejectedValue(new ApiStatusError(429, 'Beta signup failed: 429'));
    renderPage();
    joinWaitlist('nueva@ejemplo.org');
    expect(await screen.findByRole('alert')).toHaveTextContent(beta.rateLimited);
  });

  it('ante otro error muestra el mensaje genérico', async () => {
    mockedSignupBeta.mockRejectedValue(new ApiStatusError(500, 'Beta signup failed: 500'));
    renderPage();
    joinWaitlist('nueva@ejemplo.org');
    expect(await screen.findByRole('alert')).toHaveTextContent(beta.error);
  });

  it('no llama al backend con un email mal formado', async () => {
    renderPage();
    joinWaitlist('no-es-email');
    expect(await screen.findByRole('alert')).toHaveTextContent(beta.invalid);
    expect(mockedSignupBeta).not.toHaveBeenCalled();
  });
});

describe('LoginPage — vuelta al enlace compartido (F8)', () => {
  const TOKEN = 'AbCdEfGhIjKlMnOpQrSt_-';
  const original = window.location;

  function fakeLocation(hash: string) {
    const loc = { hash, href: `http://localhost/login?resume=shared-wall${hash}` };
    Object.defineProperty(window, 'location', { configurable: true, value: loc });
    return loc;
  }

  afterEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: original });
    searchParams.delete('resume');
    sessionStorage.clear();
  });

  it('el fragmento que arrastró el redirect sobrevive al login y vuelve al enlace', async () => {
    searchParams.set('resume', 'shared-wall');
    const loc = fakeLocation(`#${TOKEN}`);
    mockedLogin.mockResolvedValue({ requiresTwoFactor: false } as Awaited<ReturnType<typeof login>>);
    renderPage();

    submitCredentials('qa@example.com', 'correcta');

    await waitFor(() => expect(loc.href).toBe(`/spectrograms/shared#${TOKEN}`));
  });

  it('sin enlace pendiente el login sigue yendo a /', async () => {
    const loc = fakeLocation('');
    mockedLogin.mockResolvedValue({ requiresTwoFactor: false } as Awaited<ReturnType<typeof login>>);
    renderPage();

    submitCredentials('qa@example.com', 'correcta');

    await waitFor(() => expect(loc.href).toBe('/'));
  });
});
