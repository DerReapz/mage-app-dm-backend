import Overview from './Overview.jsx';
import Experience from './Experience.jsx';
import { attributes, abilities, validate } from './schema.js';
import { isTrack, settle, updateTrack } from './tracks.js';
import { Arts, Backgrounds, Birthrights, Details, Health, Identity, Other, Tempers, Threshold, Traits } from './Fields.jsx';
import Paper, { Overflow } from './Paper.jsx';
import { ExperienceNotes } from '../SheetFields.jsx';
import { noteBoxes } from './paper.js';
import InventoryPage from '../InventoryPage.jsx';
import HistoryPage from '../history/HistoryPage.jsx';
import SheetShell, { withField } from '../SheetShell.jsx';

const traitTables=Object.entries({attributes,abilities}).map(([section,groups])=>
  ({section,names:Object.keys(groups).map(name=>name.toLowerCase())}));
const notes=[...noteBoxes,['other','Other background','otherName']];
const possessions=[['treasures','Treasures and chimera'],['vehicles','Vehicles']];
const freehold=['freehold','Freehold',[['holdingLocation','Location'],['holdingDescription','Description']]];
const leaf={
  story:[['Chrysalis','chrysalis',5],['History','history',12]], journals:[], chart:'Motley chart',
  bio:[['Mortal age','trueAge'],['Apparent age','apparentAge'],['Date of birth','dob'],['Hair','hair'],['Eyes','eyes'],['Race','race'],
    ['Nationality','nationality'],['Height','height'],['Weight','weight'],['Sex','sex']],
  description:[['Further description','appearance',10]],
};

function Screen({tab,part,setPart,detail,panel,phone,props,charId,sheet,setSheet,commit,card,settings,open}) {
  const traits=traitTables.find(t=>t.names.includes(part));
  // On a wide screen the character is edited on the printed pages themselves.
  if (!phone && tab<2) return <><Paper key={tab} {...props} open={open} pages={tab?[1]:undefined}/><Overflow {...props}/></>;
  if (tab===4) return <Experience sheet={sheet} commit={commit}/>;
  if (tab===1) return <Details {...props} part={detail}/>;
  if (tab===2) return <InventoryPage panel={phone?panel:null} charId={charId} sheet={sheet} setSheet={setSheet} card={card} hideVehicles
    notes={notes} possessions={possessions} place={freehold}/>;
  if (tab===3) return <HistoryPage panel={phone?panel:null} sheet={sheet} setSheet={setSheet} card={card} leaf={leaf}/>;
  if (part==='identity') return <>
    <Identity {...props}/><button className="edition-switch" onClick={settings}>Character edition</button>
  </>;
  if (part==='backgrounds') return <Backgrounds {...props}/>;
  if (part==='arts') return <Arts {...props}/>;
  if (part==='tempers') return <Tempers {...props}/>;
  if (part==='health') return <Health {...props}/>;
  if (part==='other') return <><Other {...props}/><ExperienceNotes {...props}/></>;
  if (part==='birthrights') return <Birthrights {...props}/>;
  if (part==='threshold') return <Threshold {...props}/>;
  return <Traits phone key={traits.section} {...props} section={traits.section}
    table={traits.names.indexOf(part)} setTable={i=>setPart(traits.names[i])}/>;
}

const book={
  label:'Changeling',unnamed:'Unnamed changeling',validate,Overview,Screen,settle,
  change:(sheet,path,v)=>isTrack(path[0])?updateTrack(sheet,path,v):withField(sheet,path,v),
  pages:['Character','History sheet','Inventory','Chrysalis'],
  tools:[[4,'XP','Experience']],
  menu:[
    ['Character',[['0:identity','Identity'],['0:physical','Physical'],['0:social','Social'],['0:mental','Mental'],
      ['0:talents','Talents'],['0:skills','Skills'],['0:knowledges','Knowledges'],['0:backgrounds','Backgrounds'],['0:arts','Arts & Realms'],
      ['0:tempers','Glamour, Willpower & Banality'],['0:health','Health'],['0:other','Other traits'],
      ['0:birthrights','Birthrights & Frailties'],['0:threshold','Threshold']]],
    ['History sheet',[['1:names','Names & companions'],['1:looks','Description'],['1:personality','Personality'],['1:lives','Identity'],['1:oathcircle','Oathcircle & notes']]],
    ['Inventory',[['2:expanded','Expanded backgrounds'],['2:possessions','Possessions'],['2:freehold','Freehold']]],
    ['Chrysalis',[['3:history','Chrysalis & history'],['3:description','Description'],['3:cabal','Motley chart'],['3:sketch','Character sketch']]],
  ],
};
export default function Sheet(props) { return <SheetShell {...props} book={book}/>; }
