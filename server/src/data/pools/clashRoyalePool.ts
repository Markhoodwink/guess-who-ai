import type { CharacterCard } from '../../types.js';
import { clashDecks } from '../presets/clashRoyale.js';

const normalizeName = (name: string) => name.normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/gu, 'е').replace(/[^\p{L}\p{N}]/gu, '');

const artworkSlugs: Record<string, string> = {
  'Всадник на кабане': 'hog-rider', 'П.Е.К.К.А.': 'pekka', 'Мини-П.Е.К.К.А.': 'mini-pekka', 'Валькирия': 'valkyrie',
  'Мегарыцарь': 'mega-knight', 'Королева лучниц': 'archer-queen', 'Громовержец': 'electro-wizard', 'Принцесса': 'princess',
  'Рыцарь': 'knight', 'Мушкетёр': 'musketeer', 'Гигант': 'giant', 'Колдун': 'wizard', 'Ведьма': 'witch', 'Принц': 'prince',
  'Шахтёр': 'miner', 'Бандитка': 'bandit', 'Ледяной колдун': 'ice-wizard', 'Пламенный дракон': 'inferno-dragon', 'Дровосек': 'lumberjack',
  'Ночная ведьма': 'night-witch', 'Магический лучник': 'magic-archer', 'Спарки': 'sparky', 'Адская гончая': 'lava-hound', 'Рыбак': 'fisherman',
  'Мать-ведьма': 'mother-witch', 'Феникс': 'phoenix', 'Королевский призрак': 'royal-ghost', 'Всадница на баране': 'ram-rider',
  'Золотой рыцарь': 'golden-knight', 'Король скелетов': 'skeleton-king', 'Могучий шахтёр': 'mighty-miner', 'Монах': 'monk',
  'Воздушный шар': 'balloon', 'Дракончик': 'baby-dragon', 'Электродракон': 'electro-dragon', 'Костяные драконы': 'skeleton-dragons',
  'Миньоны': 'minions', 'Мегаминьон': 'mega-minion', 'Летучие мыши': 'bats', 'Летучка': 'flying-machine', 'Ледяной дух': 'ice-spirit',
  'Огненный дух': 'fire-spirit', 'Электродух': 'electro-spirit', 'Целительница-воин': 'battle-healer', 'Палач': 'executioner',
  'Ледяной голем': 'ice-golem', 'Огненная лучница': 'firecracker', 'Маленький принц': 'little-prince', 'Голем': 'golem',
  'Королевский гигант': 'royal-giant', 'Электрогигант': 'electro-giant', 'Гигантский скелет': 'giant-skeleton', 'Эликсирный голем': 'elixir-golem',
  'Гигантский гоблин': 'goblin-giant', 'Королевские рекруты': 'royal-recruits', 'Элитные варвары': 'elite-barbarians', 'Тёмный принц': 'dark-prince',
  'Боевой таран': 'battle-ram', 'Стенобои': 'wall-breakers', 'Охотник': 'hunter', 'Вышибала': 'bowler', 'Варвары': 'barbarians',
  'Королевские кабаны': 'royal-hogs', 'Три мушкетёра': 'three-musketeers', 'Гоблины': 'goblins', 'Гоблины-копейщики': 'spear-goblins',
  'Гоблин с дротиками': 'dart-goblin', 'Банда гоблинов': 'goblin-gang', 'Гоблин-бурильщик': 'goblin-drill', 'Армия скелетов': 'skeleton-army',
  'Стражи': 'guards', 'Подрывник': 'bomber', 'Лучницы': 'archers', 'Разбойники': 'rascals', 'Повозка с пушкой': 'cannon-cart',
  'Королевский почтальон': 'royal-delivery', 'Скелеты': 'skeletons', 'Гоблин-подрывник': 'goblin-demolisher', 'Гоблин-громила': 'goblin-cage',
  'Бочка со скелетами': 'skeleton-barrel',
};

export const clashRoyalePool = {
  id: 'clash-royale',
  name: 'Clash Royale',
  category: 'Игры',
  description: 'Случайные 16 бойцов из полной базы арены',
  cards: buildCards(),
};

function buildCards(): CharacterCard[] {
  const unique = new Map<string, CharacterCard>();
  for (const deck of clashDecks) {
    for (const card of deck.cards) {
      const key = normalizeName(card.name);
      if (unique.has(key)) continue;
      const slug = artworkSlugs[card.name];
      if (!slug) throw new Error(`Не задан официальный slug Clash Royale для карточки «${card.name}».`);
      unique.set(key, { ...card, tags: [...card.tags], dossier: { summary: card.dossier.summary, facts: [...card.dossier.facts] }, imageUrl: `https://royaleapi.github.io/cr-api-assets/cards-150/${slug}.png`, imageStyle: 'card' });
    }
  }
  return [...unique.values()];
}
