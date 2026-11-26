import type { Deck } from '../types.js';
import gameOfThrones from './gameOfThrones.js';
import { breakingBad, dexter, lotr, theBoys } from './presets/cinemaAndFantasy.js';
import { cyberpunk2077, rdr2 } from './presets/games.js';
import { deathNote, naruto } from './presets/anime.js';
import { harryPotter, marvel } from './presets/legacy.js';

export const presetDecks: Deck[] = [gameOfThrones, harryPotter, marvel, dexter, lotr, deathNote, naruto, theBoys, breakingBad, cyberpunk2077, rdr2];
