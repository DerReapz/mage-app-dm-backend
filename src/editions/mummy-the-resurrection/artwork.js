// The Vite loader embeds the same files for offline Android and browser use.
import { readFileSync } from 'node:fs';
export const paper=[0,1,2,3].map(i=>'data:image/png;base64,'+readFileSync(new URL('./page'+i+'.png',import.meta.url),'base64'));
