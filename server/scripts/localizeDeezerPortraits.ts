import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

type Catalog = Record<string, string>;

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoDir = path.resolve(scriptDir, '../..');
const catalogPath = path.join(repoDir, 'server/src/data/catalogPortraits.json');
const portraitDir = path.join(repoDir, 'client/public/portraits/music');

async function fetchImage(url: string, timeoutMs: number): Promise<Buffer> {
  const response = await fetch(url, {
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
  const deezerEntries = Object.entries(catalog).filter(([, url]) => url.includes('dzcdn.net'));
  const uniqueUrls = [...new Set(deezerEntries.map(([, url]) => url))];
  await mkdir(portraitDir, { recursive: true });

  let localized = 0;
  const failures: string[] = [];
  for (const originalUrl of uniqueUrls) {
    const downloadUrl = originalUrl.replace('/1000x1000-', '/500x500-');
    const filename = `deezer-${createHash('sha256').update(originalUrl).digest('hex').slice(0, 20)}.jpg`;
    const localUrl = `/portraits/music/${filename}`;
    let image: Buffer;
    try {
      try {
        image = await fetchImage(downloadUrl, 15_000);
      } catch {
        const proxyUrl = `https://images.weserv.nl/?url=${encodeURIComponent(downloadUrl)}&w=500&output=jpg&q=82`;
        image = await fetchImage(proxyUrl, 30_000);
      }
      await writeFile(path.join(portraitDir, filename), image);
      for (const [key, url] of Object.entries(catalog)) {
        if (url === originalUrl) catalog[key] = localUrl;
      }
      localized += 1;
      console.log(`Локализован портрет: ${filename} (${image.byteLength} байт)`);
    } catch (error) {
      failures.push(`${originalUrl}: ${error instanceof Error ? error.message : String(error)}`);
      console.error(`Не удалось загрузить портрет ${originalUrl}`);
    }
  }

  await writeFile(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  console.log(`Локализовано ${localized} из ${uniqueUrls.length} уникальных портретов (${deezerEntries.length} записей каталога).`);
  if (failures.length) {
    for (const failure of failures) console.error(failure);
    process.exitCode = 1;
  }
}

await main();
