import { ring } from './ring.js';
import { arc } from './arc.js';

export const TASKS = [ring, arc];
export const taskById = (id) => TASKS.find(t => t.id === id);
