import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { breakingBadPool } from '../src/data/pools/breakingBadPool.js';
import { dexterPool } from '../src/data/pools/dexterPool.js';
import { harryPotterPool } from '../src/data/pools/harryPotterPool.js';
import { lotrPool } from '../src/data/pools/lotrPool.js';
import { marvelPool } from '../src/data/pools/marvelPool.js';
import { theBoysPool } from '../src/data/pools/theBoysPool.js';
import type { CharacterCard } from '../src/types.js';

const execFileAsync = promisify(execFile);
const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(scriptDir, '..');
const clientPublicDir = path.resolve(serverDir, '../client/public');
const catalogPath = path.join(serverDir, 'src/data/catalogPortraits.json');
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const normalize = (value: string) =>
  value.normalize('NFKC').trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е').replace(/[^\p{L}\p{N}]+/gu, '');

const slugify = (value: string) =>
  value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const badImageRe = /\.svg(?:[?#]|$)|flag|coat[_-]?of[_-]?arms|sigil|emblem|logo|(?:^|[_/-])map(?:[_./-]|$)|placeholder|no[_-]?image|blank|silhouette|icon/i;

type PoolSpec = {
  id: string;
  fandomSubdomain: string;
  tvMazeShowQuery?: string;
  bingSuffix: string;
  cards: CharacterCard[];
};

const pools: PoolSpec[] = [
  { id: 'harry-potter', fandomSubdomain: 'harrypotter', bingSuffix: 'Harry Potter movie character', cards: harryPotterPool.cards },
  { id: 'marvel', fandomSubdomain: 'marvelcinematicuniverse', bingSuffix: 'MCU movie character', cards: marvelPool.cards },
  { id: 'lotr', fandomSubdomain: 'lotr', bingSuffix: 'Lord of the Rings movie character', cards: lotrPool.cards },
  { id: 'breaking-bad', fandomSubdomain: 'breakingbad', tvMazeShowQuery: 'breaking bad', bingSuffix: 'Breaking Bad character', cards: breakingBadPool.cards },
  { id: 'the-boys', fandomSubdomain: 'the-boys', tvMazeShowQuery: 'the boys', bingSuffix: 'The Boys TV character', cards: theBoysPool.cards },
  { id: 'dexter', fandomSubdomain: 'dexter', tvMazeShowQuery: 'dexter', bingSuffix: 'Dexter TV character', cards: dexterPool.cards },
];

const bingQueryOverrides: Record<string, string> = {
  Badger: 'Brandon Mayhew Badger Breaking Bad TV character',
};

const hobbitCharacters = new Set([
  'Bilbo Baggins', 'Thorin Oakenshield', 'Thranduil', 'Bard the Bowman',
  'Smaug', 'Radagast', 'Balin', 'Tauriel', 'Azog the Defiler',
]);

function detectImageType(buf: Buffer): { ext: 'jpg' | 'png' | 'webp' } | null {
  if (buf.length < 5120) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg' };
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { ext: 'png' };
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: 'webp' };
  }
  return null;
}

function sha256(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

async function fetchJsonIpv4(url: string, timeoutMs = 5000): Promise<any> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': 'GuessWhoGame/1.0', Accept: 'application/json' } });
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

async function lookupFandomUrls(subdomain: string, title: string): Promise<string[]> {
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
    const data = await fetchJsonIpv4(`https://${subdomain}.fandom.com/api.php?${params}`, 4500);
    const pages = Object.values(data?.query?.pages || {}) as Array<{ thumbnail?: { source?: string } }>;
    return pages.map(page => page.thumbnail?.source).filter((src): src is string => Boolean(src && !badImageRe.test(src)));
  } catch {
    return [];
  }
}

type TvMazeCastItem = { character?: { name?: string; image?: { original?: string; medium?: string } | null } };
const tvMazeShowCache = new Map<string, Promise<TvMazeCastItem[]>>();

function getTvMazeShowCast(showQuery: string): Promise<TvMazeCastItem[]> {
  let cached = tvMazeShowCache.get(showQuery);
  if (cached) return cached;
  cached = (async () => {
    try {
      const data = await fetchJsonIpv4(
        `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(showQuery)}&embed=cast`,
        6000
      );
      const cast = data?._embedded?.cast;
      return Array.isArray(cast) ? cast : [];
    } catch {
      return [];
    }
  })();
  tvMazeShowCache.set(showQuery, cached);
  return cached;
}

async function lookupTvMazeUrls(showQuery: string | undefined, enName: string): Promise<string[]> {
  if (!showQuery) return [];
  const cast = await getTvMazeShowCast(showQuery);
  const target = normalize(enName);
  const urls: string[] = [];
  for (const item of cast) {
    const charName = normalize(item.character?.name || '');
    if (!charName) continue;
    if (charName === target || (target.length >= 5 && (charName.includes(target) || target.includes(charName)))) {
      const img = item.character?.image?.original || item.character?.image?.medium;
      if (img) urls.push(img);
    }
  }
  return urls;
}

async function lookupBingUrls(query: string): Promise<string[]> {
  try {
    const url = `https://www.bing.com/images/async?q=${encodeURIComponent(query)}&first=1&count=8&adlt=moderate`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(6000),
      headers: {
        'User-Agent': userAgent,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!res.ok) return [];
    const html = await res.text();
    const decode = (v: string) => v.replace(/&amp;/giu, '&');
    const tseThumbs = [...html.matchAll(/https:\/\/tse\d+\.mm\.bing\.net\/th(?:\/id\/OIP\.[^"'&\s<>]+|\?id=OIP\.[^"'\s<>]+)/giu)]
      .map(m => decode(m[0]));
    const murls = [...html.matchAll(/murl&quot;:&quot;(https?:\/\/[^&]+?)&quot;/giu)]
      .map(m => decode(m[1]!));
    return [...new Set([...tseThumbs, ...murls])].filter(u => !badImageRe.test(u)).slice(0, 12);
  } catch {
    return [];
  }
}

async function fetchImageBuffer(url: string, seenHashes: Set<string>): Promise<{ buf: Buffer; ext: 'jpg' | 'png' | 'webp' } | null> {
  if (!url || badImageRe.test(url)) return null;
  const validate = (buf: Buffer): { buf: Buffer; ext: 'jpg' | 'png' | 'webp' } | null => {
    const detected = detectImageType(buf);
    if (!detected) return null;
    if (seenHashes.has(sha256(buf))) return null;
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
    // Fall back to IPv4 curl.
  }
  try {
    const { stdout } = await execFileAsync(
      curlBin,
      ['-fLsS', '-4', '--max-time', '7', '-A', userAgent, url],
      { encoding: 'buffer', maxBuffer: 10 * 1024 * 1024, timeout: 8500 }
    );
    return validate(stdout as Buffer);
  } catch {
    return null;
  }
}

async function processPool(spec: PoolSpec, catalog: Record<string, string>): Promise<{ preserved: number; downloaded: number; failed: string[] }> {
  const targetDir = path.join(clientPublicDir, `portraits/${spec.id}`);
  await mkdir(targetDir, { recursive: true });
  const seenHashes = new Set<string>();

  for (const card of spec.cards) {
    const key = `${spec.id}::${normalize(card.name)}`;
    const existingPath = catalog[key];
    if (existingPath && existingPath.startsWith('/portraits/')) {
      const diskPath = path.join(clientPublicDir, existingPath.replace(/^\//, ''));
      try {
        const info = await stat(diskPath);
        if (info.size >= 5120) {
          const buf = await readFile(diskPath);
          if (detectImageType(buf)) seenHashes.add(sha256(buf));
        }
      } catch {
        // Missing file will be re-downloaded.
      }
    }
  }

  let preserved = 0;
  let downloaded = 0;
  const failed: string[] = [];

  for (const card of spec.cards) {
    const key = `${spec.id}::${normalize(card.name)}`;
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
    const bingSuffix = spec.id === 'lotr' && hobbitCharacters.has(enName)
      ? 'The Hobbit movie character'
      : spec.bingSuffix;
    const fandomUrls = await lookupFandomUrls(spec.fandomSubdomain, enName);
    const tvMazeUrls = await lookupTvMazeUrls(spec.tvMazeShowQuery, enName);
    let savedUrl: string | null = null;

    for (const [source, urls] of [['Fandom', fandomUrls], ['TVMaze', tvMazeUrls]] as const) {
      for (const url of urls) {
        const result = await fetchImageBuffer(url, seenHashes);
        if (!result) continue;
        const filename = `${slugify(enName)}.${result.ext}`;
        await writeFile(path.join(targetDir, filename), result.buf);
        seenHashes.add(sha256(result.buf));
        savedUrl = `/portraits/${spec.id}/${filename}`;
        catalog[key] = savedUrl;
        downloaded += 1;
        console.log(`[OK] ${spec.id} | ${card.name} <- ${source} -> ${savedUrl} (${result.buf.length} bytes)`);
        break;
      }
      if (savedUrl) break;
    }

    if (!savedUrl) {
      const bingUrls = await lookupBingUrls(bingQueryOverrides[enName] || `${enName} ${bingSuffix}`);
      for (const url of bingUrls) {
        const result = await fetchImageBuffer(url, seenHashes);
        if (!result) continue;
        const filename = `${slugify(enName)}.${result.ext}`;
        await writeFile(path.join(targetDir, filename), result.buf);
        seenHashes.add(sha256(result.buf));
        savedUrl = `/portraits/${spec.id}/${filename}`;
        catalog[key] = savedUrl;
        downloaded += 1;
        console.log(`[OK] ${spec.id} | ${card.name} <- Bing -> ${savedUrl} (${result.buf.length} bytes)`);
        break;
      }
    }

    if (!savedUrl) {
      failed.push(`${spec.id}: ${card.name} (${enName})`);
      console.error(`[FAIL] ${spec.id} | ${card.name} (${enName})`);
    }
  }

  return { preserved, downloaded, failed };
}

async function main() {
  const catalog = JSON.parse(await readFile(catalogPath, 'utf8')) as Record<string, string>;
  const summary: Record<string, unknown> = {};
  const allFailures: string[] = [];

  for (const spec of pools) {
    const res = await processPool(spec, catalog);
    summary[spec.id] = { total: spec.cards.length, ...res };
    allFailures.push(...res.failed);
  }

  await writeFile(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify(summary, null, 2));
  if (allFailures.length) process.exitCode = 1;
}

void main();
