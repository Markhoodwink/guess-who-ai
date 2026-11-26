import type { CharacterCard } from '../../types.js';

export type PoolEntry = readonly [name: string, enName: string, group: string];
const colors = ['#a78bfa', '#34d399', '#60a5fa', '#f59e0b', '#f87171'];

export function makePoolCards(id: string, theme: string, entries: readonly PoolEntry[]): CharacterCard[] {
  return entries.map(([name, enName, group], index) => ({
    id: `${id}-${String(index + 1).padStart(2, '0')}`,
    name,
    enName,
    tagline: 'Заметная фигура истории',
    accentColor: colors[index % colors.length],
    tags: [group, 'Известная личность', 'Популярная культура'],
    dossier: {
      summary: `${name} — один из узнаваемых персонажей темы «${theme}».`,
      facts: [`Персонаж входит в подборку «${theme}».`, `Его имя связано с категорией «${group}».`, `Образ известен широкой аудитории.`]
    }
  }));
}

export function definePool(id: string, name: string, category: string, description: string, entries: readonly PoolEntry[]) {
  return { id, name, category, description, cards: makePoolCards(id, name, entries) };
}
