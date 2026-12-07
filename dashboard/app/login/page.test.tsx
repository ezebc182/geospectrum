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
  return { ...actual, login: vi.fn(), verifyTotpLogin: vi.fn() };
});

import { ApiStatusError, login, verifyTotpLogin } from '@/lib/auth';

import LoginPage from './page';

const mockedLogin = vi.mocked(login);
const mockedVerify = vi.mocked(verifyTotpLogin);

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
});

describe('LoginPage — email y contraseña', () => {
  it('envía las credenciales tipeadas', async () => {
    mockedLogin.mockRejectedValue(new ApiStatusError(401, 'invalid credentials'));
    renderPage();
    submitCredentials('qa@example.com', 'secreta');
    await waitFor(() => expect(mockedLogin).toHaveBeenCalledWith('qa@example.com', 'secreta'));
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
