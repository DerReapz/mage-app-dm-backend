import BookView, { healthRow, listed, rated, track } from './BookView.jsx';

const ranks=['Cliath','Fostern','Adren','Athro','Elder'];

export default function WerewolfView({sheet,...props}) {
  const {page4,identity,attributes,abilities,specialities,health,experience,rank,renown,temporary,rage,rageBoxes,gnosis,gnosisBoxes,
    willpower,willpowerBoxes,inventoryRevision,backgrounds,otherTraits,gifts,rites,...rest}=sheet;
  return <BookView {...props} history="History and pack" page4={page4} identity={identity} specialities={specialities} rest={rest}
    overview={{
      Rank:rank+(ranks[rank-1]?' · '+ranks[rank-1]:''),
      ...Object.fromEntries(Object.entries(renown).map(([k,n])=>[k,n+' · '+(temporary[k]??0)+' temporary'])),
      Rage:track(rage,rageBoxes), Gnosis:track(gnosis,gnosisBoxes), Willpower:track(willpower,willpowerBoxes),
      Health:healthRow(health), Experience:experience,
    }}
    traits={{attributes,abilities}}
    cards={{Gifts:listed(gifts),Rites:listed(rites),'Backgrounds and other traits':<>{rated(backgrounds)}{rated(otherTraits)}</>}}/>;
}
