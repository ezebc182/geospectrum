// @vitest-environment node
import { describe, expect, it } from 'vitest';
import nextConfig from './next.config';

describe('next.config headers', () => {
  it('la página del enlace compartido declara Referrer-Policy: no-referrer', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const rule = rules.find((r) => r.source === '/spectrograms/shared');
    expect(rule?.headers).toContainEqual({ key: 'Referrer-Policy', value: 'no-referrer' });
  });
});
