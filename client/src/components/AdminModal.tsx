import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, LoaderCircle, Lock, LogOut, RefreshCw, ShieldCheck, Sparkles, Trash2, X } from 'lucide-react';
import type { CharacterCard, CommunityDeck, CommunitySubmission, Deck } from '../types';
import { CardAvatar } from './CardAvatar';

const ADMIN_SESSION_KEY = 'guess-who-admin-password';

interface AdminModalProps {
  open: boolean;
  onClose: () => void;
  activeDeck: Deck;
  onCommunityUpdated: () => Promise<void>;
}

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function AdminModal({ open, onClose, activeDeck, onCommunityUpdated }: AdminModalProps) {
  const [password, setPassword] = useState(() => sessionStorage.getItem(ADMIN_SESSION_KEY) || '');
  const [unlocked, setUnlocked] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [tab, setTab] = useState<'submissions' | 'published'>('submissions');
  const [submissions, setSubmissions] = useState<CommunitySubmission[]>([]);
  const [published, setPublished] = useState<CommunityDeck[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [titleEdits, setTitleEdits] = useState<Record<string, string>>({});
  const [directTitle, setDirectTitle] = useState(activeDeck.theme);
  const [photoBusyKey, setPhotoBusyKey] = useState<string | null>(null);
  const triedPhotosRef = useRef<Record<string, string[]>>({});

  useEffect(() => {
    setDirectTitle(activeDeck.theme);
  }, [activeDeck.id, activeDeck.theme]);

  const fetchOverview = async (pwd: string) => {
    const response = await fetch('/api/admin/overview', {
      headers: { 'x-admin-password': pwd },
    });
    const data = (await response.json()) as {
      submissions?: CommunitySubmission[];
      published?: CommunityDeck[];
      error?: string;
    };
    if (!response.ok) throw new Error(data.error || 'Не удалось загрузить данные модерации.');
    setSubmissions(data.submissions || []);
    setPublished(data.published || []);
  };

  const verifyAndUnlock = async (pwd: string) => {
    if (!pwd.trim()) return;
    setAuthLoading(true);
    setAuthError('');
    try {
      const response = await fetch('/api/admin/verify', {
        method: 'POST',
        headers: { 'x-admin-password': pwd },
      });
      const data = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) {
        sessionStorage.removeItem(ADMIN_SESSION_KEY);
        setUnlocked(false);
        throw new Error(data.error || 'Неверный пароль.');
      }
      sessionStorage.setItem(ADMIN_SESSION_KEY, pwd);
      setUnlocked(true);
      await fetchOverview(pwd);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Ошибка входа.');
    } finally {
      setAuthLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setActionError('');
    const saved = sessionStorage.getItem(ADMIN_SESSION_KEY);
    if (saved && !unlocked) {
      setPassword(saved);
      void verifyAndUnlock(saved);
    } else if (unlocked && saved) {
      void fetchOverview(saved).catch(() => {});
    }
  }, [open]);

  if (!open) return null;

  const logout = () => {
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
    setUnlocked(false);
    setPassword('');
    setSubmissions([]);
    setPublished([]);
    setAuthError('');
  };

  const toggleExpanded = (id: string) => {
    setExpandedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleApprove = async (sub: CommunitySubmission) => {
    setBusyId(sub.id);
    setActionError('');
    try {
      const title = (titleEdits[sub.id] ?? sub.title).trim() || sub.title;
      const response = await fetch(`/api/admin/submissions/${encodeURIComponent(sub.id)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-password': password },
        body: JSON.stringify({ title }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Не удалось одобрить заявку.');
      await Promise.all([fetchOverview(password), onCommunityUpdated()]);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Ошибка при одобрении.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (id: string) => {
    setBusyId(id);
    setActionError('');
    try {
      const response = await fetch(`/api/admin/submissions/${encodeURIComponent(id)}/reject`, {
        method: 'POST',
        headers: { 'x-admin-password': password },
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Не удалось отклонить заявку.');
      await fetchOverview(password);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Ошибка при отклонении.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmissionNextPhoto = async (sub: CommunitySubmission, card: CharacterCard) => {
    const key = `${sub.id}:${card.id}`;
    if (photoBusyKey) return;
    setPhotoBusyKey(key);
    setActionError('');
    const tried = triedPhotosRef.current[key] || [];
    if (card.imageUrl && !tried.includes(card.imageUrl)) {
      triedPhotosRef.current[key] = [...tried, card.imageUrl];
    }
    const excludeUrls = Array.from(new Set([
      ...(card.imageUrl ? [card.imageUrl] : []),
      ...(triedPhotosRef.current[key] || []),
      ...sub.cards.map(item => item.imageUrl).filter((url): url is string => Boolean(url)),
    ]));
    try {
      const topic = (titleEdits[sub.id] ?? sub.title).trim() || sub.title;
      const photoResp = await fetch('/api/decks/next-photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, name: card.name, enName: card.enName, excludeUrls }),
      });
      const photoData = (await photoResp.json()) as { imageUrl?: string; error?: string };
      if (!photoResp.ok || !photoData.imageUrl) {
        throw new Error(photoData.error || 'Не удалось найти другое фото.');
      }
      triedPhotosRef.current[key] = [...(triedPhotosRef.current[key] || []), photoData.imageUrl];
      const saveResp = await fetch(`/api/admin/submissions/${encodeURIComponent(sub.id)}/card-photo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-password': password },
        body: JSON.stringify({ cardId: card.id, imageUrl: photoData.imageUrl }),
      });
      const saveData = (await saveResp.json()) as { submission?: CommunitySubmission; error?: string };
      if (!saveResp.ok || !saveData.submission) {
        throw new Error(saveData.error || 'Не удалось сохранить новое фото.');
      }
      setSubmissions(prev => prev.map(item => item.id === sub.id ? saveData.submission! : item));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Ошибка обновления фото.');
    } finally {
      setPhotoBusyKey(null);
    }
  };

  const handlePublishDirect = async () => {
    const title = directTitle.trim() || activeDeck.theme;
    setBusyId('direct');
    setActionError('');
    try {
      const response = await fetch('/api/admin/publish-direct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-password': password },
        body: JSON.stringify({ title, cards: activeDeck.cards, meta: activeDeck.meta }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Не удалось опубликовать колоду.');
      await Promise.all([fetchOverview(password), onCommunityUpdated()]);
      setTab('published');
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Ошибка публикации.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePublished = async (deck: CommunityDeck) => {
    if (!window.confirm(`Удалить колоду «${deck.title}» из раздела «Разное»?`)) return;
    setBusyId(deck.id);
    setActionError('');
    try {
      const response = await fetch(`/api/admin/decks/${encodeURIComponent(deck.id)}`, {
        method: 'DELETE',
        headers: { 'x-admin-password': password },
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Не удалось удалить колоду.');
      await Promise.all([fetchOverview(password), onCommunityUpdated()]);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Ошибка удаления.');
    } finally {
      setBusyId(null);
    }
  };

  const isAiDeck = activeDeck.id.startsWith('ai-');

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={() => !busyId && onClose()}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-modal-title"
        onClick={event => event.stopPropagation()}
        className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-t-2xl border border-white/10 bg-[#151821] p-5 shadow-2xl sm:rounded-2xl sm:p-6"
      >
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl border border-amber-300/20 bg-amber-300/10 text-amber-200">
              <ShieldCheck size={18} />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[.18em] text-amber-200">Модерация каталога</p>
              <h2 id="admin-modal-title" className="text-lg font-bold text-white sm:text-xl">Панель администратора</h2>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {unlocked && (
              <button
                type="button"
                onClick={logout}
                className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/10"
              >
                <LogOut size={14} />
                Выйти
              </button>
            )}
            <button
              aria-label="Закрыть"
              onClick={onClose}
              className="rounded-lg p-2 text-slate-400 hover:bg-white/10"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {!unlocked ? (
          <form
            onSubmit={event => {
              event.preventDefault();
              void verifyAndUnlock(password);
            }}
            className="rounded-xl border border-white/10 bg-[#0e1016] p-4 sm:p-5"
          >
            <label className="block text-xs font-medium text-slate-300">
              Пароль администратора
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Lock size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    type="password"
                    value={password}
                    onChange={event => setPassword(event.target.value)}
                    disabled={authLoading}
                    autoFocus
                    placeholder="Введите пароль..."
                    className="w-full rounded-lg border border-white/10 bg-[#151821] py-2.5 pl-9 pr-3 text-sm text-white outline-none placeholder:text-slate-600 focus:border-amber-300/40"
                  />
                </div>
                <button
                  type="submit"
                  disabled={authLoading || !password.trim()}
                  className="flex items-center justify-center gap-2 rounded-lg bg-amber-300 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-200 disabled:opacity-50"
                >
                  {authLoading ? <LoaderCircle size={16} className="animate-spin" /> : 'Войти'}
                </button>
              </div>
            </label>
            {authError && (
              <p role="alert" className="mt-3 rounded-lg border border-rose-300/20 bg-rose-400/[.07] px-3 py-2 text-xs text-rose-200">
                {authError}
              </p>
            )}
          </form>
        ) : (
          <div className="space-y-4">
            {isAiDeck && (
              <div className="rounded-xl border border-emerald-300/25 bg-emerald-300/[.07] p-4">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-200">
                  <Sparkles size={14} />
                  <span>Опубликовать текущую колоду «{activeDeck.theme}» сразу в «Разное»</span>
                </div>
                <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                  <input
                    value={directTitle}
                    onChange={event => setDirectTitle(event.target.value)}
                    disabled={busyId === 'direct'}
                    maxLength={80}
                    placeholder="Название в каталоге..."
                    className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#0e1016] px-3 py-2 text-sm text-white outline-none focus:border-emerald-300/50"
                  />
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void handlePublishDirect()}
                    className="flex items-center justify-center gap-2 rounded-lg bg-emerald-300 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-200 disabled:opacity-50"
                  >
                    {busyId === 'direct' ? (
                      <>
                        <LoaderCircle size={14} className="animate-spin" />
                        Зеркалируем портреты...
                      </>
                    ) : (
                      <>
                        <Check size={14} />
                        Опубликовать сразу
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {actionError && (
              <p role="alert" className="rounded-lg border border-rose-300/20 bg-rose-400/[.07] px-3 py-2 text-xs text-rose-200">
                {actionError}
              </p>
            )}

            <div className="flex gap-2 border-b border-white/10 pb-2">
              <button
                type="button"
                onClick={() => setTab('submissions')}
                className={`rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
                  tab === 'submissions' ? 'bg-violet-300 text-slate-950' : 'text-slate-400 hover:bg-white/[.06] hover:text-white'
                }`}
              >
                Заявки ({submissions.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('published')}
                className={`rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
                  tab === 'published' ? 'bg-violet-300 text-slate-950' : 'text-slate-400 hover:bg-white/[.06] hover:text-white'
                }`}
              >
                Разное ({published.length})
              </button>
            </div>

            {tab === 'submissions' ? (
              submissions.length === 0 ? (
                <p className="rounded-xl border border-white/[.07] bg-white/[.02] p-6 text-center text-sm text-slate-400">
                  Новых заявок пока нет.
                </p>
              ) : (
                <div className="space-y-3">
                  {submissions.map(sub => {
                    const expanded = expandedIds.has(sub.id);
                    const isBusy = busyId === sub.id;
                    return (
                      <article key={sub.id} className="rounded-xl border border-white/10 bg-[#0e1016] p-4">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <input
                              value={titleEdits[sub.id] ?? sub.title}
                              onChange={event => setTitleEdits(prev => ({ ...prev, [sub.id]: event.target.value }))}
                              disabled={isBusy}
                              maxLength={80}
                              aria-label="Название колоды"
                              className="w-full rounded-lg border border-white/10 bg-[#151821] px-3 py-1.5 text-sm font-bold text-white outline-none focus:border-violet-300/50"
                            />
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                              <span>{sub.cards.length} карт</span>
                              <span>·</span>
                              <span>{formatDateTime(sub.submittedAt)}</span>
                              <button
                                type="button"
                                onClick={() => toggleExpanded(sub.id)}
                                className="inline-flex items-center gap-1 font-semibold text-violet-300 hover:text-violet-200"
                              >
                                {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                {expanded ? 'Скрыть карточки' : 'Посмотреть все карточки'}
                              </button>
                            </div>
                          </div>
                          <div className="flex shrink-0 gap-2">
                            <button
                              type="button"
                              disabled={busyId !== null}
                              onClick={() => void handleApprove(sub)}
                              className="flex items-center gap-1.5 rounded-lg bg-emerald-300 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-200 disabled:opacity-50"
                            >
                              {isBusy ? <LoaderCircle size={14} className="animate-spin" /> : <Check size={14} />}
                              Одобрить в «Разное»
                            </button>
                            <button
                              type="button"
                              disabled={busyId !== null}
                              onClick={() => void handleReject(sub.id)}
                              className="flex items-center gap-1 rounded-lg border border-rose-300/25 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-400/10 disabled:opacity-50"
                            >
                              <X size={14} />
                              Отклонить
                            </button>
                          </div>
                        </div>

                        {expanded && (
                          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/10 pt-3 sm:grid-cols-4">
                            {sub.cards.map(card => {
                              const cardKey = `${sub.id}:${card.id}`;
                              const isPhotoBusy = photoBusyKey === cardKey;
                              return (
                                <div key={card.id} className="flex flex-col justify-between overflow-hidden rounded-lg border border-white/[.08] bg-[#151821] p-2">
                                  <div className="mb-1.5 flex items-center gap-2">
                                    <CardAvatar
                                      src={card.imageUrl}
                                      alt={card.name}
                                      size="sm"
                                      imageStyle={card.imageStyle}
                                      accentColor={card.accentColor}
                                      showPlaceholder
                                    />
                                    <div className="min-w-0">
                                      <p className="truncate text-xs font-bold text-white">{card.name}</p>
                                      <p className="truncate text-[10px] text-slate-400">{card.tagline}</p>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={isBusy || photoBusyKey !== null}
                                    onClick={() => void handleSubmissionNextPhoto(sub, card)}
                                    className="mt-1 flex w-full items-center justify-center gap-1 rounded-md border border-white/10 bg-white/[.04] px-2 py-1 text-[10px] font-semibold text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-50"
                                  >
                                    {isPhotoBusy ? <LoaderCircle size={11} className="animate-spin" /> : <RefreshCw size={11} />}
                                    Другое фото
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )
            ) : published.length === 0 ? (
              <p className="rounded-xl border border-white/[.07] bg-white/[.02] p-6 text-center text-sm text-slate-400">
                В разделе «Разное» пока нет опубликованных колод.
              </p>
            ) : (
              <div className="space-y-2.5">
                {published.map(deck => (
                  <article
                    key={deck.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0e1016] px-4 py-3"
                  >
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-white">{deck.title}</h3>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {deck.cardCount} карт · опубликовано {formatDateTime(deck.publishedAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void handleDeletePublished(deck)}
                      className="flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-300/25 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-400/10 disabled:opacity-50"
                    >
                      {busyId === deck.id ? <LoaderCircle size={13} className="animate-spin" /> : <Trash2 size={13} />}
                      Удалить
                    </button>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
