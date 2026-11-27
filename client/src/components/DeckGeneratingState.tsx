import { useEffect, useState } from 'react';
import { Clock, HelpCircle, Sparkles } from 'lucide-react';

interface DeckGeneratingStateProps {
  topic: string;
  cardCount: 16 | 24;
}

const cardStyles = [
  { cls: 'deck-card-a', accent: '#60a5fa', z: 'z-10' },
  { cls: 'deck-card-b', accent: '#a78bfa', z: 'z-20' },
  { cls: 'deck-card-c', accent: '#f59e0b', z: 'z-20' },
  { cls: 'deck-card-d', accent: '#34d399', z: 'z-10' },
] as const;

export function DeckGeneratingState({ topic, cardCount }: DeckGeneratingStateProps) {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    setElapsedMs(0);
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 250);
    return () => window.clearInterval(id);
  }, [topic, cardCount]);

  const elapsedSec = Math.floor(elapsedMs / 1000);
  const progress = Math.min(92, Math.max(6, Math.round(92 * (1 - Math.exp(-elapsedMs / 8500)))));

  const captions = [
    `Придумываем ${cardCount} ярких карточек по теме...`,
    'Расставляем теги и отличительные признаки...',
    'Ищем портреты и кадры в образе...',
    'Проверяем уникальность и убираем дубли...',
    'Тасуем колоду и раскладываем на столе...',
  ];
  const captionIndex = Math.floor(elapsedMs / 3500) % captions.length;
  const cleanTopic = topic.trim() || 'Новая тема';

  return (
    <div
      role="status"
      aria-live="polite"
      className="mt-4 overflow-hidden rounded-xl border border-violet-300/15 bg-[#0d1018] p-4 sm:p-5"
      style={{ backgroundImage: 'radial-gradient(ellipse at 50% 0%, rgba(167,139,250,0.12) 0%, rgba(13,16,24,0) 68%)' }}
    >
      <div className="relative mx-auto flex h-24 w-full max-w-[220px] items-center justify-center">
        {cardStyles.map((item, idx) => (
          <div
            key={idx}
            aria-hidden="true"
            className={`absolute flex h-20 w-14 flex-col justify-between overflow-hidden rounded-lg border border-white/15 bg-[#171b26] p-1.5 shadow-lg ${item.cls} ${item.z}`}
          >
            <div className="h-[3px] w-full rounded-full" style={{ backgroundColor: item.accent }} />
            <div className="mx-auto grid h-8 w-8 place-items-center rounded-md border border-white/10 bg-white/[0.04] text-slate-300">
              <HelpCircle size={15} style={{ color: item.accent }} />
            </div>
            <div className="space-y-1">
              <div className="h-1.5 w-full rounded-full bg-white/15" />
              <div className="mx-auto h-1.5 w-2/3 rounded-full bg-white/10" />
            </div>
          </div>
        ))}
      </div>

      <div className="mt-2 text-center">
        <div className="flex items-center justify-center gap-1.5 text-sm font-bold text-white sm:text-base">
          <Sparkles size={15} className="shrink-0 text-violet-300" />
          <span className="truncate">Собираем колоду «{cleanTopic}»</span>
        </div>

        <p key={captionIndex} className="deck-caption-in mt-1.5 min-h-[20px] text-xs font-medium text-violet-200">
          {captions[captionIndex]}
        </p>
      </div>

      <div className="mt-3">
        <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-violet-400 via-fuchsia-300 to-emerald-300 transition-[width] duration-300 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-400">
          <span>
            {elapsedSec > 20
              ? 'Почти готово — подбираем последние портреты...'
              : 'Обычно занимает 10–25 секунд'}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 font-medium text-slate-300 tabular-nums">
            <Clock size={12} className="text-violet-300" />
            Прошло: {elapsedSec} сек
          </span>
        </div>
      </div>
    </div>
  );
}
