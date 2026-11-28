import type { CardPoolSummary, CharacterCard, Deck } from '../../types.js';
import { applyDeckColors } from '../../services/deckGenerator.js';
import { applyCatalogPortraits } from '../../services/portraitService.js';
import { breakingBadPool } from './breakingBadPool.js';
import { clashRoyalePool } from './clashRoyalePool.js';
import { dexterPool } from './dexterPool.js';
import { dota2HeroesPool } from './dota2HeroesPool.js';
import { dota2ItemsPool } from './dota2ItemsPool.js';
import { gameOfThronesPool } from './gameOfThronesPool.js';
import { harryPotterPool } from './harryPotterPool.js';
import { lotrPool } from './lotrPool.js';
import { marvelPool } from './marvelPool.js';
import { rickAndMortyPool } from './rickAndMortyPool.js';
import { theBoysPool } from './theBoysPool.js';
import { worldLeadersPool } from './worldLeadersPool.js';
import { globalBloggersPool, ruBloggersPool } from './bloggersPools.js';
import { allMusiciansPool, ruRapPool, usRapPool } from './musiciansPools.js';

export interface CardPool {
  id: string;
  name: string;
  category: string;
  description: string;
  getCards: () => Promise<CharacterCard[]> | CharacterCard[];
}

export const cardPools: CardPool[] = [dota2HeroesPool, dota2ItemsPool, clashRoyalePool, gameOfThronesPool, harryPotterPool, marvelPool, lotrPool, breakingBadPool, theBoysPool, dexterPool, rickAndMortyPool, worldLeadersPool, globalBloggersPool, ruBloggersPool, usRapPool, ruRapPool, allMusiciansPool].map(pool => ({ ...pool, getCards: () => pool.cards }));

export async function getPoolSummaries(): Promise<CardPoolSummary[]> {
  return Promise.all(cardPools.map(async pool => {
    const cards = await pool.getCards();
    const previewImages = applyCatalogPortraits(pool.id, cards)
      .map(card => card.imageUrl)
      .filter((url): url is string => Boolean(url))
      .slice(0, 2);
    return {
      id: pool.id,
      name: pool.name,
      category: pool.category,
      description: pool.description,
      totalCards: cards.length,
      sampleNames: cards.slice(0, 5).map(card => card.name),
      previewImages,
    };
  }));
}

const normalizeName = (name: string) => name.normalize('NFKC').trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е').replace(/[^\p{L}\p{N}]/gu, '');
const cloneCard = (card: CharacterCard): CharacterCard => ({ ...card, tags: [...card.tags], dossier: { summary: card.dossier.summary, facts: [...card.dossier.facts] } });

export async function rollPoolDeck(poolId: string, count: 16 | 24 = 16): Promise<Deck | null> {
  const pool = cardPools.find(item => item.id === poolId);
  if (!pool) return null;
  const targetCount = count === 24 ? 24 : 16;
  const cards = (await pool.getCards()).map(cloneCard);
  for (let index = cards.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [cards[index], cards[swapIndex]] = [cards[swapIndex], cards[index]];
  }
  const selected = applyCatalogPortraits(pool.id, cards.slice(0, Math.min(targetCount, cards.length)));
  return { id: `pool-${pool.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, theme: pool.name, category: pool.category, poolId: pool.id, cards: applyDeckColors(selected) };
}

export async function pickReplacementFromPool(poolId: string, existingNames: string[]): Promise<CharacterCard | null> {
  const pool = cardPools.find(item => item.id === poolId);
  if (!pool) return null;
  const existing = new Set(existingNames.map(normalizeName));
  const unused = (await pool.getCards()).filter(card => !existing.has(normalizeName(card.name)));
  if (!unused.length) return null;
  return cloneCard(applyCatalogPortraits(pool.id, [unused[Math.floor(Math.random() * unused.length)]!])[0]!);
}
