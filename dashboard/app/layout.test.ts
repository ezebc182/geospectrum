// @vitest-environment node
/**
 * `viewport` y `generateMetadata` del layout raíz (D8): manifest por idioma,
 * marca en el título, íconos del kit PWA y zoom sin bloquear (WCAG 1.4.4).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/messages/en.json';
import es from '@/messages/es.json';

const currentLocale = vi.hoisted(() => ({ value: 'es-AR' }));

vi.mock('next-intl/server', () => ({
  getLocale: async () => currentLocale.value,
  getTranslations: async (namespace: string) => {
    const dict = (currentLocale.value.startsWith('en') ? en : es) as unknown as Record<
      string,
      Record<string, string>
    >;
    return (key: string) => dict[namespace][key];
  },
}));

// next/font/google solo funciona dentro del compilador de Next.
vi.mock('next/font/google', () => {
  const font = () => ({ variable: 'font-var', className: 'font-class' });
  return { Familjen_Grotesk: font, IBM_Plex_Sans: font, JetBrains_Mono: font };
});
vi.mock('./providers', () => ({ Providers: () => null }));
vi.mock('@/components/UserWayWidget', () => ({ UserWayWidget: () => null }));
vi.mock('@/components/ui/toast', () => ({ ToastProvider: () => null }));

import { generateMetadata, viewport } from './layout';

describe('viewport del layout raíz', () => {
  it('declara ancho de dispositivo, viewport-fit cover y theme-color de marca', () => {
    expect(viewport).toMatchObject({
      width: 'device-width',
      initialScale: 1,
      viewportFit: 'cover',
      themeColor: '#0A2540',
    });
  });

  it('no bloquea el zoom', () => {
    expect(viewport).not.toHaveProperty('maximumScale');
    expect(viewport).not.toHaveProperty('userScalable');
  });
});

describe('generateMetadata del layout raíz', () => {
  beforeEach(() => {
    currentLocale.value = 'es-AR';
  });

  it.each([
    ['en-US', '/manifest.en.webmanifest'],
    ['es-AR', '/manifest.es.webmanifest'],
    // Un idioma no soportado cae en español (misma regla que toAppLocale).
    ['fr-FR', '/manifest.es.webmanifest'],
  ])('con locale %s enlaza %s', async (locale, manifest) => {
    currentLocale.value = locale;
    const metadata = await generateMetadata();
    expect(metadata.manifest).toBe(manifest);
  });

  it('título y descripción traducidos, con la marca y sin "Dashboard"', async () => {
    const metaEs = await generateMetadata();
    expect(metaEs.title).toBe(es.metadata.title);
    expect(metaEs.description).toBe(es.metadata.description);
    expect(String(metaEs.title)).toContain('GeoSpectrum');
    expect(String(metaEs.title)).not.toContain('Dashboard');

    currentLocale.value = 'en-US';
    const metaEn = await generateMetadata();
    expect(metaEn.title).toBe(en.metadata.title);
    expect(metaEn.description).toBe(en.metadata.description);
  });

  it('declara appleWebApp, apple-touch-icon y los favicons del kit', async () => {
    const metadata = await generateMetadata();
    expect(metadata.appleWebApp).toEqual({
      capable: true,
      title: 'GeoSpectrum',
      statusBarStyle: 'default',
    });
    const icons = metadata.icons as { icon: { url: string }[]; apple: string };
    expect(icons.apple).toBe('/icons/apple-touch-icon.png');
    expect(icons.icon.map((i) => i.url)).toEqual([
      '/favicon.ico',
      '/favicons/favicon-16.png',
      '/favicons/favicon-32.png',
      '/favicons/favicon-48.png',
    ]);
  });
});

describe('globals.css', () => {
  it('el body respeta los insets laterales (muesca en horizontal)', () => {
    const css = readFileSync(path.join(__dirname, 'globals.css'), 'utf8');
    const body = css.match(/\bbody\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(body).toMatch(/padding-left:\s*env\(safe-area-inset-left\)/);
    expect(body).toMatch(/padding-right:\s*env\(safe-area-inset-right\)/);
  });
});
