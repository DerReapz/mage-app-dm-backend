// The parts of a sheet's schema that are the same in every edition with a sheet of its own.
import { resolveSchemaVersion } from '../utils/schemaVersion.js';
import { checkRecords } from './sheetChecks.js';

// Empty places for a blank sheet: named fields, lines of text, names with dots, and the ten
// boxes below a rating.
export const fields=(keys,initial='')=>Object.fromEntries(keys.map(name=>[name,initial]));
export const lines=n=>Array(n).fill('');
export const rated=n=>Array.from({length:n},()=>({name:'',value:0}));
export const boxes=n=>Array.from({length:10},(_,i)=>i<n?1:0);

// Compares a sheet with the blank one. `range` answers the lowest and highest number for a
// path, and `growing` names the lists that may be longer than the printed sheet.
export const sheetValidator=(blank,range,growing)=>sheet=>{
  const errors=[];
  function check(value,template,path) {
    const key=path.join('.');
    if (Array.isArray(template)) {
      if (!Array.isArray(value) || (template.length && !growing.includes(key) && value.length!==template.length)) {
        errors.push('Check rows in '+key); return;
      }
      if (template.length) value.forEach((v,i)=>check(v,template[0],[...path,String(i)]));
      return;
    }
    if (typeof template==='object') {
      if (!value || typeof value!=='object' || Array.isArray(value)) { errors.push('Missing '+key); return; }
      for (const [k,v] of Object.entries(template)) check(value[k],v,[...path,k]);
    } else if (typeof template==='number') {
      const [min,max]=range(path);
      if (!Number.isInteger(value) || value<min || value>max) errors.push(key+' must be '+min+'–'+max);
    } else if (typeof value!=='string') errors.push('Expected text in '+key);
  }
  check(sheet,blank(),[]);
  if (!errors.length) errors.push(...checkRecords(sheet));
  return {valid:!errors.length,errors,warnings:[]};
};

// Reads the app's own backups, and the copy of the character inside its PDFs.
export function ownBackups(id) {
  const read=record=>record?.editionId===id && record.sheet ?
    {ok:true,character:{...record,schemaVersion:resolveSchemaVersion(record.schemaVersion)}} : {ok:false,code:'invalid-'+id};
  return {'app-json-backup-record':read,'mage-data-pdf-payload':read};
}
