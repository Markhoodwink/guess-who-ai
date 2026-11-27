import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { presetDecks } from '../data/presetDecks.js';
import { clashRoyalePool } from '../data/pools/clashRoyalePool.js';
import { dota2HeroesPool } from '../data/pools/dota2HeroesPool.js';
import { dota2ItemsPool } from '../data/pools/dota2ItemsPool.js';
import type { CharacterCard, Deck } from '../types.js';

type PortraitMeta = NonNullable<Deck['meta']>;
type SourceKind = 'anime' | 'tv' | 'movie' | 'game' | 'person' | 'other';
type PortraitMatch = { url: string; exactTitle: boolean };
type CachedPortrait = { match: PortraitMatch | null; expiresAt: number };
type TvMazeCastEntry = { character?: { name?: string; image?: { original?: string | null; medium?: string | null } | null } };
type WikiPage = { title?: string; thumbnail?: { source?: string }; pageprops?: { disambiguation?: string } };
type WikiRequest = { index: number; title: string; card: CharacterCard };

const serviceDir = new URL('.', import.meta.url);
const catalogPath = fileURLToPath(new URL('../data/catalogPortraits.json', serviceDir));
const manualPath = fileURLToPath(new URL('../data/manualPortraits.json', serviceDir));
const cache = new Map<string, CachedPortrait>();
const execFileAsync = promisify(execFile);
const blockedHosts = ['dzcdn.net', 'deezer.com', 'yt3.googleusercontent.com'];
const nonPortraitFile = /(?:collage|poster|logo|flag|map|icon|stub|diagram|coat[_ -]?of[_ -]?arms|emblem|cat[_ -]?poster|placeholder|wiki-wordmark)/iu;
const genericSearchTokens = new Set(['кошка', 'кошки', 'кот', 'коты', 'порода', 'породы', 'вид', 'виды', 'спорт', 'спорта', 'спортивный', 'футбол', 'футбола', 'игра', 'игры', 'команда', 'страна', 'страны', 'человек', 'люди', 'cat', 'cats', 'breed', 'breeds', 'sport', 'sports', 'football', 'game', 'games', 'country', 'person', 'people']);
const normalize = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е').replace(/[^\p{L}\p{N}]+/gu, '');

function readPortraits(file: string): Record<string, string> {
  try { return JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>; }
  catch { return {}; }
}

function isBlocked(url: string | undefined): boolean {
  if (!url) return false;
  try { return blockedHosts.some(host => new URL(url).hostname.toLowerCase().includes(host)); }
  catch { return false; }
}

function usableImageUrl(url: string | null | undefined): url is string {
  return Boolean(url && (/^https?:\/\//iu.test(url) || /^\/portraits\/[a-z0-9/_-]+\.(?:avif|gif|jpe?g|png|webp)$/iu.test(url)) && !isBlocked(url));
}

type LocalPortrait = { url: string; imageStyle?: CharacterCard['imageStyle'] };
const localPortraits = new Map<string, LocalPortrait>();
const manualPortraitMap = readPortraits(manualPath);
const catalogPortraitMap = readPortraits(catalogPath);
for (const portraitMap of [manualPortraitMap, catalogPortraitMap]) {
  for (const [key, url] of Object.entries(portraitMap)) {
    if (!usableImageUrl(url)) continue;
    const normalizedName = key.slice(key.lastIndexOf('::') + 2);
    if (normalizedName) localPortraits.set(normalizedName, { url, imageStyle: 'portrait' });
  }
}
for (const deck of presetDecks) for (const card of deck.cards) {
  const key = `${deck.id}::${normalize(card.name)}`;
  const url = catalogPortraitMap[key] || manualPortraitMap[key];
  if (url && usableImageUrl(url)) {
    const portrait = { url, imageStyle: card.imageStyle || 'portrait' } satisfies LocalPortrait;
    localPortraits.set(normalize(card.name), portrait);
    if (card.enName) localPortraits.set(normalize(card.enName), portrait);
  }
}
for (const pool of [dota2HeroesPool, dota2ItemsPool, clashRoyalePool]) {
  for (const card of pool.cards) {
    if (!usableImageUrl(card.imageUrl)) continue;
    const portrait = { url: card.imageUrl, imageStyle: card.imageStyle } satisfies LocalPortrait;
    for (const name of [card.name, card.enName]) if (name) localPortraits.set(normalize(name), portrait);
  }
}

function localPortrait(card: CharacterCard): LocalPortrait | undefined {
  for (const name of [card.name, card.enName]) {
    if (!name) continue;
    const image = localPortraits.get(normalize(name));
    if (image) return image;
  }
  return undefined;
}

function cacheKey(card: CharacterCard, kind: SourceKind, enTheme: string): string {
  return `${kind}:${normalize(enTheme)}:${normalize(card.name || card.enName || '')}`;
}

function cachedPortrait(key: string): PortraitMatch | null | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) { cache.delete(key); return undefined; }
  return entry.match;
}

function saveCache(key: string, match: PortraitMatch | null): void {
  cache.set(key, { match, expiresAt: Date.now() + (match ? 7 * 24 * 60 * 60_000 : 30 * 60_000) });
}

async function fetchJson(url: string, signal: AbortSignal, init?: RequestInit): Promise<unknown> {
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(2500)]);
  try {
    const response = await fetch(url, { ...init, signal: requestSignal, headers: { Accept: 'application/json', ...(init?.headers || {}) } });
    if (response.status !== 200 || !response.headers.get('content-type')?.toLowerCase().includes('json')) return null;
    return response.json();
  } catch {
    if (signal.aborted || requestSignal.aborted || init?.method === 'POST') return null;
    try {
      const { stdout } = await execFileAsync(process.platform === 'win32' ? 'curl.exe' : 'curl', ['-fLsS', '--max-time', '2', '-H', 'Accept: application/json', url], { maxBuffer: 4 * 1024 * 1024, timeout: 2100 });
      return JSON.parse(stdout);
    } catch { return null; }
  }
}

function imageIsPortrait(url: string | null | undefined): url is string {
  if (!usableImageUrl(url)) return false;
  try { return !nonPortraitFile.test(decodeURIComponent(new URL(url).pathname)); }
  catch { return false; }
}

function significantTokens(value: string): string[] {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('ru').replace(/ё/gu, 'е').match(/[\p{L}\p{N}]{3,}/gu)?.filter(token => !genericSearchTokens.has(token)) ?? [];
}

function hasNameTokenOverlap(title: string, card: CharacterCard): boolean {
  const titleTokens = new Set(significantTokens(title));
  return [card.name, card.enName || ''].some(value => significantTokens(value).some(token => titleTokens.has(token)));
}

function pageMatch(page: WikiPage, exactTitles: string[], card: CharacterCard): PortraitMatch | null {
  if (page.pageprops?.disambiguation !== undefined || !page.title) return null;
  const exactTitle = exactTitles.some(title => normalize(title) === normalize(page.title!));
  if (!exactTitle && !hasNameTokenOverlap(page.title, card)) return null;
  const source = page.thumbnail?.source;
  if (!imageIsPortrait(source)) return null;
  return { url: source, exactTitle };
}

function mapTitleAliases(data: Record<string, unknown>): Map<string, string> {
  const aliases = new Map<string, string>();
  for (const group of ['normalized', 'redirects']) {
    const entries = data[group];
    if (!Array.isArray(entries)) continue;
    for (const value of entries) {
      if (!value || typeof value !== 'object') continue;
      const from = (value as { from?: unknown }).from;
      const to = (value as { to?: unknown }).to;
      if (typeof from === 'string' && typeof to === 'string') aliases.set(normalize(from), to);
    }
  }
  return aliases;
}

async function wikipediaBatch(language: 'ru' | 'en', requests: WikiRequest[], signal: AbortSignal): Promise<Map<number, PortraitMatch>> {
  const matches = new Map<number, PortraitMatch>();
  for (let start = 0; start < requests.length; start += 25) {
    const batch = requests.slice(start, start + 25);
    if (!batch.length || signal.aborted) continue;
    const params = new URLSearchParams({ action: 'query', prop: 'pageimages|pageprops', piprop: 'thumbnail', pithumbsize: '500', pilicense: 'any', redirects: '1', format: 'json', titles: batch.map(request => request.title).join('|') });
    const data = await fetchJson(`https://${language}.wikipedia.org/w/api.php?${params}`, signal) as { query?: { pages?: Record<string, WikiPage> } } | null;
    const query = (data as { query?: Record<string, unknown> } | null)?.query;
    if (!query) continue;
    const aliases = mapTitleAliases(query);
    const pages = Object.values((query.pages as Record<string, WikiPage> | undefined) ?? {});
    const byTitle = new Map(pages.filter(page => page.title).map(page => [normalize(page.title!), page]));
    for (const request of batch) {
      let canonical = request.title;
      for (let depth = 0; depth < 4; depth += 1) {
        const next = aliases.get(normalize(canonical));
        if (!next || normalize(next) === normalize(canonical)) break;
        canonical = next;
      }
      const page = byTitle.get(normalize(canonical));
      if (!page) continue;
      const match = pageMatch(page, [request.title], request.card);
      if (match) matches.set(request.index, { ...match, exactTitle: true });
    }
  }
  return matches;
}

async function wikipediaSearch(language: 'ru' | 'en', request: WikiRequest, signal: AbortSignal): Promise<PortraitMatch | null> {
  const query = language === 'ru' ? request.card.name : request.card.enName?.trim();
  if (!query || signal.aborted) return null;
  const params = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: query, gsrnamespace: '0', gsrlimit: '5', prop: 'pageimages|pageprops', piprop: 'thumbnail', pithumbsize: '500', pilicense: 'any', redirects: '1', format: 'json' });
  const data = await fetchJson(`https://${language}.wikipedia.org/w/api.php?${params}`, signal) as { query?: { pages?: Record<string, WikiPage> } } | null;
  const pages = Object.values(data?.query?.pages ?? {}).filter(page => page.title && hasNameTokenOverlap(page.title, request.card));
  for (const page of pages) {
    const match = pageMatch(page, [request.card.name, request.card.enName || ''], request.card);
    if (match) return match;
  }
  return null;
}

async function anilistImage(card: CharacterCard, enTheme: string, signal: AbortSignal): Promise<PortraitMatch | null> {
  const query = `query ($search: String!) { Character(search: $search, sort: SEARCH_MATCH) { image { large } media(perPage: 15, sort: POPULARITY_DESC) { nodes { title { english romaji native } } } } }`;
  const payload = await fetchJson('https://graphql.anilist.co', signal, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { search: card.enName?.trim() || card.name } })
  }) as { data?: { Character?: { image?: { large?: string }; media?: { nodes?: Array<{ title?: { english?: string | null; romaji?: string | null; native?: string | null } }> } } } } | null;
  const character = payload?.data?.Character;
  const titles = character?.media?.nodes?.flatMap(media => [media.title?.english, media.title?.romaji, media.title?.native]).filter((title): title is string => Boolean(title)) ?? [];
  if (!character?.image?.large || !titles.some(title => normalize(title).includes(normalize(enTheme)) || normalize(enTheme).includes(normalize(title)))) return null;
  return imageIsPortrait(character.image.large) ? { url: character.image.large, exactTitle: true } : null;
}

async function tvMazeCast(enTheme: string, signal: AbortSignal): Promise<TvMazeCastEntry[]> {
  const url = `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(enTheme)}&embed=cast`;
  const payload = await fetchJson(url, signal) as { _embedded?: { cast?: TvMazeCastEntry[] } } | null;
  if (payload?._embedded?.cast) return payload._embedded.cast;
  const search = await fetchJson(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(enTheme)}`, signal) as Array<{ show?: { id?: number } }> | null;
  const showId = search?.[0]?.show?.id;
  if (!showId) return [];
  const cast = await fetchJson(`https://api.tvmaze.com/shows/${showId}/cast`, signal);
  return Array.isArray(cast) ? cast as TvMazeCastEntry[] : [];
}

function matchTvMazeImage(cast: TvMazeCastEntry[], card: CharacterCard): PortraitMatch | null {
  const names = [card.enName, card.name].filter((value): value is string => Boolean(value)).map(normalize);
  const match = cast.find(entry => entry.character?.name && names.includes(normalize(entry.character.name)));
  const image = match?.character?.image?.original || match?.character?.image?.medium;
  return imageIsPortrait(image) ? { url: image, exactTitle: true } : null;
}

async function fandomImage(slug: string, card: CharacterCard, signal: AbortSignal): Promise<PortraitMatch | null> {
  if (!/^[a-z0-9-]+$/u.test(slug)) return null;
  const base = `https://${slug}.fandom.com/api.php`;
  const title = card.enName?.trim() || card.name;
  const exact = new URLSearchParams({ action: 'query', prop: 'pageimages|pageprops', piprop: 'thumbnail', pithumbsize: '500', pilicense: 'any', redirects: '1', format: 'json', titles: title });
  const data = await fetchJson(`${base}?${exact}`, signal) as { query?: { pages?: Record<string, WikiPage> } } | null;
  for (const page of Object.values(data?.query?.pages ?? {})) {
    const match = pageMatch(page, [title], card);
    if (match) return { ...match, exactTitle: normalize(page.title || '') === normalize(title) };
  }
  const search = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: title, gsrnamespace: '0', gsrlimit: '3', prop: 'pageimages|pageprops', piprop: 'thumbnail', pithumbsize: '500', pilicense: 'any', redirects: '1', format: 'json' });
  const searchData = await fetchJson(`${base}?${search}`, signal) as { query?: { pages?: Record<string, WikiPage> } } | null;
  for (const page of Object.values(searchData?.query?.pages ?? {})) {
    const match = pageMatch(page, [], card);
    if (match) return match;
  }
  return null;
}

async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index]!);
    }
  }));
  return results;
}

function imageIdentity(url: string): string[] {
  try {
    const parsed = new URL(url, 'https://local.invalid');
    const cleanUrl = `${parsed.hostname.toLowerCase()}${decodeURIComponent(parsed.pathname).toLocaleLowerCase('en')}`;
    const segments = decodeURIComponent(parsed.pathname).split('/').filter(Boolean);
    const filename = [...segments].reverse().find(segment => /\.(?:avif|gif|jpe?g|png|webp)$/iu.test(segment)) || segments[segments.length - 1] || parsed.pathname;
    const normalizedFilename = filename.replace(/^\d+px-/iu, '').replace(/\?.*$/u, '').toLocaleLowerCase('en');
    return [`url:${cleanUrl}`, `file:${normalizedFilename}`];
  } catch { return [`url:${url.toLocaleLowerCase('en')}`]; }
}

function deduplicateDeckImages(cards: CharacterCard[], exactMatches: Set<number>): void {
  const parent = cards.map((_card, index) => index);
  const find = (index: number): number => parent[index] === index ? index : (parent[index] = find(parent[index]!));
  const union = (left: number, right: number) => { const a = find(left); const b = find(right); if (a !== b) parent[b] = a; };
  const ownerByIdentity = new Map<string, number>();
  for (const [index, card] of cards.entries()) {
    if (!card.imageUrl) continue;
    for (const identity of imageIdentity(card.imageUrl)) {
      const owner = ownerByIdentity.get(identity);
      if (owner === undefined) ownerByIdentity.set(identity, index);
      else union(index, owner);
    }
  }
  const groups = new Map<number, number[]>();
  for (const [index, card] of cards.entries()) {
    if (!card.imageUrl) continue;
    const root = find(index);
    groups.set(root, [...(groups.get(root) || []), index]);
  }
  for (const indices of groups.values()) {
    if (indices.length < 2) continue;
    const exact = indices.filter(index => exactMatches.has(index));
    const keep = exact[0];
    for (const index of indices) {
      if (index === keep) continue;
      delete cards[index]!.imageUrl;
      delete cards[index]!.imageStyle;
    }
  }
}

export async function resolveAiDeckPortraits(deck: Deck): Promise<Deck> {
  const meta: PortraitMeta = deck.meta ?? {};
  const kind = (['anime', 'tv', 'movie', 'game', 'person', 'other'].includes(meta.kind || '') ? meta.kind : 'other') as SourceKind;
  const enTheme = meta.enTheme?.trim() || '';
  const cards = deck.cards.map(card => ({ ...card, tags: [...card.tags], dossier: { ...card.dossier, facts: [...card.dossier.facts] } }));
  const exactMatches = new Set<number>();
  const pending: WikiRequest[] = [];
  const keys = new Map<number, string>();

  for (const [index, card] of cards.entries()) {
    const local = localPortrait(card);
    if (local) {
      cards[index] = { ...card, imageUrl: local.url, imageStyle: local.imageStyle || card.imageStyle || 'portrait' };
      exactMatches.add(index);
      continue;
    }
    if (card.imageUrl && !isBlocked(card.imageUrl)) continue;
    if (isBlocked(card.imageUrl)) { delete cards[index]!.imageUrl; delete cards[index]!.imageStyle; }
    const key = cacheKey(card, kind, enTheme);
    keys.set(index, key);
    const cached = cachedPortrait(key);
    if (cached !== undefined) {
      if (cached) {
        cards[index] = { ...cards[index]!, imageUrl: cached.url, imageStyle: 'portrait' };
        if (cached.exactTitle) exactMatches.add(index);
      }
      continue;
    }
    pending.push({ index, title: card.name, card });
  }

  if (!pending.length) {
    deduplicateDeckImages(cards, exactMatches);
    return { ...deck, cards };
  }

  const controller = new AbortController();
  let expired = false;
  let finishAtDeadline = () => {};
  const deadline = new Promise<void>(resolve => { finishAtDeadline = resolve; });
  const timer = setTimeout(() => { expired = true; controller.abort(); finishAtDeadline(); }, 5700);
  const record = (index: number, match: PortraitMatch | null) => {
    if (expired || !match || !imageIsPortrait(match.url)) return;
    cards[index] = { ...cards[index]!, imageUrl: match.url, imageStyle: 'portrait' };
    if (match.exactTitle) exactMatches.add(index);
    const key = keys.get(index);
    if (key) saveCache(key, match);
  };
  const missed = () => pending.filter(request => !cards[request.index]!.imageUrl);

  const run = async () => {
    // Сначала точные заголовки: по одному пакетному запросу на язык и не более 25 страниц.
    if (kind === 'person' || kind === 'other') {
      const ruMatches = await wikipediaBatch('ru', pending, controller.signal);
      for (const [index, match] of ruMatches) record(index, match);
      if (kind === 'other') {
        const disambiguated = missed().map(request => ({ ...request, title: `${request.card.name} (${deck.theme})` }));
        const ruContextMatches = await wikipediaBatch('ru', disambiguated, controller.signal);
        for (const [index, match] of ruContextMatches) record(index, match);
      }
      const enRequests = missed().filter(request => request.card.enName).map(request => ({ ...request, title: request.card.enName!.trim() }));
      const enMatches = await wikipediaBatch('en', enRequests, controller.signal);
      for (const [index, match] of enMatches) record(index, match);
    }

    const fallbackBatchPromise = kind !== 'person' && kind !== 'other'
      ? wikipediaBatch('ru', pending, controller.signal)
      : undefined;
    const specialized = missed();
    const tvCast = kind === 'tv' ? tvMazeCast(enTheme, controller.signal).catch(() => []) : undefined;
    if (specialized.length && kind !== 'person') {
      const results = await mapLimit(specialized, 6, async request => {
        if (kind === 'anime') return anilistImage(request.card, enTheme, controller.signal);
        if (kind === 'tv') {
          const cast = await tvCast;
          const image = cast ? matchTvMazeImage(cast, request.card) : null;
          if (image) return image;
        }
        if (meta.fandomSlug && ['tv', 'movie', 'game', 'other'].includes(kind)) return fandomImage(meta.fandomSlug, request.card, controller.signal);
        return null;
      });
      results.forEach((match, index) => { if (match) record(specialized[index]!.index, match); });
    }

    // Все источниковые промахи проходят точный пакетный поиск по русским и английским именам.
    const wikiMisses = missed();
    if (wikiMisses.length && !controller.signal.aborted && fallbackBatchPromise) {
      const ruMatches = await fallbackBatchPromise;
      for (const [index, match] of ruMatches) if (!cards[index]!.imageUrl) record(index, match);
      const enRequests = missed().filter(request => request.card.enName).map(request => ({ ...request, title: request.card.enName!.trim() }));
      const enMatches = await wikipediaBatch('en', enRequests, controller.signal);
      for (const [index, match] of enMatches) record(index, match);
    }

    // Поиск используется только для карточек без точной страницы; название обязано содержать слово из имени.
    const searchMisses = missed();
    const searches = await mapLimit(searchMisses, 6, async request => {
      const ru = await wikipediaSearch('ru', request, controller.signal);
      if (ru) return ru;
      return wikipediaSearch('en', request, controller.signal);
    });
    searches.forEach((match, index) => { if (match) record(searchMisses[index]!.index, match); });
    for (const request of pending) {
      if (expired) break;
      const key = keys.get(request.index);
      if (key && !cards[request.index]!.imageUrl && cachedPortrait(key) === undefined) saveCache(key, null);
    }
  };

  await Promise.race([run(), deadline]);
  clearTimeout(timer);
  controller.abort();
  deduplicateDeckImages(cards, exactMatches);
  return { ...deck, cards };
}
