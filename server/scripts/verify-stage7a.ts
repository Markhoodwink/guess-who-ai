import { statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { presetDecks } from '../src/data/presetDecks.js';
import { cardPools, rollPoolDeck } from '../src/data/pools/index.js';
import { applyCatalogPortraits } from '../src/services/portraitService.js';
import type { CharacterCard, Deck } from '../src/types.js';

const clientPublicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/public');

const forbiddenPhrases = [
  'заметная фигура', 'герой большого приключения', 'участник большой истории',
  'узнаваемых персонажей', 'входит в подборку', 'связано с категорией', 'широкой аудитории'
];
const forbiddenTags = new Set(['персонаж', 'канон', 'видеоигра', 'телесериал', 'известная личность', 'популярная культура']);
const excludedIds = new Set(['dota2-heroes', 'dota2-items', 'clash-royale']);
const expectedPortraits: Record<string, number> = {
  'game-of-thrones': 50, 'harry-potter': 48, 'marvel': 48, dexter: 32, lotr: 36,
  'death-note': 16, naruto: 16, 'the-boys': 36, 'breaking-bad': 36,
  'cyberpunk-2077': 16, rdr2: 16, 'rick-and-morty': 31, 'world-leaders': 36,
  'global-bloggers': 27, 'ru-bloggers': 28, 'us-rap': 30, 'ru-rap': 30, 'all-musicians': 90
};
const failures: string[] = [];
const reports: Array<{ type: string; id: string; cards: number; portraits?: string }> = [];
const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/gu, 'е').trim();
const uniqueNames = (cards: CharacterCard[]) => new Set(cards.map(card => normalize(card.name))).size === cards.length;

function verifyCards(containerId: string, cards: CharacterCard[], checkCatalogText: boolean): void {
  if (checkCatalogText && !uniqueNames(cards)) failures.push(`${containerId}: повтор имени карточки`);
  for (const card of cards) {
    const label = `${containerId}/${card.name}`;
    if (!card.name || !card.tagline || !card.dossier?.summary || !Array.isArray(card.dossier.facts)) failures.push(`${label}: отсутствуют обязательные поля`);
    if (!Array.isArray(card.tags) || card.tags.length !== 3) failures.push(`${label}: нужно ровно три тега`);
    for (const tag of card.tags || []) {
      if (!/[А-Яа-яЁё]/u.test(tag)) failures.push(`${label}: тег без кириллицы (${tag})`);
      if (forbiddenTags.has(normalize(tag))) failures.push(`${label}: запрещённый тег (${tag})`);
    }
    if (checkCatalogText) {
      if (!card.enName) failures.push(`${label}: отсутствует enName`);
      const texts = [card.tagline, ...(card.tags || []), card.dossier?.summary || '', ...(card.dossier?.facts || [])];
      for (const phrase of forbiddenPhrases) if (texts.some(text => normalize(text).includes(phrase))) failures.push(`${label}: шаблонная фраза «${phrase}»`);
      if (card.tagline.length < 1 || card.dossier.summary.length < 20) failures.push(`${label}: короткая подпись или summary`);
      if (card.dossier.facts.length !== 3 || card.dossier.facts.some(fact => fact.length < 10)) failures.push(`${label}: требуются три факта длиной минимум 10 символов`);
    }
  }
  if (!checkCatalogText) return;
  for (const [field, values] of [
    ['tagline', cards.map(card => card.tagline)],
    ['summary', cards.map(card => card.dossier.summary)],
    ['facts', cards.flatMap(card => card.dossier.facts)]
  ] as const) {
    if (new Set(values.map(normalize)).size !== values.length) failures.push(`${containerId}: повтор ${field}`);
  }
  for (let index = 0; index < 3; index++) {
    if (new Set(cards.map(card => normalize(card.tags[index] || ''))).size < 2) failures.push(`${containerId}: меньше двух значений в tags[${index}]`);
  }
}

for (const deck of presetDecks) {
  verifyCards(deck.id, deck.cards, true);
  const matched = applyCatalogPortraits(deck.id, deck.cards).filter(card => Boolean(card.imageUrl)).length;
  if (expectedPortraits[deck.id] !== undefined && matched !== expectedPortraits[deck.id]) failures.push(`${deck.id}: портреты ${matched}/${deck.cards.length}, ожидалось ${expectedPortraits[deck.id]}/${deck.cards.length}`);
  reports.push({ type: 'preset', id: deck.id, cards: deck.cards.length, portraits: `${matched}/${deck.cards.length}` });
}

for (const pool of cardPools) {
  const cards = await pool.getCards();
  const catalogText = !excludedIds.has(pool.id);
  verifyCards(pool.id, cards, catalogText);
  let portraitCount: string | undefined;
  if (!excludedIds.has(pool.id)) {
    const withPortraits = applyCatalogPortraits(pool.id, cards);
    const matched = withPortraits.filter(card => Boolean(card.imageUrl)).length;
    if (expectedPortraits[pool.id] !== undefined && matched !== expectedPortraits[pool.id]) failures.push(`${pool.id}: портреты ${matched}/${cards.length}, ожидалось ${expectedPortraits[pool.id]}/${cards.length}`);
    for (const card of withPortraits) {
      if (card.imageUrl?.startsWith('/portraits/')) {
        const filePath = path.join(clientPublicDir, card.imageUrl.slice(1));
const strictLocalPools = new Set(['game-of-thrones', 'harry-potter', 'marvel', 'lotr', 'breaking-bad', 'the-boys', 'dexter']);
// ...
        try {
          const minBytes = strictLocalPools.has(pool.id) ? 5120 : 100;
          if (statSync(filePath).size < minBytes) failures.push(`${pool.id}/${card.name}: слишком маленький локальный файл портрета`);
        } catch {
          failures.push(`${pool.id}/${card.name}: отсутствует локальный файл ${card.imageUrl}`);
        }
      }
    }
    portraitCount = `${matched}/${cards.length}`;
  }
  reports.push({ type: 'pool', id: pool.id, cards: cards.length, ...(portraitCount ? { portraits: portraitCount } : {}) });
  for (const count of [16, 24] as const) {
    const deck: Deck | null = await rollPoolDeck(pool.id, count);
    if (!deck || deck.cards.length !== count || !uniqueNames(deck.cards)) failures.push(`${pool.id}: не удалось получить ${count} уникальных карточек`);
  }
}

console.log(JSON.stringify({ presets: presetDecks.length, pools: cardPools.length, totalCards: reports.reduce((sum, report) => sum + report.cards, 0), reports, failures }, null, 2));
if (failures.length) process.exitCode = 1;
