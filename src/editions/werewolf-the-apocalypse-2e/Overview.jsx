import PageMap from '../PageMap.jsx';
import { paint, paper, width, height, sketch } from './paper.js';

// Hit regions in the points of the printed page.
const regions=[
  [
    ['0:identity','Identity',0,0,603,160],
    ['0:physical','Physical',0,160,212,88],
    ['0:social','Social',212,160,180,88],
    ['0:mental','Mental',392,160,211,88],
    ['0:talents','Talents',0,248,212,186],
    ['0:skills','Skills',212,248,180,186],
    ['0:knowledges','Knowledges',392,248,211,186],
    ['0:backgrounds','Backgrounds',0,434,212,122],
    ['0:gifts','Gifts',212,434,391,122],
    ['0:advantages','Renown, advantages and health',0,556,603,227],
  ],
  [
    ['1:forms','Forms',0,0,603,255],
    ['1:traits','Other traits and marks',0,255,264,342],
    ['1:fetishes','Fetishes',264,255,339,198],
    ['1:rites','Rites',264,453,339,144],
    ['1:weapons','Weapons and armour',0,597,603,186],
  ],
  [
    ['2:expanded','Expanded backgrounds',0,0,603,424],
    ['2:possessions','Possessions',0,424,603,188],
    ['2:caern','Caern',0,612,603,171],
  ],
  [
    ['3:history','First Change and history',0,0,603,372],
    ['3:description','Description',0,372,603,170],
    ['3:cabal','Pack chart',0,542,306,241],
    ['3:sketch','Character sketch',306,542,297,241],
  ],
];
export default function Overview({page,...props}) {
  return <PageMap {...props} page={page} regions={regions[page]} paint={paint}
    width={width} height={height} image={paper[page]} sketch={sketch}/>;
}
