import { createServer } from 'node:http';
import { config } from 'dotenv';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { presetDecks } from './data/presetDecks.js';
import { cacheDeck, getCachedDeck } from './services/deckCache.js';
import { applyDeckColors, generateDeck, replaceDeckCard } from './services/deckGenerator.js';
import { attachRoomHandlers } from './services/rooms.js';
import type { CharacterCard, Deck } from './types.js';

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: '*' } });
attachRoomHandlers(io);
const here = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(here, '../.env') });
const port = Number(process.env.PORT) || 3001;
app.use(cors());
app.use(express.json({ limit: '128kb' }));
app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/decks/presets', (_req, res) => res.json({ decks: presetDecks }));
app.post('/api/decks/generate', async (req, res) => {
  const theme = typeof req.body?.theme === 'string' ? req.body.theme.trim() : '';
  if (theme.length < 2 || theme.length > 80) return res.status(400).json({ error: 'Тема должна содержать от 2 до 80 символов.' });
  const forceRefresh = req.body?.forceRefresh === true;
  const cached = getCachedDeck(theme);
  if (cached && !forceRefresh) return res.json({ deck: cached, cached: true });
  try {
    const generated = await generateDeck(theme);
    await cacheDeck(theme, generated.deck);
    return res.json({ deck: generated.deck, cached: false, source: generated.model });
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
  try {
    const generated = await replaceDeckCard({ theme, existingNames, rejectedName: target.name, existingGroups, tagPatternHint: target.tags });
    const remainingIds = new Set((cards as CharacterCard[]).filter((_card, index) => index !== targetIndex).map(card => card.id));
    const baseId = generated.card.name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 48) || 'personazh';
    let cardId = baseId;
    let suffix = 2;
    while (remainingIds.has(cardId)) cardId = `${baseId}-${suffix++}`;
    const updatedCards = (cards as CharacterCard[]).slice();
    updatedCards[targetIndex] = { ...generated.card, id: cardId };
    const coloredCards = applyDeckColors(updatedCards);
    const newCard = coloredCards[targetIndex];
    const cached = getCachedDeck(theme);
    if (deckId.startsWith('ai-') || cached) {
      const updatedDeck: Deck = { id: deckId || cached?.id || `ai-${baseId}`, theme, cards: coloredCards };
      await cacheDeck(theme, updatedDeck);
    }
    return res.json({ card: newCard, cards: coloredCards, source: generated.model });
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
