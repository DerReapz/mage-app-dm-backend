import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { detailsOf, storyOf, timelineOf } from './playerFile.js';

const Fields = ({ rows }) => <dl>{rows.map(([name, value], i) => <div key={i}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;

export function Details({ row }) {
  const groups = detailsOf(row.sheet), { sketch } = row.sheet.page4 || {};
  return <>
    <p className="cc-note">Played by {row.profiles?.handle || 'a player'}{row.updated_at && ' · sheet last changed ' + new Date(row.updated_at).toLocaleString()}</p>
    {groups.map(([title, rows]) => <section key={title} className="cc-card"><h3>{title}</h3><Fields rows={rows} /></section>)}
    {typeof sketch === 'string' && sketch.startsWith('data:image/jpeg;base64,') && <img src={sketch} alt="Character sketch" style={{ maxWidth: '100%' }} />}
  </>;
}

export function History({ row, sessionId }) {
  const [rewards, setRewards] = useState([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    supabase.from('dm_rewards').select('kind,quantity,item,note,status,created_at').eq('session_id', sessionId)
      .eq('recipient', row.player_id).eq('source_id', row.source_char_id || '').neq('kind', 'xp').order('created_at', { ascending: false }).limit(200)
      .then(({ data, error }) => { if (live) { setRewards(data || []); setFailed(!!error); } });
    return () => { live = false; };
  }, [row.id, row.source_char_id, row.updated_at, sessionId]);
  const story = storyOf(row.sheet), timeline = timelineOf(row.sheet, rewards);
  return <>
    <section className="cc-card"><h3>Story</h3>{story.length ? <Fields rows={story} /> : <p className="cc-note">The player has not written a history yet.</p>}</section>
    <section className="cc-card"><h3>Events</h3>
      {failed && <p className="cc-note">Items did not load.</p>}
      {timeline.length ? <ol>{timeline.map((e, i) => <li key={i}><time>{e.at ? new Date(e.at).toLocaleDateString() : 'Undated'}</time><strong>{e.kind}</strong>{e.text && <p>{e.text}</p>}</li>)}</ol>
        : <p className="cc-note">No journal entries, XP or items yet.</p>}</section>
  </>;
}
