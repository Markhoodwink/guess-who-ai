import type { CharacterCard } from '../../types.js';

export type ExplicitPoolEntry = readonly [
  name: string,
  enName: string,
  tagline: string,
  tags: readonly [string, string, string],
  summary: string,
  facts: readonly [string, string, string]
];
export type PoolEntry = ExplicitPoolEntry;
const colors = ['#a78bfa', '#34d399', '#60a5fa', '#f59e0b', '#f87171'];

export function makePoolCards(id: string, theme: string, entries: readonly PoolEntry[]): CharacterCard[] {
  return entries.map((entry, index) => {
    const [name, enName, tagline, tags, summary, facts] = entry;
    return {
      id: `${id}-${String(index + 1).padStart(2, '0')}`,
      name,
      enName,
      tagline,
      accentColor: colors[index % colors.length],
      tags: [...tags],
      dossier: { summary, facts: [...facts] }
    };
  });
}

export function definePool(id: string, name: string, category: string, description: string, entries: readonly ExplicitPoolEntry[]) {
  return { id, name, category, description, cards: makePoolCards(id, name, entries) };
}
