import type { Deck } from './types';

export type RoomPlayer = { id: string; name: string; remaining: number; hasPickedCard: boolean; isHost: boolean };
export type RoomState = { code: string; deck: Deck; roundId: number; players: RoomPlayer[]; updatedAt: number };
export type RoomProgressState = { code: string; roundId: number; players: RoomPlayer[]; updatedAt: number };
