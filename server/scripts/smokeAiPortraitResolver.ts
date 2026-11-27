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
    id: 'smoke-fortnite', theme: 'Фортнайт скины',
    meta: { kind: 'game', enTheme: 'Fortnite', fandomSlug: 'fortnite' }, required: 4,
    people: [
      ['Банан', 'Peely'], ['Джоунси', 'Jonesy'], ['Мидас', 'Midas'],
      ['Карась', 'Fishstick'], ['Бомбистка', 'Brite Bomber'], ['Дрифт', 'Drift']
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
    const url = new URL(card.imageUrl, 'https://local.invalid');
    const segments = url.pathname.split('/');
    const filename = decodeURIComponent([...segments].reverse().find(part => /\.(?:avif|gif|jpe?g|png|webp)$/iu.test(part)) || segments[segments.length - 1] || '').replace(/^\d+px-/iu, '').toLocaleLowerCase('en');
    for (const key of [`url:${url.hostname}${url.pathname}`.toLocaleLowerCase('en'), `file:${filename}`]) {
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
  if (sample.id === 'smoke-fortnite') {
    for (const card of deck.cards) {
      console.log(`  Fortnite: ${card.name} -> ${card.imageUrl || '(монограмма)'}`);
    }
  }
}
