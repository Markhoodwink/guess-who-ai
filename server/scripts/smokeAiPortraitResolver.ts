import { resolveAiDeckPortraits } from '../src/services/aiPortraitResolver.js';
import type { CharacterCard, Deck } from '../src/types.js';

type Sample = {
  id: string;
  theme: string;
  meta: NonNullable<Deck['meta']>;
  people: Array<[name: string, enName: string]>;
  required?: number;
};

const samples: Sample[] = [
  {
    id: 'smoke-stranger-things', theme: 'Очень странные дела',
    meta: { kind: 'tv', enTheme: 'Stranger Things', fandomSlug: 'strangerthings' },
    people: [
      ['Одиннадцать', 'Eleven'], ['Майк Уилер', 'Mike Wheeler'], ['Дастин Хендерсон', 'Dustin Henderson'],
      ['Лукас Синклер', 'Lucas Sinclair'], ['Уилл Байерс', 'Will Byers'], ['Джим Хоппер', 'Jim Hopper']
    ]
  },
  {
    id: 'smoke-attack-on-titan', theme: 'Атака титанов',
    meta: { kind: 'anime', enTheme: 'Attack on Titan', fandomSlug: '' },
    people: [
      ['Эрен Йегер', 'Eren Yeager'], ['Микаса Аккерман', 'Mikasa Ackerman'], ['Армин Арлерт', 'Armin Arlert'],
      ['Леви Аккерман', 'Levi Ackerman'], ['Эрвин Смит', 'Erwin Smith'], ['Ханджи Зоэ', 'Hange Zoë']
    ]
  },
  {
    id: 'smoke-footballers', theme: 'Футболисты',
    meta: { kind: 'person', enTheme: 'Footballers', fandomSlug: '' }, required: 7,
    people: [
      ['Лионель Месси', 'Lionel Messi'], ['Криштиану Роналду', 'Cristiano Ronaldo'], ['Пеле', 'Pelé'], ['Диего Марадона', 'Diego Maradona'],
      ['Зинедин Зидан', 'Zinedine Zidane'], ['Роналдо', 'Ronaldo'], ['Андрес Иньеста', 'Andrés Iniesta'], ['Хави', 'Xavi']
    ]
  },
  {
    id: 'smoke-cat-breeds', theme: 'Породы кошек',
    meta: { kind: 'other', enTheme: 'Cat breeds', fandomSlug: '' },
    people: [
      ['Персидская кошка', 'Persian cat'], ['Мейн-кун', 'Maine Coon'], ['Сиамская кошка', 'Siamese cat'],
      ['Британская короткошёрстная', 'British Shorthair'], ['Русская голубая', 'Russian Blue'], ['Сфинкс', 'Sphynx']
    ]
  },
  {
    id: 'smoke-sports', theme: 'Виды спорта',
    meta: { kind: 'other', enTheme: 'Sports', fandomSlug: '' }, required: 5,
    people: [
      ['Футбол', 'Association football'], ['Баскетбол', 'Basketball'], ['Хоккей', 'Ice hockey'],
      ['Теннис', 'Tennis'], ['Плавание', 'Swimming'], ['Бокс', 'Boxing']
    ]
  },
  {
    id: 'smoke-mlp', theme: 'My Little Pony',
    meta: { kind: 'tv', enTheme: 'My Little Pony', fandomSlug: '' }, required: 3,
    people: [
      ['Эпплджек', 'Applejack'], ['Спайк', 'Spike'], ['Дискорд', 'Discord'], ['Большой Макинтош', 'Big Macintosh']
    ]
  },
  {
    id: 'smoke-fortnite', theme: 'фортнайт скины',
    meta: { kind: 'game', enTheme: 'Fortnite', fandomSlug: 'fortnite' }, required: 5,
    people: [
      ['Джоунси', 'Jonesy'], ['Дрифт', 'Drift'], ['Банан', 'Peely'],
      ['Рысь', 'Lynx'], ['Рейдер-изгой', 'Renegade Raider'], ['Ледяной король', 'Ice King']
    ]
  },
  {
    id: 'smoke-bcs', theme: 'Лучше звоните Солу',
    meta: { kind: 'tv', enTheme: 'Better Call Saul', fandomSlug: 'breakingbad' }, required: 6,
    people: [
      ['Джимми Макгилл', 'Jimmy McGill'], ['Ким Уэкслер', 'Kim Wexler'], ['Майк Эрмантраут', 'Mike Ehrmantraut'],
      ['Густаво Фринг', 'Gustavo Fring'], ['Начо Варга', 'Nacho Varga'], ['Лало Саламанка', 'Lalo Salamanca']
    ]
  },
  {
    id: 'smoke-nationalities', theme: 'разные национальности',
    meta: { kind: 'other', enTheme: 'Nationalities', fandomSlug: '' }, required: 5,
    people: [
      ['Японцы', 'Japanese people'], ['Итальянцы', 'Italians'], ['Французы', 'French people'],
      ['Бразильцы', 'Brazilians'], ['Немцы', 'Germans'], ['Мексиканцы', 'Mexicans']
    ]
  },
  {
    id: 'smoke-fruits', theme: 'тропические фрукты',
    meta: { kind: 'other', enTheme: 'Tropical fruits', fandomSlug: '' }, required: 5,
    people: [
      ['Лонган', 'Longan'], ['Манго', 'Mango'], ['Личи', 'Lychee'],
      ['Рамбутан', 'Rambutan'], ['Дуриан', 'Durian'], ['Питахайя', 'Dragon fruit']
    ]
  },
  {
    id: 'smoke-cat-memes', theme: 'смешные котики',
    meta: { kind: 'other', enTheme: 'Funny cat memes', fandomSlug: '' }, required: 3,
    people: [
      ['Грампи Кэт', 'Grumpy Cat'], ['Нян-кэт', 'Nyan Cat'],
      ['Кот-плакса', 'Crying Cat meme'], ['Кот за столом', 'Smudge the Cat']
    ]
  },
  {
    id: 'smoke-inedible-24', theme: 'самые вкусные на вид несъедобные вещи',
    meta: { kind: 'other', enTheme: '', fandomSlug: '' }, required: 16,
    people: [
      ['Мыло ручной работы', 'handmade soap'], ['Гель для душа', 'shower gel'],
      ['Бомбочка для ванны', 'bath bomb'], ['Свеча-пирожное', 'candle cake'],
      ['Ластик-пончик', 'donut eraser'], ['Брелок-макарон', 'macaron keychain'],
      ['Чехол-бургер', 'burger phone case'], ['Подушка-зефир', 'marshmallow pillow'],
      ['Кресло-печенье', 'cookie chair'], ['Коврик-пицца', 'pizza rug'],
      ['Слайм-мороженое', 'ice cream slime'], ['Пенопластовый торт', 'foam cake'],
      ['Восковой фрукт', 'wax fruit'], ['Стеклянный леденец', 'glass candy'],
      ['Глиняный круассан', 'clay croissant'], ['Магнит-суши', 'sushi magnet'],
      ['Скрепка-макарон', 'macaron paper clip'], ['Ручка-мороженое', 'ice cream pen'],
      ['Блокнот-вафля', 'waffle notebook'], ['Закладка-шоколад', 'chocolate bookmark'],
      ['Копилка-арбуз', 'watermelon piggy bank'], ['Ночник-кекс', 'cupcake night light'],
      ['Салфетка-тортилья', 'tortilla napkin'], ['Мыло-пирожное', 'pastry soap']
    ]
  }
];

function makeDeck(sample: Sample): Deck {
  const cards: CharacterCard[] = sample.people.map(([name, enName], index) => ({
    id: `${sample.id}-${index + 1}`, name, enName, tagline: 'Узнаваемый пример', accentColor: '#60a5fa',
    tags: ['Общая группа', 'Различающий признак', 'Игровая роль'], dossier: { summary: 'Карточка для проверки разрешения портрета.', facts: [] }
  }));
  return { id: sample.id, theme: sample.theme, meta: sample.meta, cards };
}

function duplicateImageUrls(cards: CharacterCard[]): string[] {
  const seen = new Map<string, string>();
  const duplicates = new Set<string>();
  for (const card of cards) {
    if (!card.imageUrl) continue;
    const rawUrl = card.imageUrl.startsWith('/api/img?u=')
      ? new URL(card.imageUrl, 'https://local.invalid').searchParams.get('u') || card.imageUrl
      : card.imageUrl;
    const url = new URL(rawUrl, 'https://local.invalid');
    const segments = url.pathname.split('/');
    const filename = decodeURIComponent([...segments].reverse().find(part => /\.(?:avif|gif|jpe?g|png|webp)$/iu.test(part)) || segments[segments.length - 1] || '').replace(/^\d+px-/iu, '').toLocaleLowerCase('en');
    const urlKey = url.pathname === '/th' || url.pathname.startsWith('/th/') ? `url:${url.hostname}${url.pathname}${url.search}` : `url:${url.hostname}${url.pathname}`;
    const keys = filename ? [urlKey.toLocaleLowerCase('en'), `file:${filename}`] : [urlKey.toLocaleLowerCase('en')];
    for (const key of keys) {
      const previous = seen.get(key);
      if (previous) duplicates.add(key);
      else seen.set(key, card.id);
    }
  }
  return [...duplicates];
}

for (const sample of samples) {
  const startedAt = performance.now();
  const deck = await resolveAiDeckPortraits(makeDeck(sample));
  const elapsed = Math.round(performance.now() - startedAt);
  const resolved = deck.cards.filter(card => card.imageUrl).length;
  const duplicates = duplicateImageUrls(deck.cards);
  console.log(`${sample.theme}: ${resolved}/${deck.cards.length} портретов за ${elapsed} мс; повторов: ${duplicates.length}`);
  if (duplicates.length) throw new Error(`Повторяющиеся изображения в проверке «${sample.theme}».`);
  if (sample.required !== undefined && resolved < sample.required) throw new Error(`Недостаточно портретов для проверки «${sample.theme}»: ${resolved}/${sample.required}.`);
  if (sample.id === 'smoke-footballers') {
    const messiUrl = deck.cards.find(card => card.name === 'Лионель Месси')?.imageUrl;
    const rivals = deck.cards.filter(card => ['Роналдо', 'Андрес Иньеста', 'Хави'].includes(card.name));
    if (messiUrl && rivals.some(card => card.imageUrl === messiUrl)) throw new Error('Портрет Месси ошибочно назначен другому футболисту.');
  }
  if (sample.id === 'smoke-mlp') {
    const badUrlPattern = /(?:Jack_Rose|Applejohn|Spike_Lee|Spike_Jonze|Discord_screenshot|SPIKE_ATGM|AppleJack_main_menu|MacII|Computer_macintosh|Donald_Trump|Spike_Spiegel)/iu;
    for (const card of deck.cards) {
      console.log(`  MLP: ${card.name} -> ${card.imageUrl || '(монограмма)'}`);
      if (card.imageUrl && badUrlPattern.test(card.imageUrl)) {
        throw new Error(`Нерелевантный портрет омонима для «${card.name}»: ${card.imageUrl}`);
      }
    }
  }
  if (sample.id === 'smoke-fortnite' || sample.id === 'smoke-bcs' || sample.id === 'smoke-nationalities' || sample.id === 'smoke-fruits' || sample.id === 'smoke-cat-memes' || sample.id === 'smoke-inedible-24') {
    for (const card of deck.cards) {
      console.log(`  ${sample.id}: ${card.name} -> ${card.imageUrl || '(монограмма)'}`);
    }
  }
  if (sample.id === 'smoke-fruits') {
    const longan = deck.cards.find(card => card.name === 'Лонган')?.imageUrl || '';
    if (/(?:Long_An|province|city|map)/iu.test(longan)) {
      throw new Error(`Нерелевантный портрет для Лонгана: ${longan}`);
    }
  }
  if (sample.id === 'smoke-cat-memes') {
    for (const card of deck.cards) {
      if (card.imageUrl && /(?:Tarde|Pynchon|Lot_49|book|cover)/iu.test(card.imageUrl)) {
        throw new Error(`Нерелевантный портрет омонима для «${card.name}»: ${card.imageUrl}`);
      }
    }
  }
}
