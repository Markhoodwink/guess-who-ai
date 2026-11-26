import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'src/data/pools');
const cdn = 'https://cdn.cloudflare.steamstatic.com';
const headers = { 'User-Agent': 'GuessWhoGame/1.0 (Dota 2 pool dataset sync)' };
type Hero = { localized_name?: string; img?: string; primary_attr?: string; attack_type?: string; roles?: string[]; move_speed?: number; attack_range?: number; legs?: number };
type Item = { dname?: string; img?: string; cost?: number; qual?: string; components?: string[] | null; abilities?: Array<{ type?: string; desc?: string }>; attrib?: Array<{ key?: string; value?: string | number }>; cd?: number | false; mc?: number | false; created?: boolean };
const ruRole: Record<string, string> = { Carry: 'Кэрри', Support: 'Поддержка', Initiator: 'Инициатор', Nuker: 'Нюкер', Disabler: 'Контроль', Durable: 'Живучесть', Escape: 'Мобильность', Pusher: 'Пушер' };
const ruAttr: Record<string, string> = { str: 'Сила', agi: 'Ловкость', int: 'Интеллект', all: 'Универсал' };
const accent = '#8b7cf6';
const slug = (value: string) => value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`OpenDota вернул HTTP ${response.status}: ${url}`);
  return response.json() as Promise<T>;
}
const heroData = await fetchJson<Record<string, Hero>>('https://api.opendota.com/api/constants/heroes');
const itemData = await fetchJson<Record<string, Item>>('https://api.opendota.com/api/constants/items');
const heroes = Object.entries(heroData).filter(([, h]) => h.localized_name && h.img).map(([key, h]) => {
  const attack = h.attack_type === 'Melee' ? 'Ближний бой' : 'Дальний бой';
  const roles = (h.roles || []).map(role => ruRole[role]).filter(Boolean);
  const primary = ruAttr[h.primary_attr || ''] || 'Универсал';
  const name = h.localized_name!;
  const facts = [`Роли: ${roles.join(', ') || 'не указаны'}`, `Базовая скорость передвижения: ${h.move_speed ?? 'нет данных'}`, `Дальность атаки: ${h.attack_range ?? 'нет данных'}`, h.legs === 0 ? 'Безногий (0 ног)' : `Количество ног: ${h.legs ?? 'нет данных'}`];
  return { id: `dota-hero-${slug(key.replace(/^npc_dota_hero_/, ''))}`, name, tagline: `${attack} · ${roles.slice(0, 2).join(' · ') || primary}`, accentColor: accent, tags: [primary, attack, roles[0] || 'Герой'], imageUrl: `${cdn}${h.img!.replace(/\?$/, '')}`, imageStyle: 'wide' as const, dossier: { summary: `${name} — герой Dota 2 с основным атрибутом «${primary.toLowerCase()}», типом атаки «${attack.toLowerCase()}» и ролями: ${roles.join(', ') || 'не указаны'}.`, facts } };
});

const ignored = /^(recipe_|neutral_|winter_|cny_|diretide_|halloween_|event_|ti[0-9]|gift_|bundle_|tournament_|ticket_|announcer_|econ_|spray_|taunt_|weather_|ward_|music_)/i;
const skipWords = /recipe|neutral|treasure|chest|immortal treasure|genuine|autographed|inscribed|gift|bundle|event|tournament|courier|ward|skin|announcer|music pack|spray|taunt|weather|rune of|costume/i;
const excludedNames = new Set(['Cheese', 'Refresher Shard', 'Pocket Roshan', 'Aghanim\'s Blessing - Roshan', 'Wraith Pact', 'Necronomicon', 'Trident']);
const candidates = Object.entries(itemData).filter(([key, item]) => item.dname && item.img && Number(item.cost) > 0 && !ignored.test(key) && !skipWords.test(item.dname) && !excludedNames.has(item.dname) && !key.startsWith('recipe_') && item.qual !== 'recipe' && item.qual !== 'neutral');
// Keep the dataset focused on recognizable, purchasable shop items across price ranges.
const ruStat: Record<string, string> = { bonus_all_stats: 'Все атрибуты', bonus_str: 'Сила', bonus_agi: 'Ловкость', bonus_int: 'Интеллект', bonus_damage: 'Урон', bonus_attack_speed: 'Скорость атаки', bonus_armor: 'Броня', bonus_health: 'Здоровье', bonus_mana: 'Мана', bonus_movement_speed: 'Скорость передвижения', bonus_magic_resistance: 'Сопротивление магии', bonus_hp_regen: 'Восстановление здоровья', bonus_health_regen: 'Восстановление здоровья', bonus_mana_regen: 'Восстановление маны', bonus_spell_amplify: 'Усиление заклинаний', bonus_lifesteal: 'Вампиризм', bonus_evasion: 'Уклонение', bonus_cast_range: 'Дальность применения', bonus_attack_range: 'Дальность атаки', bonus_strength: 'Сила', bonus_agility: 'Ловкость', bonus_intellect: 'Интеллект' };
function classify(key: string, item: Item): string {
  if (/desolator|blight_stone|orb_of_corrosion/.test(`${key} ${item.dname || ''}`.toLowerCase())) return 'Атака';
  const text = `${key} ${item.dname} ${item.qual || ''} ${(item.attrib || []).map(a => a.key).join(' ')}`.toLowerCase();
  if (/blink|force_staff|shadow_blade|wind_lace|boots|swift|phase|travel|mobility|invis|bonus_movement_speed/.test(text)) return 'Мобильность';
  if (/ward|dust|smoke|mekansm|glimmer|pipe|solar_crest|headdress|support|healing|mana_regen/.test(text)) return 'Поддержка';
  if (/armor|heart|vanguard|crimson|shiva|satanic|butterfly|evasion|resistance|assault|radiance/.test(text)) return 'Защита';
  if (/magic|spell|scepter|octarine| kaya|ethereal|veil|dagon|arcane|mana|intellect/.test(text)) return 'Магия';
  if (/recipe|consumable|tango|clarity|flask|faerie_fire|ward|dust|smoke|enchanted_mango/.test(text) || item.qual === 'consumable') return 'Расходник';
  return 'Атака';
}
const categoryTargets: Array<[string, number]> = [['Атака', 24], ['Защита', 24], ['Магия', 24], ['Поддержка', 24], ['Мобильность', 18], ['Расходник', 18]];
const selectedByName = new Map<string, [string, Item]>();
for (const entry of candidates.filter(([key, item]) => /desolator|blight_stone|orb_of_corrosion/.test(`${key} ${item.dname || ''}`.toLowerCase()))) {
  selectedByName.set(entry[1].dname!.toLocaleLowerCase('en'), entry);
}
for (const [category, target] of categoryTargets) {
  const matches = candidates.filter(([key, item]) => classify(key, item) === category).sort((a, b) => Number(a[1].cost) - Number(b[1].cost));
  for (const entry of matches) {
    const nameKey = entry[1].dname!.toLocaleLowerCase('en');
    if (!selectedByName.has(nameKey)) selectedByName.set(nameKey, entry);
    if ([...selectedByName.values()].filter(([, item]) => classify('', item) === category).length >= target) break;
  }
}
const selected = [...selectedByName.values()].slice(0, 140);
const items = selected.map(([key, item]) => {
  const name = item.dname!;
  const cost = Number(item.cost);
  const category = classify(key, item);
  const active = Boolean(item.abilities?.some(ability => ability.type === 'active') || item.cd || item.mc || item.qual === 'consumable');
  const priceTier = cost < 1000 ? 'До 1000 золота' : cost < 3000 ? '1000–2999 золота' : cost < 5000 ? '3000–4999 золота' : '5000+ золота';
  const components = (item.components || []).map(component => itemData[component]?.dname).filter((part): part is string => Boolean(part));
  const facts = [`Стоимость в лавке: ${cost} золота`, components.length ? `Собирается из: ${components.join(', ')}` : 'Покупается целиком без рецепта'];
  if (typeof item.cd === 'number') facts.push(`Перезарядка: ${item.cd} сек.`);
  if (typeof item.mc === 'number') facts.push(`Расход маны: ${item.mc}`);
  const stats = (item.attrib || []).map(attribute => {
    const label = ruStat[attribute.key || ''];
    return label ? `${label}: ${attribute.value}` : undefined;
  }).filter((value): value is string => Boolean(value));
  for (const stat of stats) if (facts.length < 4) facts.push(stat);
  while (facts.length < 3) facts.push(`Категория предмета: ${category.toLowerCase()}`);
  const image = `${cdn}${item.img!.replace(/\?[^?]*$/, '')}`;
  return { id: `dota-item-${slug(key)}`, name, tagline: `${category} · ${cost} золота`, accentColor: accent, tags: [category, active ? 'Активный' : 'Пассивный', priceTier], imageUrl: image, imageStyle: 'wide' as const, dossier: { summary: `${name} — ${components.length ? 'составной' : 'базовый'} предмет категории «${category.toLowerCase()}», ${active ? 'с активным применением' : 'пассивный'}, стоимостью ${cost} золота.`, facts } };
});

if (heroes.length < 120) throw new Error(`Получено слишком мало героев: ${heroes.length}`);
if (items.length < 90 || items.length > 150) throw new Error(`Количество предметов вне диапазона 90–150: ${items.length}`);
await mkdir(output, { recursive: true });
await Promise.all([
  writeFile(path.join(output, 'dota2HeroesData.json'), `${JSON.stringify(heroes, null, 2)}\n`, 'utf8'),
  writeFile(path.join(output, 'dota2ItemsData.json'), `${JSON.stringify(items, null, 2)}\n`, 'utf8'),
]);
console.log(`Сохранено героев: ${heroes.length}; предметов: ${items.length}`);
