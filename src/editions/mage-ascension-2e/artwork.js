// The Vite loader embeds the same files for offline Android and browser use.
import { readFileSync } from 'node:fs';
const load = name => 'data:image/png;base64,' + readFileSync(new URL('./'+name+'.png',import.meta.url),'base64');
export const paper = [0,1,2,3].map(i => load('page'+i));
export const inventoryPaper = load('page2-screen');
