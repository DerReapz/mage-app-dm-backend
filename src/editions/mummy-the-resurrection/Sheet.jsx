import Overview from './Overview.jsx';
import Experience from './Experience.jsx';
import { attributes, abilities, validate } from './schema.js';
import { isTrack, settle, updateTrack } from './tracks.js';
import { Identity, Traits, Hekau, Advantages, RatedRows, Details } from './Fields.jsx';
import { findSpell } from './hekau.js';
import InventoryPage from '../InventoryPage.jsx';
import HistoryPage from '../history/HistoryPage.jsx';
import SheetShell, { withField } from '../SheetShell.jsx';

const traitTables=Object.entries({attributes,abilities}).map(([section,groups])=>
  ({section,names:Object.keys(groups).map(name=>name.toLowerCase())}));
const notes=[
  ['allies','Allies'],['influence','Influence'],['contacts','Contacts'],['resources','Resources'],
  ['fame','Fame'],['status','Status'],['other','Other background','otherName'],['other2','Second background','otherName2'],
];
const possessions=[['vessels','Vessels'],['vehicles','Vehicles']];
const tomb=['tomb','Tomb',[['tombLocation','Location'],['tombDescription','Description']]];
const leaf={
  story:[['History','history',12]], journals:[], chart:'Group chart',
  bio:[['Age','trueAge'],['Apparent age','apparentAge'],['Date of birth','dob'],['Hair','hair'],['Eyes','eyes'],['Race','race'],
    ['Nationality','nationality'],['Height','height'],['Weight','weight'],['Sex','sex']],
  description:[['Description','appearance',10]],
};

function Screen({tab,part,setPart,detail,panel,phone,props,charId,sheet,setSheet,commit,card,settings}) {
  const traits=traitTables.find(t=>t.names.includes(part));
  if (tab===4) return <Experience sheet={sheet} commit={commit}/>;
  if (tab===1) return <Details {...props} part={phone?detail:null}/>;
  if (tab===2) return <InventoryPage panel={phone?panel:null} charId={charId} sheet={sheet} setSheet={setSheet} card={card} hideVehicles
    notes={notes} possessions={possessions} place={tomb}/>;
  if (tab===3) return <HistoryPage panel={phone?panel:null} sheet={sheet} setSheet={setSheet} card={card} leaf={leaf}/>;
  const rows=<div className="two"><RatedRows {...props}/><RatedRows {...props} other to={phone?99:6}/></div>;
  if (!phone) return <>
    <Identity {...props}/><Traits {...props} section="attributes"/><Traits {...props} section="abilities"/>
    <Hekau {...props}/>{rows}<Advantages {...props}/>
  </>;
  if (part==='identity') return <>
    <Identity {...props}/><button className="edition-switch" onClick={settings}>Character edition</button>
  </>;
  if (part==='hekau') return <Hekau {...props}/>;
  if (part==='backgrounds') return rows;
  if (part==='advantages') return <Advantages {...props}/>;
  return <Traits phone key={traits.section} {...props} section={traits.section}
    table={traits.names.indexOf(part)} setTable={i=>setPart(traits.names[i])}/>;
}

const book={
  label:'Mummy',unnamed:'Unnamed mummy',validate,Overview,Screen,settle,
  change(sheet,path,v) {
    if (isTrack(path[0])) return updateTrack(sheet,path,v);
    const next=withField(sheet,path,v);
    // A spell chosen from the book brings its level along.
    const spell=path[0]==='spells' && path[2]==='Name' && !sheet.spells[path[1]].Level.trim() && findSpell(v);
    return spell ? withField(next,['spells',path[1],'Level'],String(spell.level)) : next;
  },
  pages:['Character','Details','Inventory','History'],
  tools:[[4,'XP','Experience']],
  menu:[
    ['Character',[['0:identity','Identity'],['0:physical','Physical'],['0:social','Social'],['0:mental','Mental'],
      ['0:talents','Talents'],['0:skills','Skills'],['0:knowledges','Knowledges'],['0:hekau','Hekau & spells'],
      ['0:advantages','Advantages & health'],['0:backgrounds','Backgrounds & traits']]],
    ['Details',[['1:merits','Merits & flaws'],['1:traits','Other traits'],['1:spells','Spells & rituals'],['1:weapons','Weapons & armour']]],
    ['Inventory',[['2:expanded','Expanded backgrounds'],['2:possessions','Possessions'],['2:tomb','Tomb']]],
    ['History',[['3:history','History'],['3:description','Description'],['3:cabal','Group chart'],['3:sketch','Character sketch']]],
  ],
};
export default function Sheet(props) { return <SheetShell {...props} book={book}/>; }
