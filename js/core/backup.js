export const SCHEMA_VERSION = 1, APP_VERSION = '1.1.0';
const COLLECTIONS = ['banks', 'owners', 'accounts', 'transactions', 'history', 'calendarEvents'];

export function makeBackup(data) {
  return {
    schemaVersion: SCHEMA_VERSION,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    device: navigator.userAgent.slice(0, 120),
    data
  };
}

export function validateBackup(obj) {
  if (!obj || typeof obj !== 'object' || !obj.data || !Number.isInteger(obj.schemaVersion)) {
    throw new Error('Файл повреждён или имеет неверный формат');
  }
  if (obj.schemaVersion > SCHEMA_VERSION) {
    throw new Error('Файл создан в несовместимой версии приложения');
  }
  for (const k of COLLECTIONS) {
    if (obj.data[k] !== undefined && !Array.isArray(obj.data[k])) {
      throw new Error(`Некорректный раздел ${k}`);
    }
  }
  return obj;
}

export function mergeData(current, incoming) {
  const out = structuredClone(current);
  for (const key of COLLECTIONS) {
    const map = new Map((out[key] || []).map(x => [x.id, x]));
    for (const item of incoming[key] || []) {
      const old = map.get(item.id);
      const incomingTime = Date.parse(item.updatedAt || item.createdAt || 0) || 0;
      const currentTime = Date.parse(old?.updatedAt || old?.createdAt || 0) || 0;
      if (!old || incomingTime > currentTime) {
        map.set(item.id, item);
      }
    }
    out[key] = [...map.values()];
  }

  const curSettingsTime = Date.parse(out.settings?.updatedAt || 0) || 0;
  const incSettingsTime = Date.parse(incoming.settings?.updatedAt || 0) || 0;

  out.settings = {
    ...(incSettingsTime > curSettingsTime ? incoming.settings : out.settings),
    ...(incSettingsTime > curSettingsTime ? {} : incoming.settings),
    profile: {
      ...(out.settings?.profile || {}),
      ...(incoming.settings?.profile || {})
    }
  };
  if (incSettingsTime > curSettingsTime && incoming.settings?.updatedAt) {
    out.settings.updatedAt = incoming.settings.updatedAt;
  } else if (out.settings?.updatedAt) {
    out.settings.updatedAt = out.settings.updatedAt;
  }

  return out;
}

export function downloadJSON(obj, name = 'capital-backup.json') {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
