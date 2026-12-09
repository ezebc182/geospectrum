'use client';

import { Check, ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  ResponsiveMenu,
  ResponsiveMenuContent,
  ResponsiveMenuItem,
  ResponsiveMenuLabel,
  ResponsiveMenuSeparator,
  ResponsiveMenuTrigger,
} from '@/components/ui/responsive-menu';
import type { Wall } from '@/lib/types';
import { GLOBAL_WALL_ID } from '@/lib/wall-selection';

interface WallPickerProps {
  /** null = sin sesión (solo Global). */
  walls: Wall[] | null | undefined;
  selectedId: string;
  selectedName: string;
  globalName: string;
  onSelect: (id: string) => void;
}

/** Selector de muro: desplegable en desktop, hoja inferior en el teléfono (ResponsiveMenu). */
export function WallPicker({ walls, selectedId, selectedName, globalName, onSelect }: WallPickerProps) {
  const t = useTranslations('charts.spectrogramsPage.wall');
  const item = (id: string, name: string) => (
    <ResponsiveMenuItem key={id} onSelect={() => onSelect(id)}>
      <span className="truncate">{name}</span>
      {id === selectedId && <Check className="ml-auto" aria-hidden="true" />}
    </ResponsiveMenuItem>
  );

  return (
    <ResponsiveMenu title={t('pickWall')}>
      <ResponsiveMenuTrigger className="flex min-h-11 max-w-full items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground">
        <span className="sr-only">{t('pickWall')}: </span>
        <span className="truncate">{selectedName}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </ResponsiveMenuTrigger>
      <ResponsiveMenuContent align="start">
        <ResponsiveMenuLabel>{t('globalSection')}</ResponsiveMenuLabel>
        {item(GLOBAL_WALL_ID, globalName)}
        {walls && walls.length > 0 && (
          <>
            <ResponsiveMenuSeparator />
            <ResponsiveMenuLabel>{t('wallsTitle')}</ResponsiveMenuLabel>
            {walls.map((wall) => item(wall.id, wall.name))}
          </>
        )}
      </ResponsiveMenuContent>
    </ResponsiveMenu>
  );
}
