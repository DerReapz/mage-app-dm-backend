// Where the DM's notes on one chronicle are kept, for notebook.js. The names on this device stay
// as they are, because text that has not been sent yet is found by them.
export const dmNotes = (userId, sessionId) => ({
  own: { session_id: sessionId }, tree: 'dm_note_tree', notes: 'dm_notes',
  book: `mage_dm_notebook:${userId}:${sessionId}`, draft: `mage_dm_note:${userId}:${sessionId}:`,
});
