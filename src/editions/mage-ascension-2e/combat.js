// WW4300, printed pp. 137, 256–265. Never infer injury type from a campaign mark.
export const times = ['1 day','3 days','1 week','1 month','3 months','3 months','3 months'];
export const armour = [[0,0],[1,0],[2,1],[3,2],[4,3],[6,4]];
export const kinds = ['Normal','Aggravated','Natural only'];
export function state(s) {
  return s.combat ?? {
    turn:0, initiative:null, magic:false, stunned:false, stunNext:false, armour:0,
    wounds:s.health.map(v=>v?'Normal':''), treated:0, dead:false, log:[],
  };
}
const whole=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
export function validCombat(s) {
  const c=s.combat;
  return !!c && whole(c.turn,99999) && whole(c.armour,5) &&
    [c.dead,c.magic,c.stunned,c.stunNext].every(v=>typeof v==='boolean') &&
    (c.initiative===null || c.initiative===-1 || whole(c.initiative,200)) &&
    (!c.dead || s.health.every(Boolean)) && whole(c.treated,depth(s)) &&
    Array.isArray(c.wounds) && c.wounds.length===7 &&
    s.health.every((v,i)=>v?kinds.includes(c.wounds[i]):c.wounds[i]==='') &&
    Array.isArray(c.log) && c.log.length<=20 && c.log.every(v=>typeof v==='string'&&v.length<=600);
}
export const depth=s=>s.health.findLastIndex(Boolean)+1;
export const gaps=s=>s.health.slice(0,depth(s)).includes(0);
export const penalty=s=>[0,0,1,1,2,2,5,0][depth(s)];
export function blocked(s) {
  const c=state(s);
  if(c.dead) return 'Dead';
  if(gaps(s)) return 'Review gaps on Sheet I';
  if(depth(s)===7) return 'Incapacitated';
  if(!c.turn) return 'Start combat to roll actions';
  if(c.stunned) return 'Stunned';
  if(c.initiative===-1) return 'Initiative botch';
  return '';
}
function record(s,change,message) {
  const c={...state(s),...change};
  const line=(c.turn?'T'+c.turn+' · ':'')+message;
  return {...s,combat:{...c,log:[line.slice(0,600),...c.log].slice(0,20)}};
}
function requireRule(ok,message) { if(!ok) throw new Error(message); }
export function turn(s,end=false) {
  const c=state(s);
  requireRule(end || (!c.dead && c.turn<99999),'Cannot start another turn.');
  return record(s,{turn:end?0:c.turn+1,initiative:null,magic:false,
    stunned:!end&&c.stunNext,stunNext:false},end?'Combat ended':'Turn begins'+(c.stunNext?' · stunned':''));
}
export function equip(s,index) {
  requireRule(whole(index,5),'Unknown armour class.');
  return record(s,{armour:index},index?'Armour class '+index:'Armour removed');
}
export function manualMark(s,i) {
  const health=s.health.slice();
  health[i]=(health[i]+1)%3;
  if(!s.combat) return {...s,health};
  const c=s.combat, wounds=c.wounds.slice();
  wounds[i]=health[i]?wounds[i]||'Normal':'';
  return record({...s,health},{wounds,dead:c.dead&&health.every(Boolean),
    treated:Math.min(c.treated,depth({health}))},'Manual health edit · level '+(i+1));
}
export function injury(s,n,kind,stun=false,reason='Direct') {
  const c=state(s), d=depth(s);
  requireRule(!gaps(s)&&!c.dead&&whole(n,100)&&kinds.includes(kind),'Check damage and the health track.');
  const dead=d+n>7, health=s.health.slice().fill(1,d,d+n);
  const stunNext=c.stunNext||!!(c.turn&&stun&&n>s.attributes.Stamina);
  return record({...s,health},{dead,stunNext,wounds:c.wounds.slice().fill(kind,d,d+n)},
    reason+' · '+n+' '+kind+' lost'+(dead?' · death':d+n===7?' · incapacitated':''));
}
export function soak(s,n,kind,stun,rng) {
  requireRule(n>0&&whole(n,100),'Enter damage successes.');
  const r=roll(pool(s,'Stamina')+armour[state(s).armour][0],6,{safe:true,rng});
  return injury(s,Math.max(0,n-r.hits),kind,stun,n+' incoming · soak '+r.text);
}
export function natural(s) {
  const d=depth(s);
  requireRule(!state(s).dead&&!gaps(s)&&s.health[d-1]===1,'No temporary wound to recover.');
  return remove(s,1,0,false,'Rested '+times[d-1]);
}
function remove(s,count,cost,self,message,magical=false) {
  const c=state(s), left=depth(s)-count;
  return record({...s,health:s.health.slice().fill(0,left),quintessence:s.quintessence-cost},
    {wounds:c.wounds.slice().fill('',left),treated:magical?left:Math.min(left,c.treated),
      magic:c.magic||!!(self&&c.turn)},message+' · recovered '+count);
}
// Apply an already resolved Life effect, after assigning successes to healing (pp. 171, 202).
export function heal(s,{successes,count,self,vulgar,permission}) {
  const c=state(s), d=depth(s);
  requireRule(!c.dead&&!gaps(s)&&count>0&&whole(count,d),'Check health levels.');
  requireRule(!self||(s.spheres.Life>=2&&s.arete>=2&&d<7&&(!c.turn||(!blocked(s)&&!c.magic))),
    'Self-healing needs Life 2, Arete 2 and an available action.');
  requireRule(whole(successes,100)&&count<=([0,0,2,6,8,10][successes]??3*successes),'Too few healing successes.');
  requireRule(d-count>=c.treated||permission,'Repeat treatment requires Storyteller approval after recovery time.');
  const wounds=c.wounds.slice(d-count,d);
  requireRule(!wounds.includes('Natural only')&&!s.health.slice(d-count,d).includes(2),'Natural-only or permanent mark.');
  const cost=wounds.filter(k=>k==='Aggravated').length;
  requireRule(!cost||vulgar,'Aggravated wounds require vulgar magick.');
  requireRule(!self||s.quintessence>=cost,'Insufficient Quintessence.');
  return remove(s,count,self?cost:0,self,'Life · '+(self?'self':'other healer')+' spent '+cost+' Quintessence',true);
}
export function spendMagic(s) {
  requireRule(!blocked(s)&&!state(s).magic,'Magick unavailable.');
  return record(s,{magic:true},'Magick roll used');
}
export function roll(dice,difficulty,{safe=false,specialty=false,rng=Math.random}={}) {
  requireRule(whole(dice,100)&&whole(difficulty,10)&&difficulty>=2,'Invalid roll.');
  const faces=[];
  let score=0;
  for(let i=0;i<dice;i++) {
    let face;
    do {
      requireRule(faces.length<200,'Excessive rerolls.');
      face=1+Math.floor(rng()*10);
      faces.push(face);
      score+=face===1?-1:Number(face>=difficulty);
    } while(specialty&&face===10);
  }
  const hits=Math.max(0,score), botch=!safe&&score<0;
  return {hits,botch,text:dice+'d10 vs '+difficulty+' ['+faces.join(' ')+'] → '+(botch?'botch':hits)};
}
export function pool(s,attribute,ability,adjust=0) {
  return Math.max(0,s.attributes[attribute]+(s.abilities[ability]||0)+adjust-penalty(s));
}

// Damage is a fixed dice count or a Strength offset. Special moves use p. 259.
export const moves=[
  ['Punch','Brawl',6,'Str'],['Kick','Brawl',7,'Str+1'],['Grapple','Brawl',6,'Str'],
  ['Body slam','Brawl',7,'Str'],['Bite','Brawl',5,'Str+1'],['Claw','Brawl',6,'Str+2'],
  ['Sap','Melee',4,'Str'],['Club','Melee',4,'Str+1'],['Knife','Melee',4,'Str+1'],
  ['Foil','Melee',5,'Str+3'],['Saber','Melee',6,'Str+4'],['Axe','Melee',7,'Str+5'],
  ['Light revolver','Firearms',6,'4'],['Heavy revolver','Firearms',7,'6'],
  ['Light pistol','Firearms',7,'4'],['Heavy pistol','Firearms',8,'5'],['Rifle','Firearms',8,'8'],
  ['Small SMG','Firearms',7,'4'],['Large SMG','Firearms',6,'4'],['Assault rifle','Firearms',7,'7'],
  ['Shotgun','Firearms',6,'8'],['Semi-auto shotgun','Firearms',7,'8'],['Crossbow','Firearms',7,'5',false],
  ['Do punch','Do',6,'3'],['Do kick','Do',7,'4'],['Do flying kick','Do',8,'5'],['Do throw','Do',8,'3'],
];
export function weapon(row,mode) {
  const ability=mode==='Crossbow'?'Firearms':mode;
  return ['Sheet II · '+row.Weapon.slice(0,60),ability,Number(row.Difficulty),row.Damage,mode!=='Crossbow'];
}
export function baseDamage(s,value) {
  const str=value.replace(/\s/g,'');
  const match=/^str(?:ength)?([+-]\d+)?$/i.exec(str);
  const n=match?s.attributes.Strength+Number(match[1]||0):/^\d+$/.test(str)?Number(str):NaN;
  return whole(n,40)?n:null;
}
export function actionInfo(s,move,adjust=0,modifier=0) {
  const [,ability,base]=move, attr=ability==='Alertness'?'Wits':'Dexterity';
  const diff=base+modifier+(attr==='Dexterity'?armour[state(s).armour][1]:0);
  const specialty=[attr,ability].filter(t=>(s.attributes[t]||s.abilities[t])>=4&&s.specialities[t].trim());
  const dice=pool(s,attr,ability,adjust);
  return {attr,ability,dice,specialty,difficulty:whole(base,10)&&base>=2?Math.min(10,Math.max(2,diff)):null};
}
export function act(s,move,{adjust=0,modifier=0,opposed=0,specialty=false}={},rng) {
  const [name,skill,,value,bonus=true]=move, c=state(s);
  const {dice,difficulty,specialty:eligible}=actionInfo(s,move,adjust,modifier);
  requireRule(!blocked(s),blocked(s));
  requireRule(dice&&difficulty&&whole(opposed,100),'Check dice, difficulty and opposing successes.');
  requireRule(skill!=='Do'||s.abilities.Do,'Do training required.');
  requireRule(skill!=='Alertness'||c.initiative===null,'Initiative already rolled.');
  const damage=skill==='Alertness'||skill==='Dodge'?null:baseDamage(s,value);
  requireRule(['Alertness','Dodge'].includes(skill)||damage!==null,'Check Sheet II damage.');
  const r=roll(dice,difficulty,{specialty:specialty&&eligible.length>0,rng});
  const line=name+' · '+r.text;
  if(skill==='Alertness') return record(s,{initiative:r.botch?-1:r.hits},line);
  if(skill==='Dodge') return record(s,{},line+' · cancel up to '+r.hits+' attack successes');
  const net=Math.max(0,r.hits-opposed), result=line+' · dodge '+opposed+' · net '+net;
  if(name==='Grapple') return record(s,{},result+(net?' · target loses attacks. Pin if net exceeds Strength. Harm next turn.':' · miss, fall prone'));
  if(name==='Body slam'&&net<3) return record(s,{},result+' · prone, no dice left. Apply '+(3-net)+' self-damage separately.');
  if(!net) return record(s,{},result+' · miss');
  const extra=name==='Body slam'?net-3:skill==='Do'||(skill==='Firearms'&&bonus)?net:0;
  const hit=roll(Math.max(0,damage+extra-penalty(s)),6,{safe:true,rng});
  const note=name==='Body slam'?' · target +2 difficulty, Dex + Athletics vs '+(net+3):
    name==='Do throw'?' · throw '+(2*net)+' ft':'';
  return record(s,{},result+' · damage '+hit.text+' before target soak'+note);
}

export function classify(s,index,kind) {
  requireRule(whole(index,6)&&s.health[index]&&kinds.includes(kind),'Select a marked wound.');
  const wounds=state(s).wounds.slice();
  wounds[index]=kind;
  return record(s,{wounds},'Corrected wound '+(index+1)+' · '+kind);
}
