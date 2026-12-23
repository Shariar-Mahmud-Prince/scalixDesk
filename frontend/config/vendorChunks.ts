/** Match the installed package, excluding pnpm's peer-dependency directory names. */
export function vendorChunk(id: string): string | undefined {
  const segments = id.replace(/\\/g, '/').split('node_modules/');
  if (segments.length < 2) return undefined;
  const packagePath = segments.at(-1)!;
  if (['react/', 'react-dom/', 'react-router/', 'react-router-dom/', 'scheduler/'].some((prefix) => packagePath.startsWith(prefix))) {
    return 'vendor-react';
  }
  if (['@tanstack/react-query/', '@tanstack/query-core/', 'axios/', 'zustand/'].some((prefix) => packagePath.startsWith(prefix))) {
    return 'vendor-data';
  }
  if (packagePath.startsWith('@dnd-kit/')) return 'vendor-dnd';
  if (packagePath.startsWith('lucide-react/')) return 'vendor-icons';
  if (packagePath.startsWith('@capacitor/')) return 'vendor-capacitor';
  return undefined;
}
