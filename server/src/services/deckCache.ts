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
    for (const [theme, deck] of Object.entries(stored)) {
      if (deck && typeof deck === 'object' && Array.isArray((deck as Deck).cards)) decks.set(theme, deck as Deck);
    }
    while (decks.size > 200) decks.delete(decks.keys().next().value as string);
  }
} catch {
  // Отсутствующий или повреждённый файл кэша не мешает запуску сервера.
}

export function getCachedDeck(theme: string): Deck | undefined {
  const key = normalizeTheme(theme);
  const deck = decks.get(key);
  if (!deck) return undefined;
  decks.delete(key);
  decks.set(key, deck);
  return deck;
}

export function cacheDeck(theme: string, deck: Deck): Promise<void> {
  const key = normalizeTheme(theme);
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
