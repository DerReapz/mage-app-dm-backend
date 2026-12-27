import { useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { Divider, Lines } from '../components/SharedUI.jsx';
import { SendOffer, PendingSent, offers } from './InventoryOffers.jsx';
import { moveItem, readStack } from './inventory.js';

const backgrounds = [
  ['acolytes', 'Acolytes'], ['familiar', 'Familiar'],
  ['awakenedAllies', 'Allies, Awakened'], ['influence', 'Influence'],
  ['sleeperAllies', 'Allies, Sleeper'], ['mentor', 'Mentor'],
  ['awakenedContacts', 'Contacts, Awakened'], ['nodes', 'Node(s)'],
  ['sleeperContacts', 'Contacts, Sleeper'], ['resources', 'Resources'],
];
const chantry = [['chantryLocation', 'Location'], ['chantryDescription', 'Description']];
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))', gap: 16 };

export default function InventoryPage({ charId, sheet, setSheet, panel, card, hideVehicles = false, talismans,
  notes = backgrounds, possessions = [['foci', 'Foci'], ['style', 'Style']], place = ['chantry', 'Chantry', chantry] }) {
  const G = useTheme();
  const [selection, setSelection] = useState(null);
  const [notice, setNotice] = useState('');
  const heading = { display: 'block', fontFamily: 'Cinzel,serif', fontSize: 12, color: G.gold, marginBottom: 6 };
  const field = { width: '100%', minWidth: 0, boxSizing: 'border-box', background: 'transparent',
    color: G.text, fontSize: 16, padding: 6, border: '1px solid ' + G.border, borderRadius: 3 };
  const button = { minHeight: 40, cursor: 'pointer', padding: '4px 10px', color: G.gold,
    background: 'transparent', border: '1px solid ' + G.goldFaint, borderRadius: 4 };
  // A row the player names themselves also has the key of that name.
  function note([key, label, nameKey]) {
    const save = (k, value) => setSheet(s => ({ ...s, page3Notes: { ...s.page3Notes, [k]: value } }));
    return <label key={key} style={{ minWidth: 0 }}>
      {nameKey ? <input aria-label={label + ' name'} placeholder={label} style={{ ...field, marginBottom: 6 }}
        value={sheet.page3Notes?.[nameKey] ?? ''} onChange={e => save(nameKey, e.target.value)} /> :
        <span style={heading}>{label}</span>}
      <textarea aria-label={nameKey ? label : undefined} rows={4} style={{ ...field, resize: 'vertical', lineHeight: 1.45 }}
        value={sheet.page3Notes?.[key] ?? ''} onChange={e => save(key, e.target.value)} />
    </label>;
  }

  // Only the 2nd Edition sheet passes talismans. Rows are saved on first edit.
  function talismanTable({ columns, rows }) {
    const save = next => setSheet(s => ({ ...s, inventoryTalismans: next }));
    return <>
      <div style={{ overflowX: 'auto' }}><table className="entry-table">
        <thead><tr>{columns.map(c => <th key={c} style={{ ...heading, display: 'table-cell' }}>{c}</th>)}</tr></thead>
        <tbody>{rows.map((row, i) => <tr key={i}>{columns.map(c => <td key={c} data-label={c}>
          <input aria-label={'Inventory talisman ' + (i + 1) + ' ' + c} value={row[c]}
            style={{ ...field, minWidth: c === 'Name' || c === 'Appearance' ? 125 : 68 }}
            onChange={e => save(rows.map((old, j) => i === j ? { ...old, [c]: e.target.value } : old))} />
        </td>)}</tr>)}</tbody>
      </table></div>
      {rows.every(row => row.Name.trim()) && <button type="button" style={{ ...button, marginTop: 8 }}
        onClick={() => save([...rows, Object.fromEntries(columns.map(c => [c, '']))])}>+ Add talisman</button>}
    </>;
  }

  function list(key, title, action, destination) {
    const rows = sheet[key];
    return <section aria-label={title} style={{ minWidth: 0 }}>
      <div style={heading}>{title}</div>
      {rows.map((item, i) => {
        const enabled = typeof item === 'string' && !!item.trim();
        const stack = readStack(item ?? '');
        const update = (name, quantity) => {
          const value = name && quantity > 1 ? quantity + ' × ' + name : name;
          setNotice('');
          setSheet(s => ({ ...s, [key]: s[key].map((old, j) => i === j ? value : old) }));
        };
        return <div key={i} style={{ marginBottom: 8 }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <input aria-label={title + ' ' + (i + 1)} style={field} value={stack.name}
              onChange={e => update(e.target.value, stack.quantity)} />
            {enabled && <input key={item} type="number" min={1} max={999999} aria-label={title + ' quantity ' + (i + 1)}
              style={{ ...field, width: 78, flexShrink: 0 }} defaultValue={stack.quantity}
              onBlur={e => {
                if (e.target.value && e.target.validity.valid) update(stack.name, e.target.valueAsNumber);
                else e.target.value = String(stack.quantity);
              }} />}
          </div>
          {enabled && <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', marginTop: 4 }}>
          {offers && <button type="button" style={button} onClick={() => setSelection({ bag: key, slot: i, raw: item })}>Offer</button>}
          <button type="button" aria-label={action + ' ' + item + ' — row ' + (i + 1)} style={button}
            onClick={() => {
              setSheet(s => moveItem(s, key, i));
              setNotice('Moved “' + item + '” to ' + destination + '.');
            }}>{action}</button>
          </div>}
        </div>;
      })}
      {rows.every(value => typeof value === 'string' && value.trim()) &&
        <button type="button" style={button} onClick={() => setSheet(s => ({ ...s, [key]: [...s[key], ''] }))}>+ Add item</button>}
    </section>;
  }

  return <>
    {(!panel || panel==='expanded') && <div style={card}>
      <Divider>Expanded Backgrounds</Divider>
      <div style={grid}>{notes.map(note)}</div>
    </div>}
    {talismans && (!panel || panel==='talismans') && <div style={card}>
      <Divider>Talismans</Divider>
      {talismanTable(talismans)}
    </div>}
    {(!panel || panel==='possessions') && <div style={card}>
      <Divider>Possessions</Divider>
      <PendingSent charId={charId} />
      {selection && <SendOffer selection={selection} charId={charId} close={() => setSelection(null)}
        sent={() => { setSelection(null); setNotice('Offer sent. Waiting for the recipient.'); }} />}
      <p style={{ color: G.goldDim, fontSize: 13 }}>Set quantity beside the item.{offers && ' Offer sends a request to another campaign character.'}</p>
      <div style={grid}>
        {list('gearCarried', 'Gear (Carried)', 'Store', 'Equipment (Owned)')}
        {list('equipmentOwned', 'Equipment (Owned)', 'Carry', 'Gear (Carried)')}
      </div>
      <div role="status" style={{ color: G.goldDim, fontSize: 13, margin: '10px 0', overflowWrap: 'anywhere' }}>{notice}</div>
      <div style={grid}>{possessions.map(note)}</div>
    </div>}
    {(!panel || panel===place[0]) && <div style={card}>
      <Divider>{place[1]}</Divider>
      <div style={grid}>{place[2].map(note)}</div>
    </div>}
    {!hideVehicles && <div style={card}>
      {/* Existing vehicle entries stay on the legacy sheet. */}
      <Divider>Vehicles</Divider>
      <Lines values={sheet.vehicles} onChange={vehicles => setSheet(s => ({ ...s, vehicles }))} />
    </div>}
  </>;
}
