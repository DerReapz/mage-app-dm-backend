// Keep the ten-slot save format. Indexes outside the rating are unavailable.
// On a decrease, relocate spent marks from removed slots before discarding any.
export function willpowerBoxes(sheet, rating = sheet.willpower) {
  const boxes = Array.from({ length:10 }, (_,i) =>
    i >= rating ? 0 : sheet.willBoxes[i] === 2 ? 2 : 1);
  let extra = sheet.willBoxes.slice(rating).filter(v=>v===2).length;
  for (let i=rating-1; i>=0 && extra>0; i--) {
    if (boxes[i]===1) { boxes[i]=2; extra--; }
  }
  return boxes;
}

export function updateWillpower(sheet, path, value) {
  if (path[0]==='willpower') {
    return { ...sheet, willpower:value, willBoxes:willpowerBoxes(sheet,value) };
  }
  const i=path[1];
  if (!Number.isInteger(i) || i<0 || i>=sheet.willpower || ![1,2].includes(value)) return sheet;
  const willBoxes=willpowerBoxes(sheet);
  willBoxes[i]=value;
  return { ...sheet, willBoxes };
}
