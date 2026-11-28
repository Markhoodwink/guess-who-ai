import type { Server, Socket } from 'socket.io';
import { applyDeckColors } from './deckGenerator.js';
import type { CharacterCard, Deck } from '../types.js';

export type RoomMode = 'classic' | 'host_vs_all';
export type PartyPhase = 'picking' | 'playing' | 'round_over';
export type PartyAnswer = 'yes' | 'no' | 'unsure';

export interface PartyHistoryEntry {
  id: string;
  askerName: string;
  question: string;
  answer: PartyAnswer;
  timestamp: number;
}

export interface PartyRoundResult {
  winnerType: 'detective' | 'host';
  winnerPlayerId: string;
  winnerName: string;
  secretCardId: string;
  secretCardName: string;
  pointsAwarded: Record<string, number>;
  reason: string;
}

export interface PartyRoundState {
  phase: PartyPhase;
  roundNumber: number;
  hostPlayerId: string;
  turnPlayerId: string | null;
  pendingQuestion: { playerId: string; playerName: string; text: string } | null;
  history: PartyHistoryEntry[];
  eliminatedGuessers: string[];
  roundResult: PartyRoundResult | null;
}

export interface RoomPlayer {
  id: string;
  name: string;
  remaining: number;
  hasPickedCard: boolean;
  isHost: boolean;
  score: number;
  guessUsed: boolean;
}

export interface RoomState {
  code: string;
  deck: Deck;
  roundId: number;
  mode: RoomMode;
  party?: PartyRoundState;
  players: RoomPlayer[];
  updatedAt: number;
}

export interface RoomProgressState {
  code: string;
  roundId: number;
  players: RoomPlayer[];
  updatedAt: number;
}

export interface RoomPartyState {
  code: string;
  roundId: number;
  mode: RoomMode;
  party?: PartyRoundState;
  players: RoomPlayer[];
  updatedAt: number;
  notice?: string;
}

type Success = { ok: true; state?: RoomState; secretCardId?: string | null };
type Failure = { ok: false; error: string };
type Ack = (response: Success | Failure) => void;

interface Room {
  code: string;
  deck: Deck;
  roundId: number;
  mode: RoomMode;
  party?: PartyRoundState;
  secretCardId: string | null;
  players: RoomPlayer[];
  updatedAt: number;
}

interface RoomsPayload {
  code?: unknown;
  deck?: unknown;
  playerName?: unknown;
  remaining?: unknown;
  hasPickedCard?: unknown;
  oldCardId?: unknown;
  newCard?: unknown;
  cards?: unknown;
  mode?: unknown;
  cardId?: unknown;
  text?: unknown;
  answer?: unknown;
}

interface ProgressThrottleState { lastBroadcastAt: number; timer: NodeJS.Timeout | null }

const rooms = new Map<string, Room>();
const socketRooms = new Map<string, string>();
const socketProgressState = new Map<string, ProgressThrottleState>();
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const staleAfterMs = 2 * 60 * 60 * 1000;
const progressCoalesceMs = 100;
const maxHistoryEntries = 20;

function clonePartyState(party: PartyRoundState): PartyRoundState {
  return {
    phase: party.phase,
    roundNumber: party.roundNumber,
    hostPlayerId: party.hostPlayerId,
    turnPlayerId: party.turnPlayerId,
    pendingQuestion: party.pendingQuestion ? { ...party.pendingQuestion } : null,
    history: party.history.map(entry => ({ ...entry })),
    eliminatedGuessers: [...party.eliminatedGuessers],
    roundResult: party.roundResult
      ? { ...party.roundResult, pointsAwarded: { ...party.roundResult.pointsAwarded } }
      : null,
  };
}

function publicState(room: Room): RoomState {
  return {
    code: room.code,
    deck: room.deck,
    roundId: room.roundId,
    mode: room.mode,
    ...(room.party ? { party: clonePartyState(room.party) } : {}),
    players: room.players.map(player => ({ ...player })),
    updatedAt: room.updatedAt,
  };
}

function progressState(room: Room): RoomProgressState {
  return {
    code: room.code,
    roundId: room.roundId,
    players: room.players.map(player => ({ ...player })),
    updatedAt: room.updatedAt,
  };
}

function partyState(room: Room, notice?: string): RoomPartyState {
  return {
    code: room.code,
    roundId: room.roundId,
    mode: room.mode,
    ...(room.party ? { party: clonePartyState(room.party) } : {}),
    players: room.players.map(player => ({ ...player })),
    updatedAt: room.updatedAt,
    ...(notice ? { notice } : {}),
  };
}

function acknowledge(ack: Ack | undefined, result: Success | Failure): void {
  if (typeof ack === 'function') ack(result);
}

function touch(room: Room): void {
  room.updatedAt = Date.now();
}

function broadcast(io: Server, room: Room): void {
  io.to(room.code).emit('room:state', publicState(room));
}

function broadcastProgress(io: Server, room: Room): void {
  io.to(room.code).emit('room:progress', progressState(room));
}

function broadcastParty(io: Server, room: Room, notice?: string): void {
  io.to(room.code).emit('room:party', partyState(room, notice));
}

function emitHostSecret(io: Server, socketId: string | null | undefined, secretCardId: string | null): void {
  if (socketId) io.to(socketId).emit('room:hostSecret', { secretCardId });
}

function clearSocketProgressTimer(socketId: string, dropState = false): void {
  const state = socketProgressState.get(socketId);
  if (!state) return;
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = null;
  }
  if (dropState) socketProgressState.delete(socketId);
}

function clearRoomProgressTimers(room: Room): void {
  for (const player of room.players) {
    clearSocketProgressTimer(player.id);
  }
}

function findRoom(code: unknown): Room | undefined {
  if (typeof code !== 'string') return undefined;
  return rooms.get(code.trim().toUpperCase());
}

function validDeck(deck: unknown): deck is Deck {
  if (!deck || typeof deck !== 'object') return false;
  const value = deck as Partial<Deck>;
  return typeof value.id === 'string' && typeof value.theme === 'string' && Array.isArray(value.cards) && value.cards.length > 0;
}

function validCharacterCard(card: unknown): card is CharacterCard {
  if (!card || typeof card !== 'object') return false;
  const value = card as Partial<CharacterCard>;
  return typeof value.id === 'string' && typeof value.name === 'string' && typeof value.tagline === 'string' && typeof value.accentColor === 'string'
    && Array.isArray(value.tags) && value.tags.length === 3 && value.tags.every(tag => typeof tag === 'string')
    && Boolean(value.dossier) && typeof value.dossier?.summary === 'string' && Array.isArray(value.dossier?.facts) && value.dossier.facts.every(fact => typeof fact === 'string');
}

function playerName(value: unknown, count: number): string {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 24) : `Игрок ${count}`;
}

function makeCode(): string {
  let code = '';
  do {
    code = Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function createPartyState(hostPlayerId: string, roundNumber: number): PartyRoundState {
  return {
    phase: 'picking',
    roundNumber,
    hostPlayerId,
    turnPlayerId: null,
    pendingQuestion: null,
    history: [],
    eliminatedGuessers: [],
    roundResult: null,
  };
}

function activeDetectives(room: Room): RoomPlayer[] {
  const hostId = room.party?.hostPlayerId;
  return room.players.filter(player => player.id !== hostId && !player.guessUsed);
}

function nextTurnPlayerId(room: Room, afterPlayerId: string | null): string | null {
  const hostId = room.party?.hostPlayerId;
  if (!hostId) return null;
  const isActiveDetective = (player: RoomPlayer) => player.id !== hostId && !player.guessUsed;
  const active = room.players.filter(isActiveDetective);
  if (!active.length) return null;
  if (!afterPlayerId) return active[0].id;
  const currentIdx = room.players.findIndex(player => player.id === afterPlayerId);
  if (currentIdx < 0) return active[0].id;
  for (let offset = 1; offset <= room.players.length; offset += 1) {
    const candidate = room.players[(currentIdx + offset) % room.players.length];
    if (isActiveDetective(candidate)) return candidate.id;
  }
  return active[0].id;
}

function resolveHostRoundWin(room: Room): boolean {
  if (room.mode !== 'host_vs_all' || !room.party || room.party.phase !== 'playing' || !room.secretCardId) return false;
  const hostId = room.party.hostPlayerId;
  const hostPlayer = room.players.find(player => player.id === hostId);
  const detectives = room.players.filter(player => player.id !== hostId);
  if (!hostPlayer || !detectives.length || detectives.some(player => !player.guessUsed)) return false;

  hostPlayer.score += 2;
  const secretCard = room.deck.cards.find(card => card.id === room.secretCardId);
  const totalHostRoundPoints = 2 + room.party.eliminatedGuessers.length;
  room.party.phase = 'round_over';
  room.party.turnPlayerId = null;
  room.party.pendingQuestion = null;
  room.party.roundResult = {
    winnerType: 'host',
    winnerPlayerId: hostId,
    winnerName: hostPlayer.name,
    secretCardId: room.secretCardId,
    secretCardName: secretCard?.name || '',
    pointsAwarded: { [hostId]: totalHostRoundPoints },
    reason: 'Никто из детективов не угадал героя — победа ведущего!',
  };
  return true;
}

function resetPlayersForNewRound(room: Room): void {
  clearRoomProgressTimers(room);
  room.roundId += 1;
  room.secretCardId = null;
  for (const player of room.players) {
    player.remaining = room.deck.cards.length;
    player.hasPickedCard = false;
    player.guessUsed = false;
  }
  touch(room);
}

function rotateNextHost(room: Room): string {
  const currentHostId = room.party?.hostPlayerId;
  if (!currentHostId) return room.players[0].id;
  const idx = room.players.findIndex(player => player.id === currentHostId);
  if (idx < 0) return room.players[0].id;
  return room.players[(idx + 1) % room.players.length].id;
}

function startNextPartyRound(io: Server, room: Room, rotateHost: boolean): void {
  const previousHostId = room.party?.hostPlayerId || null;
  const nextHostId = rotateHost ? rotateNextHost(room) : (previousHostId && room.players.some(p => p.id === previousHostId) ? previousHostId : room.players[0].id);
  const nextRoundNumber = (room.party?.roundNumber || 0) + 1;

  resetPlayersForNewRound(room);
  room.party = createPartyState(nextHostId, nextRoundNumber);
  emitHostSecret(io, previousHostId, null);
  if (nextHostId !== previousHostId) emitHostSecret(io, nextHostId, null);
}

function removeSocket(io: Server, socket: Socket, dropProgressState = false): void {
  clearSocketProgressTimer(socket.id, dropProgressState);
  const code = socketRooms.get(socket.id);
  if (!code) return;
  socketRooms.delete(socket.id);
  socket.leave(code);
  const room = rooms.get(code);
  if (!room) return;

  const wasPartyHost = room.mode === 'host_vs_all' && room.party?.hostPlayerId === socket.id;
  const wasTurnPlayer = room.mode === 'host_vs_all' && room.party?.turnPlayerId === socket.id;
  const turnBeforeRemoval = room.party?.turnPlayerId ?? null;

  room.players = room.players.filter(player => player.id !== socket.id);
  if (!room.players.length) {
    rooms.delete(code);
    return;
  }
  if (!room.players.some(player => player.isHost)) room.players[0].isHost = true;

  let notice: string | undefined;
  if (room.mode === 'host_vs_all' && room.party) {
    room.party.eliminatedGuessers = room.party.eliminatedGuessers.filter(id => id !== socket.id);
    if (room.party.pendingQuestion?.playerId === socket.id) {
      room.party.pendingQuestion = null;
    }
    if (wasPartyHost && room.party.phase !== 'round_over') {
      room.secretCardId = null;
      room.party.turnPlayerId = null;
      room.party.pendingQuestion = null;
      notice = 'Ведущий вышел из комнаты. Нажмите «Новый раунд», чтобы назначить нового ведущего.';
    } else if (room.party.phase === 'playing') {
      if (!resolveHostRoundWin(room) && (wasTurnPlayer || turnBeforeRemoval === null)) {
        room.party.turnPlayerId = nextTurnPlayerId(room, null);
      }
    }
  }

  touch(room);
  broadcast(io, room);
  if (notice) io.to(room.code).emit('room:notice', { message: notice });
}

export function attachRoomHandlers(io: Server): void {
  io.on('connection', socket => {
    socket.on('room:create', (payload: RoomsPayload, ack?: Ack) => {
      if (!validDeck(payload?.deck)) return acknowledge(ack, { ok: false, error: 'Не удалось загрузить колоду для комнаты.' });
      removeSocket(io, socket);
      const code = makeCode();
      const room: Room = {
        code,
        deck: payload.deck,
        roundId: 1,
        mode: 'classic',
        secretCardId: null,
        updatedAt: Date.now(),
        players: [{
          id: socket.id,
          name: playerName(payload.playerName, 1),
          remaining: payload.deck.cards.length,
          hasPickedCard: false,
          isHost: true,
          score: 0,
          guessUsed: false,
        }],
      };
      rooms.set(code, room);
      socket.join(code);
      socketRooms.set(socket.id, code);
      acknowledge(ack, { ok: true, state: publicState(room) });
    });

    socket.on('room:join', (payload: RoomsPayload, ack?: Ack) => {
      const room = findRoom(payload?.code);
      if (!room) return acknowledge(ack, { ok: false, error: 'Комната не найдена. Проверьте код.' });
      removeSocket(io, socket);
      const player: RoomPlayer = {
        id: socket.id,
        name: playerName(payload?.playerName, room.players.length + 1),
        remaining: room.deck.cards.length,
        hasPickedCard: false,
        isHost: false,
        score: 0,
        guessUsed: false,
      };
      room.players.push(player);
      if (room.mode === 'host_vs_all' && room.party?.phase === 'playing' && !room.party.turnPlayerId) {
        room.party.turnPlayerId = player.id;
      }
      touch(room);
      socket.join(room.code);
      socketRooms.set(socket.id, room.code);
      broadcast(io, room);
      acknowledge(ack, { ok: true, state: publicState(room) });
    });

    socket.on('room:leave', (payload: RoomsPayload, ack?: Ack) => {
      const room = findRoom(payload?.code);
      if (!room || socketRooms.get(socket.id) !== room.code) return acknowledge(ack, { ok: false, error: 'Вы не состоите в этой комнате.' });
      emitHostSecret(io, socket.id, null);
      removeSocket(io, socket);
      socket.leave(room.code);
      acknowledge(ack, { ok: true });
    });

    socket.on('room:setDeck', (payload: RoomsPayload, ack?: Ack) => {
      const room = findRoom(payload?.code);
      if (!room || socketRooms.get(socket.id) !== room.code) return acknowledge(ack, { ok: false, error: 'Комната не найдена. Проверьте код.' });
      if (!validDeck(payload.deck)) return acknowledge(ack, { ok: false, error: 'Не удалось загрузить колоду для комнаты.' });
      room.deck = payload.deck;
      if (room.mode === 'host_vs_all' && room.party) {
        startNextPartyRound(io, room, false);
      } else {
        resetPlayersForNewRound(room);
      }
      broadcast(io, room);
      acknowledge(ack, { ok: true, state: publicState(room) });
    });

    socket.on('room:newRound', (payload: RoomsPayload, ack?: Ack) => {
      const room = findRoom(payload?.code);
      if (!room || socketRooms.get(socket.id) !== room.code) return acknowledge(ack, { ok: false, error: 'Комната не найдена. Проверьте код.' });
      if (room.mode === 'host_vs_all' && room.party) {
        startNextPartyRound(io, room, true);
        broadcastParty(io, room);
        acknowledge(ack, { ok: true });
        return;
      }
      resetPlayersForNewRound(room);
      broadcast(io, room);
      acknowledge(ack, { ok: true, state: publicState(room) });
    });

    socket.on('room:setMode', (payload: RoomsPayload, ack?: Ack) => {
      const room = findRoom(payload?.code);
      if (!room || socketRooms.get(socket.id) !== room.code) return acknowledge(ack, { ok: false, error: 'Комната не найдена. Проверьте код.' });
      const requester = room.players.find(item => item.id === socket.id);
      if (!requester?.isHost) return acknowledge(ack, { ok: false, error: 'Менять режим может только создатель комнаты.' });
      if (payload.mode !== 'classic' && payload.mode !== 'host_vs_all') return acknowledge(ack, { ok: false, error: 'Неизвестный режим игры.' });

      if (room.mode === payload.mode) return acknowledge(ack, { ok: true });
      const previousHostId = room.party?.hostPlayerId || null;
      resetPlayersForNewRound(room);
      emitHostSecret(io, previousHostId, null);
      room.mode = payload.mode;
      if (payload.mode === 'host_vs_all') {
        const hostId = room.players[0].id;
        room.party = createPartyState(hostId, 1);
        emitHostSecret(io, hostId, null);
      } else {
        delete room.party;
      }
      broadcastParty(io, room);
      acknowledge(ack, { ok: true });
    });

    socket.on('room:hostPickSecret', (payload: RoomsPayload, ack?: Ack) => {
      const room = findRoom(payload?.code);
      if (!room || socketRooms.get(socket.id) !== room.code) return acknowledge(ack, { ok: false, error: 'Комната не найдена. Проверьте код.' });
      if (room.mode !== 'host_vs_all' || !room.party) return acknowledge(ack, { ok: false, error: 'Комната не в режиме «Ведущий против всех».' });
      if (room.party.hostPlayerId !== socket.id) return acknowledge(ack, { ok: false, error: 'Загадать героя может только текущий ведущий.' });
      if (room.party.phase !== 'picking') return acknowledge(ack, { ok: false, error: 'Герой уже загадан в этом раунде.' });
      if (typeof payload.cardId !== 'string') return acknowledge(ack, { ok: false, error: 'Не выбрана карточка.' });

      const chosen = room.deck.cards.find(card => card.id === payload.cardId);
      if (!chosen) return acknowledge(ack, { ok: false, error: 'Карточка не найдена в текущей колоде.' });

      room.secretCardId = chosen.id;
      room.party.phase = 'playing';
      room.party.turnPlayerId = nextTurnPlayerId(room, null);
      const hostPlayer = room.players.find(item => item.id === socket.id);
      if (hostPlayer) hostPlayer.hasPickedCard = true;
      touch(room);
      emitHostSecret(io, socket.id, chosen.id);
      broadcastParty(io, room);
      acknowledge(ack, { ok: true, secretCardId: chosen.id });
    });

    socket.on('room:askQuestion', (payload: RoomsPayload, ack?: Ack) => {
      const room = findRoom(payload?.code);
      if (!room || socketRooms.get(socket.id) !== room.code) return acknowledge(ack, { ok: false, error: 'Комната не найдена. Проверьте код.' });
      if (room.mode !== 'host_vs_all' || !room.party || room.party.phase !== 'playing') return acknowledge(ack, { ok: false, error: 'Сейчас нельзя задавать вопрос.' });
      if (room.party.hostPlayerId === socket.id) return acknowledge(ack, { ok: false, error: 'Ведущий отвечает на вопросы детективов.' });
      if (room.party.turnPlayerId !== socket.id) return acknowledge(ack, { ok: false, error: 'Сейчас очередь другого игрока.' });

      const player = room.players.find(item => item.id === socket.id);
      if (!player || player.guessUsed) return acknowledge(ack, { ok: false, error: 'Вы уже завершили попытку в этом раунде.' });

      const text = typeof payload.text === 'string' ? payload.text.trim().slice(0, 140) : '';
      if (!text) return acknowledge(ack, { ok: false, error: 'Введите вопрос (до 140 символов).' });

      room.party.pendingQuestion = { playerId: player.id, playerName: player.name, text };
      touch(room);
      broadcastParty(io, room);
      acknowledge(ack, { ok: true });
    });

    socket.on('room:hostAnswer', (payload: RoomsPayload, ack?: Ack) => {
      const room = findRoom(payload?.code);
      if (!room || socketRooms.get(socket.id) !== room.code) return acknowledge(ack, { ok: false, error: 'Комната не найдена. Проверьте код.' });
      if (room.mode !== 'host_vs_all' || !room.party || room.party.phase !== 'playing') return acknowledge(ack, { ok: false, error: 'Раунд не активен.' });
      if (room.party.hostPlayerId !== socket.id) return acknowledge(ack, { ok: false, error: 'Отвечать может только текущий ведущий.' });
      if (payload.answer !== 'yes' && payload.answer !== 'no' && payload.answer !== 'unsure') return acknowledge(ack, { ok: false, error: 'Некорректный вариант ответа.' });

      const pending = room.party.pendingQuestion;
      const currentTurnPlayer = room.party.turnPlayerId ? room.players.find(item => item.id === room.party!.turnPlayerId) : undefined;
      const askerId = pending?.playerId || currentTurnPlayer?.id || null;
      const askerName = pending?.playerName || currentTurnPlayer?.name || 'Детектив';
      const questionText = pending?.text || 'Вопрос голосом';

      room.party.history.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        askerName,
        question: questionText,
        answer: payload.answer,
        timestamp: Date.now(),
      });
      if (room.party.history.length > maxHistoryEntries) {
        room.party.history = room.party.history.slice(-maxHistoryEntries);
      }
      room.party.pendingQuestion = null;
      room.party.turnPlayerId = nextTurnPlayerId(room, askerId);
      touch(room);
      broadcastParty(io, room);
      acknowledge(ack, { ok: true });
    });

    socket.on('room:skipTurn', (payload: RoomsPayload, ack?: Ack) => {
      const room = findRoom(payload?.code);
      if (!room || socketRooms.get(socket.id) !== room.code) return acknowledge(ack, { ok: false, error: 'Комната не найдена. Проверьте код.' });
      if (room.mode !== 'host_vs_all' || !room.party || room.party.phase !== 'playing') return acknowledge(ack, { ok: false, error: 'Раунд не активен.' });
      const requester = room.players.find(item => item.id === socket.id);
      if (!requester?.isHost && room.party.hostPlayerId !== socket.id) return acknowledge(ack, { ok: false, error: 'Пропустить ход может только ведущий или создатель комнаты.' });

      room.party.pendingQuestion = null;
      room.party.turnPlayerId = nextTurnPlayerId(room, room.party.turnPlayerId);
      touch(room);
      broadcastParty(io, room);
      acknowledge(ack, { ok: true });
    });

    socket.on('room:submitGuess', (payload: RoomsPayload, ack?: Ack) => {
      const room = findRoom(payload?.code);
      if (!room || socketRooms.get(socket.id) !== room.code) return acknowledge(ack, { ok: false, error: 'Комната не найдена. Проверьте код.' });
      if (room.mode !== 'host_vs_all' || !room.party || room.party.phase !== 'playing' || !room.secretCardId) return acknowledge(ack, { ok: false, error: 'Сейчас нельзя назвать героя.' });
      if (room.party.hostPlayerId === socket.id) return acknowledge(ack, { ok: false, error: 'Ведущий не может называть героя.' });
      const player = room.players.find(item => item.id === socket.id);
      if (!player) return acknowledge(ack, { ok: false, error: 'Вы не состоите в этой комнате.' });
      if (player.guessUsed) return acknowledge(ack, { ok: false, error: 'Вы уже использовали попытку в этом раунде.' });
      if (typeof payload.cardId !== 'string') return acknowledge(ack, { ok: false, error: 'Не выбрана карточка.' });

      const guessedCard = room.deck.cards.find(card => card.id === payload.cardId);
      if (!guessedCard) return acknowledge(ack, { ok: false, error: 'Карточка не найдена в колоде.' });

      player.guessUsed = true;
      const secretCard = room.deck.cards.find(card => card.id === room.secretCardId);

      if (guessedCard.id === room.secretCardId) {
        player.score += 3;
        room.party.phase = 'round_over';
        room.party.turnPlayerId = null;
        room.party.pendingQuestion = null;
        room.party.roundResult = {
          winnerType: 'detective',
          winnerPlayerId: player.id,
          winnerName: player.name,
          secretCardId: room.secretCardId,
          secretCardName: secretCard?.name || guessedCard.name,
          pointsAwarded: { [player.id]: 3 },
          reason: `${player.name} угадал секретного героя!`,
        };
        touch(room);
        broadcastParty(io, room);
        acknowledge(ack, { ok: true });
        return;
      }

      if (!room.party.eliminatedGuessers.includes(player.id)) {
        room.party.eliminatedGuessers.push(player.id);
      }
      const hostPlayer = room.players.find(item => item.id === room.party!.hostPlayerId);
      if (hostPlayer) hostPlayer.score += 1;

      if (room.party.pendingQuestion?.playerId === player.id) {
        room.party.pendingQuestion = null;
      }

      if (resolveHostRoundWin(room)) {
        touch(room);
        broadcastParty(io, room);
        acknowledge(ack, { ok: true });
        return;
      }

      if (room.party.turnPlayerId === player.id) {
        room.party.turnPlayerId = nextTurnPlayerId(room, player.id);
      } else if (!room.party.turnPlayerId && activeDetectives(room).length > 0) {
        room.party.turnPlayerId = nextTurnPlayerId(room, null);
      }
      touch(room);
      broadcastParty(io, room, `${player.name} промахнулся с догадкой!`);
      acknowledge(ack, { ok: true });
    });

    socket.on('room:nextPartyRound', (payload: RoomsPayload, ack?: Ack) => {
      const room = findRoom(payload?.code);
      if (!room || socketRooms.get(socket.id) !== room.code) return acknowledge(ack, { ok: false, error: 'Комната не найдена. Проверьте код.' });
      if (room.mode !== 'host_vs_all' || !room.party) return acknowledge(ack, { ok: false, error: 'Комната не в режиме «Ведущий против всех».' });
      const requester = room.players.find(item => item.id === socket.id);
      if (!requester?.isHost && room.party.hostPlayerId !== socket.id) return acknowledge(ack, { ok: false, error: 'Начать новый раунд может только ведущий или создатель комнаты.' });

      startNextPartyRound(io, room, true);
      broadcastParty(io, room);
      acknowledge(ack, { ok: true });
    });

    socket.on('room:updateProgress', (payload: RoomsPayload, ack?: Ack) => {
      const room = findRoom(payload?.code);
      if (!room || socketRooms.get(socket.id) !== room.code) return acknowledge(ack, { ok: false, error: 'Комната не найдена. Проверьте код.' });
      const player = room.players.find(item => item.id === socket.id);
      if (!player) return acknowledge(ack, { ok: false, error: 'Вы не состоите в этой комнате.' });
      const remaining = Number(payload.remaining);
      if (!Number.isInteger(remaining) || remaining < 0 || remaining > room.deck.cards.length || typeof payload.hasPickedCard !== 'boolean') return acknowledge(ack, { ok: false, error: 'Некорректный прогресс игры.' });

      if (player.remaining === remaining && player.hasPickedCard === payload.hasPickedCard) {
        return acknowledge(ack, { ok: true });
      }

      player.remaining = remaining;
      player.hasPickedCard = payload.hasPickedCard;
      touch(room);
      acknowledge(ack, { ok: true });

      let throttle = socketProgressState.get(socket.id);
      if (!throttle) {
        throttle = { lastBroadcastAt: 0, timer: null };
        socketProgressState.set(socket.id, throttle);
      }

      const now = Date.now();
      const elapsed = now - throttle.lastBroadcastAt;
      if (!throttle.timer && elapsed >= progressCoalesceMs) {
        throttle.lastBroadcastAt = now;
        broadcastProgress(io, room);
        return;
      }

      if (!throttle.timer) {
        const scheduledRoundId = room.roundId;
        const scheduledCode = room.code;
        const delay = Math.max(10, progressCoalesceMs - elapsed);
        throttle.timer = setTimeout(() => {
          const currentThrottle = socketProgressState.get(socket.id);
          if (currentThrottle) currentThrottle.timer = null;
          const activeRoom = rooms.get(scheduledCode);
          if (!activeRoom || activeRoom.roundId !== scheduledRoundId || socketRooms.get(socket.id) !== scheduledCode) return;
          if (currentThrottle) currentThrottle.lastBroadcastAt = Date.now();
          broadcastProgress(io, activeRoom);
        }, delay);
        throttle.timer.unref?.();
      }
    });

    socket.on('room:replaceCard', (payload: RoomsPayload, ack?: Ack) => {
      const room = findRoom(payload?.code);
      if (!room || socketRooms.get(socket.id) !== room.code) return acknowledge(ack, { ok: false, error: 'Комната не найдена. Проверьте код.' });
      if (typeof payload.oldCardId !== 'string' || !payload.oldCardId || !validCharacterCard(payload.newCard)) return acknowledge(ack, { ok: false, error: 'Не удалось проверить новую карточку.' });
      const oldIndex = room.deck.cards.findIndex(card => card.id === payload.oldCardId);
      if (oldIndex < 0) return acknowledge(ack, { ok: false, error: 'Карточка для замены уже отсутствует в комнате.' });
      if (Array.isArray(payload.cards)) {
        if (payload.cards.length !== room.deck.cards.length || !payload.cards.every(validCharacterCard)) return acknowledge(ack, { ok: false, error: 'Состав обновлённой колоды не совпадает с комнатой.' });
        const cards = payload.cards as CharacterCard[];
        if (cards[oldIndex].id !== payload.newCard.id || cards.some((card, index) => index !== oldIndex && card.id === payload.oldCardId)) return acknowledge(ack, { ok: false, error: 'Новая карточка не совпадает с обновлённой колодой.' });
        room.deck.cards = applyDeckColors(cards);
      } else {
        room.deck.cards[oldIndex] = payload.newCard;
        room.deck.cards = applyDeckColors(room.deck.cards);
      }
      if (room.mode === 'host_vs_all' && room.secretCardId === payload.oldCardId) {
        room.secretCardId = payload.newCard.id;
        emitHostSecret(io, room.party?.hostPlayerId, room.secretCardId);
      }
      touch(room);
      broadcast(io, room);
      acknowledge(ack, { ok: true, state: publicState(room) });
    });

    socket.on('disconnect', () => removeSocket(io, socket, true));
  });

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms) {
      if (now - room.updatedAt > staleAfterMs) {
        clearRoomProgressTimers(room);
        io.to(code).emit('room:closed', { error: 'Срок действия комнаты истёк.' });
        io.in(code).socketsLeave(code);
        for (const player of room.players) {
          socketRooms.delete(player.id);
          socketProgressState.delete(player.id);
        }
        rooms.delete(code);
      }
    }
  }, 10 * 60 * 1000);
  cleanup.unref();
}
