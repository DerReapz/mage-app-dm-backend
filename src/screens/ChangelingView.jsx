import BookView, { healthRow, listed, rated, track } from './BookView.jsx';
import { rows } from './SecondEditionView.jsx';

// The extra Bruised levels are stored last and stand first. Two is aggravated here.
const levels=(health,extra)=>healthRow([...health.slice(7,7+extra),...health.slice(0,7)].map(v=>v===2?3:v));

export default function ChangelingView({sheet,...props}) {
  const {page4,page2,identity,attributes,abilities,realms,specialities,health,chimerical,extraBruised,experience,glamour,glamourBoxes,
    willpower,willpowerBoxes,banality,temporaryBanality,inventoryRevision,backgrounds,arts,otherTraits,birthrights,threshold,...rest}=sheet;
  return <BookView {...props} history="Chrysalis and motley" page4={page4} identity={identity} specialities={specialities} rest={rest}
    overview={{
      Glamour:track(glamour,glamourBoxes), Willpower:track(willpower,willpowerBoxes), Banality:banality+' · '+temporaryBanality+' temporary',
      Health:levels(health,extraBruised), 'Chimerical health':levels(chimerical,extraBruised), 'Extra Bruised levels':extraBruised || '',
      Birthrights:birthrights, Threshold:threshold, Experience:experience,
    }}
    traits={{attributes,abilities,realms}}
    cards={{Arts:rated(arts),Backgrounds:rated(backgrounds),'Other traits':listed(otherTraits),'History sheet':rows(page2 ?? {})}}/>;
}
