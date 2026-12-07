'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Activity, MessageSquarePlus } from 'lucide-react';

import { FeedbackWidget } from '@/components/feedback/FeedbackWidget';
import { LiveIndicator } from '@/components/LiveIndicator';
import { useNavRoutes } from '@/components/nav-routes';
import { useLiveEvents } from '@/hooks/use-live-events';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar';

export function AppSidebar() {
  const t = useTranslations('nav');
  const tFeedback = useTranslations('feedback.widget');
  // Disparador del reporte: vive acá (base del sidebar) en vez de un botón
  // flotante propio del widget, que ahora es controlado desde afuera.
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  // Estado del stream compartido con la cartelera del globo. Fuera del
  // provider devuelve 'offline' en vez de romper (ver useLiveEvents).
  const { status: liveStatus } = useLiveEvents();
  const { routes, adminRoutes, isRouteActive } = useNavRoutes();
  const { isMobile } = useSidebar();

  // Debajo de md la navegación es la barra inferior (F2b, design D18): sin
  // sidebar ni hoja lateral. Corta también el atajo Ctrl+B a la hoja.
  if (isMobile) return null;

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-2 py-1.5">
          <Activity className="h-5 w-5 shrink-0 text-sidebar-primary" />
          <span className="font-heading text-sm font-semibold tracking-tight text-sidebar-foreground group-data-[collapsible=icon]:hidden">
            GeoSpectrum
          </span>
        </div>
        {/* Estado del stream de eventos (PR-W4). Va en el header y no en un
            grupo propio para que el punto siga visible con el sidebar
            colapsado; el texto se oculta con la misma utilidad de grupo que
            usa "GeoSpectrum" arriba, y el title del indicador lo cubre. */}
        <div className="px-2 pb-1.5">
          <LiveIndicator
            status={liveStatus}
            className="group-data-[collapsible=icon]:justify-center"
            labelClassName="group-data-[collapsible=icon]:hidden"
          />
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>{t('groupMonitoring')}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {routes.map((route) => (
                <SidebarMenuItem key={route.href}>
                  <SidebarMenuButton asChild isActive={isRouteActive(route.href)} tooltip={route.label}>
                    <Link href={route.href} data-tour-id={route.tourId}>
                      <route.icon />
                      <span>{route.label}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {adminRoutes.length > 0 && (
          <SidebarGroup>
            <SidebarGroupLabel>{t('groupAdmin')}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {adminRoutes.map((route) => (
                  <SidebarMenuItem key={route.href}>
                    <SidebarMenuButton
                      asChild
                      isActive={isRouteActive(route.href)}
                      tooltip={route.label}
                    >
                      <Link href={route.href}>
                        <route.icon />
                        <span>{route.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={() => setFeedbackOpen(true)}
              tooltip={tFeedback('button')}
              className="bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90 hover:text-sidebar-primary-foreground active:bg-sidebar-primary/90 active:text-sidebar-primary-foreground"
            >
              <MessageSquarePlus />
              <span>{tFeedback('button')}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

      <FeedbackWidget open={feedbackOpen} onOpenChange={setFeedbackOpen} />
    </Sidebar>
  );
}
