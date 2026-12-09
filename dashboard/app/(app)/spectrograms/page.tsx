/**
 * Espectrogramas sísmicos — pestañas Muro/Editor. La pestaña activa vive en la
 * URL (?tab=wall|editor, default → wall) junto con ?wall=<id>, para que los
 * deep-links funcionen. La pestaña Tarjetas se retiró en F4: sus datos pasan
 * al muro "Mis estaciones" (WallView) y un ?tab=cards viejo, o cualquier valor
 * desconocido, se reescribe a ?tab=wall. Un tab inactivo NO se monta: el Muro
 * escondido tendría tiras vivas abriendo WebSockets. useSearchParams exige un
 * límite de Suspense en Next 15 (mismo patrón que globe/page.tsx).
 */

'use client';

import { Suspense, useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { WallManager } from '@/components/WallManager';
import { WallView } from '@/components/WallView';
import { Activity } from 'lucide-react';

type PageTab = 'wall' | 'editor';
const PAGE_TABS: PageTab[] = ['wall', 'editor'];
const TAB_LABEL_KEYS = { wall: 'wall.tabWall', editor: 'wall.tabEditor' } as const;

/** useSearchParams obliga a un límite de Suspense en Next 15 (patrón globe/page.tsx). */
export default function SpectrogramsLivePage() {
  return (
    <Suspense fallback={null}>
      <SpectrogramsLiveView />
    </Suspense>
  );
}

function SpectrogramsLiveView() {
  const t = useTranslations('charts.spectrogramsPage');
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get('tab');
  const tab: PageTab = PAGE_TABS.find((candidate) => candidate === rawTab) ?? 'wall';

  function selectTab(next: PageTab) {
    // Se conservan los demás params (?wall=) al cambiar de pestaña.
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', next);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  // ?tab=cards (links viejos) o valor desconocido → la URL dice lo que se ve.
  const invalidTab = rawTab !== null && rawTab !== tab;
  useEffect(() => {
    if (invalidTab) selectTab('wall');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo reacciona a un ?tab= inválido
  }, [invalidTab]);

  return (
    <div>
      <div className="mb-6">
        <h1 className="font-heading mb-2 flex items-center gap-3 text-2xl font-bold text-foreground sm:text-3xl">
          <Activity className="h-7 w-7 shrink-0 text-primary sm:h-8 sm:w-8" />
          {t('title')}
        </h1>
      </div>

      {/* Pestañas: la activa vive en ?tab=; triggers ≥ 44 px. */}
      <div role="tablist" className="mb-6 flex gap-1 border-b border-border">
        {PAGE_TABS.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => selectTab(value)}
            className={`-mb-px min-h-11 border-b-2 px-4 text-sm font-medium transition-colors ${
              tab === value
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {t(TAB_LABEL_KEYS[value])}
          </button>
        ))}
      </div>

      {tab === 'wall' && <WallView />}
      {tab === 'editor' && <WallManager initialWallId={searchParams.get('wall') ?? undefined} />}
    </div>
  );
}
