import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sheetOf } from '../editions/world-of-darkness/schema.js';
import { bookEditions } from './rulebooks.js';
import { canReward, characterSummary, chartName, describeCharacter, editions, narrativeFields, rewardEditions, rewardNames, sessionCharacters, waitingEditions } from './characterEdition.js';

const row = { name: 'Test', sheet: { identity: { name: 'Ada' }, arete: [true] } };
test('legacy sheets use the unconfirmed profile, never a named publication edition', () => {
  const view = describeCharacter(row);
  assert.equal(view.supported, true);
  assert.equal(view.name, 'Ada');
  assert.match(view.label, /unconfirmed/);
  assert.equal(view.version, 1);
});

test('unknown, future and malformed sheets use the original read-only data', () => {
  for (const other of [{ edition_id: 'other' }, { schema_version: 12 }, { sheet: { health: 5 } },
    { sheet: { spheres: [null] } }, { sheet: { identity: { name: {} } } }]) {
    const input = { ...row, ...other };
    const before = structuredClone(input);
    assert.equal(describeCharacter(input).supported, false);
    assert.deepEqual(input, before);
  }
});

test('the roster requests metadata, with a restricted legacy retry', async () => {
  const calls = [];
  let code = '42703';
  const client = { from: () => ({ select(columns) {
    calls.push(columns);
    return { eq: () => ({ order: () => columns.includes('edition_id') ?
      { error: { code, message: 'missing edition_id' } } : { data: [row] } }) };
  } }) };
  assert.deepEqual((await sessionCharacters(client, 's')).data, [row]);
  assert.match(calls[0], /edition_id,schema_version,source_char_id/);
  assert.equal(calls.length, 2);
  code = '42501';
  assert.equal((await sessionCharacters(client, 's')).error.code, code);
  assert.equal(calls.length, 3);
});

test('explicit null tracks fall back to read-only data while omitted tracks retain defaults', () => {
  assert.equal(describeCharacter({ sheet: {} }).supported, true);
  for (const track of ['health', 'willpower', 'arete', 'quint', 'paradox']) {
    const sheet = { [track]: null };
    assert.equal(describeCharacter({ sheet }).supported, false);
    assert.equal(sheet[track], null);
  }
});

test('each narrative field can be the only visible one', () => {
  assert.deepEqual(narrativeFields({ notes: '' }), []);
  for (const key of ['appearance', 'distFeatures', 'history', 'possessions', 'notes', 'awakening']) {
    assert.deepEqual(narrativeFields({ [key]: 'A story' }), [key]);
  }
});

test('Second Edition requires its own tracks, schema and numeric ratings',()=>{
  const second={edition_id:'mage-ascension-2e',schema_version:1,sheet:{
    identity:{name:'Ada',tradition:'Verbena'},arete:2,attributes:{Appearance:3},
    abilities:{Dodge:2},spheres:{Life:2},health:Array(7).fill(0),willBoxes:Array(10).fill(1),
  }};
  assert.equal(describeCharacter(second).supported,true);
  assert.equal(describeCharacter({...second,schema_version:2}).supported,false);
  assert.equal(describeCharacter({...second,sheet:row.sheet}).supported,false);
  second.sheet.attributes.Appearance=6;
  assert.equal(describeCharacter(second).supported,false);
});

test('Mummy sheets show with their own tracks and refuse damaged ones',()=>{
  const mummy=()=>({edition_id:'mummy-the-resurrection',schema_version:1,sheet:{
    identity:{name:'Ada',amenti:'Sefekhi'},balance:6,willpower:5,sekhem:0,attributes:{Strength:6},
    abilities:{Riding:2},hekau:{Necromancy:3},health:Array(12).fill(3),willBoxes:Array(10).fill(1),sekhemBoxes:Array(10).fill(0),
  }});
  const view=describeCharacter(mummy());
  assert.equal(view.supported,true);
  assert.match(view.label,/^Mummy/);
  for (const edit of [s=>{s.health.pop();},s=>{s.abilities.Riding=6;},s=>{delete s.sekhemBoxes;},s=>{s.balance='6';},s=>{s.identity.amenti={};}]) {
    const row=mummy();
    edit(row.sheet);
    assert.equal(describeCharacter(row).supported,false,String(edit));
  }
  assert.equal(describeCharacter({edition_id:'constructor',sheet:{}}).supported,false);
});

test('rewards go to the editions the database allows, and only 2nd Edition before update 023',async()=>{
  const answer=result=>rewardEditions({rpc:async()=>result});
  const old=await answer({error:{code:'PGRST202'}}), now=await answer({data:['mage-ascension-2e','mummy-the-resurrection']});
  assert.equal(await answer({error:{message:'offline'}}),null);
  const row={edition_id:'mummy-the-resurrection',schema_version:1,source_char_id:'one',sheet:{
    identity:{name:'Ada',amenti:'Sefekhi'},balance:1,willpower:5,sekhem:1,attributes:{},abilities:{},hekau:{},
    health:Array(12).fill(0),willBoxes:Array(10).fill(0),sekhemBoxes:Array(10).fill(0)}};
  assert.equal(canReward(row,old),false);
  assert.equal(canReward(row,now),true);
  assert.equal(canReward({...row,source_char_id:null},now),false);
  assert.equal(canReward({...row,sheet:{}},now),false);
  assert.equal(canReward({...row,edition_id:'mage-ascension-m20'},now),false);
});

test('Werewolf sheets show with their own tracks and wait for their database update',()=>{
  const werewolf=()=>({edition_id:'werewolf-the-apocalypse-2e',schema_version:1,source_char_id:'one',sheet:{
    identity:{name:'Runs-Ahead',tribe:'Fianna'},rank:1,attributes:{Strength:5},abilities:{'Primal-Urge':3},
    renown:{Glory:10},temporary:{Glory:4},health:Array(7).fill(3),
    ...Object.fromEntries(['rage','gnosis','willpower'].flatMap(k=>[[k,3],[k+'Boxes',[1,1,2,...Array(7).fill(0)]]])),
  }});
  assert.equal(describeCharacter(werewolf()).supported,true);
  assert.match(describeCharacter(werewolf()).label,/^Werewolf/);
  assert.deepEqual([chartName(werewolf()),chartName({edition_id:'mummy-the-resurrection'}),chartName({})],['Pack chart','Group chart','Cabal chart']);
  for (const edit of [s=>{s.health.pop();},s=>{s.attributes.Strength=6;},s=>{delete s.gnosisBoxes;},s=>{s.rank='1';},s=>{s.identity.tribe=null;},s=>{s.renown=[11];}]) {
    const row=werewolf();
    edit(row.sheet);
    assert.equal(describeCharacter(row).supported,false,String(edit));
  }
  assert.equal(describeCharacter({edition_id:'werewolf-the-apocalypse-2e',sheet:{}}).name,'Unnamed werewolf');
  assert.equal(canReward(werewolf(),['mage-ascension-2e','mummy-the-resurrection']),false);
  assert.equal(canReward(werewolf(),['werewolf-the-apocalypse-2e']),true);
});

test('Changeling sheets show with both kinds of health and wait for their database update',()=>{
  const changeling=()=>({edition_id:'changeling-the-dreaming-2e',schema_version:1,source_char_id:'one',sheet:{
    identity:{name:'Maren',kith:'Sidhe',seeming:'Wilder'},attributes:{Appearance:7},abilities:{Kenning:3},realms:{Fae:2},
    banality:3,temporaryBanality:9,extraBruised:3,health:Array(10).fill(2),chimerical:Array(10).fill(1),
    ...Object.fromEntries(['glamour','willpower'].flatMap(k=>[[k,3],[k+'Boxes',[1,1,2,...Array(7).fill(0)]]])),
  }});
  assert.equal(describeCharacter(changeling()).supported,true);
  assert.match(describeCharacter(changeling()).label,/^Changeling/);
  assert.equal(chartName(changeling()),'Motley chart');
  for (const edit of [s=>{s.chimerical.pop();},s=>{s.health[0]=3;},s=>{s.attributes.Appearance=8;},s=>{delete s.glamourBoxes;},s=>{s.extraBruised=4;},
    s=>{s.identity.kith=null;},s=>{s.realms=null;},s=>{s.temporaryBanality='1';}]) {
    const row=changeling();
    edit(row.sheet);
    assert.equal(describeCharacter(row).supported,false,String(edit));
  }
  assert.equal(describeCharacter({edition_id:'changeling-the-dreaming-2e',sheet:{}}).name,'Unnamed changeling');
  assert.equal(canReward(changeling(),['mage-ascension-2e','werewolf-the-apocalypse-2e']),false);
  assert.equal(canReward(changeling(),['changeling-the-dreaming-2e']),true);
});

test('every edition has its names, its page and its database update',()=>{
  const source=readFileSync(new URL('../screens/CharacterSheetView.jsx',import.meta.url),'utf8');
  for (const [id,e] of Object.entries(editions)) {
    for (const key of ['label','unnamed','chart']) assert.ok(e[key],id+' '+key);
    assert.equal(typeof e.check,'function');
    assert.equal(e.check(undefined),false,id+' refuses a missing sheet');
    if (id!=='mage-ascension-unconfirmed') assert.ok(source.includes("'"+id+"':"),id+' has a page');
    if (e.reward) assert.match(e.update,/^\d{3}$/);
  }
  assert.equal(rewardNames,'Second Edition, Mummy, Werewolf and Changeling');
});

test('the character list names what matters in each edition',()=>{
  const line=(edition_id,sheet)=>Object.values(characterSummary({edition_id,sheet}));
  assert.deepEqual(line('mage-ascension-2e',{identity:{tradition:'Verbena'},arete:3}),['Verbena','ARETE\u00a03']);
  assert.deepEqual(line(undefined,{arete:[true,true,false]}),['—','ARETE\u00a02']);
  assert.deepEqual(line('mummy-the-resurrection',{identity:{amenti:'Sefekhi'},balance:4}),['Sefekhi','BALANCE\u00a04']);
  assert.deepEqual(line('werewolf-the-apocalypse-2e',{identity:{tribe:''},rank:2}),['—','RANK\u00a02']);
  assert.deepEqual(line('changeling-the-dreaming-2e',{identity:{kith:'Pooka',seeming:'Grump'},glamour:3}),['Pooka Grump','GLAMOUR\u00a03']);
});

test('an edition that waits for its database update is named with that update',()=>{
  const row={edition_id:'mummy-the-resurrection',schema_version:1,source_char_id:'one',sheet:{
    identity:{name:'Ada',amenti:'Sefekhi'},balance:1,willpower:5,sekhem:1,attributes:{},abilities:{},hekau:{},
    health:Array(12).fill(0),willBoxes:Array(10).fill(0),sekhemBoxes:Array(10).fill(0)}};
  assert.deepEqual(waitingEditions([row],['mage-ascension-2e']),[{id:'mummy-the-resurrection',name:'Mummy',update:'023'}]);
  assert.deepEqual(waitingEditions([row],['mage-ascension-2e','mummy-the-resurrection']),[]);
});

test('a sheet of any other game shows under its own name and refuses damage',()=>{
  const row=()=>({edition_id:'world-of-darkness',schema_version:1,source_char_id:'one',sheet:sheetOf({game:'Wraith: The Oblivion',edition:'2nd Edition',name:'Ada',
    sections:[{title:'Advantages',kind:'pool',rows:[{name:'Willpower',value:6,used:1}]},{title:'Health',kind:'health',rows:[{name:'Hurt',used:2}]}]})});
  const view=describeCharacter(row());
  assert.deepEqual([view.supported,view.name,chartName(row())],[true,'Ada','Group chart']);
  assert.deepEqual(characterSummary(row()),{group:'Wraith: The Oblivion',rating:'WILLPOWER\u00a06'});
  for (const edit of [s=>{s.sections[0].rows[0].value=11;},s=>{s.sections[1].rows=null;},s=>{s.game=null;},s=>{s.page4={};}]) {
    const broken=row();
    edit(broken.sheet);
    assert.equal(describeCharacter(broken).supported,false,String(edit));
  }
  assert.equal(canReward(row(),['mage-ascension-2e']),false);
  assert.ok(!bookEditions.some(({id})=>id==='world-of-darkness'));
});
