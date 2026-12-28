import PageMap from '../PageMap.jsx';
import { paint, paper, width, height, sketch } from './paper.js';

// Hit regions in the points of the printed page.
const regions=[
  [
    ['0:identity','Identity',0,0,612,162],
    ['0:physical','Physical',0,162,221,84],
    ['0:social','Social',221,162,167,84],
    ['0:mental','Mental',388,162,224,84],
    ['0:talents','Talents',0,246,221,178],
    ['0:skills','Skills',221,246,167,178],
    ['0:knowledges','Knowledges',388,246,224,178],
    ['0:backgrounds','Backgrounds',0,424,221,122],
    ['0:arts','Arts and Realms',221,424,391,122],
    ['0:other','Other traits',0,546,221,138],
    ['0:tempers','Glamour, Willpower and Banality',221,546,167,246],
    ['0:health','Health',388,546,224,138],
    ['0:threshold','Musing or Ravaging Threshold',0,684,221,34],
    ['0:birthrights','Birthrights and Frailties',388,684,224,108],
    ['4:xp','Experience',0,718,221,74],
  ],
  [
    ['1:names','Names and companions',0,0,612,206],
    ['1:looks','Description',0,206,612,138],
    ['1:personality','Personality',0,344,612,98],
    ['1:lives','Identity',0,442,612,138],
    ['2:possessions','Equipment',0,580,612,64],
    ['1:oathcircle','Oathcircle and notes',0,644,612,148],
  ],
  [
    ['2:expanded','Expanded backgrounds',0,0,612,418],
    ['2:possessions','Possessions',0,418,612,188],
    ['2:freehold','Freehold',0,606,612,186],
  ],
  [
    ['3:history','Chrysalis and history',0,0,612,368],
    ['3:description','Description',0,368,612,170],
    ['3:cabal','Motley chart',0,538,311,254],
    ['3:sketch','Character sketch',311,538,301,254],
  ],
];
export default function Overview({page,...props}) {
  return <PageMap {...props} page={page} regions={regions[page]} paint={paint}
    width={width} height={height} image={paper[page]} sketch={sketch}/>;
}
