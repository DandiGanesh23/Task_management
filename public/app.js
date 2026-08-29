'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const debounce = (fn, ms = 300) => {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
};

function parseDay(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function dayDiff(s) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((parseDay(s) - today) / 86_400_000);
}

function dueLabel(s) {
  const diff = dayDiff(s);
  const d = parseDay(s);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const short = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (diff < -1) return `${short} · ${Math.abs(diff)}d overdue`;
  if (diff === -1) return 'Yesterday · overdue';
  if (diff === 0) return 'Due today';
  if (diff === 1) return 'Tomorrow';
  if (diff <= 6) return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return sameYear ? short : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function dueClass(task) {
  if (!task.dueDate) return 'none';
  if (task.completed) return 'done';
  const diff = dayDiff(task.dueDate);
  if (diff < 0) return 'overdue';
  if (diff === 0) return 'today';
  return 'upcoming';
}

async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    const err = new Error('Could not reach the server. Is it running? (npm start)');
    err.network = true;
    throw err;
  }

  let data = null;
  try {
    data = await res.json();
  } catch {

  }

  if (!res.ok) {
    const message = data?.error?.message || `Request failed (${res.status} ${res.statusText})`;
    const err = new Error(message);
    err.status = res.status;
    err.fields = data?.error?.fields || null;
    throw err;
  }
  return data;
}

const state = {
  view: 'all',
  priority: null,
  category: null,
  search: '',
  sort: 'created_desc',
  tasks: [],
  counts: null,
  loaded: false,
  error: false,
};

const els = {
  sidebar: $('#sidebar'),
  backdrop: $('#backdrop'),
  menuBtn: $('#menuBtn'),
  sidebarClose: $('#sidebarClose'),
  viewList: $('#viewList'),
  priorityList: $('#priorityList'),
  categoryList: $('#categoryList'),
  categoryEmpty: $('#categoryEmpty'),
  searchInput: $('#searchInput'),
  sortSelect: $('#sortSelect'),
  addBtn: $('#addBtn'),
  activeFilters: $('#activeFilters'),
  taskList: $('#taskList'),
  listFooter: $('#listFooter'),
  ringFill: $('#ringFill'),
  ringValue: $('#ringValue'),
  progressFill: $('#progressFill'),
  statsHeadline: $('#statsHeadline'),
  statsSub: $('#statsSub'),
  statTotal: $('#statTotal'),
  statActive: $('#statActive'),
  statCompleted: $('#statCompleted'),
  statOverdue: $('#statOverdue'),
  statPills: $$('.stat-pill'),
  themeToggle: $('#themeToggle'),
  taskModal: $('#taskModal'),
  taskForm: $('#taskForm'),
  taskModalTitle: $('#taskModalTitle'),
  taskModalClose: $('#taskModalClose'),
  taskCancelBtn: $('#taskCancelBtn'),
  taskSubmitBtn: $('#taskSubmitBtn'),
  fTitle: $('#fTitle'),
  fDesc: $('#fDesc'),
  fDue: $('#fDue'),
  fCategory: $('#fCategory'),
  categoryOptions: $('#categoryOptions'),
  confirmModal: $('#confirmModal'),
  confirmTitle: $('#confirmTitle'),
  confirmText: $('#confirmText'),
  confirmOk: $('#confirmOk'),
  confirmCancel: $('#confirmCancel'),
  toasts: $('#toasts'),
};

const ICON = {
  cal: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
  tag: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.83z"/><path d="M7 7h.01"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6M14 11v6"/></svg>',
  x: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  alert: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>',
  inbox: '<svg viewBox="0 0 24 24" width="46" height="46" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>',
  searchX: '<svg viewBox="0 0 24 24" width="46" height="46" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/><path d="M8 9l6 6M14 9l-6 6"/></svg>',
  circle: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>',
};

const TOAST_ICON = {
  success: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="M22 4L12 14.01l-3-3"/></svg>',
  error: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>',
  info: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>',
};

function toast(type, message) {
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `<span class="toast-ico">${TOAST_ICON[type] || TOAST_ICON.info}</span><span>${esc(message)}</span>`;
  els.toasts.appendChild(el);

  while (els.toasts.children.length > 4) els.toasts.firstChild.remove();

  const dismiss = () => {
    if (!el.isConnected) return;
    el.classList.add('out');
    setTimeout(() => el.remove(), 260);
  };
  el.addEventListener('click', dismiss);
  setTimeout(dismiss, 3600);
}

function buildQuery() {
  const p = new URLSearchParams();
  p.set('view', state.view);
  if (state.priority) p.set('priority', state.priority);
  if (state.category) p.set('category', state.category);
  if (state.search.trim()) p.set('search', state.search.trim());
  p.set('sort', state.sort);
  return p.toString();
}

async function refresh({ animate = false } = {}) {
  try {
    const data = await api(`/api/tasks?${buildQuery()}`);
    state.tasks = data.tasks;
    state.counts = data.counts;
    state.loaded = true;
    state.error = false;
  } catch (err) {
    state.error = true;
    if (!state.loaded) toast('error', err.message);
  }
  render({ animate });
}

const VIEW_LABELS = { all: 'All tasks', active: 'Active', completed: 'Completed', overdue: 'Overdue' };
const RING_LENGTH = 2 * Math.PI * 40;

function render({ animate = false } = {}) {
  renderStats();
  renderSidebar();
  renderFilterChips();
  renderList(animate);
  renderFooter();
  renderCategoryOptions();
}

function renderStats() {
  const c = state.counts;
  if (!c) return;

  const pct = c.total ? Math.round((c.completed / c.total) * 100) : 0;

  els.ringValue.textContent = `${pct}%`;
  els.ringFill.style.strokeDashoffset = String(RING_LENGTH * (1 - pct / 100));
  els.ringFill.style.stroke = pct === 100 && c.total > 0 ? 'var(--success)' : 'var(--accent)';
  els.progressFill.style.width = `${pct}%`;

  els.statsHeadline.textContent =
    c.total === 0 ? 'No tasks yet'
    : `${c.completed} of ${c.total} task${c.total === 1 ? '' : 's'} completed`;

  els.statsSub.textContent =
    c.total === 0 ? 'Add your first task to get organised.'
    : pct === 100 ? 'All done — great work! 🎉'
    : c.overdue > 0 ? `⚠ ${c.overdue} task${c.overdue === 1 ? ' is' : 's are'} overdue.`
    : `${c.active} task${c.active === 1 ? '' : 's'} to go — keep it up!`;

  els.statTotal.textContent = c.total;
  els.statActive.textContent = c.active;
  els.statCompleted.textContent = c.completed;
  els.statOverdue.textContent = c.overdue;

  els.statPills.forEach((pill) => pill.classList.toggle('active', pill.dataset.view === state.view));
}

function renderSidebar() {
  const c = state.counts;
  if (!c) return;

  $('#count-total').textContent = c.total;
  $('#count-active').textContent = c.active;
  $('#count-completed').textContent = c.completed;
  $('#count-overdue').textContent = c.overdue;
  $('#count-high').textContent = c.priority.high;
  $('#count-medium').textContent = c.priority.medium;
  $('#count-low').textContent = c.priority.low;

  $$('#viewList .side-item').forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));
  $$('#priorityList .side-item').forEach((b) => b.classList.toggle('active', b.dataset.priority === state.priority));

  els.categoryList.innerHTML = c.categories
    .map(
      (cat) => `
      <li>
        <button class="side-item ${state.category && state.category.toLowerCase() === cat.name.toLowerCase() ? 'active' : ''}"
                data-category="${esc(cat.name)}">
          ${ICON.tag.replace('width="12" height="12"', 'width="14" height="14"')}
          <span>${esc(cat.name)}</span>
          <span class="count">${cat.count}</span>
        </button>
      </li>`
    )
    .join('');
  els.categoryEmpty.hidden = c.categories.length > 0;
}

function renderFilterChips() {
  const chips = [];

  if (state.view !== 'all') {
    chips.push(`<button class="chip-btn" data-remove="view">${ICON.x}<b>View:</b> ${VIEW_LABELS[state.view]}</button>`);
  }
  if (state.priority) {
    chips.push(`<button class="chip-btn" data-remove="priority">${ICON.x}<b>Priority:</b> ${state.priority}</button>`);
  }
  if (state.category) {
    chips.push(`<button class="chip-btn" data-remove="category">${ICON.x}<b>Category:</b> ${esc(state.category)}</button>`);
  }
  if (state.search.trim()) {
    chips.push(`<button class="chip-btn" data-remove="search">${ICON.x}<b>Search:</b> “${esc(state.search.trim())}”</button>`);
  }

  els.activeFilters.innerHTML = chips.join('');
  els.activeFilters.hidden = chips.length === 0;
}

function taskCardHTML(t, i) {
  const checked = t.completed ? 'checked' : '';
  const priorityChip = `<span class="chip-priority ${t.priority}">${t.priority}</span>`;

  const dueBadge = t.completed
    ? `<span class="badge due done">${ICON.check}Completed</span>`
    : t.dueDate
      ? `<span class="badge due ${dueClass(t)}">${ICON.cal}${esc(dueLabel(t.dueDate))}</span>`
      : '';

  const catBadge = `<span class="badge cat">${ICON.tag}${esc(t.category)}</span>`;

  const desc = t.description
    ? `<p class="task-desc">${esc(t.description)}</p>`
    : '';

  return `
    <article class="task-card ${t.completed ? 'completed' : ''}" data-id="${t.id}" style="--i:${i}">
      <label class="task-check">
        <input type="checkbox" ${checked} aria-label="Mark “${esc(t.title)}” as ${t.completed ? 'active' : 'completed'}">
        <span class="box"><svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg></span>
      </label>
      <div class="task-body">
        <div class="task-title-row">
          <h3 class="task-title">${esc(t.title)}</h3>
          ${priorityChip}
        </div>
        ${desc}
        <div class="task-meta">${dueBadge}${catBadge}</div>
      </div>
      <div class="task-actions">
        <button class="icon-btn edit-btn" title="Edit task" aria-label="Edit “${esc(t.title)}”">${ICON.pencil}</button>
        <button class="icon-btn delete-btn" title="Delete task" aria-label="Delete “${esc(t.title)}”">${ICON.trash}</button>
      </div>
    </article>`;
}

function renderList(animate) {
  const list = els.taskList;

  if (!state.loaded && !state.error) {
    list.innerHTML = '<div class="skeleton-card"></div>'.repeat(4);
    return;
  }

  if (state.error && !state.loaded) {
    list.innerHTML = `
      <div class="empty error-state">
        <span class="empty-ico">${ICON.alert}</span>
        <h3>Couldn't load tasks</h3>
        <p>The server didn't respond. Make sure it's running (<code>npm start</code>) and try again.</p>
        <button class="btn btn-primary" data-action="retry">Retry</button>
      </div>`;
    return;
  }

  if (state.tasks.length === 0) {
    const filtered = state.view !== 'all' || state.priority || state.category || state.search.trim();
    if (filtered) {
      list.innerHTML = `
        <div class="empty">
          <span class="empty-ico">${ICON.searchX}</span>
          <h3>No matching tasks</h3>
          <p>No tasks match your current filters or search. Try adjusting or clearing them.</p>
          <button class="btn btn-ghost" data-action="clear-filters">Clear all filters</button>
        </div>`;
    } else {
      list.innerHTML = `
        <div class="empty">
          <span class="empty-ico">${ICON.inbox}</span>
          <h3>Nothing here yet</h3>
          <p>Capture what needs to get done — add your first task and stay on top of things.</p>
          <button class="btn btn-primary" data-action="add-first">Add your first task</button>
        </div>`;
    }
    return;
  }

  list.classList.toggle('anim', !!animate);
  list.innerHTML = state.tasks.map((t, i) => taskCardHTML(t, i)).join('');
  if (animate) setTimeout(() => list.classList.remove('anim'), 800);
}

function renderFooter() {
  const c = state.counts;
  if (!c || state.error) {
    els.listFooter.innerHTML = '';
    return;
  }

  const shown = state.tasks.length;
  const filtered = state.view !== 'all' || state.priority || state.category || state.search.trim();
  const left = filtered
    ? `Showing <b>${shown}</b> of ${c.total} task${c.total === 1 ? '' : 's'}`
    : `<b>${shown}</b> task${shown === 1 ? '' : 's'}`;

  const clearBtn =
    c.completed > 0
      ? `<button class="link-btn" data-action="clear-completed">Clear completed (${c.completed})</button>`
      : '';

  els.listFooter.innerHTML = `<span>${left}</span>${clearBtn}`;
}

function renderCategoryOptions() {
  const c = state.counts;
  if (!c) return;
  els.categoryOptions.innerHTML = c.categories
    .map((cat) => `<option value="${esc(cat.name)}"></option>`)
    .join('');
}

function taskById(id) {
  return state.tasks.find((t) => t.id === Number(id));
}

async function toggleTask(id, completed) {
  const t = taskById(id);
  if (!t) return;

  t.completed = completed;
  render();

  try {
    await api(`/api/tasks/${id}`, { method: 'PATCH', body: { completed } });
    await refresh();
    if (completed) toast('success', 'Task completed — nice!');
  } catch (err) {
    t.completed = !completed;
    render();
    toast('error', err.message);
  }
}

async function deleteTask(id) {
  try {
    const data = await api(`/api/tasks/${id}`, { method: 'DELETE' });
    toast('success', `Deleted “${data.deleted.title}”`);
    await refresh();
  } catch (err) {
    toast('error', err.message);
  }
}

async function clearCompleted() {
  try {
    const data = await api('/api/tasks/completed', { method: 'DELETE' });
    toast('success', `Cleared ${data.deleted} completed task${data.deleted === 1 ? '' : 's'}.`);
    await refresh();
  } catch (err) {
    toast('error', err.message);
  }
}

let editingId = null;

function openTaskModal(task = null) {
  editingId = task ? task.id : null;

  els.taskModalTitle.textContent = task ? 'Edit task' : 'Add task';
  els.taskSubmitBtn.textContent = task ? 'Save changes' : 'Add task';

  els.fTitle.value = task ? task.title : '';
  els.fDesc.value = task ? task.description : '';
  els.fDue.value = task && task.dueDate ? task.dueDate : '';
  els.fCategory.value = task ? task.category : '';
  const prio = task ? task.priority : 'medium';
  const radio = els.taskForm.querySelector(`input[name="priority"][value="${prio}"]`);
  if (radio) radio.checked = true;

  clearFieldErrors();
  els.taskModal.hidden = false;
  document.body.style.overflow = 'hidden';
  els.fTitle.focus();
}

function closeTaskModal() {
  els.taskModal.hidden = true;
  document.body.style.overflow = '';
  editingId = null;
}

function setFieldError(name, message) {
  const p = $(`#err-${name}`);
  const field = p?.closest('.field');
  if (p) {
    p.textContent = message || '';
    p.classList.toggle('show', !!message);
  }
  if (field) field.classList.toggle('invalid', !!message);
}

function clearFieldErrors() {
  $$('.field-error', els.taskForm).forEach((p) => {
    p.textContent = '';
    p.classList.remove('show');
  });
  $$('.field', els.taskForm).forEach((f) => f.classList.remove('invalid'));
}

function validateForm(data) {
  const errors = {};
  if (!data.title.trim()) errors.title = 'Title is required.';
  else if (data.title.trim().length > 200) errors.title = 'Title must be 200 characters or fewer.';

  if (data.description.length > 1000) errors.description = 'Description must be 1000 characters or fewer.';

  if (data.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(data.dueDate)) errors.dueDate = 'Enter a valid date.';

  if (data.category.length > 50) errors.category = 'Category must be 50 characters or fewer.';

  return errors;
}

async function submitTaskForm(e) {
  e.preventDefault();
  clearFieldErrors();

  const data = {
    title: els.fTitle.value,
    description: els.fDesc.value,
    dueDate: els.fDue.value || null,
    category: els.fCategory.value,
    priority: els.taskForm.querySelector('input[name="priority"]:checked')?.value || 'medium',
  };

  const clientErrors = validateForm(data);
  if (Object.keys(clientErrors).length) {
    for (const [name, msg] of Object.entries(clientErrors)) setFieldError(name, msg);
    const first = Object.keys(clientErrors)[0];
    $(`#f-${first === 'dueDate' ? 'Due' : first === 'description' ? 'Desc' : first === 'category' ? 'Category' : 'Title'}`)?.focus();
    return;
  }

  els.taskSubmitBtn.disabled = true;
  try {
    if (editingId) {
      await api(`/api/tasks/${editingId}`, { method: 'PUT', body: data });
      toast('success', 'Task updated.');
    } else {
      await api('/api/tasks', { method: 'POST', body: data });
      toast('success', 'Task added.');
    }
    closeTaskModal();
    await refresh();
  } catch (err) {
    if (err.fields) {
      for (const [name, msg] of Object.entries(err.fields)) setFieldError(name, msg);
      toast('error', 'Please fix the highlighted fields.');
    } else {
      toast('error', err.message);
    }
  } finally {
    els.taskSubmitBtn.disabled = false;
  }
}

let confirmAction = null;

function confirmDialog({ title, text, okLabel = 'Delete', onOk }) {
  els.confirmTitle.textContent = title;
  els.confirmText.textContent = text;
  els.confirmOk.textContent = okLabel;
  confirmAction = onOk;
  els.confirmModal.hidden = false;
  els.confirmOk.focus();
}

function closeConfirm() {
  els.confirmModal.hidden = true;
  confirmAction = null;
}

function openSidebar() {
  els.sidebar.classList.add('open');
  els.backdrop.hidden = false;
}
function closeSidebar() {
  els.sidebar.classList.remove('open');
  els.backdrop.hidden = true;
}

function hasActiveFilters() {
  return state.view !== 'all' || !!state.priority || !!state.category || !!state.search.trim();
}

function clearFilters() {
  state.view = 'all';
  state.priority = null;
  state.category = null;
  state.search = '';
  els.searchInput.value = '';
  refresh({ animate: true });
}

function wireEvents() {

  els.viewList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-view]');
    if (!btn) return;
    state.view = btn.dataset.view;
    closeSidebar();
    refresh({ animate: true });
  });

  els.priorityList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-priority]');
    if (!btn) return;
    state.priority = state.priority === btn.dataset.priority ? null : btn.dataset.priority;
    closeSidebar();
    refresh({ animate: true });
  });

  els.categoryList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-category]');
    if (!btn) return;
    state.category = state.category === btn.dataset.category ? null : btn.dataset.category;
    closeSidebar();
    refresh({ animate: true });
  });

  els.statPills.forEach((pill) =>
    pill.addEventListener('click', () => {
      state.view = pill.dataset.view;
      refresh({ animate: true });
    })
  );

  els.activeFilters.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove]');
    if (!btn) return;
    const what = btn.dataset.remove;
    if (what === 'view') state.view = 'all';
    if (what === 'priority') state.priority = null;
    if (what === 'category') state.category = null;
    if (what === 'search') {
      state.search = '';
      els.searchInput.value = '';
    }
    refresh({ animate: true });
  });

  els.searchInput.addEventListener('input', debounce(() => {
    state.search = els.searchInput.value;
    refresh({ animate: true });
  }, 300));

  els.sortSelect.addEventListener('change', () => {
    state.sort = els.sortSelect.value;
    refresh({ animate: true });
  });

  els.addBtn.addEventListener('click', () => openTaskModal());

  els.taskList.addEventListener('change', (e) => {
    const input = e.target.closest('.task-check input');
    if (!input) return;
    const card = input.closest('.task-card');
    toggleTask(card.dataset.id, input.checked);
  });

  els.taskList.addEventListener('click', (e) => {
    const actionBtn = e.target.closest('[data-action]');
    if (actionBtn) {
      const action = actionBtn.dataset.action;
      if (action === 'retry') refresh();
      if (action === 'clear-filters' || action === 'add-first') clearFilters();
      if (action === 'add-first') openTaskModal();
      return;
    }

    const btn = e.target.closest('button');
    if (!btn) return;
    const card = btn.closest('.task-card');
    if (!card) return;

    if (btn.classList.contains('edit-btn')) {
      const task = taskById(card.dataset.id);
      if (task) openTaskModal(task);
    }
    if (btn.classList.contains('delete-btn')) {
      const task = taskById(card.dataset.id);
      if (task) {
        confirmDialog({
          title: 'Delete task?',
          text: `“${task.title}” will be permanently removed.`,
          onOk: () => deleteTask(task.id),
        });
      }
    }
  });

  els.listFooter.addEventListener('click', (e) => {
    if (!e.target.closest('[data-action="clear-completed"]')) return;
    const n = state.counts?.completed ?? 0;
    if (!n) return;
    confirmDialog({
      title: `Clear ${n} completed task${n === 1 ? '' : 's'}?`,
      text: 'All completed tasks will be permanently removed.',
      okLabel: `Clear ${n}`,
      onOk: clearCompleted,
    });
  });

  els.taskForm.addEventListener('submit', submitTaskForm);
  els.taskModalClose.addEventListener('click', closeTaskModal);
  els.taskCancelBtn.addEventListener('click', closeTaskModal);

  els.confirmOk.addEventListener('click', () => {
    const fn = confirmAction;
    closeConfirm();
    fn?.();
  });
  els.confirmCancel.addEventListener('click', closeConfirm);

  $$('.overlay').forEach((ov) =>
    ov.addEventListener('mousedown', (e) => {
      if (e.target === ov) {
        if (ov === els.confirmModal) closeConfirm();
        else closeTaskModal();
      }
    })
  );

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!els.confirmModal.hidden) closeConfirm();
      else if (!els.taskModal.hidden) closeTaskModal();
      else closeSidebar();
      return;
    }

    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/') {
      e.preventDefault();
      els.searchInput.focus();
    } else if (e.key.toLowerCase() === 'n') {
      e.preventDefault();
      openTaskModal();
    }
  });

  els.menuBtn.addEventListener('click', openSidebar);
  els.sidebarClose.addEventListener('click', closeSidebar);
  els.backdrop.addEventListener('click', closeSidebar);

  els.themeToggle.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
  });
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem('taskmanagement-theme', theme);
  } catch {

  }
}

function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem('taskmanagement-theme');
  } catch {

  }
  setTheme(saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
}

initTheme();
wireEvents();
refresh();