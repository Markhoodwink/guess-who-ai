import type { CharacterCard, Deck } from '../../types.js';

export type PresetRow = readonly [name: string, group: string, tagline: string, summary: string, facts: readonly [string, string, string], extraTags?: readonly [string, string], enName?: string];
const palette = ['#60a5fa', '#f59e0b', '#f87171', '#34d399', '#a78bfa', '#2dd4bf'];
const slug = (value: string) => value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
const knownEnglishNames: Record<string, string> = {
  'Лайт Ягами':'Light Yagami','L':'L (Death Note)','Рюк':'Ryuk','Миса Аманэ':'Misa Amane','Ниар':'Near','Мелло':'Mello','Рем':'Rem (Death Note)','Соитиро Ягами':'Soichiro Yagami','Тота Мацуда':'Touta Matsuda','Теру Миками':'Teru Mikami','Кёсукэ Хигути':'Kyosuke Higuchi','Сюити Аидзава':'Shuichi Aizawa','Ватари':'Watari','Киёми Такада':'Kiyomi Takada','Наоми Мисора':'Naomi Misora','Рэй Пенбер':'Raye Penber',
  'Наруто Удзумаки':'Naruto Uzumaki','Саске Учиха':'Sasuke Uchiha','Сакура Харуно':'Sakura Haruno','Какаси Хатакэ':'Kakashi Hatake','Хината Хьюга':'Hinata Hyuga','Сикамару Нара':'Shikamaru Nara','Рок Ли':'Rock Lee','Итачи Учиха':'Itachi Uchiha','Обито Учиха':'Obito Uchiha','Пейн':'Pain (Naruto)','Мадара Учиха':'Madara Uchiha','Джирайя':'Jiraiya (Naruto)','Цунаде':'Tsunade','Орочимару':'Orochimaru','Минато Намикадзе':'Minato Namikaze','Гаара':'Gaara',
  'Декстер Морган':'Dexter Morgan','Дебора Морган':'Debra Morgan','Гарри Морган':'Harry Morgan','Рита Беннетт':'Rita Bennett','Анхель Батиста':'Angel Batista','Винс Масука':'Vince Masuka','Мария ЛаГуэрта':'Maria LaGuerta','Джеймс Доакс':'James Doakes','Джоуи Куинн':'Joey Quinn','Брайан Мозер':'Brian Moser','Артур Митчелл':'Arthur Mitchell','Лайла Уэст':'Lila West','Мигель Прадо':'Miguel Prado','Ханна Маккей':'Hannah McKay','Харрисон Морган':'Harrison Morgan','Фрэнк Ланди':'Frank Lundy',
  'Фродо Бэггинс':'Frodo Baggins','Сэмуайз Гэмджи':'Samwise Gamgee','Мерри':'Meriadoc Brandybuck','Пиппин':'Peregrin Took','Арагорн':'Aragorn','Боромир':'Boromir','Эовин':'Éowyn','Фарамир':'Faramir','Леголас':'Legolas','Гимли':'Gimli','Галадриэль':'Galadriel','Элронд':'Elrond','Арвен':'Arwen','Гэндальф':'Gandalf','Саруман':'Saruman','Голлум':'Gollum',
  'Гарри Поттер':'Harry Potter','Гермиона Грейнджер':'Hermione Granger','Рон Уизли':'Ron Weasley','Альбус Дамблдор':'Albus Dumbledore','Минерва Макгонагалл':'Minerva McGonagall','Драко Малфой':'Draco Malfoy','Северус Снейп':'Severus Snape','Лорд Волан-де-Морт':'Lord Voldemort','Рубеус Хагрид':'Rubeus Hagrid','Луна Лавгуд':'Luna Lovegood','Сириус Блэк':'Sirius Black','Ремус Люпин':'Remus Lupin','Джинни Уизли':'Ginny Weasley','Беллатриса Лестрейндж':'Bellatrix Lestrange','Невилл Долгопупс':'Neville Longbottom','Добби':'Dobby',
  'Тони Старк':'Tony Stark','Стив Роджерс':'Steve Rogers','Тор':'Thor (Marvel)','Наташа Романофф':'Natasha Romanoff','Брюс Бэннер':'Bruce Banner','Клинт Бартон':'Clint Barton','Питер Паркер':'Peter Parker','Доктор Стрэндж':'Doctor Strange','Т’Чалла':'T’Challa','Кэрол Дэнверс':'Carol Danvers','Локи':'Loki (Marvel)','Сэм Уилсон':'Sam Wilson','Скотт Лэнг':'Scott Lang','Ванда Максимофф':'Wanda Maximoff','Ник Фьюри':'Nick Fury','Танос':'Thanos',
  'Арья Старк':'Arya Stark','Санса Старк':'Sansa Stark','Джон Сноу':'Jon Snow','Эддард Старк':'Eddard Stark','Бран Старк':'Bran Stark','Робб Старк':'Robb Stark','Тирион Ланнистер':'Tyrion Lannister','Серсея Ланнистер':'Cersei Lannister','Тайвин Ланнистер':'Tywin Lannister','Дейенерис Таргариен':'Daenerys Targaryen','Джорах Мормонт':'Jorah Mormont','Джейме Ланнистер':'Jaime Lannister','Бриенна Тарт':'Brienne of Tarth','Петир Бейлиш':'Petyr Baelish','Сэмвелл Тарли':'Samwell Tarly','Игритт':'Ygritte'
};

export function makeDeck(id: string, theme: string, category: string, rows: readonly PresetRow[], enNames: Record<string, string> = {}): Deck {
  const groups = [...new Set(rows.map(row => row[1]))];
  const colorByGroup = new Map(groups.map((group, index) => [group, palette[index % palette.length]]));
  const cards: CharacterCard[] = rows.map(([name, group, tagline, summary, facts, extraTags, enName], index) => ({
    id: `${id}-${String(index + 1).padStart(2, '0')}-${slug(name)}`,
    name, enName: enName || enNames[name] || knownEnglishNames[name], tagline, accentColor: colorByGroup.get(group)!, tags: [group, ...(extraTags ?? ['Персонаж', 'Канон'])],
    dossier: { summary, facts: [...facts] }
  }));
  return { id, theme, category, cards };
}
