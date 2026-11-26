import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { CharacterCard } from '../../types.js';

const sourceCards = JSON.parse(readFileSync(fileURLToPath(new URL('./dota2HeroesData.json', import.meta.url)), 'utf8')) as CharacterCard[];
const cards = sourceCards.map(card => ({ ...card, dossier: { ...card.dossier, facts: card.dossier.facts.slice(0, 3) } }));
export const dota2HeroesPool = { id: 'dota2-heroes', name: 'Dota 2: Все герои', category: 'Игры', description: 'Случайные 16 из всех героев Dota 2 с официальными портретами', cards };
