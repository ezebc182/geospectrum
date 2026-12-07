/**
 * Barra de navegación inferior mobile (F2b, design D15-D18). jsdom no hace
 * layout: se afirman clases declaradas, atributos y comportamiento. Mocks con
 * la MISMA referencia siempre (lección del repo: un mock inestable cuelga).
 */

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import es from '@/messages/es.json';
import type { UserPublic } from '@/lib/types';
import { SidebarProvider } from '@/components/ui/sidebar';
import { ToastProvider } from '@/components/ui/toast';

import { MobileTabBar } from './MobileTabBar';

const N = es.nav;

const { authState, navState, mobileState } = vi.hoisted(() => ({
  authState: { user: null as UserPublic | null },
  navState: { pathname: '/' },
  mobileState: { value: false },
}));

const routerStub = { refresh: () => {}, push: vi.fn() };
const logoutMock = vi.fn(() => Promise.resolve());

vi.mock('next/navigation', () => ({
  usePathname: () => navState.pathname,
  useRouter: () => routerStub,
}));

vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ ...authState, logout: logoutMock }),
}));

vi.mock('@/hooks/use-mobile', () => ({
  useIsMobile: () => mobileState.value,
}));

function renderBar(role: UserPublic['role'] = 'viewer', pathname = '/') {
  authState.user = { id: 'u1', email: 'yo@example.com', role };
  navState.pathname = pathname;
  render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <ToastProvider>
        <SidebarProvider>
          <MobileTabBar />
        </SidebarProvider>
      </ToastProvider>
    </NextIntlClientProvider>,
  );
}

function openMore() {
  fireEvent.click(screen.getByRole('button', { name: N.more }));
  return screen.getByRole('dialog');
}

beforeEach(() => {
  mobileState.value = false;
  // Radix Dialog usa ResizeObserver al montar el contenido abierto.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('MobileTabBar — barra fija solo debajo de md', () => {
  it('es un <nav> con nombre, fijo abajo, oculto desde md y con safe-area', () => {
    renderBar();
    const nav = screen.getByRole('navigation', { name: N.mobileNav });
    expect(nav).toHaveClass('md:hidden', 'fixed', 'bottom-0', 'inset-x-0', 'pb-safe-inset');
  });

  it('tiene las 4 pestañas fijas en orden y con destino correcto', () => {
    renderBar();
    const nav = screen.getByRole('navigation', { name: N.mobileNav });
    const hrefs = within(nav)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));
    expect(hrefs).toEqual(['/', '/spectrograms', '/globe', '/explore']);
    expect(within(nav).getByRole('link', { name: N.spectrogramsShort })).toHaveAttribute('href', '/spectrograms');
  });

  it('cada pestaña es un target de al menos 44 px declarado', () => {
    renderBar();
    const nav = screen.getByRole('navigation', { name: N.mobileNav });
    for (const link of within(nav).getAllByRole('link')) {
      expect(link).toHaveClass('min-h-11');
    }
    expect(within(nav).getByRole('button', { name: N.more })).toHaveClass('min-h-11');
  });

  it('íconos de 24 px y contenido centrado en la fila (feedback iPhone: se veían pegados arriba)', () => {
    renderBar();
    const nav = screen.getByRole('navigation', { name: N.mobileNav });
    const tabs = [...within(nav).getAllByRole('link'), within(nav).getByRole('button', { name: N.more })];
    for (const tab of tabs) {
      expect(tab).toHaveClass('justify-center', 'items-center');
      expect(tab.querySelector('svg')).toHaveClass('h-6', 'w-6');
    }
  });

  it('solo la pestaña activa lleva aria-current="page"', () => {
    renderBar('viewer', '/globe');
    const nav = screen.getByRole('navigation', { name: N.mobileNav });
    expect(within(nav).getByRole('link', { name: N.globe })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: N.dashboard })).not.toHaveAttribute('aria-current');
    expect(within(nav).getByRole('link', { name: N.explore })).not.toHaveAttribute('aria-current');
  });

  it('en una ruta de "Más" (subruta de estaciones) marca el botón "Más"', () => {
    renderBar('viewer', '/stations/CI.USC..BHZ');
    expect(screen.getByRole('button', { name: N.more })).toHaveAttribute('data-active', 'true');
  });

  it('en una pestaña fija, "Más" no queda marcado', () => {
    renderBar('viewer', '/');
    expect(screen.getByRole('button', { name: N.more })).toHaveAttribute('data-active', 'false');
  });

  it('los toasts (abajo a la derecha) también quedan por encima de la barra (D19)', () => {
    renderBar();
    expect(document.querySelector('ol.fixed.bottom-0')).toHaveClass('max-md:pb-tabbar');
  });

  it('el ancla del tour del globo vive en la pestaña solo en mobile', () => {
    renderBar();
    expect(screen.getByRole('link', { name: N.globe })).not.toHaveAttribute('data-tour-id');
    cleanup();
    mobileState.value = true;
    renderBar();
    expect(screen.getByRole('link', { name: N.globe })).toHaveAttribute('data-tour-id', 'nav-globe');
  });
});

describe('MobileTabBar — hoja "Más"', () => {
  it('un viewer ve Estaciones, Análisis, Feedback, cuenta e idioma, pero no Accesos', () => {
    renderBar('viewer');
    const sheet = openMore();
    expect(within(sheet).getByRole('link', { name: N.stations })).toHaveAttribute('href', '/stations');
    expect(within(sheet).getByRole('link', { name: N.analytics })).toHaveAttribute('href', '/analytics');
    expect(within(sheet).getByRole('link', { name: N.feedback })).toHaveAttribute('href', '/feedback');
    expect(within(sheet).getByRole('link', { name: N.userMenu.accountSettings })).toHaveAttribute(
      'href',
      '/settings',
    );
    expect(within(sheet).getByRole('button', { name: es.common.language })).toBeInTheDocument();
    expect(within(sheet).queryByRole('link', { name: N.access })).toBeNull();
    // Las pestañas fijas no se repiten en la hoja.
    expect(within(sheet).queryByRole('link', { name: N.globe })).toBeNull();
  });

  it('un admin además ve Accesos', () => {
    renderBar('admin');
    const sheet = openMore();
    expect(within(sheet).getByRole('link', { name: N.access })).toHaveAttribute('href', '/admin/access');
  });

  it('la ruta activa dentro de la hoja lleva aria-current="page"', () => {
    renderBar('viewer', '/analytics');
    const sheet = openMore();
    expect(within(sheet).getByRole('link', { name: N.analytics })).toHaveAttribute('aria-current', 'page');
    expect(within(sheet).getByRole('link', { name: N.stations })).not.toHaveAttribute('aria-current');
  });

  it('"Enviar feedback" abre el diálogo de reporte (en mobile no hay sidebar que lo tenga)', () => {
    mobileState.value = true;
    renderBar('viewer');
    const sheet = openMore();
    fireEvent.click(within(sheet).getByRole('button', { name: es.feedback.widget.button }));
    expect(
      screen.getAllByRole('dialog').some((d) => d.textContent?.includes(es.feedback.widget.title)),
    ).toBe(true);
  });
});

describe('MobileTabBar — cuenta en "Más" (el UserMenu del header no existe < md)', () => {
  it('muestra el usuario, el cambio de tema y cerrar sesión', async () => {
    renderBar();
    openMore();
    expect(screen.getByTestId('more-user')).toHaveTextContent('yo@example.com');
    expect(screen.getByRole('button', { name: N.userMenu.darkMode })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: N.userMenu.logout }));
    await waitFor(() => expect(routerStub.push).toHaveBeenCalledWith('/login'));
    expect(logoutMock).toHaveBeenCalledTimes(1);
  });
});
