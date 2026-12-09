'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

interface ColumnChipsProps {
  labels: string[];
  active: number;
  onSelect: (index: number) => void;
}

/** Selector de columna del muro en el teléfono (< 640 px): chips deslizables en X. */
export function ColumnChips({ labels, active, onSelect }: ColumnChipsProps) {
  const t = useTranslations('charts.spectrogramsPage.wall');
  return (
    <div role="group" aria-label={t('columnsNav')} className="flex snap-x gap-2 overflow-x-auto pb-1 sm:hidden">
      {labels.map((label, index) => (
        <button
          key={index}
          type="button"
          aria-pressed={index === active}
          onClick={() => onSelect(index)}
          className={cn(
            'min-h-11 shrink-0 snap-start rounded-full border px-4 text-sm font-medium',
            index === active
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-border bg-card text-foreground'
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
