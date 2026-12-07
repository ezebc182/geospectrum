/**
 * Tests del sidebar (tarea 4.8 del change feedback-beta-testers): la entrada
 * "Feedback" vive en `routes` (para TODOS) y NO en `adminRoutes`. El caso
 * positivo con un `viewer` es la aserción que una mutación "mover a
 * adminRoutes" haría fallar; el de `/admin/access` fija el contraste.
 *
 * Mocks con la MISMA referencia siempre (`authState` se muta): un mock de
 * hook inestable cuelga los tests (lección del repo). `useIsMobile` se
 * mockea porque jsdom no trae `matchMedia`.
 */

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import es from '@/messages/es.json';
import type { UserPublic } from '@/lib/types';
import { SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { ToastProvider } from '@/components/ui/toast';
import { TooltipProvider } from '@/components/ui/tooltip';

import { AppSidebar } from './AppSidebar';

const N = es.nav;

const { authState, liveState, mobileState } = vi.hoisted(() => ({
  authState: { user: null as UserPublic | null },
  liveState: { status: 'offline' as const },
  mobileState: { value: false },
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  // LocaleSwitcher (pie del sidebar mobile) usa el router para refrescar.
  useRouter: () => routerStub,
}));

const routerStub = { refresh: () => {}, push: () => {} };

vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => authState,
}));

vi.mock('@/hooks/use-live-events', () => ({
  useLiveEvents: () => liveState,
}));

vi.mock('@/hooks/use-mobile', () => ({
  useIsMobile: () => mobileState.value,
}));

function renderSidebar(role: UserPublic['role']) {
  authState.user = { id: 'u1', email: 'yo@example.com', role };
  render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <ToastProvider>
        <TooltipProvider>
          <SidebarProvider>
            {/* En mobile el sidebar es una hoja cerrada: el trigger la abre. */}
            <SidebarTrigger />
            <AppSidebar />
          </SidebarProvider>
        </TooltipProvider>
      </ToastProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mobileState.value = false;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AppSidebar — entrada Feedback para todos', () => {
  it('un viewer ve "Feedback" apuntando a /feedback, pero no "Accesos"', () => {
    renderSidebar('viewer');
    const link = screen.getByRole('link', { name: N.feedback });
    expect(link).toHaveAttribute('href', '/feedback');
    expect(screen.queryByRole('link', { name: N.access })).toBeNull();
  });

  it('un moderador también la ve', () => {
    renderSidebar('moderador');
    expect(screen.getByRole('link', { name: N.feedback })).toHaveAttribute('href', '/feedback');
  });

  it('un admin ve "Feedback" en Monitoreo y "Accesos" en Administración', () => {
    renderSidebar('admin');
    expect(screen.getByRole('link', { name: N.feedback })).toHaveAttribute('href', '/feedback');
    expect(screen.getByRole('link', { name: N.access })).toHaveAttribute('href', '/admin/access');
    // Feedback NO está en el grupo de administración.
    const adminGroupLabel = screen.getByText(N.groupAdmin);
    const adminGroup = adminGroupLabel.closest('[data-slot="sidebar-group"]') ?? adminGroupLabel.parentElement;
    expect(adminGroup).not.toBeNull();
    expect(adminGroup).not.toHaveTextContent(N.feedback);
    expect(adminGroup).toHaveTextContent(N.access);
  });
});

describe('AppSidebar — disparador de reporte en la base', () => {
  it('el botón destacado del footer abre el diálogo de FeedbackWidget', () => {
    renderSidebar('viewer');
    const F = es.feedback.widget;
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: F.button }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('AppSidebar — idioma en el pie solo en mobile (Q1)', () => {
  it('en mobile, con la hoja abierta, el pie ofrece el botón "Idioma"', () => {
    // jsdom no trae ResizeObserver y Radix lo usa al montar la hoja abierta.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    mobileState.value = true;
    renderSidebar('viewer');
    fireEvent.click(screen.getByRole('button', { name: es.common.toggleSidebar }));
    const sheet = screen.getByRole('dialog');
    const footer = sheet.querySelector('[data-sidebar="footer"]');
    expect(footer).not.toBeNull();
    expect(within(footer as HTMLElement).getByRole('button', { name: es.common.language })).toBeInTheDocument();
  });

  it('en escritorio no hay botón "Idioma" en el sidebar (ya está en el header)', () => {
    renderSidebar('viewer');
    expect(screen.queryByRole('button', { name: es.common.language })).toBeNull();
  });
});

describe('AppSidebar — ítem activo resaltado (F2, Q5)', () => {
  it('la ruta activa expone data-active="true" y declara su resaltado v3', () => {
    renderSidebar('viewer');
    const active = screen.getByRole('link', { name: N.dashboard });
    expect(active).toHaveAttribute('data-active', 'true');
    // `data-active:` (v4) no generaba CSS en 3.4: el ítem activo no se veía.
    expect(active).toHaveClass('data-[active=true]:bg-sidebar-accent');
    expect(screen.getByRole('link', { name: N.explore })).toHaveAttribute('data-active', 'false');
  });

  it('el botón del sidebar tiene nombre accesible traducido', () => {
    renderSidebar('viewer');
    expect(es.common.toggleSidebar).toBeTruthy();
    expect(screen.getAllByRole('button', { name: es.common.toggleSidebar }).length).toBeGreaterThan(0);
  });
});
