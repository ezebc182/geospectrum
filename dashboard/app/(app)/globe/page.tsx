/**
 * Vista de globo 3D.
 *
 * Es una vista más, no un reemplazo de los mapas Leaflet: se agregó en su
 * propia ruta a propósito, para poder evaluarla sin tocar el Dashboard ni
 * /live ni /explore.
 *
 * /globe ES la transmisión: no hay un "globo pelado" al que volver, el
 * overlay de `GlobeBroadcastOverlay` es el único estado de la página,
 * alternando entre pantalla completa y embebido en el layout.
 *
 * Pendiente: marcar eventos como favoritos.
 */

'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { LoadingSurface } from '@/components/ui/loading';

import { EVENT_PARAM } from '@/lib/share-event';
import { GlobeBroadcastOverlay } from '@/components/GlobeBroadcastOverlay';

/** Navbar del layout (app) + padding vertical del <main>. Medido sobre
 *  `app/(app)/layout.tsx`: navbar ~56 px + py-8 (32 px arriba y abajo). */
const EMBEDDED_CHROME_PX = 120;

/** Alto que el layout le come al globo: lo que hay arriba de <main> más su
 *  padding vertical. Se mide en vez de fijarlo porque en mobile el header es
 *  más alto (notch) y `pb-tabbar` reserva la barra inferior: con los 120 px
 *  fijos el globo quedaba debajo de la barra de pestañas. */
function embeddedChromePx(): number {
  const main = document.querySelector('main');
  if (!main) return EMBEDDED_CHROME_PX;
  const cs = getComputedStyle(main);
  const top = main.getBoundingClientRect().top + window.scrollY;
  const chrome = top + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  return Number.isFinite(chrome) && chrome > 0 ? chrome : EMBEDDED_CHROME_PX;
}

// three.js accede a `window` al importarse: con SSR el build revienta. El
// esqueleto de carga evita que el layout salte cuando aparece el canvas.
/**
 * Esqueleto de carga del globo. Es un componente con hook (no un string en el
 * módulo): el texto sale del diccionario y se re-traduce con el idioma activo.
 */
function GlobeSkeleton() {
  const t = useTranslations('globe');
  // Usa el primitivo compartido (ui/loading): antes era un texto quieto sobre
  // una caja gris, sin animación ni `role="status"` — para un lector de
  // pantalla la página simplemente no decía nada mientras cargaba.
  return <LoadingSurface label={t('loadingGlobe')} className="h-[600px]" />;
}

/**
 * useSearchParams obliga a un límite de Suspense en Next 15: sin él la página
 * entera queda fuera del prerender y el build falla. El fallback es el mismo
 * esqueleto que usa la carga del globo, así no salta el layout.
 */
export default function GlobePage() {
  return (
    <Suspense fallback={<GlobeSkeleton />}>
      <GlobeView />
    </Suspense>
  );
}

function GlobeView() {
  const searchParams = useSearchParams();

  // El `?event=` de un link compartido siembra el spotlight; la transmisión
  // arranca apuntando a ese sismo en vez de al ciclo automático.
  const initialEventId = searchParams.get(EVENT_PARAM);

  // Embebido por default (decisión 2026-09-04, revierte la anterior): el
  // usuario puede pasar a pantalla completa con el botón del overlay cuando
  // quiera dedicarle toda la pantalla.
  const [fullscreen, setFullscreen] = useState(false);

  // Embebido el HUD necesita alto en px (el globo no acepta %). Se descuenta
  // el chrome del layout (navbar + padding del <main>) del viewport.
  const [embeddedHeight, setEmbeddedHeight] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setEmbeddedHeight(Math.max(320, window.innerHeight - embeddedChromePx()));
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  if (fullscreen) {
    return <GlobeBroadcastOverlay fullscreen onClose={() => setFullscreen(false)} initialEventId={initialEventId} />;
  }

  if (embeddedHeight === null) return <GlobeSkeleton />;

  return (
    <GlobeBroadcastOverlay
      fullscreen={false}
      embeddedHeight={embeddedHeight}
      onClose={() => setFullscreen(true)}
      initialEventId={initialEventId}
    />
  );
}
