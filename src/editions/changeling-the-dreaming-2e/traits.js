// Merits and Flaws, pp. 153-169: the page, then the lowest and highest price.
export const merits={
  'Code of Honor':[153,1], 'Higher Purpose':[153,1], 'Common Sense':[157,1], Concentration:[157,1],
  'Lightning Calculator':[157,1], 'Eidetic Memory':[157,2], 'Iron Will':[157,3], 'Self-Confident':[157,5],
  'Acute Senses':[157,1], 'Animal Magnetism':[158,1], Ambidextrous:[158,1], 'Computer Aptitude':[158,1],
  'Crack Driver':[158,1], 'Mechanical Aptitude':[158,1], 'Poison Resistance':[158,1], 'Natural Linguist':[158,2],
  Daredevil:[158,3], 'Fast Learner':[158,3], 'Perfect Balance':[158,3], 'Jack-Of-All-Trades':[158,5], 'Past Life':[160,1,5],
  'Iron Resistance':[160,4], 'True Love':[160,1], Regeneration:[160,7], 'Danger Sense':[160,2], Medium:[161,2],
  'Spirit Mentor':[161,3], 'Werewolf/Vampire Companion':[161,3], Luck:[161,3], Unbondable:[161,4], 'Art Affinity':[162,5],
  'Faerie Eternity':[162,5], 'Guardian Angel':[162,6], 'Poetic Heart':[163,3], Winged:[164,4], "Seeming's Blessing":[164,5],
  Boon:[165,1,3], 'Prestigious Mentor':[165,1], Reputation:[165,2], 'Black Market Ties':[166,1,5], 'Judicial Ties':[166,2],
  Mansion:[166,3], 'Media Ties':[166,2], Nightclub:[166,2], 'Church Ties':[166,3], 'Corporate Ties':[166,3],
  'Entertainment Ties':[166,3], 'Police Ties':[166,3], 'Political Ties':[166,3], 'Underworld Ties':[167,3],
  'Corporation CEO':[167,5], 'Double-Jointed':[167,1], 'Surreal Beauty':[167,1], 'Huge Size':[168,4],
};
export const flaws={
  Addiction:[154,1,3], Compulsion:[154,1], 'Dark Secret':[154,1], Intolerance:[154,1], Nightmares:[154,1],
  Overconfident:[154,1], 'Phobia (Mild)':[154,1], Shy:[154,1], 'Speech Impediment':[154,1], Curiosity:[154,2],
  Obsession:[155,2], 'Sadism/Masochism':[155,2], Vengeance:[155,2], 'Wyld Mind':[155,2], Flashbacks:[155,3],
  'Driving Goal':[156,3], Hatred:[156,3], Lifesaver:[156,3], 'Phobia (Severe)':[156,3], Amnesia:[157,2], Confused:[157,2],
  'Absent-Minded':[157,3], 'Color Blindness':[157,1], 'Hard of Hearing':[157,1], 'Bad Sight':[157,2], Deaf:[158,4],
  Blind:[158,6], Geas:[158,1,5], 'Surreal Quality':[159,2], Echoes:[159,2,5], 'Iron Allergy':[160,3,5],
  'Chimerical Magnet':[160,5], Throwback:[162,1,5], Cursed:[162,1,5], 'Mystical Prohibition or Imperative':[162,1,5],
  "The Bard's Tongue":[163,1], Haunted:[163,3], 'Cleared Mists':[163,3], 'Chimerical Disability':[163,1,3],
  "Changeling's Eyes":[164,1], Winged:[164,2], 'Slipped Seeming':[164,1,5], 'Dark Fate':[164,5], 'Psychic Vampire':[165,5],
  "Sidhe's Curse":[165,5], Enemy:[165,1,5], 'Infamous Mentor':[165,1], 'Insane Mentor':[165,1],
  "Mentor's Resentment":[165,1], 'Twisted Apprenticeship':[165,1], 'Diabolical Mentor':[165,2], Notoriety:[165,3],
  Hunted:[167,4], Ward:[167,3], Allergic:[168,1,4], Asthma:[168,1], Short:[168,1], Disfigured:[168,2], Child:[168,3],
  Deformity:[169,3], Lame:[169,3], 'One Arm':[169,3], Mute:[169,4], Paraplegic:[169,6],
};
// Pairs that the book rules out.
export const conflicts=[
  ['Higher Purpose','Driving Goal'],['Concentration','Absent-Minded'],['Reputation','Notoriety'],
  ['Double-Jointed','Lame'],['Double-Jointed','Paraplegic'],['Ambidextrous','One Arm'],
];
export const closed={Sidhe:["Sidhe's Curse",'Disfigured','Deformity'],Sluagh:['Speech Impediment']};
const books={merits,flaws};
// The prices a listed Merit or Flaw can have, or undefined for one of the player's own.
export function prices(kind,name) {
  if (!Object.hasOwn(books[kind],name)) return undefined;
  const [,low,high=low]=books[kind][name];
  return {low,high};
}

// Every listed Merit and Flaw as it is written on the sheet, once for each price.
export const listed=Object.entries({Merit:merits,Flaw:flaws}).flatMap(([label,book])=>Object.entries(book).flatMap(([name,[page,low,high=low]])=>
  Array.from({length:high-low+1},(_,i)=>({name:name+' ('+label+' '+(low+i)+')',page}))));
// Reads a line of Other Traits, such as Iron Will (Merit 3). The price of a listed one may be
// left out when there is only one. Any other text is a note and answers null.
export function readTrait(text) {
  const [,said,label,points]=/^(.*?)\s*(?:\((Merit|Flaw)(?:\s+(\d+))?\))?$/i.exec(text.trim());
  const kinds=label?[label.toLowerCase()+'s']:['merits','flaws'];
  const found=kinds.flatMap(kind=>Object.keys(books[kind]).filter(name=>name.toLowerCase()===said.toLowerCase()).map(name=>({kind,name})));
  if (!label && found.length!==1) return null;
  const {kind,name}=found[0]??{kind:kinds[0],name:said}, known=prices(kind,name);
  return {kind,name,points:points?Number(points):known?.low===known?.high?known?.low??0:0};
}
