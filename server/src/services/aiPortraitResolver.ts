import { readFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { presetDecks } from '../data/presetDecks.js';
import { clashRoyalePool } from '../data/pools/clashRoyalePool.js';
import { dota2HeroesPool } from '../data/pools/dota2HeroesPool.js';
import { dota2ItemsPool } from '../data/pools/dota2ItemsPool.js';
import { wrapProxyImageUrl } from './imageProxy.js';
import type { CharacterCard, Deck } from '../types.js';

type PortraitMeta = NonNullable<Deck['meta']>;
type SourceKind = 'anime' | 'tv' | 'movie' | 'game' | 'person' | 'other';
type PortraitMatch = { url: string; exactTitle: boolean };
type CachedPortrait = { match: PortraitMatch | null; expiresAt: number };
type TvMazeCastEntry = { character?: { name?: string; image?: { original?: string | null; medium?: string | null } | null } };
type WikiPage = {
  title?: string;
  thumbnail?: { source?: string };
  pageprops?: { disambiguation?: string };
  description?: string;
  extract?: string;
};
type WikiContext = { kind: SourceKind; theme: string; enTheme: string };
type WikiRequest = { index: number; title: string; card: CharacterCard };

const serviceDir = new URL('.', import.meta.url);
const catalogPath = fileURLToPath(new URL('../data/catalogPortraits.json', serviceDir));
const manualPath = fileURLToPath(new URL('../data/manualPortraits.json', serviceDir));
const aiCachePath = fileURLToPath(new URL('../../data/ai-portrait-cache.json', serviceDir));
const aiCacheDir = path.dirname(aiCachePath);
const cache = new Map<string, CachedPortrait>();
let cacheSaveQueue = Promise.resolve();
const execFileAsync = promisify(execFile);

try {
  const stored = JSON.parse(await readFile(aiCachePath, 'utf8')) as Record<string, CachedPortrait>;
  const now = Date.now();
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    for (const [key, entry] of Object.entries(stored)) {
      if (entry && entry.match && typeof entry.match.url === 'string' && entry.expiresAt > now) {
        cache.set(key, entry);
      }
    }
    while (cache.size > 1000) cache.delete(cache.keys().next().value as string);
  }
} catch {
  // Отсутствующий или повреждённый кэш не мешает запуску.
}
const blockedHosts = ['dzcdn.net', 'deezer.com', 'yt3.googleusercontent.com'];
const nonPortraitFile = /(?:collage|poster|book[_ -]?cover|(?:^|[_\s-])cover(?:[_\s.-]|$)|stamp|postage|novel|dvd|album|logo|flag|map|icon|stub|diagram|coat[_ -]?of[_ -]?arms|emblem|cat[_ -]?poster|placeholder|wiki-wordmark)/iu;
const genericSearchTokens = new Set(['кошка', 'кошки', 'кот', 'коты', 'порода', 'породы', 'вид', 'виды', 'спорт', 'спорта', 'спортивный', 'футбол', 'футбола', 'игра', 'игры', 'команда', 'страна', 'страны', 'человек', 'люди', 'cat', 'cats', 'breed', 'breeds', 'sport', 'sports', 'football', 'game', 'games', 'country', 'person', 'people']);
const fictionalKinds = new Set<SourceKind>(['tv', 'movie', 'game', 'anime']);
const themeStopTokens = new Set([
  ...genericSearchTokens,
  'персонаж', 'персонажи', 'герой', 'герои', 'скин', 'скины', 'облик', 'облики',
  'фильм', 'фильмы', 'сериал', 'сериалы', 'мультфильм', 'мультсериал', 'аниме', 'манга', 'это',
  'skin', 'skins', 'outfit', 'outfits', 'character', 'characters', 'movie', 'movies',
  'series', 'show', 'shows', 'anime', 'manga', 'the', 'and', 'for', 'with', 'from', 'into', 'that', 'this'
]);
const fictionalEnMarkerRe = /\b(?:character|characters|fictional|series|film|films|video games?|anime|franchise|outfits?|skins?)\b/iu;
const fictionalRuMarkerRe = /(?<![\p{L}\p{N}])(?:персонаж[\p{L}\p{N}]*|геро(?:й|и|я|ю|ем|е|иня|ини|инь)[\p{L}\p{N}]*|мультсериал[\p{L}\p{N}]*|мультфильм[\p{L}\p{N}]*|сериал[\p{L}\p{N}]*|фильм[\p{L}\p{N}]*|видеоигр[\p{L}\p{N}]*|аниме|манг[аиеу][\p{L}\p{N}]*|франшиз[\p{L}\p{N}]*)/iu;
const rejectedDescriptionRe = /(?<![\p{L}\p{N}])(?:alcohol[\p{L}\p{N}]*|brandy|liquor|liqueur|cocktail|cider|whiske?y|beverage|soft drink|mixed drink|алкогол[\p{L}\p{N}]*|спиртн[\p{L}\p{N}]*|напит[\p{L}\p{N}]*|коктейл[\p{L}\p{N}]*|бренди|ликер[\p{L}\p{N}]*|сидр[\p{L}\p{N}]*|виски|пив[оа]|вино|водк[\p{L}\p{N}]*|filmmaker[\p{L}\p{N}]*|film director|movie director|actor|actress|singer|musician|rapper|politician|athlete|swimmer|footballer|кинорежисс[\p{L}\p{N}]*|режисс[\p{L}\p{N}]*|сценарист[\p{L}\p{N}]*|актер[\p{L}\p{N}]*|актрис[\p{L}\p{N}]*|музыкант[\p{L}\p{N}]*|певец|певиц[\p{L}\p{N}]*|рэпер[\p{L}\p{N}]*|политик[\p{L}\p{N}]*|спортсмен[\p{L}\p{N}]*|пловчих[\p{L}\p{N}]*|футболист[\p{L}\p{N}]*|software|instant messaging|voip|social platform|messaging app|command-line|operating system|web service|mobile app|мессенджер[\p{L}\p{N}]*|программ[\p{L}\p{N}]*|приложени[\p{L}\p{N}]*|операционн[\p{L}\p{N}]*|веб-сервис[\p{L}\p{N}]*|city in|town in|village in|municipality|county in|human settlement|capital of|город в|деревня в|село в|поселок|муниципалитет[\p{L}\p{N}]*|округ в|населенн[\p{L}\p{N}]* пункт[\p{L}\p{N}]*|страница значений|topics referred to by|disambiguation|статья-список)(?![\p{L}\p{N}])/iu;
const rejectedExtractRe = /(?<![\p{L}\p{N}])(?:alcohol[\p{L}\p{N}]* (?:drink|beverage)|apple brandy|brandy|cocktail|liquor|liqueur|алкогольн[\p{L}\p{N}]* напит[\p{L}\p{N}]*|спиртн[\p{L}\p{N}]* напит[\p{L}\p{N}]*|instant messaging|voip|social platform|messaging app|command-line interface|operating system|мессенджер|программа мгновенного обмена|операционн[\p{L}\p{N}]* систем[\p{L}\p{N}]*|is an? (?:city|town|village|municipality)|город в |деревня в |село в |\(\s*(?:born|род\.)\s+\d{4}|is an? [a-z\s-]{0,30}\b(?:filmmaker|film director|movie director|actor|actress|musician|singer|politician|swimmer|athlete|footballer)\b|(?:—|-)\s*(?:американск|британск|российск|советск|канадск|французск|немецк|японск)?[\p{L}\p{N}\s,-]{0,30}(?:кинорежисс[\p{L}\p{N}]*|режисс[\p{L}\p{N}]*|актер|актрис[\p{L}\p{N}]*|певец|певиц[\p{L}\p{N}]*|музыкант|политик|спортсмен|пловчих[\p{L}\p{N}]*|футболист))/iu;
const normalize = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е').replace(/[^\p{L}\p{N}]+/gu, '');
const normalizeText = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('ru').replace(/ё/gu, 'е');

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
  return Boolean(url && (/^https?:\/\//iu.test(url) || /^\/portraits\/[a-z0-9/_-]+\.(?:avif|gif|jpe?g|png|webp)$/iu.test(url) || /^\/api\/img\?u=/iu.test(url)) && !isBlocked(url));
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
  const entry: CachedPortrait = { match, expiresAt: Date.now() + (match ? 7 * 24 * 60 * 60_000 : 30 * 60_000) };
  cache.delete(key);
  cache.set(key, entry);
  while (cache.size > 1000) cache.delete(cache.keys().next().value as string);
  if (!match) return;
  const persisted = Object.fromEntries([...cache.entries()].filter(([, value]) => value.match !== null));
  const snapshot = JSON.stringify(persisted);
  cacheSaveQueue = cacheSaveQueue.then(async () => {
    try {
      await mkdir(aiCacheDir, { recursive: true });
      const tmp = `${aiCachePath}.${randomUUID()}.tmp`;
      await writeFile(tmp, snapshot, 'utf8');
      await rename(tmp, aiCachePath);
    } catch {
      // Игнорируем сбой записи фонового кэша портретов.
    }
  });
}

async function fetchJson(url: string, signal: AbortSignal, init?: RequestInit): Promise<unknown> {
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(3500)]);
  try {
    const response = await fetch(url, { ...init, signal: requestSignal, headers: { Accept: 'application/json', 'User-Agent': 'GuessWhoGame/1.0 (https://github.com/guess-who-game)', ...(init?.headers || {}) } });
    if (response.status !== 200 || !response.headers.get('content-type')?.toLowerCase().includes('json')) return null;
    return response.json();
  } catch {
    if (signal.aborted || init?.method === 'POST') return null;
    try {
      const { stdout } = await execFileAsync(process.platform === 'win32' ? 'curl.exe' : 'curl', ['-fLsS', '--max-time', '3', '-H', 'Accept: application/json', '-H', 'User-Agent: GuessWhoGame/1.0 (https://github.com/guess-who-game)', url], { maxBuffer: 4 * 1024 * 1024, timeout: 3100 });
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

function hasThemeOverlap(text: string, theme: string, enTheme: string): boolean {
  const normText = normalizeText(text);
  const textTokens = new Set(normText.match(/[\p{L}\p{N}]{3,}/gu) ?? []);
  for (const source of [enTheme, theme]) {
    if (!source) continue;
    const tokens = (normalizeText(source).match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(token => !themeStopTokens.has(token));
    if (!tokens.length) continue;
    if (tokens.length >= 2 && normText.includes(tokens.join(' '))) return true;
    const matchedCount = tokens.filter(token => textTokens.has(token)).length;
    if (tokens.length === 1 ? matchedCount === 1 : matchedCount >= 2) return true;
  }
  return false;
}

function hasFictionalMarker(text: string): boolean {
  const normText = normalizeText(text);
  return fictionalEnMarkerRe.test(normText) || fictionalRuMarkerRe.test(normText);
}

function isRejectedRealWorldPage(page: WikiPage): boolean {
  const desc = page.description ? normalizeText(page.description) : '';
  const extract = page.extract ? normalizeText(page.extract) : '';
  return Boolean((desc && rejectedDescriptionRe.test(desc)) || (extract && rejectedExtractRe.test(extract)));
}

const rejectedOtherMediaRe = /(?<![\p{L}\p{N}])(?:фильм[\p{L}\p{N}]*|кинолент[\p{L}\p{N}]*|телесериал[\p{L}\p{N}]*|мультфильм[\p{L}\p{N}]*|музыкальн[\p{L}\p{N}]* (?:альбом|групп)|альбом[\p{L}\p{N}]*|песн[\p{L}\p{N}]*|сингл[\p{L}\p{N}]*|баскетболист[\p{L}\p{N}]*|basketball player|nba|feature film|animated film|television series|studio album|debut album|song by|single by|rock band|pop band)(?![\p{L}\p{N}])/iu;
const mediaOrSportThemeRe = /(?:фильм|кино|сериал|музык|песн|альбом|спорт|баскетбол|футбол|хоккей|теннис|film|movie|cinema|series|music|song|album|sport|basketball|football|soccer)/iu;
const foodOrFruitThemeRe = /(?:фрукт|ягод|овощ|блюд|еда|кухн|десерт|напит|fruit|food|dish|cuisine|dessert|drink|vegetable)/iu;
const rejectedFoodHomonymRe = /(?<![\p{L}\p{N}])(?:city in|town in|village in|province|municipality|river in|district in|island in|politician|actor|writer|filmmaker|author|novelist|novel by|book by|album|film|movie|город в|деревня в|провинци[\p{L}\p{N}]*|муниципалитет[\p{L}\p{N}]*|река в|округ в|район[\p{L}\p{N}]*|писател[\p{L}\p{N}]*|актер|политик|роман |книга |альбом|фильм)(?![\p{L}\p{N}])/iu;
const animalOrMemeThemeRe = /(?:кот|котик|кошк|собак|животн|звер|мем|cat|cats|dog|animal|meme|pets)/iu;
const rejectedAnimalHomonymRe = /(?<![\p{L}\p{N}])(?:sociologist|philosopher|writer|author|novelist|politician|actor|filmmaker|born \d{4}|род\. \d{4}|социолог|философ|писател[\p{L}\p{N}]*|политик|актер|роман |novel by|book by|книга |television series|tv series|телесериал|фильм|film |movie|radio tower|радиомачт[\p{L}\p{N}]*|радиовышк[\p{L}\p{N}]*|military medal|medal|медаль|орден)(?![\p{L}\p{N}])/iu;

function isRejectedOtherHomonym(page: WikiPage, context: WikiContext): boolean {
  const themeStr = `${context.theme} ${context.enTheme}`;
  const combined = normalizeText([page.description, page.extract].filter(Boolean).join(' '));
  if (!combined) return false;
  if (foodOrFruitThemeRe.test(themeStr) && rejectedFoodHomonymRe.test(combined)) return true;
  if (animalOrMemeThemeRe.test(themeStr) && rejectedAnimalHomonymRe.test(combined)) return true;
  if (mediaOrSportThemeRe.test(themeStr)) return false;
  return rejectedOtherMediaRe.test(combined);
}

function pageMatch(page: WikiPage, exactTitles: string[], card: CharacterCard, context?: WikiContext): PortraitMatch | null {
  if (page.pageprops?.disambiguation !== undefined || !page.title) return null;
  if (context && (fictionalKinds.has(context.kind) || context.kind === 'other') && /^(?:list of|список)\b/iu.test(page.title)) return null;
  const exactTitle = exactTitles.some(title => normalize(title) === normalize(page.title!));
  if (!exactTitle && !hasNameTokenOverlap(page.title, card)) return null;
  const source = page.thumbnail?.source;
  if (!imageIsPortrait(source)) return null;
  if (context && fictionalKinds.has(context.kind)) {
    if (isRejectedRealWorldPage(page)) return null;
    const combined = [page.title, page.description, page.extract].filter(Boolean).join(' ');
    if (!hasThemeOverlap(combined, context.theme, context.enTheme) && !hasFictionalMarker(combined)) return null;
  } else if (context && context.kind === 'other' && isRejectedOtherHomonym(page, context)) {
    return null;
  }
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

async function wikipediaBatch(language: 'ru' | 'en', requests: WikiRequest[], signal: AbortSignal, context?: WikiContext): Promise<Map<number, PortraitMatch>> {
  const matches = new Map<number, PortraitMatch>();
  const needsContext = Boolean(context && (fictionalKinds.has(context.kind) || context.kind === 'other'));
  const batchSize = needsContext ? 20 : 25;
  for (let start = 0; start < requests.length; start += batchSize) {
    const batch = requests.slice(start, start + batchSize);
    if (!batch.length || signal.aborted) continue;
    const params = new URLSearchParams({
      action: 'query',
      prop: needsContext ? 'pageimages|pageprops|description|extracts' : 'pageimages|pageprops',
      ppprop: 'disambiguation',
      piprop: 'thumbnail',
      pithumbsize: '500',
      pilicense: 'any',
      ...(needsContext ? { exintro: '1', exchars: '180', explaintext: '1', exlimit: 'max' } : {}),
      redirects: '1',
      format: 'json',
      titles: batch.map(request => request.title).join('|')
    });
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
      if (!page || matches.has(request.index)) continue;
      const match = pageMatch(page, [request.title], request.card, context);
      if (match) matches.set(request.index, { ...match, exactTitle: true });
    }
  }
  return matches;
}

async function wikipediaSearch(language: 'ru' | 'en', request: WikiRequest, signal: AbortSignal, context?: WikiContext): Promise<PortraitMatch | null> {
  const baseQuery = language === 'ru' ? request.card.name : request.card.enName?.trim();
  if (!baseQuery || signal.aborted) return null;
  const isFictional = Boolean(context && fictionalKinds.has(context.kind));
  const needsContext = Boolean(context && (isFictional || context.kind === 'other'));
  const themeHint = isFictional ? (language === 'en' ? context!.enTheme : context!.theme || context!.enTheme).trim() : '';
  const searchQueries = themeHint ? [`${baseQuery} ${themeHint}`] : [baseQuery];
  for (const query of searchQueries) {
    if (signal.aborted) return null;
    const params = new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrsearch: query,
      gsrnamespace: '0',
      gsrlimit: '5',
      prop: needsContext ? 'pageimages|pageprops|description|extracts' : 'pageimages|pageprops',
      ppprop: 'disambiguation',
      piprop: 'thumbnail',
      pithumbsize: '500',
      pilicense: 'any',
      ...(needsContext ? { exintro: '1', exchars: '180', explaintext: '1', exlimit: 'max' } : {}),
      redirects: '1',
      format: 'json'
    });
    const data = await fetchJson(`https://${language}.wikipedia.org/w/api.php?${params}`, signal) as { query?: { pages?: Record<string, WikiPage> } } | null;
    const pages = Object.values(data?.query?.pages ?? {}).filter(page => page.title && hasNameTokenOverlap(page.title, request.card));
    for (const page of pages) {
      const match = pageMatch(page, [request.card.name, request.card.enName || ''], request.card, context);
      if (match) return match;
    }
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
  if (!enTheme || signal.aborted) return [];
  const tvSignal = AbortSignal.any([signal, AbortSignal.timeout(2200)]);
  const url = `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(enTheme)}&embed=cast`;
  const payload = await fetchJson(url, tvSignal) as { _embedded?: { cast?: TvMazeCastEntry[] } } | null;
  if (payload?._embedded?.cast) return payload._embedded.cast;
  if (tvSignal.aborted) return [];
  const search = await fetchJson(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(enTheme)}`, tvSignal) as Array<{ show?: { id?: number } }> | null;
  const showId = search?.[0]?.show?.id;
  if (!showId || tvSignal.aborted) return [];
  const cast = await fetchJson(`https://api.tvmaze.com/shows/${showId}/cast`, tvSignal);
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
  const exact = new URLSearchParams({ action: 'query', prop: 'pageimages|pageprops', ppprop: 'disambiguation', piprop: 'thumbnail', pithumbsize: '500', pilicense: 'any', redirects: '1', format: 'json', titles: title });
  const data = await fetchJson(`${base}?${exact}`, signal) as { query?: { pages?: Record<string, WikiPage> } } | null;
  for (const page of Object.values(data?.query?.pages ?? {})) {
    const match = pageMatch(page, [title], card);
    if (match) return { ...match, exactTitle: normalize(page.title || '') === normalize(title) };
  }
  const search = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: title, gsrnamespace: '0', gsrlimit: '3', prop: 'pageimages|pageprops', ppprop: 'disambiguation', piprop: 'thumbnail', pithumbsize: '500', pilicense: 'any', redirects: '1', format: 'json' });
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

async function serperImageCandidates(query: string, apiKey: string, signal: AbortSignal): Promise<string[]> {
  const payload = await fetchJson('https://google.serper.dev/images', signal, {
    method: 'POST',
    headers: { 'X-API-KEY': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: query, num: 5 })
  }) as { images?: Array<{ imageUrl?: string; thumbnailUrl?: string }> } | null;
  const urls: string[] = [];
  for (const item of payload?.images ?? []) {
    if (item.imageUrl && /^https:\/\//iu.test(item.imageUrl)) urls.push(item.imageUrl);
    if (item.thumbnailUrl && /^https:\/\//iu.test(item.thumbnailUrl)) urls.push(item.thumbnailUrl);
  }
  return urls;
}

async function bingImageCandidates(query: string, signal: AbortSignal, first = 1, count = 8): Promise<string[]> {
  if (signal.aborted) return [];
  const url = `https://www.bing.com/images/async?q=${encodeURIComponent(query)}&first=${first}&count=${count}&adlt=moderate`;
  try {
    const response = await fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(3500)]),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7'
      }
    });
    if (!response.ok) return [];
    const html = await response.text();
    const decode = (value: string) => value.replace(/&amp;/giu, '&');
    const tseThumbs = [...html.matchAll(/https:\/\/tse\d+\.mm\.bing\.net\/th(?:\/id\/OIP\.[^"'&\s<>]+|\?id=OIP\.[^"'\s<>]+)/giu)]
      .map(match => decode(match[0]));
    const turls = [...html.matchAll(/turl&quot;:&quot;(https?:\/\/[^&]+?)&quot;/giu)].map(match => decode(match[1]!));
    const murls = [...html.matchAll(/murl&quot;:&quot;(https?:\/\/[^&]+?)&quot;/giu)].map(match => decode(match[1]!));
    return [...tseThumbs, ...turls, ...murls];
  } catch {
    return [];
  }
}

const rejectedBingCandidateRe = /(?:litres|labirint|goodreads|book[_-]cover|novel[_-]cover|stamp[_-]collection|postage|марка_книга|обложка_книга)/iu;
const bookOrStampThemeRe = /(?:книг|роман|постер|афиш|марк|book|novel|poster|stamp)/iu;
const productThemeRe = /(?:мыл|гель|бомбочк|свеч|ластик|брелок|чехол|подушк|кресл|коврик|слайм|пенопласт|восков|стеклянн|глиняный|магнит|ручк|блокнот|закладк|копилк|ночник|салфетк|soap|gel|bomb|candle|eraser|keychain|case|pillow|chair|rug|slime|foam|wax|glass|clay|magnet|pen|notebook|bookmark|piggy|night[- ]light|napkin)/iu;

async function universalImageSearch(card: CharacterCard, kind: SourceKind, theme: string, enTheme: string, usedIdentities: Set<string>, signal: AbortSignal): Promise<PortraitMatch | null> {
  if (signal.aborted) return null;
  const isFranchise = fictionalKinds.has(kind);
  const themeWordCount = (enTheme || theme).split(/\s+/u).filter(Boolean).length;
  const isProductTheme = productThemeRe.test(`${theme} ${enTheme}`);
  // Для длинных описательных тем (>3 слов) и не-франшиз тема не помогает — ищем только по имени.
  const useThemeInQuery = isFranchise || themeWordCount <= 3;
  const primaryName = card.enName?.trim() || card.name;
  const themeContext = useThemeInQuery ? (card.enName?.trim() ? enTheme || theme : theme || enTheme).trim() : '';
  const baseQuery = themeContext ? `${primaryName} ${themeContext}` : primaryName;
  const query = isFranchise && !/\bcharacter\b/iu.test(baseQuery)
    ? `${baseQuery} character`
    : baseQuery;
  const allowBookOrStamp = bookOrStampThemeRe.test(`${theme} ${enTheme}`);
  // Для товарных тем ozon/wildberries — допустимые источники
  const allowProductSites = isProductTheme;
  const serperKey = process.env.SERPER_API_KEY?.trim();

  const tryFrom = async (q: string): Promise<PortraitMatch | null> => {
    if (signal.aborted) return null;
    const candidates = serperKey
      ? await serperImageCandidates(q, serperKey, signal)
      : await bingImageCandidates(q, signal);
    for (const candidate of candidates) {
      if (!imageIsPortrait(candidate)) continue;
      if (!allowBookOrStamp && !allowProductSites && rejectedBingCandidateRe.test(candidate)) continue;
      // Блокируем ozon/wildberries только для нетоварных тем
      if (!allowProductSites && /(?:ozon|wildberries)/iu.test(candidate)) continue;
      const identities = imageIdentity(candidate);
      if (identities.some(id => usedIdentities.has(id))) continue;
      for (const id of identities) usedIdentities.add(id);
      return { url: candidate, exactTitle: false };
    }
    return null;
  };

  const firstResult = await tryFrom(query);
  if (firstResult) return firstResult;

  // Второй проход: альтернативное имя или имя без темы
  if (signal.aborted) return null;
  const alternateName = useThemeInQuery && card.enName?.trim()
    ? card.name  // пробуем русское имя без темы
    : (!useThemeInQuery && card.enName?.trim() ? card.enName.trim() : null);
  if (alternateName && alternateName !== primaryName) {
    const retryQuery = isFranchise && !/\bcharacter\b/iu.test(alternateName)
      ? `${alternateName} character`
      : alternateName;
    return tryFrom(retryQuery);
  }
  return null;
}

function imageIdentity(url: string): string[] {
  try {
    const raw = url.startsWith('/api/img?u=')
      ? new URL(url, 'https://local.invalid').searchParams.get('u') || url
      : url;
    const parsed = new URL(raw, 'https://local.invalid');
    const decodedPath = decodeURIComponent(parsed.pathname).toLocaleLowerCase('en');
    const isBingThumb = parsed.pathname === '/th' || parsed.pathname.startsWith('/th/');
    const cleanUrl = isBingThumb
      ? `${parsed.hostname.toLowerCase()}${decodedPath}${parsed.search.toLocaleLowerCase('en')}`
      : `${parsed.hostname.toLowerCase()}${decodedPath}`;
    const segments = decodeURIComponent(parsed.pathname).split('/').filter(Boolean);
    const filename = [...segments].reverse().find(segment => /\.(?:avif|gif|jpe?g|png|webp)$/iu.test(segment)) || '';
    const normalizedFilename = filename.replace(/^\d+px-/iu, '').replace(/\?.*$/u, '').toLocaleLowerCase('en');
    return normalizedFilename ? [`url:${cleanUrl}`, `file:${normalizedFilename}`] : [`url:${cleanUrl}`];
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

export async function resolveAiDeckPortraits(deck: Deck, options?: { excludeUrls?: string[] }): Promise<Deck> {
  const meta: PortraitMeta = deck.meta ?? {};
  const kind = (['anime', 'tv', 'movie', 'game', 'person', 'other'].includes(meta.kind || '') ? meta.kind : 'other') as SourceKind;
  const enTheme = meta.enTheme?.trim() || '';
  const cards = deck.cards.map(card => ({ ...card, tags: [...card.tags], dossier: { ...card.dossier, facts: [...card.dossier.facts] } }));
  const exactMatches = new Set<number>();
  const pending: WikiRequest[] = [];
  const keys = new Map<number, string>();
  const excludedIdentities = new Set<string>();
  for (const url of options?.excludeUrls ?? []) {
    if (url) for (const id of imageIdentity(url)) excludedIdentities.add(id);
  }

  for (const [index, card] of cards.entries()) {
    const local = localPortrait(card);
    if (local && !imageIdentity(local.url).some(id => excludedIdentities.has(id))) {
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
      if (cached && !imageIdentity(cached.url).some(id => excludedIdentities.has(id))) {
        cards[index] = { ...cards[index]!, imageUrl: cached.url, imageStyle: 'portrait' };
        if (cached.exactTitle) exactMatches.add(index);
      } else if (!cached) {
        continue;
      } else {
        pending.push({ index, title: card.name, card });
        continue;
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
  // Масштабируем бюджет времени: 24 карточки получают больше времени на поиск
  const totalBudget = cards.length > 16 ? 20000 : 12000;
  const timer = setTimeout(() => { expired = true; controller.abort(); finishAtDeadline(); }, totalBudget);
  const usedIdentities = new Set<string>(excludedIdentities);
  for (const card of cards) {
    if (card.imageUrl) for (const id of imageIdentity(card.imageUrl)) usedIdentities.add(id);
  }
  const record = (index: number, match: PortraitMatch | null) => {
    if (expired || !match || !imageIsPortrait(match.url)) return;
    if (imageIdentity(match.url).some(id => excludedIdentities.has(id))) return;
    for (const id of imageIdentity(match.url)) usedIdentities.add(id);
    cards[index] = { ...cards[index]!, imageUrl: match.url, imageStyle: 'portrait' };
    if (match.exactTitle) exactMatches.add(index);
    const key = keys.get(index);
    if (key) saveCache(key, match);
  };
  const missed = () => pending.filter(request => !cards[request.index]!.imageUrl);

  const wikiContext: WikiContext = { kind, theme: deck.theme, enTheme };
  const run = async () => {
    // Сначала точные заголовки: по одному пакетному запросу на язык.
    if (kind === 'person' || kind === 'other') {
      const ruMatches = await wikipediaBatch('ru', pending, controller.signal, wikiContext);
      for (const [index, match] of ruMatches) record(index, match);
      if (kind === 'other') {
        const disambiguated = missed().map(request => ({ ...request, title: `${request.card.name} (${deck.theme})` }));
        const ruContextMatches = await wikipediaBatch('ru', disambiguated, controller.signal, wikiContext);
        for (const [index, match] of ruContextMatches) record(index, match);
      }
      const enRequests = missed().filter(request => request.card.enName).map(request => ({ ...request, title: request.card.enName!.trim() }));
      const enMatches = await wikipediaBatch('en', enRequests, controller.signal, wikiContext);
      for (const [index, match] of enMatches) record(index, match);
    }

    const ruBatchRequests = kind !== 'person' && kind !== 'other' && deck.theme && pending.length <= 10
      ? [...pending.map(request => ({ ...request, title: `${request.card.name} (${deck.theme})` })), ...pending]
      : pending;
    const fallbackBatchPromise = kind !== 'person' && kind !== 'other'
      ? wikipediaBatch('ru', ruBatchRequests, controller.signal, wikiContext)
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

    // Все источниковые промахи проходят пакетный поиск по RU и EN с проверкой контекста.
    const wikiMisses = missed();
    if (wikiMisses.length && !controller.signal.aborted && fallbackBatchPromise) {
      const enBase = wikiMisses.filter(request => request.card.enName).map(request => ({ ...request, title: request.card.enName!.trim() }));
      const enBatchRequests = enTheme
        ? [...enBase.map(request => ({ ...request, title: `${request.title} (${enTheme})` })), ...enBase]
        : enBase;
      const [ruMatches, enMatches] = await Promise.all([
        fallbackBatchPromise,
        enBatchRequests.length ? wikipediaBatch('en', enBatchRequests, controller.signal, wikiContext) : Promise.resolve(new Map<number, PortraitMatch>())
      ]);
      for (const [index, match] of ruMatches) if (!cards[index]!.imageUrl) record(index, match);
      if (deck.theme && pending.length > 10) {
        const ruExtra = missed().map(request => ({ ...request, title: `${request.card.name} (${deck.theme})` }));
        if (ruExtra.length) {
          const ruContextMatches = await wikipediaBatch('ru', ruExtra, controller.signal, wikiContext);
          for (const [index, match] of ruContextMatches) record(index, match);
        }
      }
      for (const [index, match] of enMatches) if (!cards[index]!.imageUrl) record(index, match);
    }

    // Поиск используется только для карточек без точной страницы; для вымышленных тем учитывает название франшизы.
    const searchMisses = missed();
    const searches = await mapLimit(searchMisses, 2, async request => {
      const ru = await wikipediaSearch('ru', request, controller.signal, wikiContext);
      if (ru) return ru;
      return wikipediaSearch('en', request, controller.signal, wikiContext);
    });
    searches.forEach((match, index) => { if (match) record(searchMisses[index]!.index, match); });

    // Шаг 2: универсальный поиск изображений (Serper или бесплатный Bing Images) для всех оставшихся карточек.
    const universalMisses = missed();
    if (universalMisses.length && !controller.signal.aborted && !expired) {
      const universalResults = await mapLimit(universalMisses, 6, async request =>
        universalImageSearch(request.card, kind, deck.theme, enTheme, usedIdentities, controller.signal)
      );
      universalResults.forEach((match, index) => { if (match) record(universalMisses[index]!.index, match); });
    }

    for (const request of pending) {
      if (expired) break;
      const key = keys.get(request.index);
      if (key && !cards[request.index]!.imageUrl && cachedPortrait(key) === undefined) saveCache(key, null);
    }
  };

  try {
    await Promise.race([
      run().catch(error => {
        console.warn('[Portraits] Сбой фонового подбора портретов:', error instanceof Error ? error.message : String(error));
      }),
      deadline
    ]);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
  deduplicateDeckImages(cards, exactMatches);
  for (const card of cards) {
    if (card.imageUrl) card.imageUrl = wrapProxyImageUrl(card.imageUrl);
  }
  return { ...deck, cards };
}

export async function findNextPortraitPhoto(input: {
  topic: string;
  name: string;
  enName?: string;
  excludeUrls?: string[];
}): Promise<string | null> {
  const excluded = new Set<string>();
  for (const url of input.excludeUrls ?? []) {
    if (url) for (const id of imageIdentity(url)) excluded.add(id);
  }
  const topic = input.topic.trim();
  const name = input.name.trim();
  const enName = input.enName?.trim() || '';
  if (!name && !enName) return null;

  const topicWords = topic.split(/\s+/u).filter(Boolean).length;
  const isProduct = productThemeRe.test(topic);
  const allowBookOrStamp = bookOrStampThemeRe.test(topic);
  const queries: Array<{ q: string; first: number }> = [];
  if (enName) {
    queries.push({ q: enName, first: 1 });
    if (topic && topicWords <= 3) queries.push({ q: `${enName} ${topic}`, first: 1 });
  }
  if (name) {
    queries.push({ q: topic && topicWords <= 3 ? `${name} ${topic}` : name, first: 1 });
    if (topic && topicWords <= 3) queries.push({ q: name, first: 1 });
  }
  const primaryQuery = enName || name;
  queries.push({ q: primaryQuery, first: 17 });

  const seenQueries = new Set<string>();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    for (const { q, first } of queries) {
      if (controller.signal.aborted) break;
      const key = `${first}:${q.toLowerCase()}`;
      if (seenQueries.has(key)) continue;
      seenQueries.add(key);
      const candidates = await bingImageCandidates(q, controller.signal, first, 16);
      for (const candidate of candidates) {
        if (!imageIsPortrait(candidate)) continue;
        if (!allowBookOrStamp && !isProduct && rejectedBingCandidateRe.test(candidate)) continue;
        if (!isProduct && /(?:ozon|wildberries)/iu.test(candidate)) continue;
        if (imageIdentity(candidate).some(id => excluded.has(id))) continue;
        return wrapProxyImageUrl(candidate);
      }
    }
    return null;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
