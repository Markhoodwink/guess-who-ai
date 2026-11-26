import { presetDecks } from '../src/data/presetDecks.js';
import { cardPools, rollPoolDeck } from '../src/data/pools/index.js';

const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/gu, 'е').replace(/[^\p{L}\p{N}]/gu, '');
const failures: string[] = [];
const reports: Array<{ type: string; id: string; count: number; category: string }> = [];

for (const deck of presetDecks) {
  reports.push({ type: 'preset', id: deck.id, count: deck.cards.length, category: deck.category || '' });
  if (new Set(deck.cards.map(card => normalize(card.name))).size !== deck.cards.length) failures.push(`${deck.id}: duplicate names`);
  for (const card of deck.cards) {
    if (!card.tagline || card.tags.length !== 3 || card.tags.some(tag => !/[А-Яа-яЁё]/u.test(tag)) || !card.dossier.summary || card.dossier.facts.length !== 3) failures.push(`${deck.id}/${card.name}: invalid card data`);
    if (!card.enName) failures.push(`${deck.id}/${card.name}: missing enName`);
  }
}

for (const pool of cardPools) {
  const cards = await pool.getCards();
  reports.push({ type: 'pool', id: pool.id, count: cards.length, category: pool.category });
  if (new Set(cards.map(card => normalize(card.name))).size !== cards.length) failures.push(`${pool.id}: duplicate names`);
  for (const card of cards) {
    if (!card.tagline || card.tags.length !== 3 || card.tags.some(tag => !/[А-Яа-яЁё]/u.test(tag)) || !card.dossier.summary || card.dossier.facts.length !== 3) failures.push(`${pool.id}/${card.name}: invalid card data`);
    if (!['dota2-heroes', 'dota2-items', 'clash-royale'].includes(pool.id) && !card.enName) failures.push(`${pool.id}/${card.name}: missing enName`);
  }
  for (const count of [16, 24] as const) {
    const deck = await rollPoolDeck(pool.id, count);
    if (!deck || deck.cards.length !== count || new Set(deck.cards.map(card => normalize(card.name))).size !== count) failures.push(`${pool.id}: failed unique roll of ${count}`);
  }
}

console.log(JSON.stringify({ reports, failures }, null, 2));
if (failures.length) process.exitCode = 1;
