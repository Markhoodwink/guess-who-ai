import type { Deck } from './types';

export type RoomMode = 'classic' | 'host_vs_all';
export type PartyPhase = 'picking' | 'playing' | 'round_over';
export type PartyAnswer = 'yes' | 'no' | 'unsure';

export type PartyHistoryEntry = {
  id: string;
  askerName: string;
  question: string;
  answer: PartyAnswer;
  timestamp: number;
};

export type PartyRoundResult = {
  winnerType: 'detective' | 'host';
  winnerPlayerId: string;
  winnerName: string;
  secretCardId: string;
  secretCardName: string;
  pointsAwarded: Record<string, number>;
  reason: string;
};

export type PartyRoundState = {
  phase: PartyPhase;
  roundNumber: number;
  hostPlayerId: string;
  turnPlayerId: string | null;
  pendingQuestion: { playerId: string; playerName: string; text: string } | null;
  history: PartyHistoryEntry[];
  eliminatedGuessers: string[];
  roundResult: PartyRoundResult | null;
};

export type RoomPlayer = {
  id: string;
  name: string;
  remaining: number;
  hasPickedCard: boolean;
  isHost: boolean;
  score: number;
  guessUsed: boolean;
};

export type RoomState = {
  code: string;
  deck: Deck;
  roundId: number;
  mode: RoomMode;
  party?: PartyRoundState;
  players: RoomPlayer[];
  updatedAt: number;
};

export type RoomProgressState = {
  code: string;
  roundId: number;
  players: RoomPlayer[];
  updatedAt: number;
};

export type RoomPartyState = {
  code: string;
  roundId: number;
  mode: RoomMode;
  party?: PartyRoundState;
  players: RoomPlayer[];
  updatedAt: number;
  notice?: string;
};
