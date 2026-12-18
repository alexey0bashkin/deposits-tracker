import * as webpush from 'web-push';
import { createClient } from '@supabase/supabase-js';

const {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY,
  VAPID_PUBLIC_KEY,
  VAPID_PRIVATE_KEY,
  VAPID_SUBJECT = 'mailto:admin@example.com'
} = process.env;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
  throw new Error('Missing required environment variables');
}

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const todayUtc = new Date().toISOString().slice(0, 10);

const { data: reminders, error: remErr } = await supabase
  .from('reminder_queue')
  .select('*')
  .eq('remind_date', todayUtc)
  .is('sent_at', null);

if (remErr) throw remErr;
if (!reminders?.length) {
  console.log('No reminders for', todayUtc);
  process.exit(0);
}

const userIds = [...new Set(reminders.map(r => r.user_id))];
const { data: subs, error: subErr } = await supabase
  .from('push_subscriptions')
  .select('*')
  .in('user_id', userIds);

if (subErr) throw subErr;

const subsByUser = new Map();
for (const s of subs || []) {
  const list = subsByUser.get(s.user_id) || [];
  list.push(s);
  subsByUser.set(s.user_id, list);
}

for (const rem of reminders) {
  const userSubs = subsByUser.get(rem.user_id) || [];
  let delivered = false;

  for (const s of userSubs) {
    const pushSub = {
      endpoint: s.endpoint,
      keys: { p256dh: s.keys_p256dh, auth: s.keys_auth }
    };
    try {
      await webpush.sendNotification(
        pushSub,
        JSON.stringify({ title: rem.title, body: rem.body, url: rem.url || './#/calendar' })
      );
      delivered = true;
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) {
        await supabase.from('push_subscriptions').delete().eq('id', s.id);
      } else {
        console.error('Push failed:', s.id, err.statusCode || err.message);
      }
    }
  }

  if (delivered) {
    await supabase
      .from('reminder_queue')
      .update({ sent_at: new Date().toISOString() })
      .eq('id', rem.id);
  }
}
