import { describe, expect, it } from 'vitest';
import { vendorChunk } from '../../config/vendorChunks';

describe('production vendor chunk classification', () => {
  it('does not classify dnd-kit as React because its pnpm peer directory contains react-dom', () => {
    const id = '/app/node_modules/.pnpm/@dnd-kit+core@6.3.1_react-dom@19.2.3_react@19.2.3/node_modules/@dnd-kit/core/dist/core.esm.js';
    expect(vendorChunk(id)).toBe('vendor-dnd');
    expect(vendorChunk(id.replaceAll('/', '\\'))).toBe('vendor-dnd');
  });

  it('keeps React, router, and scheduler in the same runtime chunk', () => {
    for (const name of ['react', 'react-dom', 'react-router', 'react-router-dom', 'scheduler']) {
      expect(vendorChunk(`/app/node_modules/.pnpm/${name}@19/node_modules/${name}/index.js`)).toBe('vendor-react');
    }
  });

  it('uses actual package names for other vendors and leaves application files alone', () => {
    expect(vendorChunk('/app/node_modules/lucide-react/dist/index.js')).toBe('vendor-icons');
    expect(vendorChunk('/app/node_modules/@tanstack/query-core/build/index.js')).toBe('vendor-data');
    expect(vendorChunk('/app/node_modules/@capacitor/core/dist/index.js')).toBe('vendor-capacitor');
    expect(vendorChunk('/app/src/react-dom-utils.ts')).toBeUndefined();
  });
});
