import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Crown,
  Eye,
  EyeOff,
  HelpCircle,
  History,
  Send,
  Shuffle,
  SkipForward,
  Target,
  Trophy,
  X,
} from 'lucide-react';
import type { CharacterCard } from '../types';
import type { PartyAnswer, RoomPlayer, RoomState } from '../roomTypes';
import { CardAvatar } from './CardAvatar';

type PartyHudProps = {
  room: RoomState;
  myId: string;
  secretCard: CharacterCard | null;
  secretHidden: boolean;
  onToggleSecretHidden: () => void;
  guessMode: boolean;
  onToggleGuessMode: () => void;
  onPickRandomSecret: () => void;
  onAskQuestion: (text: string) => Promise<boolean>;
  onHostAnswer: (answer: PartyAnswer) => Promise<void>;
  onSkipTurn: () => Promise<void>;
  onNextRound: () => Promise<void>;
  onOpenRoundSummary: () => void;
  showImages: boolean;
  busy: boolean;
};

const answerBadge: Record<PartyAnswer, { label: string; cls: string }> = {
  yes: { label: 'Да', cls: 'border-emerald-300/30 bg-emerald-300/15 text-emerald-200' },
  no: { label: 'Нет', cls: 'border-rose-300/30 bg-rose-300/15 text-rose-200' },
  unsure: { label: 'Не знаю', cls: 'border-amber-300/30 bg-amber-300/15 text-amber-200' },
};

export function sortLeaderboard(players: RoomPlayer[]): RoomPlayer[] {
  return [...players].sort((a, b) => b.score - a.score || Number(b.isHost) - Number(a.isHost));
}

/** Компактная панель режима «Ведущий против всех» над игровым полем. */
export function PartyHud({
  room,
  myId,
  secretCard,
  secretHidden,
  onToggleSecretHidden,
  guessMode,
  onToggleGuessMode,
  onPickRandomSecret,
  onAskQuestion,
  onHostAnswer,
  onSkipTurn,
  onNextRound,
  onOpenRoundSummary,
  showImages,
  busy,
}: PartyHudProps) {
  const [questionText, setQuestionText] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [scoresOpen, setScoresOpen] = useState(false);

  const party = room.party;
  if (!party) return null;

  const me = room.players.find(player => player.id === myId);
  const hostPlayer = room.players.find(player => player.id === party.hostPlayerId);
  const hostDisconnected = !hostPlayer;
  const isPartyHost = party.hostPlayerId === myId;
  const isRoomCreator = Boolean(me?.isHost);
  const turnPlayer = party.turnPlayerId ? room.players.find(player => player.id === party.turnPlayerId) : undefined;
  const isMyTurn = !isPartyHost && party.phase === 'playing' && party.turnPlayerId === myId && !me?.guessUsed;
  const latestEntries = party.history.slice(-2).reverse();
  const fullHistory = [...party.history].reverse();
  const sortedScores = sortLeaderboard(room.players);

  const submitQuestion = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = questionText.trim();
    if (!trimmed || busy) return;
    const ok = await onAskQuestion(trimmed);
    if (ok) setQuestionText('');
  };

  return (
    <section className="mt-2.5 rounded-xl border border-violet-300/20 bg-[#141722]/95 p-2.5 sm:p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
          <span className="rounded-md bg-violet-300/15 px-2 py-0.5 font-bold text-violet-200">
            Раунд {party.roundNumber}
          </span>
          <span className="truncate text-slate-300">
            Ведущий:{' '}
            <strong className="text-white">
              {hostPlayer ? `${hostPlayer.name}${isPartyHost ? ' (вы)' : ''}` : 'вышел из комнаты'}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => { setHistoryOpen(prev => !prev); setScoresOpen(false); }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
              historyOpen ? 'border-violet-300/35 bg-violet-300/15 text-violet-100' : 'border-white/10 text-slate-300 hover:bg-white/[.06]'
            }`}
          >
            <History size={12} />
            <span>История ({party.history.length})</span>
            {historyOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
          <button
            type="button"
            onClick={() => { setScoresOpen(prev => !prev); setHistoryOpen(false); }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
              scoresOpen ? 'border-amber-300/35 bg-amber-300/15 text-amber-100' : 'border-white/10 text-slate-300 hover:bg-white/[.06]'
            }`}
          >
            <Trophy size={12} />
            <span>Очки</span>
          </button>
        </div>
      </div>

      {hostDisconnected && party.phase !== 'round_over' && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300/25 bg-amber-300/10 px-2.5 py-2 text-xs text-amber-100">
          <span>Ведущий покинул игру. Начните новый раунд, чтобы назначить нового ведущего.</span>
          {isRoomCreator && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onNextRound()}
              className="rounded-lg bg-amber-300 px-2.5 py-1 text-xs font-bold text-slate-950 hover:bg-amber-200 disabled:opacity-50"
            >
              Новый раунд
            </button>
          )}
        </div>
      )}

      {party.phase === 'picking' && !hostDisconnected && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[.07] bg-white/[.03] px-2.5 py-2">
          {isPartyHost ? (
            <>
              <p className="text-xs font-medium text-amber-100">
                Ты — Ведущий! Выбери секретного героя на поле или нажми «Случайный»
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={onPickRandomSecret}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-violet-300 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-violet-200 disabled:opacity-50"
              >
                <Shuffle size={13} />
                Случайный герой
              </button>
            </>
          ) : (
            <p className="text-xs text-slate-300">
              Ведущий <strong className="text-white">{hostPlayer?.name}</strong> загадывает героя...
            </p>
          )}
        </div>
      )}

      {party.phase === 'playing' && !hostDisconnected && (
        <div className="mt-2 space-y-2">
          {isPartyHost ? (
            <div className="flex flex-col gap-2 rounded-lg border border-white/[.07] bg-white/[.03] p-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-2">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={onToggleSecretHidden}
                  onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onToggleSecretHidden();
                    }
                  }}
                  aria-label={secretHidden ? 'Показать загаданного героя' : 'Скрыть загаданного героя'}
                  className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-1 py-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300"
                >
                  {secretHidden || !secretCard ? (
                    <span className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
                      <EyeOff size={14} />
                      <span>Секретный герой скрыт</span>
                    </span>
                  ) : (
                    <>
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: secretCard.accentColor }} />
                      <CardAvatar
                        src={showImages ? secretCard.imageUrl : undefined}
                        alt={secretCard.name}
                        size="sm"
                        imageStyle={secretCard.imageStyle}
                        accentColor={secretCard.accentColor}
                        showPlaceholder={showImages}
                      />
                      <span className="truncate text-xs font-bold text-white sm:text-sm">{secretCard.name}</span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onToggleSecretHidden}
                  aria-label={secretHidden ? 'Показать секретного героя' : 'Скрыть секретного героя'}
                  className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  {secretHidden ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                <div className="min-w-0 text-xs text-slate-300">
                  {turnPlayer ? (
                    <span>
                      Спрашивает: <strong className="text-violet-200">{turnPlayer.name}</strong>
                      {party.pendingQuestion && (
                        <span className="ml-1.5 text-white">«{party.pendingQuestion.text}»</span>
                      )}
                    </span>
                  ) : (
                    <span className="text-slate-400">Ожидаем догадки детективов</span>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={busy || !turnPlayer}
                    onClick={() => void onHostAnswer('yes')}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300/30 bg-emerald-300/15 px-2.5 py-1.5 text-xs font-bold text-emerald-100 hover:bg-emerald-300/25 disabled:opacity-40"
                  >
                    <Check size={13} />
                    Да
                  </button>
                  <button
                    type="button"
                    disabled={busy || !turnPlayer}
                    onClick={() => void onHostAnswer('no')}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-300/30 bg-rose-300/15 px-2.5 py-1.5 text-xs font-bold text-rose-100 hover:bg-rose-300/25 disabled:opacity-40"
                  >
                    <X size={13} />
                    Нет
                  </button>
                  <button
                    type="button"
                    disabled={busy || !turnPlayer}
                    onClick={() => void onHostAnswer('unsure')}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300/30 bg-amber-300/15 px-2.5 py-1.5 text-xs font-bold text-amber-100 hover:bg-amber-300/25 disabled:opacity-40"
                  >
                    <HelpCircle size={13} />
                    Не знаю
                  </button>
                  <button
                    type="button"
                    disabled={busy || !turnPlayer}
                    onClick={() => void onSkipTurn()}
                    title="Пропустить ход"
                    aria-label="Пропустить ход"
                    className="grid h-7 w-7 place-items-center rounded-lg border border-white/10 text-slate-300 hover:bg-white/10 disabled:opacity-40"
                  >
                    <SkipForward size={13} />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2 rounded-lg border border-white/[.07] bg-white/[.03] p-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                {isMyTurn ? (
                  <span className="rounded-md border border-emerald-300/35 bg-emerald-300/15 px-2 py-0.5 text-xs font-bold text-emerald-100">
                    Твой ход спрашивать!
                  </span>
                ) : turnPlayer ? (
                  <span className="text-xs text-slate-300">
                    Ход игрока: <strong className="text-white">{turnPlayer.name}</strong>
                    {party.pendingQuestion && (
                      <span className="ml-1.5 text-violet-200">«{party.pendingQuestion.text}»</span>
                    )}
                  </span>
                ) : (
                  <span className="text-xs text-slate-400">Ожидаем решения игроков</span>
                )}

                {isMyTurn && (
                  party.pendingQuestion?.playerId === myId ? (
                    <span className="truncate text-xs text-violet-200">
                      Твой вопрос: «{party.pendingQuestion.text}» (ждём ответ)
                    </span>
                  ) : (
                    <form onSubmit={submitQuestion} className="flex min-w-0 flex-1 gap-1.5">
                      <input
                        value={questionText}
                        onChange={event => setQuestionText(event.target.value)}
                        maxLength={140}
                        placeholder="Задать вопрос (или спроси голосом)..."
                        className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0e1016] px-2.5 py-1 text-xs text-white outline-none placeholder:text-slate-500 focus:border-violet-300/40"
                      />
                      <button
                        type="submit"
                        disabled={busy || !questionText.trim()}
                        aria-label="Отправить вопрос"
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-violet-300/30 bg-violet-300/15 px-2.5 py-1 text-xs font-semibold text-violet-100 hover:bg-violet-300/25 disabled:opacity-40"
                      >
                        <Send size={12} />
                        <span className="hidden sm:inline">Отправить</span>
                      </button>
                    </form>
                  )
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {isRoomCreator && turnPlayer && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onSkipTurn()}
                    title="Пропустить ход"
                    aria-label="Пропустить ход"
                    className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 text-slate-300 hover:bg-white/10 disabled:opacity-40"
                  >
                    <SkipForward size={13} />
                  </button>
                )}
                {me?.guessUsed ? (
                  <button
                    type="button"
                    disabled
                    className="rounded-lg border border-white/10 bg-white/[.04] px-3 py-1.5 text-xs font-semibold text-slate-500"
                  >
                    Попытка использована
                  </button>
                ) : guessMode ? (
                  <button
                    type="button"
                    onClick={onToggleGuessMode}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300/50 bg-amber-300/20 px-3 py-1.5 text-xs font-bold text-amber-100 hover:bg-amber-300/30"
                  >
                    <Target size={13} />
                    Нажми на карточку, чтобы выстрелить · Отмена
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onToggleGuessMode}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-300 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-200 disabled:opacity-50"
                  >
                    <Target size={13} />
                    Назвать героя
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {party.phase === 'round_over' && party.roundResult && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-300/25 bg-emerald-300/10 px-2.5 py-2 text-xs">
          <span className="text-emerald-100">
            Раунд завершён: <strong>{party.roundResult.winnerName}</strong> · герой{' '}
            <strong>«{party.roundResult.secretCardName}»</strong>
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenRoundSummary}
              className="rounded-lg border border-emerald-300/30 bg-emerald-300/15 px-2.5 py-1 text-xs font-semibold text-emerald-100 hover:bg-emerald-300/25"
            >
              Итоги раунда
            </button>
            {(isPartyHost || isRoomCreator) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onNextRound()}
                className="rounded-lg bg-violet-300 px-2.5 py-1 text-xs font-bold text-slate-950 hover:bg-violet-200 disabled:opacity-50"
              >
                Следующий раунд
              </button>
            )}
          </div>
        </div>
      )}

      {latestEntries.length > 0 && !historyOpen && (
        <div className="mt-2 flex flex-col gap-1 border-t border-white/[.06] pt-1.5 text-[11px]">
          {latestEntries.map(entry => {
            const badge = answerBadge[entry.answer];
            return (
              <div key={entry.id} className="flex items-center justify-between gap-2 text-slate-300">
                <span className="min-w-0 truncate">
                  <strong className="text-white">{entry.askerName}:</strong> {entry.question}
                </span>
                <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                  {badge.label}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {historyOpen && (
        <div className="mt-2 max-h-40 space-y-1 overflow-y-auto border-t border-white/[.07] pt-2 text-xs">
          {fullHistory.length === 0 ? (
            <p className="text-slate-500">Вопросов пока не было.</p>
          ) : (
            fullHistory.map(entry => {
              const badge = answerBadge[entry.answer];
              return (
                <div key={entry.id} className="flex items-center justify-between gap-2 rounded-md bg-white/[.025] px-2 py-1 text-slate-300">
                  <span className="min-w-0 flex-1 break-words">
                    <strong className="text-white">{entry.askerName}:</strong> {entry.question}
                  </span>
                  <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                    {badge.label}
                  </span>
                </div>
              );
            })
          )}
        </div>
      )}

      {scoresOpen && (
        <div className="mt-2 space-y-1 border-t border-white/[.07] pt-2 text-xs">
          {sortedScores.map((player, index) => (
            <div key={player.id} className="flex items-center justify-between gap-2 rounded-md bg-white/[.025] px-2 py-1">
              <span className="flex min-w-0 items-center gap-1.5 truncate text-slate-200">
                <span className="w-4 text-[11px] font-bold text-slate-500">{index + 1}.</span>
                {player.isHost && <Crown size={12} className="shrink-0 text-amber-300" />}
                <span className="truncate font-semibold">
                  {player.name}{player.id === myId ? ' (вы)' : ''}
                </span>
                {player.id === party.hostPlayerId && (
                  <span className="rounded bg-violet-300/15 px-1.5 py-0.5 text-[9px] font-bold text-violet-200">Ведущий</span>
                )}
                {player.id !== party.hostPlayerId && player.guessUsed && (
                  <span className="rounded bg-rose-300/15 px-1.5 py-0.5 text-[9px] font-semibold text-rose-200">Без попытки</span>
                )}
              </span>
              <span className="shrink-0 font-bold text-amber-200 tabular-nums">{player.score} очк.</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
