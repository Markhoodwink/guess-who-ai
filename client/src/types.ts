/** Shared game data contracts. */
export interface CharacterCard { id: string; name: string; enName?: string; tagline: string; accentColor: string; tags: string[]; dossier: { summary: string; facts: string[] }; imageUrl?: string; imageStyle?: 'card' | 'wide' | 'portrait' }
export interface Deck { id: string; theme: string; category?: string; poolId?: string; previewImages?: string[]; meta?: { kind?: string; enTheme?: string; fandomSlug?: string }; cards: CharacterCard[] }
export interface CardPoolSummary { id: string; name: string; category: string; description: string; totalCards: number; sampleNames: string[]; previewImages?: string[] }
export interface CommunitySubmission { id: string; title: string; cards: CharacterCard[]; meta?: Deck['meta']; submittedAt: string; status: 'pending' }
export interface CommunityDeck { id: string; title: string; cardCount: number; cards: CharacterCard[]; previewImages?: string[]; meta?: Deck['meta']; publishedAt: string }
