import dns from 'node:dns/promises';
import net from 'node:net';

type CachedImage = { buffer: Buffer; contentType: string };

const MAX_CACHE_ENTRIES = 150;
const MAX_CACHE_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 6000;
const DIRECT_HOSTS = new Set(['s4.anilist.co', 'upload.wikimedia.org', 'thumb.wikimedia.org']);

const imageCache = new Map<string, CachedImage>();
let cachedBytes = 0;

function isPrivateIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized.startsWith('::ffff:')) return isPrivateIp(normalized.slice(7));
  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true;
    if (a === 100 && b !== undefined && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    return false;
  }
  return true;
}

export async function validateSafeImageUrl(rawUrl: string): Promise<URL | null> {
  let parsed: URL;
  try { parsed = new URL(rawUrl); }
  catch { return null; }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return null;
  if (net.isIP(host)) return isPrivateIp(host) ? null : parsed;
  try {
    const resolved = await dns.lookup(host, { all: true });
    if (!resolved.length || resolved.some(entry => isPrivateIp(entry.address))) return null;
  } catch {
    return null;
  }
  return parsed;
}

function getCached(url: string): CachedImage | undefined {
  const hit = imageCache.get(url);
  if (!hit) return undefined;
  imageCache.delete(url);
  imageCache.set(url, hit);
  return hit;
}

function setCached(url: string, entry: CachedImage): void {
  if (entry.buffer.byteLength > MAX_CACHE_BYTES) return;
  const existing = imageCache.get(url);
  if (existing) {
    cachedBytes -= existing.buffer.byteLength;
    imageCache.delete(url);
  }
  while (imageCache.size >= MAX_CACHE_ENTRIES || cachedBytes + entry.buffer.byteLength > MAX_CACHE_BYTES) {
    const oldestKey = imageCache.keys().next().value as string | undefined;
    if (!oldestKey) break;
    const oldest = imageCache.get(oldestKey);
    if (oldest) cachedBytes -= oldest.buffer.byteLength;
    imageCache.delete(oldestKey);
  }
  imageCache.set(url, entry);
  cachedBytes += entry.buffer.byteLength;
}

export async function fetchProxiedImage(rawUrl: string): Promise<CachedImage | null> {
  const safeUrl = await validateSafeImageUrl(rawUrl);
  if (!safeUrl) return null;
  const key = safeUrl.toString();
  const cached = getCached(key);
  if (cached) return cached;

  try {
    const response = await fetch(key, {
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
      }
    });
    if (!response.ok) return null;
    const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() || '';
    if (!contentType.startsWith('image/')) return null;
    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > MAX_IMAGE_BYTES) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.byteLength || buffer.byteLength > MAX_IMAGE_BYTES) return null;
    const entry = { buffer, contentType };
    setCached(key, entry);
    return entry;
  } catch {
    return null;
  }
}

export function wrapProxyImageUrl(url: string): string {
  if (!url || url.startsWith('/portraits/') || url.startsWith('/api/img?')) return url;
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (DIRECT_HOSTS.has(host)) return url;
  } catch {
    return url;
  }
  return `/api/img?u=${encodeURIComponent(url)}`;
}
