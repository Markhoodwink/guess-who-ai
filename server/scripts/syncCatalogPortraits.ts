import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { presetDecks } from '../src/data/presetDecks.js';
import { cardPools } from '../src/data/pools/index.js';
import type { CharacterCard } from '../src/types.js';

type Catalog = Record<string, string>;
type WikiPage = { title?: string; thumbnail?: { source?: string }; original?: { source?: string }; pageimage?: string; description?: string; extract?: string };
type HpApiCharacter = { name?: string; alternate_names?: string[]; actor?: string; image?: string };
type QueueItem = { id: string; category: string; theme: string; card: CharacterCard; kind: 'preset' | 'pool' };

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(scriptDir, '..');
const catalogPath = path.join(serverDir, 'src/data/catalogPortraits.json');
const clientPublicDir = path.resolve(serverDir, '../client/public');
const manualPath = path.join(serverDir, 'src/data/manualPortraits.json');
const legacyPath = path.join(serverDir, 'src/data/presets/presetPortraits.json');
const userAgent = 'GuessWhoGame/1.0 (https://who.mark-kun.ru)';
const excludedPools = new Set(['dota2-heroes', 'dota2-items', 'clash-royale']);
const force = process.argv.includes('--force');
const onlyArg = process.argv.find(argument => argument.startsWith('--only='))?.slice('--only='.length);
const onlyIds = onlyArg ? new Set(onlyArg.split(',').map(id => id.trim()).filter(Boolean)) : null;
const normalize = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е').replace(/[^\p{L}\p{N}]/gu, '');
const keyFor = (id: string, name: string) => `${id}::${normalize(name)}`;
const badImage = /\.svg(?:[/?#]|$)|flag[_-]?of|coat[_-]?of[_-]?arms|house[_-]|emblem|logo|signature|(?:^|[_/-])map(?:[_./-]|%2f|$)|(?:^|[_/-])book(?:[_./-]|$)|(?:^|[_./-])(?:poster|cover|horse|meteor|grave|gameplay|choice|guidebook|toy[_-]?soldier|promo)(?:[_./?#-]|$)|stub|disambig|question[_-]?book|no[_-]?image|placeholder|default|commons[_-]?logo|avatar|user[_-]?icon|person[_-]?icon|nophoto|anonymous|icon|blank|silhouette/i;
const fandomWikis: Record<string, string> = {
  'game-of-thrones': 'gameofthrones', 'harry-potter': 'harrypotter', marvel: 'marvelcinematicuniverse', dexter: 'dexter', lotr: 'lotr',
  'the-boys': 'the-boys', 'breaking-bad': 'breakingbad', 'cyberpunk-2077': 'cyberpunk', rdr2: 'reddead'
};
const legacyDeckIds: Record<string, string> = {
  'играпрестолов': 'game-of-thrones', 'гаррипоттер': 'harry-potter', 'киновселеннаяmarvel': 'marvel', 'декстер': 'dexter',
  'властелинколец': 'lotr', 'тетрадьсмерти': 'death-note', 'наруто': 'naruto'
};
const tvMazeCastCache = new Map<string, Promise<Array<{ character?: { name?: string }; person?: { image?: { original?: string; medium?: string } } }>>>();
const tvMazeActorFallbacks: Record<string, Record<string, string>> = {
  'breaking-bad': { 'Hector Salamanca': 'Mark Margolis', 'Tuco Salamanca': 'Raymond Cruz', 'Jane Margolis': 'Krysten Ritter', 'Gale Boetticher': 'David Costabile', 'Steven Gomez': 'Steven Michael Quezada' },
  dexter: { 'Brian Moser': 'Christian Camargo', 'Arthur Mitchell': 'John Lithgow', 'Lila West': 'Jaime Murray', 'Miguel Prado': 'Jimmy Smits', 'Hannah McKay': 'Yvonne Strahovski', 'Harrison Morgan': 'Jack Alcott', 'Frank Lundy': 'Keith Carradine' }
};
const portrayalActors: Record<string, Record<string, string>> = {
  marvel: { 'Natasha Romanoff': 'Scarlett Johansson', 'Clint Barton': 'Jeremy Renner', 'Carol Danvers': 'Brie Larson', 'Sam Wilson': 'Anthony Mackie', 'Scott Lang': 'Paul Rudd', 'Wanda Maximoff': 'Elizabeth Olsen', 'Nick Fury': 'Samuel L. Jackson', Thanos: 'Josh Brolin' },
  lotr: { 'Frodo Baggins': 'Elijah Wood', 'Samwise Gamgee': 'Sean Astin', 'Meriadoc Brandybuck': 'Dominic Monaghan', 'Peregrin Took': 'Billy Boyd', Aragorn: 'Viggo Mortensen' },
  'cyberpunk-2077': { 'Johnny Silverhand': 'Keanu Reeves', 'Jackie Welles': 'Jason Hightower', 'Judy Alvarez': 'Carla Tassara', 'Panam Palmer': 'Emily Woo Zeller', 'Goro Takemura': 'Hideo Kimura', 'Adam Smasher': 'Alec Newman', 'Rogue Amendiares': 'Jane Perry', 'Kerry Eurodyne': 'Matthew Yang King', 'Saburo Arasaka': 'Masane Tsukayama', 'Hanako Arasaka': 'Alpha Takahashi', 'Solomon Reed': 'Idris Elba', 'Song So Mi': 'Christine Minji Chang', 'Meredith Stout': 'Erica Lindbeck', 'Viktor Vektor': 'Michael Gregory' },
  rdr2: { 'Arthur Morgan': 'Roger Clark', 'Dutch van der Linde': 'Benjamin Byron Davis', 'John Marston': 'Rob Wiethoff', 'Micah Bell': 'Peter Blomquist', 'Sadie Adler': 'Alex McKenna', 'Charles Smith': 'Noshir Dalal', 'Hosea Matthews': 'Curzon Dobell', 'Javier Escuella': 'Gabriel Sloyer', 'Bill Williamson': 'Steve J. Palmer', 'Abigail Roberts': 'Cali Elizabeth Moore', Uncle: 'James McBride', 'Lenny Summers': 'Harron Atkins', 'Sean MacGuire': 'Michael Mellamphy', 'Leopold Strauss': 'Howard Pinhasik', 'Andrew Milton': 'John Hickok', 'Leviticus Cornwall': 'John Rue' }
};
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
let hpApiPromise: Promise<HpApiCharacter[]> | undefined;
let aniListLastRequestAt = 0;
let aniListGate: Promise<void> = Promise.resolve();
const hpNameAliases: Record<string, string[]> = { lordvoldemort: ['Voldemort', 'Tom Riddle'] };
const hpCharacterActors: Record<string, string> = {
  harrypotter: 'Daniel Radcliffe', hermionegranger: 'Emma Watson', ronweasley: 'Rupert Grint',
  albusdumbledore: 'Michael Gambon', minervamcgonagall: 'Maggie Smith', dracomalfoy: 'Tom Felton',
  severussnape: 'Alan Rickman', lordvoldemort: 'Ralph Fiennes', rubeushagrid: 'Robbie Coltrane',
  lunalovegood: 'Evanna Lynch', siriusblack: 'Gary Oldman', remuslupin: 'David Thewlis',
  ginnyweasley: 'Bonnie Wright', bellatrixlestrange: 'Helena Bonham Carter',
  nevillelongbottom: 'Matthew Lewis', dobby: 'Toby Jones'
};
const rickNameAliases: Record<string, string[]> = {
  snowball: ['Snuffles'], tammyguetermann: ['Tammy Gueterman', 'Tammy Guetermann'],
  luciusneedful: ['Mr. Needful', 'Lucius Needful']
};
const deezerAliases: Record<string, string[]> = {
  basta: ['Basta', 'Баста'], kizaru: ['Kizaru'], mayot: ['MAYOT'], gonefludd: ['GONE.Fludd'], saluki: ['Saluki'],
  yanix: ['Yanix'], platina: ['Платина', 'Platina']
};
const youtubeHandles: Record<string, string> = {
  dmitrykuplinov: 'KuplinovPlay', badcomedian: 'thebadcomedian', evgenypopadinetzutopiashow: 'UtopiaShow',
  maxim100500: 'AdamThomasMoran', mikhaillitvin: 'LITVIN', slavabuster: 'buster', bratishkin: 'bratishkinoff',
  vadimevelone: 'Evelone192', papich: 'papich', mellstroy: 'mellstroy199', jesusavgn: 'JesusAVGN',
  anastasiaivleeva: 'agentgirl', alexanderzubarev: 'zubarefff', satyr: 'satyrshow'
};
const aniListNameAliases: Record<string, string[]> = {
  hinatahyuga: ['Hinata Hyuuga', 'Hinata Hyuga'], obitouchiha: ['Obito Uchiha', 'Tobi'], painnaruto: ['Nagato', 'Pain'],
  jiraiyanaruto: ['Jiraiya'], ldeathnote: ['L Lawliet'], soichiroyagami: ['Soichiro Yagami'],
  toutamatsuda: ['Touta Matsuda'], terumikami: ['Teru Mikami'], kyosukehiguchi: ['Kyosuke Higuchi'],
  shuichiaizawa: ['Shuichi Aizawa'], naomimisora: ['Naomi Misora'], rayepenber: ['Raye Penber'],
  kiyomitakada: ['Kiyomi Takada'], watari: ['Ryouta Watari'], near: ['Nate River'], remdeathnote: ['Rem'],
  tsunade: ['Tsunade Senju']
};
const creatorKeywords = /блогер|ютубер|видеоблогер|стример|телеведущ|журналист|комик|стендап|музыкант|рэпер|актрис|акт[её]р|ведущ|кинокритик|youtube|twitch|интернет/iu;
const musicianKeywords = /рэпер|хип[ -]?хоп|музыкант|исполнитель|певец|битмейкер|артист/iu;
const nonCreatorKeywords = /епископ|священник|католическ|православн|клирик|политик|спортсмен|марафон|бегун|футболист|баскетболист|теннисист|борец|режисс[её]р|кинорежисс|кинематограф|фильм|director|filmmaker/iu;

async function readCatalog(): Promise<Catalog> {
  try { return JSON.parse(await readFile(catalogPath, 'utf8')) as Catalog; } catch { return {}; }
}

async function readManualPortraits(): Promise<Catalog> {
  try { return JSON.parse(await readFile(manualPath, 'utf8')) as Catalog; } catch { return {}; }
}

async function readLegacy(catalog: Catalog, manual: Catalog): Promise<void> {
  try {
    const legacy = JSON.parse(await readFile(legacyPath, 'utf8')) as Record<string, string>;
    for (const [key, url] of Object.entries(legacy)) {
      const [theme, ...name] = key.split('::');
      const containerId = legacyDeckIds[normalize(theme || '')];
      const key = containerId && name.length ? keyFor(containerId, name.join('::')) : '';
      if (key && !manual[key] && !catalog[key] && await verifyImage(url)) catalog[key] = url;
    }
  } catch { /* The legacy seed is optional. */ }
}

async function fetchResponse(url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<Response> {
  return fetch(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'User-Agent': userAgent, Accept: 'application/json,image/avif,image/webp,image/apng,image/*,*/*;q=0.8', ...(init.headers || {}) }
  });
}

async function fetchJson(url: string, init: RequestInit = {}): Promise<any> {
  const response = await fetchResponse(url, init);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function imageFromPages(pages: WikiPage[], query: string): string | null {
  const needle = normalize(query);
  const ranked = pages.map(page => {
    const title = normalize(page.title || '');
    const score = title === needle ? 3 : title.startsWith(needle) || needle.startsWith(title) ? 2 : title.includes(needle) || needle.includes(title) ? 1 : 0;
    return { score, url: page.thumbnail?.source || page.original?.source || '' };
  }).filter(item => item.url && item.score > 0).sort((a, b) => b.score - a.score);
  return ranked[0]?.url || null;
}

async function wikiTitleImage(host: string, title: string): Promise<string | null> {
  const url = `https://${host}/w/api.php?${new URLSearchParams({ action: 'query', titles: title, redirects: '1', prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '420', format: 'json', origin: '*' })}`;
  try {
    const payload = await fetchJson(url);
    return imageFromPages(Object.values(payload?.query?.pages || {}) as WikiPage[], title);
  } catch { return null; }
}

async function wikiSearchImage(host: string, query: string): Promise<string | null> {
  const url = `https://${host}/w/api.php?${new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: query, gsrnamespace: '0', gsrlimit: '3', prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '420', format: 'json', redirects: '1', origin: '*' })}`;
  try {
    const payload = await fetchJson(url);
    const exactName = query.match(/"([^"]+)"/)?.[1] || query.replace(/\s+(?:series|franchise|game|character).*$/i, '').replaceAll('"', '').trim();
    return imageFromPages(Object.values(payload?.query?.pages || {}) as WikiPage[], exactName);
  } catch { return null; }
}

async function verifiedWiki(host: string, title: string, context = ''): Promise<string | null> {
  return await wikiTitleImage(host, title) || await wikiSearchImage(host, context ? `"${title}" ${context}` : `"${title}"`);
}

async function contextualRussianWiki(card: CharacterCard, keywords: RegExp): Promise<{ found: boolean; imageUrl: string | null }> {
  const plainName = card.name.replace(/\s*\([^)]*\)\s*/gu, ' ').trim();
  const queries = [...new Set([plainName, card.name.trim(), card.enName?.trim()].filter((value): value is string => Boolean(value)))];
  const pagesByTitle = new Map<string, WikiPage>();
  for (const query of queries) {
    const exactParams = new URLSearchParams({ action: 'query', titles: query, redirects: '1', prop: 'pageimages|description|extracts', piprop: 'thumbnail', pithumbsize: '420', exintro: '1', exsentences: '2', explaintext: '1', format: 'json', origin: '*' });
    const searchParams = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: `"${query}"`, gsrnamespace: '0', gsrlimit: '5', redirects: '1', prop: 'pageimages|description|extracts', piprop: 'thumbnail', pithumbsize: '420', exintro: '1', exsentences: '2', explaintext: '1', format: 'json', origin: '*' });
    try {
      const exact = await fetchJson(`https://ru.wikipedia.org/w/api.php?${exactParams}`);
      for (const page of Object.values(exact?.query?.pages || {}) as WikiPage[]) if (page.title) pagesByTitle.set(page.title, page);
    } catch { /* Continue to the Russian-language search endpoint. */ }
    try {
      const search = await fetchJson(`https://ru.wikipedia.org/w/api.php?${searchParams}`);
      for (const page of Object.values(search?.query?.pages || {}) as WikiPage[]) if (page.title) pagesByTitle.set(page.title, page);
    } catch { /* A missing page is allowed to remain without an image. */ }
  }
  const acceptable = [...pagesByTitle.values()].filter(page => {
    const context = `${page.description || ''} ${page.extract || ''}`;
    const title = normalize(page.title || '');
    const relatedTitle = queries.some(query => {
      const queryTokens = query.split(/[\s()[\],.]+/u).map(normalize).filter(token => token.length >= 3);
      const normalizedQuery = normalize(query);
      return title === normalizedQuery || title.includes(normalizedQuery) || normalizedQuery.includes(title) && title.length >= 5
        || queryTokens.length >= 2 && queryTokens.filter(token => title.includes(token)).length >= 2;
    });
    return relatedTitle && keywords.test(context) && !nonCreatorKeywords.test(context);
  });
  for (const page of acceptable) {
    const image = page.thumbnail?.source || page.original?.source;
    const decodedImage = image ? decodeURIComponent(image) : '';
    const knownWrongNamesake = normalize(card.name) === normalize('Баста') && /busta[_\s-]?rhymes/i.test(decodedImage);
    if (image && !/krsto[_-]?papic/i.test(decodedImage) && !knownWrongNamesake && await verifyImage(image)) return { found: true, imageUrl: cleanFandomUrl(image) };
  }
  return { found: acceptable.length > 0, imageUrl: null };
}

async function hpApiPortrait(card: CharacterCard): Promise<string | null> {
  hpApiPromise ||= fetchJson('https://hp-api.onrender.com/api/characters').then((payload: unknown) => Array.isArray(payload) ? payload as HpApiCharacter[] : []).catch(() => []);
  const characters = await hpApiPromise;
  const requested = card.enName?.trim() || card.name;
  const aliases = [requested, ...(hpNameAliases[normalize(requested)] || [])].map(normalize);
  const character = characters.find(item => [item.name, ...(item.alternate_names || [])].some(name => aliases.includes(normalize(name || ''))));
  const image = character?.image && await verifyImage(character.image) ? character.image : null;
  if (image) return image;
  const actor = character?.actor?.trim() || hpCharacterActors[normalize(requested)];
  return actor ? await tvMazePersonPortrait(actor) || await wikidataExactPortrait(actor) : null;
}

async function tvMazePersonPortrait(name: string): Promise<string | null> {
  try {
    const results = await fetchJson(`https://api.tvmaze.com/search/people?q=${encodeURIComponent(name)}`) as Array<{ person?: { name?: string; image?: { original?: string; medium?: string } } }>;
    const exact = results.find(result => normalize(result.person?.name || '') === normalize(name));
    return await pickVerified([exact?.person?.image?.original, exact?.person?.image?.medium]);
  } catch { return null; }
}

async function wikidataExactPortrait(name: string): Promise<string | null> {
  try {
    const payload = await fetchJson(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ action: 'wbsearchentities', search: name, language: 'en', limit: '10', format: 'json', origin: '*' })}`);
    const entity = (payload?.search || []).find((item: { id?: string; label?: string }) => normalize(item.label || '') === normalize(name));
    if (!entity?.id) return null;
    const claims = await fetchJson(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ action: 'wbgetentities', ids: entity.id, props: 'claims', format: 'json', origin: '*' })}`);
    const filename = claims?.entities?.[entity.id]?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
    if (!filename) return null;
    const commons = await fetchJson(`https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ action: 'query', titles: `File:${filename}`, prop: 'imageinfo', iiprop: 'url', iiurlwidth: '420', format: 'json', origin: '*' })}`);
    const page = Object.values(commons?.query?.pages || {})[0] as { imageinfo?: Array<{ thumburl?: string; url?: string }> } | undefined;
    return pickVerified([page?.imageinfo?.[0]?.thumburl, page?.imageinfo?.[0]?.url]);
  } catch { return null; }
}

async function verifyImage(url: string): Promise<boolean> {
  if (url.startsWith('/portraits/')) {
    try {
      const decodedPath = decodeURIComponent(url.split(/[?#]/u, 1)[0] || '');
      const localFile = path.resolve(clientPublicDir, `.${decodedPath}`);
      const relativePath = path.relative(clientPublicDir, localFile);
      if (!relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath)) return false;
      return (await stat(localFile)).isFile();
    } catch { return false; }
  }
  const officialRickCharacterImage = /^https?:\/\/rickandmortyapi\.com\/api\/character\/avatar\/\d+\.jpe?g(?:[?#]|$)/i.test(url);
  if (!/^https?:\/\//i.test(url) || !officialRickCharacterImage && badImage.test(decodeURIComponent(url))) return false;
  try {
    let response = await fetchResponse(url, { method: 'HEAD', headers: { Accept: 'image/*,*/*;q=0.8' } }, 9000);
    if (![200, 206].includes(response.status) || !response.headers.get('content-type')?.toLowerCase().startsWith('image/')) {
      response = await fetchResponse(url, { headers: { Accept: 'image/*,*/*;q=0.8', Range: 'bytes=0-64' } }, 9000);
    }
    return [200, 206].includes(response.status) && Boolean(response.headers.get('content-type')?.toLowerCase().startsWith('image/'));
  } catch { return false; }
}

async function verifyDeezerImage(url: string): Promise<boolean> {
  if (/\/artist\/(?:\/|0{8,}\/)|cover_default|placeholder|silhouette|no[_-]?image|avatar/i.test(url)) return false;
  try {
    let response = await fetchResponse(url, { method: 'HEAD', headers: { Accept: 'image/*,*/*;q=0.8' } }, 9000);
    if (![200, 206].includes(response.status) || !response.headers.get('content-type')?.toLowerCase().startsWith('image/')) {
      response = await fetchResponse(url, { headers: { Accept: 'image/*,*/*;q=0.8', Range: 'bytes=0-64' } }, 9000);
    }
    return [200, 206].includes(response.status)
      && Boolean(response.headers.get('content-type')?.toLowerCase().startsWith('image/'))
      && !/\/artist\/(?:\/|0{8,}\/)|cover_default|placeholder|silhouette|no[_-]?image|avatar/i.test(response.url);
  } catch { return false; }
}

async function targetedDeezerPortrait(card: CharacterCard): Promise<string | null> {
  const names = [card.name, card.enName || ''];
  const normalized = names.map(normalize);
  const queries = [...new Set(names.flatMap((name, index) => [name, ...(deezerAliases[normalized[index] || ''] || [])]).filter(Boolean))];
  const aliases = new Set(queries.map(normalize));
  for (const alias of queries) {
    try {
      const payload = await fetchJson(`https://api.deezer.com/search/artist?${new URLSearchParams({ q: alias })}`);
      const artists = Array.isArray(payload?.data) ? payload.data as Array<{ name?: string; picture_xl?: string; picture_big?: string; picture?: string }> : [];
      const exact = artists.find(artist => aliases.has(normalize(artist.name || '')));
      for (const image of [exact?.picture_xl, exact?.picture_big, exact?.picture]) {
        if (image && await verifyDeezerImage(image)) return image;
      }
    } catch { /* A strict name match is required; keep trying declared aliases. */ }
  }
  return null;
}

async function youtubeAvatar(card: CharacterCard): Promise<string | null> {
  const handle = youtubeHandles[normalize(card.enName || '')] || youtubeHandles[normalize(card.name)];
  if (!handle) return null;
  try {
    const response = await fetchResponse(`https://www.youtube.com/@${encodeURIComponent(handle)}`, { headers: { Accept: 'text/html' } }, 12000);
    if (!response.ok) return null;
    const html = await response.text();
    const metas = [...html.matchAll(/<meta\b[^>]*>/giu)].map(match => match[0]);
    const tag = metas.find(meta => /property=["']og:image["']/iu.test(meta));
    const image = tag?.match(/content=["']([^"']+)["']/iu)?.[1]?.replaceAll('&amp;', '&');
    if (!image || !/^https:\/\/yt3\.googleusercontent\.com\//iu.test(image)
      || /default|blank|placeholder|no[_-]?image|avatar[_-]?default|anonymous/i.test(image)) return null;
    return await verifyImage(image) ? image : null;
  } catch { return null; }
}

async function jikanPortrait(card: CharacterCard): Promise<string | null> {
  const query = card.enName || card.name;
  try {
    const payload = await fetchJson(`https://api.jikan.moe/v4/characters?${new URLSearchParams({ q: query, limit: '10' })}`);
    const results = Array.isArray(payload?.data) ? payload.data as Array<{ name?: string; name_kanji?: string; images?: { webp?: { image_url?: string; large_image_url?: string }; jpg?: { image_url?: string; large_image_url?: string } } }> : [];
    const aliases = new Set([normalize(card.name), normalize(card.enName || ''), normalize('Soichiro Yagami'), normalize('Souichirou Yagami')]);
    const exact = results.find(item => aliases.has(normalize(item.name || '')));
    return pickVerified([exact?.images?.webp?.large_image_url, exact?.images?.webp?.image_url, exact?.images?.jpg?.large_image_url, exact?.images?.jpg?.image_url]);
  } catch { return null; }
}

async function pickVerified(candidates: Array<string | null | undefined>): Promise<string | null> {
  for (const candidate of candidates) if (candidate && await verifyImage(candidate)) return cleanFandomUrl(candidate);
  return null;
}

function cleanFandomUrl(url: string): string {
  try {
    return new URL(url).toString();
  } catch { return url; }
}

async function wikipedia(card: CharacterCard, theme: string): Promise<string | null> {
  const english = card.enName?.trim();
  const russian = card.name.trim().replace(/\s*\([^)]*\)\s*/gu, ' ').trim();
  return await pickVerified([
    english ? await verifiedWiki('en.wikipedia.org', english, theme) : null,
    english ? await wikiSearchImage('en.wikipedia.org', `"${english}" ${theme}`) : null,
    await verifiedWiki('ru.wikipedia.org', russian, theme)
  ]);
}

async function rickAndMorty(card: CharacterCard): Promise<string | null> {
  const requested = card.enName?.trim() || card.name;
  const variants = [...new Set([requested, ...(rickNameAliases[normalize(requested)] || [])])];
  for (const query of variants) {
    try {
      const payload = await fetchJson(`https://rickandmortyapi.com/api/character/?name=${encodeURIComponent(query)}`);
      const results = Array.isArray(payload?.results) ? payload.results as Array<{ name: string; image: string }> : [];
      const exact = results.find(item => normalize(item.name) === normalize(query));
      const image = await pickVerified([exact?.image]);
      if (image) return image;
    } catch { /* A no-result response falls through to the franchise wiki. */ }
  }
  for (const query of variants) {
    const image = await jinaFandomPortrait('rickandmorty', query);
    if (image) return image;
  }
  return null;
}

async function jinaFandomPortrait(wiki: 'rickandmorty', characterName: string): Promise<string | null> {
  const title = encodeURIComponent(characterName.replace(/\s+/gu, '_'));
  try {
    const response = await fetchResponse(`https://r.jina.ai/https://${wiki}.fandom.com/wiki/${title}`, { headers: { Accept: 'text/plain' } }, 22000);
    if (!response.ok) return null;
    const markdown = await response.text();
    const target = normalize(characterName);
    const pattern = /!\[([^\]]*)\]\((https:\/\/static\.wikia\.nocookie\.net\/rickandmorty\/images\/[^\s)<>]+)\)/giu;
    for (const match of markdown.matchAll(pattern)) {
      const alt = match[1] || '';
      const image = (match[2] || '').replace(/[.,;]+$/u, '');
      const source = new URL(image);
      const filePath = decodeURIComponent(source.pathname).split('/revision/')[0] || source.pathname;
      const filename = normalize(filePath.slice(filePath.lastIndexOf('/') + 1));
      const altName = normalize(alt.replace(/^image\s*\d*\s*:?/iu, ''));
      if (target.length < 4 || !filename.includes(target) && !altName.includes(target) || badImage.test(`${alt} ${image}`)) continue;
      const proxy = new URL('https://images.weserv.nl/');
      proxy.searchParams.set('url', `${source.hostname}${source.pathname.split('/revision/')[0]}`);
      proxy.searchParams.set('w', '420');
      proxy.searchParams.set('output', 'webp');
      if (await verifyImage(proxy.toString())) return proxy.toString();
    }
  } catch { /* Keep the card text-only when no exact franchise image is verified. */ }
  return null;
}

async function waitForAniListSlot(): Promise<void> {
  let release!: () => void;
  const previous = aniListGate;
  aniListGate = new Promise<void>(resolve => { release = resolve; });
  await previous;
  await sleep(Math.max(0, 1000 - (Date.now() - aniListLastRequestAt)));
  aniListLastRequestAt = Date.now();
  release();
}

async function aniList(card: CharacterCard): Promise<string | null> {
  const requested = card.enName?.trim() || card.name;
  const searches = [...new Set([...(aniListNameAliases[normalize(requested)] || []), ...(aniListNameAliases[normalize(card.name)] || []), requested])];
  const query = 'query ($search: String) { Character(search: $search) { name { full alternative } image { large } } }';
  for (const search of searches) {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await waitForAniListSlot();
        const payload = await fetchJson('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables: { search } }) });
        const character = payload?.data?.Character;
        const names = [character?.name?.full, ...(character?.name?.alternative || [])].filter(Boolean).map(normalize);
        if (names.includes(normalize(search))) {
          const image = await pickVerified([character?.image?.large]);
          if (image) return image;
        }
        break;
      } catch (error) {
        const status = error instanceof Error ? Number(error.message.match(/HTTP (\d+)/)?.[1]) : 0;
        if (status !== 429 || attempt === 4) break;
        await sleep(1500 * 2 ** attempt);
      }
    }
  }
  return null;
}

async function deezer(card: CharacterCard): Promise<string | null> {
  const queries = [...new Set([card.enName, card.name].filter((value): value is string => Boolean(value)))];
  for (const query of queries) {
    try {
      const payload = await fetchJson(`https://api.deezer.com/search/artist?${new URLSearchParams({ q: query })}`);
      const results = Array.isArray(payload?.data) ? payload.data as Array<{ name: string; picture_big?: string; picture_xl?: string; picture?: string }> : [];
      const target = normalize(query);
      const matching = results.map(item => ({ item, score: normalize(item.name) === target ? 3 : normalize(item.name).includes(target) || target.includes(normalize(item.name)) ? 1 : 0 })).sort((a, b) => b.score - a.score);
      const top = matching[0];
      if (!top?.score) continue;
      const image = [top.item.picture_xl, top.item.picture_big, top.item.picture].find(value => value && !/000000-80-0-0\.jpg|cover_default|placeholder|silhouette/i.test(value));
      if (image) return pickVerified([image]);
    } catch { /* Try the next source. */ }
  }
  return null;
}

async function deezerRussianRap(card: CharacterCard): Promise<string | null> {
  const blockedNames = new Set(['face', 'платина', 'platina', 'basta', 'гуф', 'guf', 'славакпсс', 'slavakpss', 'элджей', 'eldzhey', 'скриптонит', 'scriptonite', 'markul']);
  if ([card.name, card.enName || ''].some(name => blockedNames.has(normalize(name)))) return null;
  const queries = [...new Set([card.enName?.trim(), card.name.trim()].filter((value): value is string => Boolean(value)))];
  for (const query of queries) {
    try {
      const payload = await fetchJson(`https://api.deezer.com/search/artist?${new URLSearchParams({ q: query })}`);
      const results = Array.isArray(payload?.data) ? payload.data as Array<{ name: string; nb_fan?: number; picture_big?: string; picture_xl?: string; picture?: string }> : [];
      const exact = results.find(item => normalize(item.name) === normalize(query) && Number(item.nb_fan) >= 5000);
      const image = [exact?.picture_xl, exact?.picture_big, exact?.picture].find(value => value && !/000000-80-0-0\.jpg|cover_default|placeholder|silhouette|no[_-]?image|avatar|anonymous/i.test(value));
      if (image) return await pickVerified([image]);
    } catch { /* Leave this name unset if the exact popular artist cannot be verified. */ }
  }
  return null;
}

async function wikidata(card: CharacterCard): Promise<string | null> {
  const search = card.enName || card.name;
  try {
    const payload = await fetchJson(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ action: 'wbsearchentities', search, language: 'en', limit: '10', format: 'json', origin: '*' })}`);
    const entities = (payload?.search || []) as Array<{ id?: string; label?: string }>;
    const exact = entities.filter(entity => normalize(entity.label || '') === normalize(search));
    const candidates = [...exact, ...entities.filter(entity => !exact.includes(entity))];
    for (const entity of candidates) {
      if (!entity.id) continue;
      const claims = await fetchJson(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ action: 'wbgetentities', ids: entity.id, props: 'claims', format: 'json', origin: '*' })}`);
      const filename = claims?.entities?.[entity.id]?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
      if (!filename) continue;
      const commons = await fetchJson(`https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ action: 'query', titles: `File:${filename}`, prop: 'imageinfo', iiprop: 'url', iiurlwidth: '420', format: 'json', origin: '*' })}`);
      const page = Object.values(commons?.query?.pages || {})[0] as { imageinfo?: Array<{ thumburl?: string; url?: string }> } | undefined;
      const image = await pickVerified([page?.imageinfo?.[0]?.thumburl, page?.imageinfo?.[0]?.url]);
      if (image) return image;
    }
    return null;
  } catch { return null; }
}

async function tvMazePortrait(card: CharacterCard, containerId: string): Promise<string | null> {
  const query = ({ 'game-of-thrones': 'Game of Thrones', 'the-boys': 'The Boys', 'breaking-bad': 'Breaking Bad', dexter: 'Dexter' } as Record<string, string>)[containerId];
  if (!query) return null;
  try {
    let castPromise = tvMazeCastCache.get(containerId);
    if (!castPromise) {
      castPromise = (async () => {
        const shows = await fetchJson(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(query)}`);
        const selected = (shows as Array<{ show: { id: number; name: string } }>).find(item => normalize(item.show.name) === normalize(query)) || shows?.[0];
        if (!selected?.show?.id) return [];
        return fetchJson(`https://api.tvmaze.com/shows/${selected.show.id}/cast`);
      })();
      tvMazeCastCache.set(containerId, castPromise);
    }
    const cast = await castPromise;
    const target = normalize(card.enName || card.name);
    const best = cast.map(item => ({ item, name: normalize(item.character?.name || '') })).filter(item => item.name && (item.name === target || item.name.includes(target) || target.includes(item.name))).sort((a, b) => Math.abs(a.name.length - target.length) - Math.abs(b.name.length - target.length))[0];
    const fromCast = await pickVerified([best?.item.person?.image?.original, best?.item.person?.image?.medium]);
    if (fromCast) return fromCast;
    const actorName = tvMazeActorFallbacks[containerId]?.[card.enName || card.name];
    if (!actorName) return null;
    const people = await fetchJson(`https://api.tvmaze.com/search/people?q=${encodeURIComponent(actorName)}`) as Array<{ person: { name: string; image?: { original?: string; medium?: string } } }>;
    const actor = people.find(item => normalize(item.person?.name || '') === normalize(actorName));
    return pickVerified([actor?.person?.image?.original, actor?.person?.image?.medium]);
  } catch { return null; }
}

async function portrayalPortrait(card: CharacterCard, containerId: string): Promise<string | null> {
  const actor = portrayalActors[containerId]?.[card.enName || card.name];
  if (!actor) return null;
  const people = await fetchJson(`https://api.tvmaze.com/search/people?q=${encodeURIComponent(actor)}`).catch(() => []) as Array<{ person: { name: string; image?: { original?: string; medium?: string } } }>;
  const result = people.find(item => normalize(item.person?.name || '') === normalize(actor));
  return await pickVerified([result?.person?.image?.original, result?.person?.image?.medium])
    || await wikipedia({ ...card, name: actor, enName: actor }, actor)
    || await wikidata({ ...card, name: actor, enName: actor });
}

async function fandom(card: CharacterCard, containerId: string, theme: string): Promise<string | null> {
  const wiki = fandomWikis[containerId];
  if (!wiki) return null;
  const query = card.enName || card.name;
  const result = await wikiSearchImage(`${wiki}.fandom.com`, query);
  if (result) return pickVerified([result]);
  return null;
}

async function authenticGamePortrait(card: CharacterCard, containerId: 'rdr2' | 'cyberpunk-2077'): Promise<string | null> {
  const wiki = containerId === 'rdr2' ? 'reddead' : 'cyberpunk';
  const mediaPath = containerId === 'rdr2' ? 'reddeadredemption' : 'cyberpunk';
  const characterName = (card.enName || card.name).trim();
  const title = encodeURIComponent(characterName.replace(/\s+/gu, '_'));
  try {
    const response = await fetchResponse(`https://r.jina.ai/https://${wiki}.fandom.com/wiki/${title}`, { headers: { Accept: 'text/plain' } }, 26000);
    if (!response.ok) return null;
    const markdown = await response.text();
    const target = normalize(characterName);
    const badGameArt = /grave|choice|gameplay|guide|bio|book|horse|map|logo|cover|wallpaper|screenshot|concept|promo|poster|keyart|render/i;
    const imagePattern = /!\[([^\]]*)\]\((https:\/\/static\.wikia\.nocookie\.net\/(?:reddeadredemption|cyberpunk)\/images\/[^\s)<>]+)\)/giu;
    const candidates = [...markdown.matchAll(imagePattern)]
      .map(match => ({ alt: match[1] || '', url: (match[2] || '').replace(/[.,;]+$/u, '') }))
      .filter(({ alt, url }) => {
        try {
          const parsed = new URL(url);
          const path = decodeURIComponent(parsed.pathname);
          const filePath = path.split('/revision/')[0] || path;
          const filename = normalize(filePath.slice(filePath.lastIndexOf('/') + 1));
          return path.toLocaleLowerCase('en-US').includes(`/${mediaPath}/images/`) && target.length >= 6 && filename.includes(target) && !badImage.test(path) && !badGameArt.test(`${alt} ${path}`);
        } catch { return false; }
      });
    for (const { url: image } of candidates) {
      const proxy = new URL('https://images.weserv.nl/');
      const source = new URL(image);
      proxy.searchParams.set('url', `${source.hostname}${source.pathname.split('/revision/')[0]}`);
      proxy.searchParams.set('w', '420');
      proxy.searchParams.set('output', 'webp');
      const verified = await verifyImage(proxy.toString());
      if (verified) return proxy.toString();
    }
  } catch { /* If the franchise wiki cannot verify a matching game image, leave the card text-only. */ }
  return null;
}

async function commonsSearch(card: CharacterCard): Promise<string | null> {
  const query = `File:${card.name}`;
  try {
    const payload = await fetchJson(`https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: query, gsrnamespace: '6', gsrlimit: '5', prop: 'imageinfo', iiprop: 'url', iiurlwidth: '420', format: 'json', origin: '*' })}`);
    const pages = Object.values(payload?.query?.pages || {}) as Array<{ title?: string; imageinfo?: Array<{ thumburl?: string; url?: string }> }>;
    const target = normalize(card.name);
    const match = pages.find(page => normalize(page.title || '').includes(target));
    return pickVerified([match?.imageinfo?.[0]?.thumburl, match?.imageinfo?.[0]?.url]);
  } catch { return null; }
}

async function resolve(item: QueueItem): Promise<string | null> {
  const { id, card, theme } = item;
  if (id === 'rdr2' || id === 'cyberpunk-2077') return authenticGamePortrait(card, id);
  if (id === 'harry-potter') return hpApiPortrait(card);
  if (id === 'rick-and-morty') return rickAndMorty(card);
  if (id === 'death-note' || id === 'naruto') {
    const primary = await aniList(card);
    if (primary) return primary;
    if (id === 'death-note') {
      const jikan = await jikanPortrait(card);
      if (jikan) return jikan;
    }
    const wiki = id === 'death-note' ? 'deathnote' : 'naruto';
    return pickVerified([await wikiSearchImage(`${wiki}.fandom.com`, card.enName || card.name)]);
  }
  if (id === 'ru-bloggers') {
    return (await contextualRussianWiki(card, creatorKeywords)).imageUrl || await youtubeAvatar(card);
  }
  if (id === 'ru-rap') {
    const russianArticle = await contextualRussianWiki(card, musicianKeywords);
    return russianArticle.imageUrl || await targetedDeezerPortrait(card) || (russianArticle.found ? null : await deezerRussianRap(card));
  }
  if (id === 'us-rap' || id === 'all-musicians') return await deezer(card) || await wikipedia(card, theme);
  if (fandomWikis[id]) return await fandom(card, id, theme) || await tvMazePortrait(card, id) || await wikipedia(card, theme) || await wikidata(card) || await portrayalPortrait(card, id);
  if (id === 'world-leaders' || id === 'global-bloggers') {
    const english = card.enName || card.name;
    return await pickVerified([await verifiedWiki('en.wikipedia.org', english), await wikiSearchImage('en.wikipedia.org', english)])
      || await pickVerified([await verifiedWiki('ru.wikipedia.org', card.name)]) || await wikidata(card);
  }
  return await wikipedia(card, theme);
}

async function main(): Promise<void> {
  const catalog = await readCatalog();
  const manual = await readManualPortraits();
  await readLegacy(catalog, manual);
  const queue: QueueItem[] = presetDecks.flatMap(deck => deck.cards.map(card => ({ id: deck.id, category: deck.category || '', theme: deck.theme, card, kind: 'preset' as const })));
  for (const pool of cardPools) {
    if (excludedPools.has(pool.id)) continue;
    for (const card of await pool.getCards()) queue.push({ id: pool.id, category: pool.category, theme: pool.name, card, kind: 'pool' });
  }
  const scopedQueue = onlyIds ? queue.filter(item => onlyIds.has(item.id)) : queue;
  if (onlyIds) {
    for (const id of onlyIds) if (!presetDecks.some(deck => deck.id === id) && !cardPools.some(pool => pool.id === id)) throw new Error(`Неизвестный набор: ${id}`);
  }
  if (force) {
    if (onlyIds) {
      for (const key of Object.keys(catalog)) if (!manual[key] && [...onlyIds].some(id => key.startsWith(`${id}::`))) delete catalog[key];
    } else for (const item of scopedQueue) {
      const key = keyFor(item.id, item.card.name);
      if (!manual[key]) delete catalog[key];
    }
  }
  const missing = scopedQueue.filter(item => {
    const sharedMusician = item.id === 'all-musicians' && item.card.tags.some(tag => tag === 'Американский рэп' || tag === 'Русский рэп');
    const key = keyFor(item.id, item.card.name);
    return !sharedMusician && !manual[key] && (force || !catalog[key]);
  });
  const usedByContainer = new Map<string, Set<string>>();
  for (const item of scopedQueue) {
    const key = keyFor(item.id, item.card.name);
    const url = catalog[key];
    if (url && !manual[key]) {
      const used = usedByContainer.get(item.id) || new Set<string>();
      if (used.has(url)) {
        delete catalog[key];
        continue;
      }
      used.add(url);
      usedByContainer.set(item.id, used);
    }
  }
  let cursor = 0;
  let completed = 0;
  const workers = Array.from({ length: 2 }, async () => {
    while (cursor < missing.length) {
      const item = missing[cursor++];
      if (!item) return;
      let url: string | null = null;
      try { url = await resolve(item); } catch { url = null; }
      const used = usedByContainer.get(item.id) || new Set<string>();
      if (url && used.has(url) && item.id === 'ru-rap') {
        try {
          const deezerImage = await targetedDeezerPortrait(item.card);
          if (deezerImage && !used.has(deezerImage)) url = deezerImage;
        } catch { /* Keep duplicate prevention if Deezer cannot supply a unique exact match. */ }
      }
      if (url && !used.has(url)) {
        catalog[keyFor(item.id, item.card.name)] = url;
        used.add(url);
        usedByContainer.set(item.id, used);
      }
      completed++;
      if (completed % 20 === 0 || completed === missing.length) console.log(`Проверено карточек: ${completed}/${missing.length}`);
      await sleep(120);
    }
  });
  await Promise.all(workers);

  // Reuse artist portraits across the genre pools without writing duplicate all-musicians entries.
  for (const item of scopedQueue.filter(entry => entry.id === 'all-musicians')) {
    const childPool = item.card.tags.some(tag => tag === 'Американский рэп') ? 'us-rap' : item.card.tags.some(tag => tag === 'Русский рэп') ? 'ru-rap' : null;
    const allKey = keyFor('all-musicians', item.card.name);
    const childKey = childPool ? keyFor(childPool, item.card.name) : '';
    if (childPool && catalog[childKey] && !manual[allKey]) delete catalog[allKey];
    if (childPool && !catalog[childKey] && catalog[allKey] && !manual[childKey]) {
      catalog[childKey] = catalog[allKey]!;
      if (!manual[allKey]) delete catalog[allKey];
    }
  }

  await writeFile(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  const summary = scopedQueue.reduce<Record<string, { total: number; matched: number }>>((result, item) => {
    result[item.id] ||= { total: 0, matched: 0 };
    result[item.id]!.total++;
    if (catalog[keyFor(item.id, item.card.name)] || item.id === 'all-musicians' && (catalog[keyFor('us-rap', item.card.name)] || catalog[keyFor('ru-rap', item.card.name)])) result[item.id]!.matched++;
    return result;
  }, {});
  console.log('\nПокрытие каталога портретами:');
  for (const [id, counts] of Object.entries(summary)) console.log(`${id}: ${counts.matched}/${counts.total} (${Math.round(counts.matched / counts.total * 100)}%)`);
  console.log(`Всего: ${Object.values(summary).reduce((sum, item) => sum + item.matched, 0)}/${scopedQueue.length}`);
}

await main();
