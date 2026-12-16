import { mergeData } from './backup.js';
import { blankData } from './utils.js';

export async function getSessionUser(supabase) {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error) throw error;
  return session?.user || null;
}

export async function signInEmail(supabase, email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.user;
}

export async function signUpEmail(supabase, email, password) {
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw error;
  return data.user;
}

export async function signOutCloud(supabase) {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

/**
 * Загружает данные пользователя из Supabase и при наличии локальных данных
 * аккуратно объединяет их через mergeData.
 */
export async function pullCloudData(supabase, localData = null) {
  const user = await getSessionUser(supabase);
  if (!user) return null;

  const { data: row, error } = await supabase
    .from('user_data')
    .select('data, updated_at')
    .eq('user_id', user.id)
    .maybeSingle();

  if (error) throw error;

  const baseLocal = localData ? { ...blankData(), ...localData } : null;
  const remoteData = row?.data ? { ...blankData(), ...row.data } : null;

  if (remoteData && baseLocal) {
    return mergeData(baseLocal, remoteData);
  }
  return remoteData || baseLocal || blankData();
}

/**
 * Отправляет текущий объект data в таблицу user_data.
 */
export async function pushCloudData(supabase, currentData) {
  if (!currentData) return;
  const user = await getSessionUser(supabase);
  if (!user) return;

  const payload = {
    user_id: user.id,
    data: currentData,
    updated_at: new Date().toISOString()
  };

  const { error } = await supabase
    .from('user_data')
    .upsert(payload, { onConflict: 'user_id' });

  if (error) throw error;
}