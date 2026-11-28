import { createServer } from 'node:http';
import { config } from 'dotenv';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import gameOfThronesPreset from './data/gameOfThrones.js';
import { breakingBad, dexter, lotr, theBoys } from './data/presets/cinemaAndFantasy.js';
import { harryPotter, marvel } from './data/presets/legacy.js';
import { presetDecks } from './data/presetDecks.js';
import { cardPools, getPoolSummaries, pickReplacementFromPool, rollPoolDeck } from './data/pools/index.js';
import { cacheDeck, getCachedDeck } from './services/deckCache.js';
import { applyDeckColors, generateDeck, replaceDeckCard } from './services/deckGenerator.js';
import { attachRoomHandlers } from './services/rooms.js';
import { applyCatalogPortraits } from './services/portraitService.js';
import { findNextPortraitPhoto, resolveAiDeckPortraits } from './services/aiPortraitResolver.js';
import { fetchProxiedImage } from './services/imageProxy.js';
import {
  approveSubmission,
  checkAdminPassword,
  createSubmission,
  deleteCommunityDeck,
  getAdminCounts,
  isDuplicateCommunityTitle,
  listPendingSubmissions,
  listPublishedCommunityDecks,
  publishDirectDeck,
  readCommunityPortrait,
  rejectSubmission,
  updateSubmissionCardPhoto,
  validateCommunityDeckPayload,
} from './services/communityStore.js';
import type { CharacterCard, Deck } from './types.js';

const app = express();
app.set('trust proxy', 1);
const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: '*' } });
attachRoomHandlers(io);
const here = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(here, '../.env') });
const port = Number(process.env.PORT) || 3001;
const aiRequestWindows = new Map<string, number[]>();
const aiRateLimitMessage = 'Слишком много ИИ-генераций за короткое время. Подождите пару минут или выберите готовую базу.';
function allowSlidingWindow(req: express.Request, bucket: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const windowStart = now - windowMs;
  const key = `${bucket}:${req.ip || req.socket.remoteAddress || 'unknown'}`;
  const active = (aiRequestWindows.get(key) || []).filter(timestamp => timestamp > windowStart);
  if (active.length >= limit) {
    aiRequestWindows.set(key, active);
    return false;
  }
  active.push(now);
  aiRequestWindows.set(key, active);
  if (aiRequestWindows.size > 1000) {
    for (const [storedKey, timestamps] of aiRequestWindows) {
      if (!timestamps.some(timestamp => timestamp > windowStart)) aiRequestWindows.delete(storedKey);
    }
  }
  return true;
}
function allowAiRequest(req: express.Request, bucket: string, limit: number): boolean {
  return allowSlidingWindow(req, bucket, limit, 10 * 60_000);
}
function isAdminRateLimited(req: express.Request): boolean {
  const now = Date.now();
  const windowStart = now - 15 * 60_000;
  const key = `admin-fail:${req.ip || req.socket.remoteAddress || 'unknown'}`;
  const active = (aiRequestWindows.get(key) || []).filter(timestamp => timestamp > windowStart);
  aiRequestWindows.set(key, active);
  return active.length >= 10;
}
function recordAdminFailure(req: express.Request): void {
  allowSlidingWindow(req, 'admin-fail', 100, 15 * 60_000);
}
function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction): void {
  if (isAdminRateLimited(req)) {
    res.status(429).json({ error: 'Слишком много неудачных попыток входа. Попробуйте через 15 минут.' });
    return;
  }
  const password = typeof req.headers['x-admin-password'] === 'string' ? req.headers['x-admin-password'] : undefined;
  const status = checkAdminPassword(password);
  if (status === 'not_configured') {
    res.status(503).json({ error: 'Админ-панель не настроена на сервере.' });
    return;
  }
  if (status === 'invalid') {
    recordAdminFailure(req);
    res.status(401).json({ error: 'Неверный пароль администратора.' });
    return;
  }
  next();
}
app.use(cors());
app.use(express.json({ limit: '512kb' }));
app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/img', async (req, res) => {
  const rawUrl = typeof req.query.u === 'string' ? req.query.u : '';
  if (!rawUrl) return res.status(400).send('Missing url');
  const image = await fetchProxiedImage(rawUrl);
  if (!image) return res.status(404).send('Image unavailable');
  res.setHeader('Content-Type', image.contentType);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.send(image.buffer);
});
app.get('/api/decks/presets', (_req, res) => res.json({
  decks: presetDecks.map(deck => {
    const cards = applyCatalogPortraits(deck.id, deck.cards);
    const previewImages = cards.map(card => card.imageUrl).filter((url): url is string => Boolean(url)).slice(0, 2);
    return { ...deck, cards, previewImages };
  })
}));
const legacyPoolDecks = new Map<string, Deck>([
  ['game-of-thrones', gameOfThronesPreset],
  ['harry-potter', harryPotter],
  ['marvel', marvel],
  ['marvel-mcu', marvel],
  ['lotr', lotr],
  ['breaking-bad', breakingBad],
  ['the-boys', theBoys],
  ['dexter', dexter],
]);
app.get('/api/decks/:deckId', (req, res, next) => {
  const legacyDeck = legacyPoolDecks.get(req.params.deckId);
  if (!legacyDeck) return next();
  const cards = applyCatalogPortraits(legacyDeck.id, legacyDeck.cards);
  const previewImages = cards.map(card => card.imageUrl).filter((url): url is string => Boolean(url)).slice(0, 2);
  return res.json({ deck: { ...legacyDeck, poolId: legacyDeck.id, cards, previewImages } });
});
app.get('/api/pools', async (_req, res) => res.json({ pools: await getPoolSummaries() }));
app.post('/api/pools/:poolId/roll', async (req, res) => {
  const count = req.body?.count === 24 ? 24 : 16;
  const normalizedPoolId = req.params.poolId === 'marvel-mcu' ? 'marvel' : req.params.poolId;
  const deck = await rollPoolDeck(normalizedPoolId, count);
  if (!deck) return res.status(404).json({ error: 'База карточек не найдена.' });
  return res.json({ deck });
});
app.post('/api/decks/generate', async (req, res) => {
  const theme = typeof req.body?.theme === 'string' ? req.body.theme.trim() : '';
  if (theme.length < 2 || theme.length > 80) return res.status(400).json({ error: 'Тема должна содержать от 2 до 80 символов.' });
  const forceRefresh = req.body?.forceRefresh === true;
  const count = req.body?.count === 24 ? 24 : 16;
  const cached = getCachedDeck(theme, count);
  if (cached && !forceRefresh) {
    let deck = cached;
    try {
      deck = await resolveAiDeckPortraits(cached);
      await cacheDeck(theme, deck, count);
    } catch (error) {
      console.warn('[AI] Ошибка обновления портретов кэшированной колоды:', error instanceof Error ? error.message : String(error));
    }
    return res.json({ deck, cached: true });
  }
  if (!allowAiRequest(req, 'generate', 12)) return res.status(429).json({ error: aiRateLimitMessage });
  try {
    const generated = await generateDeck(theme, count);
    const deck = generated.deck;
    await cacheDeck(theme, deck, count);
    return res.json({ deck, cached: false, source: generated.model });
  } catch (error) {
    const status = typeof error === 'object' && error && 'status' in error ? Number(error.status) : 502;
    const message = error instanceof Error ? error.message : 'Не удалось создать колоду.';
    return res.status(status >= 400 && status < 600 ? status : 502).json({ error: message });
  }
});
app.post('/api/decks/replace-card', async (req, res) => {
  const theme = typeof req.body?.theme === 'string' ? req.body.theme.trim() : '';
  const deckId = typeof req.body?.deckId === 'string' ? req.body.deckId : '';
  const cardId = typeof req.body?.cardId === 'string' ? req.body.cardId.trim() : '';
  const cards = req.body?.cards;
  const requestedPoolId = typeof req.body?.poolId === 'string' ? req.body.poolId : cardPools.find(pool => deckId.startsWith(`pool-${pool.id}-`))?.id;
  if (theme.length < 2 || theme.length > 80) return res.status(400).json({ error: 'Тема должна содержать от 2 до 80 символов.' });
  if (!cardId) return res.status(400).json({ error: 'Не указана карточка для замены.' });
  if (!Array.isArray(cards) || !cards.length || !cards.every((card: Partial<CharacterCard>) => card && typeof card.id === 'string' && typeof card.name === 'string' && Array.isArray(card.tags))) {
    return res.status(400).json({ error: 'Не удалось проверить карточки колоды.' });
  }
  const targetIndex = cards.findIndex((card: CharacterCard) => card.id === cardId);
  if (targetIndex < 0) return res.status(400).json({ error: 'Карточка для замены не найдена в колоде.' });
  const target = cards[targetIndex] as CharacterCard;
  const existingNames = (cards as CharacterCard[]).map(card => card.name).filter(name => typeof name === 'string');
  const existingGroups = [...new Set((cards as CharacterCard[]).map(card => card.tags?.[0]).filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0))];
  if (requestedPoolId) {
    const replacement = await pickReplacementFromPool(requestedPoolId, existingNames);
    if (replacement) {
      const updatedCards = (cards as CharacterCard[]).slice();
      updatedCards[targetIndex] = { ...replacement, id: target.id };
      const coloredCards = applyDeckColors(updatedCards);
      return res.json({ card: coloredCards[targetIndex], cards: coloredCards, source: 'База игры' });
    }
    return res.status(400).json({ error: 'В базе не осталось свободных карточек для замены.' });
  }
  if (!allowAiRequest(req, 'replace', 25)) return res.status(429).json({ error: aiRateLimitMessage });
  try {
    const rawMeta = req.body?.meta;
    const allowedKinds = new Set(['anime', 'tv', 'movie', 'game', 'person', 'other']);
    const meta: Deck['meta'] = rawMeta && typeof rawMeta === 'object' ? {
      ...(typeof rawMeta.kind === 'string' && allowedKinds.has(rawMeta.kind) ? { kind: rawMeta.kind } : {}),
      ...(typeof rawMeta.enTheme === 'string' ? { enTheme: rawMeta.enTheme.slice(0, 100) } : {}),
      ...(typeof rawMeta.fandomSlug === 'string' && /^[a-z0-9-]+$/u.test(rawMeta.fandomSlug) ? { fandomSlug: rawMeta.fandomSlug } : {})
    } : undefined;
    const excludeImageUrls = (cards as CharacterCard[])
      .map(card => card.imageUrl)
      .filter((url): url is string => typeof url === 'string' && url.length > 0);
    const generated = await replaceDeckCard({ theme, meta, existingNames, rejectedName: target.name, existingGroups, tagPatternHint: target.tags, excludeImageUrls });
    const remainingIds = new Set((cards as CharacterCard[]).filter((_card, index) => index !== targetIndex).map(card => card.id));
    const baseId = generated.card.name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 48) || 'personazh';
    let cardId = baseId;
    let suffix = 2;
    while (remainingIds.has(cardId)) cardId = `${baseId}-${suffix++}`;
    const updatedCards = (cards as CharacterCard[]).slice();
    updatedCards[targetIndex] = { ...generated.card, id: cardId };
    const coloredCards = applyDeckColors(updatedCards);
    const resultCards = coloredCards;
    const newCard = resultCards[targetIndex];
    const deckSize = req.body?.count === 24 || coloredCards.length > 16 ? 24 : 16;
    const cached = getCachedDeck(theme, deckSize);
    if (deckId.startsWith('ai-') || cached) {
      const updatedDeck: Deck = { id: deckId || cached?.id || `ai-${baseId}`, theme, ...(meta ? { meta } : cached?.meta ? { meta: cached.meta } : {}), cards: resultCards };
      await cacheDeck(theme, updatedDeck, deckSize);
    }
    return res.json({ card: newCard, cards: resultCards, source: generated.model });
  } catch (error) {
    const status = typeof error === 'object' && error && 'status' in error ? Number(error.status) : 502;
    const message = error instanceof Error ? error.message : 'Не удалось заменить карточку.';
    return res.status(status >= 400 && status < 600 ? status : 502).json({ error: message });
  }
});
app.post('/api/decks/next-photo', async (req, res) => {
  const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const enName = typeof req.body?.enName === 'string' ? req.body.enName.trim() : undefined;
  const excludeUrls = Array.isArray(req.body?.excludeUrls)
    ? req.body.excludeUrls.filter((url: unknown): url is string => typeof url === 'string' && url.length > 0).slice(0, 100)
    : [];
  if (!name && !enName) return res.status(400).json({ error: 'Не указано имя карточки для поиска фото.' });
  try {
    const imageUrl = await findNextPortraitPhoto({ topic, name, enName, excludeUrls });
    if (!imageUrl) {
      return res.status(404).json({ error: 'Больше не удалось найти других подходящих фото.' });
    }
    return res.json({ imageUrl });
  } catch (error) {
    console.warn('[Portraits] Ошибка поиска следующего фото:', error instanceof Error ? error.message : String(error));
    return res.status(502).json({ error: 'Не удалось загрузить другое фото.' });
  }
});
app.get('/api/community-portraits/:deckId/:file', async (req, res) => {
  const portrait = await readCommunityPortrait(req.params.deckId, req.params.file);
  if (!portrait) return res.status(404).send('Not found');
  res.setHeader('Content-Type', portrait.contentType);
  res.setHeader('Cache-Control', 'public, max-age=2592000');
  return res.send(portrait.buffer);
});
app.get('/api/community/decks', (_req, res) => {
  const decks = listPublishedCommunityDecks().map(deck => ({
    ...deck,
    previewImages: deck.cards.map(card => card.imageUrl).filter((url): url is string => Boolean(url)).slice(0, 2),
  }));
  return res.json({ decks });
});
app.post('/api/community/submit', async (req, res) => {
  if (!allowSlidingWindow(req, 'community-submit', 5, 60 * 60_000)) {
    return res.status(429).json({ error: 'Слишком много заявок. Попробуйте позже.' });
  }
  const parsed = validateCommunityDeckPayload(req.body);
  if ('error' in parsed) return res.status(400).json({ error: parsed.error });
  if (isDuplicateCommunityTitle(parsed.title)) {
    return res.status(409).json({ error: 'Колода с таким названием уже опубликована или ждёт проверки.' });
  }
  const submission = await createSubmission(parsed);
  return res.status(201).json({ ok: true, id: submission.id });
});
app.post('/api/admin/verify', requireAdmin, (_req, res) => {
  return res.json({ ok: true, ...getAdminCounts() });
});
app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  return res.json({ submissions: listPendingSubmissions(), published: listPublishedCommunityDecks() });
});
app.post('/api/admin/submissions/:id/approve', requireAdmin, async (req, res) => {
  const titleOverride = typeof req.body?.title === 'string' ? req.body.title : undefined;
  const deck = await approveSubmission(String(req.params.id), titleOverride);
  if (!deck) return res.status(404).json({ error: 'Заявка не найдена.' });
  return res.json({ ok: true, deck });
});
app.post('/api/admin/submissions/:id/card-photo', requireAdmin, async (req, res) => {
  const cardId = typeof req.body?.cardId === 'string' ? req.body.cardId.trim() : '';
  const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : '';
  if (!cardId || !imageUrl) return res.status(400).json({ error: 'Не указаны карточка или адрес фото.' });
  const submission = await updateSubmissionCardPhoto(String(req.params.id), cardId, imageUrl);
  if (!submission) return res.status(404).json({ error: 'Заявка или карточка не найдена.' });
  return res.json({ ok: true, submission });
});
app.post('/api/admin/submissions/:id/reject', requireAdmin, async (req, res) => {
  const removed = await rejectSubmission(String(req.params.id));
  if (!removed) return res.status(404).json({ error: 'Заявка не найдена.' });
  return res.json({ ok: true });
});
app.post('/api/admin/publish-direct', requireAdmin, async (req, res) => {
  const parsed = validateCommunityDeckPayload(req.body);
  if ('error' in parsed) return res.status(400).json({ error: parsed.error });
  const deck = await publishDirectDeck(parsed);
  return res.status(201).json({ ok: true, deck });
});
app.delete('/api/admin/decks/:id', requireAdmin, async (req, res) => {
  const removed = await deleteCommunityDeck(String(req.params.id));
  if (!removed) return res.status(404).json({ error: 'Колода не найдена.' });
  return res.json({ ok: true });
});
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
const clientDist = path.resolve(here, '../../client/dist');
app.use(express.static(clientDist));
app.get('*', (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
httpServer.listen(port, () => console.log(`Server listening on http://localhost:${port}`));
