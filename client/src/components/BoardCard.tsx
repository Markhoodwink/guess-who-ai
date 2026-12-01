import { memo } from 'react';
import { Info, LoaderCircle, RefreshCw, Shuffle } from 'lucide-react';
import type { CharacterCard } from '../types';
import { CardAvatar } from './CardAvatar';

type BoardCardProps = {
  card: CharacterCard;
  index: number;
  isCrossed: boolean;
  busyAction?: 'photo' | 'replace';
  canEditAiCards: boolean;
  showGridMedia: boolean;
  portraitGridMedia: boolean;
  compact: boolean;
  onToggleCrossed: (id: string) => void;
  onOpenDetails: (card: CharacterCard) => void;
  onNextPhoto: (card: CharacterCard) => void;
  onReplaceCard: (card: CharacterCard) => void;
};

/** Мемоизированная карточка персонажа на игровом поле для изоляции перерисовок. */
export const BoardCard = memo(function BoardCard({
  card,
  index,
  isCrossed,
  busyAction,
  canEditAiCards,
  showGridMedia,
  portraitGridMedia,
  compact,
  onToggleCrossed,
  onOpenDetails,
  onNextPhoto,
  onReplaceCard,
}: BoardCardProps) {
  return (
    <article
      role="button"
      tabIndex={0}
      aria-label={`${card.name}${isCrossed ? ', вычеркнут' : ''}`}
      aria-pressed={isCrossed}
      onClick={() => onToggleCrossed(card.id)}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onToggleCrossed(card.id);
        }
      }}
      className={`group relative min-h-[142px] cursor-pointer select-none overflow-hidden rounded-xl border p-3 transition-[transform,opacity,border-color] duration-200 sm:min-h-[166px] sm:p-4 ${
        isCrossed
          ? 'scale-[.98] border-white/[.04] bg-[#111319]/60 opacity-40'
          : 'border-white/[.085] bg-[#151821]/90 hover:-translate-y-0.5 hover:border-white/20 hover:bg-[#1a1e29]'
      }`}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[3px]" style={{ backgroundColor: card.accentColor }} />
      <div className="pointer-events-none absolute right-2 top-2 z-20 flex items-center gap-1">
        {canEditAiCards && (
          <div
            className={`flex items-center gap-1 transition-opacity duration-200 ${
              busyAction
                ? 'pointer-events-auto opacity-100'
                : 'touch-action-visible pointer-events-auto opacity-75 sm:pointer-events-none sm:opacity-0 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 sm:group-focus-within:pointer-events-auto sm:group-focus-within:opacity-100'
            }`}
          >
            <button
              type="button"
              title="Другое фото"
              aria-label={`Другое фото: ${card.name}`}
              disabled={Boolean(busyAction)}
              onClick={event => {
                event.stopPropagation();
                onNextPhoto(card);
              }}
              className="grid h-7 w-7 place-items-center rounded-full border border-white/15 bg-black/65 text-white/90 hover:bg-black/85 disabled:opacity-60"
            >
              {busyAction === 'photo' ? <LoaderCircle size={13} className="animate-spin" /> : <RefreshCw size={13} />}
            </button>
            <button
              type="button"
              title="Заменить карточку"
              aria-label={`Заменить карточку: ${card.name}`}
              disabled={Boolean(busyAction)}
              onClick={event => {
                event.stopPropagation();
                onReplaceCard(card);
              }}
              className="grid h-7 w-7 place-items-center rounded-full border border-white/15 bg-black/65 text-white/90 hover:bg-black/85 disabled:opacity-60"
            >
              {busyAction === 'replace' ? <LoaderCircle size={13} className="animate-spin" /> : <Shuffle size={13} />}
            </button>
          </div>
        )}
        {Boolean(card.dossier?.facts?.length || card.dossier?.summary) && (
          <button
            type="button"
            aria-label={`Досье: ${card.name}`}
            onClick={event => {
              event.stopPropagation();
              onOpenDetails(card);
            }}
            className="pointer-events-auto grid h-7 w-7 place-items-center rounded-full border border-white/15 bg-black/55 text-white/90 hover:bg-black/75"
          >
            <Info size={14} />
          </button>
        )}
      </div>
      <CardAvatar
        src={showGridMedia ? card.imageUrl : undefined}
        alt={card.name}
        size="lg"
        variant="grid"
        imageStyle={card.imageStyle}
        accentColor={card.accentColor}
        crossed={isCrossed}
        compact={compact}
        showPlaceholder={showGridMedia}
        portraitFrame={portraitGridMedia}
        priority={index < 4}
      />
      <div className="mb-3 mt-1 pr-7">
        <div className="min-w-0">
          <h3 className={`text-sm font-bold leading-tight text-slate-100 sm:text-base ${isCrossed ? 'line-through decoration-rose-300/80 decoration-2' : ''}`}>
            {card.name}
          </h3>
          <p className="mt-1.5 text-[10px] font-medium text-slate-400 sm:text-xs">{card.tagline}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        {card.tags.map(tag => (
          <span key={tag} className="rounded-md border border-white/[.055] bg-white/[.045] px-1.5 py-1 text-[9px] text-slate-400 sm:text-[10px]">
            {tag}
          </span>
        ))}
      </div>
      {isCrossed && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <span className="rotate-[-12deg] rounded border border-rose-200/30 bg-rose-950/60 px-2 py-1 text-[9px] font-bold uppercase tracking-widest text-rose-200">
            Исключён
          </span>
        </div>
      )}
    </article>
  );
});
