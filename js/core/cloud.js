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

export async function signUpEmail(supabase, email, password, fullName = '') {
  const options = fullName
    ? { data: { full_name: fullName, name: fullName } }
    : undefined;
  const { data, error } = await supabase.auth.signUp({ email, password, options });
  if (error) throw error;
  return { user: data.user, session: data.session };
}

export async function sendPasswordRecovery(supabase, email, redirectTo) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) throw error;
}

export async function updateAccountPassword(supabase, newPassword) {
  const { data, error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
  return data.user;
}

export async function signOutCloud(supabase) {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

/**
 * Загружает данные пользователя из Supabase.
 * Если переданы локальные данные и в облаке уже есть запись — объединяет через mergeData.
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

  const hasRemote = row && row.data && typeof row.data === 'object' && Object.keys(row.data).length > 0;
  const baseLocal = localData ? { ...blankData(), ...localData } : null;
  const remoteData = hasRemote ? { ...blankData(), ...row.data } : null;

  if (remoteData && baseLocal) {
    return mergeData(baseLocal, remoteData);
  }
  return remoteData || baseLocal || blankData();
}

/**
 * Мгновенно сохраняет текущее состояние data в public.user_data.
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
