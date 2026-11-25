/** Shared game data contracts. */
export interface CharacterCard { id: string; name: string; tagline: string; accentColor: string; tags: string[]; dossier: { summary: string; facts: string[] } }
export interface Deck { id: string; theme: string; category?: string; cards: CharacterCard[] }
