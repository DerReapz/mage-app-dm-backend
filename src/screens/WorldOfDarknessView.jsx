import { useTheme } from '../context/ThemeContext.jsx';
import { Card, Header, Label } from '../components/SharedUI.jsx';
import { symbols } from '../editions/world-of-darkness/schema.js';
import { HistoryCard, rows } from './SecondEditionView.jsx';

// A character of a game that the player's own AI has read. The sheet says what its sections
// are, so this page needs to know nothing about the game.
export default function WorldOfDarknessView({sheet,name,subtitle,onBack}) {
  const G=useTheme();
  const {identity,game,sections,guide,page4,inventoryRevision,...rest}=sheet;
  const line=(key,label,value)=><div key={key} style={{display:'flex',gap:10,padding:4}}>
    <span style={{flex:1,minWidth:0}}>{label}</span><span style={{color:G.gold,textAlign:'right'}}>{value}</span></div>;
  const dots=(value,high)=>high>10?value+' / '+high:'●'.repeat(value)+'○'.repeat(high-value);
  function show({kind,high,columns},r,i) {
    if (kind==='table') return r.cells.some(c=>c.trim()) && <div key={i} style={{padding:4}}>{r.cells.map((c,j)=>c.trim() && columns[j]+': '+c).filter(Boolean).join(' · ')}</div>;
    if (kind==='health') return line(i,[r.name,r.text].filter(Boolean).join(' · '),symbols[r.used]);
    if (kind==='list') return r.text.trim() && <div key={i} style={{padding:4}}>{r.text}</div>;
    if (kind==='fields' || kind==='notes') return r.text.trim() && <div key={i} style={{padding:4}}><strong>{r.name}</strong> · {r.text}</div>;
    if (kind==='pool') return line(i,r.name+' · '+(r.value-r.used)+' left',dots(r.value,high));
    return (r.name.trim() || r.value>0 || r.text.trim()) && line(i,[r.name || '—',r.text].filter(Boolean).join(' · '),dots(r.value,high));
  }
  return <div style={{color:G.text,background:G.bg,paddingBottom:40,overflowWrap:'anywhere'}}>
    <Header title={name} subtitle={[game.name,game.edition].filter(Boolean).join(' · ') || subtitle} onBack={onBack}/>
    <div style={{padding:14,whiteSpace:'pre-wrap'}}>
      {sections.map((s,i)=>{
        const content=s.rows.map((r,j)=>show(s,r,j)).filter(Boolean);
        return content.length>0 && <Card key={i}><Label>{s.title || 'Section '+(i+1)}</Label>{content}</Card>;
      })}
      {guide.length>0 && <Card><Label>Creating a character</Label>{guide.map((g,i)=><div key={i} style={{padding:4}}><strong>{g.title}</strong> · {g.text}{g.page && ' (p. '+g.page+')'}</div>)}</Card>}
      <Card><Label>Details and possessions</Label>{rows(rest)}</Card>
      <HistoryCard page4={page4} label="History and group"/>
    </div>
  </div>;
}
