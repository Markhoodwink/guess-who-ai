import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

type Catalog = Record<string, string>;

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoDir = path.resolve(scriptDir, '../..');
const catalogPath = path.join(repoDir, 'server/src/data/catalogPortraits.json');
const publicDir = path.join(repoDir, 'client/public');
const knownImageFallbacks: Record<string, string> = {
  'https://api.deezer.com/artist/230/image': 'https://commons.wikimedia.org/wiki/Special:FilePath/Portrait_de_Kanye_West.jpg?width=500'
};

function getSourceKind(url: string): 'music' | 'bloggers' | null {
  let hostname: string;
  try { hostname = new URL(url).hostname.toLowerCase(); }
  catch { return null; }
  if (hostname.includes('deezer.com') || hostname.includes('dzcdn.net')) return 'music';
  if (hostname.includes('yt3.googleusercontent.com')) return 'bloggers';
  return null;
}

function getDownloadUrl(originalUrl: string, sourceKind: 'music' | 'bloggers'): string {
  const url = new URL(originalUrl);
  if (url.hostname.toLowerCase().includes('deezer.com') && /^\/artist\/\d+\/image$/u.test(url.pathname) && !url.searchParams.has('size')) {
    url.searchParams.set('size', 'big');
  }
  let result = url.toString();
  if (sourceKind === 'music' && url.hostname.toLowerCase().includes('dzcdn.net')) result = result.replace('/1000x1000-', '/500x500-');
  if (sourceKind === 'bloggers' && url.hostname.toLowerCase().includes('yt3.googleusercontent.com')) result = result.replace('=s900-', '=s480-');
  return result;
}

async function fetchImage(url: string, timeoutMs: number): Promise<Buffer> {
  const response = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Accept: 'image/*' }
  });
  const contentType = response.headers.get('content-type') ?? '';
  if (response.status !== 200 || !contentType.toLowerCase().startsWith('image/')) {
    throw new Error(`HTTP ${response.status}, Content-Type: ${contentType || 'не указан'}`);
  }
  const body = Buffer.from(await response.arrayBuffer());
  if (body.byteLength <= 2048) throw new Error(`Файл слишком мал: ${body.byteLength} байт`);
  return body;
}

async function main(): Promise<void> {
  const catalog = JSON.parse(await readFile(catalogPath, 'utf8')) as Catalog;
  const blockedEntries = Object.entries(catalog).filter(([, url]) => getSourceKind(url) !== null);
  const uniqueUrls = [...new Set(blockedEntries.map(([, url]) => url))];

  let localized = 0;
  const failures: string[] = [];
  for (const originalUrl of uniqueUrls) {
    const sourceKind = getSourceKind(originalUrl);
    if (!sourceKind) continue;
    const downloadUrl = getDownloadUrl(originalUrl, sourceKind);
    const filename = `${sourceKind === 'music' ? 'deezer' : 'youtube'}-${createHash('sha256').update(originalUrl).digest('hex').slice(0, 20)}.jpg`;
    const localUrl = `/portraits/${sourceKind}/${filename}`;
    let image: Buffer;
    try {
      try {
        image = await fetchImage(downloadUrl, 12_000);
      } catch {
        try {
          const proxyUrl = `https://images.weserv.nl/?url=${encodeURIComponent(downloadUrl)}&w=500&output=jpg&q=82`;
          image = await fetchImage(proxyUrl, 12_000);
        } catch {
          const knownFallback = knownImageFallbacks[originalUrl];
          if (!knownFallback) throw new Error('Не сработали прямая загрузка и прокси');
          image = await fetchImage(knownFallback, 12_000);
        }
      }
      const portraitDir = path.join(publicDir, 'portraits', sourceKind);
      await mkdir(portraitDir, { recursive: true });
      await writeFile(path.join(portraitDir, filename), image);
      for (const [key, url] of Object.entries(catalog)) {
        if (url === originalUrl) catalog[key] = localUrl;
      }
      localized += 1;
      console.log(`Локализован портрет: ${localUrl} (${image.byteLength} байт)`);
    } catch (error) {
      failures.push(`${originalUrl}: ${error instanceof Error ? error.message : String(error)}`);
      console.error(`Не удалось загрузить портрет ${originalUrl}`);
    }
  }

  await writeFile(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  console.log(`Локализовано ${localized} из ${uniqueUrls.length} уникальных портретов (${blockedEntries.length} записей каталога).`);
  if (failures.length) {
    for (const failure of failures) console.error(failure);
    process.exitCode = 1;
  }
}

await main();
