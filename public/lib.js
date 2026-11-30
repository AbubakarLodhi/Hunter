// Shared helpers: icons, escaping, formatting, API calls, toasts, modal.

const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  board: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>',
  sliders: '<path d="M20 7h-9"/><path d="M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  sparkles: '<path d="M12 3 13.9 8.8 20 10.5l-6.1 1.8L12 18l-1.9-5.7L4 10.5l6.1-1.7Z"/><path d="M19 3v4"/><path d="M21 5h-4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  note: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/>',
  bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
  money: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>',
  building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18"/>',
  briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 15.7-6L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.7 6L3 16"/><path d="M8 16H3v5"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1"/><path d="M12 18v4"/>',
  volume: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>',
  volumeOff: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  play: '<path d="M7 4v16l13-8Z"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  next: '<path d="m5 4 10 8-10 8Z"/><path d="M19 5v14"/>',
  prev: '<path d="m19 20-10-8 10-8Z"/><path d="M5 19V5"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
};

export const icon = (name, cls = '') =>
  `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

export function hydrateIcons(root = document) {
  root.querySelectorAll('i[data-icon]').forEach((el) => { el.outerHTML = icon(el.dataset.icon); });
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function ago(iso) {
  if (!iso) return '';
  const mins = Math.floor((Date.now() - new Date(iso)) / 60000);
  if (mins < 60) return mins <= 1 ? 'just now' : `${mins}m ago`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return d === 1 ? 'yesterday' : `${d}d ago`;
  const m = Math.floor(d / 30);
  return m < 12 ? `${m}mo ago` : `${Math.floor(m / 12)}y ago`;
}

export const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';

export const MODE = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site' };
export const STATUS = { saved: 'Saved', applied: 'Applied', interview: 'Interview', offer: 'Offer', rejected: 'Rejected' };

// Deterministic, muted color per company for the letter avatar.
export function avatar(name = '?', size = '') {
  const s = String(name).trim() || '?';
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const letters = s.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return `<span class="avatar ${size}" style="--h:${h}">${esc(letters)}</span>`;
}

export const scoreClass = (n) => (n >= 70 ? 'hi' : n >= 45 ? 'mid' : 'lo');

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export function toast(message, kind = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `${icon(kind === 'error' ? 'alert' : 'check')}<span>${esc(message)}</span>`;
  document.getElementById('toasts').append(el);
  setTimeout(() => el.classList.add('out'), 3200);
  setTimeout(() => el.remove(), 3600);
}

// ---------- modal ----------
const modal = () => document.getElementById('modal');
let onClose = null;

export function openModal(html, { wide = false, closable = true, onClose: cb } = {}) {
  const card = document.getElementById('modalCard');
  card.className = `modal-card ${wide ? 'wide' : ''}`;
  card.innerHTML = `${closable ? `<button class="icon-btn modal-x" data-close aria-label="Close">${icon('x')}</button>` : ''}${html}`;
  modal().hidden = false;
  modal().dataset.closable = closable ? '1' : '';
  onClose = cb || null;
  return card;
}

export function setModalClosable(closable) {
  modal().dataset.closable = closable ? '1' : '';
  const card = document.getElementById('modalCard');
  if (closable && !card.querySelector('.modal-x')) {
    card.insertAdjacentHTML('afterbegin', `<button class="icon-btn modal-x" data-close aria-label="Close">${icon('x')}</button>`);
  }
}

export function closeModal() {
  if (modal().hidden) return;
  modal().hidden = true;
  document.getElementById('modalCard').innerHTML = '';
  const cb = onClose;
  onClose = null;
  cb?.();
}

document.addEventListener('click', (e) => {
  const m = modal();
  if (m.hidden || !m.dataset.closable) return;
  if (e.target === m || e.target.closest('[data-close]')) closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !modal().hidden && modal().dataset.closable) closeModal();
});

// ---------- Styled dropdowns ----------
// Every <select> inside a `.select` wrapper gets a custom button + menu that matches the app.
// The native <select> stays in the DOM (hidden) and keeps the value, so forms and change
// listeners keep working unchanged.

let openMenu = null;

function closeMenu({ focus = false } = {}) {
  if (!openMenu) return;
  const { menu, trigger } = openMenu;
  menu.remove();
  trigger.setAttribute('aria-expanded', 'false');
  trigger.closest('.select')?.classList.remove('open');
  if (focus) trigger.focus();
  openMenu = null;
}

function labelOf(select) {
  return select.options[select.selectedIndex]?.textContent ?? '';
}

function enhanceSelect(select) {
  if (select.dataset.enhanced) return;
  select.dataset.enhanced = '1';
  const wrap = select.closest('.select');
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'dd-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  if (select.id) trigger.id = `${select.id}-dd`;
  const leadingIcon = wrap.firstElementChild?.tagName === 'svg';
  if (leadingIcon) wrap.classList.add('has-icon');
  const sync = () => { trigger.textContent = labelOf(select); };
  sync();
  select.after(trigger);
  select.addEventListener('change', sync);
  select.tabIndex = -1;

  const open = () => {
    if (openMenu?.select === select) return closeMenu();
    closeMenu();
    sync();
    const menu = document.createElement('div');
    menu.className = 'dd-menu';
    menu.setAttribute('role', 'listbox');
    menu.innerHTML = [...select.options].map((o, i) => `
      <button type="button" role="option" class="dd-option ${o.selected ? 'on' : ''}" data-i="${i}" aria-selected="${o.selected}" ${o.disabled ? 'disabled' : ''}>
        <span>${esc(o.textContent)}</span>${o.selected ? icon('check') : ''}
      </button>`).join('');
    document.body.append(menu);

    // Position under (or above) the trigger, never clipped by scrolling panels or modals.
    const r = trigger.getBoundingClientRect();
    const width = Math.max(r.width, 180);
    const below = window.innerHeight - r.bottom;
    menu.style.minWidth = `${width}px`;
    menu.style.left = `${Math.min(r.left, window.innerWidth - width - 8)}px`;
    if (below < Math.min(menu.offsetHeight, 300) + 12 && r.top > below) {
      menu.style.bottom = `${window.innerHeight - r.top + 6}px`;
      menu.classList.add('up');
    } else {
      menu.style.top = `${r.bottom + 6}px`;
    }

    trigger.setAttribute('aria-expanded', 'true');
    wrap.classList.add('open');
    openMenu = { menu, trigger, select, top: r.top };
    (menu.querySelector('.dd-option.on') || menu.querySelector('.dd-option'))?.focus({ preventScroll: true });

    menu.addEventListener('click', (e) => {
      const opt = e.target.closest('.dd-option');
      if (!opt || opt.disabled) return;
      const i = Number(opt.dataset.i);
      const changed = select.selectedIndex !== i;
      select.selectedIndex = i;
      closeMenu({ focus: true });
      if (changed) select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    menu.addEventListener('keydown', (e) => {
      const opts = [...menu.querySelectorAll('.dd-option:not([disabled])')];
      const at = opts.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); opts[Math.min(opts.length - 1, at + 1)]?.focus({ preventScroll: true }); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); opts[Math.max(0, at - 1)]?.focus({ preventScroll: true }); }
      else if (e.key === 'Home') { e.preventDefault(); opts[0]?.focus(); }
      else if (e.key === 'End') { e.preventDefault(); opts.at(-1)?.focus(); }
      else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); closeMenu({ focus: true }); }
    });
  };

  trigger.addEventListener('click', (e) => { e.stopPropagation(); open(); });
  trigger.addEventListener('keydown', (e) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); open(); }
  });
}

export function enhanceSelects(root = document) {
  root.querySelectorAll('.select select:not([data-enhanced])').forEach(enhanceSelect);
}

document.addEventListener('click', (e) => { if (openMenu && !openMenu.menu.contains(e.target)) closeMenu(); });
window.addEventListener('resize', () => closeMenu());
// Close when the page under the menu scrolls (but not when the menu's own list scrolls).
document.addEventListener('scroll', (e) => {
  if (!openMenu || openMenu.menu.contains(e.target)) return;
  const r = openMenu.trigger.getBoundingClientRect();
  if (Math.abs(r.top - openMenu.top) > 2) closeMenu();
}, true);

// Enhance selects in anything the views render later.
new MutationObserver(() => enhanceSelects()).observe(document.body, { childList: true, subtree: true });
