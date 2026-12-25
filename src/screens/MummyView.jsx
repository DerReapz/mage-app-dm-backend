import { useTheme } from '../context/ThemeContext.jsx';
import { Card, Header, Label } from '../components/SharedUI.jsx';
import { HistoryCard, rows, title } from './SecondEditionView.jsx';

export const track=(rating,boxes)=>rating+' · '+boxes.filter(v=>v===1).length+' available, '+boxes.filter(v=>v===2).length+' spent';

// A line for each named row, such as Allies · 2.
export const rated=list=>Array.isArray(list)?list.filter(r=>r?.name).map((r,i)=><div key={i} style={{margin:'3px 0 3px 8px'}}><strong>{String(r.name)}</strong> · {String(r.value)}</div>):null;

export default function MummyView({sheet:s,name,onBack}) {
  const G=useTheme();
  const {page4,identity,attributes,abilities,hekau,specialities,health,experience,willBoxes,sekhemBoxes,
    willpower,sekhem,balance,inventoryRevision,backgrounds,otherTraits,...rest}=s;
  const overview={
    Balance:balance, Willpower:track(willpower,willBoxes), Sekhem:track(sekhem,sekhemBoxes),
    Health:health.map(v=>['□','/','×','✱'][v]).join(' '), Experience:experience,
  };
  return <div style={{color:G.text,background:G.bg,paddingBottom:40,overflowWrap:'anywhere'}}>
    <Header title={name} subtitle="Mummy · The Resurrection" onBack={onBack}/>
    <div style={{padding:14,whiteSpace:'pre-wrap'}}>
      <Card><Label>Advantages</Label>{rows(overview)}</Card>
      <Card><Label>Identity</Label>{rows(identity)}</Card>
      {Object.entries({attributes,abilities,hekau}).map(([k,traits])=><Card key={k}>
        <Label>{title(k)}</Label>
        {Object.entries(traits).map(([trait,n])=><div key={trait} style={{display:'flex',gap:10,padding:4}}>
          <span style={{flex:1}}>{trait} {String(specialities?.[trait]||'')}</span>
          <span style={{color:G.gold}}>{'●'.repeat(n)}{'○'.repeat(Math.max(0,5-n))}</span>
        </div>)}
      </Card>)}
      <Card><Label>Backgrounds and other traits</Label>{rated(backgrounds)}{rated(otherTraits)}</Card>
      <Card><Label>Details and possessions</Label>{rows(rest)}</Card>
      <HistoryCard page4={page4} label="History and group"/>
    </div>
  </div>;
}
