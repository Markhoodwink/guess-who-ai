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

export function CardAvatar({ src, alt, size, imageStyle, variant = 'thumbnail', accentColor, crossed = false, compact = false, showPlaceholder = false, portraitFrame = false }: CardAvatarProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if ((!src || failed) && !(variant === 'grid' && showPlaceholder)) return null;

  if (variant === 'grid') {
    const isPortraitFrame = portraitFrame || imageStyle === 'portrait';
    const frameHeight = isPortraitFrame ? compact ? 'h-[5.5rem] sm:h-[6.5rem]' : 'h-28 sm:h-36' : compact ? 'h-20 sm:h-24' : 'h-24 sm:h-32';
    if (!src || failed) {
      const initials = alt.trim().split(/\s+/u).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('ru');
      return <div aria-hidden="true" className={`relative -mx-3 -mt-3 mb-3 grid w-[calc(100%+1.5rem)] place-items-center overflow-hidden bg-[#0d1017] sm:-mx-4 sm:-mt-4 sm:mb-4 sm:w-[calc(100%+2rem)] ${frameHeight}`}>
        <span className="absolute inset-0 opacity-[.12]" style={{ background: `radial-gradient(ellipse at center, ${accentColor || '#8b7cf6'} 0%, transparent 72%)` }} />
        <span className="relative grid h-11 w-11 place-items-center rounded-full border text-sm font-bold tracking-wide sm:h-14 sm:w-14 sm:text-base" style={{ color: `${accentColor || '#8b7cf6'}dd`, borderColor: `${accentColor || '#8b7cf6'}44`, backgroundColor: `${accentColor || '#8b7cf6'}12` }}>{initials}</span>
      </div>;
    }
    const wrapperClasses = `relative -mx-3 -mt-3 mb-3 w-[calc(100%+1.5rem)] overflow-hidden sm:-mx-4 sm:-mt-4 sm:mb-4 sm:w-[calc(100%+2rem)] ${frameHeight}`;
    if (imageStyle === 'portrait') return <div className={`${wrapperClasses} bg-[#0c0e14]`}>
      <img src={src} alt="" aria-hidden="true" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-30 blur-md" />
      <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`relative z-[1] h-full w-full object-contain ${crossed ? 'grayscale opacity-35' : ''}`} />
    </div>;
    const artClasses = imageStyle === 'card' ? 'object-contain p-1.5' : imageStyle === 'wide' ? 'object-cover object-center' : 'object-cover';
    return <div className={wrapperClasses} style={imageStyle === 'card' ? { background: `radial-gradient(ellipse at 50% 35%, ${accentColor || '#8b7cf6'}44, #0d1017 75%)` } : undefined}>
      <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`h-full w-full ${artClasses} ${crossed ? 'grayscale opacity-35' : ''}`} />
    </div>;
  }

  const dimensions = size === 'lg'
    ? imageStyle === 'wide' ? 'h-24 w-44 sm:h-28 sm:w-52' : 'h-28 w-24 sm:h-32 sm:w-28'
    : imageStyle === 'wide' ? 'h-10 w-16' : 'h-11 w-11';
  const fit = imageStyle === 'card' ? 'object-contain p-1' : imageStyle === 'portrait' ? 'object-cover object-[50%_18%]' : imageStyle === 'wide' ? 'object-cover object-center' : 'object-contain p-1';
  if (imageStyle === 'portrait') return <div className={`${dimensions} relative shrink-0 overflow-hidden rounded-xl border border-white/[.08] bg-[#0c0e14]`}>
    <img src={src} alt="" aria-hidden="true" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-25 blur-md" />
    <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="relative z-[1] h-full w-full object-contain" />
  </div>;
  return <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`${dimensions} shrink-0 rounded-xl border border-white/[.08] bg-[#0d1017] ${fit}`} />;
}
