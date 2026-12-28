import PageMap from '../PageMap.jsx';
import { paint, paper, width, height, sketch } from './paper.js';

// Hit regions in the points of the printed page.
const regions=[
  [
    ['0:identity','Identity',0,0,603,158],
    ['0:physical','Physical',0,158,212,88],
    ['0:social','Social',212,158,175,88],
    ['0:mental','Mental',387,158,216,88],
    ['0:talents','Talents',0,246,212,210],
    ['0:skills','Skills',212,246,175,210],
    ['0:knowledges','Knowledges',387,246,216,210],
    ['0:backgrounds','Backgrounds and other traits',0,456,212,327],
    ['0:hekau','Hekau and spells',212,456,391,132],
    ['0:advantages','Advantages and health',212,588,391,195],
  ],
  [
    ['1:merits','Merits and flaws',0,0,603,262],
    ['1:traits','Other traits',0,262,603,72],
    ['1:spells','Spells and rituals',0,334,603,268],
    ['1:weapons','Weapons and armour',0,602,603,181],
  ],
  [
    ['2:expanded','Expanded backgrounds',0,0,603,460],
    ['2:possessions','Possessions',0,460,603,205],
    ['2:tomb','Tomb',0,665,603,118],
  ],
  [
    ['3:history','History',0,0,603,392],
    ['3:description','Description',0,392,603,168],
    ['3:cabal','Group chart',0,560,302,223],
    ['3:sketch','Character sketch',302,560,301,223],
  ],
];
export default function Overview({page,...props}) {
  return <PageMap {...props} page={page} regions={regions[page]} paint={paint}
    width={width} height={height} image={paper[page]} sketch={sketch}/>;
}
