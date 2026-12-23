import {
  APP_VERSION, getAll, putItem, deleteItem, loadSettings, saveSettings,
  seedInitialDataIfEmpty, exportAllDataSnapshot, restoreSnapshotAtomically,
  saveAutoBackup, wipeAllAppDataKeepBackups, logError, uid
} from './data.js';

import {
  MONTHS_TR, DAYS_SHORT_TR, toISODate, fromISODate, formatDateTR,
  formatDateTimeTR, formatCurrencyTR, formatTitleCaseProduct, getMondayOfWeek,
  getMonSatWeek, formatWeekRangeTR, sanitizeFilename, escapeHtml, showToast,
  triggerHaptic, openConfirm, updateWakeLock, downloadOrShareJSON
} from './utils.js';

const state = {
  settings: loadSettings(),
  activeTab: 'notlar',
  packages: [], routes: [], stores: [], products: [], notes: [],
  gunSonuRecords: [], primRecords: [], backups: [],
  activeRouteId: null, expandedStoreId: null, selectedDate: toISODate(),
  notesFilter: 'TÜMÜ', expandedNoteId: null, gunSonuSubTab: 'iade',
  primMonth: toISODate().slice(0, 7), expandedArchiveId: null,
  sessionOrders: {}, viewMode: 'tab'
};

function applyThemePreferences() {
  const s = state.settings;
  document.body.classList.toggle('theme-light', s.theme === 'light');
  document.body.classList.toggle('high-contrast', Boolean(s.highContrast));
  document.body.classList.toggle('no-anim', !s.animations);
  document.body.classList.remove('font-small', 'font-normal', 'font-large');
  document.body.classList.add(`font-${s.fontSize || 'normal'}`);
  document.documentElement.style.setProperty('--accent', s.accentColor || '#00a884');
  document.documentElement.style.setProperty('--accent-soft', hexToRgba(s.accentColor || '#00a884', 0.18));

  const userNameEl = document.getElementById('headerUserName');
  const fullName = [s.profile.firstName, s.profile.lastName].filter(Boolean).join(' ').trim();
  if (fullName) { userNameEl.textContent = fullName; userNameEl.hidden = false; } else { userNameEl.hidden = true; }

  const updateAvatar = (imgId, fallbackId) => {
    const img = document.getElementById(imgId);
    const fb = document.getElementById(fallbackId);
    if (s.profile.photo) { img.src = s.profile.photo; img.hidden = false; fb.hidden = true; }
    else { img.hidden = true; fb.hidden = false; }
  };
  updateAvatar('headerAvatarImg', 'headerAvatarFallback');
  updateAvatar('popoverAvatarImg', 'popoverAvatarFallback');
}

function hexToRgba(hex, alpha) {
  const clean = String(hex).replace('#', '');
  if (clean.length !== 6) return `rgba(0, 168, 132, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

async function reloadAllData() {
  const [packages, routes, stores, products, notes, gunSonuRecords, primRecords, backups] = await Promise.all([
    getAll('packages'), getAll('routes'), getAll('stores'), getAll('products'),
    getAll('notes'), getAll('gunSonu'), getAll('prim'), getAll('backups')
  ]);
  state.packages = packages; state.routes = routes; state.stores = stores;
  state.products = products; state.notes = notes; state.gunSonuRecords = gunSonuRecords;
  state.primRecords = primRecords; state.backups = backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  if (!state.settings.activePackageId || !packages.some((p) => p.id === state.settings.activePackageId)) {
    state.settings.activePackageId = packages[0]?.id || null;
    saveSettings(state.settings);
  }
  const activeRoutes = getActiveRoutes();
  if (!state.activeRouteId || !activeRoutes.some((r) => r.id === state.activeRouteId)) {
    state.activeRouteId = activeRoutes[0]?.id || null;
  }
}

function getActiveRoutes() { return state.routes.filter((r) => r.packageId === state.settings.activePackageId).sort((a, b) => a.order - b.order); }
function getActiveStores(routeId = null) { return state.stores.filter((s) => s.packageId === state.settings.activePackageId && (routeId === null || s.routeId === routeId)).sort((a, b) => a.order - b.order); }
function getProducts(group) { return state.products.filter((p) => p.group === group).sort((a, b) => a.order - b.order); }
function getActivePackage() { return state.packages.find((p) => p.id === state.settings.activePackageId) || null; }

async function checkMissedAutoBackup() {
  if (!state.settings.autoBackupEnabled) return;
  const now = new Date();
  const last = state.settings.lastAutoBackupAt ? new Date(state.settings.lastAutoBackupAt) : null;
  const freq = state.settings.autoBackupFreq || 'daily';
  let due = false;
  if (!last) due = true;
  else if (freq === 'daily') due = toISODate(now) > toISODate(last);
  else if (freq === 'weekly') due = toISODate(getMondayOfWeek(now)) > toISODate(getMondayOfWeek(last));
  else if (freq === 'monthly') due = `${now.getFullYear()}-${now.getMonth()}` !== `${last.getFullYear()}-${last.getMonth()}`;
  if (due) {
    try {
      const rec = await saveAutoBackup(state.settings);
      state.settings.lastAutoBackupAt = rec.createdAt;
      saveSettings(state.settings);
      state.backups = (await getAll('backups')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      showToast('Otomatik yedekleme tamamlandı.', 'success');
    } catch (err) {
      await logError('autoBackup', err?.message);
      showToast('Otomatik yedekleme yapılamadı. Tekrar deneyin.', 'error');
    }
  }
}

function updateBottomNav() {
  document.querySelectorAll('#bottomNav .nav-tab').forEach((btn) => {
    btn.classList.toggle('active', state.viewMode === 'tab' && btn.dataset.tab === state.activeTab);
  });
}

function renderDateStrip(containerId, { onSelectDate, onChangeWeek, selectedDate, showCalendarBtn = true }) {
  const days = getMonSatWeek(selectedDate);
  const html = `
    <div class="date-panel" id="${containerId}">
      <div class="date-panel-top">
        <div class="week-nav">
          <button type="button" class="icon-btn" data-week="-1" aria-label="Önceki hafta">‹</button>
          <span class="week-label">${escapeHtml(formatWeekRangeTR(selectedDate))}</span>
          <button type="button" class="icon-btn" data-week="1" aria-label="Sonraki hafta">›</button>
        </div>
        ${showCalendarBtn ? `<input type="date" class="input" style="width:auto;padding:4px 8px;font-size:0.78rem;" data-cal-pick value="${selectedDate}" />` : ''}
      </div>
      <div class="days-grid">
        ${days.map((iso) => {
          const d = fromISODate(iso);
          const sel = iso === selectedDate ? 'selected' : '';
          return `<button type="button" class="day-item ${sel}" data-day="${iso}"><span class="day-circle">${d.getDate()}</span><span class="day-name">${DAYS_SHORT_TR[d.getDay()]}</span></button>`;
        }).join('')}
      </div>
    </div>
  `;
  setTimeout(() => {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.querySelectorAll('[data-week]').forEach((b) => b.addEventListener('click', () => {
      const cur = fromISODate(selectedDate);
      cur.setDate(cur.getDate() + Number(b.dataset.week) * 7);
      onChangeWeek(toISODate(cur));
    }));
    el.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => onSelectDate(b.dataset.day)));
    const cal = el.querySelector('[data-cal-pick]');
    if (cal) cal.addEventListener('change', (e) => { if (e.target.value) onSelectDate(e.target.value); });
  }, 0);
  return html;
}

function render() {
  updateBottomNav();
  const main = document.getElementById('mainContent');
  document.getElementById('multiActionBar').hidden = true;
  if (state.viewMode === 'profile') { renderProfile(main); return; }
  if (state.viewMode === 'settings') { renderSettings(main); return; }
  switch (state.activeTab) {
    case 'rotalar': renderRotalar(main); break;
    case 'notlar': renderNotlar(main); break;
    case 'siparis': renderSiparis(main); break;
    case 'gunSonu': renderGunSonu(main); break;
    case 'prim': renderPrim(main); break;
    case 'kayitlar': renderKayitlar(main); break;
    default: renderNotlar(main);
  }
}

function renderRotalar(main) {
  const routes = getActiveRoutes();
  const pkg = getActivePackage();
  if (!pkg) { main.innerHTML = `<div class="empty-state">Önce Ayarlar'dan bir rota paketi oluşturun.</div>`; return; }
  const stores = state.activeRouteId ? getActiveStores(state.activeRouteId) : [];
  main.innerHTML = `
    <div class="section-bar"><span class="section-title">${escapeHtml(pkg.name)}</span><button type="button" class="btn btn-primary btn-sm" id="addStoreBtn">+ Mağaza Ekle</button></div>
    <div class="segmented">${routes.map((r) => `<button type="button" class="seg-btn ${r.id === state.activeRouteId ? 'active' : ''}" data-route="${r.id}">${escapeHtml(r.name)}</button>`).join('')}</div>
    <div class="panel">${stores.length === 0 ? `<div class="empty-state">Bu rotada henüz mağaza yok.</div>` : stores.map((st, idx) => {
      const expanded = state.expandedStoreId === st.id;
      const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${st.name} ${st.address || ''}`)}`;
      return `
        <div class="store-card">
          <button type="button" class="store-head" data-toggle-store="${st.id}">
            <span class="store-index">${idx + 1}</span>
            <span class="store-name">${escapeHtml(st.name)}</span>
            <span style="color:var(--text-muted);font-size:0.85rem;">${expanded ? '▾' : '›'}</span>
          </button>
          ${expanded ? `<div class="store-body">
            <div class="store-meta"><strong>Adres:</strong> ${st.address ? escapeHtml(st.address) : 'Girilmedi'}</div>
            <div class="store-meta"><strong>Telefon:</strong> ${st.phone ? `<a href="tel:${escapeHtml(st.phone)}" style="color:var(--info);">${escapeHtml(st.phone)}</a>` : 'Girilmedi'}</div>
            <div class="btn-row" style="margin-top:8px;">
              <a href="${mapUrl}" target="_blank" rel="noopener" class="btn btn-info btn-sm">Haritada Aç</a>
              <button type="button" class="btn btn-sm" data-edit-store="${st.id}">Düzenle</button>
              <button type="button" class="btn btn-danger btn-sm" data-del-store="${st.id}">Sil</button>
            </div>
          </div>` : ''}
        </div>
      `;
    }).join('')}</div>
  `;
  main.querySelectorAll('[data-route]').forEach((b) => b.addEventListener('click', () => { state.activeRouteId = b.dataset.route; state.expandedStoreId = null; triggerHaptic(state.settings.haptics); render(); }));
  main.querySelectorAll('[data-toggle-store]').forEach((b) => b.addEventListener('click', () => { state.expandedStoreId = state.expandedStoreId === b.dataset.toggleStore ? null : b.dataset.toggleStore; render(); }));
  main.querySelector('#addStoreBtn').addEventListener('click', () => openStoreModal(null));
  main.querySelectorAll('[data-edit-store]').forEach((b) => b.addEventListener('click', () => { const st = state.stores.find((s) => s.id === b.dataset.editStore); if (st) openStoreModal(st); }));
  main.querySelectorAll('[data-del-store]').forEach((b) => b.addEventListener('click', async () => {
    const st = state.stores.find((s) => s.id === b.dataset.delStore);
    if (!st) return;
    if (!await openConfirm({ title: 'Mağazayı sil?', text: `${st.name} mağazası silinecek.`, confirmLabel: 'SİL', cancelLabel: 'VAZGEÇ', danger: true })) return;
    await deleteItem('stores', st.id); await reloadAllData(); showToast('Mağaza silindi.'); render();
  }));
}

function openStoreModal(store) {
  const routes = getActiveRoutes();
  const root = document.getElementById('overlayRoot');
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop sheet-mode';
  backdrop.innerHTML = `
    <div class="bottom-sheet">
      <div class="sheet-handle"></div>
      <div class="sheet-header">${store ? 'Mağazayı Düzenle' : 'YENİ MAĞAZA EKLE'}</div>
      <div class="sheet-body">
        <div class="field"><label>Mağaza Adı</label><input type="text" class="input" id="stName" value="${escapeHtml(store?.name || '')}" /></div>
        <button type="button" class="btn btn-sm btn-block" id="stWebSearch" style="margin-bottom:10px;">İnternetten Bilgileri Bul</button>
        <div class="field"><label>Adres</label><textarea class="textarea" id="stAddress">${escapeHtml(store?.address || '')}</textarea></div>
        <div class="field"><label>Telefon</label><input type="tel" class="input" id="stPhone" value="${escapeHtml(store?.phone || '')}" /></div>
        <div class="field"><label>Rota Seçimi</label><select class="select" id="stRoute"><option value="">Rota seçin...</option>${routes.map((r) => `<option value="${r.id}" ${store?.routeId === r.id ? 'selected' : ''}>${escapeHtml(r.name)}</option>`).join('')}</select></div>
      </div>
      <div class="sheet-footer"><button type="button" class="btn" id="stCancel">VAZGEÇ</button><button type="button" class="btn btn-primary" id="stSave">MAĞAZAYI KAYDET</button></div>
    </div>
  `;
  root.appendChild(backdrop);
  backdrop.querySelector('#stCancel').addEventListener('click', () => backdrop.remove());
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
  backdrop.querySelector('#stWebSearch').addEventListener('click', () => {
    if (!backdrop.querySelector('#stName').value.trim()) { showToast('Önce mağaza adı girin.', 'warning'); return; }
    showToast('Harici mağaza API anahtarı yapılandırılmadı; manuel girebilirsiniz.', 'warning', true);
  });
  backdrop.querySelector('#stSave').addEventListener('click', async () => {
    const name = backdrop.querySelector('#stName').value.trim();
    const routeId = backdrop.querySelector('#stRoute').value;
    if (!name) { showToast('Mağaza adı zorunludur.', 'error'); return; }
    if (!routeId) { showToast('Lütfen rotayı manuel seçin.', 'error'); return; }
    await putItem('stores', {
      id: store?.id || uid('st'), packageId: state.settings.activePackageId, routeId, name,
      address: backdrop.querySelector('#stAddress').value.trim(), phone: backdrop.querySelector('#stPhone').value.trim(),
      order: store ? store.order : getActiveStores(routeId).length
    });
    await reloadAllData(); backdrop.remove(); showToast('Mağaza kaydedildi.'); render();
  });
}

function renderNotlar(main) {
  const weekDays = getMonSatWeek(state.selectedDate);
  const routes = getActiveRoutes();
  const routeMap = Object.fromEntries(routes.map((r) => [r.id, r.name]));
  const storeMap = Object.fromEntries(state.stores.map((s) => [s.id, s]));
  const weekNotes = state.notes.filter((n) => n.packageId === state.settings.activePackageId && (weekDays.includes(n.date) || n.weekKey === weekDays[0]) && (state.notesFilter === 'TÜMÜ' || (state.notesFilter === 'GENEL' ? n.category === 'GENEL' : routeMap[n.routeId] === state.notesFilter || n.category === state.notesFilter)));
  const sortNotes = (arr) => arr.sort((a, b) => (a.category === 'GENEL' && b.category === 'GENEL') ? b.createdAt.localeCompare(a.createdAt) : (storeMap[a.storeId]?.order ?? 9999) - (storeMap[b.storeId]?.order ?? 9999));
  const filterNames = ['TÜMÜ', ...routes.map((r) => r.name), 'GENEL'];

  main.innerHTML = `
    ${renderDateStrip('notesDateStrip', { selectedDate: state.selectedDate, onSelectDate: (iso) => { state.selectedDate = iso; render(); }, onChangeWeek: (iso) => { state.selectedDate = iso; render(); } })}
    <div class="section-bar">
      <div class="chip-row" style="margin-bottom:0;flex:1;">${filterNames.map((f) => `<button type="button" class="chip ${state.notesFilter === f ? 'active' : ''}" data-nfilter="${escapeHtml(f)}">${escapeHtml(f)}</button>`).join('')}</div>
      <button type="button" class="btn btn-primary btn-sm" id="addNoteBtn">+ Not</button>
    </div>
    <div style="margin-top:8px;">
      ${weekNotes.length === 0 ? `<div class="empty-state">Bu hafta için not bulunamadı.</div>` : ''}
      ${renderNoteGroup('Aktif', sortNotes(weekNotes.filter((n) => n.status === 'ACTIVE')), routeMap, storeMap)}
      ${renderNoteGroup('Tamamlananlar', sortNotes(weekNotes.filter((n) => n.status === 'DONE')), routeMap, storeMap)}
      ${renderNoteGroup('İptal edilenler', sortNotes(weekNotes.filter((n) => n.status === 'CANCELLED')), routeMap, storeMap)}
    </div>
  `;
  main.querySelectorAll('[data-nfilter]').forEach((b) => b.addEventListener('click', () => { state.notesFilter = b.dataset.nfilter; render(); }));
  main.querySelector('#addNoteBtn').addEventListener('click', () => openNoteModal(null));
  main.querySelectorAll('[data-toggle-note]').forEach((b) => b.addEventListener('click', () => { state.expandedNoteId = state.expandedNoteId === b.dataset.toggleNote ? null : b.dataset.toggleNote; render(); }));
  main.querySelectorAll('[data-note-status]').forEach((b) => b.addEventListener('click', async () => {
    const note = state.notes.find((n) => n.id === b.dataset.noteId);
    if (!note) return;
    note.status = b.dataset.noteStatus; note.statusChangedAt = new Date().toISOString();
    await putItem('notes', note); await reloadAllData(); showToast('Not durumu güncellendi.'); render();
  }));
  main.querySelectorAll('[data-edit-note]').forEach((b) => b.addEventListener('click', () => { const note = state.notes.find((n) => n.id === b.dataset.editNote); if (note) openNoteModal(note); }));
  main.querySelectorAll('[data-del-note]').forEach((b) => b.addEventListener('click', async () => {
    if (!await openConfirm({ title: 'Notu sil?', text: 'Bu not kalıcı olarak silinecek.', confirmLabel: 'SİL', cancelLabel: 'VAZGEÇ', danger: true })) return;
    await deleteItem('notes', b.dataset.delNote); await reloadAllData(); showToast('Not silindi.'); render();
  }));
}

function renderNoteGroup(title, list, routeMap, storeMap) {
  if (!list.length) return '';
  return `<div class="section-title" style="margin:10px 2px 6px;">${title} (${list.length})</div>` + list.map((n) => {
    const expanded = state.expandedNoteId === n.id;
    const badgeCls = n.status === 'ACTIVE' ? 'badge-active' : n.status === 'DONE' ? 'badge-done' : 'badge-cancelled';
    const badgeTxt = n.status === 'ACTIVE' ? 'AKTİF' : n.status === 'DONE' ? 'TAMAMLANDI' : 'İPTAL EDİLDİ';
    const stName = n.category === 'GENEL' ? 'GENEL' : (storeMap[n.storeId]?.name || n.storeName || 'Mağaza');
    const summary = (n.items || []).map((i) => `${i.product} ${i.qty}`).join(', ');
    return `
      <div class="note-card"><div class="note-card-inner">
        <div class="note-head" data-toggle-note="${n.id}"><span class="note-title">${escapeHtml(stName)}</span><span class="badge ${badgeCls}">${badgeTxt}</span></div>
        <div class="note-sub" data-toggle-note="${n.id}"><span class="badge badge-route">${escapeHtml(n.category === 'GENEL' ? 'GENEL' : (routeMap[n.routeId] || n.category))}</span>${n.action ? `<strong>${escapeHtml(n.action)}</strong>` : ''}${summary ? `<span>${escapeHtml(summary)}</span>` : ''}</div>
        ${expanded ? `<div class="note-detail">
          ${n.date ? `<div><strong>Tarih:</strong> ${formatDateTR(n.date)}</div>` : ''}
          ${n.description ? `<div style="margin-top:4px;color:var(--text);">${escapeHtml(n.description)}</div>` : ''}
          <div class="btn-row" style="margin-top:10px;flex-wrap:wrap;">
            ${n.status === 'ACTIVE' ? `<button type="button" class="btn btn-info btn-sm" data-note-id="${n.id}" data-note-status="DONE">TAMAMLANDI</button><button type="button" class="btn btn-danger btn-sm" data-note-id="${n.id}" data-note-status="CANCELLED">İPTAL ET</button>` : `<button type="button" class="btn btn-primary btn-sm" data-note-id="${n.id}" data-note-status="ACTIVE">GERİ AL</button>`}
            <button type="button" class="btn btn-sm" data-edit-note="${n.id}">Düzenle</button>
            <button type="button" class="btn btn-danger btn-sm" data-del-note="${n.id}">Sil</button>
          </div>
        </div>` : ''}
      </div></div>
    `;
  }).join('');
}

function openNoteModal(note) {
  const routes = getActiveRoutes();
  const products = getProducts('genel');
  const root = document.getElementById('overlayRoot');
  const weekKey = getMonSatWeek(state.selectedDate)[0];
  let items = note?.items?.length ? structuredClone(note.items) : [{ product: products[0]?.name || '', qty: '' }];
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop sheet-mode';
  backdrop.innerHTML = `
    <div class="bottom-sheet"><div class="sheet-handle"></div><div class="sheet-header">${note ? 'Notu Düzenle' : 'Yeni Not'}</div>
      <div class="sheet-body">
        <div class="field"><label>Kategori</label><select class="select" id="nCat">${routes.map((r) => `<option value="${r.id}" ${note?.routeId === r.id ? 'selected' : ''}>${escapeHtml(r.name)}</option>`).join('')}<option value="GENEL" ${note?.category === 'GENEL' ? 'selected' : ''}>GENEL</option></select></div>
        <div class="field" id="nStoreWrap"><label>Mağaza</label><select class="select" id="nStore"></select></div>
        <div class="field" id="nActionWrap"><label>İşlem</label><select class="select" id="nAction"><option value="İADE" ${note?.action === 'İADE' ? 'selected' : ''}>İADE</option><option value="SİPARİŞ" ${note?.action === 'SİPARİŞ' ? 'selected' : ''}>SİPARİŞ</option><option value="EKSİK" ${note?.action === 'EKSİK' ? 'selected' : ''}>EKSİK</option><option value="ÖDÜNÇ" ${note?.action === 'ÖDÜNÇ' ? 'selected' : ''}>ÖDÜNÇ</option></select></div>
        <div class="field"><label>Ürünler</label><div id="nItemsWrap"></div><button type="button" class="btn btn-sm btn-block" id="nAddItem">+ ÜRÜN EKLE</button></div>
        <div class="field"><label>Açıklama</label><textarea class="textarea" id="nDesc">${escapeHtml(note?.description || '')}</textarea></div>
        <div class="field"><label>Tarih</label><input type="date" class="input" id="nDate" value="${note?.date || ''}" /></div>
      </div>
      <div class="sheet-footer"><button type="button" class="btn" id="nCancel">VAZGEÇ</button><button type="button" class="btn btn-primary" id="nSave">KAYDET</button></div>
    </div>
  `;
  root.appendChild(backdrop);
  const catSel = backdrop.querySelector('#nCat');
  const storeSel = backdrop.querySelector('#nStore');
  const syncStores = () => {
    const isGenel = catSel.value === 'GENEL';
    backdrop.querySelector('#nStoreWrap').hidden = isGenel;
    backdrop.querySelector('#nActionWrap').hidden = isGenel;
    if (!isGenel) {
      storeSel.innerHTML = `<option value="">Mağaza seçin...</option>` + getActiveStores(catSel.value).map((s) => `<option value="${s.id}" ${note?.storeId === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('');
    }
  };
  catSel.addEventListener('change', syncStores); syncStores();
  const renderItems = () => {
    const wrap = backdrop.querySelector('#nItemsWrap');
    wrap.innerHTML = items.map((it, idx) => `<div class="btn-row" style="margin-bottom:6px;"><select class="select" data-it-prod="${idx}" style="flex:2;">${products.map((p) => `<option value="${escapeHtml(p.name)}" ${it.product === p.name ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}</select><input type="number" inputmode="numeric" class="input" data-it-qty="${idx}" value="${escapeHtml(it.qty)}" style="flex:1;" /><button type="button" class="btn btn-danger btn-sm" data-it-del="${idx}" style="flex:0;">×</button></div>`).join('');
    wrap.querySelectorAll('[data-it-prod]').forEach((el) => el.addEventListener('change', () => { items[Number(el.dataset.itProd)].product = el.value; }));
    wrap.querySelectorAll('[data-it-qty]').forEach((el) => el.addEventListener('input', () => { items[Number(el.dataset.itQty)].qty = el.value; }));
    wrap.querySelectorAll('[data-it-del]').forEach((el) => el.addEventListener('click', () => { items.splice(Number(el.dataset.itDel), 1); renderItems(); }));
  };
  renderItems();
  backdrop.querySelector('#nAddItem').addEventListener('click', () => { items.push({ product: products[0]?.name || '', qty: '' }); renderItems(); });
  backdrop.querySelector('#nCancel').addEventListener('click', () => backdrop.remove());
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
  backdrop.querySelector('#nSave').addEventListener('click', async () => {
    const cat = catSel.value; const isGenel = cat === 'GENEL'; const storeId = isGenel ? null : storeSel.value;
    if (!isGenel && !storeId) { showToast('Lütfen mağaza seçin.', 'error'); return; }
    const cleanedItems = items.filter((i) => String(i.qty).trim() !== '' && Number(i.qty) > 0);
    const description = backdrop.querySelector('#nDesc').value.trim();
    if (!isGenel && cleanedItems.length === 0 && !description) { showToast('Ürün/miktar veya açıklama girin.', 'error'); return; }
    const routeObj = routes.find((r) => r.id === cat);
    const storeObj = state.stores.find((s) => s.id === storeId);
    await putItem('notes', {
      id: note?.id || uid('note'), packageId: state.settings.activePackageId,
      category: isGenel ? 'GENEL' : (routeObj?.name || 'ROTA'), routeId: isGenel ? null : cat,
      storeId, storeName: storeObj?.name || '', action: isGenel ? '' : backdrop.querySelector('#nAction').value,
      items: cleanedItems, description, date: backdrop.querySelector('#nDate').value || '', weekKey,
      status: note?.status || 'ACTIVE', createdAt: note?.createdAt || new Date().toISOString(), statusChangedAt: note?.statusChangedAt || new Date().toISOString()
    });
    await reloadAllData(); backdrop.remove(); showToast('Not kaydedildi.'); render();
  });
}

function renderSiparis(main) {
  const products = getProducts('siparis');
  main.innerHTML = `
    <div class="panel">${products.map((p) => `<div class="prod-row"><span class="prod-name">${escapeHtml(p.name)}</span><input type="number" inputmode="numeric" class="qty-input" data-sip-id="${p.id}" value="${escapeHtml(state.sessionOrders[p.id] || '')}" placeholder="0" /></div>`).join('')}</div>
    <div class="btn-row"><button type="button" class="btn btn-danger" id="sipResetBtn">SIFIRLA</button><button type="button" class="btn btn-primary" id="sipCopyBtn">KOPYALA</button></div>
  `;
  main.querySelectorAll('[data-sip-id]').forEach((inp) => inp.addEventListener('input', () => { state.sessionOrders[inp.dataset.sipId] = inp.value; }));
  main.querySelector('#sipResetBtn').addEventListener('click', async () => {
    if (!await openConfirm({ title: 'Sipariş miktarlarını sıfırla?', text: 'Geçici miktarlar temizlenecek.', confirmLabel: 'SIFIRLA', cancelLabel: 'VAZGEÇ', danger: true })) return;
    state.sessionOrders = {}; render(); showToast('Sipariş sıfırlandı.');
  });
  main.querySelector('#sipCopyBtn').addEventListener('click', async () => {
    const lines = products.filter((p) => String(state.sessionOrders[p.id] || '').trim() !== '' && Number(state.sessionOrders[p.id]) > 0).map((p) => `${formatTitleCaseProduct(p.name)} ${state.sessionOrders[p.id]}`);
    if (!lines.length) { showToast('Kopyalanacak sipariş girilmedi.', 'warning'); return; }
    await copyText(lines.join('\n')); showToast('Sipariş kopyalandı.');
  });
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) { try { await navigator.clipboard.writeText(text); return; } catch (_) {} }
  const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
}

function getGunSonuRecord(date) {
  const found = state.gunSonuRecords.find((r) => r.date === date);
  return found ? structuredClone(found) : { date, iade: {}, kalan: {}, bosKasa: '', irsaliye: '' };
}

function renderGunSonu(main) {
  const rec = getGunSonuRecord(state.selectedDate);
  const products = getProducts('gunSonu');
  const saveGS = async () => {
    await putItem('gunSonu', rec);
    const idx = state.gunSonuRecords.findIndex((r) => r.date === rec.date);
    if (idx >= 0) state.gunSonuRecords[idx] = rec; else state.gunSonuRecords.push(rec);
  };
  main.innerHTML = `
    ${renderDateStrip('gsDateStrip', { selectedDate: state.selectedDate, onSelectDate: (iso) => { state.selectedDate = iso; render(); }, onChangeWeek: (iso) => { state.selectedDate = iso; render(); } })}
    <div class="segmented"><button type="button" class="seg-btn ${state.gunSonuSubTab === 'iade' ? 'active' : ''}" data-gssub="iade">İADE</button><button type="button" class="seg-btn ${state.gunSonuSubTab === 'kalan' ? 'active' : ''}" data-gssub="kalan">KALANLAR</button></div>
    <div class="panel">${state.gunSonuSubTab === 'iade' ? products.map((p) => `<div class="prod-row"><span class="prod-name">${escapeHtml(p.name)}</span><div class="counter-group"><button type="button" class="counter-btn" data-iade-dec="${escapeHtml(p.name)}">−</button><span class="counter-val">${Number(rec.iade[p.name] || 0)}</span><button type="button" class="counter-btn" data-iade-inc="${escapeHtml(p.name)}">+</button></div><input type="number" inputmode="numeric" class="qty-input" style="width:52px;" data-iade-bulk-in="${escapeHtml(p.name)}" placeholder="+" /><button type="button" class="btn btn-sm" data-iade-add="${escapeHtml(p.name)}">Ekle</button></div>`).join('') : products.map((p) => { const k = rec.kalan[p.name] || { kasa: '', adet: '' }; return `<div class="prod-row"><span class="prod-name">${escapeHtml(p.name)}</span><input type="number" inputmode="numeric" class="qty-input" style="width:58px;" data-kasa="${escapeHtml(p.name)}" value="${escapeHtml(k.kasa)}" placeholder="Kasa" /><input type="number" inputmode="numeric" class="qty-input" style="width:58px;" data-adet="${escapeHtml(p.name)}" value="${escapeHtml(k.adet)}" placeholder="Adet" /></div>`; }).join('')}</div>
    <div class="grid-2" style="margin-bottom:10px;"><div class="field" style="margin:0;"><label>Boş Kasa</label><input type="number" inputmode="numeric" class="input" id="gsBosKasa" value="${escapeHtml(rec.bosKasa || '')}" placeholder="0" /></div><div class="field" style="margin:0;"><label>İrsaliye</label><input type="number" inputmode="numeric" class="input" id="gsIrsaliye" value="${escapeHtml(rec.irsaliye || '')}" placeholder="0" /></div></div>
    <div class="btn-row"><button type="button" class="btn btn-danger" id="gsResetBtn">SIFIRLA</button><button type="button" class="btn btn-primary" id="gsCopyBtn">KOPYALA</button></div>
  `;
  main.querySelectorAll('[data-gssub]').forEach((b) => b.addEventListener('click', () => { state.gunSonuSubTab = b.dataset.gssub; render(); }));
  main.querySelectorAll('[data-iade-inc]').forEach((b) => b.addEventListener('click', async () => { rec.iade[b.dataset.iadeInc] = Number(rec.iade[b.dataset.iadeInc] || 0) + 1; await saveGS(); render(); }));
  main.querySelectorAll('[data-iade-dec]').forEach((b) => b.addEventListener('click', async () => { rec.iade[b.dataset.iadeDec] = Math.max(0, Number(rec.iade[b.dataset.iadeDec] || 0) - 1); await saveGS(); render(); }));
  main.querySelectorAll('[data-iade-add]').forEach((b) => b.addEventListener('click', async () => { const add = Number(main.querySelector(`[data-iade-bulk-in="${CSS.escape(b.dataset.iadeAdd)}"]`)?.value || 0); if (add > 0) { rec.iade[b.dataset.iadeAdd] = Number(rec.iade[b.dataset.iadeAdd] || 0) + add; await saveGS(); render(); } }));
  main.querySelectorAll('[data-kasa]').forEach((inp) => inp.addEventListener('input', async () => { rec.kalan[inp.dataset.kasa] = { ...(rec.kalan[inp.dataset.kasa] || {}), kasa: inp.value }; await saveGS(); }));
  main.querySelectorAll('[data-adet]').forEach((inp) => inp.addEventListener('input', async () => { rec.kalan[inp.dataset.adet] = { ...(rec.kalan[inp.dataset.adet] || {}), adet: inp.value }; await saveGS(); }));
  main.querySelector('#gsBosKasa').addEventListener('input', async (e) => { rec.bosKasa = e.target.value; await saveGS(); });
  main.querySelector('#gsIrsaliye').addEventListener('input', async (e) => { rec.irsaliye = e.target.value; await saveGS(); });
  main.querySelector('#gsResetBtn').addEventListener('click', async () => { if (!await openConfirm({ title: 'Gün Sonu sıfırla?', text: 'Alanlar temizlenecek.', confirmLabel: 'SIFIRLA', cancelLabel: 'VAZGEÇ', danger: true })) return; await deleteItem('gunSonu', rec.date); await reloadAllData(); render(); showToast('Gün Sonu sıfırlandı.'); });
  main.querySelector('#gsCopyBtn').addEventListener('click', async () => {
    const out = [], kalanLines = [], iadeLines = [];
    products.forEach((p) => {
      const k = rec.kalan[p.name];
      if (k) { const hK = String(k.kasa || '').trim() !== '' && Number(k.kasa) > 0; const hA = String(k.adet || '').trim() !== '' && Number(k.adet) > 0; if (hK && hA) kalanLines.push(`${formatTitleCaseProduct(p.name)} ${k.kasa}+${k.adet}`); else if (hK) kalanLines.push(`${formatTitleCaseProduct(p.name)} ${k.kasa}`); else if (hA) kalanLines.push(`${formatTitleCaseProduct(p.name)} ${k.adet} adet`); }
      const iv = Number(rec.iade[p.name] || 0); if (iv > 0) iadeLines.push(`${formatTitleCaseProduct(p.name)} ${iv}`);
    });
    if (kalanLines.length) out.push('KALANLAR', ...kalanLines);
    if (iadeLines.length) out.push('İADE', ...iadeLines);
    if (rec.bosKasa && Number(rec.bosKasa) > 0) out.push(`Boş Kasa ${rec.bosKasa}`);
    if (rec.irsaliye && Number(rec.irsaliye) > 0) out.push(`İrsaliye ${rec.irsaliye}`);
    if (!out.length) { showToast('Kopyalanacak veri yok.', 'warning'); return; }
    await copyText(out.join('\n')); showToast('Gün Sonu kopyalandı.');
  });
}

function renderPrim(main) {
  const existing = state.primRecords.find((r) => r.date === state.selectedDate);
  const [yr, mo] = state.primMonth.split('-').map(Number);
  const daysInMonth = new Date(yr, mo, 0).getDate();
  const monthRecords = state.primRecords.filter((r) => r.date.startsWith(state.primMonth));
  const totalCiro = monthRecords.reduce((s, r) => s + Number(r.ciro || 0), 0);
  main.innerHTML = `
    ${renderDateStrip('primDateStrip', { selectedDate: state.selectedDate, onSelectDate: (iso) => { state.selectedDate = iso; state.primMonth = iso.slice(0, 7); render(); }, onChangeWeek: (iso) => { state.selectedDate = iso; state.primMonth = iso.slice(0, 7); render(); } })}
    <div class="panel panel-pad">
      <div class="field"><label>Günlük Ciro (TL)</label><input type="number" inputmode="decimal" class="input" id="primCiroInput" value="${existing ? existing.ciro : ''}" placeholder="0" /></div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;"><span style="color:var(--text-secondary);font-size:0.86rem;">Hesaplanan Prim (%1)</span><strong id="primCalcOut" style="color:var(--accent);font-size:1.05rem;">${formatCurrencyTR(existing ? existing.ciro * 0.01 : 0)}</strong></div>
      <button type="button" class="btn btn-primary btn-block" id="primSaveBtn">Kaydet</button>
    </div>
    <div class="section-bar"><input type="month" class="input" style="width:auto;padding:5px 10px;" id="primMonthPick" value="${state.primMonth}" /></div>
    <div class="grid-2" style="margin-bottom:10px;"><div class="stat-card"><div class="stat-label">TOPLAM CİRO</div><div class="stat-value">${formatCurrencyTR(totalCiro)}</div></div><div class="stat-card"><div class="stat-label">TOPLAM PRİM</div><div class="stat-value" style="color:var(--accent);">${formatCurrencyTR(totalCiro * 0.01)}</div></div></div>
    <div class="panel">${Array.from({ length: daysInMonth }, (_, i) => {
      const dayStr = `${state.primMonth}-${String(i + 1).padStart(2, '0')}`;
      const rec = monthRecords.find((r) => r.date === dayStr);
      return `<div class="list-row" data-prim-day="${dayStr}"><span>${i + 1} ${MONTHS_TR[mo - 1]}</span><span style="font-size:0.84rem;color:${rec ? 'var(--text)' : 'var(--text-muted)'};">${rec ? `${formatCurrencyTR(rec.ciro)} • <strong style="color:var(--accent);">${formatCurrencyTR(rec.ciro * 0.01)}</strong>` : 'Kayıt yok'}</span></div>`;
    }).join('')}</div>
  `;
  const ciroInp = main.querySelector('#primCiroInput');
  ciroInp.addEventListener('input', () => { main.querySelector('#primCalcOut').textContent = formatCurrencyTR(Number(ciroInp.value || 0) * 0.01); });
  main.querySelector('#primSaveBtn').addEventListener('click', async () => {
    const ciro = Number(ciroInp.value || 0); if (!ciro || ciro <= 0) { showToast('Geçerli bir ciro girin.', 'error'); return; }
    await putItem('prim', { date: state.selectedDate, ciro, prim: ciro * 0.01, updatedAt: new Date().toISOString() });
    await reloadAllData(); showToast('Prim kaydı kaydedildi.'); render();
  });
  main.querySelector('#primMonthPick').addEventListener('change', (e) => { if (e.target.value) { state.primMonth = e.target.value; render(); } });
  main.querySelectorAll('[data-prim-day]').forEach((row) => row.addEventListener('click', async () => {
    const rec = state.primRecords.find((r) => r.date === row.dataset.primDay); if (!rec) return;
    if (!await openConfirm({ title: `${formatDateTR(rec.date)} Prim Kaydı`, text: `Ciro: ${formatCurrencyTR(rec.ciro)}\nPrim: ${formatCurrencyTR(rec.ciro * 0.01)}\n\nPrim kaydını silmek istiyor musun?`, confirmLabel: 'SİL', cancelLabel: 'VAZGEÇ', danger: true })) return;
    await deleteItem('prim', rec.date); await reloadAllData(); showToast('Prim kaydı silindi.'); render();
  }));
}

function renderKayitlar(main) {
  const rs = state.settings.recordsState;
  main.innerHTML = `<div class="segmented"><button type="button" class="seg-btn ${rs.subTab === 'sevkiyat' ? 'active' : ''}" data-ksub="sevkiyat">SEVKİYAT</button><button type="button" class="seg-btn ${rs.subTab === 'gunSonu' ? 'active' : ''}" data-ksub="gunSonu">GÜN SONU</button><button type="button" class="seg-btn ${rs.subTab === 'prim' ? 'active' : ''}" data-ksub="prim">PRİM</button></div><div id="recordsBody"></div>`;
  main.querySelectorAll('[data-ksub]').forEach((b) => b.addEventListener('click', () => { state.settings.recordsState.subTab = b.dataset.ksub; saveSettings(state.settings); state.expandedArchiveId = null; render(); }));
  const body = main.querySelector('#recordsBody');
  if (rs.subTab === 'sevkiyat') {
    const list = state.notes.filter((n) => n.packageId === state.settings.activePackageId && (n.status === 'DONE' || n.status === 'CANCELLED')).sort((a, b) => (b.statusChangedAt || '').localeCompare(a.statusChangedAt || ''));
    body.innerHTML = !list.length ? `<div class="empty-state">Kayıt bulunamadı.</div>` : list.map((n) => {
      const open = state.expandedArchiveId === n.id;
      const summary = (n.items || []).map((i) => `${i.product} ${i.qty}`).join(', ');
      return `<div class="note-card"><div class="note-card-inner"><div class="note-head" data-arch-tog="${n.id}"><span style="font-size:0.78rem;color:var(--text-secondary);">${formatDateTR(n.statusChangedAt?.slice(0, 10))}</span><span class="badge ${n.status === 'DONE' ? 'badge-done' : 'badge-cancelled'}">${n.status === 'DONE' ? 'TAMAMLANDI' : 'İPTAL EDİLDİ'}</span></div><div class="note-title" style="margin-top:4px;" data-arch-tog="${n.id}">${escapeHtml(n.storeName || 'GENEL')}</div><div class="note-sub" data-arch-tog="${n.id}">${escapeHtml(n.category)} ${n.action ? `• ${escapeHtml(n.action)}` : ''} ${summary ? `• ${escapeHtml(summary)}` : ''}</div>${open ? `<div class="note-detail archive-detail-scroll">${n.description ? `<div style="color:var(--text);margin-bottom:6px;">${escapeHtml(n.description)}</div>` : ''}<div>Oluşturulma: ${formatDateTimeTR(n.createdAt)}</div><div>Durum değişikliği: ${formatDateTimeTR(n.statusChangedAt)}</div><button type="button" class="btn btn-danger btn-sm btn-block" style="margin-top:10px;" data-arch-del="${n.id}">TAMAMEN SİL</button></div>` : ''}</div></div>`;
    }).join('');
    body.querySelectorAll('[data-arch-tog]').forEach((el) => el.addEventListener('click', () => { state.expandedArchiveId = state.expandedArchiveId === el.dataset.archTog ? null : el.dataset.archTog; render(); }));
    body.querySelectorAll('[data-arch-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!await openConfirm({ title: 'Kaydı tamamen sil?', text: 'Bu kayıt kalıcı olarak silinecek.', confirmLabel: 'TAMAMEN SİL', cancelLabel: 'VAZGEÇ', danger: true })) return;
      await deleteItem('notes', b.dataset.archDel); state.expandedArchiveId = null; await reloadAllData(); showToast('Sevkiyat kaydı silindi.'); render();
    }));
  } else if (rs.subTab === 'gunSonu') {
    const list = [...state.gunSonuRecords].sort((a, b) => b.date.localeCompare(a.date));
    body.innerHTML = !list.length ? `<div class="empty-state">Kayıt bulunamadı.</div>` : `<div class="panel">${list.map((r) => `<div class="list-row" data-gs-arch="${r.date}"><strong>${formatDateTR(r.date)}</strong><span style="color:var(--text-muted);">›</span></div>`).join('')}</div>`;
    body.querySelectorAll('[data-gs-arch]').forEach((row) => row.addEventListener('click', async () => {
      if (!await openConfirm({ title: `${formatDateTR(row.dataset.gsArch)} Gün Sonu`, text: 'Bu Gün Sonu kaydını silmek istiyor musun?', confirmLabel: 'SİL', cancelLabel: 'VAZGEÇ', danger: true })) return;
      await deleteItem('gunSonu', row.dataset.gsArch); await reloadAllData(); showToast('Gün Sonu kaydı silindi.'); render();
    }));
  } else {
    const list = [...state.primRecords].sort((a, b) => b.date.localeCompare(a.date));
    body.innerHTML = !list.length ? `<div class="empty-state">Kayıt bulunamadı.</div>` : `<div class="panel">${list.map((r) => `<div class="list-row" data-pr-arch="${r.date}"><strong>${formatDateTR(r.date)}</strong><span>${formatCurrencyTR(r.ciro)}</span></div>`).join('')}</div>`;
    body.querySelectorAll('[data-pr-arch]').forEach((row) => row.addEventListener('click', async () => {
      const rec = state.primRecords.find((r) => r.date === row.dataset.prArch); if (!rec) return;
      if (!await openConfirm({ title: `${formatDateTR(rec.date)} Prim Kaydı`, text: `Ciro: ${formatCurrencyTR(rec.ciro)}\nPrim kaydını silmek istiyor musun?`, confirmLabel: 'SİL', cancelLabel: 'VAZGEÇ', danger: true })) return;
      await deleteItem('prim', rec.date); await reloadAllData(); showToast('Prim kaydı silindi.'); render();
    }));
  }
}

function renderProfile(main) {
  const p = state.settings.profile;
  main.innerHTML = `
    <div class="section-bar"><span class="section-title">Profilim</span><button type="button" class="btn btn-sm" id="backFromProfile">Geri</button></div>
    <div class="panel panel-pad">
      <div class="field"><label>Ad</label><input type="text" class="input" id="pfFirst" value="${escapeHtml(p.firstName || '')}" /></div>
      <div class="field"><label>Soyad</label><input type="text" class="input" id="pfLast" value="${escapeHtml(p.lastName || '')}" /></div>
      <div class="field"><label>Profil Fotoğrafı</label><input type="file" accept="image/*" id="pfPhotoFile" class="input" /></div>
      <div class="btn-row">${p.photo ? `<button type="button" class="btn btn-danger" id="pfRemovePhoto">Fotoğrafı Kaldır</button>` : ''}<button type="button" class="btn btn-primary" id="pfSaveBtn">Kaydet</button></div>
    </div>
  `;
  main.querySelector('#backFromProfile').addEventListener('click', () => { state.viewMode = 'tab'; render(); });
  main.querySelector('#pfPhotoFile').addEventListener('change', (e) => { const file = e.target.files?.[0]; if (!file) return; const reader = new FileReader(); reader.onload = () => { state.settings.profile.photo = reader.result; applyThemePreferences(); render(); }; reader.readAsDataURL(file); });
  const rem = main.querySelector('#pfRemovePhoto');
  if (rem) rem.addEventListener('click', async () => { if (!await openConfirm({ title: 'Fotoğrafı kaldır?', text: 'Profil fotoğrafınız kaldırılacak.', confirmLabel: 'KALDIR', cancelLabel: 'VAZGEÇ', danger: true })) return; state.settings.profile.photo = null; saveSettings(state.settings); applyThemePreferences(); render(); });
  main.querySelector('#pfSaveBtn').addEventListener('click', () => { state.settings.profile.firstName = main.querySelector('#pfFirst').value.trim(); state.settings.profile.lastName = main.querySelector('#pfLast').value.trim(); saveSettings(state.settings); applyThemePreferences(); showToast('Profil bilgileri kaydedildi.'); });
}

function renderSettings(main) {
  const s = state.settings;
  main.innerHTML = `
    <div class="section-bar"><span class="section-title">Ayarlar</span><button type="button" class="btn btn-sm" id="backFromSettings">Geri</button></div>
    <div class="section-title" style="margin:8px 2px 6px;">1. Rota İşlemleri</div>
    <div class="panel panel-pad">
      <div class="field"><label>Aktif Rota Paketi</label><select class="select" id="setPkgSelect">${state.packages.map((p) => `<option value="${p.id}" ${p.id === s.activePackageId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}</select></div>
      <div class="btn-row"><button type="button" class="btn btn-sm" id="setNewPkgBtn">Yeni Paket</button><button type="button" class="btn btn-sm" id="setNewRouteBtn">Yeni Rota</button></div>
    </div>
    <div class="section-title" style="margin:8px 2px 6px;">2. Ürün Yönetimi</div>
    <div class="panel panel-pad"><div class="btn-row" style="flex-direction:column;"><button type="button" class="btn btn-block" data-prod-mgr="genel">GENEL ÜRÜNLER (Notlar)</button><button type="button" class="btn btn-block" data-prod-mgr="gunSonu">GÜN SONU ÜRÜNLERİ</button><button type="button" class="btn btn-block" data-prod-mgr="siparis">SİPARİŞ ÜRÜNLERİ</button></div></div>
    <div class="section-title" style="margin:8px 2px 6px;">3. Veri Yedekleme</div>
    <div class="panel">
      <button type="button" class="list-row" style="width:100%;" id="btnManualBackup"><span>Manuel Yedek Oluştur</span><span>›</span></button>
      <button type="button" class="list-row" style="width:100%;" id="btnRestoreBackup"><span>Yedekten Geri Yükle</span><span>›</span></button>
      <div class="list-row"><span>Otomatik Yedekleme</span><input type="checkbox" id="chkAutoBackup" ${s.autoBackupEnabled ? 'checked' : ''} /></div>
      <div class="list-row"><span>Sıklık (00:00 yerel saat)</span><select class="select" id="selAutoFreq" style="width:auto;padding:4px 8px;"><option value="daily" ${s.autoBackupFreq === 'daily' ? 'selected' : ''}>Günlük</option><option value="weekly" ${s.autoBackupFreq === 'weekly' ? 'selected' : ''}>Haftalık</option><option value="monthly" ${s.autoBackupFreq === 'monthly' ? 'selected' : ''}>Aylık</option></select></div>
    </div>
    <div class="panel panel-pad" style="font-size:0.8rem;color:var(--text-secondary);"><div><strong>Son Manuel Yedek:</strong> ${s.lastManualBackup ? escapeHtml(s.lastManualBackup) : 'Yok'}</div><div style="margin-top:4px;"><strong>Otomatik Yedek Sayısı:</strong> ${state.backups.length} / 12</div></div>
    <div class="section-title" style="margin:8px 2px 6px;">4. Görünüm Tercihleri</div>
    <div class="panel">
      <div class="list-row"><span>Tema</span><select class="select" id="selTheme" style="width:auto;padding:4px 8px;"><option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Koyu</option><option value="light" ${s.theme === 'light' ? 'selected' : ''}>Açık</option></select></div>
      <div class="list-row"><span>Vurgu Rengi</span><input type="color" id="inpAccent" value="${escapeHtml(s.accentColor || '#00a884')}" style="width:38px;height:28px;border:none;background:none;" /></div>
      <div class="list-row"><span>Yazı Boyutu</span><select class="select" id="selFont" style="width:auto;padding:4px 8px;"><option value="small" ${s.fontSize === 'small' ? 'selected' : ''}>Küçük</option><option value="normal" ${s.fontSize === 'normal' ? 'selected' : ''}>Normal</option><option value="large" ${s.fontSize === 'large' ? 'selected' : ''}>Büyük</option></select></div>
      <div class="list-row"><span>Animasyonlar</span><input type="checkbox" id="chkAnim" ${s.animations ? 'checked' : ''} /></div>
      <div class="list-row"><span>Yüksek Kontrast</span><input type="checkbox" id="chkContrast" ${s.highContrast ? 'checked' : ''} /></div>
      <div class="list-row"><span>Ekranı Açık Tut</span><input type="checkbox" id="chkWake" ${s.wakeLock ? 'checked' : ''} /></div>
      <div class="list-row"><span>Haptik Geri Bildirim</span><input type="checkbox" id="chkHaptic" ${s.haptics ? 'checked' : ''} /></div>
    </div>
    <div class="section-title" style="margin:8px 2px 6px;">5. Açılış Ekranı</div>
    <div class="panel panel-pad"><select class="select" id="selStartTab"><option value="rotalar" ${s.startTab === 'rotalar' ? 'selected' : ''}>Rotalar</option><option value="notlar" ${s.startTab === 'notlar' ? 'selected' : ''}>Notlar</option><option value="siparis" ${s.startTab === 'siparis' ? 'selected' : ''}>Sipariş</option><option value="gunSonu" ${s.startTab === 'gunSonu' ? 'selected' : ''}>Gün Sonu</option><option value="prim" ${s.startTab === 'prim' ? 'selected' : ''}>Prim</option><option value="kayitlar" ${s.startTab === 'kayitlar' ? 'selected' : ''}>Kayıtlar</option></select></div>
    <div class="section-title" style="margin:8px 2px 6px;">6. Uygulama Bilgileri</div>
    <div class="panel panel-pad" style="font-size:0.84rem;color:var(--text-secondary);"><div><strong>Sürüm:</strong> ${APP_VERSION}</div><div><strong>Geliştirici / Teşekkürler:</strong> VA</div><div><strong>Geri Bildirim:</strong> <a href="mailto:volkannofficiall@gmail.com" style="color:var(--info);">volkannofficiall@gmail.com</a></div></div>
    <button type="button" class="btn btn-danger btn-block" style="margin-top:12px;" id="btnWipeAll">TÜM UYGULAMA VERİLERİNİ SİL</button>
  `;
  main.querySelector('#backFromSettings').addEventListener('click', () => { state.viewMode = 'tab'; render(); });
  main.querySelector('#setPkgSelect').addEventListener('change', (e) => { state.settings.activePackageId = e.target.value; saveSettings(state.settings); state.activeRouteId = getActiveRoutes()[0]?.id || null; showToast('Aktif paket değiştirildi.'); });
  main.querySelector('#setNewPkgBtn').addEventListener('click', async () => { const name = prompt('Yeni paket adı:'); if (!name?.trim()) return; const pkgId = uid('pkg'); await putItem('packages', { id: pkgId, name: name.trim(), createdAt: new Date().toISOString() }); await putItem('routes', { id: uid('rt'), packageId: pkgId, name: 'A ROTASI', order: 0 }); await putItem('routes', { id: uid('rt'), packageId: pkgId, name: 'B ROTASI', order: 1 }); await reloadAllData(); showToast('Yeni paket oluşturuldu.'); render(); });
  main.querySelector('#setNewRouteBtn').addEventListener('click', async () => { const name = prompt('Yeni rota adı:'); if (!name?.trim()) return; await putItem('routes', { id: uid('rt'), packageId: state.settings.activePackageId, name: name.trim(), order: getActiveRoutes().length }); await reloadAllData(); showToast('Rota eklendi.'); render(); });
  main.querySelectorAll('[data-prod-mgr]').forEach((b) => b.addEventListener('click', () => openProductManager(b.dataset.prodMgr)));
  main.querySelector('#btnManualBackup').addEventListener('click', async () => {
    try {
      const snap = await exportAllDataSnapshot(state.settings);
      const fname = `${sanitizeFilename(getActivePackage()?.name || 'sevkiyat')}_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.json`;
      if (await downloadOrShareJSON(fname, snap)) { state.settings.lastManualBackup = `${formatDateTimeTR(new Date().toISOString())} (${fname})`; saveSettings(state.settings); showToast('Yedek oluşturuldu.'); render(); }
    } catch (_) { showToast('Yedek oluşturulamadı. Tekrar deneyin.', 'error'); }
  });
  main.querySelector('#btnRestoreBackup').addEventListener('click', () => document.getElementById('restoreFileInput').click());
  main.querySelector('#chkAutoBackup').addEventListener('change', (e) => { state.settings.autoBackupEnabled = e.target.checked; saveSettings(state.settings); });
  main.querySelector('#selAutoFreq').addEventListener('change', (e) => { state.settings.autoBackupFreq = e.target.value; saveSettings(state.settings); });
  main.querySelector('#selTheme').addEventListener('change', (e) => { state.settings.theme = e.target.value; saveSettings(state.settings); applyThemePreferences(); });
  main.querySelector('#inpAccent').addEventListener('input', (e) => { state.settings.accentColor = e.target.value; saveSettings(state.settings); applyThemePreferences(); });
  main.querySelector('#selFont').addEventListener('change', (e) => { state.settings.fontSize = e.target.value; saveSettings(state.settings); applyThemePreferences(); });
  main.querySelector('#chkAnim').addEventListener('change', (e) => { state.settings.animations = e.target.checked; saveSettings(state.settings); applyThemePreferences(); });
  main.querySelector('#chkContrast').addEventListener('change', (e) => { state.settings.highContrast = e.target.checked; saveSettings(state.settings); applyThemePreferences(); });
  main.querySelector('#chkWake').addEventListener('change', async (e) => { state.settings.wakeLock = e.target.checked; saveSettings(state.settings); const active = await updateWakeLock(e.target.checked); if (e.target.checked && !active) showToast('Bu cihazda ekranı açık tutma desteklenmiyor.', 'warning'); });
  main.querySelector('#chkHaptic').addEventListener('change', (e) => { state.settings.haptics = e.target.checked; saveSettings(state.settings); });
  main.querySelector('#selStartTab').addEventListener('change', (e) => { state.settings.startTab = e.target.value; saveSettings(state.settings); });
  main.querySelector('#btnWipeAll').addEventListener('click', async () => {
    if (!await openConfirm({ title: 'Tüm verileri sil? (1/2)', text: 'Kalıcı veriler silinecek. Otomatik yedekler korunur.', confirmLabel: 'DEVAM ET', cancelLabel: 'VAZGEÇ', danger: true })) return;
    if (!await openConfirm({ title: 'Son Onay (2/2)', text: 'Bu işlem geri alınamaz.', confirmLabel: 'KALICI SİL', cancelLabel: 'VAZGEÇ', danger: true })) return;
    await wipeAllAppDataKeepBackups(); state.settings = loadSettings(); await seedInitialDataIfEmpty(); await reloadAllData(); state.viewMode = 'tab'; showToast('Veriler silindi ve ilk kurulum yenilendi.'); applyThemePreferences(); render();
  });
}

function openProductManager(group) {
  const titles = { genel: 'GENEL ÜRÜNLER', gunSonu: 'GÜN SONU ÜRÜNLERİ', siparis: 'SİPARİŞ ÜRÜNLERİ' };
  const root = document.getElementById('overlayRoot');
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop sheet-mode';
  const draw = () => {
    const list = getProducts(group);
    backdrop.innerHTML = `<div class="bottom-sheet"><div class="sheet-handle"></div><div class="sheet-header">${titles[group]}</div><div class="sheet-body"><div class="btn-row" style="margin-bottom:10px;"><input type="text" class="input" id="pmNewName" placeholder="Yeni ürün adı" /><button type="button" class="btn btn-primary" id="pmAddBtn" style="flex:0;">Ekle</button></div><div class="panel">${list.map((p) => `<div class="list-row"><span style="flex:1;">${escapeHtml(p.name)}</span><button type="button" class="btn btn-sm" data-pm-edit="${p.id}">Düzenle</button><button type="button" class="btn btn-danger btn-sm" data-pm-del="${p.id}">Sil</button></div>`).join('')}</div></div><div class="sheet-footer"><button type="button" class="btn btn-primary" id="pmClose">Kapat</button></div></div>`;
    backdrop.querySelector('#pmClose').addEventListener('click', () => { backdrop.remove(); render(); });
    backdrop.querySelector('#pmAddBtn').addEventListener('click', async () => { const val = backdrop.querySelector('#pmNewName').value.trim(); if (!val) return; await putItem('products', { id: uid('prd'), group, name: val, order: list.length }); await reloadAllData(); draw(); });
    backdrop.querySelectorAll('[data-pm-edit]').forEach((b) => b.addEventListener('click', async () => { const prod = list.find((p) => p.id === b.dataset.pmEdit); const val = prompt('Yeni ürün adı:', prod.name); if (!val?.trim()) return; prod.name = val.trim(); await putItem('products', prod); await reloadAllData(); draw(); }));
    backdrop.querySelectorAll('[data-pm-del]').forEach((b) => b.addEventListener('click', async () => { if (!await openConfirm({ title: 'Ürünü sil?', text: 'Bu ürün listeden kaldırılacak.', confirmLabel: 'SİL', cancelLabel: 'VAZGEÇ', danger: true })) return; await deleteItem('products', b.dataset.pmDel); await reloadAllData(); draw(); }));
  };
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) { backdrop.remove(); render(); } });
  root.appendChild(backdrop); draw();
}

async function boot() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  document.getElementById('restoreFileInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
    if (!await openConfirm({ title: 'Yedekten geri yükle?', text: 'Mevcut veriler yedek ile değiştirilecek.', confirmLabel: 'GERİ YÜKLE', cancelLabel: 'VAZGEÇ', danger: true })) return;
    try { await restoreSnapshotAtomically(JSON.parse(await file.text())); state.settings = loadSettings(); await reloadAllData(); applyThemePreferences(); showToast('Yedek başarıyla geri yüklendi.'); render(); }
    catch (_) { showToast('Geçersiz veya bozuk yedek dosyası.', 'error'); }
  });
  document.querySelectorAll('#bottomNav .nav-tab').forEach((btn) => btn.addEventListener('click', () => { state.viewMode = 'tab'; state.activeTab = btn.dataset.tab; triggerHaptic(state.settings.haptics); render(); }));
  const popover = document.getElementById('profilePopover');
  document.getElementById('profileMenuBtn').addEventListener('click', (e) => { e.stopPropagation(); popover.hidden = !popover.hidden; });
  document.addEventListener('click', (e) => { if (!popover.hidden && !popover.contains(e.target)) popover.hidden = true; });
  document.getElementById('openProfileBtn').addEventListener('click', () => { popover.hidden = true; state.viewMode = 'profile'; render(); });
  document.getElementById('openSettingsBtn').addEventListener('click', () => { popover.hidden = true; state.viewMode = 'settings'; render(); });

  try {
    const defaultPkgId = await seedInitialDataIfEmpty();
    if (!state.settings.activePackageId) { state.settings.activePackageId = defaultPkgId; saveSettings(state.settings); }
    await reloadAllData();
    state.activeTab = state.settings.startTab || 'notlar';
    applyThemePreferences();
    render();
    await checkMissedAutoBackup();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { updateWakeLock(state.settings.wakeLock); checkMissedAutoBackup(); } });
  } catch (err) {
    await logError('boot', err?.message);
    document.getElementById('mainContent').innerHTML = `<div class="empty-state">Veriler yüklenirken bir hata oluştu. Lütfen sayfayı yenileyin.</div>`;
  }
}

boot();
