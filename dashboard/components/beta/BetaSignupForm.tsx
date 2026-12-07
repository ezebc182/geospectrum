/**
 * Alta a la lista de espera de la beta. Lo usan el footer de la landing y
 * /login (para quien llega sin invitación).
 *
 * El form postea al endpoint público /beta-signups. Anti-spam del lado del
 * cliente: el input oculto `website` es un honeypot — está fuera de la vista
 * y del orden de tabulación, ningún humano lo completa; un bot que rellena
 * todo, sí. El backend descarta en silencio los payloads con ese campo lleno
 * (ver src/models/beta.py) y además rate-limita por IP.
 *
 * El éxito es el mismo mensaje sea el email nuevo o ya registrado: el backend
 * responde 201 idempotente para no permitir enumerar emails.
 */

'use client';

import { useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { CheckCircle2, Loader2 } from 'lucide-react';

import { signupBeta } from '@/lib/api';
import { ApiStatusError } from '@/lib/auth';
import { toAppLocale } from '@/lib/locale';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type FormStatus = 'idle' | 'sending' | 'success' | 'invalid' | 'rateLimited' | 'error';

/**
 * Validación mínima de forma en el cliente: algo@algo.algo. La validación
 * real (EmailStr) vive en el backend — esto sólo evita el round-trip para
 * el error obvio y da feedback inmediato.
 */
function looksLikeEmail(value: string): boolean {
  return /^\S+@\S+\.\S+$/.test(value);
}

type BetaSignupFormProps = {
  /** Prefijo de los ids: dos instancias en la misma página no deben chocar. */
  idPrefix: string;
  className?: string;
};

export function BetaSignupForm({ idPrefix, className }: BetaSignupFormProps) {
  const t = useTranslations('landing.footer.beta');
  // Locale activo → viaja en el POST: el backend lo persiste y de ahí sale el
  // idioma del email de confirmación, de la invitación y de la aprobación.
  const locale = toAppLocale(useLocale());
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState(''); // honeypot
  const [status, setStatus] = useState<FormStatus>('idle');

  const feedbackId = `${idPrefix}-feedback`;
  const hasFeedback = status === 'invalid' || status === 'rateLimited' || status === 'error';

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmed = email.trim();
    if (!looksLikeEmail(trimmed)) {
      setStatus('invalid');
      return;
    }

    setStatus('sending');
    try {
      await signupBeta(trimmed, website, locale);
      setStatus('success');
    } catch (err) {
      setStatus(err instanceof ApiStatusError && err.status === 429 ? 'rateLimited' : 'error');
    }
  }

  if (status === 'success') {
    return (
      <p className={cn('flex items-center gap-2 text-sm text-primary', className)} role="status">
        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        {t('success')}
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className={className} noValidate>
      {/* Honeypot: invisible y fuera del tab order. aria-hidden para
          que tampoco lo anuncie un screen reader. */}
      <div className="absolute -left-[9999px] top-auto" aria-hidden="true">
        <label htmlFor={`${idPrefix}-website`}>Website</label>
        <input
          id={`${idPrefix}-website`}
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
        />
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="flex-1">
          <label htmlFor={`${idPrefix}-email`} className="sr-only">
            {t('emailLabel')}
          </label>
          <Input
            id={`${idPrefix}-email`}
            type="email"
            name="email"
            inputMode="email"
            autoComplete="email"
            enterKeyHint="send"
            required
            placeholder={t('placeholder')}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (status === 'invalid') setStatus('idle');
            }}
            aria-invalid={status === 'invalid'}
            aria-describedby={hasFeedback ? feedbackId : undefined}
            className="min-h-11 text-base"
          />
        </div>
        <Button type="submit" disabled={status === 'sending'} className="min-h-11 shrink-0">
          {status === 'sending' ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              {t('sending')}
            </>
          ) : (
            t('button')
          )}
        </Button>
      </div>

      {hasFeedback && (
        <p id={feedbackId} role="alert" className="mt-2 text-sm text-destructive">
          {t(status)}
        </p>
      )}
    </form>
  );
}
