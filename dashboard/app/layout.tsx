import type { Metadata, Viewport } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { ToastProvider } from '@/components/ui/toast';
import { getLocale, getTranslations } from 'next-intl/server';
import { Familjen_Grotesk, IBM_Plex_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { Providers } from './providers';
import { UserWayWidget } from '@/components/UserWayWidget';
import { toAppLocale } from '@/lib/locale';
import { cn } from '@/lib/utils';

const fontHeading = Familjen_Grotesk({
  subsets: ['latin'],
  variable: '--font-heading',
});
const fontSans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
});
const fontMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
});

// Sin maximumScale/userScalable: bloquear el zoom falla WCAG 1.4.4.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Sin `cover`, env(safe-area-inset-*) vale 0 y los insets de globals.css no hacen nada.
  viewportFit: 'cover',
  themeColor: '#0A2540',
};

export async function generateMetadata(): Promise<Metadata> {
  // El HTML ya es dinámico por locale: acá se elige cuál de los dos
  // manifests estáticos de public/ enlazar.
  const appLocale = toAppLocale(await getLocale());
  const t = await getTranslations('metadata');
  return {
    applicationName: 'GeoSpectrum',
    title: t('title'),
    description: t('description'),
    manifest: `/manifest.${appLocale}.webmanifest`,
    icons: {
      icon: [
        { url: '/favicon.ico', sizes: 'any' },
        { url: '/favicons/favicon-16.png', sizes: '16x16', type: 'image/png' },
        { url: '/favicons/favicon-32.png', sizes: '32x32', type: 'image/png' },
        { url: '/favicons/favicon-48.png', sizes: '48x48', type: 'image/png' },
      ],
      apple: '/icons/apple-touch-icon.png',
    },
    // statusBarStyle 'default': iOS no dibuja debajo de la barra de estado,
    // así que el header no necesita env(safe-area-inset-top).
    appleWebApp: { capable: true, title: 'GeoSpectrum', statusBarStyle: 'default' },
  };
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Locale de formato (es-AR/en-US) resuelto por la cascada de
  // i18n/request.ts — reemplaza el lang="es" hardcodeado.
  const locale = await getLocale();

  return (
    <html
      lang={locale}
      suppressHydrationWarning
      className={cn(fontHeading.variable, fontSans.variable, fontMono.variable)}
    >
      <body className="font-sans antialiased">
        {/* El provider de mensajes va POR FUERA de Providers (Decision 1):
            los diccionarios no dependen de theme/auth/tooltip. Sin props:
            hereda locale, messages y formats del request config server. */}
        <NextIntlClientProvider>
          {/* Dentro del provider de i18n: el toast recibe CLAVES y las
              traduce al renderizar (ver lib/toast-queue.ts). */}
          <ToastProvider>
            <Providers>{children}</Providers>
          </ToastProvider>
        </NextIntlClientProvider>
        {/* Widget de accesibilidad, en el layout RAÍZ para que cargue en todo
            el sitio (landing pública, login y dashboard). Sin la var de
            entorno no renderiza nada. */}
        <UserWayWidget />
      </body>
    </html>
  );
}
