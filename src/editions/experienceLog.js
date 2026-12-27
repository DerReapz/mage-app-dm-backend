// Entries are appended to the history and checked before anything is saved.
export function historyOf(validate) {
  function append(sheet,change,description,note='') {
    const next={...sheet,xpLog:[...(sheet.xpLog??[]),{date:new Date().toISOString(),change,description,note:note.trim()}]};
    const check=validate(next);
    if (!check.valid) throw new Error(check.errors[0]);
    return next;
  }
  function award(sheet,amount,note) {
    if (!Number.isSafeInteger(amount) || amount<=0) throw new Error('Enter a positive whole XP award.');
    return append(sheet,amount,'XP award',note);
  }
  return {append,award};
}
