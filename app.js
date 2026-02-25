'use strict';
/* ══════════════════════════════════════════════════
   LegalTimer — Application Logic
   ══════════════════════════════════════════════════ */

// ── Storage Keys ──────────────────────────────────
const K = { CLIENTS: 'lt_clients', MATTERS: 'lt_matters', ENTRIES: 'lt_entries', TIMER: 'lt_timer' };

// ══════════════════════════════════════════════════
// UTILITIES
// ══════════════════════════════════════════════════
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function roundTenth(h) { return Math.round(h * 10) / 10; }
function fmtHours(h) { return h.toFixed(1) + 'h'; }
function fmtMoney(amount) {
  if (!amount) return '';
  return '¥' + Number(amount).toLocaleString('zh-CN', { maximumFractionDigits: 0 });
}
function fmtDatetime(ts) {
  if (!ts) return '';
  const d = new Date(ts), p = n => String(n).padStart(2,'0');
  return `${p(d.getMonth()+1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function fmtDateLong(ts) {
  return new Date(ts).toLocaleDateString('zh-CN', { year:'numeric', month:'long', day:'numeric', weekday:'short' });
}
function dateKey(ts) {
  const d = new Date(ts), p = n => String(n).padStart(2,'0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;
}
function todayKey() { return dateKey(Date.now()); }
function toDatetimeLocal(d) {
  const p = n => String(n).padStart(2,'0');
  const dt = d instanceof Date ? d : new Date(d);
  return `${dt.getFullYear()}-${p(dt.getMonth()+1)}-${p(dt.getDate())}T${p(dt.getHours())}:${p(dt.getMinutes())}`;
}
function esc(s) {
  return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function el(id) { return document.getElementById(id); }

function showToast(msg, type = 'success') {
  const t = el('toast'), m = el('toast-msg');
  t.className = `toast ${type}`;
  m.textContent = msg;
  clearTimeout(t._tid);
  t._tid = setTimeout(() => t.classList.add('hidden'), 3200);
}

// ══════════════════════════════════════════════════
// DATA LAYER
// ══════════════════════════════════════════════════
const DB = {
  _get(k) { try { return JSON.parse(localStorage.getItem(k)||'[]'); } catch { return []; } },
  _set(k,v) { localStorage.setItem(k, JSON.stringify(v)); },

  clients()  { return this._get(K.CLIENTS); },
  matters()  { return this._get(K.MATTERS); },
  entries()  { return this._get(K.ENTRIES); },
  saveClients(v) { this._set(K.CLIENTS, v); },
  saveMatters(v) { this._set(K.MATTERS, v); },
  saveEntries(v) { this._set(K.ENTRIES, v); },

  timerState()  { try { return JSON.parse(localStorage.getItem(K.TIMER)); } catch { return null; } },
  saveTimer(v)  { v ? localStorage.setItem(K.TIMER,JSON.stringify(v)) : localStorage.removeItem(K.TIMER); },

  clientById(id)  { return this.clients().find(c => c.id===id); },
  matterById(id)  { return this.matters().find(m => m.id===id); },
  entryById(id)   { return this.entries().find(e => e.id===id); },

  mattersByClient(cid) { return this.matters().filter(m => m.clientId===cid && !m.archived); },

  addClient(c)  { const a=this.clients(); a.push(c); this.saveClients(a); },
  addMatter(m)  { const a=this.matters(); a.push(m); this.saveMatters(a); },
  addEntry(e)   { const a=this.entries(); a.push(e); this.saveEntries(a); },

  updateClient(id,p) { const a=this.clients(),i=a.findIndex(x=>x.id===id); if(i>=0){a[i]={...a[i],...p};this.saveClients(a);} },
  updateMatter(id,p) { const a=this.matters(),i=a.findIndex(x=>x.id===id); if(i>=0){a[i]={...a[i],...p};this.saveMatters(a);} },
  updateEntry(id,p)  { const a=this.entries(),i=a.findIndex(x=>x.id===id); if(i>=0){a[i]={...a[i],...p};this.saveEntries(a);} },
  deleteEntry(id) { this.saveEntries(this.entries().filter(e=>e.id!==id)); },

  todayEntries() { const t=todayKey(); return this.entries().filter(e=>dateKey(e.startTime)===t); },

  taskSuggestions(matterId) {
    const src = matterId ? this.entries().filter(e=>e.matterId===matterId) : this.entries();
    const seen=new Set(), out=[];
    for (const e of src.slice().reverse()) {
      const d=(e.taskDescription||'').trim();
      if(d && !seen.has(d)){seen.add(d);out.push(d);}
    }
    return out;
  },
};

// ══════════════════════════════════════════════════
// COMBOBOX COMPONENT
// ══════════════════════════════════════════════════
// Each combo: type 'client' or 'matter', optional pairMatter/pairClient to link them
const COMBO_CFG = {
  'combo-tc':  { type:'client', pairMatter:'combo-tm'  },
  'combo-tm':  { type:'matter', pairClient:'combo-tc'  },
  'combo-mrc': { type:'client', pairMatter:'combo-mrm' },
  'combo-mrm': { type:'matter', pairClient:'combo-mrc' },
  'combo-mdc': { type:'client', pairMatter:'combo-mdm' },
  'combo-mdm': { type:'matter', pairClient:'combo-mdc' },
  'combo-ec':  { type:'client', pairMatter:'combo-em'  },
  'combo-em':  { type:'matter', pairClient:'combo-ec'  },
  'combo-mc':  { type:'client' },  // in matter creation modal
};

/** Get entity ID stored in combo */
function cval(id) {
  const w = el(id);
  return w ? (w.querySelector('.combo-hid').value || '') : '';
}

/** Get display text of combo's current selection */
function _entityLabel(type, entityId) {
  if (!entityId) return '';
  if (type === 'client') {
    const c = DB.clientById(entityId);
    return c ? c.name : '';
  } else {
    const m = DB.matterById(entityId);
    return m ? (m.caseNo + (m.description ? ` — ${m.description}` : '')) : '';
  }
}

/** Set combo value (entityId) and update display text */
function cset(id, entityId) {
  const w = el(id);
  if (!w) return;
  const cfg = COMBO_CFG[id];
  const label = cfg ? _entityLabel(cfg.type, entityId) : '';
  w.querySelector('.combo-txt').value = label;
  w.querySelector('.combo-hid').value = entityId || '';
}

/** Clear a combo */
function cclear(id) { cset(id, ''); }

/** Refresh the dropdown for a combo based on current text input */
function crefresh(id) {
  const w = el(id);
  if (!w) return;
  const cfg = COMBO_CFG[id];
  if (!cfg) return;
  const q   = (w.querySelector('.combo-txt').value || '').toLowerCase().trim();
  const dd  = w.querySelector('.combo-dd');
  const selId = w.querySelector('.combo-hid').value;

  // Build items list
  let items = [];
  if (cfg.type === 'client') {
    items = DB.clients().filter(c => !c.archived).map(c => ({
      id: c.id,
      lbl: c.name,
      sub: c.hourlyRate ? `¥${c.hourlyRate}/h` : '',
    }));
  } else {
    const clientId = cfg.pairClient ? cval(cfg.pairClient) : '';
    let matters = DB.matters().filter(m => !m.archived);
    if (clientId) matters = matters.filter(m => m.clientId === clientId);
    items = matters.map(m => ({
      id: m.id,
      lbl: m.caseNo,
      sub: m.description || '',
    }));
  }

  const filtered = q
    ? items.filter(it => it.lbl.toLowerCase().includes(q) || it.sub.toLowerCase().includes(q))
    : items;

  const exactMatch = items.find(it => it.lbl.toLowerCase() === q);
  const typeName = cfg.type === 'client' ? '客户' : '案号';

  let html = '';
  filtered.forEach(item => {
    const isSel = item.id === selId;
    html += `<div class="combo-item${isSel?' combo-item-sel':''}" data-id="${esc(item.id)}">
      <span class="combo-item-lbl">${esc(item.lbl)}</span>
      ${item.sub ? `<span class="combo-item-sub">${esc(item.sub)}</span>` : ''}
    </div>`;
  });

  if (q && !exactMatch) {
    html += `<div class="combo-item combo-create" data-create="${esc(q)}">
      <span class="combo-create-icon">＋</span>
      <span class="combo-item-lbl">新建${typeName}「${esc(q)}」</span>
    </div>`;
  }

  if (!html) {
    html = `<div class="combo-empty">输入名称可新建${typeName}</div>`;
  }

  dd.innerHTML = html;

  // Bind item clicks
  dd.querySelectorAll('.combo-item:not(.combo-create)').forEach(item => {
    item.addEventListener('mousedown', e => {
      e.preventDefault();
      _cselect(id, item.dataset.id);
    });
  });
  const createItem = dd.querySelector('.combo-create');
  if (createItem) {
    createItem.addEventListener('mousedown', e => {
      e.preventDefault();
      _ccreate(id, w.querySelector('.combo-txt').value.trim());
    });
  }

  dd.classList.remove('hidden');
}

/** Select an entity from the combo list */
function _cselect(id, entityId) {
  cset(id, entityId);
  const w = el(id);
  if (w) w.querySelector('.combo-dd').classList.add('hidden');
  // If client changed, reset linked matter
  const cfg = COMBO_CFG[id];
  if (cfg && cfg.pairMatter) {
    cclear(cfg.pairMatter);
  }
}

/** Create a new entity inline and select it */
function _ccreate(id, name) {
  if (!name) return;
  const cfg = COMBO_CFG[id];
  const newId = uid();
  if (cfg.type === 'client') {
    DB.addClient({ id: newId, name, hourlyRate: 0, notes: '', archived: false, createdAt: Date.now() });
    showToast(`已新建客户「${name}」`, 'success');
    _refreshClientSelects();
    if (el('view-settings').classList.contains('active')) renderClients();
  } else {
    const clientId = cfg.pairClient ? cval(cfg.pairClient) : '';
    DB.addMatter({ id: newId, clientId: clientId||'', caseNo: name, description:'', notes:'', archived: false, createdAt: Date.now() });
    showToast(`已新建案号「${name}」`, 'success');
    if (el('view-settings').classList.contains('active')) renderMatters();
  }
  _cselect(id, newId);
}

/** Combo keyboard navigation */
function _ckeydown(e, id) {
  const w = el(id);
  if (!w) return;
  const dd = w.querySelector('.combo-dd');
  const hidden = dd.classList.contains('hidden');

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (hidden) { crefresh(id); return; }
    _cMoveHL(dd, 1);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (!hidden) _cMoveHL(dd, -1);
  } else if ((e.key === 'Tab' || e.key === 'Enter') && !hidden) {
    const hl = dd.querySelector('.combo-item.hl');
    if (hl) {
      e.preventDefault();
      if (hl.dataset.id)     _cselect(id, hl.dataset.id);
      else if (hl.dataset.create) _ccreate(id, hl.dataset.create);
    }
  } else if (e.key === 'Escape') {
    dd.classList.add('hidden');
  }
}

function _cMoveHL(dd, dir) {
  const items = Array.from(dd.querySelectorAll('.combo-item'));
  const curIdx = items.findIndex(it => it.classList.contains('hl'));
  const nextIdx = Math.max(0, Math.min(items.length-1, curIdx+dir));
  items.forEach((it,i) => it.classList.toggle('hl', i===nextIdx));
  items[nextIdx]?.scrollIntoView({ block:'nearest' });
}

/** Initialize all combo event listeners */
function initCombos() {
  Object.keys(COMBO_CFG).forEach(id => {
    const w = el(id);
    if (!w) return;
    const txt     = w.querySelector('.combo-txt');
    const hid     = w.querySelector('.combo-hid');
    const dd      = w.querySelector('.combo-dd');
    const chevron = w.querySelector('.combo-chevron');

    txt.addEventListener('focus', () => crefresh(id));
    txt.addEventListener('input', () => {
      hid.value = ''; // clear selection when user types
      crefresh(id);
    });
    txt.addEventListener('blur', () => {
      setTimeout(() => {
        dd.classList.add('hidden');
        // Restore label of currently-selected entity (if any)
        const selId = hid.value;
        if (selId) {
          cset(id, selId); // re-render label
        } else {
          txt.value = ''; // nothing selected → clear
        }
      }, 160);
    });
    txt.addEventListener('keydown', e => _ckeydown(e, id));

    if (chevron) {
      chevron.addEventListener('mousedown', e => {
        e.preventDefault();
        if (dd.classList.contains('hidden')) { txt.focus(); crefresh(id); }
        else dd.classList.add('hidden');
      });
    }
  });
}

// ══════════════════════════════════════════════════
// REMAINING SELECT HELPERS (filter-client, matters-filter-client)
// ══════════════════════════════════════════════════
function _refreshClientSelects() {
  const clients = DB.clients().filter(c => !c.archived);
  ['filter-client', 'matters-filter-client'].forEach(sid => {
    const s = el(sid);
    if (!s) return;
    const cur = s.value;
    s.innerHTML = `<option value="">${sid==='filter-client'?'所有客户':'所有客户'}</option>`;
    clients.forEach(c => { const o=new Option(c.name,c.id); s.appendChild(o); });
    if (clients.find(c=>c.id===cur)) s.value = cur;
  });
}

function onFilterClientChange() {
  const cid = el('filter-client').value;
  const matters = cid ? DB.mattersByClient(cid) : DB.matters().filter(m=>!m.archived);
  const ms = el('filter-matter');
  const cur = ms.value;
  ms.innerHTML = '<option value="">所有案号</option>';
  matters.forEach(m => {
    const o = new Option(m.caseNo+(m.description?` — ${m.description}`:''), m.id);
    ms.appendChild(o);
  });
  if (matters.find(m=>m.id===cur)) ms.value = cur;
}

// ══════════════════════════════════════════════════
// TIMER STATE
// ══════════════════════════════════════════════════
let timerRunning=false, timerStartTime=null, timerClientId=null, timerMatterId=null, timerTask='', timerInterval=null;

function toggleTimer() { timerRunning ? stopTimer() : startTimer(); }

function startTimer() {
  const cid  = cval('combo-tc');
  const mid  = cval('combo-tm');
  const task = el('timer-task').value.trim();

  if (!cid && !mid && !task) { showToast('请填写客户、案号或任务描述', 'error'); return; }

  timerRunning=true; timerStartTime=Date.now();
  timerClientId=cid; timerMatterId=mid; timerTask=task;
  _persistTimer(); _startTick(); setTimerUI(true);
  showToast('计时开始', 'success');
}

function stopTimer() {
  clearInterval(timerInterval);
  const endTime  = Date.now();
  const hours    = roundTenth((endTime - timerStartTime) / 3_600_000);

  if (hours < 0.1) { showToast('时长不足 6 分钟，未记录', 'warning'); resetTimerState(); return; }

  const client  = DB.clientById(timerClientId);
  const rate    = (client && client.hourlyRate) ? client.hourlyRate : 0;
  DB.addEntry({
    id:uid(), clientId:timerClientId, matterId:timerMatterId,
    taskDescription:timerTask, startTime:timerStartTime, endTime,
    duration:hours, billableAmount:rate*hours, manualEntry:false, notes:'', createdAt:Date.now(),
  });
  resetTimerState(); renderToday(); _refreshCalIfVisible();
  showToast(`已记录 ${fmtHours(hours)}`, 'success');
}

function _startTick() {
  timerInterval = setInterval(() => {
    const e=Date.now()-timerStartTime, h=Math.floor(e/3_600_000);
    const m=Math.floor((e%3_600_000)/60_000), s=Math.floor((e%60_000)/1000);
    const p=n=>String(n).padStart(2,'0');
    el('timer-display').textContent=`${p(h)}:${p(m)}:${p(s)}`;
  }, 1000);
}

function resetTimerState() {
  clearInterval(timerInterval);
  timerRunning=timerStartTime=timerClientId=timerMatterId=null;
  timerTask=''; timerInterval=null;
  DB.saveTimer(null);
  el('timer-display').textContent='00:00:00';
  setTimerUI(false);
}

function setTimerUI(running) {
  const btn=el('timer-main-btn'), disp=el('timer-display'), banner=el('timer-running-banner');
  if (running) {
    btn.textContent='停止计时'; btn.classList.add('running'); disp.classList.add('running');
    banner.classList.remove('hidden');
    const c=DB.clientById(timerClientId), m=DB.matterById(timerMatterId);
    el('timer-running-label').textContent=[c?c.name:'',m?m.caseNo:'',timerTask||'(未填描述)'].filter(Boolean).join(' · ');
  } else {
    btn.textContent='开始计时'; btn.classList.remove('running'); disp.classList.remove('running');
    banner.classList.add('hidden');
  }
}

function _persistTimer() {
  DB.saveTimer({running:true,startTime:timerStartTime,clientId:timerClientId,matterId:timerMatterId,task:timerTask});
}

function restoreTimer() {
  const s = DB.timerState();
  if (!s || !s.running) return;
  timerRunning=true; timerStartTime=s.startTime; timerClientId=s.clientId;
  timerMatterId=s.matterId; timerTask=s.task||'';
  _startTick(); setTimerUI(true);
  setTimeout(() => {
    if (timerClientId) cset('combo-tc', timerClientId);
    if (timerMatterId) cset('combo-tm', timerMatterId);
    el('timer-task').value = timerTask;
  }, 0);
}

// ══════════════════════════════════════════════════
// VIEW MANAGEMENT
// ══════════════════════════════════════════════════
let calViewReady = false;

function showView(name) {
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
  document.querySelectorAll('.nav-tab').forEach(b=>b.classList.remove('active'));
  el(`view-${name}`).classList.add('active');
  document.querySelector(`.nav-tab[data-view="${name}"]`).classList.add('active');
  if (name==='reports')  initReportsView();
  if (name==='settings') initSettingsView();
  if (name==='calendar') {
    if (!calViewReady) { calBuildGrid(); calViewReady=true; }
    renderCalendar();
    calScrollToNow();
  }
}

// ══════════════════════════════════════════════════
// TODAY'S RECORDS
// ══════════════════════════════════════════════════
function renderToday() {
  const entries = DB.todayEntries().slice().sort((a,b)=>b.startTime-a.startTime);
  const container = el('today-list');
  let totalH=0, totalA=0;
  entries.forEach(e=>{totalH+=e.duration; totalA+=(e.billableAmount||0);});
  el('today-hours').textContent=totalH.toFixed(1);
  el('today-amount').textContent=totalA ? fmtMoney(totalA) : '¥0';

  if (!entries.length) {
    container.innerHTML=`<div class="empty-state"><div class="empty-icon">⏰</div><div class="empty-text">今日暂无记录</div><div class="empty-sub">点击「开始计时」或「手动录入」</div></div>`;
    return;
  }
  container.innerHTML = entries.map(e => {
    const client=DB.clientById(e.clientId), matter=DB.matterById(e.matterId);
    return `<div class="entry-item">
      <div class="entry-left">
        <div class="entry-task">${esc(e.taskDescription||'（未填写描述）')}</div>
        <div class="entry-meta">
          ${client?`<span class="entry-client">${esc(client.name)}</span><span>·</span>`:''}
          ${matter?`<span class="entry-matter">${esc(matter.caseNo)}</span><span>·</span>`:''}
          <span>${fmtDatetime(e.startTime)} → ${e.endTime?fmtDatetime(e.endTime):'—'}</span>
          ${e.manualEntry?'<span class="badge-manual">手动</span>':''}
        </div>
      </div>
      <div class="entry-right">
        <div>
          <div class="entry-duration">${fmtHours(e.duration)}</div>
          ${e.billableAmount?`<div class="entry-amount">${fmtMoney(e.billableAmount)}</div>`:''}
        </div>
        <div class="entry-actions">
          <button class="btn-icon-edit" onclick="openEditEntry('${e.id}')" title="编辑">✏</button>
          <button class="btn-icon-edit btn-icon-del" onclick="confirmDeleteEntry('${e.id}')" title="删除">🗑</button>
        </div>
      </div>
    </div>`;
  }).join('');
}

// ══════════════════════════════════════════════════
// TASK AUTOCOMPLETE (task description inputs)
// ══════════════════════════════════════════════════
let _acIdx = -1;

function onTimerTaskInput(input) { _acRefresh(input.value, cval('combo-tm'), 'ac-timer', 'timer-task'); }
function onMrTaskInput(input)    { _acRefresh(input.value, cval('combo-mrm'), 'ac-mr', 'mr-task'); }
function onMdTaskInput(input)    { _acRefresh(input.value, cval('combo-mdm'), 'ac-md', 'md-task'); }

function _acRefresh(val, matterId, listId, inputId) {
  const all = DB.taskSuggestions(matterId||null);
  const lower = val.toLowerCase();
  const matches = val ? all.filter(d=>d.toLowerCase().includes(lower)) : all;
  _acRender(listId, matches.slice(0,10), inputId);
}

function _acRender(listId, items, inputId) {
  const list = el(listId);
  if (!list) return;
  if (!items.length) { list.classList.add('hidden'); return; }
  _acIdx = -1;
  list.innerHTML = '';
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
  if (!list||list.classList.contains('hidden')) return;
  const items = list.querySelectorAll('.ac-item');
  if (!items.length) return;

  if (event.key==='ArrowDown') {
    event.preventDefault();
    _acIdx = Math.min(_acIdx+1, items.length-1);
    items.forEach((it,i)=>it.classList.toggle('hl',i===_acIdx));
  } else if (event.key==='ArrowUp') {
    event.preventDefault();
    _acIdx = Math.max(_acIdx-1,-1);
    items.forEach((it,i)=>it.classList.toggle('hl',i===_acIdx));
  } else if (event.key==='Tab'||event.key==='Enter') {
    const target = _acIdx>=0 ? items[_acIdx] : items[0];
    if (target) { event.preventDefault(); el(inputId).value=target.textContent; list.classList.add('hidden'); }
  } else if (event.key==='Escape') {
    list.classList.add('hidden');
  }
}

let _acHideTimers = {};
function scheduleHideAC(listId) {
  _acHideTimers[listId] = setTimeout(() => { const l=el(listId); if(l) l.classList.add('hidden'); }, 180);
}

// ══════════════════════════════════════════════════
// MANUAL ENTRY MODAL
// ══════════════════════════════════════════════════
let activeMtab = 'range';

function openManualEntry() {
  const now = new Date();
  el('mr-start').value = toDatetimeLocal(now);
  el('mr-end').value   = toDatetimeLocal(now);
  el('md-date').value  = now.toISOString().slice(0,10);

  // Pre-fill combos from timer selection
  const cid=cval('combo-tc'), mid=cval('combo-tm'), task=el('timer-task').value;
  if (cid) { cset('combo-mrc',cid); cset('combo-mdc',cid); }
  if (mid) { cset('combo-mrm',mid); cset('combo-mdm',mid); }
  if (task) { el('mr-task').value=task; el('md-task').value=task; }

  // Reset to range tab
  activeMtab='range';
  document.querySelectorAll('.mtab').forEach((b,i)=>b.classList.toggle('active',i===0));
  el('mpanel-range').classList.remove('hidden');
  el('mpanel-dur').classList.add('hidden');

  openModal('modal-manual');
}

function openManualEntryWithTimes(startDate, endDate) {
  openManualEntry();
  el('mr-start').value = toDatetimeLocal(startDate);
  el('mr-end').value   = toDatetimeLocal(endDate);
}

function switchMtab(tab, btn) {
  activeMtab = tab;
  document.querySelectorAll('.mtab').forEach(b=>b.classList.remove('active'));
  btn.classList.add('active');
  document.querySelectorAll('.mpanel').forEach(p=>p.classList.add('hidden'));
  el(`mpanel-${tab}`).classList.remove('hidden');
}

function saveManualEntry() {
  let cid, mid, task, startTime, endTime, hours, notes;

  if (activeMtab==='range') {
    cid   = cval('combo-mrc');
    mid   = cval('combo-mrm');
    task  = el('mr-task').value.trim();
    const sv=el('mr-start').value, ev=el('mr-end').value;
    notes = el('mr-notes').value;
    if (!sv||!ev) { showToast('请填写开始和结束时间','error'); return; }
    const st=new Date(sv).getTime(), et=new Date(ev).getTime();
    if (et<=st) { showToast('结束时间必须晚于开始时间','error'); return; }
    hours=roundTenth((et-st)/3_600_000); startTime=st; endTime=et;
    if (hours<0.1) { showToast('时长不足 0.1 小时','error'); return; }
  } else {
    cid   = cval('combo-mdc');
    mid   = cval('combo-mdm');
    task  = el('md-task').value.trim();
    const dv=el('md-date').value, dur=parseFloat(el('md-duration').value);
    notes = el('md-notes').value;
    if (!dv)        { showToast('请选择日期','error'); return; }
    if (!dur||dur<=0) { showToast('请输入有效时长','error'); return; }
    hours=roundTenth(dur);
    startTime=new Date(dv+'T09:00:00').getTime();
    endTime=startTime+hours*3_600_000;
  }

  const client=DB.clientById(cid), rate=(client&&client.hourlyRate)?client.hourlyRate:0;
  DB.addEntry({ id:uid(), clientId:cid||'', matterId:mid||'', taskDescription:task,
    startTime, endTime, duration:hours, billableAmount:rate*hours, manualEntry:true, notes:notes||'', createdAt:Date.now() });
  closeModal('modal-manual');
  renderToday(); _refreshCalIfVisible();
  showToast(`已录入 ${fmtHours(hours)}`,'success');
}

// ══════════════════════════════════════════════════
// EDIT ENTRY
// ══════════════════════════════════════════════════
function openEditEntry(entryId) {
  const e = DB.entryById(entryId);
  if (!e) return;
  el('edit-id').value  = entryId;
  cset('combo-ec', e.clientId||'');
  cset('combo-em', e.matterId||'');
  el('edit-task').value     = e.taskDescription||'';
  el('edit-start').value    = e.startTime ? toDatetimeLocal(e.startTime) : '';
  el('edit-end').value      = e.endTime   ? toDatetimeLocal(e.endTime)   : '';
  el('edit-duration').value = e.duration;
  el('edit-notes').value    = e.notes||'';
  openModal('modal-edit');
}

function recalcEditDuration() {
  const sv=el('edit-start').value, ev=el('edit-end').value;
  if (!sv||!ev) return;
  const st=new Date(sv).getTime(), et=new Date(ev).getTime();
  if (et>st) el('edit-duration').value = roundTenth((et-st)/3_600_000);
}

function saveEdit() {
  const id   = el('edit-id').value;
  const cid  = cval('combo-ec');
  const mid  = cval('combo-em');
  const task = el('edit-task').value.trim();
  const sv   = el('edit-start').value;
  const ev   = el('edit-end').value;
  const dur  = parseFloat(el('edit-duration').value);
  const notes = el('edit-notes').value;
  if (!dur||dur<=0) { showToast('请填写有效时长','error'); return; }
  const startTime = sv ? new Date(sv).getTime() : null;
  const endTime   = ev ? new Date(ev).getTime() : null;
  const hours = roundTenth(dur);
  const client = DB.clientById(cid), rate=(client&&client.hourlyRate)?client.hourlyRate:0;
  DB.updateEntry(id,{ clientId:cid||'', matterId:mid||'', taskDescription:task, startTime, endTime, duration:hours, billableAmount:rate*hours, notes });
  closeModal('modal-edit');
  renderToday(); _refreshCalIfVisible();
  if (el('view-reports').classList.contains('active')) applyFilters();
  showToast('记录已更新','success');
}

function confirmDeleteEntry(entryId) {
  showConfirm('确定要删除这条计时记录吗？', () => {
    DB.deleteEntry(entryId);
    renderToday(); _refreshCalIfVisible();
    if (el('view-reports').classList.contains('active')) applyFilters();
    showToast('记录已删除');
  });
}

// ══════════════════════════════════════════════════
// REPORTS VIEW
// ══════════════════════════════════════════════════
function initReportsView() {
  _refreshClientSelects();
  onFilterClientChange();
  const now=new Date(), first=new Date(now.getFullYear(),now.getMonth(),1);
  if (!el('filter-start').value) el('filter-start').value=first.toISOString().slice(0,10);
  if (!el('filter-end').value)   el('filter-end').value=now.toISOString().slice(0,10);
  applyFilters();
}

function setQuickDate(range) {
  const now=new Date(); let start, end=now;
  switch(range) {
    case 'today': start=now; break;
    case 'week': { const day=now.getDay()||7; start=new Date(now); start.setDate(now.getDate()-day+1); break; }
    case 'month': start=new Date(now.getFullYear(),now.getMonth(),1); break;
    case 'lastMonth': start=new Date(now.getFullYear(),now.getMonth()-1,1); end=new Date(now.getFullYear(),now.getMonth(),0); break;
  }
  el('filter-start').value=start.toISOString().slice(0,10);
  el('filter-end').value=end.toISOString().slice(0,10);
  document.querySelectorAll('.qdate-btn').forEach(b=>b.classList.remove('active'));
  document.querySelectorAll('.qdate-btn').forEach(b=>{ if(b.getAttribute('onclick').includes(`'${range}'`)) b.classList.add('active'); });
  applyFilters();
}

function resetFilters() {
  el('filter-start').value=el('filter-end').value=el('filter-client').value=el('filter-matter').value='';
  onFilterClientChange();
  document.querySelectorAll('.qdate-btn').forEach(b=>b.classList.remove('active'));
  applyFilters();
}

function getFilteredEntries() {
  let entries = DB.entries();
  const s=el('filter-start').value, e=el('filter-end').value;
  const cid=el('filter-client').value, mid=el('filter-matter').value;
  if (s) entries=entries.filter(x=>x.startTime>=new Date(s+'T00:00:00').getTime());
  if (e) entries=entries.filter(x=>x.startTime<=new Date(e+'T23:59:59').getTime());
  if (cid) entries=entries.filter(x=>x.clientId===cid);
  if (mid) entries=entries.filter(x=>x.matterId===mid);
  return entries;
}

function applyFilters() { renderReports(getFilteredEntries()); }

function renderReports(entries) {
  const totalH=entries.reduce((s,e)=>s+e.duration,0);
  const totalA=entries.reduce((s,e)=>s+(e.billableAmount||0),0);
  const matters=new Set(entries.map(e=>e.matterId));
  el('rpt-hours').textContent=totalH.toFixed(1);
  el('rpt-amount').textContent=fmtMoney(totalA)||'¥0';
  el('rpt-matters').textContent=matters.size;
  el('rpt-entries').textContent=entries.length;

  const container=el('report-content');
  if (!entries.length) {
    container.innerHTML=`<div class="empty-state"><div class="empty-icon">📊</div><div class="empty-text">暂无记录</div><div class="empty-sub">请调整筛选条件</div></div>`;
    return;
  }

  // Group: date → matter → task
  const byDate={};
  entries.forEach(entry=>{
    const dk=dateKey(entry.startTime);
    if (!byDate[dk]) byDate[dk]={};
    if (!byDate[dk][entry.matterId]) byDate[dk][entry.matterId]={};
    const tk=entry.taskDescription||'（未填写描述）';
    if (!byDate[dk][entry.matterId][tk]) byDate[dk][entry.matterId][tk]={duration:0,amount:0,count:0};
    byDate[dk][entry.matterId][tk].duration+=entry.duration;
    byDate[dk][entry.matterId][tk].amount+=(entry.billableAmount||0);
    byDate[dk][entry.matterId][tk].count++;
  });

  let html='';
  Object.keys(byDate).sort().reverse().forEach(dk=>{
    const dm=byDate[dk];
    const datH=Object.values(dm).reduce((s,tasks)=>s+Object.values(tasks).reduce((ss,t)=>ss+t.duration,0),0);
    const datA=Object.values(dm).reduce((s,tasks)=>s+Object.values(tasks).reduce((ss,t)=>ss+t.amount,0),0);
    html+=`<div class="rpt-date-group"><div class="rpt-date-hd"><span>${fmtDateLong(new Date(dk+'T12:00:00').getTime())}</span><span class="rpt-date-hd-right">${fmtHours(datH)}${datA?' · '+fmtMoney(datA):''}</span></div>`;

    Object.keys(dm).forEach(mid=>{
      const matter=DB.matterById(mid), client=matter?DB.clientById(matter.clientId):null;
      const tasks=dm[mid];
      const mH=Object.values(tasks).reduce((s,t)=>s+t.duration,0);
      const mA=Object.values(tasks).reduce((s,t)=>s+t.amount,0);
      html+=`<div class="rpt-matter-group"><div class="rpt-matter-hd"><div>
        <span class="rpt-matter-name">${esc(matter?matter.caseNo:'（无案号）')}</span>
        ${client?`<span class="rpt-client-tag">${esc(client.name)}</span>`:''}
        ${matter&&matter.description?`<span class="rpt-matter-desc">（${esc(matter.description)}）</span>`:''}
      </div><div class="rpt-matter-totals"><span class="rpt-matter-hours">${fmtHours(mH)}</span>${mA?`<span class="rpt-matter-amount">${fmtMoney(mA)}</span>`:''}</div></div>`;

      Object.entries(tasks).forEach(([tname,data])=>{
        html+=`<div class="rpt-task-row"><div class="rpt-task-name">${esc(tname)}${data.count>1?`<span class="rpt-task-count">${data.count} 次</span>`:''}</div><div class="rpt-task-right"><span class="rpt-task-hours">${fmtHours(data.duration)}</span>${data.amount?`<span class="rpt-task-amount">${fmtMoney(data.amount)}</span>`:''}</div></div>`;
      });
      html+='</div>';
    });
    html+='</div>';
  });
  container.innerHTML=html;
}

// ══════════════════════════════════════════════════
// EXPORT
// ══════════════════════════════════════════════════
function _buildExportRows(entries) {
  return entries.map(e=>{
    const client=DB.clientById(e.clientId), matter=DB.matterById(e.matterId);
    return { '日期':dateKey(e.startTime), '客户':client?client.name:'', '案号':matter?matter.caseNo:'', '案件描述':matter?(matter.description||''):'',
      '任务描述':e.taskDescription||'', '开始时间':e.startTime?new Date(e.startTime).toLocaleString('zh-CN'):'',
      '结束时间':e.endTime?new Date(e.endTime).toLocaleString('zh-CN'):'', '时长（h）':e.duration,
      '费率（元/h）':client?(client.hourlyRate||0):0, '金额（元）':e.billableAmount||0,
      '录入方式':e.manualEntry?'手动':'计时器', '备注':e.notes||'' };
  });
}

function exportCSV() {
  const entries=getFilteredEntries();
  if (!entries.length){showToast('没有可导出的数据','warning');return;}
  const rows=_buildExportRows(entries), headers=Object.keys(rows[0]);
  const csv='\uFEFF'+[headers,...rows.map(r=>headers.map(h=>{const v=String(r[h]??'');return /[,"\n]/.test(v)?`"${v.replace(/"/g,'""')}"`:`${v}`;}))].map(r=>r.join(',')).join('\n');
  _download(csv,`time-records-${todayKey()}.csv`,'text/csv;charset=utf-8;');
  showToast('CSV 已导出','success');
}

function exportExcel() {
  const entries=getFilteredEntries();
  if (!entries.length){showToast('没有可导出的数据','warning');return;}
  if (typeof XLSX==='undefined'){showToast('Excel 库加载失败','error');return;}
  const rows=_buildExportRows(entries), ws=XLSX.utils.json_to_sheet(rows);
  ws['!cols']=Object.keys(rows[0]).map(k=>({wch:Math.max(k.length*2,...rows.map(r=>String(r[k]??'').length))+2}));
  const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,'时间记录');
  XLSX.writeFile(wb,`time-records-${todayKey()}.xlsx`);
  showToast('Excel 已导出','success');
}

function _download(content, filename, mime) {
  const a=Object.assign(document.createElement('a'),{href:URL.createObjectURL(new Blob([content],{type:mime})),download:filename});
  a.click(); URL.revokeObjectURL(a.href);
}

// ══════════════════════════════════════════════════
// SETTINGS — CLIENTS
// ══════════════════════════════════════════════════
function initSettingsView() { _refreshClientSelects(); renderClients(); renderMatters(); }

function renderClients() {
  const clients=DB.clients(), container=el('clients-list');
  if (!clients.length) { container.innerHTML='<div class="empty-state"><div class="empty-text">暂无客户</div><div class="empty-sub">点击「新增客户」开始</div></div>'; return; }
  container.innerHTML=clients.map(c=>{
    const mCount=DB.mattersByClient(c.id).length;
    return `<div class="entity-item ${c.archived?'archived':''}">
      <div class="entity-info">
        <div class="entity-name">${esc(c.name)}${c.archived?'<span class="archived-tag">已归档</span>':''}</div>
        <div class="entity-meta">${c.hourlyRate?`¥${c.hourlyRate}/h · `:''}${mCount} 个案号${c.notes?' · '+esc(c.notes):''}</div>
      </div>
      <div class="entity-actions">
        <button class="btn btn-sm btn-ghost" onclick="openClientModal('${c.id}')">编辑</button>
        <button class="btn btn-sm ${c.archived?'btn-success-outline':'btn-warning-outline'}" onclick="toggleArchiveClient('${c.id}')">${c.archived?'恢复':'归档'}</button>
      </div></div>`;
  }).join('');
}

function openClientModal(id=null) {
  el('client-modal-title').textContent=id?'编辑客户':'新增客户';
  el('client-id').value=id||'';
  if (id) {
    const c=DB.clientById(id);
    el('client-name').value=c?c.name:''; el('client-rate').value=c&&c.hourlyRate?c.hourlyRate:''; el('client-notes').value=c?c.notes||'':'';
  } else { el('client-name').value=el('client-rate').value=el('client-notes').value=''; }
  openModal('modal-client');
}

function saveClient() {
  const id=el('client-id').value, name=el('client-name').value.trim();
  const rate=parseFloat(el('client-rate').value)||0, notes=el('client-notes').value.trim();
  if (!name){showToast('请输入客户名称','error');return;}
  if (id) { DB.updateClient(id,{name,hourlyRate:rate,notes}); showToast('客户已更新','success'); }
  else { DB.addClient({id:uid(),name,hourlyRate:rate,notes,archived:false,createdAt:Date.now()}); showToast('客户已添加','success'); }
  closeModal('modal-client'); renderClients(); _refreshClientSelects();
}

function toggleArchiveClient(id) {
  const c=DB.clientById(id); if(!c) return;
  DB.updateClient(id,{archived:!c.archived}); renderClients(); _refreshClientSelects();
  showToast(c.archived?'客户已恢复':'客户已归档');
}

// ══════════════════════════════════════════════════
// SETTINGS — MATTERS
// ══════════════════════════════════════════════════
function renderMatters() {
  const filterCid=el('matters-filter-client').value;
  let matters=DB.matters();
  if (filterCid) matters=matters.filter(m=>m.clientId===filterCid);
  const container=el('matters-list');
  if (!matters.length) { container.innerHTML='<div class="empty-state"><div class="empty-text">暂无案号</div><div class="empty-sub">点击「新增案号」开始</div></div>'; return; }
  container.innerHTML=matters.map(m=>{
    const client=DB.clientById(m.clientId);
    return `<div class="entity-item ${m.archived?'archived':''}">
      <div class="entity-info">
        <div class="entity-name">${esc(m.caseNo)}${m.archived?'<span class="archived-tag">已归档</span>':''}</div>
        <div class="entity-meta">${client?esc(client.name):'（无客户）'}${m.description?' · '+esc(m.description):''}${m.notes?' · '+esc(m.notes):''}</div>
      </div>
      <div class="entity-actions">
        <button class="btn btn-sm btn-ghost" onclick="openMatterModal('${m.id}')">编辑</button>
        <button class="btn btn-sm ${m.archived?'btn-success-outline':'btn-warning-outline'}" onclick="toggleArchiveMatter('${m.id}')">${m.archived?'恢复':'归档'}</button>
      </div></div>`;
  }).join('');
}

function openMatterModal(id=null) {
  el('matter-modal-title').textContent=id?'编辑案号':'新增案号';
  el('matter-id').value=id||'';
  if (id) {
    const m=DB.matterById(id);
    cset('combo-mc', m?m.clientId:'');
    el('matter-caseno').value=m?m.caseNo:''; el('matter-desc').value=m?m.description||'':''; el('matter-notes').value=m?m.notes||'':'';
  } else {
    cset('combo-mc', el('matters-filter-client').value||'');
    el('matter-caseno').value=el('matter-desc').value=el('matter-notes').value='';
  }
  openModal('modal-matter');
}

function saveMatter() {
  const id=el('matter-id').value, cid=cval('combo-mc');
  const caseNo=el('matter-caseno').value.trim(), desc=el('matter-desc').value.trim(), notes=el('matter-notes').value.trim();
  if (!caseNo){showToast('请输入案号','error');return;}
  if (id) { DB.updateMatter(id,{clientId:cid||'',caseNo,description:desc,notes}); showToast('案号已更新','success'); }
  else { DB.addMatter({id:uid(),clientId:cid||'',caseNo,description:desc,notes,archived:false,createdAt:Date.now()}); showToast('案号已添加','success'); }
  closeModal('modal-matter'); renderMatters();
}

function toggleArchiveMatter(id) {
  const m=DB.matterById(id); if(!m) return;
  DB.updateMatter(id,{archived:!m.archived}); renderMatters();
  showToast(m.archived?'案号已恢复':'案号已归档');
}

function showStab(name, btn) {
  document.querySelectorAll('.stab').forEach(b=>b.classList.remove('active'));
  document.querySelectorAll('.stab-panel').forEach(p=>p.classList.remove('active'));
  btn.classList.add('active'); el(`stab-${name}`).classList.add('active');
}

// ══════════════════════════════════════════════════
// CALENDAR VIEW
// ══════════════════════════════════════════════════
const CAL_START_H  = 7;   // 7am
const CAL_END_H    = 22;  // 10pm
const CAL_HOUR_PX  = 64;  // pixels per hour
const CAL_TOTAL_PX = (CAL_END_H - CAL_START_H) * CAL_HOUR_PX; // 960px

const CAL_PALETTE = ['#3b82f6','#7c3aed','#db2777','#d97706','#16a34a','#0891b2','#ea580c','#6d28d9','#be123c','#047857','#0284c7','#9333ea'];
const DAY_NAMES   = ['一','二','三','四','五','六','日'];

let calWeekStart = null;

function _getMonday(d) {
  const day = d.getDay() || 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - day + 1);
}

function _calColor(clientId) {
  if (!clientId) return '#64748b';
  let hash = 0;
  for (const c of clientId) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return CAL_PALETTE[hash % CAL_PALETTE.length];
}

/** One-time setup: build hour lines + drag handlers for each day column */
function calBuildGrid() {
  calWeekStart = _getMonday(new Date());

  // Set total heights
  el('cal-body').style.height = CAL_TOTAL_PX + 'px';
  for (let i=0;i<7;i++) el(`cal-col-${i}`).style.height = CAL_TOTAL_PX+'px';

  // Time gutter labels
  const gutter = el('cal-gutter');
  gutter.style.position='relative'; gutter.style.height=CAL_TOTAL_PX+'px';
  let gutterHtml='';
  for (let h=CAL_START_H; h<=CAL_END_H; h++) {
    const top=(h-CAL_START_H)*CAL_HOUR_PX;
    gutterHtml+=`<div class="cal-time-lbl" style="top:${top}px">${h}:00</div>`;
  }
  gutter.innerHTML=gutterHtml;

  // Hour lines + drag for each column
  for (let i=0;i<7;i++) {
    const col = el(`cal-col-${i}`);
    let linesHtml='';
    for (let h=0;h<(CAL_END_H-CAL_START_H);h++) {
      const top=h*CAL_HOUR_PX;
      linesHtml+=`<div class="cal-hline" style="top:${top}px"></div>`;
      linesHtml+=`<div class="cal-hline-half" style="top:${top+CAL_HOUR_PX/2}px"></div>`;
    }
    col.innerHTML=linesHtml;
    col.addEventListener('mousedown', e => _calMousedown(e, i));
  }
}

/** Render all entry blocks for current week */
function renderCalendar() {
  if (!calWeekStart) { calWeekStart=_getMonday(new Date()); }

  const weekEnd = new Date(calWeekStart); weekEnd.setDate(weekEnd.getDate()+7);

  // Update day headers
  for (let i=0;i<7;i++) {
    const d=new Date(calWeekStart); d.setDate(d.getDate()+i);
    const isToday = dateKey(d.getTime())===todayKey();
    const hd=el(`cal-hd-${i}`);
    hd.innerHTML=`<div class="cal-day-hd-wday">${DAY_NAMES[i]}</div><div class="cal-day-hd-date">${d.getMonth()+1}/${d.getDate()}</div>`;
    hd.classList.toggle('today', isToday);
    el(`cal-col-${i}`).classList.toggle('today-bg', isToday);
  }

  // Update title
  const wEnd=new Date(calWeekStart); wEnd.setDate(wEnd.getDate()+6);
  el('cal-title').textContent=`${calWeekStart.getFullYear()}年 ${calWeekStart.getMonth()+1}月${calWeekStart.getDate()}日 — ${wEnd.getMonth()+1}月${wEnd.getDate()}日`;

  // Remove old entries from columns
  for (let i=0;i<7;i++) el(`cal-col-${i}`).querySelectorAll('.cal-entry').forEach(e=>e.remove());

  // Get and render entries for this week
  const entries=DB.entries().filter(e=>e.startTime>=calWeekStart.getTime() && e.startTime<weekEnd.getTime());
  entries.forEach(_renderCalEntry);

  // Build legend
  _renderCalLegend(entries);
}

function _renderCalEntry(entry) {
  const d     = new Date(entry.startTime);
  const dayIdx= (d.getDay()||7)-1; // Mon=0, Sun=6
  const col   = el(`cal-col-${dayIdx}`);
  if (!col) return;

  const startH  = d.getHours() + d.getMinutes()/60;
  const top     = Math.max(0, (startH - CAL_START_H) * CAL_HOUR_PX);
  if (top >= CAL_TOTAL_PX) return; // outside visible range

  const height  = Math.max(entry.duration * CAL_HOUR_PX, 22); // min 22px
  const color   = _calColor(entry.clientId);
  const matter  = DB.matterById(entry.matterId);
  const client  = DB.clientById(entry.clientId);

  const div = document.createElement('div');
  div.className='cal-entry';
  div.style.cssText=`top:${top}px;height:${height}px;background-color:${color};`;
  div.innerHTML=`
    <div class="cal-entry-task">${esc(entry.taskDescription||'—')}</div>
    ${height>36 ? `<div class="cal-entry-meta">${matter?esc(matter.caseNo):''} ${client?esc(client.name):''}</div>` : ''}
    ${height>52 ? `<div class="cal-entry-dur">${fmtHours(entry.duration)}</div>` : ''}
  `;
  div.addEventListener('click', e => { e.stopPropagation(); openEditEntry(entry.id); });
  col.appendChild(div);
}

function _renderCalLegend(entries) {
  const seen=new Set();
  const legendEl=el('cal-legend');
  let html='';
  entries.forEach(e=>{
    const key=e.clientId||'__none__';
    if (seen.has(key)) return;
    seen.add(key);
    const client=DB.clientById(e.clientId);
    const name=client?client.name:'（无客户）';
    const color=_calColor(e.clientId);
    html+=`<div class="cal-legend-item"><div class="cal-legend-dot" style="background:${color}"></div>${esc(name)}</div>`;
  });
  legendEl.innerHTML=html;
}

function calPrev()    { calWeekStart.setDate(calWeekStart.getDate()-7); renderCalendar(); }
function calNext()    { calWeekStart.setDate(calWeekStart.getDate()+7); renderCalendar(); }
function calGoToday() { calWeekStart=_getMonday(new Date()); renderCalendar(); calScrollToNow(); }

function calScrollToNow() {
  const now = new Date();
  const scrollY = Math.max(0, (now.getHours() + now.getMinutes()/60 - CAL_START_H - 1.5) * CAL_HOUR_PX);
  el('cal-scroll').scrollTop = scrollY;
}

function _refreshCalIfVisible() {
  if (calViewReady && el('view-calendar').classList.contains('active')) renderCalendar();
}

// ── Calendar Drag-to-Create ────────────────────────
let _calDrag = null;

function _calMousedown(e, dayIdx) {
  if (e.button!==0 || e.target.closest('.cal-entry')) return;
  const col = el(`cal-col-${dayIdx}`);
  const y   = _calGetY(e);
  const preview = document.createElement('div');
  preview.className='cal-drag-preview';
  col.appendChild(preview);
  _calDrag = { dayIdx, startY:y, endY:y, preview };
  _calUpdatePreview();
  e.preventDefault();
}

function _calGetY(e) {
  const scroll = el('cal-scroll');
  return Math.max(0, Math.min(CAL_TOTAL_PX, e.clientY - scroll.getBoundingClientRect().top + scroll.scrollTop));
}

document.addEventListener('mousemove', e => {
  if (!_calDrag) return;
  _calDrag.endY = _calGetY(e);
  _calUpdatePreview();
});

document.addEventListener('mouseup', e => {
  if (!_calDrag) return;
  const { dayIdx, startY, endY, preview } = _calDrag;
  preview.remove();
  _calDrag = null;

  const minY = Math.min(startY, endY), maxY = Math.max(startY, endY);
  const dayDate = new Date(calWeekStart); dayDate.setDate(dayDate.getDate() + dayIdx);
  const startTime = _calYToTime(minY, dayDate);
  // Minimum 30 min when just clicking (not dragging)
  const endTime   = _calYToTime(Math.max(maxY, minY + CAL_HOUR_PX*0.5), dayDate);
  openManualEntryWithTimes(startTime, endTime);
});

function _calUpdatePreview() {
  if (!_calDrag) return;
  const minY=Math.min(_calDrag.startY,_calDrag.endY), maxY=Math.max(_calDrag.startY,_calDrag.endY);
  _calDrag.preview.style.top=`${minY}px`;
  _calDrag.preview.style.height=`${Math.max(maxY-minY, CAL_HOUR_PX*0.1)}px`;
}

function _calYToTime(y, dayDate) {
  const hours = CAL_START_H + y / CAL_HOUR_PX;
  const snapped = Math.round(hours*4)/4; // 15-min snap
  const h = Math.min(Math.floor(snapped), CAL_END_H);
  const m = Math.round((snapped - Math.floor(snapped))*60);
  const d = new Date(dayDate);
  d.setHours(h, m, 0, 0);
  return d;
}

// ══════════════════════════════════════════════════
// MODAL MANAGEMENT
// ══════════════════════════════════════════════════
function openModal(id)  { el(id).classList.remove('hidden'); document.body.style.overflow='hidden'; }
function closeModal(id) { el(id).classList.add('hidden');    document.body.style.overflow=''; }
function backdropClose(event, id) { if (event.target===el(id)) closeModal(id); }

let _confirmCb=null;
function showConfirm(msg, cb) { el('confirm-msg').textContent=msg; _confirmCb=cb; openModal('modal-confirm'); }
el('confirm-ok').addEventListener('click', () => {
  if (_confirmCb){_confirmCb();_confirmCb=null;} closeModal('modal-confirm');
});

// ══════════════════════════════════════════════════
// INIT
// ══════════════════════════════════════════════════
function init() {
  _refreshClientSelects();
  initCombos();
  calBuildGrid(); // set up grid once (mousedown handlers etc.)
  restoreTimer();
  renderToday();

  document.addEventListener('keydown', e => {
    if (e.key==='Escape') document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach(m=>closeModal(m.id));
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('.ac-wrap')) document.querySelectorAll('.ac-list').forEach(l=>l.classList.add('hidden'));
    if (!e.target.closest('.combo'))  document.querySelectorAll('.combo-dd').forEach(d=>d.classList.add('hidden'));
  });
}

window.addEventListener('DOMContentLoaded', init);
