// The XP history and group chart have the same shape in every edition that has them.
const strings=(item,keys)=>keys.every(k=>typeof item?.[k]==='string');
const unique=list=>new Set(list.map(row=>row?.id)).size===list.length;
export function checkRecords(sheet) {
  const errors=[];
  if (sheet.xpLog!==undefined) {
    let balance=0;
    if (!Array.isArray(sheet.xpLog) || sheet.xpLog.some(entry=>{
      if (!strings(entry,['date','description','note']) || !Number.isSafeInteger(entry.change) || !entry.change) return true;
      balance+=entry.change;
      return balance<0 || !Number.isSafeInteger(balance);
    })) errors.push('Invalid XP history');
  }
  const {cabal}=sheet.page4;
  if (!unique(cabal.members) || !unique(cabal.links) ||
    cabal.members.some(m=>!strings(m,['id','name']) || ![m.x,m.y].every(n=>Number.isFinite(n)&&n>=0&&n<=100)) ||
    cabal.links.some(l=>!strings(l,['id','from','to','label']) || ![l.from,l.to].every(id=>cabal.members.some(m=>m.id===id)))) {
    errors.push('Invalid group chart');
  }
  return errors;
}
