import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSafeImageUrl } from './imageProxy.js';
import type { CharacterCard, CommunityDeck, CommunitySubmission, Deck } from '../types.js';

const serviceDir = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(serviceDir, '../../data');
const submissionsFile = path.join(dataDir, 'community-submissions.json');
const decksFile = path.join(dataDir, 'community-decks.json');
const portraitsDir = path.join(dataDir, 'community-portraits');

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MIRROR_TIMEOUT_MS = 7000;

const submissions = new Map<string, CommunitySubmission>();
const publishedDecks = new Map<string, CommunityDeck>();
let saveQueue = Promise.resolve();

const normalizeTitle = (value: string) =>
  value.normalize('NFKC').trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е').replace(/\s+/gu, ' ');

const slugify = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 36) || 'deck';

async function loadJsonArray<T>(file: string): Promise<T[]> {
  try {
    const raw = await readFile(file, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

for (const item of await loadJsonArray<CommunitySubmission>(submissionsFile)) {
  if (item && typeof item.id === 'string' && typeof item.title === 'string' && Array.isArray(item.cards)) {
    submissions.set(item.id, item);
  }
}
for (const deck of await loadJsonArray<CommunityDeck>(decksFile)) {
  if (deck && typeof deck.id === 'string' && typeof deck.title === 'string' && Array.isArray(deck.cards)) {
    publishedDecks.set(deck.id, deck);
  }
}

function persistJson(file: string, data: unknown): Promise<void> {
  const snapshot = JSON.stringify(data, null, 2);
  saveQueue = saveQueue.then(async () => {
    await mkdir(dataDir, { recursive: true });
    const tmp = `${file}.${randomUUID()}.tmp`;
    try {
      await writeFile(tmp, snapshot, 'utf8');
      await rename(tmp, file);
    } catch (error) {
      console.error(`Не удалось сохранить ${path.basename(file)}:`, error);
    }
  });
  return saveQueue;
}

const persistSubmissions = () => persistJson(submissionsFile, [...submissions.values()]);
const persistDecks = () => persistJson(decksFile, [...publishedDecks.values()]);

// ─── Аутентификация администратора ───────────────────────────────────────────

const sha256 = (value: string) => createHash('sha256').update(value, 'utf8').digest();

export function checkAdminPassword(provided: string | undefined): 'ok' | 'invalid' | 'not_configured' {
  const configured = process.env.ADMIN_PASSWORD?.trim();
  if (!configured) return 'not_configured';
  if (!provided) return 'invalid';
  return timingSafeEqual(sha256(provided), sha256(configured)) ? 'ok' : 'invalid';
}

// ─── Валидация заявок ────────────────────────────────────────────────────────

export function validateCommunityDeckPayload(body: unknown): {
  title: string;
  cards: CharacterCard[];
  meta?: Deck['meta'];
} | { error: string } {
  if (!body || typeof body !== 'object') return { error: 'Некорректное тело запроса.' };
  const payload = body as Record<string, unknown>;
  const rawTitle = typeof payload.title === 'string' ? payload.title.trim() : '';
  if (rawTitle.length < 2 || rawTitle.length > 80) {
    return { error: 'Название колоды должно содержать от 2 до 80 символов.' };
  }
  if (!Array.isArray(payload.cards) || payload.cards.length < 12 || payload.cards.length > 24) {
    return { error: 'В колоде должно быть от 12 до 24 карточек.' };
  }

  const cards: CharacterCard[] = [];
  for (const [index, raw] of payload.cards.entries()) {
    if (!raw || typeof raw !== 'object') return { error: `Карточка ${index + 1} заполнена неверно.` };
    const item = raw as Record<string, unknown>;
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const tagline = typeof item.tagline === 'string' ? item.tagline.trim() : '';
    const accentColor = typeof item.accentColor === 'string' && /^#[0-9a-f]{3,8}$/iu.test(item.accentColor)
      ? item.accentColor
      : '#60a5fa';
    if (!name || !tagline) return { error: `У карточки ${index + 1} отсутствует имя или подпись.` };
    if (!Array.isArray(item.tags) || item.tags.length < 2 || item.tags.length > 3 || !item.tags.every(t => typeof t === 'string' && t.trim().length > 0)) {
      return { error: `У карточки «${name}» неверные теги.` };
    }
    const tags = (item.tags as string[]).map(t => t.trim());
    const enName = typeof item.enName === 'string' && item.enName.trim() ? item.enName.trim() : undefined;
    const rawImageUrl = typeof item.imageUrl === 'string' && item.imageUrl.trim() ? item.imageUrl.trim() : undefined;
    const imageUrl = rawImageUrl && (/^https?:\/\//iu.test(rawImageUrl) || rawImageUrl.startsWith('/portraits/') || rawImageUrl.startsWith('/api/img?u=') || rawImageUrl.startsWith('/api/community-portraits/'))
      ? rawImageUrl
      : undefined;
    const imageStyle = item.imageStyle === 'card' || item.imageStyle === 'wide' || item.imageStyle === 'portrait'
      ? item.imageStyle
      : undefined;
    const rawDossier = item.dossier && typeof item.dossier === 'object' ? (item.dossier as Record<string, unknown>) : {};
    const summary = typeof rawDossier.summary === 'string' && rawDossier.summary.trim() ? rawDossier.summary.trim() : tagline;
    const facts = Array.isArray(rawDossier.facts) ? rawDossier.facts.filter((f): f is string => typeof f === 'string' && f.trim().length > 0).slice(0, 5) : [];

    cards.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 64) : `card-${index + 1}`,
      name,
      ...(enName ? { enName } : {}),
      tagline,
      accentColor,
      tags,
      dossier: { summary, facts },
      ...(imageUrl ? { imageUrl } : {}),
      ...(imageStyle ? { imageStyle } : {}),
    });
  }

  const rawMeta = payload.meta;
  const allowedKinds = new Set(['anime', 'tv', 'movie', 'game', 'person', 'other']);
  const meta: Deck['meta'] = rawMeta && typeof rawMeta === 'object' ? {
    ...(typeof (rawMeta as Record<string, unknown>).kind === 'string' && allowedKinds.has((rawMeta as Record<string, unknown>).kind as string)
      ? { kind: (rawMeta as Record<string, unknown>).kind as string }
      : {}),
    ...(typeof (rawMeta as Record<string, unknown>).enTheme === 'string'
      ? { enTheme: ((rawMeta as Record<string, unknown>).enTheme as string).slice(0, 100) }
      : {}),
    ...(typeof (rawMeta as Record<string, unknown>).fandomSlug === 'string' && /^[a-z0-9-]+$/u.test((rawMeta as Record<string, unknown>).fandomSlug as string)
      ? { fandomSlug: (rawMeta as Record<string, unknown>).fandomSlug as string }
      : {}),
  } : undefined;

  return { title: rawTitle, cards, ...(meta && Object.keys(meta).length ? { meta } : {}) };
}

export function isDuplicateCommunityTitle(title: string): boolean {
  const norm = normalizeTitle(title);
  for (const s of submissions.values()) {
    if (normalizeTitle(s.title) === norm) return true;
  }
  for (const d of publishedDecks.values()) {
    if (normalizeTitle(d.title) === norm) return true;
  }
  return false;
}

export async function createSubmission(input: {
  title: string;
  cards: CharacterCard[];
  meta?: Deck['meta'];
}): Promise<CommunitySubmission> {
  const submission: CommunitySubmission = {
    id: randomUUID(),
    title: input.title,
    cards: input.cards,
    ...(input.meta ? { meta: input.meta } : {}),
    submittedAt: new Date().toISOString(),
    status: 'pending',
  };
  submissions.set(submission.id, submission);
  await persistSubmissions();
  return submission;
}

// ─── Зеркалирование портретов ────────────────────────────────────────────────

const extByContentType: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

const contentTypeByExt: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
};

function resolveUpstreamUrl(imageUrl: string): string | null {
  if (imageUrl.startsWith('/api/img?u=')) {
    try {
      return new URL(imageUrl, 'https://local.invalid').searchParams.get('u');
    } catch {
      return null;
    }
  }
  if (/^https?:\/\//iu.test(imageUrl)) return imageUrl;
  return null;
}

async function mirrorSinglePortrait(deckId: string, index: number, card: CharacterCard): Promise<CharacterCard> {
  const imageUrl = card.imageUrl;
  if (!imageUrl) return card;
  if (imageUrl.startsWith('/portraits/') || imageUrl.startsWith('/api/community-portraits/')) return card;

  const upstream = resolveUpstreamUrl(imageUrl);
  if (!upstream) return { ...card, imageUrl: undefined, imageStyle: undefined };

  const safeUrl = await validateSafeImageUrl(upstream);
  if (!safeUrl) return { ...card, imageUrl: undefined, imageStyle: undefined };

  try {
    const response = await fetch(safeUrl.toString(), {
      redirect: 'follow',
      signal: AbortSignal.timeout(MIRROR_TIMEOUT_MS),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      },
    });
    if (!response.ok) return { ...card, imageUrl: undefined, imageStyle: undefined };
    const ct = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() || '';
    if (!ct.startsWith('image/')) return { ...card, imageUrl: undefined, imageStyle: undefined };
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.byteLength || buffer.byteLength > MAX_IMAGE_BYTES) {
      return { ...card, imageUrl: undefined, imageStyle: undefined };
    }
    const ext = extByContentType[ct] || 'jpg';
    const filename = `${index}.${ext}`;
    const deckFolder = path.join(portraitsDir, deckId);
    await mkdir(deckFolder, { recursive: true });
    await writeFile(path.join(deckFolder, filename), buffer);
    return {
      ...card,
      imageUrl: `/api/community-portraits/${deckId}/${filename}`,
      imageStyle: card.imageStyle || 'portrait',
    };
  } catch {
    return { ...card, imageUrl: undefined, imageStyle: undefined };
  }
}

async function mirrorDeckPortraits(deckId: string, cards: CharacterCard[]): Promise<CharacterCard[]> {
  const results = new Array<CharacterCard>(cards.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, cards.length) }, async () => {
      while (cursor < cards.length) {
        const index = cursor++;
        results[index] = await mirrorSinglePortrait(deckId, index, cards[index]!);
      }
    }),
  );
  return results;
}

function makeUniqueDeckId(title: string): string {
  const base = slugify(title);
  let candidate = base;
  let suffix = 2;
  while (publishedDecks.has(candidate)) {
    candidate = `${base}-${suffix++}`;
  }
  return candidate;
}

// ─── CRUD для заявок и опубликованных колод ─────────────────────────────────

export function listPublishedCommunityDecks(): CommunityDeck[] {
  return [...publishedDecks.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

export function listPendingSubmissions(): CommunitySubmission[] {
  return [...submissions.values()].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
}

export function getAdminCounts(): { pendingCount: number; publishedCount: number } {
  return { pendingCount: submissions.size, publishedCount: publishedDecks.size };
}

export async function publishDirectDeck(input: {
  title: string;
  cards: CharacterCard[];
  meta?: Deck['meta'];
}): Promise<CommunityDeck> {
  const id = makeUniqueDeckId(input.title);
  const mirroredCards = await mirrorDeckPortraits(id, input.cards);
  const deck: CommunityDeck = {
    id,
    title: input.title,
    cardCount: mirroredCards.length,
    cards: mirroredCards,
    ...(input.meta ? { meta: input.meta } : {}),
    publishedAt: new Date().toISOString(),
  };
  publishedDecks.set(id, deck);
  await persistDecks();
  return deck;
}

export async function approveSubmission(id: string, titleOverride?: string): Promise<CommunityDeck | null> {
  const submission = submissions.get(id);
  if (!submission) return null;
  const finalTitle = titleOverride?.trim() && titleOverride.trim().length >= 2
    ? titleOverride.trim().slice(0, 80)
    : submission.title;
  const deck = await publishDirectDeck({
    title: finalTitle,
    cards: submission.cards,
    meta: submission.meta,
  });
  submissions.delete(id);
  await persistSubmissions();
  return deck;
}

export async function updateSubmissionCardPhoto(
  id: string,
  cardId: string,
  imageUrl: string,
): Promise<CommunitySubmission | null> {
  const submission = submissions.get(id);
  if (!submission) return null;
  const idx = submission.cards.findIndex(card => card.id === cardId);
  if (idx < 0) return null;
  const nextCards = submission.cards.slice();
  nextCards[idx] = { ...nextCards[idx]!, imageUrl, imageStyle: nextCards[idx]!.imageStyle || 'portrait' };
  const updated: CommunitySubmission = { ...submission, cards: nextCards };
  submissions.set(id, updated);
  await persistSubmissions();
  return updated;
}

export async function rejectSubmission(id: string): Promise<boolean> {
  if (!submissions.delete(id)) return false;
  await persistSubmissions();
  return true;
}

export async function deleteCommunityDeck(id: string): Promise<boolean> {
  if (!publishedDecks.delete(id)) return false;
  await persistDecks();
  if (/^[a-z0-9-]+$/u.test(id)) {
    await rm(path.join(portraitsDir, id), { recursive: true, force: true }).catch(() => {});
  }
  return true;
}

export async function readCommunityPortrait(deckId: string, file: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!/^[a-z0-9-]+$/u.test(deckId) || !/^\d+\.(?:avif|gif|jpe?g|png|webp)$/iu.test(file)) {
    return null;
  }
  const target = path.resolve(portraitsDir, deckId, file);
  const rootPrefix = `${path.resolve(portraitsDir)}${path.sep}`;
  if (!target.startsWith(rootPrefix)) return null;
  try {
    const buffer = await readFile(target);
    const ext = path.extname(file).slice(1).toLowerCase();
    return { buffer, contentType: contentTypeByExt[ext] || 'application/octet-stream' };
  } catch {
    return null;
  }
}
