// Names and numbers only. The effects themselves stay in the rulebook, which is why each
// entry carries its page.
// One row: name | S spell, R ritual, E either | dice pool trait | difficulty | Sekhem | page
const BOOK = {
  Alchemy: [
    `Analyze Material|S|Intelligence|6|None|83
Cloud of Smoke|S|Occult|6|1|83
Drink of Seven Days' Rest|R|Medicine|4|None|84
Mild Poison|R|Poisons|8|None|84
Potion of Resilience|R|Medicine|7|None|84
Simple Elixir|R|Occult|7|None|84
Simple Philtre|R|Occult|7|None|84
Simple Tonic|R|Medicine|7|None|85
Stasis|S|Occult|6|1|85`,
    `Blood of the Snake|R|Poisons|7|None|85
Cobra Spit|R|Occult|8|1|85
Essence of Longing|R|Seduction|7|None|85
Eyes of the Ka|R|Thanatology|7|None|86
Ice of the Desert|S|Occult|7|1|86
Lesser Quiddity|S|Occult|7|1|86
Reed of Hidden Currents|S|Occult|7|None|86
Spark of Ra|S|Occult|8|1|86`,
    `Complex Elixir|R|Occult|8|1|86
Complex Philtre|R|Occult|7|1|87
Complex Tonic|R|Medicine|7|1|87
Dangerous Poison|R|Poisons|7|1|87
One Hundred Thousand Tongues|R|Linguistics|7|None|87
Potion of Valor|R|Medicine|7|1|87
Salts of the Dead|S|Thanatology|7|1|87
Tears of Isis|R|Occult|6|2 + amount stored|87`,
    `Ashes to Ashes|S|Occult|8|3|88
Greater Quiddity|S|Occult|7|2|88
Panacea|R|Medicine|7|4|88
Philosopher's Stone|R|Occult|9|3|88
Potion of the Separable Ka|R|Meditation|7|3|88`,
    `Catalyst Crucible|S|Occult|8|Special|88
Deadly Poison|R|Poisons|8|2|89
Dust to Dust|S|Thanatology|8 (undead 6)|2 + damage sought|89
Flesh of the Gods|S|Thanatology|8|3|89
Potent Elixir|R|Occult|7|2|89
Potent Philtre|R|Occult|7|2|89
Potent Tonic|R|Medicine|7|2|89
Potion of the Divine|R|Medicine|7|3|89
Potion of the Vile Body|R|Poisons|8|5|90`,
  ],
  Amulets: [
    `Ashen Shroud|S|Thanatology|7|None|92
Eye of the Horizon|S|Perception|6|None|92
Simple Ward|R|Crafts|6|5|92
Warding Sign|S|Occult|6|None|92
Wood Ward|R|Crafts|7|10|92`,
    `Amulet of Cloud Walking|R|Occult|7|12|93
Lesser Talisman|R|Crafts|7|8|93
Lesser Ward|R|Crafts|7|10|93
Prayer of the Aken|S|Occult|6|None|93
Scarab of Life|R|Thanatology|7|10|94`,
    `Metal Ward|R|Crafts|7|18|94
Major Ward|R|Crafts|7|18|94
Sign of Luck|S|Divination|7|None|94
Veil of Amaunet|R|Perception|8|20|94
Wrappings of Imhotep|S|Medicine|6|1|95`,
    `Ebon Binding|R|Thanatology|7|15|95
Eye of Sekhmet|S|Occult|7|2|95
Geb's Blessing|R|Survival|8|50|95
Greater Veil of Amaunet|R|Perception|8|50|95
Greater Talisman|R|Crafts|7|30|96
Greater Ward|R|Crafts|7|40|96`,
    `Buckle of Isis|R|Occult|8|80|96
Princely Talisman|R|Crafts|8|75|96
Princely Ward|R|Crafts|8|80|96
Scarab of Death|R|Crafts|7|50|96
Ward of Permanence|R|Crafts|7|100 + the other ritual|96
Wrappings of Osiris|S|Medicine|7|2|97`,
  ],
  Celestial: [
    `Becalm|S|Occult|6|1|98
Grip the Water|R|Occult|7|2|98
Hanging the Stars|R|Occult|Varies|Special|98
Hiding the Stars|R|Divination|6|None|99
Simple Weather Magic|R|Occult|Varies|Varies|99
Weather Sight|S|Divination|6|None|99`,
    `Book of Thoth|S|Divination|7|1|100
Lesser Weather Magic|R|Occult|Varies|Varies|101
Read the Stars|R|Divination|Special|None|101
Sahu-Ra|S|Appearance|6|1|102
Weather Whispers|S|Divination|7|None|102`,
    `Call the Stars|R|Occult|8|2|102
Divine Forms|S|Meditation|8|1|102
Major Weather Magic|R|Occult|Special|Special|102`,
    `Greater Weather Magic|R|Occult|Special|Special|103
Ra's Awakening|S|Cosmology|7|2|103
Read the Tree of Life|R|Divination|8|1|104
Sandstorm|E|Occult|8|3 + 1 per extra damage level|104
Wisdom of Isis|S|Occult|Opposing magic|2|104`,
    `Divine Greatness|S|Meditation|8|2|105
Plague of Ma'at|R|Occult|9|10|105
Potent Weather Magic|R|Occult|Special|Special|106
Rousing Apophis|R|Occult|9|15|106`,
  ],
  Effigy: [
    `Command Simple Implement|S|Wits|6|None|108
Simple Creature|R|Crafts|6|3, then 1 per week|108
Simple Inertion|S|Manipulation|6|None|108
Simple Servitor|R|Crafts|6|1, then 1 per month|109
Simple Wrest|S|Manipulation|6|1 + special|109`,
    `Command Lesser Implement|S|Wits|6|1|109
False Door|E|Crafts|7|Special|109
Lesser Chattel|R|Crafts|6|2, then 1 per week|110
Lesser Creature|R|Crafts|7|4, then 1 per week|110
Lesser Inertion|S|Manipulation|7|None|110
Lesser Wrest|S|Manipulation|7|1 + special|110`,
    `Command Complex Implement|S|Wits|6|2|110
Complex Chattel|R|Crafts|6|3, then 1 per week|110
Major Bond of Fate|R|Occult|8|6, then 1 per scene|111
Major Creature|R|Crafts|8|8, then 2 per week|111
Major Inertion|S|Manipulation|7|1|111
Major Relic|S|Occult|8|3|111
Major Wrest|S|Manipulation|7|1 + special|111
Modest Reflection|R|Occult|7|2, then 1 per day|112
Overseer|R|Crafts|7|2, then 1 per week|112
Sekhem Vessel|R|Crafts|6|8|112`,
    `Greater Relic|S|Occult|8|5|112
Guard|R|Crafts|8|4, then 1 per week|112
Majestic Reflection|R|Occult|8|4, then 1 per day|113
Superior Bond of Fate|R|Occult|8|7, then 2 per scene|113
Superior Chattel|R|Crafts|7|5, then 1 per day|113
Superior Creature|R|Crafts|8|15, then 1 per day|113
Superior Inertion|S|Manipulation|8|1|113
Superior Wrest|S|Manipulation|8|1 + special|113`,
    `Ka Vessel|R|Crafts|9|50, then 1 per scene|114
Living Bond of Fate|R|Occult|9|20, then 2 per scene|114
Princely Chattel|R|Crafts|8|10, then 2 per day|114
Princely Creature|R|Crafts|9|25, then 1 per day|114
Princely Inertion|S|Manipulation|8|1|114
Princely Reflection|R|Occult|8|7, then 2 per day|114
Princely Relic|S|Occult|9|10|114
Princely Wrest|S|Manipulation|8|1 + special|115`,
  ],
  Necromancy: [
    `Body Preservation|R|Thanatology|7|3|115
Death's Shroud|S|Thanatology|6|1|115
Ghost Lantern|S|Occult|5|1|116
Judge the Soul|S|Divination|6|None|116
Separate Ka|S|Occult|7|1|116
Stormwalk|S|Cosmology|6|None|117
Summon the Dead|R|Occult|6|1|117`,
    `Banish the Dead|S|Occult|Target's Willpower|None|117
Bind the Dead|R|Occult|6|2|118
Fertility of Osiris|R|Occult|9|1|118
Revisit Death|R|Divination|6|None|118
Sense the Dead|R|Awareness|6|1|119
Storm Shield|S|Occult|7|2|119`,
    `Bind the Living|R|Occult|7|3|119
Death's Hand|S|Occult|8|3|120
Manifestation|R|Occult|6|3|120
Separate Ba|S|Occult|6|1|120
Shadow Portal|R|Cosmology|7|2|120`,
    `Amenti's Grace|R|Occult|8|5|121
Animate Corpse|R|Thanatology|8|3|121
Khaibit's Embrace|S|Occult|8|10|121
Sever Soul|S|Occult|6|3|122
Sin-Eating|R|Meditation|8|2|122`,
    `Call the Khaibit|S|Occult|8|2|122
Entrap the Ba|R|Occult|9|3|123
Heart of Life|R|Thanatology|9|7|123
Panoply of Shadow|R|Stamina|9|20|123
Reshape the Lost Soul|S|Manipulation|8|3|123
Scouring Oblivion|R|Thanatology|9|5|124`,
  ],
  Nomenclature: [
    `Asking the Trees|S|Survival|6|None|126
Forgetting the Stone|S|Science|6|1|126
Forgetting the Tree|S|Survival|6|1|126
Name the Secret|R|Divination|6|None|126
Naming the Warning|S|Animal Ken|Special|None|126`,
    `Becoming the Stone|S|Science|7|1|127
Becoming the Tree|S|Survival|7|1|127
Cloud the Name|R|Divination|7|None|127
Command the Beast|S|Animal Ken|7|1|128
Mend Flesh|S|Medicine|5|1|128`,
    `Become Animal|S|Animal Ken|8|2|128
Command Thought|S|Manipulation|Target's Willpower|2|128
Name of Hekau|S|Occult|Target's level + 3|1 + the target's cost|129
Whispers to the Heart|S|Manipulation|Target's Willpower|1|129`,
    `Enslave|R|Manipulation|Target's Willpower|3|129
Fortify Flesh|R|Stamina|8|2|130
Naming the Body's Destruction|S|Medicine|7 to 9|2 to 5|130
Speaking All Names|R|Linguistics|7|1|130`,
    `Forgetting the Person|R|Manipulation|9|30|130
Ptah's Word|R|Manipulation|9|8|131
Whispers to the Body|S|Manipulation|7|5|131
Word of Authority|S|Manipulation|8|4|131`,
  ],
};

export const HEKAU_PATHS = Object.keys(BOOK);
export const KINDS = { S: 'Spell', R: 'Ritual', E: 'Spell or ritual' };

export const SPELLS = HEKAU_PATHS.flatMap(path => BOOK[path].flatMap((block, i) => block.split('\n').map(line => {
  const [name, kind, trait, difficulty, sekhem, page] = line.split('|');
  return { name, path, level: i + 1, kind: KINDS[kind], trait, difficulty, sekhem, page: Number(page) };
})));

const fold = text => String(text || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9]+/g, ' ').trim();
const byName = new Map(SPELLS.map(spell => [fold(spell.name), spell]));

// Elixirs, wards and talismans are learned one variety at a time, so "Simple Ward: Heart" is the
// book's Simple Ward with a note after it.
export function findSpell(name) {
  return byName.get(fold(name)) || byName.get(fold(String(name || '').split(/[:(]/)[0])) || null;
}
export const VARIETIES = /^(?:Simple|Complex|Potent) (?:Elixir|Philtre)$|(?:Simple|Lesser|Major|Greater|Princely) (?:Ward|Talisman)$|^Plague of Ma'at$/;
