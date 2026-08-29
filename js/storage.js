// localStorageへの読み書きをまとめたモジュール
const KEYS = {
  PROFILE: 'diet_profile_v1',
  RECORDS: 'diet_records_v1',
  CUSTOM_FOODS: 'diet_custom_foods_v1',
  API_KEY: 'diet_anthropic_api_key_v1',
};

const DEFAULT_PROFILE = {
  height: null,      // cm
  age: null,
  gender: null,       // 'male' | 'female'
  activityLevel: 1.375, // 活動レベル係数(BMR計算用)
  targetWeight: null,  // kg
  targetCalories: null, // kcal(手動設定。nullなら自動算出を試みる)
};

export function todayStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadProfile() {
  try {
    const raw = localStorage.getItem(KEYS.PROFILE);
    return raw ? { ...DEFAULT_PROFILE, ...JSON.parse(raw) } : { ...DEFAULT_PROFILE };
  } catch {
    return { ...DEFAULT_PROFILE };
  }
}

export function saveProfile(profile) {
  localStorage.setItem(KEYS.PROFILE, JSON.stringify(profile));
}

export function loadRecords() {
  try {
    const raw = localStorage.getItem(KEYS.RECORDS);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveRecords(records) {
  localStorage.setItem(KEYS.RECORDS, JSON.stringify(records));
}

export function getRecord(records, dateStr) {
  return records[dateStr] || { weight: null, meals: [], exercises: [] };
}

export function getOrCreateRecord(records, dateStr) {
  if (!records[dateStr]) {
    records[dateStr] = { weight: null, meals: [], exercises: [] };
  }
  return records[dateStr];
}

export function loadCustomFoods() {
  try {
    const raw = localStorage.getItem(KEYS.CUSTOM_FOODS);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveCustomFoods(list) {
  localStorage.setItem(KEYS.CUSTOM_FOODS, JSON.stringify(list));
}

export function exportAllData() {
  return JSON.stringify({
    profile: loadProfile(),
    records: loadRecords(),
    customFoods: loadCustomFoods(),
    exportedAt: new Date().toISOString(),
  }, null, 2);
}

export function importAllData(jsonStr) {
  const data = JSON.parse(jsonStr);
  if (data.profile) saveProfile(data.profile);
  if (data.records) saveRecords(data.records);
  if (data.customFoods) saveCustomFoods(data.customFoods);
}

export function resetAllData() {
  localStorage.removeItem(KEYS.PROFILE);
  localStorage.removeItem(KEYS.RECORDS);
  localStorage.removeItem(KEYS.CUSTOM_FOODS);
}

export function loadApiKey() {
  return localStorage.getItem(KEYS.API_KEY) || '';
}

export function saveApiKey(key) {
  if (key) localStorage.setItem(KEYS.API_KEY, key);
  else localStorage.removeItem(KEYS.API_KEY);
}
