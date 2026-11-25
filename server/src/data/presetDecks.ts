import type { Deck } from '../types.js';
import gameOfThrones from './gameOfThrones.js';
import { dexter, lotr } from './presets/cinemaAndFantasy.js';
import { deathNote, naruto } from './presets/anime.js';
import { clashDecks } from './presets/clashRoyale.js';
import { harryPotter, marvel } from './presets/legacy.js';

export const presetDecks: Deck[] = [gameOfThrones, harryPotter, marvel, dexter, lotr, deathNote, naruto, ...clashDecks];
