/**
 * Header del shell autenticado a 360 px (F1 de app-mobile-first, D2). jsdom
 * no hace layout: se afirman las clases que cada pieza DECLARA; el ancho
 * real se mide con Playwright contra prod (auditoría mobile).
 *
 * Los hijos pesados (área, búsqueda, campana, menú de usuario, banner,
 * onboarding, stream de eventos) se mockean: acá importa la estructura del
 * header, no su contenido.
 */
import { cleanup, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import es from '@/messages/es.json';

vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => false }));
vi.mock('@/hooks/use-live-events', () => ({
  LiveEventsProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/AppSidebar', () => ({ AppSidebar: () => null }));
vi.mock('@/components/AreaHeader', () => ({ AreaHeader: () => <div data-testid="area" /> }));
vi.mock('@/components/StationQuickSearch', () => ({
  StationQuickSearch: () => <div data-testid="station-search" />,
}));
vi.mock('@/components/LocaleSwitcher', () => ({
  LocaleSwitcher: () => <div data-testid="locale-switcher" />,
}));
vi.mock('@/components/LocaleSync', () => ({ LocaleSync: () => null }));
vi.mock('@/components/NotificationBell', () => ({ NotificationBell: () => <div data-testid="bell" /> }));
vi.mock('@/components/onboarding/OnboardingGate', () => ({ OnboardingGate: () => null }));
vi.mock('@/components/SupportBanner', () => ({ SupportBanner: () => null }));
vi.mock('@/components/UserMenu', () => ({ UserMenu: () => <div data-testid="user-menu" /> }));
vi.mock('@/components/MobileTabBar', () => ({ MobileTabBar: () => <nav data-testid="tab-bar" /> }));

import AppShellLayout from './layout';

afterEach(() => {
  cleanup();
});

function renderHeader(): HTMLElement {
  const { container } = render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <TooltipProvider>
        <AppShellLayout>
          <p>contenido</p>
        </AppShellLayout>
      </TooltipProvider>
    </NextIntlClientProvider>,
  );
  const header = container.querySelector('header');
  if (!header) throw new Error('no hay <header>');
  return header;
}

describe('header del shell — presupuesto de 360 px (D2)', () => {
  it('queda debajo del notch y fijo arriba en mobile, sin cambiar su alto útil', () => {
    const header = renderHeader();
    // box-content: el inset se suma a los 56 px en vez de comérselos.
    expect(header).toHaveClass('h-14', 'box-content', 'pt-safe-top');
    expect(header).toHaveClass('max-md:sticky', 'max-md:top-0', 'max-md:z-[1040]', 'max-md:bg-background');
  });

  it('padding y separación compactos en mobile', () => {
    const header = renderHeader();
    expect(header).toHaveClass('px-2', 'sm:px-4', 'gap-1', 'sm:gap-2');
  });

  it('el grupo izquierdo puede encogerse y el derecho no', () => {
    const header = renderHeader();
    const [left, right] = Array.from(header.children);
    expect(left).toHaveClass('min-w-0', 'flex-1');
    expect(left).toContainElement(header.querySelector('[data-testid="area"]'));
    expect(right).toHaveClass('shrink-0');
    expect(right).toContainElement(header.querySelector('[data-testid="user-menu"]'));
  });

  it('el separador vertical solo aparece desde sm', () => {
    const header = renderHeader();
    const separator = header.querySelector('[data-slot="separator"]');
    expect(separator).toHaveClass('hidden', 'sm:block');
  });

  it('el selector de idioma sale del header por debajo de sm (Q1)', () => {
    const header = renderHeader();
    const wrapper = header.querySelector('[data-testid="locale-switcher"]')?.parentElement;
    expect(wrapper).toHaveClass('hidden', 'sm:flex');
  });

  it('el SidebarTrigger mide 44 px con puntero táctil', () => {
    // Desde F2 lo da Button `icon-sm` (D10): el layout ya no lo repite.
    const header = renderHeader();
    expect(header.querySelector('[data-sidebar="trigger"]')).toHaveClass('pointer-coarse:size-11');
  });
});

describe('shell mobile con barra inferior (F2b, D18-D19)', () => {
  it('el ☰ del sidebar no existe debajo de md', () => {
    const header = renderHeader();
    expect(header.querySelector('[data-sidebar="trigger"]')).toHaveClass('hidden', 'md:inline-flex');
  });

  it('la barra inferior está montada y el contenido deja lugar para ella debajo de md', () => {
    const header = renderHeader();
    const root = header.ownerDocument;
    expect(root.querySelector('[data-testid="tab-bar"]')).not.toBeNull();
    // SidebarInset también es un <main>: el del contenido es el interno.
    const mains = root.querySelectorAll('main');
    expect(mains[mains.length - 1]).toHaveClass('max-md:pb-tabbar', 'py-8');
  });
});
