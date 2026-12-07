// @vitest-environment node
/**
 * Contenido de los dos manifests PWA (`public/manifest.{es,en}.webmanifest`)
 * y zona segura de los íconos maskable del kit. Se leen los archivos reales
 * de `public/`: un ícono que falta o con `sizes` distinto a sus píxeles es
 * exactamente lo que Chrome descarta en silencio al instalar.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose: string;
}

interface Manifest {
  id: string;
  name: string;
  short_name: string;
  description: string;
  lang: string;
  dir: string;
  start_url: string;
  scope: string;
  display: string;
  theme_color: string;
  background_color: string;
  icons: ManifestIcon[];
}

function readManifest(locale: 'es' | 'en'): Manifest {
  const file = path.join(PUBLIC_DIR, `manifest.${locale}.webmanifest`);
  return JSON.parse(readFileSync(file, 'utf8')) as Manifest;
}

describe.each(['es', 'en'] as const)('manifest.%s.webmanifest', (locale) => {
  it('declara marca, alcance, modo y colores de marca', () => {
    const m = readManifest(locale);
    expect(m.name).toBe('GeoSpectrum');
    expect(m.short_name).toBe('GeoSpectrum');
    expect(m.id).toBe('/');
    expect(m.start_url).toBe('/');
    expect(m.scope).toBe('/');
    expect(m.display).toBe('standalone');
    expect(m.dir).toBe('ltr');
    expect(m.lang).toBe(locale);
    expect(m.theme_color).toBe('#0A2540');
    // Q3: fondo oscuro de marca para que la splash de Android no salga blanca.
    expect(m.background_color).toBe('#0A2540');
  });

  it('cada ícono existe en public/ y sus dimensiones coinciden con sizes', async () => {
    const m = readManifest(locale);
    expect(m.icons.length).toBeGreaterThan(0);
    for (const icon of m.icons) {
      const file = path.join(PUBLIC_DIR, icon.src);
      expect(existsSync(file), `falta ${icon.src}`).toBe(true);
      const meta = await sharp(file).metadata();
      expect(`${meta.width}x${meta.height}`, icon.src).toBe(icon.sizes);
      expect(icon.type).toBe('image/png');
    }
  });

  it('separa propósitos: ninguna entrada con más de un purpose', () => {
    for (const icon of readManifest(locale).icons) {
      expect(icon.purpose, icon.src).not.toMatch(/\s/);
    }
  });

  it('tiene any y maskable de 192 y 512, y los maskable reutilizan los íconos del kit', () => {
    const icons = readManifest(locale).icons;
    const find = (purpose: string, sizes: string) =>
      icons.find((i) => i.purpose === purpose && i.sizes === sizes);
    expect(find('any', '192x192')).toBeDefined();
    expect(find('any', '512x512')).toBeDefined();
    expect(find('maskable', '192x192')?.src).toBe('/icons/icon-192.png');
    expect(find('maskable', '512x512')?.src).toBe('/icons/icon-512.png');
  });
});

describe('descripciones por idioma', () => {
  it('es y en tienen descripciones distintas', () => {
    expect(readManifest('es').description).toBeTruthy();
    expect(readManifest('en').description).toBeTruthy();
    expect(readManifest('es').description).not.toBe(readManifest('en').description);
  });
});

describe.each([192, 512])('zona segura del ícono maskable icon-%i.png', (side) => {
  it('fuera del círculo del 80% solo hay fondo opaco', async () => {
    const file = path.join(PUBLIC_DIR, 'icons', `icon-${side}.png`);
    const { data, info } = await sharp(file)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(info.width).toBe(side);
    expect(info.height).toBe(side);
    const ch = info.channels;
    const bg = [data[0], data[1], data[2]];
    const center = side / 2;
    const radius = 0.4 * side;
    let outsideOffenders = 0;
    let transparent = 0;
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const i = (y * side + x) * ch;
        if (data[i + 3] !== 255) transparent++;
        // Distancia medida al centro del píxel.
        const d = Math.hypot(x + 0.5 - center, y + 0.5 - center);
        if (d <= radius) continue;
        const off = [0, 1, 2].some((c) => Math.abs(data[i + c] - bg[c]) > 8);
        if (off) outsideOffenders++;
      }
    }
    expect(transparent).toBe(0);
    expect(outsideOffenders).toBe(0);
  });
});
