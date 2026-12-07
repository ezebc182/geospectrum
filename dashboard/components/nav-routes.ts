'use client';

import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  Antenna,
  Compass,
  Gauge,
  Globe2,
  LineChart,
  MessageSquare,
  RadioTower,
  UserCheck,
} from 'lucide-react';

import { useAuth } from '@/hooks/use-auth';

export interface NavRoute {
  href: string;
  label: string;
  icon: typeof Gauge;
  /** Ancla del tour de onboarding (Decision 7 de email-invitations):
   * atributo semántico propio sobre el elemento real, nunca clases CSS. */
  tourId?: string;
}

const ADMIN_ROLES = ['admin', 'superadmin'];

/** Pestañas fijas de la barra inferior mobile (design D15); el resto va a "Más". */
export const PRIMARY_TAB_HREFS = ['/', '/spectrograms', '/globe', '/explore'] as const;

/**
 * Fuente única de la navegación (sidebar de escritorio y barra inferior
 * mobile). Labels resueltas por hook (design i18n, Decision 5: t() vive en
 * componentes/hooks, nunca en constantes de módulo).
 */
export function useNavRoutes() {
  const pathname = usePathname();
  const { user } = useAuth();
  const t = useTranslations('nav');
  const isAdmin = user !== null && ADMIN_ROLES.includes(user.role);

  const routes: NavRoute[] = [
    { href: '/', label: t('dashboard'), icon: Gauge },
    { href: '/explore', label: t('explore'), icon: Compass },
    { href: '/spectrograms', label: t('spectrograms'), icon: RadioTower },
    { href: '/stations', label: t('stations'), icon: Antenna },
    { href: '/globe', label: t('globe'), icon: Globe2, tourId: 'nav-globe' },
    { href: '/analytics', label: t('analytics'), icon: LineChart },
    // Tablero de feedback: para TODOS los autenticados (lo que cambia por rol
    // es la interactividad, no la visibilidad) — por eso NO va en adminRoutes.
    { href: '/feedback', label: t('feedback'), icon: MessageSquare },
  ];

  // Rutas de administración: sólo visibles para admin+. El gate real de
  // permisos vive en el backend (require_min_role); esto es no mostrar
  // puertas que la API va a cerrar igual. "Accesos" unifica lista de espera
  // e invitaciones en una sola página con pestañas (pulido post-QA).
  const adminRoutes: NavRoute[] = isAdmin
    ? [{ href: '/admin/access', label: t('access'), icon: UserCheck }]
    : [];

  /** La entrada queda marcada también en las subrutas (`/stations/CI.USC..BHZ`
   *  mantiene "Estaciones" activo). La comparación exacta se conserva para `/`,
   *  que si no quedaría activa en toda la app. */
  const isRouteActive = (href: string) =>
    href === '/' ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  return { routes, adminRoutes, isRouteActive };
}
