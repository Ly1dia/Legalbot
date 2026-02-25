'use strict';
/* ══════════════════════════════════════════════════
   LegalTimer — Application Logic
   ══════════════════════════════════════════════════ */

// ── Storage Keys ──────────────────────────────────
const K = {
  CLIENTS: 'lt_clients',
  MATTERS: 'lt_matters',
  ENTRIES: 'lt_entries',
  TIMER:   'lt_timer',
};

// ══════════════════════════════════════════════════
// UTILITIES
// ══════════════════════════════════════════════════
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/** Round raw hours to nearest 0.1 (6-minute billing unit) */
function roundTenth(h) {
  return Math.round(h * 10) / 10;
}

function fmtHours(h) {
  return h.toFixed(1) + 'h';
}

function fmtMoney(amount) {
  if (amount == null || amount === 0) return '';
  return '¥' + Number(amount).toLocaleString('zh-CN', { maximumFractionDigits: 0 });
}

function fmtDatetime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtDateLong(ts) {
  return new Date(ts).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
}

function dateKey(ts) {
  const d = new Date(ts);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function todayKey() { return dateKey(Date.now()); }

function toDatetimeLocal(ts) {
  const d = new Date(ts);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function showToast(msg, type = 'success') {
  const t = document.getElementById('toast');
  const m = document.getElementById('toast-msg');
  t.className = `toast ${type}`;
  m.textContent = msg;
  clearTimeout(t._tid);
  t._tid = setTimeout(() => t.classList.add('hidden'), 3200);
}

function el(id) { return document.getElementById(id); }

// ══════════════════════════════════════════════════
// DATA LAYER (localStorage)
// ══════════════════════════════════════════════════
const DB = {
  _get(key) { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; } },
  _set(key, val) { localStorage.setItem(key, JSON.stringify(val)); },

  clients()  { return this._get(K.CLIENTS); },
  matters()  { return this._get(K.MATTERS); },
  entries()  { return this._get(K.ENTRIES); },

  saveClients(v) { this._set(K.CLIENTS, v); },
  saveMatters(v) { this._set(K.MATTERS, v); },
  saveEntries(v) { this._set(K.ENTRIES, v); },

  timerState()     { try { return JSON.parse(localStorage.getItem(K.TIMER)); } catch { return null; } },
  saveTimer(v)     { v ? localStorage.setItem(K.TIMER, JSON.stringify(v)) : localStorage.removeItem(K.TIMER); },

  clientById(id)   { return this.clients().find(c => c.id === id); },
  matterById(id)   { return this.matters().find(m => m.id === id); },
  entryById(id)    { return this.entries().find(e => e.id === id); },

  mattersByClient(cid) { return this.matters().filter(m => m.clientId === cid && !m.archived); },

  addClient(c)  { const a = this.clients(); a.push(c); this.saveClients(a); },
  addMatter(m)  { const a = this.matters(); a.push(m); this.saveMatters(a); },
  addEntry(e)   { const a = this.entries(); a.push(e); this.saveEntries(a); },

  updateClient(id, patch) { const a = this.clients(); const i = a.findIndex(x => x.id === id); if (i>=0) { a[i]={...a[i],...patch}; this.saveClients(a); } },
  updateMatter(id, patch) { const a = this.matters(); const i = a.findIndex(x => x.id === id); if (i>=0) { a[i]={...a[i],...patch}; this.saveMatters(a); } },
  updateEntry(id, patch)  { const a = this.entries(); const i = a.findIndex(x => x.id === id); if (i>=0) { a[i]={...a[i],...patch}; this.saveEntries(a); } },

  deleteEntry(id) { this.saveEntries(this.entries().filter(e => e.id !== id)); },

  todayEntries() { const t = todayKey(); return this.entries().filter(e => dateKey(e.startTime) === t); },

  taskSuggestions(matterId) {
    const src = matterId
      ? this.entries().filter(e => e.matterId === matterId)
      : this.entries();
    const seen = new Set();
    const out = [];
    for (const e of src.slice().reverse()) {
      const d = (e.taskDescription || '').trim();
      if (d && !seen.has(d)) { seen.add(d); out.push(d); }
    }
    return out;
  },
};

// ══════════════════════════════════════════════════
// TIMER STATE
// ══════════════════════════════════════════════════
let timerRunning   = false;
let timerStartTime = null;
let timerClientId  = null;
let timerMatterId  = null;
let timerTask      = '';
let timerInterval  = null;

function toggleTimer() {
  timerRunning ? stopTimer() : startTimer();
}

function startTimer() {
  const cid  = el('timer-client').value;
  const mid  = el('timer-matter').value;
  const task = el('timer-task').value.trim();

  if (!cid)  { showToast('请先选择客户', 'error'); return; }
  if (!mid)  { showToast('请先选择案号', 'error'); return; }

  timerRunning   = true;
  timerStartTime = Date.now();
  timerClientId  = cid;
  timerMatterId  = mid;
  timerTask      = task;

  persistTimer();
  startTick();
  setTimerUI(true);
  showToast('计时开始', 'success');
}

function stopTimer() {
  clearInterval(timerInterval);

  const endTime     = Date.now();
  const rawHours    = (endTime - timerStartTime) / 3_600_000;
  const hours       = roundTenth(rawHours);

  if (hours < 0.1) {
    showToast('时长不足 6 分钟（0.1h），未记录', 'warning');
    resetTimerState();
    return;
  }

  const client  = DB.clientById(timerClientId);
  const rate    = (client && client.hourlyRate) ? client.hourlyRate : 0;

  DB.addEntry({
    id: uid(),
    clientId:        timerClientId,
    matterId:        timerMatterId,
    taskDescription: timerTask,
    startTime:       timerStartTime,
    endTime,
    duration:        hours,
    billableAmount:  rate * hours,
    manualEntry:     false,
    notes:           '',
    createdAt:       Date.now(),
  });

  resetTimerState();
  renderToday();
  showToast(`已记录 ${fmtHours(hours)}`, 'success');
}

function startTick() {
  timerInterval = setInterval(tickTimer, 1000);
}

function tickTimer() {
  const elapsed = Date.now() - timerStartTime;
  const h = Math.floor(elapsed / 3_600_000);
  const m = Math.floor((elapsed % 3_600_000) / 60_000);
  const s = Math.floor((elapsed % 60_000) / 1000);
  const pad = n => String(n).padStart(2, '0');
  el('timer-display').textContent = `${pad(h)}:${pad(m)}:${pad(s)}`;
}

function resetTimerState() {
  clearInterval(timerInterval);
  timerRunning = timerStartTime = timerClientId = timerMatterId = null;
  timerTask = '';
  timerInterval = null;
  DB.saveTimer(null);
  el('timer-display').textContent = '00:00:00';
  setTimerUI(false);
}

function setTimerUI(running) {
  const btn = el('timer-main-btn');
  const disp = el('timer-display');
  const banner = el('timer-running-banner');

  if (running) {
    btn.textContent = '停止计时';
    btn.classList.add('running');
    disp.classList.add('running');
    banner.classList.remove('hidden');
    const client = DB.clientById(timerClientId);
    const matter = DB.matterById(timerMatterId);
    const parts = [
      client ? client.name : '',
      matter ? matter.caseNo : '',
      timerTask || '(未填写描述)',
    ].filter(Boolean);
    el('timer-running-label').textContent = parts.join(' · ');
  } else {
    btn.textContent = '开始计时';
    btn.classList.remove('running');
    disp.classList.remove('running');
    banner.classList.add('hidden');
  }
}

function persistTimer() {
  DB.saveTimer({ running: true, startTime: timerStartTime, clientId: timerClientId, matterId: timerMatterId, task: timerTask });
}

function restoreTimer() {
  const s = DB.timerState();
  if (!s || !s.running) return;
  timerRunning   = true;
  timerStartTime = s.startTime;
  timerClientId  = s.clientId;
  timerMatterId  = s.matterId;
  timerTask      = s.task || '';
  startTick();
  setTimerUI(true);
  // Restore select values after populate
  setTimeout(() => {
    if (timerClientId) {
      el('timer-client').value = timerClientId;
      populateMatters('timer-matter', timerClientId);
      setTimeout(() => {
        if (timerMatterId) el('timer-matter').value = timerMatterId;
        el('timer-task').value = timerTask;
      }, 0);
    }
  }, 0);
}

// ══════════════════════════════════════════════════
// VIEW MANAGEMENT
// ══════════════════════════════════════════════════
function showView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.nav-tab').forEach(b => b.classList.remove('active'));
  el(`view-${name}`).classList.add('active');
  document.querySelector(`.nav-tab[data-view="${name}"]`).classList.add('active');

  if (name === 'reports')  initReportsView();
  if (name === 'settings') initSettingsView();
}

// ══════════════════════════════════════════════════
// POPULATE SELECTS
// ══════════════════════════════════════════════════
const CLIENT_SELECTS = ['timer-client','mr-client','md-client','edit-client','matter-client','filter-client'];

function populateAllClientSelects() {
  const clients = DB.clients().filter(c => !c.archived);
  CLIENT_SELECTS.forEach(sid => {
    const s = el(sid);
    if (!s) return;
    const cur = s.value;
    const isFilter = sid === 'filter-client';
    s.innerHTML = `<option value="">${isFilter ? '所有客户' : '— 选择客户 —'}</option>`;
    clients.forEach(c => {
      const o = document.createElement('option');
      o.value = c.id;
      o.textContent = c.name;
      s.appendChild(o);
    });
    if (cur) s.value = cur;
  });
  // also populate matters-filter-client in settings
  const mfc = el('matters-filter-client');
  if (mfc) {
    const cur = mfc.value;
    mfc.innerHTML = '<option value="">所有客户</option>';
    clients.forEach(c => {
      const o = document.createElement('option');
      o.value = c.id;
      o.textContent = c.name;
      mfc.appendChild(o);
    });
    if (cur) mfc.value = cur;
  }
}

function populateMatters(selectId, clientId, selectedId) {
  const s = el(selectId);
  if (!s) return;
  const matters = clientId ? DB.mattersByClient(clientId) : [];
  s.innerHTML = '<option value="">— 选择案号 —</option>';
  matters.forEach(m => {
    const o = document.createElement('option');
    o.value = m.id;
    o.textContent = m.caseNo + (m.description ? ` — ${m.description}` : '');
    s.appendChild(o);
  });
  if (selectedId) s.value = selectedId;
}

/** Prefix for matter select id: 'timer'→'timer-matter', 'mr'→'mr-matter', etc. */
function onClientChange(prefix) {
  const clientId = el(`${prefix}-client`).value;
  populateMatters(`${prefix}-matter`, clientId);
}

// ══════════════════════════════════════════════════
// AUTOCOMPLETE
// ══════════════════════════════════════════════════
let _acIdx = -1;

function onTaskInput(inputId, matterSelectId, listId) {
  const val = el(inputId).value;
  const mid = el(matterSelectId) ? el(matterSelectId).value : null;
  const all = DB.taskSuggestions(mid || null);
  const lower = val.toLowerCase();
  const matches = val
    ? all.filter(d => d.toLowerCase().includes(lower))
    : all;
  renderAC(listId, matches.slice(0, 10), inputId);
}

function renderAC(listId, items, inputId) {
  const list = el(listId);
  if (!list) return;
  if (!items.length) { list.classList.add('hidden'); return; }
  list.innerHTML = '';
  _acIdx = -1;
  items.forEach(text => {
    const div = document.createElement('div');
    div.className = 'ac-item';
    div.textContent = text;
    div.addEventListener('mousedown', e => {
      e.preventDefault();
      el(inputId).value = text;
      list.classList.add('hidden');
    });
    list.appendChild(div);
  });
  list.classList.remove('hidden');
}

function onTaskKeydown(event, listId, inputId) {
  const list = el(listId);
  if (!list || list.classList.contains('hidden')) return;
  const items = list.querySelectorAll('.ac-item');
  if (!items.length) return;

  if (event.key === 'ArrowDown') {
    event.preventDefault();
    _acIdx = Math.min(_acIdx + 1, items.length - 1);
    highlightAC(list, _acIdx);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    _acIdx = Math.max(_acIdx - 1, -1);
    highlightAC(list, _acIdx);
  } else if (event.key === 'Tab' || event.key === 'Enter') {
    const target = _acIdx >= 0 ? items[_acIdx] : items[0];
    if (target) {
      event.preventDefault();
      el(inputId).value = target.textContent;
      list.classList.add('hidden');
    }
  } else if (event.key === 'Escape') {
    list.classList.add('hidden');
  }
}

function highlightAC(list, idx) {
  list.querySelectorAll('.ac-item').forEach((item, i) => item.classList.toggle('hl', i === idx));
}

let _acHideTimers = {};
function scheduleHideAC(listId) {
  _acHideTimers[listId] = setTimeout(() => {
    const l = el(listId);
    if (l) l.classList.add('hidden');
  }, 180);
}

// ══════════════════════════════════════════════════
// TODAY'S RECORDS
// ══════════════════════════════════════════════════
function renderToday() {
  const entries = DB.todayEntries().slice().sort((a, b) => b.startTime - a.startTime);
  const container = el('today-list');

  let totalH = 0, totalA = 0;
  entries.forEach(e => { totalH += e.duration; totalA += (e.billableAmount || 0); });
  el('today-hours').textContent  = totalH.toFixed(1);
  el('today-amount').textContent = totalA ? fmtMoney(totalA) : '¥0';

  if (!entries.length) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⏰</div>
        <div class="empty-text">今日暂无记录</div>
        <div class="empty-sub">点击「开始计时」或「手动录入」</div>
      </div>`;
    return;
  }

  container.innerHTML = entries.map(e => {
    const client = DB.clientById(e.clientId);
    const matter = DB.matterById(e.matterId);
    const endStr = e.endTime ? fmtDatetime(e.endTime) : '—';
    return `
      <div class="entry-item">
        <div class="entry-left">
          <div class="entry-task">${esc(e.taskDescription || '（未填写描述）')}</div>
          <div class="entry-meta">
            <span class="entry-client">${esc(client ? client.name : '未知客户')}</span>
            <span>·</span>
            <span class="entry-matter">${esc(matter ? matter.caseNo : '未知案号')}</span>
            <span>·</span>
            <span class="entry-time">${fmtDatetime(e.startTime)} → ${endStr}</span>
            ${e.manualEntry ? '<span class="badge-manual">手动</span>' : ''}
          </div>
        </div>
        <div class="entry-right">
          <div>
            <div class="entry-duration">${fmtHours(e.duration)}</div>
            ${e.billableAmount ? `<div class="entry-amount">${fmtMoney(e.billableAmount)}</div>` : ''}
          </div>
          <div class="entry-actions">
            <button class="btn-icon-edit" onclick="openEditEntry('${e.id}')" title="编辑">✏</button>
            <button class="btn-icon-edit btn-icon-del" onclick="confirmDeleteEntry('${e.id}')" title="删除">🗑</button>
          </div>
        </div>
      </div>`;
  }).join('');
}

function esc(str) {
  return String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ══════════════════════════════════════════════════
// MANUAL ENTRY MODAL
// ══════════════════════════════════════════════════
let activeMtab = 'range';

function openManualEntry() {
  populateAllClientSelects();
  const now = new Date();
  el('mr-start').value = toDatetimeLocal(now);
  el('mr-end').value   = toDatetimeLocal(now);
  el('md-date').value  = now.toISOString().slice(0, 10);

  // Pre-fill from current timer selection
  const cid  = el('timer-client').value;
  const mid  = el('timer-matter').value;
  const task = el('timer-task').value;
  if (cid) {
    el('mr-client').value = cid;
    el('md-client').value = cid;
    populateMatters('mr-matter', cid, mid);
    populateMatters('md-matter', cid, mid);
  }
  if (task) { el('mr-task').value = task; el('md-task').value = task; }

  openModal('modal-manual');
}

function switchMtab(tab, btn) {
  activeMtab = tab;
  document.querySelectorAll('.mtab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  document.querySelectorAll('.mpanel').forEach(p => p.classList.add('hidden'));
  el(`mpanel-${tab}`).classList.remove('hidden');
}

function saveManualEntry() {
  if (activeMtab === 'range') {
    const cid   = el('mr-client').value;
    const mid   = el('mr-matter').value;
    const task  = el('mr-task').value.trim();
    const start = el('mr-start').value;
    const end   = el('mr-end').value;
    const notes = el('mr-notes').value;

    if (!cid)   { showToast('请选择客户', 'error'); return; }
    if (!mid)   { showToast('请选择案号', 'error'); return; }
    if (!start || !end) { showToast('请填写开始和结束时间', 'error'); return; }

    const st = new Date(start).getTime();
    const et = new Date(end).getTime();
    if (et <= st) { showToast('结束时间必须晚于开始时间', 'error'); return; }

    const hours = roundTenth((et - st) / 3_600_000);
    if (hours < 0.1) { showToast('时长不足 0.1 小时，请核实', 'error'); return; }

    _saveEntry({ cid, mid, task, startTime: st, endTime: et, hours, notes });
  } else {
    const cid   = el('md-client').value;
    const mid   = el('md-matter').value;
    const task  = el('md-task').value.trim();
    const date  = el('md-date').value;
    const dur   = parseFloat(el('md-duration').value);
    const notes = el('md-notes').value;

    if (!cid)          { showToast('请选择客户', 'error'); return; }
    if (!mid)          { showToast('请选择案号', 'error'); return; }
    if (!date)         { showToast('请选择日期', 'error'); return; }
    if (!dur || dur <= 0) { showToast('请输入有效时长', 'error'); return; }

    const hours = roundTenth(dur);
    const st    = new Date(date + 'T09:00:00').getTime();
    const et    = st + hours * 3_600_000;
    _saveEntry({ cid, mid, task, startTime: st, endTime: et, hours, notes });
  }
}

function _saveEntry({ cid, mid, task, startTime, endTime, hours, notes }) {
  const client = DB.clientById(cid);
  const rate   = (client && client.hourlyRate) ? client.hourlyRate : 0;
  DB.addEntry({
    id: uid(),
    clientId:        cid,
    matterId:        mid,
    taskDescription: task,
    startTime,
    endTime,
    duration:        hours,
    billableAmount:  rate * hours,
    manualEntry:     true,
    notes:           notes || '',
    createdAt:       Date.now(),
  });
  closeModal('modal-manual');
  renderToday();
  showToast(`已录入 ${fmtHours(hours)}`, 'success');
}

// ══════════════════════════════════════════════════
// EDIT ENTRY
// ══════════════════════════════════════════════════
function openEditEntry(entryId) {
  const e = DB.entryById(entryId);
  if (!e) return;
  populateAllClientSelects();
  el('edit-id').value = entryId;
  el('edit-client').value = e.clientId;
  populateMatters('edit-matter', e.clientId, e.matterId);
  el('edit-task').value    = e.taskDescription || '';
  el('edit-start').value   = e.startTime ? toDatetimeLocal(e.startTime) : '';
  el('edit-end').value     = e.endTime   ? toDatetimeLocal(e.endTime)   : '';
  el('edit-duration').value = e.duration;
  el('edit-notes').value   = e.notes || '';
  openModal('modal-edit');
}

function recalcEditDuration() {
  const sv = el('edit-start').value;
  const ev = el('edit-end').value;
  if (!sv || !ev) return;
  const st = new Date(sv).getTime();
  const et = new Date(ev).getTime();
  if (et > st) {
    el('edit-duration').value = roundTenth((et - st) / 3_600_000);
  }
}

function saveEdit() {
  const id   = el('edit-id').value;
  const cid  = el('edit-client').value;
  const mid  = el('edit-matter').value;
  const task = el('edit-task').value.trim();
  const sv   = el('edit-start').value;
  const ev   = el('edit-end').value;
  const dur  = parseFloat(el('edit-duration').value);
  const notes = el('edit-notes').value;

  if (!cid || !mid) { showToast('请选择客户和案号', 'error'); return; }
  if (!dur || dur <= 0) { showToast('请填写有效时长', 'error'); return; }

  const startTime = sv ? new Date(sv).getTime() : null;
  const endTime   = ev ? new Date(ev).getTime() : null;
  const hours     = roundTenth(dur);
  const client    = DB.clientById(cid);
  const rate      = (client && client.hourlyRate) ? client.hourlyRate : 0;

  DB.updateEntry(id, {
    clientId: cid, matterId: mid, taskDescription: task,
    startTime, endTime, duration: hours,
    billableAmount: rate * hours, notes,
  });
  closeModal('modal-edit');
  renderToday();
  // If reports view is active, refresh it
  if (el('view-reports').classList.contains('active')) applyFilters();
  showToast('记录已更新', 'success');
}

function confirmDeleteEntry(entryId) {
  showConfirm('确定要删除这条计时记录吗？', () => {
    DB.deleteEntry(entryId);
    renderToday();
    if (el('view-reports').classList.contains('active')) applyFilters();
    showToast('记录已删除');
  });
}

// ══════════════════════════════════════════════════
// REPORTS VIEW
// ══════════════════════════════════════════════════
function initReportsView() {
  populateAllClientSelects();
  onFilterClientChange();
  // Default: this month
  const now   = new Date();
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  if (!el('filter-start').value) el('filter-start').value = first.toISOString().slice(0, 10);
  if (!el('filter-end').value)   el('filter-end').value   = now.toISOString().slice(0, 10);
  applyFilters();
}

function onFilterClientChange() {
  const cid  = el('filter-client').value;
  const matters = cid ? DB.mattersByClient(cid) : DB.matters().filter(m => !m.archived);
  const ms = el('filter-matter');
  const cur = ms.value;
  ms.innerHTML = '<option value="">所有案号</option>';
  matters.forEach(m => {
    const o = document.createElement('option');
    o.value = m.id;
    o.textContent = m.caseNo + (m.description ? ` — ${m.description}` : '');
    ms.appendChild(o);
  });
  ms.value = matters.find(m => m.id === cur) ? cur : '';
}

function setQuickDate(range) {
  const now = new Date();
  let start, end = now;
  switch (range) {
    case 'today':
      start = now; break;
    case 'week': {
      const day = now.getDay() || 7;
      start = new Date(now); start.setDate(now.getDate() - day + 1); break;
    }
    case 'month':
      start = new Date(now.getFullYear(), now.getMonth(), 1); break;
    case 'lastMonth':
      start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      end   = new Date(now.getFullYear(), now.getMonth(), 0); break;
  }
  el('filter-start').value = start.toISOString().slice(0, 10);
  el('filter-end').value   = end.toISOString().slice(0, 10);
  document.querySelectorAll('.qdate-btn').forEach(b => b.classList.remove('active'));
  const btns = document.querySelectorAll('.qdate-btn');
  btns.forEach(b => { if (b.getAttribute('onclick').includes(`'${range}'`)) b.classList.add('active'); });
  applyFilters();
}

function resetFilters() {
  el('filter-start').value  = '';
  el('filter-end').value    = '';
  el('filter-client').value = '';
  el('filter-matter').value = '';
  onFilterClientChange();
  document.querySelectorAll('.qdate-btn').forEach(b => b.classList.remove('active'));
  applyFilters();
}

function getFilteredEntries() {
  let entries = DB.entries();
  const s  = el('filter-start').value;
  const e  = el('filter-end').value;
  const cid = el('filter-client').value;
  const mid = el('filter-matter').value;
  if (s) entries = entries.filter(x => x.startTime >= new Date(s + 'T00:00:00').getTime());
  if (e) entries = entries.filter(x => x.startTime <= new Date(e + 'T23:59:59').getTime());
  if (cid) entries = entries.filter(x => x.clientId === cid);
  if (mid) entries = entries.filter(x => x.matterId === mid);
  return entries;
}

function applyFilters() {
  const entries = getFilteredEntries();
  renderReports(entries);
}

function renderReports(entries) {
  const totalH = entries.reduce((s, e) => s + e.duration, 0);
  const totalA = entries.reduce((s, e) => s + (e.billableAmount || 0), 0);
  const matters = new Set(entries.map(e => e.matterId));

  el('rpt-hours').textContent   = totalH.toFixed(1);
  el('rpt-amount').textContent  = fmtMoney(totalA) || '¥0';
  el('rpt-matters').textContent = matters.size;
  el('rpt-entries').textContent = entries.length;

  const container = el('report-content');
  if (!entries.length) {
    container.innerHTML = `<div class="empty-state"><div class="empty-icon">📊</div><div class="empty-text">暂无记录</div><div class="empty-sub">请调整筛选条件</div></div>`;
    return;
  }

  // Group: date → matter → task → {duration, amount, count}
  const byDate = {};
  entries.forEach(entry => {
    const dk = dateKey(entry.startTime);
    if (!byDate[dk]) byDate[dk] = {};
    const dm = byDate[dk];
    if (!dm[entry.matterId]) dm[entry.matterId] = {};
    const tk = entry.taskDescription || '（未填写描述）';
    if (!dm[entry.matterId][tk]) dm[entry.matterId][tk] = { duration: 0, amount: 0, count: 0 };
    dm[entry.matterId][tk].duration += entry.duration;
    dm[entry.matterId][tk].amount   += (entry.billableAmount || 0);
    dm[entry.matterId][tk].count++;
  });

  const sortedDates = Object.keys(byDate).sort().reverse();

  let html = '';
  sortedDates.forEach(dk => {
    const dateMissions = byDate[dk];
    const dateTotalH = Object.values(dateMissions).reduce((s, tasks) =>
      s + Object.values(tasks).reduce((ss, t) => ss + t.duration, 0), 0);
    const dateTotalA = Object.values(dateMissions).reduce((s, tasks) =>
      s + Object.values(tasks).reduce((ss, t) => ss + t.amount, 0), 0);

    html += `<div class="rpt-date-group">
      <div class="rpt-date-hd">
        <span>${fmtDateLong(new Date(dk + 'T12:00:00').getTime())}</span>
        <span class="rpt-date-hd-right">${totalH.toFixed(1) !== '0.0' ? '' : ''}${fmtHours(dateTotalH)}${dateTotalA ? ' · ' + fmtMoney(dateTotalA) : ''}</span>
      </div>`;

    Object.keys(dateMissions).forEach(mid => {
      const matter  = DB.matterById(mid);
      const client  = matter ? DB.clientById(matter.clientId) : null;
      const tasks   = dateMissions[mid];
      const mTotalH = Object.values(tasks).reduce((s, t) => s + t.duration, 0);
      const mTotalA = Object.values(tasks).reduce((s, t) => s + t.amount, 0);

      html += `<div class="rpt-matter-group">
        <div class="rpt-matter-hd">
          <div>
            <span class="rpt-matter-name">${esc(matter ? matter.caseNo : '未知案号')}</span>
            ${client ? `<span class="rpt-client-tag">${esc(client.name)}</span>` : ''}
            ${matter && matter.description ? `<span class="rpt-matter-desc">（${esc(matter.description)}）</span>` : ''}
          </div>
          <div class="rpt-matter-totals">
            <span class="rpt-matter-hours">${fmtHours(mTotalH)}</span>
            ${mTotalA ? `<span class="rpt-matter-amount">${fmtMoney(mTotalA)}</span>` : ''}
          </div>
        </div>`;

      Object.entries(tasks).forEach(([taskName, data]) => {
        html += `<div class="rpt-task-row">
          <div class="rpt-task-name">
            ${esc(taskName)}
            ${data.count > 1 ? `<span class="rpt-task-count">${data.count} 次</span>` : ''}
          </div>
          <div class="rpt-task-right">
            <span class="rpt-task-hours">${fmtHours(data.duration)}</span>
            ${data.amount ? `<span class="rpt-task-amount">${fmtMoney(data.amount)}</span>` : ''}
          </div>
        </div>`;
      });

      html += '</div>'; // rpt-matter-group
    });

    html += '</div>'; // rpt-date-group
  });

  container.innerHTML = html;
}

// ══════════════════════════════════════════════════
// EXPORT
// ══════════════════════════════════════════════════
function buildExportRows(entries) {
  return entries.map(e => {
    const client = DB.clientById(e.clientId);
    const matter = DB.matterById(e.matterId);
    return {
      '日期':        dateKey(e.startTime),
      '客户':        client ? client.name : '',
      '案号':        matter ? matter.caseNo : '',
      '案件描述':    matter ? (matter.description || '') : '',
      '任务描述':    e.taskDescription || '',
      '开始时间':    e.startTime ? new Date(e.startTime).toLocaleString('zh-CN') : '',
      '结束时间':    e.endTime   ? new Date(e.endTime).toLocaleString('zh-CN')   : '',
      '时长（h）':   e.duration,
      '费率（元/h）': client ? (client.hourlyRate || 0) : 0,
      '金额（元）':  e.billableAmount || 0,
      '录入方式':    e.manualEntry ? '手动' : '计时器',
      '备注':        e.notes || '',
    };
  });
}

function exportCSV() {
  const entries = getFilteredEntries();
  if (!entries.length) { showToast('没有可导出的数据', 'warning'); return; }
  const rows = buildExportRows(entries);
  const headers = Object.keys(rows[0]);
  const csvRows = rows.map(r => headers.map(h => {
    const v = String(r[h] ?? '');
    return /[,"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  }));
  const csv = '\uFEFF' + [headers, ...csvRows].map(r => r.join(',')).join('\n');
  downloadBlob(csv, `time-records-${todayKey()}.csv`, 'text/csv;charset=utf-8;');
  showToast('CSV 已导出', 'success');
}

function exportExcel() {
  const entries = getFilteredEntries();
  if (!entries.length) { showToast('没有可导出的数据', 'warning'); return; }
  if (typeof XLSX === 'undefined') { showToast('Excel 库加载失败，请刷新重试', 'error'); return; }

  const rows = buildExportRows(entries);
  const ws = XLSX.utils.json_to_sheet(rows);
  // Auto column widths
  const cols = Object.keys(rows[0]).map(key => ({
    wch: Math.max(key.length * 2, ...rows.map(r => String(r[key] ?? '').length)) + 2,
  }));
  ws['!cols'] = cols;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '时间记录');
  XLSX.writeFile(wb, `time-records-${todayKey()}.xlsx`);
  showToast('Excel 已导出', 'success');
}

function downloadBlob(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url  = URL.createObjectURL(blob);
  const a    = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

// ══════════════════════════════════════════════════
// SETTINGS — CLIENTS
// ══════════════════════════════════════════════════
function initSettingsView() {
  populateAllClientSelects();
  renderClients();
  renderMatters();
}

function renderClients() {
  const clients  = DB.clients();
  const container = el('clients-list');
  if (!clients.length) {
    container.innerHTML = '<div class="empty-state"><div class="empty-text">暂无客户</div><div class="empty-sub">点击「新增客户」开始</div></div>';
    return;
  }
  container.innerHTML = clients.map(c => {
    const mCount = DB.mattersByClient(c.id).length;
    return `<div class="entity-item ${c.archived ? 'archived' : ''}">
      <div class="entity-info">
        <div class="entity-name">${esc(c.name)}${c.archived ? '<span class="archived-tag">已归档</span>' : ''}</div>
        <div class="entity-meta">${c.hourlyRate ? `¥${c.hourlyRate}/h · ` : ''}${mCount} 个案号${c.notes ? ' · ' + esc(c.notes) : ''}</div>
      </div>
      <div class="entity-actions">
        <button class="btn btn-sm btn-ghost" onclick="openClientModal('${c.id}')">编辑</button>
        <button class="btn btn-sm ${c.archived ? 'btn-success-outline' : 'btn-warning-outline'}" onclick="toggleArchiveClient('${c.id}')">
          ${c.archived ? '恢复' : '归档'}
        </button>
      </div>
    </div>`;
  }).join('');
}

function openClientModal(id = null) {
  el('client-modal-title').textContent = id ? '编辑客户' : '新增客户';
  el('client-id').value = id || '';
  if (id) {
    const c = DB.clientById(id);
    el('client-name').value  = c ? c.name : '';
    el('client-rate').value  = (c && c.hourlyRate) ? c.hourlyRate : '';
    el('client-notes').value = c ? (c.notes || '') : '';
  } else {
    el('client-name').value = el('client-rate').value = el('client-notes').value = '';
  }
  openModal('modal-client');
}

function saveClient() {
  const id    = el('client-id').value;
  const name  = el('client-name').value.trim();
  const rate  = parseFloat(el('client-rate').value) || 0;
  const notes = el('client-notes').value.trim();

  if (!name) { showToast('请输入客户名称', 'error'); return; }

  if (id) {
    DB.updateClient(id, { name, hourlyRate: rate, notes });
    showToast('客户已更新', 'success');
  } else {
    DB.addClient({ id: uid(), name, hourlyRate: rate, notes, archived: false, createdAt: Date.now() });
    showToast('客户已添加', 'success');
  }
  closeModal('modal-client');
  renderClients();
  populateAllClientSelects();
}

function toggleArchiveClient(id) {
  const c = DB.clientById(id);
  if (!c) return;
  DB.updateClient(id, { archived: !c.archived });
  renderClients();
  populateAllClientSelects();
  showToast(c.archived ? '客户已恢复' : '客户已归档');
}

// ══════════════════════════════════════════════════
// SETTINGS — MATTERS
// ══════════════════════════════════════════════════
function renderMatters() {
  const filterCid = el('matters-filter-client').value;
  let matters = DB.matters();
  if (filterCid) matters = matters.filter(m => m.clientId === filterCid);

  const container = el('matters-list');
  if (!matters.length) {
    container.innerHTML = '<div class="empty-state"><div class="empty-text">暂无案号</div><div class="empty-sub">点击「新增案号」开始</div></div>';
    return;
  }
  container.innerHTML = matters.map(m => {
    const client = DB.clientById(m.clientId);
    return `<div class="entity-item ${m.archived ? 'archived' : ''}">
      <div class="entity-info">
        <div class="entity-name">${esc(m.caseNo)}${m.archived ? '<span class="archived-tag">已归档</span>' : ''}</div>
        <div class="entity-meta">${client ? esc(client.name) : '未知客户'}${m.description ? ' · ' + esc(m.description) : ''}${m.notes ? ' · ' + esc(m.notes) : ''}</div>
      </div>
      <div class="entity-actions">
        <button class="btn btn-sm btn-ghost" onclick="openMatterModal('${m.id}')">编辑</button>
        <button class="btn btn-sm ${m.archived ? 'btn-success-outline' : 'btn-warning-outline'}" onclick="toggleArchiveMatter('${m.id}')">
          ${m.archived ? '恢复' : '归档'}
        </button>
      </div>
    </div>`;
  }).join('');
}

function openMatterModal(id = null) {
  populateAllClientSelects();
  el('matter-modal-title').textContent = id ? '编辑案号' : '新增案号';
  el('matter-id').value = id || '';
  if (id) {
    const m = DB.matterById(id);
    el('matter-client').value = m ? m.clientId : '';
    el('matter-caseno').value = m ? m.caseNo : '';
    el('matter-desc').value   = m ? (m.description || '') : '';
    el('matter-notes').value  = m ? (m.notes || '') : '';
  } else {
    el('matter-client').value = el('matters-filter-client').value || '';
    el('matter-caseno').value = el('matter-desc').value = el('matter-notes').value = '';
  }
  openModal('modal-matter');
}

function saveMatter() {
  const id    = el('matter-id').value;
  const cid   = el('matter-client').value;
  const caseNo = el('matter-caseno').value.trim();
  const desc  = el('matter-desc').value.trim();
  const notes = el('matter-notes').value.trim();

  if (!cid)    { showToast('请选择客户', 'error'); return; }
  if (!caseNo) { showToast('请输入案号', 'error'); return; }

  if (id) {
    DB.updateMatter(id, { clientId: cid, caseNo, description: desc, notes });
    showToast('案号已更新', 'success');
  } else {
    DB.addMatter({ id: uid(), clientId: cid, caseNo, description: desc, notes, archived: false, createdAt: Date.now() });
    showToast('案号已添加', 'success');
  }
  closeModal('modal-matter');
  renderMatters();
}

function toggleArchiveMatter(id) {
  const m = DB.matterById(id);
  if (!m) return;
  DB.updateMatter(id, { archived: !m.archived });
  renderMatters();
  showToast(m.archived ? '案号已恢复' : '案号已归档');
}

// ══════════════════════════════════════════════════
// SETTINGS TABS
// ══════════════════════════════════════════════════
function showStab(name, btn) {
  document.querySelectorAll('.stab').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.stab-panel').forEach(p => p.classList.remove('active'));
  btn.classList.add('active');
  el(`stab-${name}`).classList.add('active');
}

// ══════════════════════════════════════════════════
// MODAL MANAGEMENT
// ══════════════════════════════════════════════════
function openModal(id) {
  el(id).classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}
function closeModal(id) {
  el(id).classList.add('hidden');
  document.body.style.overflow = '';
}
function backdropClose(event, id) {
  if (event.target === el(id)) closeModal(id);
}

let _confirmCb = null;
function showConfirm(msg, cb) {
  el('confirm-msg').textContent = msg;
  _confirmCb = cb;
  openModal('modal-confirm');
}
el('confirm-ok').addEventListener('click', () => {
  if (_confirmCb) { _confirmCb(); _confirmCb = null; }
  closeModal('modal-confirm');
});

// ══════════════════════════════════════════════════
// INIT
// ══════════════════════════════════════════════════
function init() {
  populateAllClientSelects();
  restoreTimer();
  renderToday();

  // Global key listener
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach(m => closeModal(m.id));
    }
  });

  // Close autocomplete when clicking outside
  document.addEventListener('click', e => {
    if (!e.target.closest('.ac-wrap')) {
      document.querySelectorAll('.ac-list').forEach(l => l.classList.add('hidden'));
    }
  });
}

window.addEventListener('DOMContentLoaded', init);
