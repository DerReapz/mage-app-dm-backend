import { useTheme } from '../context/ThemeContext.jsx';
import { Card, Header, Label } from '../components/SharedUI.jsx';
import { HistoryCard, rows, title } from './SecondEditionView.jsx';
import { rated, track } from './MummyView.jsx';

const ranks=['Cliath','Fostern','Adren','Athro','Elder'];
const listed=list=>Array.isArray(list)?rows(list.filter(v=>typeof v==='string' && v.trim())):null;

export default function WerewolfView({sheet:s,name,onBack}) {
  const G=useTheme();
  const {page4,identity,attributes,abilities,specialities,health,experience,rank,renown,temporary,rage,rageBoxes,gnosis,gnosisBoxes,
    willpower,willpowerBoxes,inventoryRevision,backgrounds,otherTraits,gifts,rites,...rest}=s;
  const overview={
    Rank:rank+(ranks[rank-1]?' · '+ranks[rank-1]:''),
    ...Object.fromEntries(Object.entries(renown).map(([k,n])=>[k,n+' · '+(temporary[k]??0)+' temporary'])),
    Rage:track(rage,rageBoxes), Gnosis:track(gnosis,gnosisBoxes), Willpower:track(willpower,willpowerBoxes),
    Health:health.map(v=>['□','/','×','✱'][v]).join(' '), Experience:experience,
  };
  return <div style={{color:G.text,background:G.bg,paddingBottom:40,overflowWrap:'anywhere'}}>
    <Header title={name} subtitle="Werewolf · The Apocalypse, 2nd Edition" onBack={onBack}/>
    <div style={{padding:14,whiteSpace:'pre-wrap'}}>
      <Card><Label>Advantages</Label>{rows(overview)}</Card>
      <Card><Label>Identity</Label>{rows(identity)}</Card>
      {Object.entries({attributes,abilities}).map(([k,traits])=><Card key={k}>
        <Label>{title(k)}</Label>
        {Object.entries(traits).map(([trait,n])=><div key={trait} style={{display:'flex',gap:10,padding:4}}>
          <span style={{flex:1}}>{trait} {String(specialities?.[trait]||'')}</span>
          <span style={{color:G.gold}}>{'●'.repeat(n)}{'○'.repeat(5-n)}</span>
        </div>)}
      </Card>)}
      <Card><Label>Gifts</Label>{listed(gifts)}</Card>
      <Card><Label>Rites</Label>{listed(rites)}</Card>
      <Card><Label>Backgrounds and other traits</Label>{rated(backgrounds)}{rated(otherTraits)}</Card>
      <Card><Label>Details and possessions</Label>{rows(rest)}</Card>
      <HistoryCard page4={page4} label="History and pack"/>
    </div>
  </div>;
}
