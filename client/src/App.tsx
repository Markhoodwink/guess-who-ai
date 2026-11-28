import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { QRCodeSVG } from 'qrcode.react';
import { Check, ChevronDown, Crown, Copy, Eye, EyeOff, Image, ImageOff, LoaderCircle, RefreshCw, RotateCcw, Send, Shuffle, Sparkles, Users, Volume2, VolumeX, WandSparkles, X } from 'lucide-react';
import { mockDeck } from './data/mockDeck';
import type { CardPoolSummary, CharacterCard, CommunityDeck, Deck } from './types';
import { BoardCard } from './components/BoardCard';
import { CardAvatar } from './components/CardAvatar';
import { DeckGeneratingState } from './components/DeckGeneratingState';
import { AdminModal } from './components/AdminModal';
import { isSoundEnabled, playCardFlip, playDeckReady, playReset, playRoomPing, playSelectHero, setSoundEnabled } from './utils/sounds';
import type { RoomProgressState, RoomState } from './roomTypes';

type GenerateResponse = { deck: Deck; cached: boolean; source?: string };
type ReplaceCardResponse = { card: CharacterCard; cards: CharacterCard[]; source: string };
type ApiError = { error?: string };
type RoomAck = { ok: true; state?: RoomState } | { ok: false; error: string };

const STORAGE_WRITE_DELAY_MS = 300;
const PROGRESS_THROTTLE_MS = 150;
const pendingStorageWrites = new Map<string, { timer: number; write: () => void }>();

function scheduleStorageWrite(key: string, getValue: () => string, delayMs = STORAGE_WRITE_DELAY_MS): void {
  const existing = pendingStorageWrites.get(key);
  if (existing) window.clearTimeout(existing.timer);
  const write = () => {
    pendingStorageWrites.delete(key);
    try {
      localStorage.setItem(key, getValue());
    } catch {
      // Игнорируем ограничения localStorage (например, приватный режим Safari).
    }
  };
  const timer = window.setTimeout(write, delayMs);
  pendingStorageWrites.set(key, { timer, write });
}

function flushStorageWrites(): void {
  for (const [key, entry] of [...pendingStorageWrites.entries()]) {
    window.clearTimeout(entry.timer);
    pendingStorageWrites.delete(key);
    entry.write();
  }
}

function cardsEqual(a: CharacterCard, b: CharacterCard): boolean {
  return a === b || (
    a.id === b.id
    && a.name === b.name
    && a.tagline === b.tagline
    && a.accentColor === b.accentColor
    && a.imageUrl === b.imageUrl
    && a.imageStyle === b.imageStyle
    && a.tags.length === b.tags.length
    && a.tags.every((tag, idx) => tag === b.tags[idx])
  );
}

function decksEqual(a: Deck, b: Deck): boolean {
  return a === b || (
    a.id === b.id
    && a.theme === b.theme
    && a.cards.length === b.cards.length
    && a.cards.every((card, idx) => cardsEqual(card, b.cards[idx]))
  );
}

export default function App() {
  const [deck, setDeck] = useState<Deck>(mockDeck);
  const [presets, setPresets] = useState<Deck[]>([mockDeck]);
  const [pools, setPools] = useState<CardPoolSummary[]>([]);
  const [communityDecks, setCommunityDecks] = useState<CommunityDeck[]>([]);
  const [rollingPool, setRollingPool] = useState(false);
  const [presetCategory, setPresetCategory] = useState('Все');
  const [recentDecks, setRecentDecks] = useState<Deck[]>(() => {
    try { return JSON.parse(localStorage.getItem('guess-who-recent-decks') || '[]').slice(0, 5); } catch { return []; }
  });
  const [crossed, setCrossed] = useState<Set<string>>(new Set());
  const [myCard, setMyCard] = useState<CharacterCard | null>(null);
  const [hidden, setHidden] = useState(false);
  const [showImages, setShowImages] = useState(() => localStorage.getItem('guess-who-show-images') !== 'false');
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());
  const [deckSize, setDeckSize] = useState<16 | 24>(() => localStorage.getItem('guess-who-deck-size') === '24' ? 24 : 16);
  const [details, setDetails] = useState<CharacterCard | null>(null);
  const [replacingCard, setReplacingCard] = useState(false);
  const [busyCards, setBusyCards] = useState<Record<string, 'photo' | 'replace'>>({});
  const triedPhotosRef = useRef<Record<string, string[]>>({});
  const [replacementError, setReplacementError] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [roomOpen, setRoomOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [submittingCommunity, setSubmittingCommunity] = useState(false);
  const [submittedKeys, setSubmittedKeys] = useState<Set<string>>(new Set());
  const [selectOpen, setSelectOpen] = useState(false);
  const [themeInput, setThemeInput] = useState('');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [nickname, setNickname] = useState(() => localStorage.getItem('guess-who-nickname') || '');
  const [room, setRoom] = useState<RoomState | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generationError, setGenerationError] = useState('');
  const [roomError, setRoomError] = useState('');
  const [notice, setNotice] = useState('');
  const socketRef = useRef<Socket | null>(null);
  const roomRef = useRef<RoomState | null>(null);
  const deckRef = useRef<Deck>(deck);
  deckRef.current = deck;
  const crossedRef = useRef<Set<string>>(crossed);
  const busyCardsRef = useRef<Record<string, 'photo' | 'replace'>>(busyCards);
  busyCardsRef.current = busyCards;
  const autoJoinRef = useRef(false);
  const progressKeyRef = useRef('');
  const progressTimerRef = useRef<number | null>(null);
  const pendingProgressRef = useRef<{ code: string; roundId: number; remaining: number; hasPickedCard: boolean; key: string } | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const crownClicksRef = useRef<number[]>([]);
  const remaining = deck.cards.length - crossed.size;
  const compactGrid = deck.cards.length > 16;
  const deckHasImages = deck.cards.some(card => Boolean(card.imageUrl));
  const showGridMedia = showImages && deck.cards.filter(card => Boolean(card.imageUrl)).length >= Math.ceil(deck.cards.length * 0.4);
  const portraitGridMedia = showGridMedia && deck.cards.filter(card => Boolean(card.imageUrl) && card.imageStyle === 'portrait').length >= Math.ceil(deck.cards.length * 0.4);
  const setImagesVisible = useCallback((visible: boolean) => {
    setShowImages(visible);
    scheduleStorageWrite('guess-who-show-images', () => String(visible));
  }, []);
  const toggleSound = () => { const next = !soundOn; setSoundOn(next); setSoundEnabled(next); if (next) playSelectHero(); };

  const updateCrossed = useCallback((updater: Set<string> | ((prev: Set<string>) => Set<string>)) => {
    const prev = crossedRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    if (next === prev) return;
    crossedRef.current = next;
    setCrossed(next);
  }, []);

  const clearPendingProgress = useCallback(() => {
    if (progressTimerRef.current !== null) {
      window.clearTimeout(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    pendingProgressRef.current = null;
  }, []);

  const notify = useCallback((message: string) => {
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    setNotice(message);
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setNotice('');
    }, 2600);
  }, []);

  const cleanRoomUrl = (code?: string) => {
    const url = new URL(window.location.href);
    if (code) url.searchParams.set('room', code); else url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  };

  const applyRoomProgress = useCallback((progress: RoomProgressState) => {
    const previous = roomRef.current;
    if (!previous || previous.code !== progress.code || previous.roundId !== progress.roundId) return;
    const nextRoom: RoomState = { ...previous, players: progress.players, updatedAt: progress.updatedAt };
    roomRef.current = nextRoom;
    setRoom(nextRoom);
  }, []);

  const applyRoomState = (next: RoomState) => {
    const previous = roomRef.current;
    roomRef.current = next;
    setRoom(next);
    if (!previous) {
      clearPendingProgress();
      progressKeyRef.current = '';
      setDeck(next.deck); updateCrossed(new Set()); setMyCard(null); setHidden(false);
      if (next.deck.cards.some(card => Boolean(card.imageUrl))) setImagesVisible(true);
      return;
    }
    if (previous.roundId !== next.roundId) {
      clearPendingProgress();
      progressKeyRef.current = '';
      setDeck(next.deck); updateCrossed(new Set()); setMyCard(null); setHidden(false);
      if (next.deck.cards.some(card => Boolean(card.imageUrl))) setImagesVisible(true);
      playRoomPing();
      if (previous.deck.id !== next.deck.id || previous.deck.theme !== next.deck.theme) notify(`Новая тема в комнате: «${next.deck.theme}»`);
      else notify('Начат новый раунд');
      return;
    }
    if (next.players.length > previous.players.length) playRoomPing();
    if (decksEqual(previous.deck, next.deck)) return;

    setDeck(next.deck);
    const availableIds = new Set(next.deck.cards.map(card => card.id));
    updateCrossed(previousCrossed => {
      let changed = false;
      const kept: string[] = [];
      for (const id of previousCrossed) {
        if (availableIds.has(id)) kept.push(id);
        else changed = true;
      }
      return changed ? new Set(kept) : previousCrossed;
    });
    setMyCard(previousCard => {
      if (!previousCard) return null;
      const match = next.deck.cards.find(card => card.id === previousCard.id) || null;
      return match && cardsEqual(previousCard, match) ? previousCard : match;
    });
    setDetails(previousDetails => {
      if (!previousDetails) return null;
      const currentCard = next.deck.cards.find(card => card.id === previousDetails.id);
      if (currentCard) return cardsEqual(previousDetails, currentCard) ? previousDetails : currentCard;
      const previousIndex = previous.deck.cards.findIndex(card => card.id === previousDetails.id);
      return previousIndex >= 0 && next.deck.cards[previousIndex] ? next.deck.cards[previousIndex] : previousDetails;
    });
  };
  const requestRoomEvent = useCallback((event: string, payload: Record<string, unknown>): Promise<RoomAck> => new Promise(resolve => {
    const socket = socketRef.current;
    if (!socket?.connected) return resolve({ ok: false, error: 'Нет соединения с сервером комнаты. Попробуйте ещё раз.' });
    const timeout = window.setTimeout(() => resolve({ ok: false, error: 'Сервер комнаты не ответил вовремя. Попробуйте ещё раз.' }), 10_000);
    socket.emit(event, payload, (result: RoomAck) => {
      window.clearTimeout(timeout);
      resolve(result);
    });
  }), []);
  const joinRoom = async (code: string, fromLink = false) => {
    const normalized = code.trim().toUpperCase();
    if (!/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/.test(normalized)) {
      setRoomError('Введите код комнаты из четырёх символов.'); return;
    }
    setRoomError('');
    const result = await requestRoomEvent('room:join', { code: normalized, playerName: nickname });
    if (!result.ok) { setRoomError(result.error); return; }
    if (result.state) applyRoomState(result.state);
    cleanRoomUrl(normalized); setRoomOpen(true);
  };
  const createRoom = async () => {
    setRoomError('');
    const result = await requestRoomEvent('room:create', { deck, playerName: nickname });
    if (!result.ok) { setRoomError(result.error); return; }
    if (result.state) { applyRoomState(result.state); cleanRoomUrl(result.state.code); }
    setRoomOpen(true);
  };
  const leaveRoom = async () => {
    clearPendingProgress();
    const current = roomRef.current;
    if (current) await requestRoomEvent('room:leave', { code: current.code });
    roomRef.current = null; setRoom(null); setRoomError(''); cleanRoomUrl(); setRoomOpen(false); progressKeyRef.current = '';
    notify('Вы вышли из комнаты');
  };

  const refreshCommunityDecks = async () => {
    try {
      const response = await fetch('/api/community/decks');
      if (!response.ok) return;
      const data = await response.json() as { decks?: CommunityDeck[] };
      setCommunityDecks(data.decks || []);
    } catch {
      // Игнорируем временную недоступность раздела «Разное».
    }
  };

  useEffect(() => {
    void refreshCommunityDecks();
    fetch('/api/pools').then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json() as { pools?: CardPoolSummary[] };
      setPools(data.pools || []);
    }).catch(() => setPools([]));
    fetch('/api/decks/presets').then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json() as { decks?: Deck[] };
      if (data.decks?.length) {
        setPresets(data.decks);
        const presetById = new Map(data.decks.map(preset => [preset.id, preset]));
        setRecentDecks(previous => {
          let changed = false;
          const next = previous.map(item => {
            const fresh = presetById.get(item.id);
            if (!fresh) return item;
            const needsUpgrade = item.cards.length !== fresh.cards.length
              || item.cards.some((card, idx) => card.id !== fresh.cards[idx]?.id || card.imageUrl !== fresh.cards[idx]?.imageUrl);
            if (!needsUpgrade) return item;
            changed = true;
            return fresh;
          });
          if (changed) scheduleStorageWrite('guess-who-recent-decks', () => JSON.stringify(next));
          return changed ? next : previous;
        });
        if (!roomRef.current) {
          setDeck(current => {
            const preset = presetById.get(current.id);
            if (!preset) return current;
            const needsUpgrade = current.cards.length !== preset.cards.length
              || current.cards.some((card, idx) => card.id !== preset.cards[idx]?.id || card.imageUrl !== preset.cards[idx]?.imageUrl);
            if (!needsUpgrade) return current;
            setMyCard(previous => {
              if (!previous) return null;
              return preset.cards.find(c => c.id === previous.id || c.name === previous.name) || null;
            });
            const validIds = new Set(preset.cards.map(c => c.id));
            updateCrossed(previous => {
              let changed = false;
              const kept: string[] = [];
              for (const id of previous) {
                if (validIds.has(id)) kept.push(id);
                else changed = true;
              }
              return changed ? new Set(kept) : previous;
            });
            return preset;
          });
        }
      }
    }).catch(() => setPresets([mockDeck]));
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.code === 'KeyM') {
        event.preventDefault();
        setAdminOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pagehide', flushStorageWrites);
    window.addEventListener('beforeunload', flushStorageWrites);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pagehide', flushStorageWrites);
      window.removeEventListener('beforeunload', flushStorageWrites);
      flushStorageWrites();
    };
  }, []);

  const handleCrownClick = () => {
    const now = Date.now();
    const recent = [...crownClicksRef.current.filter(ts => now - ts <= 2500), now];
    crownClicksRef.current = recent;
    if (recent.length >= 5) {
      crownClicksRef.current = [];
      setAdminOpen(true);
    }
  };

  useEffect(() => {
    const socket = io({ reconnection: true, reconnectionAttempts: Infinity, reconnectionDelay: 1000, reconnectionDelayMax: 5000, timeout: 10000 });
    socketRef.current = socket;
    const reconnectWhenVisible = () => {
      if (document.visibilityState === 'visible' && socket.disconnected) socket.connect();
    };
    const reconnectOnPageShow = () => {
      if (socket.disconnected) socket.connect();
    };
    document.addEventListener('visibilitychange', reconnectWhenVisible);
    window.addEventListener('pageshow', reconnectOnPageShow);
    socket.on('connect', () => {
      setSocketConnected(true);
      const target = new URLSearchParams(window.location.search).get('room');
      if (target && !autoJoinRef.current) { autoJoinRef.current = true; setRoomOpen(true); void joinRoom(target, true); }
    });
    socket.on('disconnect', () => {
      clearPendingProgress();
      setSocketConnected(false);
      if (roomRef.current) {
        roomRef.current = null; setRoom(null); cleanRoomUrl();
        notify('Соединение с комнатой потеряно');
      }
    });
    socket.on('room:state', (state: RoomState) => applyRoomState(state));
    socket.on('room:progress', (progress: RoomProgressState) => applyRoomProgress(progress));
    socket.on('room:closed', (message: { error?: string }) => {
      clearPendingProgress();
      roomRef.current = null; setRoom(null); cleanRoomUrl(); setRoomError(message.error || 'Комната закрыта.'); setRoomOpen(true);
    });
    socket.on('connect_error', () => setRoomError('Не удалось подключиться к серверу комнат.'));
    return () => {
      clearPendingProgress();
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
      document.removeEventListener('visibilitychange', reconnectWhenVisible);
      window.removeEventListener('pageshow', reconnectOnPageShow);
      socket.removeAllListeners(); socket.disconnect(); socketRef.current = null;
    };
  }, []);

  const hasPickedCard = Boolean(myCard);
  const roomCode = room?.code;
  const roomRoundId = room?.roundId;

  useEffect(() => {
    const socket = socketRef.current;
    if (!roomCode || roomRoundId === undefined || !socketConnected || !socket?.connected) {
      clearPendingProgress();
      progressKeyRef.current = '';
      return;
    }
    const key = `${roomCode}:${roomRoundId}:${remaining}:${hasPickedCard}:${deck.cards.length}`;
    if (key === progressKeyRef.current) {
      clearPendingProgress();
      return;
    }
    pendingProgressRef.current = { code: roomCode, roundId: roomRoundId, remaining, hasPickedCard, key };
    if (progressTimerRef.current !== null) return;
    progressTimerRef.current = window.setTimeout(() => {
      progressTimerRef.current = null;
      const pending = pendingProgressRef.current;
      pendingProgressRef.current = null;
      const activeSocket = socketRef.current;
      const activeRoom = roomRef.current;
      if (!pending || !activeSocket?.connected || !activeRoom) return;
      if (activeRoom.code !== pending.code || activeRoom.roundId !== pending.roundId) return;
      if (pending.key === progressKeyRef.current) return;
      progressKeyRef.current = pending.key;
      activeSocket.emit('room:updateProgress', { code: pending.code, remaining: pending.remaining, hasPickedCard: pending.hasPickedCard }, () => {});
    }, PROGRESS_THROTTLE_MS);
  }, [roomCode, roomRoundId, socketConnected, remaining, hasPickedCard, deck.cards.length, clearPendingProgress]);

  const activateDeck = (next: Deck, message = `Колода «${next.theme}» готова`) => {
    clearPendingProgress();
    progressKeyRef.current = '';
    setDeck(next); updateCrossed(new Set()); setMyCard(null); setHidden(false);
    setDetails(null); setSelectOpen(false); setPickerOpen(false); setGenerationError('');
    if (next.cards.some(card => Boolean(card.imageUrl))) setImagesVisible(true);
    playDeckReady();
    notify(message);
    const current = roomRef.current;
    if (current) void requestRoomEvent('room:setDeck', { code: current.code, deck: next }).then(result => {
      if (!result.ok) { setRoomError(result.error); notify(result.error); }
    });
  };
  const rollPool = async (poolId: string, poolName?: string, count: 16 | 24 = deckSize) => {
    if (rollingPool) return;
    setRollingPool(true);
    try {
      const response = await fetch(`/api/pools/${encodeURIComponent(poolId)}/roll`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ count }) });
      const result = await response.json() as { deck?: Deck } & ApiError;
      if (!response.ok || !result.deck) throw new Error(result.error || 'Не удалось собрать набор из базы.');
      const name = poolName || pools.find(pool => pool.id === poolId)?.name || result.deck.theme;
      activateDeck(result.deck, `Собраны случайные ${result.deck.cards.length}: «${name}»`);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Не удалось собрать набор из базы.');
    } finally { setRollingPool(false); }
  };
  const generate = async (forceRefresh = false) => {
    setGenerating(true); setGenerationError('');
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 90_000);
    try {
      const response = await fetch('/api/decks/generate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ theme: themeInput, count: deckSize, ...(forceRefresh ? { forceRefresh: true } : {}) })
      });
      const result = await response.json() as GenerateResponse & ApiError;
      if (!response.ok) throw new Error(result.error || 'Не удалось создать колоду.');
      const nextRecent = [result.deck, ...recentDecks.filter(item => item.theme.toLocaleLowerCase('ru') !== result.deck.theme.toLocaleLowerCase('ru'))].slice(0, 5);
      setRecentDecks(nextRecent); scheduleStorageWrite('guess-who-recent-decks', () => JSON.stringify(nextRecent));
      activateDeck(result.deck, result.cached ? 'Загружено из кэша' : `Колода «${result.deck.theme}» готова${result.source ? ` · ${result.source}` : ''}`);
    } catch (error) {
      const isTimeout = error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
      setGenerationError(isTimeout ? 'ИИ не успел собрать колоду вовремя. Попробуйте ещё раз.' : error instanceof Error ? error.message : 'Не удалось создать колоду.');
    } finally { window.clearTimeout(timeoutId); setGenerating(false); }
  };
  const replaceCardTarget = useCallback(async (rejected: CharacterCard, fromModal: boolean) => {
    const activeDeck = deckRef.current;
    if (fromModal ? replacingCard : Boolean(busyCardsRef.current[rejected.id])) return;
    if (fromModal) {
      setReplacingCard(true);
      setReplacementError('');
    } else {
      setBusyCards(prev => ({ ...prev, [rejected.id]: 'replace' }));
    }
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 65_000);
    try {
      const response = await fetch('/api/decks/replace-card', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ deckId: activeDeck.id, theme: activeDeck.theme, meta: activeDeck.meta, cardId: rejected.id, cards: activeDeck.cards, count: activeDeck.cards.length > 16 ? 24 : 16, ...(activeDeck.poolId ? { poolId: activeDeck.poolId } : {}) })
      });
      const result = await response.json() as ReplaceCardResponse & ApiError;
      if (!response.ok) throw new Error(result.error || 'Не удалось заменить карточку.');
      setDeck(previous => ({ ...previous, cards: result.cards }));
      setDetails(previous => previous?.id === rejected.id ? result.card : previous);
      updateCrossed(previous => {
        if (!previous.has(rejected.id)) return previous;
        const next = new Set(previous);
        next.delete(rejected.id);
        return next;
      });
      setMyCard(previous => previous?.id === rejected.id ? null : previous);
      setRecentDecks(previous => {
        const next = previous.map(item => item.id === activeDeck.id ? { ...item, cards: result.cards } : item);
        scheduleStorageWrite('guess-who-recent-decks', () => JSON.stringify(next));
        return next;
      });
      const currentRoom = roomRef.current;
      if (currentRoom) {
        void requestRoomEvent('room:replaceCard', { code: currentRoom.code, oldCardId: rejected.id, newCard: result.card, cards: result.cards }).then(ack => {
          if (!ack.ok) {
            if (fromModal) setReplacementError(ack.error);
            else notify(ack.error);
          }
        });
      }
      notify(`Заменено: «${rejected.name}» → «${result.card.name}» · ${result.source}`);
    } catch (error) {
      const isTimeout = error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
      const message = isTimeout ? 'ИИ не успел заменить карточку вовремя. Попробуйте ещё раз.' : error instanceof Error ? error.message : 'Не удалось заменить карточку.';
      if (fromModal) setReplacementError(message);
      else notify(message);
    } finally {
      window.clearTimeout(timeoutId);
      if (fromModal) setReplacingCard(false);
      else setBusyCards(prev => { const next = { ...prev }; delete next[rejected.id]; return next; });
    }
  }, [notify, replacingCard, requestRoomEvent, updateCrossed]);
  const replaceCard = () => {
    if (details) void replaceCardTarget(details, true);
  };
  const handleReplaceCard = useCallback((card: CharacterCard) => {
    void replaceCardTarget(card, false);
  }, [replaceCardTarget]);
  const handleNextPhoto = useCallback(async (card: CharacterCard) => {
    const activeDeck = deckRef.current;
    if (busyCardsRef.current[card.id]) return;
    setBusyCards(prev => ({ ...prev, [card.id]: 'photo' }));
    const tried = triedPhotosRef.current[card.id] || [];
    if (card.imageUrl && !tried.includes(card.imageUrl)) {
      triedPhotosRef.current[card.id] = [...tried, card.imageUrl];
    }
    const excludeUrls = Array.from(new Set([
      ...(card.imageUrl ? [card.imageUrl] : []),
      ...(triedPhotosRef.current[card.id] || []),
      ...activeDeck.cards.map(item => item.imageUrl).filter((url): url is string => Boolean(url)),
    ]));
    try {
      const response = await fetch('/api/decks/next-photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: activeDeck.theme, name: card.name, enName: card.enName, excludeUrls }),
      });
      const result = await response.json() as { imageUrl?: string; error?: string };
      if (!response.ok || !result.imageUrl) {
        throw new Error(result.error || 'Не удалось найти другое фото.');
      }
      triedPhotosRef.current[card.id] = [...(triedPhotosRef.current[card.id] || []), result.imageUrl];
      const updatedCard: CharacterCard = { ...card, imageUrl: result.imageUrl, imageStyle: card.imageStyle || 'portrait' };
      const updatedCards = activeDeck.cards.map(item => item.id === card.id ? updatedCard : item);
      setDeck(previous => ({ ...previous, cards: previous.cards.map(item => item.id === card.id ? updatedCard : item) }));
      setMyCard(previous => previous?.id === card.id ? updatedCard : previous);
      setDetails(previous => previous?.id === card.id ? updatedCard : previous);
      setRecentDecks(previous => {
        const next = previous.map(item => item.id === activeDeck.id ? { ...item, cards: updatedCards } : item);
        scheduleStorageWrite('guess-who-recent-decks', () => JSON.stringify(next));
        return next;
      });
      const currentRoom = roomRef.current;
      if (currentRoom) {
        void requestRoomEvent('room:replaceCard', { code: currentRoom.code, oldCardId: card.id, newCard: updatedCard, cards: updatedCards }).then(ack => {
          if (!ack.ok) notify(ack.error);
        });
      }
      notify(`Фото обновлено: «${card.name}»`);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Не удалось найти другое фото.');
    } finally {
      setBusyCards(prev => { const next = { ...prev }; delete next[card.id]; return next; });
    }
  }, [notify, requestRoomEvent]);
  const chooseRandom = () => {
    const options = deck.cards.filter(card => card.id !== myCard?.id);
    if (options.length) { setMyCard(options[Math.floor(Math.random() * options.length)]); playSelectHero(); }
    setHidden(false); setSelectOpen(false);
  };
  const selectCard = (card: CharacterCard) => { setMyCard(card); setHidden(false); setSelectOpen(false); setDetails(null); playSelectHero(); };
  const reset = () => {
    if (crossed.size && window.confirm(`Снять вычеркивание со всех ${crossed.size} карт?`)) { updateCrossed(new Set()); playReset(); }
  };
  const toggleCrossed = useCallback((id: string) => {
    const next = new Set(crossedRef.current);
    const eliminated = !next.has(id);
    if (eliminated) next.add(id); else next.delete(id);
    updateCrossed(next);
    playCardFlip(eliminated);
  }, [updateCrossed]);
  const openDetails = useCallback((card: CharacterCard) => {
    setReplacementError('');
    setDetails(card);
  }, []);
  const submitCommunityDeck = async () => {
    const key = `${deck.id}:${deck.theme}`;
    if (!deck.id.startsWith('ai-') || submittingCommunity || submittedKeys.has(key)) return;
    setSubmittingCommunity(true);
    try {
      const response = await fetch('/api/community/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: deck.theme, cards: deck.cards, meta: deck.meta })
      });
      const data = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok) throw new Error(data.error || 'Не удалось отправить колоду.');
      setSubmittedKeys(prev => new Set(prev).add(key));
      playRoomPing();
      notify('Колода отправлена на проверку!');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Не удалось отправить колоду.');
    } finally {
      setSubmittingCommunity(false);
    }
  };
  const copyRoomLink = async () => {
    if (!room) return;
    const link = `${window.location.origin}/?room=${room.code}`;
    try { await navigator.clipboard.writeText(link); notify('Ссылка скопирована'); }
    catch {
      const field = document.createElement('textarea');
      field.value = link; field.style.position = 'fixed'; field.style.opacity = '0';
      document.body.appendChild(field); field.select();
      const copied = document.execCommand('copy'); field.remove();
      if (copied) notify('Ссылка скопирована'); else setRoomError('Не удалось скопировать ссылку.');
    }
  };
  const startNewRound = async () => {
    if (!room || !window.confirm('Начать новый раунд для всех игроков?')) return;
    const result = await requestRoomEvent('room:newRound', { code: room.code });
    if (!result.ok) setRoomError(result.error);
  };
  const saveNickname = (value: string) => { setNickname(value); scheduleStorageWrite('guess-who-nickname', () => value); };
  const opponents = room?.players.filter(player => player.id !== socketRef.current?.id) || [];
  const roomLink = room ? `${window.location.origin}/?room=${room.code}` : '';

  const preferredCategories = ['Игры', 'Кино и сериалы', 'Аниме', 'Правители', 'Блогеры', 'Музыканты'];
  const catalogCategories = [...new Set([...preferredCategories, ...presets.map(item => item.category), ...pools.map(item => item.category)].filter((category): category is string => Boolean(category)))];
  const categoryTabs = ['Все', ...(communityDecks.length > 0 ? ['Разное'] : []), ...catalogCategories];
  const visibleCommunity = presetCategory === 'Все' || presetCategory === 'Разное' ? communityDecks : [];
  const visiblePresets = presetCategory === 'Разное' ? [] : presets.filter(preset => presetCategory === 'Все' || preset.category === presetCategory);
  const visiblePools = presetCategory === 'Разное' ? [] : pools.filter(pool => presetCategory === 'Все' || pool.category === presetCategory);
  const catalogCount = (category: string) => category === 'Все'
    ? presets.length + pools.length + communityDecks.length
    : category === 'Разное'
      ? communityDecks.length
      : presets.filter(item => item.category === category).length + pools.filter(item => item.category === category).length;
  const formatDeckTitle = (title: string) => title ? title.charAt(0).toLocaleUpperCase('ru') + title.slice(1) : title;
  const currentDeckSubmitKey = `${deck.id}:${deck.theme}`;
  const myRoomPlayer = room?.players.find(player => player.id === socketRef.current?.id);
  const canEditAiCards = deck.id.startsWith('ai-') && (!room || Boolean(myRoomPlayer?.isHost));
  const canSuggestCommunity = deck.id.startsWith('ai-');
  const alreadySuggested = submittedKeys.has(currentDeckSubmitKey);
  return <div className="min-h-screen pb-12">
    <header className="sticky top-0 z-30 border-b border-white/[.08] bg-[#0d0f15]/90 backdrop-blur-xl">
      <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3"><button type="button" onClick={handleCrownClick} aria-label="Угадай кто?" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-amber-200/20 bg-amber-300/10 text-amber-200"><Crown size={19}/></button><div className="min-w-0"><h1 className="truncate text-sm font-bold tracking-wide text-white sm:text-base">{deck.theme}</h1><div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400"><span>Осталось: <span className="font-semibold text-slate-200">{remaining} / {deck.cards.length}</span></span>{canSuggestCommunity&&(alreadySuggested?<span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/20 bg-emerald-300/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-200"><Check size={10}/>Отправлено на проверку</span>:<button type="button" disabled={submittingCommunity} onClick={()=>void submitCommunityDeck()} className="inline-flex items-center gap-1 rounded-full border border-violet-300/25 bg-violet-300/10 px-2 py-0.5 text-[10px] font-semibold text-violet-200 hover:bg-violet-300/20 disabled:opacity-50"><Send size={10}/>{submittingCommunity?'Отправляем...':'Предложить в каталог'}</button>)}</div></div></div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2"><button type="button" onClick={toggleSound} title={soundOn?'Выключить звук':'Включить звук'} aria-label={soundOn?'Выключить звук':'Включить звук'} className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 text-slate-300 hover:bg-white/[.06]">{soundOn?<Volume2 size={15}/>:<VolumeX size={15}/>}</button>{deckHasImages&&<button type="button" onClick={()=>setImagesVisible(!showImages)} title={showImages?'Скрыть фото':'Показать фото'} aria-label={showImages?'Скрыть фото':'Показать фото'} className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 text-slate-300 hover:bg-white/[.06]">{showImages?<Image size={15}/>:<ImageOff size={15}/>}</button>}{deck.poolId&&<button disabled={rollingPool} onClick={()=>void rollPool(deck.poolId!,pools.find(pool=>pool.id===deck.poolId)?.name,deck.cards.length===24?24:16)} className="flex items-center gap-1 rounded-lg border border-emerald-200/20 bg-emerald-300/[.08] px-2.5 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-300/[.14] disabled:opacity-50 sm:gap-1.5"><Shuffle size={14}/><span>{`Новые ${deck.cards.length}`}</span></button>}<button onClick={() => setPickerOpen(true)} className="flex items-center gap-1 rounded-lg bg-violet-300 px-2.5 py-2 text-xs font-bold text-slate-950 hover:bg-violet-200 sm:gap-1.5 sm:px-3 sm:text-sm"><WandSparkles size={14}/><span className="hidden sm:inline">Сменить тему</span><span className="sm:hidden">Тема</span></button><button onClick={() => { setRoomError(''); setRoomOpen(true); }} className={`flex items-center gap-1 rounded-lg border px-2.5 py-2 text-xs font-bold sm:gap-1.5 sm:px-3 sm:text-sm ${room?'border-emerald-300/25 bg-emerald-300/10 text-emerald-100':'border-white/10 text-slate-200 hover:bg-white/[.06]'}`}><Users size={14}/>{room?<><span>{room.code}</span><span className="text-emerald-200/70">· {room.players.length}</span></>:'Комната'}</button><button onClick={reset} disabled={!crossed.size} className="flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-2 text-xs font-medium text-slate-300 hover:text-rose-200 disabled:opacity-40 sm:gap-2 sm:px-3 sm:text-sm"><RotateCcw size={14}/><span className="hidden sm:inline">Сбросить поле</span><span className="sm:hidden">Сброс</span></button></div>
        </div>
        {room&&<div className="mt-2 flex gap-2 overflow-x-auto pb-0.5 text-[10px] sm:text-xs">{opponents.length ? opponents.map(player=><div key={player.id} className="shrink-0 rounded-full border border-white/[.08] bg-white/[.035] px-2.5 py-1 text-slate-300"><span className="font-semibold">{player.name}:</span> {player.remaining} / {room.deck.cards.length} · {player.hasPickedCard?'герой выбран':'выбирает героя'}</div>) : <div className="shrink-0 rounded-full border border-white/[.08] bg-white/[.035] px-2.5 py-1 text-slate-500">Ожидаем соперника...</div>}</div>}
        <div className="mt-3 rounded-xl border border-white/[.07] bg-white/[.035] p-3 sm:flex sm:items-center sm:justify-between sm:gap-4"><div className="flex min-w-0 items-center gap-3"><div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-violet-300/10 text-violet-200"><Sparkles size={16}/></div><div className="min-w-0 flex-1"><div className="text-[10px] font-bold uppercase tracking-[.15em] text-slate-500">Мой персонаж</div>{myCard?<div className="mt-0.5 flex min-w-0 items-center gap-2"><div role="button" tabIndex={0} aria-label={hidden?'Персонаж скрыт':myCard.name} aria-pressed={hidden} onClick={()=>setHidden(!hidden)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();setHidden(!hidden);}}} className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md py-1 pr-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300">{hidden?<span className="flex items-center gap-2 text-sm font-medium text-slate-400"><EyeOff size={16}/><span>Персонаж скрыт</span></span>:<><span className="h-2 w-2 shrink-0 rounded-full" style={{backgroundColor:myCard.accentColor}}/><CardAvatar src={showImages ? myCard.imageUrl : undefined} alt={myCard.name} size="sm" imageStyle={myCard.imageStyle} accentColor={myCard.accentColor} showPlaceholder={showImages}/><span className="truncate text-sm font-semibold text-slate-100">{myCard.name}</span></>}</div><button onClick={()=>setHidden(!hidden)} aria-label={hidden?'Показать персонажа':'Скрыть персонажа'} className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white">{hidden?<Eye size={15}/>:<EyeOff size={15}/>}</button></div>:<div className="mt-0.5 text-xs text-slate-400">Выберите героя вручную или случайно</div>}</div></div>
          <div className="mt-3 flex gap-2 sm:mt-0">{myCard?<><button onClick={()=>setSelectOpen(!selectOpen)} className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[.06]">Сменить <ChevronDown size={14}/></button><button onClick={chooseRandom} aria-label="Случайный персонаж" className="rounded-lg border border-white/10 px-3 py-2 text-slate-300 hover:bg-white/[.06]"><Shuffle size={14}/></button></>:<button onClick={chooseRandom} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-violet-300 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-violet-200"><Shuffle size={14}/>Случайный</button>}</div>
          {selectOpen&&<div className="mt-3 grid max-h-36 grid-cols-2 gap-1 overflow-y-auto border-t border-white/[.07] pt-2 sm:absolute sm:right-6 sm:top-[112px] sm:z-30 sm:w-80 sm:rounded-xl sm:border sm:bg-[#171a23] sm:p-2">{deck.cards.map(card=><button key={card.id} onClick={()=>selectCard(card)} className="truncate rounded-md px-2 py-1.5 text-left text-xs text-slate-300 hover:bg-white/10">{card.name}</button>)}</div>}
        </div>
      </div>
    </header>

    <main className="mx-auto max-w-7xl px-4 pt-5 sm:px-6 sm:pt-7"><div className="mb-4 flex items-end justify-between gap-4"><div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-violet-300">Детективная игра</p><h2 className="mt-1 text-xl font-bold text-white sm:text-2xl">Кто перед тобой?</h2></div><p className="hidden text-xs text-slate-500 sm:block">Нажми на карточку, чтобы исключить героя</p></div>
      <div className={`grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3.5 lg:grid-cols-4 ${compactGrid?'xl:grid-cols-6':''}`}>{deck.cards.map((card,index)=><BoardCard key={card.id} card={card} index={index} isCrossed={crossed.has(card.id)} busyAction={busyCards[card.id]} canEditAiCards={canEditAiCards} showGridMedia={showGridMedia} portraitGridMedia={portraitGridMedia} compact={compactGrid} onToggleCrossed={toggleCrossed} onOpenDetails={openDetails} onNextPhoto={handleNextPhoto} onReplaceCard={handleReplaceCard}/>)}</div>
      <div className="mt-6 flex items-center justify-center gap-2 text-xs text-slate-500"><span className="h-1.5 w-1.5 rounded-full bg-violet-300"/>Нажми «i» для досье — карточка останется на поле</div>
    </main>

    {roomOpen&&<div className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={()=>setRoomOpen(false)}><section role="dialog" aria-modal="true" aria-labelledby="room-title" onClick={event=>event.stopPropagation()} className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-white/10 bg-[#151821] p-5 shadow-2xl sm:rounded-2xl sm:p-6"><div className="mb-5 flex items-start justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-emerald-200">Совместная игра</p><h2 id="room-title" className="mt-1 text-xl font-bold text-white">{room?'Комната':'Игра с друзьями'}</h2></div><button aria-label="Закрыть" onClick={()=>setRoomOpen(false)} className="rounded-lg p-2 text-slate-400 hover:bg-white/10"><X size={18}/></button></div>
      {!room?<><label className="block text-xs font-medium text-slate-400">Ваше имя (необязательно)<input value={nickname} onChange={event=>saveNickname(event.target.value)} maxLength={24} placeholder="Ваше имя (необязательно)" className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#0e1016] px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-600 focus:border-emerald-200/40"/></label><button disabled={!socketConnected} onClick={()=>void createRoom()} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-300 px-4 py-3 text-sm font-bold text-slate-950 disabled:opacity-50"><Users size={16}/>Создать комнату</button><div className="my-5 flex items-center gap-3 text-[10px] uppercase tracking-widest text-slate-600"><span className="h-px flex-1 bg-white/10"/>или войдите по коду<span className="h-px flex-1 bg-white/10"/></div><form onSubmit={event=>{event.preventDefault();void joinRoom(roomCodeInput);}} className="flex gap-2"><input aria-label="Код комнаты" value={roomCodeInput} onChange={event=>setRoomCodeInput(event.target.value.toUpperCase().replace(/[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g,'').slice(0,4))} maxLength={4} placeholder="КОД" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0e1016] px-3 py-2.5 text-center font-mono text-lg font-bold tracking-[.35em] text-white outline-none placeholder:text-slate-600"/><button disabled={!socketConnected||roomCodeInput.length!==4} className="rounded-lg border border-white/10 px-5 text-sm font-bold text-slate-100 disabled:opacity-40">Войти</button></form>{!socketConnected&&<p className="mt-3 text-xs text-slate-500">Подключаемся к серверу комнат…</p>}</>:<><div className="grid gap-5 sm:grid-cols-[1fr_auto]"><div><p className="text-xs text-slate-500">Код комнаты</p><div className="mt-1 font-mono text-4xl font-black tracking-[.2em] text-white">{room.code}</div><button onClick={()=>void copyRoomLink()} className="mt-3 flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[.05]"><Copy size={14}/>Скопировать ссылку</button><p className="mt-2 break-all text-[10px] text-slate-600">{roomLink}</p></div><div className="mx-auto rounded-xl bg-white p-3 text-center"><QRCodeSVG value={roomLink} size={144} level="H" marginSize={3}/><p className="mt-2 text-[10px] font-medium text-slate-700">Отсканируйте с телефона друга</p></div></div><div className="mt-5"><h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Игроки · {room.players.length}</h3><ul className="space-y-2">{room.players.map(player=><li key={player.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/[.06] bg-white/[.025] px-3 py-2"><span className="min-w-0 truncate text-sm font-semibold text-slate-200">{player.name}{player.id===socketRef.current?.id?' (вы)':''}{player.isHost&&<span className="ml-2 rounded-full bg-amber-300/10 px-2 py-0.5 text-[9px] text-amber-200">Ведущий</span>}</span><span className="shrink-0 text-right text-[10px] text-slate-400">осталось {player.remaining} / {room.deck.cards.length}<span className={`ml-2 rounded-full px-2 py-1 ${player.hasPickedCard?'bg-emerald-300/10 text-emerald-200':'bg-white/[.06] text-slate-400'}`}>{player.hasPickedCard?'Герой выбран':'Выбирает героя'}</span></span></li>)}</ul></div><div className="mt-5 grid gap-2 sm:grid-cols-2"><button onClick={()=>void startNewRound()} className="rounded-lg bg-violet-300 px-3 py-2.5 text-xs font-bold text-slate-950 disabled:opacity-40">Новый раунд для всех</button><button onClick={()=>void leaveRoom()} className="rounded-lg border border-rose-200/15 px-3 py-2.5 text-xs font-semibold text-rose-200 hover:bg-rose-300/[.06]">Выйти из комнаты</button></div></>}
      {roomError&&<p role="alert" className="mt-4 rounded-lg border border-rose-300/20 bg-rose-400/[.07] px-3 py-2 text-xs text-rose-200">{roomError}</p>}
    </section></div>}

    {pickerOpen&&<div className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={()=>!generating&&setPickerOpen(false)}><section role="dialog" aria-modal="true" aria-labelledby="picker-title" onClick={event=>event.stopPropagation()} className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-white/10 bg-[#151821] shadow-2xl sm:rounded-2xl">
      <div className="flex shrink-0 items-center justify-between border-b border-white/[.08] px-5 py-3.5 sm:px-6">
        <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-violet-300">Новая партия</p><h2 id="picker-title" className="mt-0.5 text-lg font-bold text-white sm:text-xl">Выберите тему</h2></div>
        <button aria-label="Закрыть" disabled={generating} onClick={()=>setPickerOpen(false)} className="rounded-lg p-2 text-slate-400 hover:bg-white/10 disabled:opacity-40"><X size={18}/></button>
      </div>
      <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">
        <section className="rounded-xl border border-violet-200/10 bg-violet-200/[.035] p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-100">Своя тема (ИИ)</h3>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-lg border border-white/10 bg-[#0e1016] p-0.5">
                <button type="button" disabled={generating} onClick={()=>{setDeckSize(16);scheduleStorageWrite('guess-who-deck-size',()=>'16');}} className={`rounded-md px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${deckSize===16?'bg-violet-300 text-slate-950':'text-slate-400 hover:text-white'}`}>16 карт</button>
                <button type="button" disabled={generating} onClick={()=>{setDeckSize(24);scheduleStorageWrite('guess-who-deck-size',()=>'24');}} className={`rounded-md px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${deckSize===24?'bg-violet-300 text-slate-950':'text-slate-400 hover:text-white'}`}>24 карты</button>
              </div>
            </div>
          </div>
          <form onSubmit={event=>{event.preventDefault();if(!generating)void generate();}} className="mt-2.5 flex flex-col gap-2 sm:flex-row">
            <input value={themeInput} onChange={event=>setThemeInput(event.target.value)} disabled={generating} minLength={2} maxLength={80} placeholder="Например: Наруто, Смешарики, Ведьмак, Исторические личности..." className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0e1016] px-3 py-2 text-sm text-white outline-none placeholder:text-slate-600 focus:border-violet-300/40 disabled:opacity-50"/>
            <button disabled={generating||themeInput.trim().length<2} className="flex items-center justify-center gap-2 rounded-lg bg-violet-300 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">{generating?<><LoaderCircle size={16} className="animate-spin"/>Собираем...</>:<><Sparkles size={15}/>Сгенерировать</>}</button>
          </form>
          {deck.id.startsWith('ai-')&&themeInput.trim().toLocaleLowerCase('ru')===deck.theme.toLocaleLowerCase('ru')&&!generating&&<button disabled={generating} onClick={()=>void generate(true)} className="mt-2 text-xs font-semibold text-violet-200">Обновить заново</button>}
          <div className="mt-2.5 flex flex-wrap gap-1.5">{['Ведьмак','Наруто','Властелин колец','Шрек'].map(suggestion=><button key={suggestion} type="button" disabled={generating} onClick={()=>setThemeInput(suggestion)} className="rounded-full border border-white/10 px-2.5 py-1 text-xs text-slate-400 hover:text-violet-100 disabled:opacity-40">{suggestion}</button>)}</div>
          {generating&&<DeckGeneratingState topic={themeInput} cardCount={deckSize}/>}
          {generationError&&<p role="alert" className="mt-3 rounded-lg border border-rose-300/20 bg-rose-400/[.07] px-3 py-2 text-xs text-rose-200">{generationError}</p>}
        </section>

        <section className="mt-4">
          <h3 className="mb-2.5 text-sm font-bold text-slate-100">Готовые наборы</h3>
          <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:overflow-visible sm:pb-0">
            {categoryTabs.map(category=>(
              <button key={category} type="button" onClick={()=>setPresetCategory(category)} className={'shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors '+(presetCategory===category?(category==='Разное'?'border-amber-200/40 bg-amber-200/15 text-amber-100':'border-violet-200/40 bg-violet-200/10 text-violet-100'):'border-white/10 text-slate-400 hover:text-white')}>
                {category==='Разное'?'✨ Разное':category}<span className="ml-1 text-slate-500">({catalogCount(category)})</span>
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleCommunity.map(item=>{
              const previews=(item.previewImages?.length?item.previewImages:item.cards.map(card=>card.imageUrl).filter((url):url is string=>Boolean(url))).slice(0,2);
              const desc=item.cards.slice(0,2).map(card=>card.name).join(', ');
              return (
                <button key={item.id} onClick={()=>activateDeck({id:`community-${item.id}`,theme:formatDeckTitle(item.title),category:'Разное',meta:item.meta,cards:item.cards})} className="flex flex-col justify-between rounded-xl border border-amber-200/15 bg-white/[.025] p-3 text-left transition hover:border-amber-200/35">
                  <div>
                    <span className="line-clamp-2 text-sm font-bold leading-snug text-white">{formatDeckTitle(item.title)}</span>
                    <div className="mt-2 flex items-center gap-2.5">
                      {previews.length>0&&<div className="flex shrink-0 items-center gap-1.5">{previews.map((src,i)=><img key={i} src={src} alt="" loading="lazy" onError={e=>{(e.currentTarget as HTMLImageElement).style.display='none';}} className="h-11 w-11 rounded-lg object-cover object-top ring-1 ring-white/10 sm:h-12 sm:w-12"/>)}</div>}
                      <span className="min-w-0 flex-1 line-clamp-2 text-[11px] leading-snug text-slate-400">{desc}</span>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-[10px]">
                    <span className="font-semibold text-slate-300">{item.cardCount} карт</span>
                    <span className="rounded-full bg-amber-200/10 px-2 py-0.5 font-semibold text-amber-100">Разное</span>
                  </div>
                </button>
              );
            })}
            {visiblePools.map(pool=>{
              const previews=(pool.previewImages||[]).slice(0,2);
              return (
                <button key={pool.id} disabled={rollingPool} onClick={()=>void rollPool(pool.id,pool.name,deckSize)} className="flex flex-col justify-between rounded-xl border border-emerald-200/15 bg-gradient-to-br from-violet-300/[.08] to-emerald-300/[.035] p-3 text-left transition hover:border-emerald-200/30 disabled:opacity-60">
                  <div>
                    <span className="line-clamp-2 text-sm font-bold leading-snug text-white">{pool.name}</span>
                    <div className="mt-2 flex items-center gap-2.5">
                      {previews.length>0&&<div className="flex shrink-0 items-center gap-1.5">{previews.map((src,i)=><img key={i} src={src} alt="" loading="lazy" onError={e=>{(e.currentTarget as HTMLImageElement).style.display='none';}} className="h-11 w-11 rounded-lg object-cover object-top ring-1 ring-white/10 sm:h-12 sm:w-12"/>)}</div>}
                      <span className="min-w-0 flex-1 line-clamp-2 text-[11px] leading-snug text-slate-400">{pool.description}</span>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-[10px]">
                    <span className="flex items-center gap-1 font-bold text-violet-200"><Shuffle size={11}/>{rollingPool?'Собираем...':`Случайные ${deckSize}`}</span>
                    <span className="rounded-full bg-emerald-200/10 px-2 py-0.5 font-semibold text-emerald-100">База · {pool.totalCards} шт.</span>
                  </div>
                </button>
              );
            })}
            {visiblePresets.map(preset=>{
              const previews=(preset.previewImages?.length?preset.previewImages:preset.cards.map(card=>card.imageUrl).filter((url):url is string=>Boolean(url))).slice(0,2);
              const desc=preset.cards.slice(0,2).map(card=>card.name).join(', ');
              return (
                <button key={preset.id} onClick={()=>activateDeck(preset)} className="flex flex-col justify-between rounded-xl border border-white/[.08] bg-white/[.025] p-3 text-left transition hover:border-violet-200/25">
                  <div>
                    <span className="line-clamp-2 text-sm font-bold leading-snug text-white">{preset.theme}</span>
                    <div className="mt-2 flex items-center gap-2.5">
                      {previews.length>0&&<div className="flex shrink-0 items-center gap-1.5">{previews.map((src,i)=><img key={i} src={src} alt="" loading="lazy" onError={e=>{(e.currentTarget as HTMLImageElement).style.display='none';}} className="h-11 w-11 rounded-lg object-cover object-top ring-1 ring-white/10 sm:h-12 sm:w-12"/>)}</div>}
                      <span className="min-w-0 flex-1 line-clamp-2 text-[11px] leading-snug text-slate-400">{desc}</span>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-[10px]">
                    <span className="font-semibold text-slate-300">{preset.cards.length} карт</span>
                    {preset.category&&<span className="rounded-full bg-white/[.06] px-2 py-0.5 text-slate-400">{preset.category}</span>}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {recentDecks.length>0&&<section className="mt-5"><h3 className="mb-2.5 text-sm font-bold text-slate-100">Недавние колоды</h3><div className="flex flex-wrap gap-2">{recentDecks.map(recent=><button key={recent.id+recent.theme} onClick={()=>activateDeck(recent)} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:text-white">{recent.theme} <span className="text-slate-500">· {recent.cards.length}</span></button>)}</div></section>}
      </div>
    </section></div>}
    <AdminModal open={adminOpen} onClose={()=>setAdminOpen(false)} activeDeck={deck} onCommunityUpdated={refreshCommunityDecks}/>

    {details&&<div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={()=>!replacingCard&&setDetails(null)}><section role="dialog" aria-modal="true" aria-labelledby="dossier-title" onClick={event=>event.stopPropagation()} className="w-full max-w-lg rounded-t-2xl border border-white/10 bg-[#151821] p-5 shadow-2xl sm:rounded-2xl sm:p-6"><div className="mb-5 flex items-start justify-between"><div className="flex items-start gap-3"><div className="mt-1 h-10 w-1 rounded-full" style={{backgroundColor:details.accentColor}}/><CardAvatar src={showImages ? details.imageUrl : undefined} alt={details.name} size="lg" imageStyle={details.imageStyle} accentColor={details.accentColor} showPlaceholder={showImages}/><div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-slate-500">Досье персонажа</p><h2 id="dossier-title" className="mt-1 text-xl font-bold text-white">{details.name}</h2><p className="mt-1 text-xs text-slate-400">{details.tagline}</p></div></div><button aria-label="Закрыть" disabled={replacingCard} onClick={()=>setDetails(null)} className="rounded-lg p-2 text-slate-400 hover:bg-white/10 disabled:opacity-40"><X size={18}/></button></div><p className="text-sm leading-relaxed text-slate-300">{details.dossier.summary}</p><div className="mt-5"><h3 className="mb-2 text-[10px] font-bold uppercase tracking-[.15em] text-slate-500">Факты</h3><ul className="space-y-2">{details.dossier.facts.map(fact=><li key={fact} className="flex gap-2 text-sm leading-relaxed text-slate-300"><span className="mt-2 h-1 w-1 shrink-0 rounded-full" style={{backgroundColor:details.accentColor}}/>{fact}</li>)}</ul></div><button disabled={replacingCard} onClick={()=>selectCard(details)} className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-violet-300 px-4 py-3 text-sm font-bold text-slate-950 disabled:opacity-50"><Check size={16}/>Выбрать своим персонажем</button><button disabled={replacingCard} onClick={()=>void replaceCard()} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 px-4 py-2.5 text-sm font-semibold text-slate-300 hover:border-violet-200/25 hover:text-white disabled:opacity-50">{replacingCard?<><RefreshCw size={15} className="animate-spin"/>Подбираем замену...</>:<><RefreshCw size={15}/>{deck.poolId?'Заменить карточку из базы':'Заменить карточку (ИИ)'}</>}</button>{replacementError&&<p role="alert" className="mt-2 rounded-lg border border-rose-300/20 bg-rose-400/[.07] px-3 py-2 text-xs text-rose-200">{replacementError}</p>}</section></div>}
    {notice&&<div role="status" className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-white/10 bg-[#20232d] px-4 py-2 text-sm text-slate-200">{notice}<button onClick={()=>setNotice('')} className="ml-3 text-slate-400">×</button></div>}
  </div>;
}
