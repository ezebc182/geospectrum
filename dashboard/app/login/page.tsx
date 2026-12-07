'use client';

import * as React from 'react';
import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Activity, LogIn } from 'lucide-react';

import { LocaleSwitcher } from '@/components/LocaleSwitcher';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiStatusError, login, verifyTotpLogin } from '@/lib/auth';
import { resolveGoogleOAuthError } from '@/lib/login-errors';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

/**
 * Login con Google o con email + contraseña. El form de password se retiró
 * el 2026-08-06 y volvió el 2026-12-06: las cuentas creadas por
 * /invite/[token] tienen password y no tenían por dónde entrar. El registro
 * sigue siendo por invitación; /auth/login tiene límite de intentos por email.
 *
 * Estética: la misma identidad "sala de control" de la landing — dark
 * forzado, pulsos de epicentro de fondo (CSS puro, respetan
 * prefers-reduced-motion vía motion-reduce).
 */

/** Pulso de epicentro decorativo. Tamaños/posiciones fijos: es escenografía. */
function EpicenterPulse({ className }: { className: string }) {
  return (
    <span aria-hidden="true" className={`absolute ${className}`}>
      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary/20 motion-reduce:animate-none" />
      <span className="relative block h-full w-full rounded-full bg-primary/30" />
    </span>
  );
}

type FormErrorKey =
  | 'passwordErrors.invalidCredentials'
  | 'passwordErrors.invalidCode'
  | 'passwordErrors.tooManyAttempts'
  | 'passwordErrors.generic'
  | 'oauthErrors.accountDeactivated';

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginPageContent />
    </Suspense>
  );
}

function LoginPageContent() {
  const searchParams = useSearchParams();
  const t = useTranslations('auth');
  // Se guarda el CÓDIGO y se resuelve el mensaje en el render: así un
  // cambio de idioma en caliente re-traduce el error visible sin re-leer
  // los search params.
  const [errorCode, setErrorCode] = React.useState<string | null>(null);

  React.useEffect(() => {
    const oauthError = searchParams.get('error');
    if (oauthError) {
      setErrorCode(oauthError);
    }
  }, [searchParams]);

  const [formErrorKey, setFormErrorKey] = React.useState<FormErrorKey | null>(null);
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [code, setCode] = React.useState('');
  const [needsCode, setNeedsCode] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const error =
    formErrorKey !== null
      ? t(formErrorKey)
      : errorCode !== null
        ? resolveGoogleOAuthError(errorCode, t)
        : null;

  function errorKeyFor(err: unknown, invalidKey: FormErrorKey): FormErrorKey {
    if (err instanceof ApiStatusError && err.status === 429) return 'passwordErrors.tooManyAttempts';
    if (err instanceof ApiStatusError && err.status === 403) return 'oauthErrors.accountDeactivated';
    if (err instanceof ApiStatusError && err.status === 401) return invalidKey;
    return 'passwordErrors.generic';
  }

  async function handlePasswordLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorCode(null);
    setFormErrorKey(null);
    setSubmitting(true);
    try {
      const result = await login(email, password);
      if (result.requiresTwoFactor) {
        setNeedsCode(true);
        setSubmitting(false);
        return;
      }
      // Navegación dura: el middleware ve la cookie nueva y (app) se hidrata de cero.
      window.location.href = '/';
    } catch (err: unknown) {
      setFormErrorKey(errorKeyFor(err, 'passwordErrors.invalidCredentials'));
      setSubmitting(false);
    }
  }

  async function handleVerifyCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormErrorKey(null);
    setSubmitting(true);
    try {
      await verifyTotpLogin(code);
      window.location.href = '/';
    } catch (err: unknown) {
      setFormErrorKey(errorKeyFor(err, 'passwordErrors.invalidCode'));
      setCode('');
      setSubmitting(false);
    }
  }

  function handleBackToPassword() {
    setNeedsCode(false);
    setPassword('');
    setCode('');
    setFormErrorKey(null);
  }

  function handleGoogleLogin() {
    // Redirect completo de navegador (NO fetch/XHR): el flujo de Google es
    // Authorization Code y requiere navegación real para que el browser
    // reciba y siga el 302 a accounts.google.com.
    window.location.href = `${API_BASE_URL}/auth/google/login`;
  }

  return (
    <div className="dark relative flex min-h-dvh flex-col overflow-hidden bg-background text-foreground">
      {/* Fondo: gradiente radial + pulsos de epicentro repartidos, la misma
          semántica visual que el globo de la landing sin pagar un WebGL. */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,hsl(var(--primary)/0.08),transparent_55%)]"
      />
      <EpicenterPulse className="left-[12%] top-[22%] h-3 w-3" />
      <EpicenterPulse className="right-[18%] top-[35%] h-2 w-2" />
      <EpicenterPulse className="bottom-[20%] left-[28%] h-2.5 w-2.5" />
      <EpicenterPulse className="bottom-[30%] right-[10%] h-3 w-3" />

      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Activity className="h-6 w-6 text-primary" aria-hidden="true" />
          <span className="font-heading text-lg font-semibold tracking-tight">GeoSpectrum</span>
        </Link>
        {/* Un visitante anónimo (invitado nuevo) también necesita poder
            cambiar el idioma — sin sesión el switcher solo escribe la cookie. */}
        <LocaleSwitcher />
      </header>

      <main className="relative z-10 flex flex-1 items-center justify-center px-4 pb-16">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-card/70 p-8 backdrop-blur">
          <p className="font-mono text-xs uppercase tracking-widest text-primary">
            {t('badge')}
          </p>
          <h1 className="mt-2 font-heading text-2xl font-bold tracking-tight">
            {t('title')}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {t('subtitle')}
          </p>

          {error && (
            <p
              role="alert"
              className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {error}
            </p>
          )}

          {needsCode ? (
            <form onSubmit={handleVerifyCode} className="mt-6 flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="code" className="text-sm font-medium">
                  {t('codeLabel')}
                </label>
                <p className="text-xs text-muted-foreground">{t('codeHint')}</p>
                <Input
                  id="code"
                  name="code"
                  type="text"
                  autoComplete="one-time-code"
                  autoFocus
                  required
                  className="min-h-12 text-base"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  disabled={submitting}
                />
              </div>
              <Button type="submit" className="min-h-12 w-full text-base" disabled={submitting}>
                {submitting ? t('verifying') : t('verify')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="min-h-12 w-full"
                onClick={handleBackToPassword}
                disabled={submitting}
              >
                {t('back')}
              </Button>
            </form>
          ) : (
            <>
              <Button
                type="button"
                className="mt-6 min-h-12 w-full text-base"
                onClick={handleGoogleLogin}
                disabled={submitting}
              >
                <LogIn className="mr-2 h-4 w-4" aria-hidden="true" />
                {t('googleButton')}
              </Button>

              <div className="my-5 flex items-center gap-3" aria-hidden="true">
                <div className="h-px flex-1 bg-border" />
                <span className="text-xs uppercase text-muted-foreground">{t('or')}</span>
                <div className="h-px flex-1 bg-border" />
              </div>

              <form onSubmit={handlePasswordLogin} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="email" className="text-sm font-medium">
                    {t('emailLabel')}
                  </label>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    required
                    className="min-h-12 text-base"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={submitting}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="password" className="text-sm font-medium">
                    {t('passwordLabel')}
                  </label>
                  <Input
                    id="password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    required
                    className="min-h-12 text-base"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting}
                  />
                </div>
                <Button
                  type="submit"
                  variant="outline"
                  className="min-h-12 w-full text-base"
                  disabled={submitting}
                >
                  {submitting ? t('signingIn') : t('signIn')}
                </Button>
              </form>
            </>
          )}

          <p className="mt-6 border-t border-border pt-4 text-center text-xs text-muted-foreground">
            {t('noInvitation')}{' '}
            <Link href="/" className="text-primary underline-offset-2 hover:underline">
              geospectrum.org
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
