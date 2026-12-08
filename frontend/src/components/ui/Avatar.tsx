import { useState } from 'react';
import { getInitials } from '../../lib/format';
import { resolveAssetUrl } from '../../lib/api';

interface AvatarProps {
  name: string;
  color?: string;
  avatarUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZES = {
  xs: 'h-5 w-5 text-[10px]',
  sm: 'h-6 w-6 text-[11px]',
  md: 'h-8 w-8 text-xs',
  lg: 'h-10 w-10 text-sm',
  xl: 'h-20 w-20 text-xl',
};

export function Avatar({ name, color = '#4f46e5', avatarUrl, size = 'md', className = '' }: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const resolvedUrl = resolveAssetUrl(avatarUrl);

  if (resolvedUrl && !imgFailed) {
    return (
      <img
        src={resolvedUrl}
        alt={name}
        title={name}
        onError={() => setImgFailed(true)}
        className={`inline-block shrink-0 rounded-full object-cover shadow-xs select-none ${SIZES[size]} ${className}`}
      />
    );
  }

  return (
    <span
      title={name}
      style={{ backgroundColor: color }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white shadow-xs select-none ${SIZES[size]} ${className}`}
    >
      {getInitials(name)}
    </span>
  );
}
