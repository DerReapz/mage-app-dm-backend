import { updateWillpower, willpowerBoxes } from './willpower.js';
import Combat from './Combat.jsx';
import { manualMark } from './combat.js';
import Overview from "./Overview.jsx";
import { attributes, abilities, validate, tables, talismanRows } from './schema.js';
import { Identity, Traits, Advantages, advantages, Details } from './Fields.jsx';
import Experience from './Experience.jsx';
import InventoryPage from '../InventoryPage.jsx';
import HistoryPage from '../history/HistoryPage.jsx';
import SheetShell, { withField } from '../SheetShell.jsx';

// Each attribute and ability table is its own selection on the page and in the section menu.
const traitTables=Object.entries({attributes,abilities}).map(([section,groups])=>
  ({section,names:Object.keys(groups).map(name=>name.toLowerCase())}));

function Screen({tab,part,setPart,detail,panel,phone,props,charId,sheet,setSheet,commit,card,settings}) {
  const traits=traitTables.find(t=>t.names.includes(part));
  if (tab===5) return <Combat sheet={sheet} commit={commit}/>;
  if (tab===4) return <Experience sheet={sheet} commit={commit}/>;
  if (tab===1) return <Details {...props} part={phone?detail:null}/>;
  if (tab===2) return <InventoryPage panel={phone?panel:null} charId={charId} sheet={sheet} setSheet={setSheet} card={card} hideVehicles
    talismans={{columns:tables.talismans[1],rows:talismanRows(sheet)}}/>;
  if (tab===3) return <HistoryPage panel={phone?panel:null} sheet={sheet} setSheet={setSheet} card={card}/>;
  if (!phone) return <>
    <Identity {...props}/><Traits {...props} section="attributes"/><Traits {...props} section="abilities"/>
    <Traits {...props} section="spheres"/><Advantages {...props}/>
  </>;
  if (part==='identity') return <>
    <Identity {...props}/><button className="edition-switch" onClick={settings}>Character edition</button>
  </>;
  if (['backgrounds','health','experience',...advantages].includes(part)) return <Advantages {...props} part={part}/>;
  return traits ? <Traits phone key={traits.section} {...props} section={traits.section}
    table={traits.names.indexOf(part)} setTable={i=>setPart(traits.names[i])}/> :
    <Traits phone key={part} {...props} section={part}/>;
}

const book={
  label:'2nd Edition',unnamed:'Unnamed Mage',validate,Overview,Screen,
  settle:sheet=>({...sheet,willBoxes:willpowerBoxes(sheet)}),
  change(sheet,path,v) {
    if (path[0]==='willpower' || path[0]==='willBoxes') return updateWillpower(sheet,path,v);
    return path[0]==='health' ? manualMark(sheet,path[1]) : withField(sheet,path,v);
  },
  pages:['Character','Details','Inventory','History'],
  // Screens beyond the four pages: tab, button, menu entry.
  tools:[[5,'Combat','Combat'],[4,'XP','Experience']],
  menu:[
    ['Character',[['0:identity','Identity'],['0:physical','Physical'],['0:social','Social'],['0:mental','Mental'],
      ['0:talents','Talents'],['0:skills','Skills'],['0:knowledges','Knowledges'],['0:spheres','Spheres & foci'],
      ['0:backgrounds','Backgrounds & traits'],['0:arete','Arete'],['0:willpower','Willpower'],
      ['0:quintessence','Quintessence'],['0:paradox','Paradox'],['0:health','Health'],['0:experience','Experience notes']]],
    ['Details',[['1:merits','Merits & flaws'],['1:effects','Effects & rotes'],['1:talismans','Talismans'],
      ['1:weapons','Weapons & armour'],['2','Inventory & contacts'],['3','History & cabal']]],
    ['Inventory',[['2:expanded','Expanded backgrounds'],['2:talismans','Talismans (inventory)'],
      ['2:possessions','Possessions'],['2:chantry','Chantry']]],
    ['History',[['3:history','History'],['3:description','Description'],['3:cabal','Cabal chart'],['3:sketch','Character sketch']]],
  ],
};
export default function Sheet(props) { return <SheetShell {...props} book={book}/>; }
