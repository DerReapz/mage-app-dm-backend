// The six Arts with their Attribute, the five cantrips by level, and the five Realm levels.
// What a cantrip does stays in the book.
export const arts={
  Chicanery:{attribute:'Manipulation',page:172,cantrips:['Fuddle','Veiled Eyes','Fugue','Haunted Heart','Captive Heart']},
  Legerdemain:{attribute:'Dexterity',page:175,cantrips:['Gimmix','Ensnare','Effigy','Mooch','Phantom Shadows']},
  Primal:{attribute:'Stamina',page:178,cantrips:['Willow Whisper','Eldritch Prime','Oakenshield','Heather Balm/Holly Strike','Elder-Form']},
  Soothsay:{attribute:'Intelligence',page:180,cantrips:['Omen','Fair Is Foul and Foul Is Fair','Tattletale','Augury','Fate Fire']},
  Sovereign:{attribute:'Charisma',page:183,cantrips:['Protocol','Dictum','Grandeur','Weaver Ward','Geas (or Ban)']},
  Wayfare:{attribute:'Wits',page:186,cantrips:['Hopscotch','Quicksilver','Portal Passage','Wind Runner','Flicker Flash']},
};
export const realmLevels={
  Actor:['True Friend','Personal Contact','Familiar Face','Complete Stranger','Dire Enemy'],
  Fae:['Hearty Commoner','Lofty Noble','Manifold Chimera','Elusive Gallain','Dweomer of Glamour'],
  Nature:['Raw Material','Verdant Forest','Feral Animal','Natural Phenomena','Base Element'],
  Prop:['Ornate Garb','Crafted Tool','Mechanical Device','Complex Machine','Arcane Artifact'],
  Scene:['Chamber','Cottage','House','Park','Kingdom'],
  Time:['One turn','One hour','One day','One week','One month'],
};
export const findArt=name=>arts[Object.keys(arts).find(key=>key.toLowerCase()===name.trim().toLowerCase())];
export const cantrips=(name,level)=>findArt(name)?.cantrips.slice(0,level)??[];
