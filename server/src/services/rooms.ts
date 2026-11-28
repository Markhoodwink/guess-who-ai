import type { Server, Socket } from 'socket.io';
import { applyDeckColors } from './deckGenerator.js';
import type { CharacterCard } from '../types.js';
import type { Deck } from '../types.js';

export interface RoomPlayer { id: string; name: string; remaining: number; hasPickedCard: boolean; isHost: boolean }
export interface RoomState { code: string; deck: Deck; roundId: number; players: RoomPlayer[]; updatedAt: number }
export interface RoomProgressState { code: string; roundId: number; players: RoomPlayer[]; updatedAt: number }
type Success = { ok: true; state: RoomState };
type Failure = { ok: false; error: string };
type Ack = (response: Success | Failure | { ok: true }) => void;
interface Room { code: string; deck: Deck; roundId: number; players: RoomPlayer[]; updatedAt: number }
interface RoomsPayload { code?: unknown; deck?: unknown; playerName?: unknown; remaining?: unknown; hasPickedCard?: unknown; oldCardId?: unknown; newCard?: unknown; cards?: unknown }
interface ProgressThrottleState { lastBroadcastAt: number; timer: NodeJS.Timeout | null }

const rooms = new Map<string, Room>();
const socketRooms = new Map<string, string>();
const socketProgressState = new Map<string, ProgressThrottleState>();
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const staleAfterMs = 2 * 60 * 60 * 1000;
const progressCoalesceMs = 100;

function publicState(room: Room): RoomState {
  return { code: room.code, deck: room.deck, roundId: room.roundId, players: room.players.map(player => ({ ...player })), updatedAt: room.updatedAt };
}
function progressState(room: Room): RoomProgressState {
  return { code: room.code, roundId: room.roundId, players: room.players.map(player => ({ ...player })), updatedAt: room.updatedAt };
}
function acknowledge(ack: Ack | undefined, result: Success | Failure | { ok: true }): void {
  if (typeof ack === 'function') ack(result);
}
function touch(room: Room): void { room.updatedAt = Date.now(); }
function broadcast(io: Server, room: Room): void { io.to(room.code).emit('room:state', publicState(room)); }
function broadcastProgress(io: Server, room: Room): void { io.to(room.code).emit('room:progress', progressState(room)); }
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
function resetProgress(room: Room): void {
  clearRoomProgressTimers(room);
  room.roundId += 1;
  for (const player of room.players) {
    player.remaining = room.deck.cards.length;
    player.hasPickedCard = false;
  }
  touch(room);
}
function removeSocket(io: Server, socket: Socket, dropProgressState = false): void {
  clearSocketProgressTimer(socket.id, dropProgressState);
  const code = socketRooms.get(socket.id);
  if (!code) return;
  socketRooms.delete(socket.id);
  socket.leave(code);
  const room = rooms.get(code);
  if (!room) return;
  room.players = room.players.filter(player => player.id !== socket.id);
  if (!room.players.length) {
    rooms.delete(code);
    return;
  }
  if (!room.players.some(player => player.isHost)) room.players[0].isHost = true;
  touch(room);
  broadcast(io, room);
}

export function attachRoomHandlers(io: Server): void {
  io.on('connection', socket => {
    socket.on('room:create', (payload: RoomsPayload, ack?: Ack) => {
      if (!validDeck(payload?.deck)) return acknowledge(ack, { ok: false, error: 'Не удалось загрузить колоду для комнаты.' });
      removeSocket(io, socket);
      const code = makeCode();
      const room: Room = {
        code, deck: payload.deck, roundId: 1, updatedAt: Date.now(),
        players: [{ id: socket.id, name: playerName(payload.playerName, 1), remaining: payload.deck.cards.length, hasPickedCard: false, isHost: true }]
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
      const player = { id: socket.id, name: playerName(payload?.playerName, room.players.length + 1), remaining: room.deck.cards.length, hasPickedCard: false, isHost: false };
      room.players.push(player);
      touch(room);
      socket.join(room.code);
      socketRooms.set(socket.id, room.code);
      broadcast(io, room);
      acknowledge(ack, { ok: true, state: publicState(room) });
    });

    socket.on('room:leave', (payload: RoomsPayload, ack?: Ack) => {
      const room = findRoom(payload?.code);
      if (!room || socketRooms.get(socket.id) !== room.code) return acknowledge(ack, { ok: false, error: 'Вы не состоите в этой комнате.' });
      removeSocket(io, socket);
      socket.leave(room.code);
      acknowledge(ack, { ok: true });
    });

    socket.on('room:setDeck', (payload: RoomsPayload, ack?: Ack) => {
      const room = findRoom(payload?.code);
      if (!room || socketRooms.get(socket.id) !== room.code) return acknowledge(ack, { ok: false, error: 'Комната не найдена. Проверьте код.' });
      if (!validDeck(payload.deck)) return acknowledge(ack, { ok: false, error: 'Не удалось загрузить колоду для комнаты.' });
      room.deck = payload.deck;
      resetProgress(room);
      broadcast(io, room);
      acknowledge(ack, { ok: true, state: publicState(room) });
    });

    socket.on('room:newRound', (payload: RoomsPayload, ack?: Ack) => {
      const room = findRoom(payload?.code);
      if (!room || socketRooms.get(socket.id) !== room.code) return acknowledge(ack, { ok: false, error: 'Комната не найдена. Проверьте код.' });
      resetProgress(room);
      broadcast(io, room);
      acknowledge(ack, { ok: true, state: publicState(room) });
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
