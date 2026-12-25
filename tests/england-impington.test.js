// Impington: what tools/bake_england.py adds. (Its own file: a site is
// picked once per process.)
import data from '../src/locations/impington.json';
import { checkEnglishSite } from './england.js';

checkEnglishSite('impington', data, { lakes: 5, landmark: 'windmill', power: 'pylon' });
