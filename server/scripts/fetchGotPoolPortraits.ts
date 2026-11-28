import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gameOfThronesPool } from '../src/data/pools/gameOfThronesPool.js';

const execFileAsync = promisify(execFile);
const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(scriptDir, '..');
const clientPublicDir = path.resolve(serverDir, '../client/public');
const targetDir = path.join(clientPublicDir, 'portraits/game-of-thrones');
const catalogPath = path.join(serverDir, 'src/data/catalogPortraits.json');
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const normalize = (value: string) =>
  value.normalize('NFKC').trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е').replace(/[^\p{L}\p{N}]+/gu, '');

const slugify = (value: string) =>
  value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const keyFor = (name: string) => `game-of-thrones::${normalize(name)}`;

const fandomTitleAliases: Record<string, string[]> = {
  'Ramsay Bolton': ['Ramsay Bolton', 'Ramsay Snow'],
  'Tormund Giantsbane': ['Tormund Giantsbane', 'Tormund'],
  'Sandor Clegane': ['Sandor Clegane'],
  'Gregor Clegane': ['Gregor Clegane'],
  'High Sparrow': ['High Sparrow'],
  'Grey Worm': ['Grey Worm'],
  "Jaqen H'ghar": ["Jaqen H'ghar"],
  'Night King': ['Night King'],
  'Khal Drogo': ['Drogo', 'Khal Drogo'],
};

const tvmazeNameAliases: Record<string, string[]> = {
  'Ramsay Bolton': ['Ramsay Bolton', 'Ramsay Snow'],
  'Tormund Giantsbane': ['Tormund Giantsbane', 'Tormund'],
  'High Sparrow': ['The High Sparrow', 'High Sparrow'],
  'Eddard Stark': ['Eddard "Ned" Stark', 'Eddard Stark'],
  'Sandor Clegane': ['Sandor "The Hound" Clegane', 'Sandor Clegane'],
  'Gregor Clegane': ['Ser Gregor Clegane', 'Gregor "The Mountain" Clegane', 'Gregor Clegane'],
  'Renly Baratheon': ['Lord Renly Baratheon', 'Renly Baratheon'],
  'Night King': ['The Night King', 'Night King'],
};

const thronesApiAliases: Record<string, string[]> = {
  'Ramsay Bolton': ['Ramsey Bolton', 'Ramsay Bolton', 'Ramsay Snow'],
  'Gregor Clegane': ['The Mountain', 'Gregor Clegane'],
  'Sandor Clegane': ['The Hound', 'Sandor Clegane'],
  'Night King': ['Night King', 'The Night King'],
};

const badImageRe = /\.svg(?:[?#]|$)|flag|coat[_-]?of[_-]?arms|sigil|emblem|logo|(?:^|[_/-])map(?:[_./-]|$)|placeholder|no[_-]?image|blank|silhouette|icon/i;

function detectImageType(buf: Buffer): { ext: 'jpg' | 'png' | 'webp'; mime: string } | null {
  if (buf.length < 5120) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (
    buf.length >= 12
    && buf.subarray(0, 4).toString('ascii') === 'RIFF'
    && buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function sha256(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

async function fetchJson(url: string, timeoutMs = 10_000): Promise<any> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'User-Agent': userAgent, Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch {
    const { stdout } = await execFileAsync(
      curlBin,
      ['-fLsS', '-4', '--max-time', String(Math.max(3, Math.ceil(timeoutMs / 1000))), '-H', 'Accept: application/json', '-A', 'GuessWhoGame/1.0', url],
      { maxBuffer: 4 * 1024 * 1024, timeout: timeoutMs + 1500 }
    );
    return JSON.parse(stdout);
  }
}

async function fetchImageBuffer(url: string, seenHashes: Set<string>): Promise<{ buf: Buffer; ext: 'jpg' | 'png' | 'webp' } | null> {
  if (!url || badImageRe.test(url)) return null;
  const validate = (buf: Buffer): { buf: Buffer; ext: 'jpg' | 'png' | 'webp' } | null => {
    const detected = detectImageType(buf);
    if (!detected) return null;
    const hash = sha256(buf);
    if (seenHashes.has(hash)) return null;
    return { buf, ext: detected.ext };
  };
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(6000),
      headers: { 'User-Agent': userAgent, Accept: 'image/webp,image/png,image/jpeg,image/*,*/*;q=0.8' },
    });
    if (res.ok) {
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct || ct.includes('image/')) {
        const result = validate(Buffer.from(await res.arrayBuffer()));
        if (result) return result;
      }
    }
  } catch {
    // Fall back to IPv4 curl below (Fandom/Wikia can stall on IPv6).
  }
  try {
    const { stdout } = await execFileAsync(
      curlBin,
      ['-fLsS', '-4', '--max-time', '8', '-A', 'GuessWhoGame/1.0', url],
      { encoding: 'buffer', maxBuffer: 12 * 1024 * 1024, timeout: 9500 }
    );
    return validate(stdout as Buffer);
  } catch {
    return null;
  }
}

async function lookupFandomUrls(enName: string): Promise<string[]> {
  const titles = fandomTitleAliases[enName] || [enName];
  const urls: string[] = [];
  for (const title of titles) {
    try {
      const params = new URLSearchParams({
        action: 'query',
        prop: 'pageimages',
        piprop: 'thumbnail',
        pithumbsize: '500',
        format: 'json',
        redirects: '1',
        titles: title,
      });
      const data = await fetchJson(`https://gameofthrones.fandom.com/api.php?${params}`, 6000);
      const pages = Object.values(data?.query?.pages || {}) as Array<{ thumbnail?: { source?: string } }>;
      for (const page of pages) {
        const src = page.thumbnail?.source;
        if (src && !badImageRe.test(src)) urls.push(src);
      }
    } catch {
      // Ignore single title lookup error and continue.
    }
  }
  return urls;
}

type ThronesApiChar = { fullName?: string; firstName?: string; lastName?: string; imageUrl?: string };
let thronesApiPromise: Promise<ThronesApiChar[]> | null = null;
function getThronesApiChars(): Promise<ThronesApiChar[]> {
  return (thronesApiPromise ||= fetchJson('https://thronesapi.com/api/v2/Characters', 8000).catch(() => []));
}

async function lookupThronesApiUrls(enName: string): Promise<string[]> {
  const chars = await getThronesApiChars();
  const candidates = new Set((thronesApiAliases[enName] || [enName]).map(normalize));
  const urls: string[] = [];
  for (const item of chars) {
    const full = normalize(item.fullName || '');
    if (!full) continue;
    if (candidates.has(full) || [...candidates].some(c => c.length >= 4 && (full.includes(c) || c.includes(full)))) {
      if (item.imageUrl) urls.push(item.imageUrl);
    }
  }
  return urls;
}

type TvMazeCastItem = {
  character?: { name?: string; image?: { original?: string; medium?: string } | null };
  person?: { name?: string };
};

let tvMazeCastPromise: Promise<TvMazeCastItem[]> | null = null;
function getTvMazeCast(): Promise<TvMazeCastItem[]> {
  return (tvMazeCastPromise ||= fetchJson('https://api.tvmaze.com/shows/82/cast', 8000).catch(() => []));
}

let tvMazeGuestCastPromise: Promise<TvMazeCastItem[]> | null = null;
async function getTvMazeGuestCast(): Promise<TvMazeCastItem[]> {
  if (tvMazeGuestCastPromise) return tvMazeGuestCastPromise;
  tvMazeGuestCastPromise = (async () => {
    try {
      const episodes = (await fetchJson('https://api.tvmaze.com/shows/82/episodes', 8000)) as Array<{ id?: number }>;
      const all: TvMazeCastItem[] = [];
      for (let i = 0; i < episodes.length; i += 10) {
        const batch = await Promise.all(
          episodes.slice(i, i + 10).map(ep =>
            ep.id ? fetchJson(`https://api.tvmaze.com/episodes/${ep.id}/guestcast`, 6000).catch(() => []) : Promise.resolve([])
          )
        );
        for (const list of batch) {
          if (Array.isArray(list)) all.push(...list);
        }
      }
      return all;
    } catch {
      return [];
    }
  })();
  return tvMazeGuestCastPromise;
}

function matchTvMazeList(items: TvMazeCastItem[], enName: string): string[] {
  const candidates = new Set((tvmazeNameAliases[enName] || [enName]).map(normalize));
  const urls: string[] = [];
  for (const item of items) {
    const charName = normalize(item.character?.name || '');
    if (!charName) continue;
    if (candidates.has(charName)) {
      const img = item.character?.image?.original || item.character?.image?.medium;
      if (img) urls.push(img);
    }
  }
  if (urls.length) return urls;
  for (const item of items) {
    const charName = normalize(item.character?.name || '');
    if (!charName) continue;
    if ([...candidates].some(c => c.length >= 6 && (charName.includes(c) || c.includes(charName)))) {
      const img = item.character?.image?.original || item.character?.image?.medium;
      if (img) urls.push(img);
    }
  }
  return urls;
}

async function lookupTvMazeUrls(enName: string): Promise<string[]> {
  const mainCast = await getTvMazeCast();
  const fromMain = matchTvMazeList(mainCast, enName);
  if (fromMain.length) return fromMain;
  const guestCast = await getTvMazeGuestCast();
  return matchTvMazeList(guestCast, enName);
}

async function lookupBingUrls(enName: string): Promise<string[]> {
  try {
    const q = encodeURIComponent(`${enName} Game of Thrones character HBO portrait`);
    const res = await fetch(`https://www.bing.com/images/search?q=${q}&form=HDRSC2&first=1`, {
      signal: AbortSignal.timeout(10_000),
      headers: {
        'User-Agent': userAgent,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!res.ok) return [];
    const html = await res.text();
    const decode = (u: string) => u.replace(/&amp;/g, '&');
    const murls = [...html.matchAll(/murl&quot;:&quot;(https?:\/\/.*?)&quot;/g)].map(m => decode(m[1]));
    const turls = [...html.matchAll(/turl&quot;:&quot;(https?:\/\/.*?)&quot;/g)].map(m => decode(m[1]));
    return [...murls, ...turls].filter(u => !badImageRe.test(u)).slice(0, 12);
  } catch {
    return [];
  }
}

async function main() {
  await mkdir(targetDir, { recursive: true });
  const catalog = JSON.parse(await readFile(catalogPath, 'utf8')) as Record<string, string>;
  const seenHashes = new Set<string>();

  // Index hashes of all existing local GoT portraits first so no duplicates are introduced.
  for (const card of gameOfThronesPool.cards) {
    const existingPath = catalog[keyFor(card.name)];
    if (existingPath && existingPath.startsWith('/portraits/')) {
      const diskPath = path.join(clientPublicDir, existingPath.replace(/^\//, ''));
      try {
        const info = await stat(diskPath);
        if (info.size >= 5120) {
          const buf = await readFile(diskPath);
          if (detectImageType(buf)) seenHashes.add(sha256(buf));
        }
      } catch {
        // Missing file will be re-downloaded below.
      }
    }
  }

  let preserved = 0;
  let downloaded = 0;
  const failed: string[] = [];

  for (const card of gameOfThronesPool.cards) {
    const key = keyFor(card.name);
    const existing = catalog[key];
    if (existing && existing.startsWith('/portraits/')) {
      const diskPath = path.join(clientPublicDir, existing.replace(/^\//, ''));
      try {
        const buf = await readFile(diskPath);
        if (detectImageType(buf)) {
          preserved += 1;
          continue;
        }
      } catch {
        // Re-fetch below.
      }
    }

    const enName = card.enName || card.name;
    const candidateGroups = [
      { source: 'Fandom', urls: await lookupFandomUrls(enName) },
      { source: 'TVMaze', urls: await lookupTvMazeUrls(enName) },
      { source: 'ThronesAPI', urls: await lookupThronesApiUrls(enName) },
    ];

    let savedUrl: string | null = null;
    for (const group of candidateGroups) {
      for (const url of group.urls) {
        const result = await fetchImageBuffer(url, seenHashes);
        if (!result) continue;
        const filename = `${slugify(enName)}.${result.ext}`;
        const outPath = path.join(targetDir, filename);
        await writeFile(outPath, result.buf);
        seenHashes.add(sha256(result.buf));
        savedUrl = `/portraits/game-of-thrones/${filename}`;
        catalog[key] = savedUrl;
        downloaded += 1;
        console.log(`[OK] ${card.name} (${enName}) <- ${group.source} -> ${savedUrl} (${result.buf.length} bytes)`);
        break;
      }
      if (savedUrl) break;
    }

    if (!savedUrl) {
      failed.push(`${card.name} (${enName})`);
      console.error(`[FAIL] ${card.name} (${enName})`);
    }
  }

  await writeFile(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ total: gameOfThronesPool.cards.length, preserved, downloaded, failed }, null, 2));
  if (failed.length) process.exitCode = 1;
}

void main();
