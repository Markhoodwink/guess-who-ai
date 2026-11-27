import { useEffect, useState } from 'react';
import type { CharacterCard } from '../types';

type CardAvatarProps = {
  src?: string;
  alt: string;
  size: 'sm' | 'lg';
  imageStyle?: CharacterCard['imageStyle'];
  variant?: 'thumbnail' | 'grid';
  accentColor?: string;
  crossed?: boolean;
  compact?: boolean;
  showPlaceholder?: boolean;
  portraitFrame?: boolean;
};

const iconBackdrop = 'bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.06),rgba(12,14,20,0.96))]';

export function CardAvatar({ src, alt, size, imageStyle, variant = 'thumbnail', accentColor, crossed = false, compact = false, showPlaceholder = false, portraitFrame = false }: CardAvatarProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);

  if (!src && !showPlaceholder) return null;

  const initials = alt.trim().split(/\s+/u).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('ru');
  const portrait = imageStyle === 'portrait';

  if (variant === 'grid') {
    const isPortraitFrame = portraitFrame || portrait;
    const frameHeight = isPortraitFrame
      ? compact ? 'h-28 sm:h-32' : 'h-36 sm:h-40'
      : compact ? 'h-20 sm:h-24' : 'h-24 sm:h-32';
    const frameClasses = `relative -mx-3 mb-3 w-[calc(100%+1.5rem)] overflow-hidden sm:-mx-4 sm:mb-4 sm:w-[calc(100%+2rem)] ${frameHeight}`;

    if (!src || failed) {
      return <div aria-hidden="true" className={`${frameClasses} grid place-items-center ${iconBackdrop}`}>
        <span className="absolute inset-0 opacity-[.12]" style={{ background: `radial-gradient(ellipse at center, ${accentColor || '#8b7cf6'} 0%, transparent 72%)` }} />
        <span className="relative grid h-11 w-11 place-items-center rounded-full border text-sm font-bold tracking-wide sm:h-14 sm:w-14 sm:text-base" style={{ color: `${accentColor || '#8b7cf6'}dd`, borderColor: `${accentColor || '#8b7cf6'}44`, backgroundColor: `${accentColor || '#8b7cf6'}12` }}>{initials}</span>
      </div>;
    }

    if (portrait) return <div className={`${frameClasses} ${iconBackdrop}`}>
      <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`h-full w-full object-cover object-[50%_18%] ${crossed ? 'grayscale opacity-35' : ''}`} />
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#12151f] via-transparent to-transparent" />
    </div>;

    const artClasses = 'h-full w-full object-contain p-2';
    return <div className={`${frameClasses} ${iconBackdrop}`}>
      <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`${artClasses} ${crossed ? 'grayscale opacity-35' : ''}`} />
    </div>;
  }

  const dimensions = size === 'lg'
    ? imageStyle === 'wide' ? 'h-24 w-44 sm:h-28 sm:w-52' : 'h-28 w-24 sm:h-32 sm:w-28'
    : imageStyle === 'wide' ? 'h-10 w-16' : 'h-11 w-11';
  const avatarFrame = `${dimensions} relative shrink-0 overflow-hidden rounded-xl border border-white/[.08] ${iconBackdrop}`;

  if (!src || failed) return <div aria-hidden="true" className={`${avatarFrame} grid place-items-center`}>
    <span className="grid h-7 w-7 place-items-center rounded-full border text-[10px] font-bold tracking-wide sm:h-9 sm:w-9 sm:text-xs" style={{ color: `${accentColor || '#8b7cf6'}dd`, borderColor: `${accentColor || '#8b7cf6'}44`, backgroundColor: `${accentColor || '#8b7cf6'}12` }}>{initials}</span>
  </div>;

  const fit = portrait
    ? 'object-cover object-[50%_18%]'
    : imageStyle === 'card' || imageStyle === 'wide' ? 'object-contain p-2' : 'object-contain p-1';
  return <div className={avatarFrame}>
    <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`h-full w-full ${fit} ${crossed ? 'grayscale opacity-35' : ''}`} />
  </div>;
}
