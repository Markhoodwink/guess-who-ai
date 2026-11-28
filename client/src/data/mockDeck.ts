import type { Deck } from '../types';

export const mockDeck: Deck = {
  id: 'game-of-thrones',
  theme: 'Игра престолов',
  category: 'Кино и сериалы',
  poolId: 'game-of-thrones',
  cards: [
    {
      id: 'game-of-thrones-01-арья-старк',
      name: 'Арья Старк',
      enName: 'Arya Stark',
      tagline: 'Безликая наследница',
      accentColor: '#60a5fa',
      tags: ['Старки', 'Женщина', 'Лидер'],
      imageUrl: '/portraits/presets/game-of-thrones-arya-stark.jpg',
      imageStyle: 'portrait',
      dossier: {
        summary: 'Младшая дочь Эддарда Старка проходит обучение у Безликих в Браавосе и возвращается домой.',
        facts: ['Учится у Якен Хгара', 'Носит меч Игла', 'Убивает Короля Ночи']
      }
    },
    {
      id: 'game-of-thrones-02-санса-старк',
      name: 'Санса Старк',
      enName: 'Sansa Stark',
      tagline: 'Королева Севера',
      accentColor: '#60a5fa',
      tags: ['Старки', 'Женщина', 'Лидер'],
      imageUrl: '/portraits/presets/game-of-thrones-sansa-stark.jpg',
      imageStyle: 'portrait',
      dossier: {
        summary: 'Старшая дочь Неда переживает дворцовые интриги и становится правительницей независимого Севера.',
        facts: ['Была заложницей в Королевской Гавани', 'Училась политике у Серсеи и Мизинца', 'Стала королевой Севера']
      }
    },
    {
      id: 'game-of-thrones-03-джон-сноу',
      name: 'Джон Сноу',
      enName: 'Jon Snow',
      tagline: 'Лорд-командующий Севера',
      accentColor: '#60a5fa',
      tags: ['Старки', 'Мужчина', 'Союзник'],
      imageUrl: '/portraits/presets/game-of-thrones-jon-snow.jpg',
      imageStyle: 'portrait',
      dossier: {
        summary: 'Воспитанник Неда Старка вступает в Ночной дозор и объединяет людей против мёртвых.',
        facts: ['Служил лордом-командующим Дозора', 'Его настоящее имя — Эйгон Таргариен', 'Убил Дейенерис после падения столицы']
      }
    },
    {
      id: 'game-of-thrones-04-эддард-старк',
      name: 'Эддард Старк',
      enName: 'Eddard Stark',
      tagline: 'Честь Севера',
      accentColor: '#60a5fa',
      tags: ['Старки', 'Мужчина', 'Лидер'],
      imageUrl: '/portraits/presets/game-of-thrones-eddard-stark.jpg',
      imageStyle: 'portrait',
      dossier: {
        summary: 'Правитель Винтерфелла известен честью и верностью семье.',
        facts: ['Стал десницей короля Роберта', 'Раскрыл тайну детей Серсеи', 'Казнён по приказу Джоффри']
      }
    },
    {
      id: 'game-of-thrones-05-бран-старк',
      name: 'Бран Старк',
      enName: 'Bran Stark',
      tagline: 'Трёхглазый ворон',
      accentColor: '#60a5fa',
      tags: ['Старки', 'Мужчина', 'Лидер'],
      imageUrl: '/portraits/presets/game-of-thrones-bran-stark.jpg',
      imageStyle: 'portrait',
      dossier: {
        summary: 'Младший сын Неда Старка переживает падение с башни и становится ясновидцем.',
        facts: ['Потерял способность ходить', 'Обучался у Трёхглазого ворона', 'Избран королём шести королевств']
      }
    },
    {
      id: 'game-of-thrones-06-робб-старк',
      name: 'Робб Старк',
      enName: 'Robb Stark',
      tagline: 'Король Севера',
      accentColor: '#60a5fa',
      tags: ['Старки', 'Мужчина', 'Лидер'],
      imageUrl: '/portraits/presets/game-of-thrones-robb-stark.jpg',
      imageStyle: 'portrait',
      dossier: {
        summary: 'Старший сын Неда поднимает Север на войну после казни отца.',
        facts: ['Возглавил северян в войне пяти королей', 'Был провозглашён королём Севера', 'Погиб на Красной свадьбе']
      }
    },
    {
      id: 'game-of-thrones-07-тирион-ланнистер',
      name: 'Тирион Ланнистер',
      enName: 'Tyrion Lannister',
      tagline: 'Остроумный десница',
      accentColor: '#f59e0b',
      tags: ['Ланнистеры', 'Мужчина', 'Лидер'],
      imageUrl: '/portraits/presets/game-of-thrones-tyrion-lannister.jpg',
      imageStyle: 'portrait',
      dossier: {
        summary: 'Младший сын Тайвина использует ум и красноречие, чтобы выжить в борьбе за власть.',
        facts: ['Прозван Бесом', 'Защищал Королевскую Гавань в битве на Черноводной', 'Служил десницей Дейенерис']
      }
    },
    {
      id: 'game-of-thrones-08-серсея-ланнистер',
      name: 'Серсея Ланнистер',
      enName: 'Cersei Lannister',
      tagline: 'Королева интриг',
      accentColor: '#f59e0b',
      tags: ['Ланнистеры', 'Женщина', 'Лидер'],
      imageUrl: '/portraits/presets/game-of-thrones-cersei-lannister.jpg',
      imageStyle: 'portrait',
      dossier: {
        summary: 'Королева стремится удержать власть и защитить своих детей любой ценой.',
        facts: ['Мать Джоффри, Мирцеллы и Томмена', 'Уничтожила септу Бейлора взрывом', 'Правила из Красного замка']
      }
    },
    {
      id: 'game-of-thrones-09-тайвин-ланнистер',
      name: 'Тайвин Ланнистер',
      enName: 'Tywin Lannister',
      tagline: 'Глава великого дома',
      accentColor: '#f59e0b',
      tags: ['Ланнистеры', 'Мужчина', 'Союзник'],
      imageUrl: '/portraits/presets/game-of-thrones-tywin-lannister.jpg',
      imageStyle: 'portrait',
      dossier: {
        summary: 'Расчётливый лорд Ланниспорта укрепляет влияние дома Ланнистеров.',
        facts: ['Отец Серсеи, Джейме и Тириона', 'Возглавил войска в битве на Черноводной', 'Убит Тирионом в уборной']
      }
    },
    {
      id: 'game-of-thrones-10-дейенерис-таргариен',
      name: 'Дейенерис Таргариен',
      enName: 'Daenerys Targaryen',
      tagline: 'Мать драконов',
      accentColor: '#f87171',
      tags: ['Таргариены', 'Женщина', 'Союзник'],
      imageUrl: '/portraits/presets/game-of-thrones-daenerys-targaryen.jpg',
      imageStyle: 'portrait',
      dossier: {
        summary: 'Изгнанная наследница Таргариенов собирает армию и возвращается в Вестерос с драконами.',
        facts: ['Получила драконьи яйца на свадьбу', 'Освободила рабов в заливе Работорговцев', 'Погибла от руки Джона Сноу']
      }
    },
    {
      id: 'game-of-thrones-11-джорах-мормонт',
      name: 'Джорах Мормонт',
      enName: 'Jorah Mormont',
      tagline: 'Верный рыцарь',
      accentColor: '#34d399',
      tags: ['Мормонты', 'Мужчина', 'Воин'],
      imageUrl: '/portraits/presets/game-of-thrones-jorah-mormont.jpg',
      imageStyle: 'portrait',
      dossier: {
        summary: 'Изгнанный рыцарь становится преданным советником Дейенерис.',
        facts: ['Сын Джиора Мормонта', 'Служил Дейенерис', 'Погиб в битве за Винтерфелл']
      }
    },
    {
      id: 'game-of-thrones-12-джейме-ланнистер',
      name: 'Джейме Ланнистер',
      enName: 'Jaime Lannister',
      tagline: 'Рыцарь с одной рукой',
      accentColor: '#f59e0b',
      tags: ['Ланнистеры', 'Мужчина', 'Убийца'],
      imageUrl: '/portraits/presets/game-of-thrones-jaime-lannister.jpg',
      imageStyle: 'portrait',
      dossier: {
        summary: 'Знаменитый рыцарь Королевской гвардии проходит путь от пленника до защитника Бриенны и Севера.',
        facts: ['Известен как Цареубийца', 'Лишился правой руки', 'Посвятил Бриенну в рыцари']
      }
    },
    {
      id: 'game-of-thrones-13-бриенна-тарт',
      name: 'Бриенна Тарт',
      enName: 'Brienne of Tarth',
      tagline: 'Рыцарь без страха',
      accentColor: '#a78bfa',
      tags: ['Северяне', 'Женщина', 'Воин'],
      imageUrl: '/portraits/presets/game-of-thrones-brienne-of-tarth.jpg',
      imageStyle: 'portrait',
      dossier: {
        summary: 'Воительница с острова Тарт верна тем, кому дала клятву.',
        facts: ['Служила Ренли Баратеону', 'Защищала Старков', 'Посвящена в рыцари Джейме']
      }
    },
    {
      id: 'game-of-thrones-14-петир-бейлиш',
      name: 'Петир Бейлиш',
      enName: 'Petyr Baelish',
      tagline: 'Хозяин интриг',
      accentColor: '#2dd4bf',
      tags: ['Другие дома', 'Мужчина', 'Союзник'],
      imageUrl: '/portraits/presets/game-of-thrones-petyr-baelish.jpg',
      imageStyle: 'portrait',
      dossier: {
        summary: 'Мизинец поднимается от скромного происхождения к власти через сделки и манипуляции.',
        facts: ['Вырос в Долине Аррен', 'Служил мастером над монетой', 'Казнён Арьей в Винтерфелле']
      }
    },
    {
      id: 'game-of-thrones-15-сэмвелл-тарли',
      name: 'Сэмвелл Тарли',
      enName: 'Samwell Tarly',
      tagline: 'Учёный дозорный',
      accentColor: '#60a5fa',
      tags: ['Ночной дозор', 'Мужчина', 'Союзник'],
      imageUrl: '/portraits/presets/game-of-thrones-samwell-tarly.jpg',
      imageStyle: 'portrait',
      dossier: {
        summary: 'Друг Джона Сноу находит важные сведения о Белых ходоках и помогает победить их.',
        facts: ['Служил в Чёрном замке', 'Обнаружил залежи драконьего стекла', 'Стал великим мейстером']
      }
    },
    {
      id: 'game-of-thrones-16-игритт',
      name: 'Игритт',
      enName: 'Ygritte',
      tagline: 'Лучница за Стеной',
      accentColor: '#f59e0b',
      tags: ['Одичалые', 'Женщина', 'Союзник'],
      imageUrl: '/portraits/presets/game-of-thrones-ygritte.jpg',
      imageStyle: 'portrait',
      dossier: {
        summary: 'Одичалая лучница сражается против дозорных и становится возлюбленной Джона Сноу.',
        facts: ['Живёт за Стеной', 'Попадает в плен к Джону', 'Погибает во время битвы за Чёрный замок']
      }
    }
  ]
};
