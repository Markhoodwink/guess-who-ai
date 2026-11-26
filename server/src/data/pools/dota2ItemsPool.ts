import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { CharacterCard } from '../../types.js';

const sourceCards = JSON.parse(readFileSync(fileURLToPath(new URL('./dota2ItemsData.json', import.meta.url)), 'utf8')) as CharacterCard[];
const cards = sourceCards.map(card => ({ ...card, dossier: { ...card.dossier, facts: card.dossier.facts.slice(0, 3) } }));
export const dota2ItemsPool = { id: 'dota2-items', name: 'Dota 2: Предметы', category: 'Игры', description: 'Случайные 16 предметов из лавки Dota 2 с иконками', cards };
