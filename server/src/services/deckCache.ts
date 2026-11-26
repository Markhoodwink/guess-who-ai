import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Deck } from '../types.js';

const cacheFile = fileURLToPath(new URL('../../data/deck-cache.json', import.meta.url));
const cacheDirectory = path.dirname(cacheFile);
const decks = new Map<string, Deck>();
let saveQueue = Promise.resolve();

function normalizeTheme(theme: string): string {
  return theme.trim().toLocaleLowerCase('ru').replace(/\s+/gu, ' ');
}

try {
  const contents = await readFile(cacheFile, 'utf8');
  const stored: unknown = JSON.parse(contents);
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    for (const [storedKey, deck] of Object.entries(stored)) {
      if (!deck || typeof deck !== 'object' || !Array.isArray((deck as Deck).cards)) continue;
      const match = storedKey.match(/^(.*)::(16|24)$/u);
      const theme = normalizeTheme(match ? match[1] : storedKey);
      const count = match?.[2] === '24' ? 24 : 16;
      decks.set(`${theme}::${count}`, deck as Deck);
    }
    while (decks.size > 200) decks.delete(decks.keys().next().value as string);
  }
} catch {
  // Отсутствующий или повреждённый файл кэша не мешает запуску сервера.
}

function cacheKey(theme: string, count: 16 | 24): string {
  return `${normalizeTheme(theme)}::${count === 24 ? 24 : 16}`;
}

export function getCachedDeck(theme: string, count: 16 | 24 = 16): Deck | undefined {
  const key = cacheKey(theme, count);
  const deck = decks.get(key);
  if (!deck) return undefined;
  decks.delete(key);
  decks.set(key, deck);
  return deck;
}

export function cacheDeck(theme: string, deck: Deck, count: 16 | 24 = 16): Promise<void> {
  const key = cacheKey(theme, count);
  decks.delete(key);
  decks.set(key, deck);
  while (decks.size > 200) decks.delete(decks.keys().next().value as string);

  const snapshot = JSON.stringify(Object.fromEntries(decks));
  saveQueue = saveQueue.then(async () => {
    await mkdir(cacheDirectory, { recursive: true });
    const temporaryFile = `${cacheFile}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporaryFile, snapshot, 'utf8');
      await rename(temporaryFile, cacheFile);
    } catch (error) {
      console.error('Не удалось сохранить дисковый кэш колод:', error);
    }
  });
  return saveQueue;
}
