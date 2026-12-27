// The sheets in src/editions are the same as in the player app, which keeps its characters in a
// file of this name. Here they only need a new id for a journal entry.
export const newId = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
