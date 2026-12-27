// The Vite loader embeds the same files for offline Android and browser use.
import { existsSync, readFileSync } from 'node:fs';
export const paper=[0,1].map(i=>new URL('./page'+i+'.png',import.meta.url))
  .map(file=>existsSync(file)?'data:image/png;base64,'+readFileSync(file,'base64'):'');
