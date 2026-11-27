import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CharacterCard, Deck } from '../types.js';

type PortraitEntry = { imageUrl: string | null; updatedAt: number };
type PortraitMap = Record<string, PortraitEntry>;
const serviceDir = path.dirname(fileURLToPath(import.meta.url));
const cachePath = path.resolve(serviceDir, '../../data/portrait-cache.json');
const seedPath = path.resolve(serviceDir, '../data/catalogPortraits.json');
const manualPath = path.resolve(serviceDir, '../data/manualPortraits.json');
const animeWords = /аниме|наруто|тетрадь смерти|атака титанов|блич|ван пис|магическая битва|клинок|death note|one piece|marvel/i;
const normalize = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е').replace(/[^\p{L}\p{N}]+/gu, '');
const keyFor = (theme: string, name: string) => `${normalize(theme)}::${normalize(name)}`;
const catalogKeyFor = (containerId: string, name: string) => `${containerId.trim().toLocaleLowerCase('en-US')}::${normalize(name)}`;
let diskCachePromise: Promise<PortraitMap> | undefined;
let catalogPortraits: Record<string, string> | undefined;
let manualPortraits: Record<string, string> | undefined;

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try { return JSON.parse(await readFile(file, 'utf8')) as T; } catch { return fallback; }
}
function getCache(): Promise<PortraitMap> { return diskCachePromise ||= readJson(cachePath, {}); }
async function persistCache(cache: PortraitMap): Promise<void> {
  await mkdir(path.dirname(cachePath), { recursive: true });
  await writeFile(cachePath, `${JSON.stringify(cache, null, 2)}\n`, 'utf8');
}
function validPortrait(url: string): boolean {
  return (/^https?:\/\//i.test(url) || /^\/portraits\/[a-z0-9/_-]+\.(?:avif|gif|jpe?g|png|webp)$/i.test(url))
    && !/\.svg(?:[?#]|$)|flag_of|no[_-]?image|disambig|stub|question[_-]?book|wiki\/commons/i.test(url);
}
async function fetchJson(url: string, init: RequestInit, signal: AbortSignal): Promise<any> {
  const response = await fetch(url, { ...init, signal, headers: { 'User-Agent': 'GuessWhoGame/1.0 (portrait lookup)', ...(init.headers || {}) } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function anilistPortrait(name: string, signal: AbortSignal): Promise<string | null> {
  const query = 'query ($name: String) { Character(search: $name) { image { large } } }';
  try {
    const payload = await fetchJson('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables: { name } }) }, signal);
    const url = payload?.data?.Character?.image?.large;
    return typeof url === 'string' && validPortrait(url) ? url : null;
  } catch { return null; }
}

async function wikipediaPortrait(name: string, theme: string, signal: AbortSignal): Promise<string | null> {
  for (const search of [`"${name}" ${theme}`, `"${name}"`]) {
    try {
      const params = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: search, gsrnamespace: '0', gsrlimit: '3', prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '320', format: 'json', origin: '*' });
      const payload = await fetchJson(`https://ru.wikipedia.org/w/api.php?${params}`, {}, signal);
      const pages = Object.values(payload?.query?.pages || {}) as Array<{ title?: string; thumbnail?: { source?: string } }>;
      const normalizedName = normalize(name);
      const url = pages.filter(page => !normalizedName || normalizedName.length <= 2 || normalize(page.title || '').includes(normalizedName)).map(page => page.thumbnail?.source).find((item): item is string => Boolean(item && validPortrait(item)));
      if (url) return url;
    } catch { /* A lookup failure should not affect deck creation. */ }
  }
  return null;
}

async function wikipediaEnglishTitle(name: string, theme: string, signal: AbortSignal): Promise<string | null> {
  try {
    const params = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: `"${name}" ${theme}`, gsrnamespace: '0', gsrlimit: '3', prop: 'langlinks', lllang: 'en', lllimit: '1', format: 'json', origin: '*' });
    const payload = await fetchJson(`https://ru.wikipedia.org/w/api.php?${params}`, {}, signal);
    const pages = Object.values(payload?.query?.pages || {}) as Array<{ langlinks?: Array<{ title?: string }> }>;
    return pages.map(page => page.langlinks?.[0]?.title).find((title): title is string => Boolean(title)) || null;
  } catch { return null; }
}

export async function resolvePortrait(card: Pick<CharacterCard, 'name' | 'enName'>, theme: string, category?: string, signal: AbortSignal = AbortSignal.timeout(3500)): Promise<string | null> {
  const key = keyFor(theme, card.name);
  const cache = await getCache();
  const cached = cache[key];
  const cacheAge = cached ? Date.now() - cached.updatedAt : Infinity;
  if (cached?.imageUrl && cacheAge < 1000 * 60 * 60 * 24 * 180) return cached.imageUrl;
  if (cached && cached.imageUrl === null && cacheAge < 1000 * 60 * 30) return null;
  const lookupName = card.enName?.trim() || card.name;
  const anime = category?.toLocaleLowerCase('ru') === 'аниме' || animeWords.test(theme);
  let imageUrl = anime ? await anilistPortrait(lookupName, signal) : null;
  if (anime && !imageUrl) {
    const englishTitle = await wikipediaEnglishTitle(lookupName, theme, signal);
    if (englishTitle) imageUrl = await anilistPortrait(englishTitle, signal);
  }
  imageUrl ||= await wikipediaPortrait(card.name, theme, signal);
  cache[key] = { imageUrl, updatedAt: Date.now() };
  void persistCache(cache).catch(() => undefined);
  return imageUrl;
}

export async function enrichDeckPortraits(deck: Deck, options: { timeoutMs?: number } = {}): Promise<Deck> {
  const missing = deck.cards.map((card, index) => ({ card, index })).filter(({ card }) => !card.imageUrl);
  if (!missing.length) return deck;
  const timeoutMs = options.timeoutMs ?? 4500;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const enriched = deck.cards.slice();
  let cursor = 0;
  const workers = Array.from({ length: Math.min(4, missing.length) }, async () => {
    while (!controller.signal.aborted) {
      const task = missing[cursor++];
      if (!task) return;
      try {
        const imageUrl = await resolvePortrait(task.card, deck.theme, deck.category, controller.signal);
        if (imageUrl) enriched[task.index] = { ...task.card, imageUrl, imageStyle: 'portrait' };
      } catch { /* Keep the original card if enrichment fails. */ }
    }
  });
  await Promise.race([Promise.all(workers), new Promise<void>(resolve => setTimeout(resolve, timeoutMs))]);
  clearTimeout(timer);
  controller.abort();
  return { ...deck, cards: enriched };
}

function getCatalogPortraits(): Record<string, string> {
  if (catalogPortraits) return catalogPortraits;
  try { catalogPortraits = JSON.parse(readFileSync(seedPath, 'utf8')) as Record<string, string>; }
  catch { catalogPortraits = {}; }
  return catalogPortraits;
}

function getManualPortraits(): Record<string, string> {
  if (manualPortraits) return manualPortraits;
  try { manualPortraits = JSON.parse(readFileSync(manualPath, 'utf8')) as Record<string, string>; }
  catch { manualPortraits = {}; }
  return manualPortraits;
}

export function applyCatalogPortraits(containerId: string, cards: CharacterCard[]): CharacterCard[] {
  const catalog = getCatalogPortraits();
  const manual = getManualPortraits();
  return cards.map(card => {
    const keys = [catalogKeyFor(containerId, card.name)];
    if (containerId.trim().toLocaleLowerCase('en-US') === 'all-musicians') keys.push(catalogKeyFor('us-rap', card.name), catalogKeyFor('ru-rap', card.name));
    const isLocalPortrait = (value: string | undefined): value is string => Boolean(value && /^\/portraits\/[a-z0-9/_-]+\.(?:avif|gif|jpe?g|png|webp)$/i.test(value) && validPortrait(value));
    if (card.imageUrl && isLocalPortrait(card.imageUrl)) return card;
    const localUrl = keys.flatMap(key => [manual[key], catalog[key]]).find(isLocalPortrait);
    if (localUrl) return { ...card, imageUrl: localUrl, imageStyle: 'portrait' as const };
    if (card.imageUrl) return card;
    const manualUrl = keys.map(key => manual[key]).find((value): value is string => Boolean(value && (/^https:\/\//i.test(value) || isLocalPortrait(value)) && validPortrait(value)));
    const catalogUrl = keys.map(key => catalog[key]).find((value): value is string => Boolean(value && validPortrait(value)));
    const imageUrl = localUrl || manualUrl || catalogUrl;
    return imageUrl ? { ...card, imageUrl, imageStyle: 'portrait' } : card;
  });
}
