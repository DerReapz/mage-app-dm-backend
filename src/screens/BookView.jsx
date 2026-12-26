import { useTheme } from '../context/ThemeContext.jsx';
import { Card, Header, Label } from '../components/SharedUI.jsx';
import { HistoryCard, rows, title } from './SecondEditionView.jsx';

export const track=(rating,boxes)=>rating+' · '+boxes.filter(v=>v===1).length+' available, '+boxes.filter(v=>v===2).length+' spent';
export const healthRow=health=>health.map(v=>['□','/','×','✱'][v]).join(' ');
// A line for each named row, such as Allies · 2.
export const rated=list=>Array.isArray(list)?list.filter(r=>r?.name).map((r,i)=><div key={i} style={{margin:'3px 0 3px 8px'}}><strong>{String(r.name)}</strong> · {String(r.value)}</div>):null;
export const listed=list=>Array.isArray(list)?rows(list.filter(v=>typeof v==='string' && v.trim())):null;

// The page of a character whose edition has a sheet of its own. `overview` holds the
// advantages, `traits` the groups with dots, `cards` further headings with their content,
// and `rest` whatever has no place of its own, so that nothing on the sheet is hidden.
export default function BookView({name,subtitle,onBack,identity,overview,traits,specialities,cards,rest,page4,history}) {
  const G=useTheme();
  return <div style={{color:G.text,background:G.bg,paddingBottom:40,overflowWrap:'anywhere'}}>
    <Header title={name} subtitle={subtitle} onBack={onBack}/>
    <div style={{padding:14,whiteSpace:'pre-wrap'}}>
      <Card><Label>Advantages</Label>{rows(overview)}</Card>
      <Card><Label>Identity</Label>{rows(identity)}</Card>
      {Object.entries(traits).map(([k,values])=><Card key={k}>
        <Label>{title(k)}</Label>
        {Object.entries(values).map(([trait,n])=><div key={trait} style={{display:'flex',gap:10,padding:4}}>
          <span style={{flex:1}}>{trait} {String(specialities?.[trait]||'')}</span>
          <span style={{color:G.gold}}>{'●'.repeat(n)}{'○'.repeat(Math.max(0,5-n))}</span>
        </div>)}
      </Card>)}
      {Object.entries(cards).map(([label,content])=><Card key={label}><Label>{label}</Label>{content}</Card>)}
      <Card><Label>Details and possessions</Label>{rows(rest)}</Card>
      <HistoryCard page4={page4} label={history}/>
    </div>
  </div>;
}
