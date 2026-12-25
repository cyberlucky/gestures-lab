import { ring } from './ring.js';
import { arc } from './arc.js';
import { sector } from './sector.js';
import { dual } from './dual.js';

export const TASKS = [ring, arc, sector, dual];
export const taskById = (id) => TASKS.find(t => t.id === id);