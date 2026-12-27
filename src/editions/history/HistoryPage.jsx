import { useRef, useState } from 'react';
import { newId } from '../../utils/storage.js';
import { canvasReadable } from '../../lib/canvasReadable.js';
import { useTheme } from '../../context/ThemeContext.jsx';
import { chronological, today } from './model.js';
import Cabal from '../../cabal/Cabal.jsx';
import { chartColours, emptyChart } from '../../cabal/cabal.js';
import '../../cabal/cabal.css';

const bio = [
  ['Age','trueAge'], ['Apparent age','apparentAge'], ['Date of birth','dob'],
  ['Date of Awakening','awakening'], ['Hair','hair'], ['Eyes','eyes'],
  ['Race','race'], ['Nationality','nationality'], ['Height','height'], ['Weight','weight'], ['Sex','sex'],
];
const mage = {
  bio,
  story: [['Awakening','awakeningStory',6], ['Goals / Destiny','goals',4]],
  journals: [['Seekings','Seeking','seekings'],['Quiets','Quiet','quiets']],
  description: [['Physical description','appearance',8], ['Appearance / Nature of Avatar','avatarDescription',5]],
  chart: 'Cabal chart',
};
const shared = new Set(['trueAge','apparentAge','dob','awakening','appearance']);

function Journal({ title, singular, entries, change }) {
  const [open, setOpen] = useState(null);
  function add() {
    const entry = { id: newId(), date: today(), text: '' };
    change(list => [...list, entry]);
    setOpen(entry.id);
  }
  function edit(id, patch) {
    change(list => list.map(item => item.id === id ? { ...item, ...patch } : item));
  }
  return <section aria-label={title}>
    <div className="iv-row"><h3>{title}</h3><button onClick={add}>+ Add {singular}</button></div>
    {!entries.length && <p>No entries yet.</p>}
    <ol>{chronological(entries).map(entry => <li key={entry.id}>
      {open === entry.id ? <>
        <label>Entry date<input type="date" value={entry.date} max="9999-12-31"
          onChange={e => edit(entry.id, { date: e.target.value })} /></label>
        <label>{singular} description<textarea rows={5} value={entry.text}
          onChange={e => edit(entry.id, { text: e.target.value })} /></label>
        <div className="iv-row">
          <button onClick={() => setOpen(null)}>Done</button>
          <button onClick={() => {
            if (!window.confirm('Delete this ' + singular + ' entry?')) return;
            change(list => list.filter(item => item.id !== entry.id));
            setOpen(null);
          }}>Delete entry</button>
        </div>
      </> : <>
        <div className="iv-row"><time dateTime={entry.date}>{entry.date || 'Undated'}</time>
          <button onClick={() => setOpen(entry.id)}>Edit</button></div>
        <div style={{ whiteSpace: 'pre-wrap' }}>{entry.text || 'Empty entry'}</div>
      </>}
    </li>)}</ol>
  </section>;
}

function Sketch({ value, save }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const viewer = useRef(null);
  const valid = typeof value === 'string' && value.startsWith('data:image/jpeg;base64,');
  async function choose(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) {
      setError('Choose a JPEG, PNG or WebP image up to 12 MB.');
      return;
    }
    if (!canvasReadable()) {
      setError('This browser hides pictures from web pages to prevent tracking, so the sketch would be ruined. Allow canvas access for this page, or add the sketch in the Android app.');
      return;
    }
    setBusy(true);
    try {
      const image = new Image();
      const url = URL.createObjectURL(file);
      try { image.src = url; await image.decode(); } finally { URL.revokeObjectURL(url); }
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 720 / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const jpeg = canvas.toDataURL('image/jpeg', .78);
      if (jpeg.length > 300000 || !jpeg.startsWith('data:image/jpeg;base64,')) {
        setError('This image is too detailed for the character backup. Choose a smaller image.');
      } else save(jpeg);
    } catch { setError('Could not read this image. Try a different file.'); }
    finally { setBusy(false); }
  }
  return <>
    <label>Character sketch<input type="file" disabled={busy} onChange={choose} accept="image/png,image/jpeg,image/webp" /></label>
    <p>A compressed copy is saved with the character and shared with the DM when linked.</p>
    {error && <p role="alert">{error}</p>}
    {valid && <>
      <img src={value} alt="Character sketch" style={{ maxWidth:'100%', maxHeight:320 }} />
      <div className="iv-row">
        <button onClick={() => viewer.current.showModal()}>Enlarge</button>
        <button onClick={() => { if (window.confirm('Remove this sketch?')) save(''); }}>Remove sketch</button>
      </div>
      <dialog ref={viewer} aria-label="Enlarged sketch">
        <img src={value} alt="Enlarged character sketch" style={{ maxWidth:'88vw', maxHeight:'77dvh', display:'block' }} />
        <button onClick={() => viewer.current.close()}>Close</button>
      </dialog>
    </>}
  </>;
}

// `leaf` lists what an edition prints on its fourth page.
export default function HistoryPage({ sheet, setSheet, panel, card, leaf = mage }) {
  const G = useTheme();
  const page = sheet.page4 || {};
  function update(key, fn) {
    setSheet(s => shared.has(key) ? { ...s, [key]: fn(s[key]) }
      : { ...s, page4: { ...s.page4, [key]: fn(s.page4?.[key]) } });
  }
  function field(title, key, rows) {
    const props = {
      value: (shared.has(key) ? sheet[key] : page[key]) ?? '',
      onChange: e => { const value = e.target.value; update(key, () => value); },
    };
    return <label key={key}>{title}{rows ? <textarea rows={rows} {...props} /> : <input {...props} />}</label>;
  }
  return <div className="history-iv" style={chartColours(G)}>
    {(!panel || panel==='history') && <section style={card}>
      <h2>History</h2>
      {leaf.story.map(row => field(...row))}
      {leaf.journals.length > 0 && <p>Journal entries appear oldest first. Change the date to match your chronicle.</p>}
      <div className="iv-grid">
        {leaf.journals.map(([title,singular,key]) =>
          <Journal key={key} title={title} singular={singular} entries={page[key] || []}
            change={fn => update(key, list => fn(list || []))} />)}
      </div>
    </section>}
    {(!panel || panel==='description') && <section style={card}>
      <h2>Description</h2>
      <div className="iv-grid">
        <div>{leaf.bio.map(([title,key]) => field(title,key))}</div>
        <div>{leaf.description.map(row => field(...row))}</div>
      </div>
    </section>}
    {(!panel || panel==='cabal') && <section style={card}>
      <h2>{leaf.chart}</h2>
      <Cabal chart={page.cabal || emptyChart} change={fn => update('cabal', chart => fn(chart || emptyChart))} />
    </section>}
    {(!panel || panel==='sketch') && <section style={card}>
      <h2>Character sketch</h2>
      <Sketch value={page.sketch} save={value => update('sketch', () => value)} />
    </section>}
  </div>;
}
