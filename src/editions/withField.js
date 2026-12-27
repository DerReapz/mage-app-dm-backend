// A copy of the sheet with one value replaced. The path names the way to it.
export function withField(sheet,[key,...rest],value) {
  const next=Array.isArray(sheet)?sheet.slice():{...sheet};
  next[key]=rest.length?withField(sheet[key],rest,value):value;
  return next;
}
