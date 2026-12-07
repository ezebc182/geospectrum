'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { LogOut, MessageSquarePlus, Moon, MoreHorizontal, Settings, Sun } from 'lucide-react';

import { FeedbackWidget } from '@/components/feedback/FeedbackWidget';
import { LocaleSwitcher } from '@/components/LocaleSwitcher';
import { PRIMARY_TAB_HREFS, useNavRoutes, type NavRoute } from '@/components/nav-routes';
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useSidebar } from '@/components/ui/sidebar';
import { UserAvatar } from '@/components/UserMenu';
import { useAuth } from '@/hooks/use-auth';

const TAB_CLASS =
  'flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-md text-[11px] font-medium leading-tight text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:text-primary data-[active=true]:text-primary';

const SHEET_ROW_CLASS =
  'flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-base text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-accent aria-[current=page]:font-semibold';

/**
 * Navegación principal debajo de md (F2b, design D15-D18): 4 pestañas fijas +
 * "Más" en una hoja inferior. Siempre está en el HTML y se oculta desde md
 * con CSS: sin flash ni diferencias de hidratación.
 */
export function MobileTabBar() {
  const t = useTranslations('nav');
  const tFeedback = useTranslations('feedback.widget');
  const { routes, adminRoutes, isRouteActive } = useNavRoutes();
  const { isMobile } = useSidebar();
  const [moreOpen, setMoreOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  // Lo que en escritorio está en el UserMenu del header (oculto < md).
  const router = useRouter();
  const { user, logout } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const isDark = mounted && resolvedTheme === 'dark';

  const isPrimary = (route: NavRoute) =>
    (PRIMARY_TAB_HREFS as readonly string[]).includes(route.href);
  // Orden de las pestañas = orden de PRIMARY_TAB_HREFS, no el del sidebar.
  const tabs = PRIMARY_TAB_HREFS.map((href) => routes.find((route) => route.href === href)!);
  const moreRoutes = [...routes.filter((route) => !isPrimary(route)), ...adminRoutes];
  const moreIsActive = moreRoutes.some((route) => isRouteActive(route.href));

  return (
    <>
      <nav
        aria-label={t('mobileNav')}
        className="fixed inset-x-0 bottom-0 z-[1050] border-t border-border bg-background/95 pb-safe-inset backdrop-blur supports-[backdrop-filter]:bg-background/80 md:hidden"
      >
        <div className="flex h-16 items-stretch gap-1 px-1">
          {tabs.map((route) => {
            const active = isRouteActive(route.href);
            return (
              <Link
                key={route.href}
                href={route.href}
                aria-current={active ? 'page' : undefined}
                // El ancla del tour solo acá en mobile: en escritorio es única
                // en el sidebar (design D18).
                data-tour-id={isMobile ? route.tourId : undefined}
                className={TAB_CLASS}
              >
                <route.icon className="h-6 w-6 shrink-0" aria-hidden="true" />
                <span className="max-w-full truncate">
                  {route.href === '/spectrograms' ? t('spectrogramsShort') : route.label}
                </span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            data-active={moreIsActive}
            className={TAB_CLASS}
          >
            <MoreHorizontal className="h-6 w-6 shrink-0" aria-hidden="true" />
            <span>{t('more')}</span>
          </button>
        </div>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" aria-describedby={undefined} className="gap-0 p-0">
          <SheetHeader className="pr-14">
            <SheetTitle>{t('more')}</SheetTitle>
          </SheetHeader>
          {user && (
            <div data-testid="more-user" className="mx-2 mb-1 flex items-center gap-3 rounded-md bg-muted/40 px-3 py-2">
              <UserAvatar user={user} className="h-10 w-10" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">{user.name ?? user.email}</p>
                {user.name && <p className="truncate text-xs text-muted-foreground">{user.email}</p>}
              </div>
            </div>
          )}
          <ul className="flex flex-col gap-1 px-2 pb-2">
            {moreRoutes.map((route) => (
              <li key={route.href}>
                {/* SheetClose: la hoja se cierra al navegar. */}
                <SheetClose asChild>
                  <Link
                    href={route.href}
                    aria-current={isRouteActive(route.href) ? 'page' : undefined}
                    className={SHEET_ROW_CLASS}
                  >
                    <route.icon className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    {route.label}
                  </Link>
                </SheetClose>
              </li>
            ))}
            <li>
              <SheetClose asChild>
                <Link
                  href="/settings"
                  aria-current={isRouteActive('/settings') ? 'page' : undefined}
                  className={SHEET_ROW_CLASS}
                >
                  <Settings className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  {t('userMenu.accountSettings')}
                </Link>
              </SheetClose>
            </li>
            <li className="[&_button]:min-h-12 [&_button]:px-3 [&_button]:text-base">
              <LocaleSwitcher showLabel />
            </li>
            <li>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setFeedbackOpen(true);
                }}
                className={SHEET_ROW_CLASS}
              >
                <MessageSquarePlus className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                {tFeedback('button')}
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => setTheme(isDark ? 'light' : 'dark')}
                className={SHEET_ROW_CLASS}
              >
                {isDark ? (
                  <Sun className="h-5 w-5 shrink-0 text-severity-moderate" aria-hidden="true" />
                ) : (
                  <Moon className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                )}
                {isDark ? t('userMenu.lightMode') : t('userMenu.darkMode')}
              </button>
            </li>
            {user && (
              <li className="mt-1 border-t border-border pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    setMoreOpen(false);
                    await logout();
                    router.push('/login');
                  }}
                  className={`${SHEET_ROW_CLASS} text-destructive`}
                >
                  <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
                  {t('userMenu.logout')}
                </button>
              </li>
            )}
          </ul>
        </SheetContent>
      </Sheet>

      {/* En mobile el sidebar no existe (D18): el reporte de feedback se
          dispara desde "Más". En escritorio sigue viviendo en el sidebar. */}
      {isMobile && <FeedbackWidget open={feedbackOpen} onOpenChange={setFeedbackOpen} />}
    </>
  );
}
