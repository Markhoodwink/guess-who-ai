import { memo, useEffect, useRef, useState } from 'react';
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
  priority?: boolean;
};

const iconBackdrop = 'bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.06),rgba(12,14,20,0.96))]';

export const CardAvatar = memo(function CardAvatar({ src, alt, size, imageStyle, variant = 'thumbnail', accentColor, crossed = false, compact = false, showPlaceholder = false, portraitFrame = false, priority = false }: CardAvatarProps) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    setFailed(false);
    setLoaded(Boolean(imgRef.current?.complete && imgRef.current.naturalWidth > 0));
  }, [src]);

  if (!src && !showPlaceholder) return null;

  const initials = alt.trim().split(/\s+/u).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('ru');
  const portrait = imageStyle === 'portrait';

  if (variant === 'grid') {
    const isPortraitFrame = portraitFrame || portrait;
    const frameHeight = isPortraitFrame
      ? compact ? 'h-28 sm:h-32' : 'h-36 sm:h-40'
      : compact ? 'h-20 sm:h-24' : 'h-24 sm:h-32';
    const frameClasses = `relative -mx-3 mb-3 w-[calc(100%+1.5rem)] overflow-hidden ring-1 ring-inset ring-white/[0.07] sm:-mx-4 sm:mb-4 sm:w-[calc(100%+2rem)] ${frameHeight}`;

    if (!src || failed) {
      return <div aria-hidden="true" className={`${frameClasses} grid place-items-center ${iconBackdrop}`}>
        <span className="absolute inset-0 opacity-[.12]" style={{ background: `radial-gradient(ellipse at center, ${accentColor || '#8b7cf6'} 0%, transparent 72%)` }} />
        <span className="relative grid h-11 w-11 place-items-center rounded-full border text-sm font-bold tracking-wide sm:h-14 sm:w-14 sm:text-base" style={{ color: `${accentColor || '#8b7cf6'}dd`, borderColor: `${accentColor || '#8b7cf6'}44`, backgroundColor: `${accentColor || '#8b7cf6'}12` }}>{initials}</span>
      </div>;
    }

    if (portrait) return <div className={`${frameClasses} ${iconBackdrop}`}>
      {!loaded && <span aria-hidden="true" className="absolute inset-0 animate-pulse bg-gradient-to-r from-white/[0.03] via-white/[0.08] to-white/[0.03]" />}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : undefined}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`h-full w-full object-cover object-[50%_20%] transition-[opacity,transform] duration-300 ${loaded ? (crossed ? 'opacity-35' : 'opacity-100 group-hover:scale-[1.03]') : 'opacity-0'}`}
      />
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#12121a] via-[#12121a]/40 to-transparent" />
    </div>;

    const artClasses = 'h-full w-full object-contain p-2';
    return <div className={`${frameClasses} ${iconBackdrop}`}>
      {!loaded && <span aria-hidden="true" className="absolute inset-0 animate-pulse bg-gradient-to-r from-white/[0.03] via-white/[0.08] to-white/[0.03]" />}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : undefined}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`${artClasses} transition-opacity duration-300 ${loaded ? (crossed ? 'opacity-35' : 'opacity-100') : 'opacity-0'}`}
      />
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
    ? 'object-cover object-[50%_20%]'
    : imageStyle === 'card' || imageStyle === 'wide' ? 'object-contain p-2' : 'object-contain p-1';
  return <div className={avatarFrame}>
    {!loaded && <span aria-hidden="true" className="absolute inset-0 animate-pulse bg-gradient-to-r from-white/[0.03] via-white/[0.08] to-white/[0.03]" />}
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(true)}
      className={`h-full w-full ${fit} transition-opacity duration-300 ${loaded ? (crossed ? 'opacity-35' : 'opacity-100') : 'opacity-0'}`}
    />
  </div>;
});
