import BookView, { healthRow, rated, track } from './BookView.jsx';

export default function MummyView({sheet,...props}) {
  const {page4,identity,attributes,abilities,hekau,specialities,health,experience,willBoxes,sekhemBoxes,
    willpower,sekhem,balance,inventoryRevision,backgrounds,otherTraits,...rest}=sheet;
  return <BookView {...props} history="History and group" page4={page4} identity={identity} specialities={specialities} rest={rest}
    overview={{Balance:balance,Willpower:track(willpower,willBoxes),Sekhem:track(sekhem,sekhemBoxes),Health:healthRow(health),Experience:experience}}
    traits={{attributes,abilities,hekau}}
    cards={{'Backgrounds and other traits':<>{rated(backgrounds)}{rated(otherTraits)}</>}}/>;
}
