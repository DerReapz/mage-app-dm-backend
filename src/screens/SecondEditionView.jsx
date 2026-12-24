import { useTheme } from '../context/ThemeContext.jsx';
import { Card, Header, Label } from '../components/SharedUI.jsx';

export const title = k => k.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase());
export function rows(value) {
  if (value == null || value === '') return null;
  if (typeof value!=='object') return String(value);
  return Object.entries(value).filter(([key])=>key!=='sketch').map(([k,v])=>{
    const text=rows(v);
    if (!text || (Array.isArray(text) && text.every(t=>!t))) return null;
    return <div key={k} style={{margin:'3px 0 3px 8px'}}>
      <strong>{Array.isArray(value)?Number(k)+1:title(k)}</strong> · {text}
    </div>;
  });
}
// The history leaf, with the chart as text and the sketch.
export function HistoryCard({page4,label}) {
  const {cabal,sketch,...history}=page4 || {};
  const member=id=>Array.isArray(cabal?.members)?cabal.members.find(m=>m?.id===id)?.name:null;
  const links=Array.isArray(cabal?.links)?cabal.links.map(l=>[member(l?.from),l?.label,member(l?.to)].map(String).join(' · ')):[];
  return <Card><Label>{label}</Label>{rows(history)}{rows(Array.isArray(cabal?.members)?cabal.members.map(m=>m?.name):[])}{rows(links)}
    {typeof sketch==='string' && sketch.startsWith('data:image/jpeg;base64,') && <img src={sketch} alt="Character sketch" style={{maxWidth:'100%'}}/>}
  </Card>;
}
export default function SecondEditionView({sheet:s,name,onBack}) {
  const G=useTheme();
  const overview = {
    Arete:s.arete, Willpower:s.willpower, Available:s.willBoxes.filter(v=>v===1).length,
    Spent:s.willBoxes.filter(v=>v===2).length, Quintessence:s.quintessence, Paradox:s.paradox,
    Health:s.health.map(v=>['□','/','×'][v]).join(' '),Experience:s.experience,
  };
  const {page4,identity,attributes,abilities,spheres,specialities,foci,health,experience,willBoxes,
    willpower,quintessence,paradox,arete,inventoryRevision,...rest}=s;
  return <div style={{color:G.text,background:G.bg,paddingBottom:40,overflowWrap:'anywhere'}}>
    <Header title={name} subtitle="Mage · 2nd Edition" onBack={onBack}/>
    <div style={{padding:14,whiteSpace:'pre-wrap'}}>
      <Card><Label>Advantages</Label>{rows(overview)}</Card>
      <Card><Label>Identity</Label>{rows(identity)}</Card>
      {Object.entries({attributes,abilities,spheres}).map(([k,traits])=><Card key={k}>
        <Label>{title(k)}</Label>
        {Object.entries(traits).map(([trait,n])=><div key={trait} style={{display:'flex',gap:10,padding:4}}>
          <span style={{flex:1}}>{trait} {String((k==='spheres'?foci:specialities)?.[trait]||'')}</span>
          <span style={{color:G.gold}}>{'●'.repeat(n)}{'○'.repeat(5-n)}</span>
        </div>)}
      </Card>)}
      <Card><Label>Details and possessions</Label>{rows(rest)}</Card>
      <HistoryCard page4={page4} label="History and Cabal"/>
    </div>
  </div>;
}
