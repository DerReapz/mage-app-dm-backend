import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { Popup, action, controls } from '../editions/Popup.jsx';
import { DieShape, Rolled } from './Dice.jsx';
import { onAsk } from './ask.js';
import { MAX_DICE, EASIEST, HARDEST, STANDARD, rerollTens, rollPool } from './dice.js';

// Keep this file identical in the player and DM apps.
function Stepper({ label, note, value, set, min = 0, max = MAX_DICE, less = 'Fewer ', more = 'More ' }) {
  return <div className="dice-stepper" role="group" aria-label={label}>
    <span>{label}{note && <small>{note}</small>}</span>
    <button type="button" aria-label={less + label} disabled={value === min}
      onClick={() => set(value - 1)}>−</button>
    <output aria-label={label}>{value}</output>
    <button type="button" aria-label={more + label} disabled={value === max}
      onClick={() => set(value + 1)}>+</button>
  </div>;
}

// The round button and the roller behind it. `log` sends the rolls, and `begin` says what
// belongs to a new one: its chronicles, and whether everyone sees it. `note` explains
// where the rolls go. `owned` is how many of the dice start as Paradox dice.
export default function Roller({ log, begin, note, owned = 0, paradox = true, position, children }) {
  const G = useTheme();
  const [open, setOpen] = useState(false);
  const [dice, setDice] = useState(5);
  const [difficulty, setDifficulty] = useState(STANDARD);
  const [rolled, setRolled] = useState(null);
  const [wanted, setWanted] = useState(owned);
  const [asked, setAsked] = useState(null); // what is rolled, when a sheet or a fight filled it in
  useEffect(() => onAsk((roll) => {
    setAsked(roll); setRolled(null); setOpen(true);
    setDice(Math.min(MAX_DICE, Math.max(0, roll.dice))); setDifficulty(roll.difficulty);
  }), []);
  const paradoxDice = Math.min(wanted, dice);
  useEffect(() => { if (open) setWanted(owned); }, [open, owned]);
  const state = useSyncExternalStore(log.subscribe, log.state);
  const show = (next) => { setRolled(next); log.send(next); };
  // The difficulty belongs to the roll. Changing it afterwards is for the next one.
  const roll = () => show({ ...begin(), action: asked?.label, key: (rolled?.key ?? 0) + 1, difficulty, ...rollPool(dice, paradoxDice) });
  const reroll = () => show({ ...rolled, dice: rerollTens(rolled.dice), paradox: rerollTens(rolled.paradox) });
  const about = open && note(state, rolled);
  return <>
    <button type="button" className="dice-open" aria-label="Roll dice" onClick={() => { setAsked(null); setOpen(true); }}
      style={{ background: G.card, color: G.gold, borderColor: G.gold, position }}><DieShape /></button>
    {open && <Popup title={asked?.label ?? 'Roll dice'} close={() => setOpen(false)}>
      {asked && <p className="dice-asked">{asked.parts}</p>}
      <Stepper label="D10" value={dice} set={setDice} />
      {paradox && <Stepper label="Paradox dice" note="of these D10" value={paradoxDice} set={setWanted} max={dice} />}
      <Stepper label="Difficulty" value={difficulty} set={setDifficulty} min={EASIEST} max={HARDEST} less="Lower " more="Higher " />
      {children}
      <div style={controls}>
        <button type="button" style={{ ...action, flex: 1, background: '#c8a84b', color: '#191819' }}
          className="dice-roll" disabled={!dice} onClick={roll}>Roll</button>
        <button type="button" style={action} onClick={() => setOpen(false)}>Close</button>
      </div>
      {about && <p className="dice-note">{about}</p>}
      <div role="status">{rolled && <div key={rolled.key} className="dice-result">
        <Rolled roll={rolled} reroll={reroll} />
      </div>}</div>
    </Popup>}
  </>;
}
