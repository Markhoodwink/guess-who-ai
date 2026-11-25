import type { CharacterCard, Deck } from '../../types.js';

export type PresetRow = readonly [name: string, group: string, tagline: string, summary: string, facts: readonly [string, string, string], extraTags?: readonly [string, string]];
const palette = ['#60a5fa', '#f59e0b', '#f87171', '#34d399', '#a78bfa', '#2dd4bf'];
const slug = (value: string) => value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

export function makeDeck(id: string, theme: string, category: string, rows: readonly PresetRow[]): Deck {
  const groups = [...new Set(rows.map(row => row[1]))];
  const colorByGroup = new Map(groups.map((group, index) => [group, palette[index % palette.length]]));
  const cards: CharacterCard[] = rows.map(([name, group, tagline, summary, facts, extraTags], index) => ({
    id: `${id}-${String(index + 1).padStart(2, '0')}-${slug(name)}`,
    name, tagline, accentColor: colorByGroup.get(group)!, tags: [group, ...(extraTags ?? ['Персонаж', 'Канон'])],
    dossier: { summary, facts: [...facts] }
  }));
  return { id, theme, category, cards };
}
