import { createServer } from 'node:http';
import { config } from 'dotenv';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { presetDecks } from './data/presetDecks.js';
import { cardPools, getPoolSummaries, pickReplacementFromPool, rollPoolDeck } from './data/pools/index.js';
import { cacheDeck, getCachedDeck } from './services/deckCache.js';
import { applyDeckColors, generateDeck, replaceDeckCard } from './services/deckGenerator.js';
import { attachRoomHandlers } from './services/rooms.js';
import { applyCatalogPortraits } from './services/portraitService.js';
import { resolveAiDeckPortraits } from './services/aiPortraitResolver.js';
import { fetchProxiedImage } from './services/imageProxy.js';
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
function allowAiRequest(req: express.Request, bucket: string, limit: number): boolean {
  const now = Date.now();
  const windowStart = now - 10 * 60_000;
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
app.use(cors());
app.use(express.json({ limit: '128kb' }));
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
app.get('/api/decks/presets', (_req, res) => res.json({ decks: presetDecks.map(deck => ({ ...deck, cards: applyCatalogPortraits(deck.id, deck.cards) })) }));
app.get('/api/pools', async (_req, res) => res.json({ pools: await getPoolSummaries() }));
app.post('/api/pools/:poolId/roll', async (req, res) => {
  const count = req.body?.count === 24 ? 24 : 16;
  const deck = await rollPoolDeck(req.params.poolId, count);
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
    const generated = await replaceDeckCard({ theme, meta, existingNames, rejectedName: target.name, existingGroups, tagPatternHint: target.tags });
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
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
const clientDist = path.resolve(here, '../../client/dist');
app.use(express.static(clientDist));
app.get('*', (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
httpServer.listen(port, () => console.log(`Server listening on http://localhost:${port}`));
