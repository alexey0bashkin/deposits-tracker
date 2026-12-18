function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function isStandalonePWA() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export function isIOSDevice() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export async function registerPushServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  return navigator.serviceWorker.register('./sw.js', { scope: './' });
}

export async function getCurrentPushSubscription() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

export async function subscribeWebPush(supabase, user, vapidPublicKey) {
  if (!user?.id) throw new Error('Войдите в аккаунт');
  if (!vapidPublicKey) throw new Error('Не задан VAPID_PUBLIC_KEY');
  if (!('Notification' in window) || !('PushManager' in window)) {
    throw new Error('Браузер не поддерживает Web Push');
  }
  if (isIOSDevice() && !isStandalonePWA()) {
    throw new Error('На iPhone добавьте сайт на экран «Домой» (Поделиться → На экран «Домой») и откройте его оттуда');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Разрешение на уведомления не предоставлено');
  }

  const reg = await registerPushServiceWorker();
  const existing = await reg.pushManager.getSubscription();
  const sub = existing || await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(vapidPublicKey)
  });

  const json = sub.toJSON();
  const payload = {
    user_id: user.id,
    endpoint: json.endpoint,
    keys_p256dh: json.keys?.p256dh || '',
    keys_auth: json.keys?.auth || '',
    user_agent: navigator.userAgent.slice(0, 200),
    updated_at: new Date().toISOString()
  };

  const { error } = await supabase
    .from('push_subscriptions')
    .upsert(payload, { onConflict: 'endpoint' });

  if (error) throw error;
  return sub;
}

export async function unsubscribeWebPush(supabase) {
  const sub = await getCurrentPushSubscription();
  if (!sub) return;
  const endpoint = sub.endpoint;
  await sub.unsubscribe().catch(() => {});
  await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
}

export async function syncReminderQueue(supabase, user, events, alarmDays = [14, 7, 1]) {
  if (!user?.id) return;
  const days = Array.isArray(alarmDays) && alarmDays.length ? alarmDays : [14, 7, 1];
  const rows = [];

  for (const ev of events || []) {
    if (!ev?.date) continue;
    const baseDate = new Date(`${ev.date}T00:00:00Z`);
    if (Number.isNaN(baseDate.getTime())) continue;

    for (const d of days) {
      const remindDate = new Date(baseDate.getTime() - Number(d) * 86400000)
        .toISOString()
        .slice(0, 10);

      rows.push({
        id: `${user.id}:${ev.uid || `${ev.accountId}-${ev.type}`}:d${d}:${remindDate}`,
        user_id: user.id,
        remind_date: remindDate,
        title: d === 0 ? ev.title : `${ev.title} (через ${d} дн.)`,
        body: `${ev.bankName || ''} · ${ev.ownerName || ''} · ${ev.amountText || ''}`.replace(/^\s*·\s*|\s*·\s*$/g, ''),
        url: './#/calendar',
        updated_at: new Date().toISOString()
      });
    }
  }

  // Удаляем старые неотправленные записи пользователя и записываем актуальные
  await supabase.from('reminder_queue').delete().eq('user_id', user.id).is('sent_at', null);
  if (rows.length) {
    const { error } = await supabase.from('reminder_queue').upsert(rows, { onConflict: 'id' });
    if (error) console.warn('reminder_queue sync error:', error.message);
  }
}
