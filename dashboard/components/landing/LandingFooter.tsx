/**
 * Footer de la landing: marca, navegación, fuentes de datos y alta a la beta
 * (el form vive en BetaSignupForm, compartido con /login).
 */

'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Activity } from 'lucide-react';

import { BetaSignupForm } from '@/components/beta/BetaSignupForm';

export function LandingFooter() {
  const t = useTranslations('landing.footer');

  return (
    <footer className="border-t border-border">
      <div className="mx-auto grid max-w-6xl gap-12 px-6 py-16 md:grid-cols-[2fr_1fr_1fr_2fr]">
        {/* Marca */}
        <div>
          <p className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-primary" aria-hidden="true" />
            <span className="font-heading text-lg font-semibold">GeoSpectrum</span>
          </p>
          <p className="mt-3 max-w-xs text-sm leading-relaxed text-muted-foreground">
            {t('tagline')}
          </p>
        </div>

        {/* Producto */}
        <nav aria-label={t('productColumn')}>
          <h2 className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
            {t('productColumn')}
          </h2>
          <ul className="mt-4 space-y-3 text-sm">
            <li>
              <a
                href="#como-funciona"
                className="text-foreground/80 transition-colors hover:text-foreground"
              >
                {t('linkHow')}
              </a>
            </li>
            <li>
              <a
                href="#capacidades"
                className="text-foreground/80 transition-colors hover:text-foreground"
              >
                {t('linkFeatures')}
              </a>
            </li>
            <li>
              <Link
                href="/login"
                className="text-foreground/80 transition-colors hover:text-foreground"
              >
                {t('linkLogin')}
              </Link>
            </li>
          </ul>
        </nav>

        {/* Datos */}
        <div>
          <h2 className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
            {t('dataColumn')}
          </h2>
          <ul className="mt-4 space-y-3 font-mono text-xs text-muted-foreground">
            <li>{t('sources')}</li>
            <li>{t('coverage')}</li>
            <li>{t('history')}</li>
          </ul>
        </div>

        {/* Beta */}
        <div>
          <h2 className="font-heading text-base font-semibold">{t('beta.title')}</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {t('beta.subtitle')}
          </p>

          <BetaSignupForm idPrefix="beta" className="mt-4" />
        </div>
      </div>

      <div className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-6 py-6 text-xs text-muted-foreground md:flex-row">
          <p>{t('legal')}</p>
          <p className="font-mono">{t('sources')}</p>
        </div>
      </div>
    </footer>
  );
}
