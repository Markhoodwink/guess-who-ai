import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { presetDecks } from '../src/data/presetDecks.js';

type Catalog = Record<string, string>;
type WikiPage = { title?: string; thumbnail?: { source?: string } };
type TvMazeCastEntry = { character?: { name?: string; image?: { original?: string | null; medium?: string | null } | null } };
type Task = { deckId: string; name: string; enName: string; sourceUrl?: string; outputUrl: string; outputPath: string };

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const execFileAsync = promisify(execFile);
const repoDir = path.resolve(scriptDir, '../..');
const catalogPath = path.join(repoDir, 'server/src/data/catalogPortraits.json');
const outputDir = path.join(repoDir, 'client/public/portraits/presets');
const outputUrlPrefix = '/portraits/presets';
const normalize = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е').replace(/[^\p{L}\p{N}]+/gu, '');
const safeSlug = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f]/gu, '').toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '') || 'character';
const blockedFile = /(?:logo|icon|flag|map|symbol|stub|placeholder|wiki-wordmark)/iu;
const lotrFilmFiles: Record<string, string> = {
  'Frodo Baggins': 'Frodo (FotR).png',
  'Samwise Gamgee': 'Frodo and Sam at Mt Doom.png',
  'Meriadoc Brandybuck': 'Merry in Hobbiton.jpg',
  'Peregrin Took': 'The Lord of the Rings- The Fellowship of the Ring - Pippin - Warner Bros. Entertainment',
  Aragorn: 'Aragorn-Strider.JPG',
  Boromir: "Boromir's Death.png",
  Faramir: 'Faramir-movie.jpg',
  'Éowyn': 'Éowyn of Rohan - Screencap (3).jpg',
  Legolas: 'FR Desolation - Legolas.jpg',
  Gimli: 'Lotr movie gimli.jpg',
  Galadriel: 'Galadriel with pitcher - FotR.png',
  Elrond: 'Elrond Council.jpg',
  Arwen: 'Arwen - The Fellowship Of The Ring.jpg',
  Gandalf: 'Gandalf removes the One RIng from the fire.jpg',
  Saruman: "Saruman's staff is broken.JPG",
  Gollum: 'Fellowship of the Ring Gollum.jpg'
};

async function json(url: string): Promise<unknown> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(12_000), headers: { Accept: 'application/json', 'User-Agent': 'GuessWhoGame/1.0' } });
      if (response.status !== 200 || !response.headers.get('content-type')?.toLowerCase().includes('json')) throw new Error(`Ошибка API ${new URL(url).hostname}: HTTP ${response.status}`);
      return response.json();
    } catch (error) { lastError = error; }
  }
  try {
    const { stdout } = await execFileAsync(process.platform === 'win32' ? 'curl.exe' : 'curl', ['-fsSL', '--max-time', '20', '-H', 'Accept: application/json', '-H', 'User-Agent: GuessWhoGame/1.0', url], { maxBuffer: 8 * 1024 * 1024 });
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

async function fandomCharacterImage(slug: string, title: string): Promise<string | null> {
  const base = `https://${slug}.fandom.com/api.php`;
  const exact = new URLSearchParams({ action: 'query', prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '500', pilicense: 'any', redirects: '1', format: 'json', titles: title });
  const direct = thumbnailFromPages(await json(`${base}?${exact}`));
  if (direct) return direct;
  const search = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: title, gsrnamespace: '0', gsrlimit: '3', prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '500', pilicense: 'any', redirects: '1', format: 'json' });
  return thumbnailFromPages(await json(`${base}?${search}`));
}

async function fandomFileImage(slug: string, fileTitle: string): Promise<string | null> {
  const base = `https://${slug}.fandom.com/api.php`;
  const params = new URLSearchParams({ action: 'query', prop: 'imageinfo', iiprop: 'url', iiurlwidth: '500', pilicense: 'any', format: 'json', titles: `File:${fileTitle}` });
  const data = await json(`${base}?${params}`) as { query?: { pages?: Record<string, { imageinfo?: Array<{ thumburl?: string; url?: string }> }> } };
  for (const page of Object.values(data.query?.pages ?? {})) {
    const source = page.imageinfo?.[0]?.thumburl || page.imageinfo?.[0]?.url;
    if (source && !blockedFile.test(decodeURIComponent(new URL(source).pathname))) return source;
  }
  return null;
}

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

async function download(url: string): Promise<{ data: Buffer; contentType: string }> {
  const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15_000), headers: { Accept: 'image/*', 'User-Agent': 'GuessWhoGame/1.0' } });
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (response.status !== 200 || !contentType.startsWith('image/')) throw new Error(`Изображение недоступно: HTTP ${response.status}, ${contentType || 'без Content-Type'}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (data.byteLength <= 2048) throw new Error(`Слишком маленькое изображение: ${data.byteLength} байт`);
  return { data, contentType };
}

async function downloadJpeg(sourceUrl: string): Promise<Buffer> {
  const source = new URL(sourceUrl);
  const resized = `https://images.weserv.nl/?url=${encodeURIComponent(`${source.host}${source.pathname}${source.search}`)}&w=500&fit=inside&output=jpg&q=82`;
  let direct: { data: Buffer; contentType: string } | undefined;
  try { direct = await download(sourceUrl); } catch { /* Ниже пробуем серверную обработку изображения. */ }
  const directWidth = direct ? jpegWidth(direct.data) : null;
  if (direct && direct.contentType.includes('jpeg') && directWidth !== null && directWidth <= 500) return direct.data;
  const transformed = await download(resized);
  const width = jpegWidth(transformed.data);
  if (width === null || width > 500) throw new Error(`Прокси не уменьшил изображение до 500 пикселей: ${width ?? 'размер не определён'}`);
  return transformed.data;
}

async function main(): Promise<void> {
  const catalog = JSON.parse(await readFile(catalogPath, 'utf8')) as Catalog;
  const got = presetDecks.find(deck => deck.id === 'game-of-thrones');
  const hp = presetDecks.find(deck => deck.id === 'harry-potter');
  const lotr = presetDecks.find(deck => deck.id === 'lotr');
  if (!got || !hp || !lotr) throw new Error('Не найдены нужные пресеты.');
  const cast = await json('https://api.tvmaze.com/shows/82/cast') as TvMazeCastEntry[];
  const castByName = new Map(cast.filter(entry => entry.character?.name).map(entry => [normalize(entry.character!.name!), entry]));
  const tasks: Task[] = [];

  for (const deck of [got, hp, lotr]) {
    for (const card of deck.cards) {
      const enName = card.enName?.trim();
      if (!enName) throw new Error(`У карточки «${card.name}» нет английского имени.`);
      let sourceUrl: string | null = null;
      if (deck.id === 'game-of-thrones') {
        const entry = castByName.get(normalize(enName));
        sourceUrl = entry?.character?.image?.original || entry?.character?.image?.medium || null;
        if (!sourceUrl) sourceUrl = await fandomCharacterImage('gameofthrones', enName);
      } else if (deck.id === 'lotr') {
        const filmFile = lotrFilmFiles[enName];
        sourceUrl = filmFile ? await fandomFileImage('lotr', filmFile) : null;
        if (!sourceUrl) throw new Error(`Не найден проверенный кадр LOTR для «${enName}».`);
      } else {
        sourceUrl = await fandomCharacterImage(deck.id === 'harry-potter' ? 'harrypotter' : 'lotr', enName);
      }
      if (!sourceUrl) throw new Error(`Не найден портрет персонажа «${enName}» (${deck.id}).`);
      const filename = `${deck.id}-${safeSlug(enName)}.jpg`;
      const outputUrl = `${outputUrlPrefix}/${filename}`;
      const key = `${deck.id}::${normalize(card.name)}`;
      tasks.push({ deckId: deck.id, name: card.name, enName, sourceUrl, outputUrl, outputPath: path.join(outputDir, filename) });
      catalog[key] = outputUrl;
    }
  }

  await mkdir(outputDir, { recursive: true });
  const failures: string[] = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < tasks.length) {
      const task = tasks[cursor++]!;
      try {
        const image = await downloadJpeg(task.sourceUrl!);
        await writeFile(task.outputPath, image);
        console.log(`${task.deckId} · ${task.name} · источник: ${task.sourceUrl} · файл: ${task.outputPath}`);
      } catch (error) {
        try {
          const existing = await readFile(task.outputPath);
          const width = jpegWidth(existing);
          if (existing.byteLength <= 2048 || width === null || width > 500) throw new Error('Существующий файл не прошёл проверку JPEG/размера.');
          console.log(`${task.deckId} · ${task.name} · источник: ${task.sourceUrl} · файл: ${task.outputPath} (проверенный локальный файл)`);
        } catch {
          failures.push(`${task.deckId} · ${task.enName}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  if (failures.length) {
    for (const failure of failures) console.error(failure);
    throw new Error(`Не удалось сохранить ${failures.length} портретов.`);
  }
  await writeFile(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  console.log(`Сохранено портретов: ${tasks.length} из ${got.cards.length + hp.cards.length + lotr.cards.length}.`);
}

await main();
