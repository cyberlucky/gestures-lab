import { ring } from './ring.js';
import { arc } from './arc.js';
import { sector } from './sector.js';
import { dual } from './dual.js';
import { flask } from './challenges/flask.js';

export const TASKS = [ring, arc, sector, dual, flask];
export const taskById = (id) => TASKS.find(t => t.id === id);