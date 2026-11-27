import type { CharacterCard, Deck } from '../types.js';
import { resolveAiDeckPortraits } from './aiPortraitResolver.js';

type Provider = 'custom' | 'gemini' | 'openrouter' | 'groq';
type TokenUsage = { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number };
type Candidate = {
  provider: Provider;
  model: string;
  apiKey: string;
  endpoint: string;
  tokenField: 'max_tokens' | 'max_completion_tokens';
  tokenLimit: number;
  timeoutMs?: number;
  temperature?: number;
  reasoningEffort?: string;
  headers?: Record<string, string>;
};

const cooldownUntil = new Map<string, number>();
const factionPalette = ['#60A5FA', '#F59E0B', '#F87171', '#34D399', '#A78BFA', '#2DD4BF', '#FB923C', '#F472B8'];
const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const placeholderTags = new Set(['неприменимо', 'не применимо', 'нет', 'нд', 'н/д', 'неизвестно', 'другое']);
const canonScopeRule = 'Строго запрещены кроссоверы, камео и гостевые персонажи из других игр, фильмов или вселенных — только оригинальные каноничные персонажи указанной темы.';
const distinctNamesRule = 'Не повторяй одного персонажа под коротким и полным именами (например, «Зурин» и «Иван Зурин»), в клонированных или альтернативных вариантах в скобках («Джессика» и «Джессика (инопланетная)») или под тавтологичными именами («Константин Костя»).';
const slug = (value: string) => value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 48) || 'personazh';
const normalize = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е').replace(/\s+/gu, ' ');

function canonicalCharacterName(value: string): string {
  return normalize(value.replace(/\s*\([^()]*\)\s*$/u, '').replace(/\s+/gu, ' '));
}

function characterNameTokens(value: string): string[] {
  return canonicalCharacterName(value).split(/[\s-]+/u).filter(Boolean);
}

export function isDuplicateCharacterName(candidateName: string, acceptedNames: string[]): boolean {
  const candidate = canonicalCharacterName(candidateName);
  if (!candidate) return false;
  const candidateTokens = characterNameTokens(candidateName);
  return acceptedNames.some(acceptedName => {
    const accepted = canonicalCharacterName(acceptedName);
    if (!accepted) return false;
    if (candidate === accepted) return true;
    const acceptedTokens = characterNameTokens(acceptedName);
    return candidateTokens.length === 1 && candidateTokens[0].length >= 4 && acceptedTokens.length > 1 && acceptedTokens.includes(candidateTokens[0])
      || acceptedTokens.length === 1 && acceptedTokens[0].length >= 4 && candidateTokens.length > 1 && candidateTokens.includes(acceptedTokens[0]);
  });
}

class DeckQualityError extends Error {}

const systemPrompt = `Создай колоду для игры «Угадай кто?» по заданной теме. Ответ — только JSON: {"theme":string,"subtitle":string,"kind":"anime"|"tv"|"movie"|"game"|"person"|"other","enTheme":string,"fandomSlug":string,"cards":[{"name":string,"enName":string,"tagline":string,"tags":[string,string,string]}]}. Не включай id, accentColor, summary или facts.
Сначала определи, что именно обозначает тема. Для франшизы создай список известных канонических персонажей; для темы о людях — соответствующих людей. Если запрошены занятия, хобби, профессии, виды спорта, блюда, фрукты, породы, марки, предметы, явления или места (например, «необычные хобби», «виды спорта», «фрукты»), карточками должны быть ТОЛЬКО сами эти сущности (например, Хоббихорсинг, Экстремальная глажка, Спидкубинг, Геокэшинг), а не персонажи фильмов/книг, спортсмены или знаменитости. Для тем про мемы, интернет-культуру и смешных животных используй ТОЛЬКО реальные известные мемы с точным английским поисковым запросом в enName (например, Grumpy Cat, Nyan Cat, Keyboard Cat, Bongo Cat, Maxwell the Cat, Polite Cat, Crying Cat meme, Pop Cat, Smudge the Cat) — никогда не выдумывай случайных «Кот-Химик» или «Наруто-кот».
Составь полный список заранее: имена строго уникальны, не добавляй статистов/выдумки и не выдавай псевдоним или альтер-эго за отдельную карточку. Последние карточки должны быть так же узнаваемы, как первые.
Используй реальные названия и имена, привычные русским игрокам. enName — каноническое английское имя человека/персонажа/сущности либо пустая строка для местной темы.
Пиши по-русски. Укажи каноническое название темы на английском в enTheme, либо пустую строку для местных русских тем. fandomSlug — точный английский поддомен Fandom, если у темы есть вики по франшизе, иначе пустая строка. subtitle — короткая русская подпись к теме. У каждой карточки ровно 3 коротких повторяемых полезных тега. Первый тег — группа, фракция, жанр или тип. Для людей и персонажей tags[1] обозначает пол или вид; для животных, предметов, спорта, еды, мест и других не-людей tags[1] — реальное различающее свойство (например, «Командный»/«Одиночный», «Короткошёрстная»/«Длинношёрстная», «Зимний»/«Летний»). tags[2] — роль, архетип или другой конкретный признак. Не используй «Не применимо», «Нет», «Н/Д», «Неизвестно», «Другое» и любые пустые заглушки. Первый тег должен делить карточки на 3–5 осмысленных общих групп. tagline из 2–4 слов даёт индивидуальную подсказку и не повторяет имя.`;

function commaList(value: string | undefined, fallback: string[]): string[] {
  const items = value?.split(',').map(item => item.trim()).filter(Boolean);
  return items?.length ? [...new Set(items)] : fallback;
}

function getCandidates(): Candidate[] {
  const candidates: Candidate[] = [];
  const customBaseUrl = process.env.CUSTOM_AI_BASE_URL?.trim().replace(/\/+$/u, '');
  const customApiKey = process.env.CUSTOM_AI_API_KEY?.trim();
  const allowExternalFallback = process.env.ALLOW_EXTERNAL_FALLBACK?.trim().toLowerCase() === 'true';

  if (customBaseUrl && customApiKey) {
    const endpoint = /\/chat\/completions$/iu.test(customBaseUrl) ? customBaseUrl : `${customBaseUrl}/chat/completions`;
    const configuredReasoning = process.env.CUSTOM_AI_REASONING_EFFORT === undefined ? 'none' : process.env.CUSTOM_AI_REASONING_EFFORT.trim().toLowerCase();
    const reasoningEffort = configuredReasoning && configuredReasoning !== 'off' ? configuredReasoning : undefined;
    const customDefault = process.env.CUSTOM_AI_MODEL?.trim() ? [process.env.CUSTOM_AI_MODEL.trim()] : ['deepseek-v4.1-flash-1017', 'gpt-6-luna'];
    for (const model of commaList(process.env.CUSTOM_AI_MODELS, customDefault)) {
      candidates.push({ provider: 'custom', model, apiKey: customApiKey, endpoint, tokenField: 'max_tokens', tokenLimit: 6500, temperature: 0.3, ...(reasoningEffort ? { reasoningEffort } : {}) });
    }
  }
  if (customApiKey && !allowExternalFallback) {
    return candidates;
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    const models = commaList(process.env.GEMINI_MODELS, ['gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen']);
    for (const model of models) {
      const hydrogen = model === 'gemini-4-hydrogen';
      const thinkingFlash = model === 'gemini-3.8-flash' || model === 'gemini-3.6-flash';
      candidates.push({ provider: 'gemini', model, apiKey: geminiKey, endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', tokenField: 'max_tokens', tokenLimit: 4500, ...(hydrogen ? {} : { temperature: 0.3 }), ...(hydrogen || thinkingFlash ? { reasoningEffort: 'low' } : {}) });
    }
  }

  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (openRouterKey) {
    const models = commaList(process.env.OPENROUTER_MODELS, ['baidu/ernie-5.5-flash-preview:free', 'nvidia/nemotron-3-ultra-550b-a55b:free', 'google/gemma-4-31b-it:free']).map(model => model.endsWith(':free') ? model : `${model}:free`);
    for (const model of models) candidates.push({
      provider: 'openrouter', model, apiKey: openRouterKey,
      endpoint: 'https://openrouter.ai/api/v1/chat/completions', tokenField: 'max_tokens', tokenLimit: 4500, temperature: 0.35,
      ...(model.toLowerCase().includes('nemotron') || model.toLowerCase().includes('ernie') ? { reasoningEffort: 'low' } : {}),
      headers: { 'HTTP-Referer': 'http://localhost:3001', 'X-Title': 'Guess Who AI' }
    });
  }

  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    const defaultModels = [...new Set([process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-120b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b'])];
    const models = commaList(process.env.GROQ_MODELS, defaultModels);
    for (const model of models) {
      const configured = process.env.GROQ_REASONING_EFFORT?.trim().toLowerCase();
      const reasoningEffort = configured === 'off' ? undefined : configured || (model.toLowerCase().includes('gpt-oss') ? 'low' : model.toLowerCase().includes('qwen3') ? 'none' : undefined);
      candidates.push({ provider: 'groq', model, apiKey: groqKey, endpoint: 'https://api.groq.com/openai/v1/chat/completions', tokenField: 'max_completion_tokens', tokenLimit: 3600, temperature: 0.35, ...(reasoningEffort ? { reasoningEffort } : {}) });
    }
  }
  return candidates;
}

export function applyDeckColors(cards: CharacterCard[]): CharacterCard[] {
  if (!cards.length) return cards;
  const tagValueSets = [0, 1, 2].map(index => new Set(cards.map(card => normalize(card.tags[index] || ''))));
  let colorIndex = tagValueSets[0].size >= 2 && tagValueSets[0].size <= 6 ? 0 : -1;
  if (colorIndex < 0) {
    const choices = tagValueSets.map((values, index) => ({ index, count: values.size })).filter(choice => choice.count >= 2 && choice.count <= 6).sort((a, b) => Math.abs(a.count - 4) - Math.abs(b.count - 4) || a.index - b.index);
    colorIndex = choices[0]?.index ?? 0;
  }
  const values = [...tagValueSets[colorIndex]].sort((a, b) => a.localeCompare(b, 'ru'));
  const colors = new Map(values.map((value, index) => [value, factionPalette[index % factionPalette.length]]));
  return cards.map(card => ({ ...card, accentColor: colors.get(normalize(card.tags[colorIndex] || '')) || factionPalette[0] }));
}

function sanitizeTagline(rawTagline: unknown, tags: string[]): string {
  const raw = typeof rawTagline === 'string' ? rawTagline : '';
  const cleaned = raw
    .replace(/\s+/gu, ' ')
    .replace(/^[\s.,;:!?«»"'—–-]+|[\s.,;:!?«»"'—–-]+$/gu, '')
    .trim();
  if (!cleaned) return tags.slice(0, 2).join(', ');
  const words = cleaned.split(/\s+/u).filter(Boolean);
  let result = words.length > 6 || cleaned.length > 56 ? words.slice(0, 5).join(' ') : cleaned;
  while (result.length > 56 && result.includes(' ')) {
    result = result.slice(0, result.lastIndexOf(' ')).trim();
  }
  return result.length > 56 ? result.slice(0, 56).trim() : result;
}

function normalizeCardTags(rawTags: unknown, cardName: string): { tags: string[]; hasFiller: boolean } {
  if (!Array.isArray(rawTags)) throw new DeckQualityError(`В карточке «${cardName}» отсутствуют теги.`);
  const seen = new Set<string>();
  const validRussian: string[] = [];
  for (const raw of rawTags) {
    if (!nonEmpty(raw)) continue;
    const tag = raw.trim().replace(/\p{L}/u, letter => letter.toLocaleUpperCase('ru'));
    if (!/\p{Script=Cyrillic}/u.test(tag)) continue;
    const key = normalize(tag);
    if (seen.has(key)) continue;
    seen.add(key);
    validRussian.push(tag);
  }
  const nonFiller = validRussian.filter(tag => !placeholderTags.has(normalize(tag)));
  if (nonFiller.length >= 2) {
    return { tags: nonFiller.slice(0, 3), hasFiller: false };
  }
  if (validRussian.length < 2) {
    throw new DeckQualityError(`В карточке «${cardName}» должно быть минимум два разных русских тега.`);
  }
  return { tags: validRussian.slice(0, 3), hasFiller: true };
}

function parseDeck(content: string, theme: string, targetCount: 16 | 24): Deck {
  const cleaned = content.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?\s*/gi, '').replace(/```/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new DeckQualityError('Модель не вернула JSON-объект.');
  let parsed: unknown;
  try { parsed = JSON.parse(cleaned.slice(start, end + 1)); }
  catch { throw new DeckQualityError('Модель вернула некорректный JSON.'); }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as { cards?: unknown }).cards)) throw new DeckQualityError('В ответе нет списка карточек.');
  const payload = parsed as Record<string, unknown>;

  const unique: Array<{ item: Record<string, unknown>; name: string }> = [];
  for (const [index, raw] of ((parsed as { cards: unknown[] }).cards).entries()) {
    if (!raw || typeof raw !== 'object') throw new DeckQualityError(`Карточка ${index + 1} заполнена неверно.`);
    const item = raw as Record<string, unknown>;
    if (!nonEmpty(item.name)) throw new DeckQualityError(`В карточке ${index + 1} нет имени.`);
    const name = item.name.replace(/\s+\([A-Za-z][A-Za-z0-9\s.'’\-]*\)\s*$/u, '').trim();
    const duplicateIndex = unique.findIndex(card => isDuplicateCharacterName(name, [card.name]));
    if (duplicateIndex >= 0) {
      const previousName = unique[duplicateIndex].name;
      const previousTokens = characterNameTokens(previousName);
      const candidateTokens = characterNameTokens(name);
      if (previousTokens.length === 1 && previousTokens[0].length >= 4 && candidateTokens.length > 1 && candidateTokens.includes(previousTokens[0])) {
        unique[duplicateIndex] = { item, name };
      }
      continue;
    }
    unique.push({ item, name });
  }
  if (unique.length < targetCount) throw new DeckQualityError(`Модель вернула ${unique.length} из ${targetCount} уникальных карточек.`);

  let fillerCardCount = 0;
  const normalized = unique.slice(0, targetCount).map(({ item, name }) => {
    const { tags, hasFiller } = normalizeCardTags(item.tags, name);
    if (hasFiller) fillerCardCount += 1;
    const enName = typeof item.enName === 'string' ? item.enName.trim() : '';
    const tagline = sanitizeTagline(item.tagline, tags);
    return { name, enName, tagline, tags };
  });
  if (fillerCardCount > Math.floor(normalized.length / 2)) {
    throw new DeckQualityError('Большинство карточек содержит пустые теги-заглушки.');
  }

  const groupCounts = new Map<string, number>();
  for (const card of normalized) {
    const group = normalize(card.tags[0]);
    groupCounts.set(group, (groupCounts.get(group) || 0) + 1);
  }
  if (groupCounts.size > 6) {
    const mostFrequent = new Set([...groupCounts.entries()].sort(([a, ac], [b, bc]) => bc - ac || a.localeCompare(b, 'ru')).slice(0, 5).map(([group]) => group));
    for (const card of normalized) if (!mostFrequent.has(normalize(card.tags[0]))) card.tags[0] = 'Другие';
  }

  const taglineCounts = new Map<string, number>();
  for (const card of normalized) {
    const tagline = normalize(card.tagline).replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/gu, ' ').trim();
    taglineCounts.set(tagline, (taglineCounts.get(tagline) || 0) + 1);
  }
  if ([...taglineCounts.values()].some(count => count >= 4)) throw new DeckQualityError('Слишком много карточек с одинаковым якорем.');
  const allText = normalized.flatMap(card => [card.name, card.tagline, ...card.tags]).join(' ');
  const cyrillicCount = allText.match(/\p{Script=Cyrillic}/gu)?.length || 0;
  const letterCount = allText.match(/\p{L}/gu)?.length || 0;
  if (letterCount > 0 && cyrillicCount / letterCount < 0.65) throw new DeckQualityError('В колоде слишком много текста не на русском языке.');

  const usedIds = new Set<string>();
  const cards: CharacterCard[] = normalized.map(card => {
    const base = slug(card.name);
    let id = base;
    let suffix = 2;
    while (usedIds.has(id)) id = `${base}-${suffix++}`;
    usedIds.add(id);
    return { id, name: card.name, ...(card.enName ? { enName: card.enName } : {}), tagline: card.tagline, accentColor: factionPalette[0], tags: card.tags, dossier: { summary: card.tagline, facts: [] } };
  });
  const allowedKinds = new Set(['anime', 'tv', 'movie', 'game', 'person', 'other']);
  const meta = {
    kind: typeof payload.kind === 'string' && allowedKinds.has(payload.kind) ? payload.kind : 'other',
    enTheme: typeof payload.enTheme === 'string' ? payload.enTheme.trim() : '',
    fandomSlug: typeof payload.fandomSlug === 'string' && /^[a-z0-9-]+$/u.test(payload.fandomSlug) ? payload.fandomSlug : ''
  };
  return { id: `ai-${slug(theme)}`, theme, meta, cards: applyDeckColors(cards) };
}

function cardProperties() {
  return {
    name: { type: 'string' }, enName: { type: 'string' }, tagline: { type: 'string' }, tags: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'string' } }
  };
}

function schemaFormat(name: string, schema: Record<string, unknown>) {
  return { type: 'json_schema', json_schema: { name, strict: true, schema } };
}

const deckSchema: Record<string, unknown> = {
  type: 'object', additionalProperties: false, required: ['theme', 'subtitle', 'kind', 'enTheme', 'fandomSlug', 'cards'], properties: {
    theme: { type: 'string' }, subtitle: { type: 'string' }, kind: { type: 'string', enum: ['anime', 'tv', 'movie', 'game', 'person', 'other'] }, enTheme: { type: 'string' }, fandomSlug: { type: 'string' },
    cards: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'enName', 'tagline', 'tags'], properties: cardProperties() } }
  }
};
const replacementSchema: Record<string, unknown> = {
  type: 'object', additionalProperties: false, required: ['name', 'enName', 'tagline', 'tags'], properties: cardProperties()
};

function parseSingleCard(content: string, theme: string, existingNames: string[], rejectedName: string): CharacterCard {
  const cleaned = content.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?\s*/gi, '').replace(/```/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new DeckQualityError('Модель не вернула карточку в формате JSON.');
  let parsed: unknown;
  try { parsed = JSON.parse(cleaned.slice(start, end + 1)); }
  catch { throw new DeckQualityError('Модель вернула некорректный JSON карточки.'); }
  if (!parsed || typeof parsed !== 'object') throw new DeckQualityError('Модель вернула неверную карточку.');
  const item = parsed as Record<string, unknown>;
  if (!nonEmpty(item.name) || !Array.isArray(item.tags)) throw new DeckQualityError('Карточка заполнена не полностью.');
  const name = item.name.replace(/\s+\([A-Za-z][A-Za-z0-9\s.'’\-]*\)\s*$/u, '').trim();
  if (isDuplicateCharacterName(name, [...existingNames, rejectedName])) throw new DeckQualityError('Модель повторила уже существующего персонажа.');
  const { tags, hasFiller } = normalizeCardTags(item.tags, name);
  if (hasFiller) throw new DeckQualityError('Новая карточка содержит пустой тег-заглушку.');
  let tagline = sanitizeTagline(item.tagline, tags);
  if (normalizePhraseForTagline(tagline) === normalizePhraseForTagline(name)) {
    tagline = tags.slice(0, 2).join(', ');
  }
  const enName = typeof item.enName === 'string' ? item.enName.trim() : '';
  const allText = [name, tagline, ...tags].join(' ');
  const cyrillicCount = allText.match(/\p{Script=Cyrillic}/gu)?.length || 0;
  const letterCount = allText.match(/\p{L}/gu)?.length || 0;
  if (letterCount > 0 && cyrillicCount / letterCount < 0.65) throw new DeckQualityError('В карточке слишком много текста не на русском языке.');
  return { id: `ai-${slug(name)}`, name, ...(enName ? { enName } : {}), tagline, accentColor: factionPalette[0], tags, dossier: { summary: tagline, facts: [] } };
}

function normalizePhraseForTagline(value: string): string { return normalize(value).replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/gu, ' ').trim(); }

function failureLog(candidate: Candidate, status: number | string, finishReason: unknown, message: string): void {
  console.error('Сбой генерации колоды', JSON.stringify({ provider: candidate.provider, model: candidate.model, status, finish_reason: finishReason ?? null, error: message }));
}

function responseInfo(body: string): { message: string; finishReason: unknown } {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: unknown } | string; choices?: Array<{ finish_reason?: unknown }> };
    const message = typeof parsed.error === 'string' ? parsed.error : typeof parsed.error?.message === 'string' ? parsed.error.message : body;
    return { message, finishReason: parsed.choices?.[0]?.finish_reason ?? null };
  } catch { return { message: body, finishReason: null }; }
}

async function send(candidate: Candidate, system: string, user: string, schemaName: string, schema: Record<string, unknown>, mode: 'structured' | 'json' | 'plain' | 'custom-json' | 'custom-json-no-reasoning', timeoutMs: number): Promise<Response> {
  const messages = [{ role: 'system', content: system }, { role: 'user', content: user }];
  const base: Record<string, unknown> = { model: candidate.model, messages, [candidate.tokenField]: candidate.tokenLimit };
  const body = mode === 'structured'
    ? { ...base, ...(candidate.temperature === undefined ? {} : { temperature: candidate.temperature }), ...(candidate.reasoningEffort ? { reasoning_effort: candidate.reasoningEffort } : {}), response_format: schemaFormat(schemaName, schema) }
    : mode === 'custom-json'
      ? { ...base, ...(candidate.temperature === undefined ? {} : { temperature: candidate.temperature }), ...(candidate.reasoningEffort ? { reasoning_effort: candidate.reasoningEffort } : {}), response_format: { type: 'json_object' } }
      : mode === 'custom-json-no-reasoning'
        ? { ...base, ...(candidate.temperature === undefined ? {} : { temperature: candidate.temperature }), response_format: { type: 'json_object' } }
    : mode === 'json'
      ? { ...base, response_format: { type: 'json_object' } }
      : base;
  const headers = { Authorization: `Bearer ${candidate.apiKey}`, 'Content-Type': 'application/json', ...candidate.headers };
  const effectiveTimeoutMs = Math.max(45_000, timeoutMs);
  return fetch(candidate.endpoint, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(effectiveTimeoutMs) });
}

async function requestCandidate(candidate: Candidate, system: string, user: string, schemaName: string, schema: Record<string, unknown>, timeoutMs: number): Promise<{ content: string; usage?: TokenUsage }> {
  let response: Response;
  const candidateTimeout = Math.max(45_000, candidate.provider === 'custom' && candidate.tokenLimit === 9500 ? 55_000 : timeoutMs);
  const deadline = Date.now() + candidateTimeout;
  const attempt = (mode: 'structured' | 'json' | 'plain' | 'custom-json' | 'custom-json-no-reasoning') => send(candidate, system, user, schemaName, schema, mode, Math.max(45_000, deadline - Date.now()));
  try {
    response = candidate.provider === 'custom' ? await attempt('custom-json') : await attempt('structured');
    if (response.status === 400 && candidate.provider === 'custom') {
      const details = await response.text().catch(() => '');
      failureLog(candidate, 400, null, `Ошибка JSON-режима: ${details.slice(0, 240)}`);
      response = await attempt('custom-json-no-reasoning');
      if (response.status === 400) {
        const fallbackDetails = await response.text().catch(() => '');
        failureLog(candidate, 400, null, `Ошибка JSON-режима без reasoning_effort: ${fallbackDetails.slice(0, 240)}`);
        response = await attempt('plain');
      }
    } else if (response.status === 400) {
      const details = await response.text().catch(() => '');
      failureLog(candidate, 400, null, `Ошибка структурированного формата: ${details.slice(0, 240)}`);
      response = await attempt('json');
      if (response.status === 400) {
        const fallbackDetails = await response.text().catch(() => '');
        failureLog(candidate, 400, null, `Ошибка JSON-режима: ${fallbackDetails.slice(0, 240)}`);
        response = await attempt('plain');
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Сетевая ошибка.';
    failureLog(candidate, 'сеть', null, message);
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      cooldownUntil.set(`${candidate.provider}:${candidate.model}`, Date.now() + 180_000);
    }
    throw error;
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const info = responseInfo(body);
    failureLog(candidate, response.status, info.finishReason, info.message.slice(0, 300));
    const now = Date.now();
    const key = `${candidate.provider}:${candidate.model}`;
    if (response.status === 429) cooldownUntil.set(key, now + 65_000);
    if ([401, 402, 403, 404].includes(response.status)) cooldownUntil.set(key, now + 10 * 60_000);
    if ([502, 503, 504].includes(response.status)) cooldownUntil.set(key, now + 180_000);
    const error = new Error(info.message || `HTTP ${response.status}`);
    Object.assign(error, { status: response.status });
    throw error;
  }

  let payload: { choices?: Array<{ message?: { content?: unknown }; finish_reason?: unknown }>; usage?: TokenUsage };
  try { payload = await response.json() as typeof payload; }
  catch (error) {
    const message = 'Ответ провайдера не является корректным JSON.';
    failureLog(candidate, response.status, null, message);
    throw new DeckQualityError(message);
  }
  const finishReason = payload.choices?.[0]?.finish_reason ?? null;
  const content = payload.choices?.[0]?.message?.content;
  try {
    if (typeof content !== 'string') throw new DeckQualityError('Провайдер вернул пустой ответ.');
    return { content, usage: payload.usage };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Провайдер вернул пустой ответ.';
    failureLog(candidate, response.status, finishReason, message);
    throw new DeckQualityError(message);
  }
}

function rateLimitError(waitMs: number): Error & { status: number } {
  const seconds = Math.max(1, Math.ceil(waitMs / 1000));
  return Object.assign(new Error(`Слишком много запросов к ИИ. Подождите около ${seconds} сек. и попробуйте снова.`), { status: 429 });
}

async function runCascade<T>(theme: string, system: string, user: string, schemaName: string, schema: Record<string, unknown>, tokenLimit: (candidate: Candidate) => number, timeoutMs: number, parse: (content: string) => T): Promise<{ result: T; provider: Provider; model: string; usage?: TokenUsage }> {
  const candidates = getCandidates();
  if (!candidates.length) {
    throw Object.assign(new Error('На сервере не настроен ни один API-ключ (CUSTOM_AI_BASE_URL и CUSTOM_AI_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY или GROQ_API_KEY) в server/.env'), { status: 500 });
  }

  const now = Date.now();
  const active = candidates.filter(candidate => (cooldownUntil.get(`${candidate.provider}:${candidate.model}`) || 0) <= now);
  const byCooldown = [...candidates].sort((a, b) => (cooldownUntil.get(`${a.provider}:${a.model}`) || 0) - (cooldownUntil.get(`${b.provider}:${b.model}`) || 0));
  const ordered = active.length ? active : byCooldown;
  let allRateLimited = true;
  let lastRateLimitMs = 30_000;

  for (const [candidateIndex, candidate] of ordered.entries()) {
    const key = `${candidate.provider}:${candidate.model}`;
    const maxAttempts = candidateIndex === 0 && candidate.provider === 'custom' ? 2 : 1;
    for (let attemptIndex = 0; attemptIndex < maxAttempts; attemptIndex += 1) {
      try {
        const response = await requestCandidate({ ...candidate, tokenLimit: tokenLimit(candidate) }, system, user, schemaName, schema, timeoutMs);
        let result: T;
        try { result = parse(response.content); }
        catch (error) {
          const message = error instanceof Error ? error.message : 'Ответ колоды не прошёл проверку.';
          failureLog(candidate, 'проверка', null, message);
          throw error instanceof DeckQualityError ? error : new DeckQualityError(message);
        }
        cooldownUntil.delete(key);
        return { result, provider: candidate.provider, model: candidate.model, usage: response.usage };
      } catch (error) {
        const status = typeof error === 'object' && error && 'status' in error ? Number(error.status) : 0;
        if (status !== 429) allRateLimited = false;
        else lastRateLimitMs = Math.max(1, (cooldownUntil.get(key) || Date.now() + 30_000) - Date.now());
        if (status === 429 || [401, 402, 403, 404].includes(status)) break;
        if (attemptIndex + 1 < maxAttempts) {
          cooldownUntil.delete(key);
          console.warn(`[AI] Повторный запрос к первой модели ${candidate.provider} / ${candidate.model} после сбоя.`);
        }
      }
    }
  }

  if (allRateLimited) throw rateLimitError(lastRateLimitMs);
  throw Object.assign(new Error('Не удалось создать колоду: все доступные сервисы ИИ временно недоступны. Попробуйте позже.'), { status: 502 });
}

export async function generateDeck(theme: string, count: 16 | 24 = 16): Promise<{ deck: Deck; provider: Provider; model: string }> {
  const targetCount = count === 24 ? 24 : 16;
  const prompt = `${systemPrompt.replace('Выбери 16 самых известных', `Верни ровно ${targetCount} разных канонических персонажей`)}
Форматируй ответ как компактный минифицированный JSON в одну строку, без отступов, переносов строк и лишних пробелов.
${canonScopeRule} ${distinctNamesRule}
tagline — строго 2–4 слова.`;
  const startedAt = Date.now();
  const generated = await runCascade(theme, prompt, `Создай ровно ${targetCount} уникальных канонических персонажей строго по теме «${theme}».`, 'russian_guess_who_deck', deckSchema, candidate => candidate.provider === 'custom' ? targetCount === 24 ? 9500 : 6500 : targetCount === 24 ? candidate.provider === 'openrouter' ? 8000 : candidate.provider === 'gemini' ? 6800 : 5200 : candidate.provider === 'openrouter' ? 6500 : candidate.provider === 'gemini' ? 4500 : 3600, targetCount === 24 ? 55_000 : 45_000, content => parseDeck(content, theme, targetCount));
  try {
    generated.result = await resolveAiDeckPortraits(generated.result);
  } catch (error) {
    console.warn('[AI] Ошибка подбора портретов, возвращаем карточки с монограммами:', error instanceof Error ? error.message : String(error));
  }
  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`[AI] Колода «${theme}» (${targetCount} карт) готова (${generated.provider} / ${generated.model} · ${elapsed}s${formatUsage(generated.usage)})`);
  return { deck: generated.result, provider: generated.provider, model: generated.model };
}

export interface ReplaceDeckCardInput {
  theme: string;
  meta?: Deck['meta'];
  existingNames: string[];
  rejectedName: string;
  existingGroups: string[];
  tagPatternHint?: string[];
  excludeImageUrls?: string[];
}

export async function replaceDeckCard(input: ReplaceDeckCardInput): Promise<{ card: CharacterCard; provider: Provider; model: string }> {
  const startedAt = Date.now();
  const system = `Ты заменяешь одну карточку в русскоязычной колоде «Угадай кто?». Создай ровно одного знакового, широко известного канонического персонажа темы «${input.theme}».
${canonScopeRule} ${distinctNamesRule}
Строго запрещены персонаж «${input.rejectedName}», любое имя из списка уже занятых персонажей и псевдоним/альтер-эго существующего героя. Используй настоящее русское фанатское имя без английского оригинала в скобках и без буквального нелепого перевода.
Контекст франшизы: тип ${input.meta?.kind || 'other'}, английское название «${input.meta?.enTheme || ''}», поддомен Fandom «${input.meta?.fandomSlug || ''}».
Верни только JSON {"name":string,"enName":string,"tagline":string,"tags":[string,string,string]} без id, accentColor, summary и facts. tagline — 2–4 слова, отдельная подсказка, не повторяющая имя. enName — каноническое английское имя персонажа либо пустая строка. tags — ровно 3 коротких русских признака; предпочитай группу из существующих: ${input.existingGroups.join(', ') || 'выбери подходящую группе темы'}. Сохрани структуру тегов по подсказке: ${input.tagPatternHint?.join(' · ') || 'группа, пол, архетип или статус'}.`;
  const user = `Замени персонажа «${input.rejectedName}» в теме «${input.theme}». Имена, которые уже есть на поле: ${input.existingNames.join(', ')}. Не используй ни одного из этих персонажей и не дублируй их под псевдонимом.`;
  const generated = await runCascade(input.theme, system, user, 'russian_guess_who_replacement', replacementSchema, candidate => candidate.provider === 'custom' ? 1500 : candidate.provider === 'openrouter' ? 1200 : 900, 45_000, content => parseSingleCard(content, input.theme, input.existingNames, input.rejectedName));
  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`[AI] Замена карточки «${input.rejectedName}» -> «${generated.result.name}» (${generated.provider} / ${generated.model} · ${elapsed}s${formatUsage(generated.usage)})`);
  let card = generated.result;
  try {
    const resolved = await resolveAiDeckPortraits(
      { id: `ai-${slug(input.theme)}`, theme: input.theme, meta: input.meta, cards: [generated.result] },
      { excludeUrls: input.excludeImageUrls }
    );
    card = resolved.cards[0] ?? generated.result;
  } catch (error) {
    console.warn('[AI] Ошибка подбора портрета при замене карточки, возвращаем монограмму:', error instanceof Error ? error.message : String(error));
  }
  return { card, provider: generated.provider, model: generated.model };
}

function formatUsage(usage?: TokenUsage): string {
  if (!usage || ![usage.total_tokens, usage.prompt_tokens, usage.completion_tokens].some(value => typeof value === 'number')) return '';
  const details = [typeof usage.prompt_tokens === 'number' ? `in: ${usage.prompt_tokens}` : '', typeof usage.completion_tokens === 'number' ? `out: ${usage.completion_tokens}` : ''].filter(Boolean);
  const total = typeof usage.total_tokens === 'number' ? `${usage.total_tokens} tok` : 'tokens';
  return ` · ${total}${details.length ? ` (${details.join(', ')})` : ''}`;
}
