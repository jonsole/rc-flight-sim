// Barrack Field: what tools/bake_england.py adds. (Its own file: a site is
// picked once per process.)
import data from '../src/locations/waterbeach.json';
import { checkEnglishSite } from './england.js';

checkEnglishSite('waterbeach', data, { lakes: 8, landmark: 'water_tower', power: 'pole' });
