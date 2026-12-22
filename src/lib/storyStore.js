import { supabase } from './supabase.js';

// Server access for the chapter saver and export. Keep this file identical in
// the player and DM apps.
// Reads opt out of the client's own retries, which hide being offline for several
// seconds. The chapter saver retries by itself.
const COLUMNS = 'id, title, content, position, created_by, created_at, updated_at';

export async function readChapters(sessionId) {
  const { data, error } = await supabase.from('story_pages').select(COLUMNS)
    .eq('session_id', sessionId).is('deleted_at', null)
    .order('position').order('created_at').retry(false);
  if (error) throw error;
  return data;
}

export function chapterApi(sessionId, userId) {
  const check = async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user?.id !== userId) throw new Error('Signed out');
  };
  const take = ({ data, error }) => { if (error) throw error; return data; };
  const find = (id) => supabase.from('story_pages').select(COLUMNS).eq('id', id).retry(false);
  return {
    // null when the chapter is in the trash or gone.
    read: async (id) => { await check(); return take(await find(id).is('deleted_at', null).maybeSingle()); },
    // null when the chapter changed after the given version was read.
    write: async (id, content, updatedAt) => {
      await check();
      return take(await supabase.from('story_pages').update({ content, updated_by: userId })
        .eq('id', id).eq('updated_at', updatedAt).is('deleted_at', null).select(COLUMNS).maybeSingle());
    },
    recover: async (row) => {
      await check();
      const result = await supabase.from('story_pages')
        .insert({ ...row, session_id: sessionId, created_by: userId, updated_by: userId }).select(COLUMNS).single();
      // Already there: an earlier attempt worked but its reply was lost.
      if (result.error?.code === '23505') return take(await find(row.id).single());
      return take(result);
    },
  };
}
