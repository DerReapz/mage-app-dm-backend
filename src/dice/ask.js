// Opens the roller with a roll filled in, from anywhere on the page. Keep this file identical in both apps.
// A roll is { label, dice, difficulty, parts, add }, as combat/pools.js makes them.
const listeners = new Set();
export function onAsk(listener) { listeners.add(listener); return () => listeners.delete(listener); }
export const askRoll = (roll) => { for (const listener of listeners) listener(roll); };
