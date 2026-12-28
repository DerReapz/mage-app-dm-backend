import { willpowerBoxes } from './mage-ascension-2e/willpower.js';

// Ratings such as Willpower or Rage, each with ten boxes for what is left of it.
// Boxes are 0 beyond the rating, 1 available and 2 spent. `names` maps a rating to its boxes.
export function ratingBoxes(names) {
  const ratings=Object.keys(names);
  const ratingOf=key=>ratings.find(name=>names[name]===key);
  const fit=(sheet,rating,value=sheet[rating])=>willpowerBoxes({willBoxes:sheet[names[rating]]},value);
  return {
    settle:sheet=>({...sheet,...Object.fromEntries(ratings.map(name=>[names[name],fit(sheet,name)]))}),
    isTrack:key=>ratings.includes(key) || !!ratingOf(key),
    updateTrack(sheet,[key,i],value) {
      if (ratings.includes(key)) return {...sheet,[key]:value,[names[key]]:fit(sheet,key,value)};
      const rating=ratingOf(key);
      if (!Number.isInteger(i) || i<0 || i>=sheet[rating] || ![1,2].includes(value)) return sheet;
      return {...sheet,[key]:fit(sheet,rating).map((v,j)=>j===i?value:v)};
    },
  };
}
