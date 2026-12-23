export const MONTHS_TR = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'
];

export const DAYS_SHORT_TR = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];

export function toISODate(date = new Date()) {
  const d = new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function fromISODate(iso) {
  if (!iso) return new Date();
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function formatDateTR(iso) {
  if (!iso) return '';
  const d = fromISODate(iso);
  return `${d.getDate()} ${MONTHS_TR[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatDateTimeTR(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()} ${MONTHS_TR[d.getMonth()]} ${d.getFullYear()}, ${hh}:${mm}`;
}

export function formatCurrencyTR(amount) {
  const num = Number(amount || 0);
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(num);
}

export function formatTitleCaseProduct(name) {
  const lower = String(name || '').toLocaleLowerCase('tr-TR');
  if (!lower) return '';
  return lower.charAt(0).toLocaleUpperCase('tr-TR') + lower.slice(1);
}

export function getMondayOfWeek(dateOrIso) {
  const d = typeof dateOrIso === 'string' ? fromISODate(dateOrIso) : new Date(dateOrIso);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function getMonSatWeek(dateOrIso) {
  const monday = getMondayOfWeek(dateOrIso);
  const days = [];
  for (let i = 0; i < 6; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    days.push(toISODate(d));
  }
  return days;
}

export function formatWeekRangeTR(dateOrIso) {
  const days = getMonSatWeek(dateOrIso);
  const start = fromISODate(days[0]);
  const end = fromISODate(days[5]);
  if (start.getMonth() === end.getMonth()) {
    return `${start.getDate()}–${end.getDate()} ${MONTHS_TR[end.getMonth()]} ${end.getFullYear()}`;
  }
  return `${start.getDate()} ${MONTHS_TR[start.getMonth()]} – ${end.getDate()} ${MONTHS_TR[end.getMonth()]}`;
}

export function sanitizeFilename(str) {
  return String(str || 'yedek')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function showToast(message, type = 'success', persistent = false) {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.innerHTML = `<span>${escapeHtml(message)}</span>${persistent ? '<button type="button" class="toast-close" aria-label="Kapat">×</button>' : ''}`;
  if (persistent) {
    el.querySelector('.toast-close').addEventListener('click', () => el.remove());
  } else {
    setTimeout(() => el.remove(), 2600);
  }
  container.appendChild(el);
}

export function triggerHaptic(enabled) {
  if (!enabled) return;
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    navigator.vibrate(12);
  }
}

export function openConfirm({ title, text, confirmLabel = 'Onayla', cancelLabel = 'Vazgeç', danger = false }) {
  return new Promise((resolve) => {
    const root = document.getElementById('overlayRoot');
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true">
        <div style="font-weight:700;font-size:1.02rem;margin-bottom:8px;">${escapeHtml(title)}</div>
        <div style="font-size:0.88rem;color:var(--text-secondary);margin-bottom:16px;white-space:pre-line;">${escapeHtml(text)}</div>
        <div class="btn-row">
          <button type="button" class="btn" data-act="cancel">${escapeHtml(cancelLabel)}</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="confirm">${escapeHtml(confirmLabel)}</button>
        </div>
      </div>
    `;
    const finish = (val) => { backdrop.remove(); resolve(val); };
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) finish(false); });
    backdrop.querySelector('[data-act="cancel"]').addEventListener('click', () => finish(false));
    backdrop.querySelector('[data-act="confirm"]').addEventListener('click', () => finish(true));
    root.appendChild(backdrop);
  });
}

let wakeLockSentinel = null;
export async function updateWakeLock(enabled) {
  if (!('wakeLock' in navigator)) return false;
  try {
    if (enabled && document.visibilityState === 'visible') {
      if (!wakeLockSentinel) {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; });
      }
      return true;
    } else if (wakeLockSentinel) {
      await wakeLockSentinel.release();
      wakeLockSentinel = null;
    }
    return false;
  } catch (_) {
    return false;
  }
}

export async function downloadOrShareJSON(filename, obj) {
  const json = JSON.stringify(obj, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const file = new File([blob], filename, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return true; } catch (err) {
      if (err && err.name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
