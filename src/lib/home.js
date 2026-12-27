// The chronicle whose command centre opens with the app, chosen there for this device.
export const homeKey = (userId) => 'mage_dm_home:' + userId;

// Resolves to that chronicle, or null. Without a connection the list of chronicles opens.
export async function homeChronicle(client, userId, storage = localStorage) {
  const id = storage.getItem(homeKey(userId));
  if (!id) return null;
  const { data, error } = await client.from('game_sessions')
    .select('id, dm_id, name, invite_code, created_at, deletion_locked').eq('id', id).eq('dm_id', userId).maybeSingle();
  if (!error && !data) storage.removeItem(homeKey(userId));
  return data || null;
}
