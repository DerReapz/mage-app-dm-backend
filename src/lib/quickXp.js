// Awards XP from the command centre through send_rewards, as the Rewards tab does. An award
// whose answer is lost stays in the same place as there, so that either screen can repeat
// it. The database counts a repeated request only once.
export const retryKey = (session) => 'mage-reward-retry-' + session.dm_id + '-' + session.id;

export const xpAward = (session, characters, amount, reason) => ({
  rpc: 'send_rewards', label: amount + ' XP', done: 'XP awarded.',
  args: { p_session: session.id, p_request: crypto.randomUUID(), p_kind: 'xp',
    p_targets: Object.fromEntries(characters.map((c) => [c.id, c.source_char_id])),
    p_quantity: amount, p_item: '', p_note: reason.trim() || 'Session award' },
});

export function unconfirmed(session, storage = sessionStorage) {
  try { const saved = JSON.parse(storage.getItem(retryKey(session))); return saved?.args ? saved : null; } catch { return null; }
}

// Resolves to { error, retry }: with retry, nobody knows whether it arrived.
export async function deliver(client, session, award, storage = sessionStorage) {
  const key = retryKey(session);
  storage.setItem(key, JSON.stringify(award));
  let error;
  try { ({ error } = await client.rpc(award.rpc, award.args)); } catch (e) { error = e; }
  // The database answered, so either everyone has it or nobody has.
  const answered = !error || /^[0-9A-Z]{5}$/.test(error.code || '') || error.code === 'PGRST202';
  if (answered) storage.removeItem(key);
  return { error, retry: !answered };
}

export const xpBalance = (sheet) => (Array.isArray(sheet?.xpLog) ? sheet.xpLog.reduce((n, e) => n + (Number(e?.change) || 0), 0) : 0);
