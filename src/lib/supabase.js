import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !key) {
  // eslint-disable-next-line no-console
  console.warn('[supabase] Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY env vars.');
}

export const supabase = createClient(url || 'http://invalid', key || 'invalid', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});


// Account challenges must be isolated from the signed-in app and persisted
// sessions. Use a new memory-only client for each attempt, including retries.
export function challengeAuth() {
  if (!url || !key) throw new Error('Cloud accounts are unavailable in this build.');
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false,
      storageKey: 'mage-email-challenge' },
  }).auth;
}

export async function emailSettings() {
  const response = await fetch(new URL('/auth/v1/settings', url), {
    headers: { apikey: key }, cache: 'no-store', redirect: 'error',
  });
  if (!response.ok) throw new Error('Could not check email verification. Please try again.');
  return response.json();
}

// Signing in after an email change or a reset must preserve an existing handle.
export async function ensureProfile() {
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw authError || new Error('Sign in again.');
  const name = user.user_metadata?.handle;
  const handle = (typeof name === 'string' && name.trim().slice(0, 60)) || 'Mage';
  const { error } = await supabase.from('profiles')
    .upsert({ id: user.id, handle }, { onConflict: 'id', ignoreDuplicates: true });
  if (error) throw error;
  return user;
}
