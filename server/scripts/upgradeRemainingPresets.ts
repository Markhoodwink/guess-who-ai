/**
 * upgradeRemainingPresets.ts
 *
 * Скачивает in-character портреты для оставшихся пресетных колод:
 *   marvel, the-boys, breaking-bad (доделка), dexter (доделка),
 *   cyberpunk-2077 (доделка), rdr2, death-note (1 недостающая карточка).
 *
 * Основан на проверенном pipeline из upgradeInCharacterPresets.ts.
 * Запуск: npx tsx server/scripts/upgradeRemainingPresets.ts
 */

import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { presetDecks } from '../src/data/presetDecks.js';

type Catalog = Record<string, string>;
type WikiPage = { title?: string; thumbnail?: { source?: string } };
type TvMazeCastEntry = {
  character?: {
    name?: string;
    image?: { original?: string | null; medium?: string | null } | null;
  };
};

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const execFileAsync = promisify(execFile);
const repoDir = path.resolve(scriptDir, '../..');
const catalogPath = path.join(repoDir, 'server/src/data/catalogPortraits.json');
const outputDir = path.join(repoDir, 'client/public/portraits/presets');
const outputUrlPrefix = '/portraits/presets';

// Нормализация имён для ключей каталога (совпадает с portraitService.ts)
const normalize = (value: string) =>
  value.normalize('NFKC').trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е').replace(/[^\p{L}\p{N}]+/gu, '');

// ASCII slug для имён файлов
const safeSlug = (value: string) =>
  value.normalize('NFKD').replace(/[\u0300-\u036f]/gu, '').toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '') || 'character';

// Файлы с этими словами в имени — не портреты
const blockedFile = /(?:logo|icon|flag|map|symbol|stub|placeholder|wiki-wordmark|collage|poster)/iu;

// ─── HTTP-утилиты (тот же проверенный pipeline) ─────────────────────────────

async function json(url: string): Promise<unknown> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(12_000),
        headers: { Accept: 'application/json', 'User-Agent': 'GuessWhoGame/1.0' },
      });
      if (response.status !== 200 || !response.headers.get('content-type')?.toLowerCase().includes('json'))
        throw new Error(`Ошибка API ${new URL(url).hostname}: HTTP ${response.status}`);
      return response.json();
    } catch (error) { lastError = error; }
  }
  // Запасной вариант через curl (для Windows/proxy)
  try {
    const { stdout } = await execFileAsync(
      process.platform === 'win32' ? 'curl.exe' : 'curl',
      ['-fsSL', '--max-time', '20', '-H', 'Accept: application/json', '-H', 'User-Agent: GuessWhoGame/1.0', url],
      { maxBuffer: 8 * 1024 * 1024 },
    );
    return JSON.parse(stdout);
  } catch {
    throw lastError instanceof Error ? lastError : new Error(`Ошибка API ${new URL(url).hostname}`);
  }
}

function thumbnailFromPages(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const pages = (data as { query?: { pages?: Record<string, WikiPage> } }).query?.pages ?? {};
  for (const page of Object.values(pages)) {
    const source = page.thumbnail?.source;
    if (!source || blockedFile.test(decodeURIComponent(new URL(source).pathname))) continue;
    return source;
  }
  return null;
}

/** Получить изображение со страницы Fandom Wiki по точному заголовку страницы или поиску */
async function fandomCharacterImage(wikiSlug: string, title: string): Promise<string | null> {
  const base = `https://${wikiSlug}.fandom.com/api.php`;
  const exact = new URLSearchParams({
    action: 'query', prop: 'pageimages', piprop: 'thumbnail',
    pithumbsize: '500', pilicense: 'any', redirects: '1', format: 'json', titles: title,
  });
  const direct = thumbnailFromPages(await json(`${base}?${exact}`));
  if (direct) return direct;
  // Поиск по запросу
  const search = new URLSearchParams({
    action: 'query', generator: 'search', gsrsearch: title, gsrnamespace: '0',
    gsrlimit: '5', prop: 'pageimages', piprop: 'thumbnail',
    pithumbsize: '500', pilicense: 'any', redirects: '1', format: 'json',
  });
  return thumbnailFromPages(await json(`${base}?${search}`));
}

/** Пробуем ряд альтернативных заголовков страниц Fandom */
async function fandomCharacterImageAny(wikiSlug: string, titles: string[]): Promise<string | null> {
  for (const title of titles) {
    const result = await fandomCharacterImage(wikiSlug, title).catch(() => null);
    if (result) return result;
  }
  return null;
}

/** Получить thumbnail через MCU-вики (marvelcinematicuniverse.fandom.com) */
async function mcuImage(title: string): Promise<string | null> {
  return fandomCharacterImageAny('marvelcinematicuniverse', [title]);
}

/** Запасной вариант — marvel.fandom.com */
async function marvelFandomImage(title: string): Promise<string | null> {
  return fandomCharacterImageAny('marvel', [title]);
}

// ─── Загрузка и конвертация изображений ─────────────────────────────────────

function jpegWidth(data: Buffer): number | null {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < data.length) {
    if (data[offset] !== 0xff) { offset += 1; continue; }
    const marker = data[offset + 1]!;
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
    const length = data.readUInt16BE(offset + 2);
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) return data.readUInt16BE(offset + 7);
    if (length < 2) return null;
    offset += length + 2;
  }
  return null;
}

function isValidImage(data: Buffer): boolean {
  if (data.byteLength <= 2048) return false;
  // JPEG
  if (data[0] === 0xff && data[1] === 0xd8) return true;
  // PNG
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return true;
  // WebP
  if (data[0] === 0x52 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x46 &&
      data[8] === 0x57 && data[9] === 0x45 && data[10] === 0x42 && data[11] === 0x50) return true;
  return false;
}

async function download(url: string): Promise<{ data: Buffer; contentType: string }> {
  const response = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(15_000),
    headers: { Accept: 'image/*', 'User-Agent': 'GuessWhoGame/1.0' },
  });
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (response.status !== 200 || !contentType.startsWith('image/'))
    throw new Error(`Изображение недоступно: HTTP ${response.status}, ${contentType || 'без Content-Type'}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (!isValidImage(data)) throw new Error(`Недопустимое изображение: ${data.byteLength} байт, тип ${contentType}`);
  return { data, contentType };
}

async function downloadJpeg(sourceUrl: string): Promise<Buffer> {
  const source = new URL(sourceUrl);
  const resized = `https://images.weserv.nl/?url=${encodeURIComponent(`${source.host}${source.pathname}${source.search}`)}&w=500&fit=inside&output=jpg&q=82`;
  let direct: { data: Buffer; contentType: string } | undefined;
  try { direct = await download(sourceUrl); } catch { /* ниже — прокси */ }
  const directWidth = direct ? jpegWidth(direct.data) : null;
  if (direct && direct.contentType.includes('jpeg') && directWidth !== null && directWidth <= 500) return direct.data;
  const transformed = await download(resized);
  const width = jpegWidth(transformed.data);
  if (width === null || width > 500) throw new Error(`Прокси не уменьшил до 500px: ${width ?? 'размер не определён'}`);
  return transformed.data;
}

// ─── Определения задач ───────────────────────────────────────────────────────

type Task = {
  deckId: string;
  name: string;        // русское имя
  enName: string;      // английское имя
  sourceUrl: string;
  outputUrl: string;
  outputPath: string;
};

/** Уже есть проверенный локальный файл? */
async function hasValidLocal(filePath: string): Promise<boolean> {
  try {
    const data = await readFile(filePath);
    return isValidImage(data) && data.byteLength > 2048;
  } catch { return false; }
}

// ─── Источники для каждой колоды ─────────────────────────────────────────────

/** Marvel: MCU fandom → marvel.fandom fallback */
const marvelTitles: Record<string, string[]> = {
  'Tony Stark':          ['Iron Man', 'Tony Stark'],
  'Steve Rogers':        ['Captain America', 'Steve Rogers'],
  'Thor':                ['Thor Odinson', 'Thor'],
  'Natasha Romanoff':    ['Black Widow', 'Natasha Romanoff'],
  'Bruce Banner':        ['Hulk', 'Bruce Banner'],
  'Clint Barton':        ['Hawkeye', 'Clint Barton'],
  'Peter Parker':        ['Spider-Man', 'Peter Parker (Earth-19999)'],
  'Doctor Strange':      ['Doctor Strange', 'Stephen Strange'],
  "T'Challa":            ['Black Panther', "T'Challa"],
  'Carol Danvers':       ['Captain Marvel', 'Carol Danvers'],
  'Loki':                ['Loki Laufeyson', 'Loki'],
  'Sam Wilson':          ['Sam Wilson', 'Falcon'],
  'Scott Lang':          ['Ant-Man', 'Scott Lang'],
  'Wanda Maximoff':      ['Wanda Maximoff', 'Scarlet Witch'],
  'Nick Fury':           ['Nick Fury'],
  'Thanos':              ['Thanos'],
};

/** The Boys: TVMaze character.image → the-boys.fandom fallback */
const theBoysFandom: Record<string, string[]> = {
  'Homelander':       ['Homelander'],
  'Billy Butcher':    ['Billy Butcher'],
  'Hughie Campbell':  ['Hughie Campbell'],
  'Starlight':        ['Starlight (Annie January)', 'Starlight'],
  'Soldier Boy':      ['Soldier Boy'],
  "Mother's Milk":    ["Mother's Milk"],
  'Frenchie':         ['Frenchie'],
  'Kimiko Miyashiro': ['Kimiko', 'Kimiko Miyashiro'],
  'A-Train':          ['A-Train'],
  'The Deep':         ['The Deep'],
  'Black Noir':       ['Black Noir'],
  'Queen Maeve':      ['Queen Maeve'],
  'Stormfront':       ['Stormfront'],
  'Victoria Neuman':  ['Victoria Neuman'],
  'Stan Edgar':       ['Stan Edgar'],
  'Ashley Barrett':   ['Ashley Barrett'],
};

/** Breaking Bad: TVMaze → breakingbad.fandom fallback */
const breakingBadFandom: Record<string, string[]> = {
  'Walter White':          ['Walter White'],
  'Jesse Pinkman':         ['Jesse Pinkman'],
  'Saul Goodman':          ['Saul Goodman'],
  'Gus Fring':             ['Gustavo Fring', 'Gus Fring'],
  'Mike Ehrmantraut':      ['Mike Ehrmantraut'],
  'Hank Schrader':         ['Hank Schrader'],
  'Skyler White':          ['Skyler White'],
  'Walter White Jr.':      ['Walter White Jr.', 'Flynn White'],
  'Marie Schrader':        ['Marie Schrader'],
  'Hector Salamanca':      ['Hector Salamanca'],
  'Tuco Salamanca':        ['Tuco Salamanca'],
  'Todd Alquist':          ['Todd Alquist'],
  'Jane Margolis':         ['Jane Margolis'],
  'Lydia Rodarte-Quayle':  ['Lydia Rodarte-Quayle', 'Lydia'],
  'Gale Boetticher':       ['Gale Boetticher'],
  'Steven Gomez':          ['Steven Gomez', 'Gomez'],
};

/** Dexter: TVMaze → dexter.fandom fallback */
const dexterFandom: Record<string, string[]> = {
  'Dexter Morgan':   ['Dexter Morgan', 'Dexter'],
  'Debra Morgan':    ['Debra Morgan', 'Debra'],
  'Harry Morgan':    ['Harry Morgan'],
  'Rita Bennett':    ['Rita Bennett', 'Rita'],
  'Angel Batista':   ['Angel Batista', 'Angel'],
  'Vince Masuka':    ['Vince Masuka', 'Masuka'],
  'Maria LaGuerta':  ['Maria LaGuerta', 'LaGuerta'],
  'James Doakes':    ['James Doakes', 'Doakes'],
  'Joey Quinn':      ['Joey Quinn', 'Quinn'],
  'Brian Moser':     ['Brian Moser', 'Rudy Cooper', 'Ice Truck Killer'],
  'Arthur Mitchell': ['Arthur Mitchell', 'Trinity Killer'],
  'Lila West':       ['Lila West', 'Lila Tournay'],
  'Miguel Prado':    ['Miguel Prado'],
  'Hannah McKay':    ['Hannah McKay'],
  'Harrison Morgan': ['Harrison Morgan'],
  'Frank Lundy':     ['Frank Lundy'],
};

/** Cyberpunk 2077 — все со страниц cyberpunk.fandom */
const cyberpunkFandom: Record<string, string[]> = {
  'V':                ['V (Cyberpunk 2077)', 'V (character)'],
  'Johnny Silverhand':['Johnny Silverhand'],
  'Jackie Welles':    ['Jackie Welles'],
  'Judy Alvarez':     ['Judy Alvarez'],
  'Panam Palmer':     ['Panam Palmer'],
  'Goro Takemura':    ['Goro Takemura'],
  'Adam Smasher':     ['Adam Smasher'],
  'Rogue Amendiares': ['Rogue Amendiares', 'Rogue'],
  'River Ward':       ['River Ward'],
  'Kerry Eurodyne':   ['Kerry Eurodyne'],
  'Saburo Arasaka':   ['Saburo Arasaka'],
  'Hanako Arasaka':   ['Hanako Arasaka'],
  'Solomon Reed':     ['Solomon Reed'],
  'Song So Mi':       ['Songbird', 'Song So Mi'],
  'Meredith Stout':   ['Meredith Stout'],
  'Viktor Vektor':    ['Viktor Vektor'],
};

/** RDR2 — все со страниц reddead.fandom */
const rdr2Fandom: Record<string, string[]> = {
  'Arthur Morgan':       ['Arthur Morgan'],
  'Dutch van der Linde': ['Dutch van der Linde', 'Dutch'],
  'John Marston':        ['John Marston'],
  'Micah Bell':          ['Micah Bell', 'Micah Bell III'],
  'Sadie Adler':         ['Sadie Adler'],
  'Charles Smith':       ['Charles Smith'],
  'Hosea Matthews':      ['Hosea Matthews'],
  'Javier Escuella':     ['Javier Escuella'],
  'Bill Williamson':     ['Bill Williamson'],
  'Abigail Roberts':     ['Abigail Roberts', 'Abigail Marston'],
  'Uncle':               ['Uncle (Red Dead Redemption)', 'Uncle'],
  'Lenny Summers':       ['Lenny Summers'],
  'Sean MacGuire':       ['Sean MacGuire'],
  'Leopold Strauss':     ['Leopold Strauss'],
  'Andrew Milton':       ['Andrew Milton'],
  'Leviticus Cornwall':  ['Leviticus Cornwall'],
};

// ─── Главная функция ──────────────────────────────────────────────────────────

async function fetchTvMazeCast(showName: string): Promise<Map<string, TvMazeCastEntry>> {
  const searchUrl = `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(showName)}&embed=cast`;
  let show: { _embedded?: { cast?: TvMazeCastEntry[] } } | null = null;
  try {
    show = await json(searchUrl) as typeof show;
  } catch {
    // Запасной вариант
    try {
      const results = await json(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(showName)}`) as Array<{ show: { id: number } }>;
      if (results[0]?.show?.id) {
        const cast = await json(`https://api.tvmaze.com/shows/${results[0].show.id}/cast`) as TvMazeCastEntry[];
        const map = new Map<string, TvMazeCastEntry>();
        for (const entry of cast) {
          if (entry.character?.name) {
            map.set(entry.character.name.toLowerCase(), entry);
            map.set(normalize(entry.character.name), entry);
          }
        }
        return map;
      }
    } catch { /* ignore */ }
    return new Map();
  }
  const castList = show?._embedded?.cast ?? [];
  const map = new Map<string, TvMazeCastEntry>();
  for (const entry of castList) {
    if (entry.character?.name) {
      map.set(entry.character.name.toLowerCase(), entry);
      map.set(normalize(entry.character.name), entry);
    }
  }
  return map;
}

function tvMazeCharImage(entry: TvMazeCastEntry | undefined): string | null {
  if (!entry) return null;
  // ВАЖНО: только character.image — никогда person.image!
  return entry.character?.image?.original ?? entry.character?.image?.medium ?? null;
}

async function main(): Promise<void> {
  const catalog = JSON.parse(await readFile(catalogPath, 'utf8')) as Catalog;
  await mkdir(outputDir, { recursive: true });

  const tasks: Task[] = [];
  const skipped: string[] = [];   // уже есть проверенный локальный файл

  // ── 1. Marvel — MCU Fandom портреты ──────────────────────────────────────
  console.log('\n── Marvel (MCU Fandom) ──');
  const marvelDeck = presetDecks.find(d => d.id === 'marvel');
  if (!marvelDeck) throw new Error('Колода marvel не найдена');

  for (const card of marvelDeck.cards) {
    const enName = card.enName?.trim() ?? '';
    const mcuTitles = marvelTitles[enName] ?? [enName];
    const filename = `marvel-${safeSlug(enName)}.jpg`;
    const outputPath = path.join(outputDir, filename);
    const outputUrl = `${outputUrlPrefix}/${filename}`;
    const key = `marvel::${normalize(card.name)}`;

    if (await hasValidLocal(outputPath)) {
      catalog[key] = outputUrl;
      skipped.push(`marvel · ${card.name} · локальный файл`);
      continue;
    }

    // Пробуем MCU fandom
    let sourceUrl: string | null = null;
    for (const title of mcuTitles) {
      sourceUrl = await mcuImage(title).catch(() => null);
      if (sourceUrl) break;
    }
    // Запасной — marvel.fandom.com
    if (!sourceUrl) {
      for (const title of mcuTitles) {
        sourceUrl = await marvelFandomImage(title).catch(() => null);
        if (sourceUrl) break;
      }
    }
    if (!sourceUrl) {
      console.error(`marvel · ${enName}: не найден портрет`);
      continue;
    }
    tasks.push({ deckId: 'marvel', name: card.name, enName, sourceUrl, outputUrl, outputPath });
    catalog[key] = outputUrl;
    console.log(`marvel · ${card.name} → ${sourceUrl}`);
  }

  // ── 2. The Boys — TVMaze character.image → fandom fallback ───────────────
  console.log('\n── The Boys (TVMaze) ──');
  const boysDeck = presetDecks.find(d => d.id === 'the-boys');
  if (!boysDeck) throw new Error('Колода the-boys не найдена');
  const boysCast = await fetchTvMazeCast('The Boys');

  for (const card of boysDeck.cards) {
    const enName = card.enName?.trim() ?? '';
    const filename = `the-boys-${safeSlug(enName)}.jpg`;
    const outputPath = path.join(outputDir, filename);
    const outputUrl = `${outputUrlPrefix}/${filename}`;
    const key = `the-boys::${normalize(card.name)}`;

    if (await hasValidLocal(outputPath)) {
      catalog[key] = outputUrl;
      skipped.push(`the-boys · ${card.name} · локальный файл`);
      continue;
    }

    // Только character.image из TVMaze
    const castEntry = boysCast.get(enName.toLowerCase()) ?? boysCast.get(normalize(enName));
    let sourceUrl: string | null = tvMazeCharImage(castEntry);

    // Fallback: fandom
    if (!sourceUrl) {
      const fandomTitles = theBoysFandom[enName] ?? [enName];
      sourceUrl = await fandomCharacterImageAny('the-boys', fandomTitles).catch(() => null);
    }

    if (!sourceUrl) {
      console.error(`the-boys · ${enName}: не найден портрет`);
      continue;
    }
    tasks.push({ deckId: 'the-boys', name: card.name, enName, sourceUrl, outputUrl, outputPath });
    catalog[key] = outputUrl;
    console.log(`the-boys · ${card.name} → ${sourceUrl}`);
  }

  // ── 3. Breaking Bad — TVMaze → fandom fallback ────────────────────────────
  console.log('\n── Breaking Bad (TVMaze) ──');
  const bbDeck = presetDecks.find(d => d.id === 'breaking-bad');
  if (!bbDeck) throw new Error('Колода breaking-bad не найдена');
  const bbCast = await fetchTvMazeCast('Breaking Bad');

  for (const card of bbDeck.cards) {
    const enName = card.enName?.trim() ?? '';
    const filename = `breaking-bad-${safeSlug(enName)}.jpg`;
    const outputPath = path.join(outputDir, filename);
    const outputUrl = `${outputUrlPrefix}/${filename}`;
    const key = `breaking-bad::${normalize(card.name)}`;

    if (await hasValidLocal(outputPath)) {
      catalog[key] = outputUrl;
      skipped.push(`breaking-bad · ${card.name} · локальный файл`);
      continue;
    }

    const castEntry = bbCast.get(enName.toLowerCase()) ?? bbCast.get(normalize(enName));
    let sourceUrl: string | null = tvMazeCharImage(castEntry);

    if (!sourceUrl) {
      const fandomTitles = breakingBadFandom[enName] ?? [enName];
      sourceUrl = await fandomCharacterImageAny('breakingbad', fandomTitles).catch(() => null);
    }

    if (!sourceUrl) {
      console.error(`breaking-bad · ${enName}: не найден портрет`);
      continue;
    }
    tasks.push({ deckId: 'breaking-bad', name: card.name, enName, sourceUrl, outputUrl, outputPath });
    catalog[key] = outputUrl;
    console.log(`breaking-bad · ${card.name} → ${sourceUrl}`);
  }

  // ── 4. Dexter — TVMaze → fandom fallback ─────────────────────────────────
  console.log('\n── Dexter (TVMaze) ──');
  const dexterDeck = presetDecks.find(d => d.id === 'dexter');
  if (!dexterDeck) throw new Error('Колода dexter не найдена');
  const dexterCast = await fetchTvMazeCast('Dexter');

  for (const card of dexterDeck.cards) {
    const enName = card.enName?.trim() ?? '';
    const filename = `dexter-${safeSlug(enName)}.jpg`;
    const outputPath = path.join(outputDir, filename);
    const outputUrl = `${outputUrlPrefix}/${filename}`;
    const key = `dexter::${normalize(card.name)}`;

    if (await hasValidLocal(outputPath)) {
      catalog[key] = outputUrl;
      skipped.push(`dexter · ${card.name} · локальный файл`);
      continue;
    }

    const castEntry = dexterCast.get(enName.toLowerCase()) ?? dexterCast.get(normalize(enName));
    let sourceUrl: string | null = tvMazeCharImage(castEntry);

    if (!sourceUrl) {
      const fandomTitles = dexterFandom[enName] ?? [enName];
      sourceUrl = await fandomCharacterImageAny('dexter', fandomTitles).catch(() => null);
    }

    if (!sourceUrl) {
      console.error(`dexter · ${enName}: не найден портрет`);
      continue;
    }
    tasks.push({ deckId: 'dexter', name: card.name, enName, sourceUrl, outputUrl, outputPath });
    catalog[key] = outputUrl;
    console.log(`dexter · ${card.name} → ${sourceUrl}`);
  }

  // ── 5. Cyberpunk 2077 — cyberpunk.fandom ─────────────────────────────────
  console.log('\n── Cyberpunk 2077 (Fandom) ──');
  const cp2077Deck = presetDecks.find(d => d.id === 'cyberpunk-2077');
  if (!cp2077Deck) throw new Error('Колода cyberpunk-2077 не найдена');

  for (const card of cp2077Deck.cards) {
    const enName = card.enName?.trim() ?? '';
    const filename = `cyberpunk-2077-${safeSlug(enName)}.jpg`;
    const outputPath = path.join(outputDir, filename);
    const outputUrl = `${outputUrlPrefix}/${filename}`;
    const key = `cyberpunk-2077::${normalize(card.name)}`;

    if (await hasValidLocal(outputPath)) {
      catalog[key] = outputUrl;
      skipped.push(`cyberpunk-2077 · ${card.name} · локальный файл`);
      continue;
    }

    const fandomTitles = cyberpunkFandom[enName] ?? [enName];
    const sourceUrl = await fandomCharacterImageAny('cyberpunk', fandomTitles).catch(() => null);

    if (!sourceUrl) {
      console.error(`cyberpunk-2077 · ${enName}: не найден портрет`);
      continue;
    }
    tasks.push({ deckId: 'cyberpunk-2077', name: card.name, enName, sourceUrl, outputUrl, outputPath });
    catalog[key] = outputUrl;
    console.log(`cyberpunk-2077 · ${card.name} → ${sourceUrl}`);
  }

  // ── 6. RDR2 — reddead.fandom ──────────────────────────────────────────────
  console.log('\n── Red Dead Redemption 2 (Fandom) ──');
  const rdr2Deck = presetDecks.find(d => d.id === 'rdr2');
  if (!rdr2Deck) throw new Error('Колода rdr2 не найдена');

  for (const card of rdr2Deck.cards) {
    const enName = card.enName?.trim() ?? '';
    const filename = `rdr2-${safeSlug(enName)}.jpg`;
    const outputPath = path.join(outputDir, filename);
    const outputUrl = `${outputUrlPrefix}/${filename}`;
    const key = `rdr2::${normalize(card.name)}`;

    if (await hasValidLocal(outputPath)) {
      catalog[key] = outputUrl;
      skipped.push(`rdr2 · ${card.name} · локальный файл`);
      continue;
    }

    const fandomTitles = rdr2Fandom[enName] ?? [enName];
    const sourceUrl = await fandomCharacterImageAny('reddead', fandomTitles).catch(() => null);

    if (!sourceUrl) {
      console.error(`rdr2 · ${enName}: не найден портрет`);
      continue;
    }
    tasks.push({ deckId: 'rdr2', name: card.name, enName, sourceUrl, outputUrl, outputPath });
    catalog[key] = outputUrl;
    console.log(`rdr2 · ${card.name} → ${sourceUrl}`);
  }

  // ── 7. Death Note — 1 недостающая карточка ───────────────────────────────
  console.log('\n── Death Note (1 недостающая) ──');
  const dnDeck = presetDecks.find(d => d.id === 'death-note');
  if (!dnDeck) throw new Error('Колода death-note не найдена');

  for (const card of dnDeck.cards) {
    const key = `death-note::${normalize(card.name)}`;
    if (catalog[key]) continue;  // уже есть в каталоге
    const enName = card.enName?.trim() ?? card.name;
    const filename = `death-note-${safeSlug(enName)}.jpg`;
    const outputPath = path.join(outputDir, filename);
    const outputUrl = `${outputUrlPrefix}/${filename}`;

    if (await hasValidLocal(outputPath)) {
      catalog[key] = outputUrl;
      skipped.push(`death-note · ${card.name} · локальный файл`);
      continue;
    }

    // Поиск на deathnote.fandom.com
    const sourceUrl = await fandomCharacterImageAny('deathnote', [enName, card.name]).catch(() => null);
    if (!sourceUrl) {
      console.error(`death-note · ${enName}: не найден портрет`);
      continue;
    }
    tasks.push({ deckId: 'death-note', name: card.name, enName, sourceUrl, outputUrl, outputPath });
    catalog[key] = outputUrl;
    console.log(`death-note · ${card.name} → ${sourceUrl}`);
  }

  // ── Параллельная загрузка ─────────────────────────────────────────────────
  console.log(`\nЗагружаем ${tasks.length} портретов (пропускаем ${skipped.length} локальных)...`);

  const failures: string[] = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < tasks.length) {
      const task = tasks[cursor++]!;
      try {
        const image = await downloadJpeg(task.sourceUrl);
        await writeFile(task.outputPath, image);
        console.log(`✓ ${task.deckId} · ${task.name} → ${task.outputPath}`);
      } catch (error) {
        failures.push(`${task.deckId} · ${task.enName}: ${error instanceof Error ? error.message : String(error)}`);
        console.error(`✗ ${task.deckId} · ${task.enName}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));

  // ── Удалить неудавшиеся из каталога ──────────────────────────────────────
  for (const failure of failures) {
    const [rawDeckId, rawEnName] = failure.split(' · ');
    // Найти ключ, который ссылается на несохранённый файл
    for (const task of tasks) {
      if (task.deckId === rawDeckId?.trim() && task.enName === rawEnName?.split(':')[0]?.trim()) {
        const key = `${task.deckId}::${normalize(task.name)}`;
        // Восстановить старое значение или удалить
        delete (catalog as Record<string, string>)[key];
        break;
      }
    }
  }

  // ── Сохранить каталог (UTF-8 без BOM) ────────────────────────────────────
  await writeFile(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  console.log(`\nКаталог сохранён: ${catalogPath}`);

  // ── Итог ──────────────────────────────────────────────────────────────────
  const deckIds = ['marvel', 'the-boys', 'breaking-bad', 'dexter', 'cyberpunk-2077', 'rdr2', 'death-note'];
  const counts: Record<string, { downloaded: number; skipped: number; failed: number; total: number }> = {};
  for (const id of deckIds) {
    counts[id] = { downloaded: 0, skipped: 0, failed: 0, total: 0 };
  }
  for (const t of tasks) {
    if (!counts[t.deckId]) continue;
    counts[t.deckId]!.total++;
    if (failures.some(f => f.startsWith(`${t.deckId} · ${t.enName}`))) {
      counts[t.deckId]!.failed++;
    } else {
      counts[t.deckId]!.downloaded++;
    }
  }
  for (const s of skipped) {
    const deckId = s.split(' · ')[0]?.trim();
    if (deckId && counts[deckId]) counts[deckId]!.skipped++;
  }

  console.log('\n┌──────────────────────┬──────────────┬──────────────┬──────────────┐');
  console.log('│ Колода               │ Скачано      │ Локально     │ Ошибки       │');
  console.log('├──────────────────────┼──────────────┼──────────────┼──────────────┤');
  for (const [id, c] of Object.entries(counts)) {
    console.log(`│ ${id.padEnd(20)} │ ${String(c.downloaded).padEnd(12)} │ ${String(c.skipped).padEnd(12)} │ ${String(c.failed).padEnd(12)} │`);
  }
  console.log('└──────────────────────┴──────────────┴──────────────┴──────────────┘');

  if (failures.length) {
    console.error(`\nОшибки (${failures.length}):`);
    for (const f of failures) console.error(`  ${f}`);
    throw new Error(`Не удалось сохранить ${failures.length} портретов.`);
  }

  console.log('\n✅ Все портреты успешно загружены!');
}

await main();
