import { FOODS } from './foods.js';
import { EXERCISES } from './exercises.js';
import * as store from './storage.js';
import { drawLineChart } from './charts.js';
import { fileToBase64, estimateFoodFromPhoto, VisionError } from './vision.js';

// ---------- 状態 ----------
let profile = store.loadProfile();
let records = store.loadRecords();
let customFoods = store.loadCustomFoods();

let mealsDate = store.todayStr();
let exerciseDate = store.todayStr();
let activeMealType = '朝食';
let activeRange = '30';

function allFoods() {
  return [...FOODS, ...customFoods];
}

function genId() {
  return (crypto.randomUUID ? crypto.randomUUID() : 'id_' + Date.now() + '_' + Math.random().toString(36).slice(2));
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function persistRecords() { store.saveRecords(records); }
function persistProfile() { store.saveProfile(profile); }
function persistCustomFoods() { store.saveCustomFoods(customFoods); }

// ---------- ユーティリティ ----------
function formatDateLabel(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const wd = ['日', '月', '火', '水', '木', '金', '土'][dt.getDay()];
  return `${m}/${d}(${wd})`;
}

function shiftDate(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return store.todayStr(dt);
}

function mealTotal(record) {
  return record.meals.reduce((s, m) => s + m.kcal, 0);
}
function exerciseTotal(record) {
  return record.exercises.reduce((s, e) => s + e.kcal, 0);
}

function latestWeightBefore(dateStr) {
  const dates = Object.keys(records).filter(d => d <= dateStr && records[d].weight != null).sort();
  if (dates.length === 0) return null;
  return records[dates[dates.length - 1]].weight;
}

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => t.classList.remove('show'), 1800);
}

function openModal(html) {
  document.getElementById('modal-content').innerHTML = html;
  document.getElementById('modal-backdrop').classList.add('open');
}
function closeModal() {
  document.getElementById('modal-backdrop').classList.remove('open');
  document.getElementById('modal-content').innerHTML = '';
}
document.getElementById('modal-backdrop').addEventListener('click', (e) => {
  if (e.target.id === 'modal-backdrop') closeModal();
});

// ---------- ナビゲーション ----------
function switchView(viewName) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('view-active', v.dataset.view === viewName));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === viewName));
  const titles = { home: 'ホーム', meals: '食事', exercise: '運動', records: '記録', settings: '設定' };
  document.getElementById('topbar-title').textContent = titles[viewName];
  if (viewName === 'home') renderHome();
  if (viewName === 'meals') renderMeals();
  if (viewName === 'exercise') renderExercise();
  if (viewName === 'records') renderRecords();
  if (viewName === 'settings') renderSettings();
}
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

document.getElementById('topbar-date').textContent = formatDateLabel(store.todayStr());

// ============================================================
// ホーム
// ============================================================
const SCORE_RING_CIRCUMFERENCE = 263.9;

function computeDailyScore(rec, target) {
  const intake = mealTotal(rec);
  const burned = exerciseTotal(rec);
  const net = intake - burned;
  const hasMeals = rec.meals.length > 0;
  const hasExercise = rec.exercises.length > 0;
  const hasWeight = rec.weight != null;
  if (!hasMeals && !hasExercise && !hasWeight) return null;

  let calorieScore;
  let overBudget = false;
  if (target && hasMeals) {
    const over = net - target;
    overBudget = over > 0;
    calorieScore = over <= 0 ? 60 : Math.max(0, 60 - over / 10);
  } else if (hasMeals) {
    calorieScore = 40;
  } else {
    calorieScore = 0;
  }
  const exerciseScore = hasExercise ? 20 : 0;
  const weightScore = hasWeight ? 20 : 0;
  const score = Math.round(Math.min(100, calorieScore + exerciseScore + weightScore));
  return { score, hasMeals, hasExercise, hasWeight, overBudget };
}

function scoreComment(result) {
  if (!result) return { text: '記録するとスコアが表示されます', tier: 'mid' };
  const { score, hasMeals, hasExercise, overBudget } = result;
  if (score >= 85) return { text: 'とても良いバランスの一日でした！この調子で 🎉', tier: 'hi' };
  if (score >= 65) return { text: '順調なペースです。この調子で続けましょう', tier: 'hi' };
  if (score >= 45) {
    if (overBudget) return { text: '少しカロリーオーバー気味。明日で調整しましょう', tier: 'mid' };
    if (!hasExercise) return { text: 'あと少し。運動も記録できるとバランスが良くなります', tier: 'mid' };
    return { text: 'まずまずのペースです', tier: 'mid' };
  }
  if (!hasMeals && !hasExercise) return { text: 'まずは体重の記録から。食事や運動も記録してみましょう', tier: 'lo' };
  if (overBudget) return { text: 'カロリーが目標を超えています。無理せず次で整えましょう', tier: 'lo' };
  return { text: '記録を増やすとスコアが上がります。できる範囲で続けましょう', tier: 'lo' };
}

function renderScoreCard(rec, target) {
  const result = computeDailyScore(rec, target);
  const comment = scoreComment(result);
  const valueEl = document.getElementById('home-score-value');
  const commentEl = document.getElementById('home-score-comment');
  const ringFill = document.getElementById('score-ring-fill');
  const tierColor = { hi: 'var(--score-hi)', mid: 'var(--score-mid)', lo: 'var(--score-lo)' }[comment.tier];

  valueEl.textContent = result ? result.score : '–';
  commentEl.textContent = comment.text;
  ringFill.style.stroke = tierColor;
  const pct = result ? result.score : 0;
  ringFill.style.strokeDashoffset = String(SCORE_RING_CIRCUMFERENCE - (SCORE_RING_CIRCUMFERENCE * pct) / 100);
}

function renderBudgetProgress(intake, target) {
  const card = document.getElementById('home-budget-card');
  const fill = document.getElementById('budget-progress-fill');
  const label = document.getElementById('budget-progress-label');
  if (!target) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  const pct = Math.max(0, Math.min(100, Math.round((intake / target) * 100)));
  fill.style.width = pct + '%';
  fill.style.background = intake > target ? 'var(--warn)' : 'var(--primary)';
  label.textContent = `${Math.round(intake)} / ${Math.round(target)} kcal`;
}

function renderHome() {
  const today = store.todayStr();
  const rec = store.getRecord(records, today);

  document.getElementById('home-weight-input').value = rec.weight ?? '';

  const intake = mealTotal(rec);
  const burned = exerciseTotal(rec);
  const net = intake - burned;
  document.getElementById('home-intake').textContent = Math.round(intake);
  document.getElementById('home-burned').textContent = Math.round(burned);
  document.getElementById('home-net').textContent = Math.round(net);

  const target = effectiveTargetCalories();
  renderScoreCard(rec, target);
  renderBudgetProgress(intake, target);
  const remainEl = document.getElementById('home-remaining');
  if (target) {
    const remain = Math.round(target - net);
    remainEl.textContent = remain >= 0 ? remain : `+${-remain}`;
    remainEl.style.color = remain >= 0 ? '' : 'var(--danger)';
  } else {
    remainEl.textContent = '未設定';
  }

  const weight = rec.weight ?? latestWeightBefore(today);
  const bmiEl = document.getElementById('home-bmi');
  if (weight && profile.height) {
    const h = profile.height / 100;
    const bmi = weight / (h * h);
    bmiEl.textContent = `BMI ${bmi.toFixed(1)}${profile.targetWeight ? ` ／ 目標体重まで ${(weight - profile.targetWeight).toFixed(1)}kg` : ''}`;
  } else {
    bmiEl.textContent = '身長を設定するとBMIが表示されます';
  }

  const mealList = document.getElementById('home-meal-list');
  mealList.innerHTML = rec.meals.length === 0
    ? '<div class="empty">まだ記録がありません</div>'
    : rec.meals.map(m => `<div class="compact-row"><span class="name">[${escapeHtml(m.mealType)}] ${escapeHtml(m.name)}</span><span class="kcal">${Math.round(m.kcal)} kcal</span></div>`).join('');

  const exList = document.getElementById('home-exercise-list');
  exList.innerHTML = rec.exercises.length === 0
    ? '<div class="empty">まだ記録がありません</div>'
    : rec.exercises.map(e => `<div class="compact-row"><span class="name">${escapeHtml(e.name)} (${e.duration}分)</span><span class="kcal">${Math.round(e.kcal)} kcal</span></div>`).join('');
}

document.getElementById('home-weight-save').addEventListener('click', () => {
  const val = parseFloat(document.getElementById('home-weight-input').value);
  if (isNaN(val) || val <= 0) { showToast('正しい体重を入力してください'); return; }
  const today = store.todayStr();
  const rec = store.getOrCreateRecord(records, today);
  rec.weight = val;
  persistRecords();
  showToast('体重を保存しました');
  renderHome();
});

function effectiveTargetCalories() {
  if (profile.targetCalories) return profile.targetCalories;
  return estimateTdee() ? Math.round(estimateTdee() - 500) : null;
}

function estimateTdee() {
  const w = latestWeightBefore(store.todayStr()) ?? store.getRecord(records, store.todayStr()).weight;
  if (!w || !profile.height || !profile.age || !profile.gender) return null;
  const bmr = profile.gender === 'male'
    ? 10 * w + 6.25 * profile.height - 5 * profile.age + 5
    : 10 * w + 6.25 * profile.height - 5 * profile.age - 161;
  return bmr * (profile.activityLevel || 1.375);
}

// ============================================================
// 食事
// ============================================================
function renderMeals() {
  document.getElementById('meals-date').value = mealsDate;
  document.getElementById('topbar-date').textContent = formatDateLabel(mealsDate);
  document.querySelectorAll('#meal-type-tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.meal === activeMealType));
  document.getElementById('food-search-results').innerHTML = '';
  document.getElementById('food-search').value = '';
  renderMealItemList();
}

document.getElementById('meals-date').addEventListener('change', (e) => { mealsDate = e.target.value; renderMeals(); });
document.getElementById('meals-date-prev').addEventListener('click', () => { mealsDate = shiftDate(mealsDate, -1); renderMeals(); });
document.getElementById('meals-date-next').addEventListener('click', () => { mealsDate = shiftDate(mealsDate, 1); renderMeals(); });

document.getElementById('meal-type-tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('.tab');
  if (!btn) return;
  activeMealType = btn.dataset.meal;
  renderMeals();
});

document.getElementById('food-search').addEventListener('input', (e) => {
  const q = e.target.value.trim();
  const resultsEl = document.getElementById('food-search-results');
  if (!q) { resultsEl.innerHTML = ''; return; }
  const matches = allFoods().filter(f => f.name.includes(q)).slice(0, 20);
  resultsEl.innerHTML = matches.length === 0
    ? '<div class="empty">見つかりませんでした</div>'
    : matches.map(f => `
      <div class="food-result-row" data-id="${f.id}">
        <div>
          <div class="fname">${escapeHtml(f.name)}</div>
          <div class="fmeta">${f.kcal}kcal / ${f.baseAmount}${escapeHtml(f.unit)}</div>
        </div>
        <button class="fadd" data-id="${f.id}">＋</button>
      </div>`).join('');
});

document.getElementById('food-search-results').addEventListener('click', (e) => {
  const row = e.target.closest('[data-id]');
  if (!row) return;
  const food = allFoods().find(f => f.id === row.dataset.id);
  if (food) openQuantityModal(food);
});

function openQuantityModal(food) {
  openModal(`
    <h2>${escapeHtml(food.name)}を追加</h2>
    <div class="form-row">
      <label>分量 (${escapeHtml(food.unit)})</label>
      <input type="number" id="qty-input" value="${food.baseAmount}" step="0.1" min="0">
    </div>
    <div class="hint" id="qty-preview"></div>
    <div class="modal-actions">
      <button class="btn" id="qty-cancel">キャンセル</button>
      <button class="btn btn-primary" id="qty-confirm">追加</button>
    </div>
  `);
  const qtyInput = document.getElementById('qty-input');
  const preview = document.getElementById('qty-preview');
  const updatePreview = () => {
    const amt = parseFloat(qtyInput.value) || 0;
    const ratio = amt / food.baseAmount;
    preview.textContent = `${Math.round(food.kcal * ratio)} kcal (P:${(food.p * ratio).toFixed(1)}g F:${(food.f * ratio).toFixed(1)}g C:${(food.c * ratio).toFixed(1)}g)`;
  };
  updatePreview();
  qtyInput.addEventListener('input', updatePreview);
  document.getElementById('qty-cancel').addEventListener('click', closeModal);
  document.getElementById('qty-confirm').addEventListener('click', () => {
    const amt = parseFloat(qtyInput.value) || 0;
    if (amt <= 0) { showToast('分量を入力してください'); return; }
    const ratio = amt / food.baseAmount;
    const rec = store.getOrCreateRecord(records, mealsDate);
    rec.meals.push({
      id: genId(),
      mealType: activeMealType,
      foodId: food.id,
      name: food.name,
      amount: amt,
      unit: food.unit,
      kcal: food.kcal * ratio,
      p: food.p * ratio,
      f: food.f * ratio,
      c: food.c * ratio,
    });
    persistRecords();
    closeModal();
    document.getElementById('food-search').value = '';
    document.getElementById('food-search-results').innerHTML = '';
    renderMealItemList();
    showToast('追加しました');
  });
}

function renderMealItemList() {
  const rec = store.getRecord(records, mealsDate);
  const items = rec.meals.filter(m => m.mealType === activeMealType);
  const listEl = document.getElementById('meal-item-list');
  listEl.innerHTML = items.length === 0
    ? '<div class="empty">この食事の記録はまだありません</div>'
    : items.map(m => `
      <div class="item-row" data-id="${m.id}">
        <div>
          <div class="item-main">${escapeHtml(m.name)}</div>
          <div class="item-sub">${escapeHtml(m.amount)}${escapeHtml(m.unit)} ・ ${Math.round(m.kcal)} kcal</div>
        </div>
        <button class="item-del" data-id="${m.id}">✕</button>
      </div>`).join('');
  document.getElementById('meal-total-kcal').textContent = `${Math.round(items.reduce((s, m) => s + m.kcal, 0))} kcal`;
  document.getElementById('day-total-kcal').textContent = `${Math.round(mealTotal(rec))} kcal`;
}

document.getElementById('meal-item-list').addEventListener('click', (e) => {
  const btn = e.target.closest('.item-del');
  if (!btn) return;
  const rec = store.getOrCreateRecord(records, mealsDate);
  rec.meals = rec.meals.filter(m => m.id !== btn.dataset.id);
  persistRecords();
  renderMealItemList();
});

document.getElementById('open-custom-food').addEventListener('click', () => {
  openModal(`
    <h2>カスタム食品を追加</h2>
    <div class="form-row"><label>食品名</label><input type="text" id="cf-name"></div>
    <div class="form-row"><label>基準量</label>
      <div style="display:flex; gap:8px;">
        <input type="number" id="cf-amount" value="100" style="flex:1">
        <input type="text" id="cf-unit" value="g" style="width:70px">
      </div>
    </div>
    <div class="form-row"><label>カロリー(kcal)</label><input type="number" id="cf-kcal"></div>
    <div class="form-row"><label>たんぱく質(g) / 脂質(g) / 炭水化物(g)</label>
      <div style="display:flex; gap:8px;">
        <input type="number" id="cf-p" value="0" style="flex:1">
        <input type="number" id="cf-f" value="0" style="flex:1">
        <input type="number" id="cf-c" value="0" style="flex:1">
      </div>
    </div>
    <div class="modal-actions">
      <button class="btn" id="cf-cancel">キャンセル</button>
      <button class="btn btn-primary" id="cf-confirm">保存</button>
    </div>
  `);
  document.getElementById('cf-cancel').addEventListener('click', closeModal);
  document.getElementById('cf-confirm').addEventListener('click', () => {
    const name = document.getElementById('cf-name').value.trim();
    const amount = parseFloat(document.getElementById('cf-amount').value) || 100;
    const unit = document.getElementById('cf-unit').value.trim() || 'g';
    const kcal = parseFloat(document.getElementById('cf-kcal').value) || 0;
    const p = parseFloat(document.getElementById('cf-p').value) || 0;
    const f = parseFloat(document.getElementById('cf-f').value) || 0;
    const c = parseFloat(document.getElementById('cf-c').value) || 0;
    if (!name || kcal <= 0) { showToast('食品名とカロリーを入力してください'); return; }
    customFoods.push({ id: 'custom_' + genId(), name, category: 'カスタム', baseAmount: amount, unit, kcal, p, f, c });
    persistCustomFoods();
    closeModal();
    showToast('カスタム食品を保存しました');
  });
});

// ---------- 写真からのカロリー推定(AI) ----------
document.getElementById('open-photo-estimate').addEventListener('click', () => {
  const apiKey = store.loadApiKey();
  if (!apiKey) {
    showToast('設定画面でAnthropic APIキーを登録してください');
    return;
  }
  document.getElementById('photo-estimate-input').click();
});

document.getElementById('photo-estimate-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;

  const apiKey = store.loadApiKey();
  const previewUrl = URL.createObjectURL(file);
  openModal(`
    <h2>写真から推定</h2>
    <div class="photo-preview-row">
      <img src="${previewUrl}" alt="">
      <div class="photo-loading" style="flex:1; align-items:flex-start; padding:0;">
        <div class="spinner"></div>
        <div>食品を認識しています…</div>
      </div>
    </div>
    <div class="modal-actions"><button class="btn" id="photo-cancel">閉じる</button></div>
  `);
  document.getElementById('photo-cancel').addEventListener('click', closeModal);

  try {
    const base64 = await fileToBase64(file);
    const mediaType = file.type || 'image/jpeg';
    const result = await estimateFoodFromPhoto(apiKey, base64, mediaType);
    renderPhotoResultModal(result, previewUrl);
  } catch (err) {
    const msg = err instanceof VisionError ? err.message : '推定に失敗しました';
    openModal(`
      <h2>写真から推定</h2>
      <div class="photo-error">${escapeHtml(msg)}</div>
      <div class="modal-actions"><button class="btn btn-primary" id="photo-close-err">閉じる</button></div>
    `);
    document.getElementById('photo-close-err').addEventListener('click', closeModal);
    URL.revokeObjectURL(previewUrl);
  }
});

function renderPhotoResultModal(result, previewUrl) {
  const items = result.items;
  if (items.length === 0) {
    openModal(`
      <h2>写真から推定</h2>
      <div class="photo-error">食品を認識できませんでした。別の写真でお試しください。</div>
      <div class="modal-actions"><button class="btn btn-primary" id="photo-close-empty">閉じる</button></div>
    `);
    document.getElementById('photo-close-empty').addEventListener('click', () => { closeModal(); URL.revokeObjectURL(previewUrl); });
    return;
  }
  openModal(`
    <h2>写真から推定</h2>
    ${result.note ? `<div class="photo-note">${escapeHtml(result.note)}</div>` : ''}
    <div id="photo-item-list">
      ${items.map((it, i) => `
        <label class="photo-item-row">
          <input type="checkbox" class="photo-item-check" data-idx="${i}" checked>
          <div style="flex:1">
            <div class="pname">${escapeHtml(it.name)}</div>
            <div class="pmeta">${escapeHtml(it.amount_description)} ・ ${Math.round(it.kcal)} kcal (P:${it.protein_g.toFixed(1)}g F:${it.fat_g.toFixed(1)}g C:${it.carbs_g.toFixed(1)}g)</div>
          </div>
        </label>
      `).join('')}
    </div>
    <div class="modal-actions">
      <button class="btn" id="photo-result-cancel">キャンセル</button>
      <button class="btn btn-primary" id="photo-result-add">選択した項目を追加</button>
    </div>
  `);
  document.getElementById('photo-result-cancel').addEventListener('click', () => { closeModal(); URL.revokeObjectURL(previewUrl); });
  document.getElementById('photo-result-add').addEventListener('click', () => {
    const checks = document.querySelectorAll('.photo-item-check:checked');
    if (checks.length === 0) { showToast('項目を選択してください'); return; }
    const rec = store.getOrCreateRecord(records, mealsDate);
    checks.forEach((chk) => {
      const it = items[Number(chk.dataset.idx)];
      rec.meals.push({
        id: genId(),
        mealType: activeMealType,
        foodId: null,
        name: it.name,
        amount: it.amount_description,
        unit: '',
        kcal: it.kcal,
        p: it.protein_g,
        f: it.fat_g,
        c: it.carbs_g,
      });
    });
    persistRecords();
    closeModal();
    URL.revokeObjectURL(previewUrl);
    renderMealItemList();
    showToast('写真から追加しました');
  });
}

// ============================================================
// 運動
// ============================================================
function populateExerciseSelect() {
  const sel = document.getElementById('exercise-select');
  sel.innerHTML = EXERCISES.map(ex => `<option value="${ex.id}">${ex.name}</option>`).join('');
}
populateExerciseSelect();

function currentWeightForCalc() {
  return latestWeightBefore(exerciseDate) ?? store.getRecord(records, exerciseDate).weight ?? 60;
}

function updateExercisePreview() {
  const ex = EXERCISES.find(e => e.id === document.getElementById('exercise-select').value);
  const duration = parseFloat(document.getElementById('exercise-duration').value) || 0;
  const weight = currentWeightForCalc();
  const kcal = ex ? ex.met * weight * (duration / 60) * 1.05 : 0;
  document.getElementById('exercise-preview').textContent = `約 ${Math.round(kcal)} kcal 消費 (体重${weight}kgで計算)`;
}
document.getElementById('exercise-select').addEventListener('change', updateExercisePreview);
document.getElementById('exercise-duration').addEventListener('input', updateExercisePreview);

document.getElementById('ex-date').addEventListener('change', (e) => { exerciseDate = e.target.value; renderExercise(); });
document.getElementById('ex-date-prev').addEventListener('click', () => { exerciseDate = shiftDate(exerciseDate, -1); renderExercise(); });
document.getElementById('ex-date-next').addEventListener('click', () => { exerciseDate = shiftDate(exerciseDate, 1); renderExercise(); });

document.getElementById('exercise-add').addEventListener('click', () => {
  const ex = EXERCISES.find(e => e.id === document.getElementById('exercise-select').value);
  const duration = parseFloat(document.getElementById('exercise-duration').value) || 0;
  if (!ex || duration <= 0) { showToast('時間を入力してください'); return; }
  const weight = currentWeightForCalc();
  const kcal = ex.met * weight * (duration / 60) * 1.05;
  const rec = store.getOrCreateRecord(records, exerciseDate);
  rec.exercises.push({ id: genId(), exerciseId: ex.id, name: ex.name, duration, kcal });
  persistRecords();
  renderExerciseItemList();
  showToast('運動を記録しました');
});

function renderExercise() {
  document.getElementById('ex-date').value = exerciseDate;
  document.getElementById('topbar-date').textContent = formatDateLabel(exerciseDate);
  updateExercisePreview();
  renderExerciseItemList();
}

function renderExerciseItemList() {
  const rec = store.getRecord(records, exerciseDate);
  const listEl = document.getElementById('exercise-item-list');
  listEl.innerHTML = rec.exercises.length === 0
    ? '<div class="empty">この日の運動記録はまだありません</div>'
    : rec.exercises.map(e => `
      <div class="item-row" data-id="${e.id}">
        <div>
          <div class="item-main">${escapeHtml(e.name)}</div>
          <div class="item-sub">${e.duration}分 ・ ${Math.round(e.kcal)} kcal</div>
        </div>
        <button class="item-del" data-id="${e.id}">✕</button>
      </div>`).join('');
  document.getElementById('exercise-total-kcal').textContent = `${Math.round(exerciseTotal(rec))} kcal`;
}

document.getElementById('exercise-item-list').addEventListener('click', (e) => {
  const btn = e.target.closest('.item-del');
  if (!btn) return;
  const rec = store.getOrCreateRecord(records, exerciseDate);
  rec.exercises = rec.exercises.filter(x => x.id !== btn.dataset.id);
  persistRecords();
  renderExerciseItemList();
});

// ============================================================
// 記録・グラフ
// ============================================================
document.getElementById('range-tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('.tab');
  if (!btn) return;
  activeRange = btn.dataset.range;
  document.querySelectorAll('#range-tabs .tab').forEach(t => t.classList.toggle('active', t === btn));
  renderRecords();
});

function getRangeDates() {
  const allDates = Object.keys(records).sort();
  const today = store.todayStr();
  if (activeRange === 'all') {
    if (allDates.length === 0) return [today];
    const start = allDates[0];
    const dates = [];
    let cur = start;
    while (cur <= today) { dates.push(cur); cur = shiftDate(cur, 1); }
    return dates;
  }
  const n = parseInt(activeRange, 10);
  const dates = [];
  for (let i = n - 1; i >= 0; i--) dates.push(shiftDate(today, -i));
  return dates;
}

function renderRecords() {
  document.getElementById('topbar-date').textContent = formatDateLabel(store.todayStr());
  const dates = getRangeDates();
  const labels = dates.map(formatDateLabel);

  const weights = dates.map(d => records[d]?.weight ?? null);
  drawLineChart(document.getElementById('weight-chart'), {
    labels,
    datasets: [
      { data: weights, color: '#22c55e', label: '体重(kg)' },
      ...(profile.targetWeight ? [{ data: dates.map(() => profile.targetWeight), color: '#f59e0b', label: '目標', dashed: true }] : []),
    ],
  });

  const intakes = dates.map(d => records[d] ? mealTotal(records[d]) : null);
  const burns = dates.map(d => records[d] ? exerciseTotal(records[d]) : null);
  const target = effectiveTargetCalories();
  drawLineChart(document.getElementById('calorie-chart'), {
    labels,
    datasets: [
      { data: intakes, color: '#3b82f6', label: '摂取' },
      { data: burns, color: '#ef4444', label: '運動消費' },
      ...(target ? [{ data: dates.map(() => target), color: '#f59e0b', label: '目標摂取', dashed: true }] : []),
    ],
  });

  const tableEl = document.getElementById('records-table');
  const rows = [...dates].reverse().filter(d => records[d]);
  tableEl.innerHTML = `
    <div class="rt-row rt-head"><span>日付</span><span>体重</span><span>摂取</span><span>消費</span><span></span></div>
    ${rows.length === 0 ? '<div class="empty">記録がありません</div>' : rows.map(d => {
      const r = records[d];
      return `<div class="rt-row" data-date="${d}">
        <span>${formatDateLabel(d)}</span>
        <span>${r.weight != null ? r.weight + 'kg' : '-'}</span>
        <span>${Math.round(mealTotal(r))}</span>
        <span>${Math.round(exerciseTotal(r))}</span>
        <button class="rt-del" data-date="${d}">✕</button>
      </div>`;
    }).join('')}
  `;
}

document.getElementById('records-table').addEventListener('click', (e) => {
  const btn = e.target.closest('.rt-del');
  if (!btn) return;
  if (!confirm(`${formatDateLabel(btn.dataset.date)}の記録を削除しますか？`)) return;
  delete records[btn.dataset.date];
  persistRecords();
  renderRecords();
});

window.addEventListener('resize', debounce(() => {
  if (document.getElementById('view-records').classList.contains('view-active')) renderRecords();
}, 200));

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

// ============================================================
// 設定
// ============================================================
function renderSettings() {
  document.getElementById('set-height').value = profile.height ?? '';
  document.getElementById('set-age').value = profile.age ?? '';
  document.getElementById('set-gender').value = profile.gender ?? '';
  document.getElementById('set-activity').value = profile.activityLevel ?? 1.375;
  document.getElementById('set-target-weight').value = profile.targetWeight ?? '';
  document.getElementById('set-target-calories').value = profile.targetCalories ?? '';
  const tdee = estimateTdee();
  document.getElementById('tdee-hint').textContent = tdee
    ? `推定維持カロリー: 約${Math.round(tdee)}kcal／日(現在の設定に基づく概算)。減量には維持カロリーよりやや少なめが目安です。`
    : '身長・年齢・性別・体重を設定すると、推定維持カロリーを表示します。';
  document.getElementById('set-api-key').value = store.loadApiKey();
}

document.getElementById('save-api-key').addEventListener('click', () => {
  const key = document.getElementById('set-api-key').value.trim();
  store.saveApiKey(key);
  showToast(key ? 'APIキーを保存しました' : 'APIキーを削除しました');
});

document.getElementById('save-profile').addEventListener('click', () => {
  profile.height = parseFloat(document.getElementById('set-height').value) || null;
  profile.age = parseInt(document.getElementById('set-age').value, 10) || null;
  profile.gender = document.getElementById('set-gender').value || null;
  profile.activityLevel = parseFloat(document.getElementById('set-activity').value);
  profile.targetWeight = parseFloat(document.getElementById('set-target-weight').value) || null;
  profile.targetCalories = parseFloat(document.getElementById('set-target-calories').value) || null;
  persistProfile();
  showToast('プロフィールを保存しました');
  renderSettings();
});

document.getElementById('export-data').addEventListener('click', () => {
  const blob = new Blob([store.exportAllData()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `diet-data-${store.todayStr()}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById('import-file').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      store.importAllData(reader.result);
      profile = store.loadProfile();
      records = store.loadRecords();
      customFoods = store.loadCustomFoods();
      showToast('データを読み込みました');
      renderSettings();
    } catch {
      showToast('読み込みに失敗しました');
    }
  };
  reader.readAsText(file);
  e.target.value = '';
});

document.getElementById('reset-data').addEventListener('click', () => {
  if (!confirm('すべてのデータを削除します。よろしいですか？')) return;
  store.resetAllData();
  profile = store.loadProfile();
  records = store.loadRecords();
  customFoods = store.loadCustomFoods();
  showToast('データを削除しました');
  renderSettings();
});

// ---------- 初期化 ----------
renderHome();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}
