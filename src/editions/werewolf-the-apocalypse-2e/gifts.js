// Names and numbers only. What a Gift or rite does stays in the rulebook, which is why each
// entry carries its page. Werewolf: The Apocalypse, 2nd Edition, pp. 114-137 and 139-153.
// One row: name | level | cost | roll | difficulty | page
// Costs are G Gnosis, W Willpower and R Rage. "=" means the same Gift as in another list.
const BOOK = {
  Homid: `Persuasion|1||Charisma + Subterfuge|6|114
Smell of Man|1||||114
Jam Technology|2|1G|Manipulation + Repair|by device|114
Staredown|2||Charisma + Intimidation|6|115
Disquiet|3||Manipulation + Empathy|target’s Willpower|115
Reshape Object|3||Manipulation + Repair|varies|115
Cocoon|4|1G|||115
Spirit Ward|4|1G|Manipulation + Rituals|7|115
Assimilation|5||Manipulation + Empathy|by culture|115
Part the Veil|5|1G|Charisma + Empathy|6|115`,
  Metis: `Create Element|1|1G|Gnosis|6|115
Sense Wyrm|1||Perception + Occult|varies|116
Burrow|2||Strength + Athletics|by ground|116
Curse of Hatred|2|1G|Manipulation + Expression|target’s Willpower|116
Eyes of the Cat|3||||116
Mental Speech|3||Charisma + Empathy|8|116
Gift of the Porcupine|4|1G|||117
Wither Limb|4|1G|Willpower|target’s Stamina + 4|117
Madness|5|1G|Manipulation + Intimidation|target’s Willpower|117
Totem Gift|5|1G|Charisma + Rituals|9|117`,
  Lupus: `Heightened Senses|1|1G|||117
Leap of the Kangaroo|1||Stamina + Athletics|7|117
Scent of Sight|2||Perception + Primal-Urge|varies|117
Sense the Unnatural|2||Perception + Enigmas|6|117
Catfeet|3||||117
Name the Spirit|3|1W|Perception + Occult|8|117
Beast Life|4|1G|Charisma + Animal Ken|7|117
Gnaw|4|1W|Stamina + 4 dice|varies|118
Elemental Gift|5|1G|Charisma + Occult|8|118
Song of the Great Beast|5|1G|Charisma + Primal-Urge|9|118`,
  Ragabash: `Blur of the Milky Eye|1||Manipulation + Stealth|8|118
Open Seal|1||Gnosis|Gauntlet|118
Scent of Running Water|1||||118
Blissful Ignorance|2||Dexterity + Stealth|7|118
Sense of the Prey|2||Perception + Enigmas if it hides|target’s Wits + Stealth|118
Taking the Forgotten|2||Wits + Stealth|target’s Intelligence + Streetwise|118
Gremlins|3||Manipulation + Intimidation|by device|118
Open Moon Bridge|3|1G|||119
Luna’s Blessing|4||||119
Whelp Body|4|1G|Gnosis, resisted|target’s Willpower|119
Thieving Talons of the Magpie|5|1G a turn|Wits + Stealth|target’s Willpower|119
Violation|5||Manipulation + Primal-Urge|target’s Willpower|119`,
  Theurge: `Mother’s Touch|1|1G|Intelligence + Medicine|target’s Rage, or 6|119
Sense Wyrm|1|=
Spirit Speech|1||||119
Command Spirit|2|1W a command|Charisma + Leadership|spirit’s Gnosis|119
Name the Spirit|2|=
Sight from Beyond|2||Wits + Occult|7|119
Exorcism|3||Manipulation + Intimidation|spirit’s Willpower|120
Pulse of the Invisible|3||Perception + Occult|Gauntlet|120
Grasp the Beyond|4|1–3W|Gnosis|Gauntlet|120
Spirit Drain|4||Gnosis, resisted||120
Ultimate Argument of Logic|4||Manipulation + Performance|target’s Wits + Enigmas|120
Feral Lobotomy|5|2G a point|Wits + Empathy|target’s Willpower + 3|120
The Malleable Spirit|5||Gnosis, resisted|by change|120`,
  Philodox: `Resist Pain|1|1W|||120
Scent of the True Form|1||Perception + Primal-Urge|varies|120
Truth of Gaia|1||Intelligence + Empathy|target’s Manipulation + Subterfuge|121
Call to Duty|2||Charisma + Leadership|spirit’s Willpower|121
King of the Beasts|2||Charisma + Animal Ken|by animal|121
Strength of Purpose|2||Stamina + Rituals|7|121
Weak Arm|3||Perception + Brawl|8|121
Wisdom of the Ancient Ways|3||Gnosis|9 − Past Life|121
Roll Over|4||Willpower, resisted||121
Scent of Beyond|4||Perception + Enigmas|8|121
Geas|5|1G|Manipulation + Leadership|target’s Willpower|121
Wall of Granite|5|1G|||122`,
  Galliard: `Beast Speech|1||Charisma + Animal Ken|6|122
Call of the Wyld|1||Stamina + Empathy|6|122
Mindspeak|1|1W a mind|Manipulation + Expression if unwilling|target’s Willpower|122
Call of the Wyrm|2||Manipulation + Performance, resisted|7|122
Distractions|2||Wits + Performance|target’s Willpower|122
Dreamspeak|2||Wits + Empathy|8|122
Eye of the Cobra|3||Appearance + Enigmas|target’s Willpower|122
Song of Rage|3||Manipulation + Leadership|target’s Willpower|122
Bridge Walker|4|1G|||122
Shadows by the Fire Light|4|1G if unwilling|Manipulation + Performance|target’s Willpower|123
Fabric of the Mind|5||Intelligence + Performance, extended|8|123
Head Games|5||Manipulation + Empathy|target’s Willpower|123`,
  Ahroun: `Inspiration|1|1G|||123
Razor Claws|1|1R|||123
The Falling Touch|1||Dexterity + Medicine|target’s Stamina + Athletics|123
Sense Silver|2||Perception + Primal-Urge|7|123
Spirit of the Fray|2|optional G|||123
True Fear|2||Strength + Intimidation|target’s Willpower|123
Heart of Fury|3||Willpower|own Rage|123
Silver Claws|3||Gnosis|7|124
Clenched Jaw|4|1R|bite attack|3|124
Stoking Fury’s Furnace|4||||124
Kiss of Helios|5|1G|||124
Strength of Will|5|1W|Charisma + Leadership|8|124`,
  'Black Furies': `Heightened Senses|1|=
Sense Wyrm|1|=
Curse of Aeolus|2||Gnosis|varies|124
Sense of the Prey|2|=
Coup de Grace|3|1W|Perception + Medicine|target’s Stamina + Dodge|124
Visceral Agony|3|1R an attack|||124
Body Wrack|4|1G|Dexterity + Medicine|target’s Stamina + 4|124
Wasp Talons|4||Dexterity + Brawl|by range|124
The Thousand Forms|5|1G|Dexterity + Animal Ken|by form|125
Wyld Warp|5|1G + 1R|Wits + Enigmas|Gauntlet|125`,
  'Bone Gnawers': `Cooking|1||Wits + Survival|by ingredients|125
Scent of Sweet Honey|1|1G|Wits + Subterfuge|6|125
Blissful Ignorance|2|=
Odious Aroma|2|1G|||126
Reshape Object|3|=
Gift of the Skunk|3||Dexterity + Primal-Urge|7|126
Attunement|4|1G|Perception + Streetwise|6|126
Infest|4|1G|Manipulation + Animal Ken|7|126
Survivor|5|1G|Stamina + Survival|7|126
Riot|5|1G + 1R|Wits + Subterfuge|8|126`,
  'Children of Gaia': `Mother’s Touch|1|=
Resist Pain|1|=
Calm|2|1G|Charisma + Empathy|target’s Willpower|127
Luna’s Armor|2|1G|Stamina + Survival|6|127
Dazzle|3||Charisma + Empathy|target’s Willpower|127
Spirit Friend|3||Charisma + Expression|7|127
Beast Life|4|=
Serenity|4|1G|Charisma + Expression|target’s Willpower|127
Halo of the Sun|5|1G|||127
The Living Wood|5|1G|Charisma + Survival|8|127`,
  Fianna: `Persuasion|1|=
Resist Toxin|1||Stamina + Survival|6|127
Glib Tongue|2|1G|Wits + Expression|target’s Wits + Alertness|127
Howl of the Banshee|2|1G|||127
Faerie Kin|3|1G|Manipulation + Occult|8|127
Reshape Object|3|=
Balor’s Gaze|4|1G + 1R|Perception + Occult|8|128
Phantasm|4|1G an area|Intelligence + Expression|6|128
Call the Hunt|5|1G|Charisma + Occult|8|128
Gift of the Spriggan|5|1G|Stamina + Primal-Urge|8|128`,
  'Get of Fenris': `Razor Claws|1|=
Resist Pain|1|=
Halt the Coward’s Flight|2||Charisma + Intimidation|target’s Willpower|129
Snarl of the Predator|2||Charisma + Intimidation|target’s Wits + 3|129
Might of Thor|3|1G + 1R|Willpower|8|129
Venom Blood|3|1R|Stamina + Medicine|7|129
Hero’s Stand|4||Willpower|8|129
Scream of Gaia|4|1G|Rage|6|129
Horde of Valhalla|5||Charisma + Animal Ken|6|129
Fenris’ Bite|5|1R|Strength + Medicine|target’s Stamina + 3|129`,
  'Glass Walkers': `Control Simple Machine|1|1W|Manipulation + Repair|7|129
Persuasion|1|=
Cybersenses|2|1G a sense|Perception + Science|varies|130
Power Surge|2|1G|Wits + Science|7|130
Control Complex Machine|3|1W|Manipulation + Science or Computer|usually 8|130
Elemental Favor|3||Charisma + Subterfuge|elemental’s Gnosis|130
Attunement|4|=Bone Gnawers
Doppelganger|4|1G|Charisma + Performance|8|130
Calm the Flock|5||Manipulation + Subterfuge|7|130
Summon Net-Spider|5|1G|Charisma + Computer|8|130`,
  'Red Talons': `Beast Speech|1|=
Scent of Running Water|1|=
Beastmind|2||Manipulation + Empathy|target’s Willpower|131
Sense of the Prey|2|=
Elemental Favor|3|=
Trackless Waste|3|1G|Intelligence + Primal-Urge|6|131
Avalanche|4|1G|Manipulation + Survival|by terrain|131
Quicksand|4|1G|Manipulation + Primal-Urge|7|131
Curse of Dionysis|5|1G|Gnosis|target’s Willpower|131
Gaia’s Vengeance|5|1G + 1R|Charisma + Enigmas|Gauntlet|131`,
  'Shadow Lords': `Aura of Confidence|1||Charisma + Subterfuge|7|131
Fatal Flaw|1||Perception + Empathy|target’s Wits + Subterfuge|131
Clap of Thunder|2|1G|||131
Luna’s Armor|2|=
Icy Chill of Despair|3|1G|Manipulation + Intimidation|7|131
Paralyzing Stare|3|1G|Charisma + Intimidation|target’s Willpower|132
Open Wounds|4|1G|Strength + Medicine|target’s Stamina + 3|132
Strength of the Dominator|4||Wits + Intimidation|target’s Willpower|132
Obedience|5|1G|Charisma + Leadership|8|132
Shadow Pack|5|1G a shadow|Gnosis|8|132`,
  'Silent Striders': `Sense Wyrm|1|=
Speed of Thought|1|1G|||132
Blissful Ignorance|2|=
Messenger’s Fortitude|2|1G|||132
Adaptation|3|1G|Stamina + Survival|7|132
The Great Leap|3|1W|Strength + Athletics|6|133
Attunement|4|1G|Perception + Survival|6|133
Speed beyond Thought|4|1G|Stamina + Athletics|7|133
Gate of the Moon|5|1G per 100 miles|Intelligence + Alertness|by distance|133
Reach the Umbra|5||||133`,
  'Silver Fangs': `Lambent Flame|1|1W|||133
Sense Wyrm|1|=
Awe|2||Appearance + Empathy|target’s Willpower|133
Luna’s Armor|2|=
Silver Claws|3|=
Wrath of Gaia|3|1G|Charisma + Intimidation|6|133
Mastery|4||Charisma + Leadership|target’s Wits + 3|133
Mindblock|4||||133
Luna’s Avenger|5|1G|||133
Paws of the Newborn Cub|5|1G|Gnosis|target’s Stamina + 3|134`,
  Stargazers: `Balance|1||||134
Sense Wyrm|1|=
Inner Strength|2||Wits + Enigmas|8|134
Surface Attunement|2||Dexterity + Athletics|6|134
Clarity|3||Perception + Enigmas|7|134
Merciful Blow|3|1G|Perception + Medicine|target’s Wits + Dodge|134
Preternatural Awareness|4|1G|Perception + Dodge|7|134
Ultimate Argument of Logic|4|=
Circular Attack|5|1W|Wits + Dodge|target’s Wits + 3|134
Wisdom of the Seer|5|1G|Intelligence + Enigmas|7|134`,
  Uktena: `Sense Magic|1||Perception + Enigmas|by magic|134
Shroud|1|1G|Gnosis|by light|135
Spirit of the Bird|2|1G|||135
Spirit of the Fish|2|1G|Stamina + Animal Ken|6|135
Call Flame Spirit|3|1G|Manipulation + Occult|8|135
Invisibility|3|1G|Intelligence + Occult|varies|135
Call Elemental|4|1G|Gnosis, then Manipulation + Occult|Gauntlet, then 7|135
Hand of the Earth Lords|4|1G|Dexterity + Occult|6|136
Fabric of the Mind|5|=
Fetish Doll|5||Perception + Repair|8|136`,
  Wendigo: `Call the Breeze|1||||136
Camouflage|1||||136
Cutting Wind|2|1W|Dexterity + Occult|6|136
Speak with the Wind-Spirits|2|1G a question|Manipulation + Expression|varies|136
Chill of Early Frost|3|1G|Intelligence + Occult|by weather|136
Sky Running|3|1W|||137
Attunement|4|=Silent Striders
Call the Cannibal Spirit|4|1G + 1R|Charisma + Occult|8|137
Invoke the Spirits of the Storm|5|1G|Willpower|varies|137
Heart of Ice|5|1G|Wits + Occult|target’s Stamina + 4|137`,
};

const plain=name=>name.toLowerCase().replace(/[^a-z]/g,'');
const points={G:'Gnosis',W:'Willpower',R:'Rage'};
const spend=text=>text.replace(/([\d–]+|optional )(G|W|R)\b/g,(_,n,k)=>n.trim()+' '+points[k]);

// Every entry of every list: {group,name,level,cost,roll,difficulty,page}
export const GIFTS=Object.entries(BOOK).flatMap(([group,rows])=>rows.split('\n').map(row=>{
  const [name,level,cost,roll='',difficulty='',page='']=row.split('|');
  return {group,name,level:Number(level),cost,roll,difficulty,page:Number(page)};
}));
for (const gift of GIFTS) {
  if (!gift.cost.startsWith('=')) { gift.cost=spend(gift.cost); continue; }
  const from=gift.cost.slice(1);
  const first=GIFTS.find(g=>g.name===gift.name && g.page && (!from || g.group===from));
  Object.assign(gift,{cost:first.cost,roll:first.roll,difficulty:first.difficulty,page:first.page});
}

// The spellings and later names in the interactive sheet's own list.
const SPELLINGS={
  Assimalation:'Assimilation','Hare’s Leap':'Leap of the Kangaroo','Curse of the Hatred':'Curse of Hatred',Inspiraition:'Inspiration',
  'Cenched Jaw':'Clenched Jaw','Stroking Fury’s Furnace':'Stoking Fury’s Furnace','Shadows of the Fire Light':'Shadows by the Fire Light',
  'Taking the Forgotton':'Taking the Forgotten',Grimlins:'Gremlins','Theiving Talons of the Magpie':'Thieving Talons of the Magpie',
  'Viceral Agony':'Visceral Agony','Sense Prey':'Sense of the Prey',
};
const spellings=new Map(Object.entries(SPELLINGS).map(([from,to])=>[plain(from),plain(to)]));

// Which lists a character learns from at the normal price.
export const listsOf=identity=>[identity.breed,identity.auspice,identity.tribe];
// A few Gifts differ between lists, so the character's own lists come first.
export function findGift(name,identity) {
  const key=spellings.get(plain(name)) ?? plain(name);
  const all=key?GIFTS.filter(g=>plain(g.name)===key):[];
  const own=identity?all.filter(g=>listsOf(identity).includes(g.group)):[];
  return (own.length?own:all).reduce((best,g)=>!best || g.level<best.level?g:best,undefined);
}
export const giftFacts=g=>['Level '+g.level,g.cost,g.roll && g.roll+(g.difficulty && ', difficulty '+g.difficulty),'p. '+g.page].filter(Boolean).join(' · ');

// name | level, or 0 for a minor rite | page
const RITE_BOOK={
  Accord:`Rite of Cleansing|1|139
Rite of Contrition|1|140
Rite of Renunciation|2|140`,
  Caern:`Moot Rite|1|140
Rite of the Opened Caern|1|140
The Badger’s Burrow|4|141
Rite of the Opened Bridge|4|141
Rite of the Shrouded Glen|4|142
Rite of Caern Building|5|142`,
  Death:`Gathering for the Departed|1|143
Rite of the Winter Wolf|3|143`,
  Mystic:`Baptism of Fire|1|143
Rite of Binding|1|144
Rite of the Questing Stone|1|144
Rite of Talisman Dedication|1|144
Rite of Becoming|2|144
Rite of Spirit Awakening|2|145
Rite of Summoning|2|145
Rite of the Fetish|3|146
Rite of the Totem|3|146`,
  Punishment:`Rite of Ostracism|2|146
Stone of Scorn|2|147
Voice of the Jackal|2|147
The Hunt|3|147
Satire Rite|3|148
The Rending of the Veil|4|148
Gaia’s Vengeful Teeth|5|148`,
  Renown:`Rite of Accomplishment|2|148
Rite of Passage|2|149
Rite of Wounding|1|149`,
  Seasonal:`Rite of the Winter Winds|2|150
Rite of Reawakening|2|150
The Great Hunt|2|150
Rite of Keres|4|151`,
  Minor:`Bone Rhythms|0|152
Breath of Gaia|0|152
Greet the Moon|0|152
Greet the Sun|0|152
Hunting Prayer|0|153
Prayer for the Prey|0|153`,
};
export const RITES=Object.entries(RITE_BOOK).flatMap(([kind,rows])=>rows.split('\n').map(row=>{
  const [name,level,page]=row.split('|');
  return {kind,name,level:Number(level),page:Number(page)};
}));
const RITE_SPELLINGS={'Rite of Open Caern':'Rite of the Opened Caern','Rite of Opened Bridge':'Rite of the Opened Bridge','Baptisim of Fire':'Baptism of Fire'};
const riteSpellings=new Map(Object.entries(RITE_SPELLINGS).map(([from,to])=>[plain(from),plain(to)]));
export function findRite(name) {
  const key=riteSpellings.get(plain(name)) ?? plain(name);
  return key?RITES.find(r=>plain(r.name)===key):undefined;
}
export const riteFacts=r=>(r.level?'Level '+r.level+' · '+r.kind:'Minor rite')+' · p. '+r.page;
// Levels of the Rites Background. Two minor rites count as one level (p. 113).
export const riteLevels=names=>names.map(findRite).reduce((n,r)=>n+(r?r.level||.5:0),0);
