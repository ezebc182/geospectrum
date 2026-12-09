'use client';

/**
 * Aviso de la migración Tarjetas → "Mis estaciones" (F4). Lista lo NO migrado
 * con su motivo: nada se descarta en silencio. Los nombres son texto de
 * localStorage, por eso se renderizan como texto (JSX escapa), nunca HTML.
 */

import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { CardsMigrationPlan } from '@/lib/cards-migration';

export type CardsMigrationOutcome =
  | { status: 'done'; wallName: string; migrated: number; skipped: CardsMigrationPlan['skipped'] }
  | { status: 'nothing'; skipped: CardsMigrationPlan['skipped'] }
  | { status: 'error' };

export function CardsMigrationNotice({
  outcome,
  onDismiss,
}: {
  outcome: CardsMigrationOutcome;
  onDismiss: () => void;
}) {
  const t = useTranslations('charts.spectrogramsPage.wall');
  const skipped = outcome.status === 'error' ? [] : outcome.skipped;

  return (
    <div role="status" className="flex items-start gap-2 rounded-md border border-border bg-card p-3 text-sm">
      <div className="min-w-0 flex-1 space-y-2">
        <p>
          {outcome.status === 'done'
            ? t('migrationDone', { name: outcome.wallName, count: outcome.migrated })
            : outcome.status === 'nothing'
              ? t('migrationNothing')
              : t('migrationError')}
        </p>
        {skipped.length > 0 && (
          <>
            <p className="text-muted-foreground">{t('migrationSkipped')}</p>
            <ul className="list-disc space-y-1 pl-5">
              {skipped.map(({ city, reason }) => (
                <li key={city.id} className="break-words">
                  {city.name} — {t(`migrationReason.${reason}`)}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={t('migrationDismiss')}
        className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
