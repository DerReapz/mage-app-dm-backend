import { isSuccess, tally, tensToReroll } from './dice.js';
import './dice.css';

// Shows dice in the player's roller and in the DM's Dice Log.
// Keep src/dice/Dice.jsx, dice.js and dice.css identical in the player and DM apps.
export function DieShape() {
  return <svg viewBox="0 0 40 44" aria-hidden="true">
    <path d="M20 1 39 17v10L20 43 1 27V17Z" />
    <path className="facet" d="M20 1 8 26l12 6 12-6ZM1 27l7-1M39 27l-7-1M20 32v11" />
  </svg>;
}

function Dice({ values, difficulty }) {
  return <ul>{values.map((value, i) =>
    <li key={i} className={[value === 10 && 'ten', value === 1 && 'one', isSuccess(value, difficulty) && 'success'].filter(Boolean).join(' ')}><DieShape /><b>{value}</b></li>)}</ul>;
}

function Group({ label, rolls, difficulty, paradox }) {
  if (!rolls[0].length) return null;
  return <section className={paradox ? 'paradox-dice' : undefined} aria-label={label}>
    <h4>{label}</h4>
    {rolls.map((values, i) => <div key={i}>
      {i > 0 && <p>Re-rolled</p>}
      <Dice values={values} difficulty={difficulty} />
    </div>)}
  </section>;
}

// One roll. Paradox dice are part of its total, so all of its dice are counted together.
export function Rolled({ roll: { dice, paradox, difficulty }, reroll }) {
  const tens = tensToReroll(dice) + tensToReroll(paradox), size = dice[0].length + paradox[0].length;
  return <div className="dice-rolled">
    <h3>{size === 1 ? '1 die' : size + ' dice'} · difficulty {difficulty}<strong>{tally([...dice, ...paradox].flat(), difficulty)}</strong></h3>
    <Group label="Paradox dice" rolls={paradox} difficulty={difficulty} paradox />
    <Group label={paradox[0].length ? 'Other dice' : 'Dice'} rolls={dice} difficulty={difficulty} />
    {reroll && tens > 0 && <button type="button" className="dice-reroll" onClick={reroll}>
      {tens === 1 ? 'Re-roll the 10' : `Re-roll ${tens} 10s`}</button>}
  </div>;
}
