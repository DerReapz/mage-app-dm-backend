import PageMap from '../PageMap.jsx';
import { paint, paper, inventoryPaper, pageHeight } from './paper.js';

// Hit regions use the original page coordinates. The Back button returns
// to the same leaf even when a user jumps via the section menu.
const regions=[
  [
    ['0:identity','Identity',0,0,612,139],
    ['0:physical','Physical',0,139,219,88],
    ['0:social','Social',219,139,174,88],
    ['0:mental','Mental',393,139,219,88],
    ['0:talents','Talents',0,227,219,193],
    ['0:skills','Skills',219,227,174,193],
    ['0:knowledges','Knowledges',393,227,219,193],
    ['0:spheres','Spheres & foci',0,420,612,81],
    ['0:backgrounds','Backgrounds & traits',0,501,224,291],
    ['0:arete','Arete',224,501,169,56],
    ['0:willpower','Willpower',224,557,169,48],
    // One wheel, two pools: Quintessence fills the top half, Paradox the bottom.
    ['0:quintessence','Quintessence',224,605,169,63],
    ['0:paradox','Paradox',224,668,169,124],
    ['0:health','Health',393,501,219,155],
    ['0:experience','Experience',393,656,219,136],
  ],
  [
    ['1:merits','Merits & flaws',0,0,612,225],
    ['1:effects','Effects & rotes',0,225,612,247],
    ['1:talismans','Talismans',0,472,612,120],
    ['1:weapons','Weapons & armour',0,592,612,200],
  ],
  [
    ['2:expanded','Expanded backgrounds',0,0,612,460],
    ['2:talismans','Talismans',0,460,612,120],
    ['2:possessions','Possessions',0,580,612,195],
    ['2:chantry','Chantry',0,775,612,137],
  ],
  [
    ['3:history','History',0,0,612,369],
    ['3:description','Description',0,369,612,181],
    ['3:cabal','Cabal chart',0,550,306,242],
    ['3:sketch','Character sketch',306,550,306,242],
  ],
];
export default function Overview({page,...props}) {
  return <PageMap {...props} page={page} regions={regions[page]} paint={paint}
    width={612} height={pageHeight(page)} image={page===2?inventoryPaper:paper[page]}/>;
}
