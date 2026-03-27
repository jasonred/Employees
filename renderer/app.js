'use strict';

// ─── State ────────────────────────────────────────────────────────────────────

const state = {
  isProtected: true,
  view: 'issues',
  employees: [],
  issues: [],
  filters: { query: '', status: '', category: '', employeeId: '' },
  editingIssue: null,
  editingEmployee: null
};

// Modal-scoped note state (reset each time modal opens)
let modalNotes = [];      // { id: number|null, content: string, created_at: string }
let modalDeletedIds = new Set();

// ─── Init ─────────────────────────────────────────────────────────────────────

async function init() {
  await loadEmployees();
  await loadIssues();
  renderEmployeeFilterOptions();
  renderIssues();
  bindNavEvents();
  bindPrivacyToggle();
  bindFilterEvents();
  bindModalEvents();
  bindNewButtons();
  registerAutoLockListener();
}

document.addEventListener('DOMContentLoaded', init);

// ─── Auto-Lock (push from main process on window blur) ────────────────────────

function registerAutoLockListener() {
  window.electronAPI.onAutoLocked(() => {
    state.isProtected = true;
    updatePrivacyButtonUI();
  });
}

// ─── Privacy Toggle ───────────────────────────────────────────────────────────

function bindPrivacyToggle() {
  document.getElementById('btn-privacy-toggle').addEventListener('click', async () => {
    state.isProtected = !state.isProtected;
    await window.electronAPI.setContentProtection(state.isProtected);
    updatePrivacyButtonUI();
  });
}

function updatePrivacyButtonUI() {
  const btn = document.getElementById('btn-privacy-toggle');
  const shield = document.getElementById('content-shield');
  if (state.isProtected) {
    btn.className = 'btn-privacy locked';
    btn.innerHTML = '<span class="privacy-icon">&#128274;</span><span class="privacy-label">PROTECTED</span>';
    btn.title = 'Content hidden. Click to expose.';
    shield.classList.remove('hidden');
  } else {
    btn.className = 'btn-privacy unlocked';
    btn.innerHTML = '<span class="privacy-icon">&#128065;</span><span class="privacy-label">EXPOSED</span>';
    btn.title = 'Content visible. Click to protect.';
    shield.classList.add('hidden');
  }
}

// ─── Navigation ───────────────────────────────────────────────────────────────

function bindNavEvents() {
  document.querySelectorAll('.nav-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      state.view = tab.dataset.view;
      document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
      document.getElementById(`view-${state.view}`).classList.add('active');
      if (state.view === 'issues') renderIssues();
      else renderEmployees();
    });
  });
}

// ─── Data Loading ─────────────────────────────────────────────────────────────

async function loadEmployees() {
  state.employees = await window.electronAPI.getAllEmployees();
}

async function loadIssues() {
  const { query, status, category, employeeId } = state.filters;
  if (query || status || category || employeeId) {
    state.issues = await window.electronAPI.searchIssues(state.filters);
  } else {
    state.issues = await window.electronAPI.getAllIssues();
  }
}

// ─── Rendering: Employee Filter Options ──────────────────────────────────────

function renderEmployeeFilterOptions() {
  const sel = document.getElementById('filter-employee');
  const current = sel.value;
  while (sel.options.length > 1) sel.remove(1);
  state.employees.forEach(e => {
    const opt = document.createElement('option');
    opt.value = e.id;
    opt.textContent = e.name + (e.department ? ` (${e.department})` : '');
    sel.appendChild(opt);
  });
  if (current) sel.value = current;
}

// ─── Rendering: Issues ───────────────────────────────────────────────────────

function renderIssues() {
  const container = document.getElementById('issues-list');

  if (state.issues.length === 0) {
    const hasFilter = state.filters.query || state.filters.status || state.filters.category || state.filters.employeeId;
    container.innerHTML = `<div class="empty-state">
      <p>${hasFilter ? 'No notes match your filters.' : 'No notes yet.'}</p>
      <p class="empty-sub">${hasFilter ? 'Try clearing filters.' : 'Click &ldquo;+ New Note&rdquo; to add one.'}</p>
    </div>`;
    return;
  }

  container.innerHTML = state.issues.map(issue => `
    <div class="issue-card" data-priority="${escAttr(issue.priority)}" data-id="${issue.id}">
      <div class="card-row card-header-row">
        <span class="card-title">${escHtml(issue.title)}</span>
        <span class="badge badge-status ${escAttr(issue.status)}">${escHtml(issue.status.replace('-', '\u2011'))}</span>
      </div>
      <div class="card-row card-meta">
        <span class="employee-name">${escHtml(issue.employee_name)}</span>
        ${issue.department ? `<span class="dept">&middot; ${escHtml(issue.department)}</span>` : ''}
        <span class="badge badge-category">${escHtml(issue.category)}</span>
        <span class="badge badge-priority ${escAttr(issue.priority)}">${escHtml(issue.priority)}</span>
        <span class="date">${formatDate(issue.created_at)}</span>
      </div>
      ${issue.latest_note ? `<p class="card-latest-note">${escHtml(issue.latest_note)}</p>` : ''}
      ${issue.note_count > 0 ? `<p class="card-note-count">${issue.note_count} note${issue.note_count !== 1 ? 's' : ''}</p>` : ''}
      <div class="card-actions">
        <button class="btn-sm btn-edit-issue" data-id="${issue.id}">Edit</button>
        <button class="btn-sm btn-danger btn-delete-issue" data-id="${issue.id}">Delete</button>
      </div>
    </div>
  `).join('');

  container.querySelectorAll('.btn-edit-issue').forEach(btn =>
    btn.addEventListener('click', () => openEditIssueModal(parseInt(btn.dataset.id)))
  );
  container.querySelectorAll('.btn-delete-issue').forEach(btn =>
    btn.addEventListener('click', () => confirmDeleteIssue(parseInt(btn.dataset.id)))
  );
}

// ─── Rendering: Employees ────────────────────────────────────────────────────

function renderEmployees() {
  const container = document.getElementById('employees-list');

  if (state.employees.length === 0) {
    container.innerHTML = `<div class="empty-state">
      <p>No employees yet.</p>
      <p class="empty-sub">Click &ldquo;+ New Employee&rdquo; to add one.</p>
    </div>`;
    return;
  }

  container.innerHTML = state.employees.map(emp => `
    <div class="employee-card" data-id="${emp.id}">
      <div class="card-row" style="margin-bottom:6px">
        <span class="emp-name">${escHtml(emp.name)}</span>
        <span class="issue-count ${(emp.issue_count || 0) > 0 ? 'has-issues' : ''}">
          ${emp.issue_count || 0} note${emp.issue_count !== 1 ? 's' : ''}
        </span>
      </div>
      <div class="card-row card-meta" style="margin-bottom:10px">
        ${emp.department ? `<span class="dept">${escHtml(emp.department)}</span>` : ''}
        ${emp.email ? `<span class="email">${escHtml(emp.email)}</span>` : ''}
      </div>
      <div class="card-actions">
        <button class="btn-sm btn-view-issues" data-id="${emp.id}">View Issues</button>
        <button class="btn-sm btn-edit-emp" data-id="${emp.id}">Edit</button>
        <button class="btn-sm btn-danger btn-delete-emp" data-id="${emp.id}">Delete</button>
      </div>
    </div>
  `).join('');

  container.querySelectorAll('.btn-view-issues').forEach(btn =>
    btn.addEventListener('click', () => {
      state.filters.employeeId = btn.dataset.id;
      document.getElementById('filter-employee').value = btn.dataset.id;
      document.querySelector('.nav-tab[data-view="issues"]').click();
    })
  );
  container.querySelectorAll('.btn-edit-emp').forEach(btn =>
    btn.addEventListener('click', () => openEditEmployeeModal(parseInt(btn.dataset.id)))
  );
  container.querySelectorAll('.btn-delete-emp').forEach(btn =>
    btn.addEventListener('click', () => confirmDeleteEmployee(parseInt(btn.dataset.id)))
  );
}

// ─── Issue Modal ─────────────────────────────────────────────────────────────

function bindNewButtons() {
  document.getElementById('btn-new-issue').addEventListener('click', () => {
    state.editingIssue = null;
    showIssueModal(null);
  });
  document.getElementById('btn-new-employee').addEventListener('click', () => {
    state.editingEmployee = null;
    showEmployeeModal(null);
  });
  document.getElementById('btn-clear-filters').addEventListener('click', async () => {
    state.filters = { query: '', status: '', category: '', employeeId: '' };
    document.getElementById('search-input').value = '';
    document.getElementById('filter-status').value = '';
    document.getElementById('filter-category').value = '';
    document.getElementById('filter-employee').value = '';
    await loadIssues();
    renderIssues();
  });
}

async function openEditIssueModal(id) {
  state.editingIssue = state.issues.find(i => i.id === id) || null;
  const existingNotes = state.editingIssue
    ? await window.electronAPI.getNotesByIssue({ issueId: id })
    : [];
  showIssueModal(state.editingIssue, existingNotes);
}

function showIssueModal(issue, existingNotes = []) {
  if (state.employees.length === 0) {
    alert('Please add an employee first before creating a note.');
    return;
  }

  // Reset modal note state
  modalNotes = existingNotes.map(n => ({ id: n.id, content: n.content, created_at: n.created_at }));
  modalDeletedIds = new Set();

  const cats = ['performance', 'behavior', 'attendance', 'conduct', 'other'];
  const pris = ['low', 'medium', 'high'];
  const stats = ['open', 'in-progress', 'resolved', 'closed'];

  const empOptions = state.employees.map(e =>
    `<option value="${e.id}" ${issue && issue.employee_id === e.id ? 'selected' : ''}>${escHtml(e.name)}${e.department ? ' \u2014 ' + escHtml(e.department) : ''}</option>`
  ).join('');

  document.getElementById('modal-content').innerHTML = `
    <h2>${issue ? 'Edit Note' : 'New Note'}</h2>
    <form id="issue-form">
      <label>Employee *
        <select name="employee_id" required>${empOptions}</select>
      </label>
      <label>Title *
        <input type="text" name="title" required maxlength="200"
               value="${issue ? escAttr(issue.title) : ''}" placeholder="Brief description" />
      </label>
      <div class="form-row">
        <label>Category *
          <select name="category" required>
            ${cats.map(c => `<option value="${c}" ${issue && issue.category === c ? 'selected' : (!issue && c === 'performance' ? 'selected' : '')}>${cap(c)}</option>`).join('')}
          </select>
        </label>
        <label>Priority
          <select name="priority">
            ${pris.map(p => `<option value="${p}" ${issue ? (issue.priority === p ? 'selected' : '') : (p === 'medium' ? 'selected' : '')}>${cap(p)}</option>`).join('')}
          </select>
        </label>
        <label>Status
          <select name="status">
            ${stats.map(s => `<option value="${s}" ${issue ? (issue.status === s ? 'selected' : '') : (s === 'open' ? 'selected' : '')}>${cap(s.replace('-', ' '))}</option>`).join('')}
          </select>
        </label>
      </div>

      <div class="notes-section">
        <div class="notes-section-header">
          <span class="notes-section-label">NOTES</span>
        </div>
        <div id="modal-notes-list"></div>
        <div class="add-note-row">
          <textarea id="new-note-input" rows="2" placeholder="Add a note..."></textarea>
          <button type="button" id="btn-add-note" class="btn-primary">Add</button>
        </div>
      </div>

      <div class="form-actions">
        <button type="submit" class="btn-primary">${issue ? 'Update' : 'Save'}</button>
        <button type="button" class="btn-secondary modal-cancel">Cancel</button>
      </div>
    </form>
  `;

  showModal();
  renderModalNotes();

  document.getElementById('btn-add-note').addEventListener('click', () => {
    const input = document.getElementById('new-note-input');
    const content = input.value.trim();
    if (!content) return;
    modalNotes.push({ id: null, content, created_at: new Date().toISOString() });
    input.value = '';
    renderModalNotes();
  });

  // Also allow Ctrl+Enter to add note
  document.getElementById('new-note-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      document.getElementById('btn-add-note').click();
    }
  });

  document.getElementById('issue-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target).entries());
    data.employee_id = parseInt(data.employee_id);
    try {
      let issueId;
      if (state.editingIssue) {
        data.id = state.editingIssue.id;
        await window.electronAPI.updateIssue(data);
        issueId = state.editingIssue.id;
      } else {
        const created = await window.electronAPI.createIssue(data);
        issueId = created.id;
      }
      // Save note changes
      for (const id of modalDeletedIds) {
        await window.electronAPI.deleteNote({ id });
      }
      for (const note of modalNotes) {
        if (!note.id) {
          await window.electronAPI.createNote({ issueId, content: note.content });
        }
      }
      closeModal();
      await loadIssues();
      renderIssues();
    } catch (err) {
      alert('Error saving: ' + err.message);
    }
  });
}

function renderModalNotes() {
  const container = document.getElementById('modal-notes-list');
  if (!container) return;

  if (modalNotes.length === 0) {
    container.innerHTML = '<p class="notes-empty">No notes yet.</p>';
    return;
  }

  container.innerHTML = modalNotes.map((n, idx) => `
    <div class="modal-note-entry">
      <div class="note-body">
        <span class="note-content">${escHtml(n.content)}</span>
        ${n.created_at ? `<span class="note-date">${formatDate(n.created_at)}</span>` : ''}
      </div>
      <button type="button" class="btn-note-delete" data-idx="${idx}" title="Delete note">&times;</button>
    </div>
  `).join('');

  container.querySelectorAll('.btn-note-delete').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.idx);
      const note = modalNotes[idx];
      if (note.id) modalDeletedIds.add(note.id);
      modalNotes.splice(idx, 1);
      renderModalNotes();
    });
  });
}

// ─── Employee Modal ───────────────────────────────────────────────────────────

function openEditEmployeeModal(id) {
  state.editingEmployee = state.employees.find(e => e.id === id) || null;
  showEmployeeModal(state.editingEmployee);
}

function showEmployeeModal(emp) {
  document.getElementById('modal-content').innerHTML = `
    <h2>${emp ? 'Edit Employee' : 'New Employee'}</h2>
    <form id="employee-form">
      <label>Full Name *
        <input type="text" name="name" required maxlength="100"
               value="${emp ? escAttr(emp.name) : ''}" placeholder="Jane Smith" />
      </label>
      <label>Department
        <input type="text" name="department" maxlength="100"
               value="${emp && emp.department ? escAttr(emp.department) : ''}" placeholder="e.g. Sales, Engineering" />
      </label>
      <label>Email
        <input type="email" name="email" maxlength="200"
               value="${emp && emp.email ? escAttr(emp.email) : ''}" placeholder="jane@company.com" />
      </label>
      <div class="form-actions">
        <button type="submit" class="btn-primary">${emp ? 'Update Employee' : 'Save Employee'}</button>
        <button type="button" class="btn-secondary modal-cancel">Cancel</button>
      </div>
    </form>
  `;

  showModal();

  document.getElementById('employee-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target).entries());
    try {
      if (state.editingEmployee) {
        data.id = state.editingEmployee.id;
        await window.electronAPI.updateEmployee(data);
      } else {
        await window.electronAPI.createEmployee(data);
      }
      closeModal();
      await loadEmployees();
      renderEmployeeFilterOptions();
      renderEmployees();
    } catch (err) {
      alert('Error saving employee: ' + err.message);
    }
  });
}

// ─── Delete Confirmations ─────────────────────────────────────────────────────

async function confirmDeleteIssue(id) {
  const issue = state.issues.find(i => i.id === id);
  if (!issue) return;
  if (!confirm(`Delete "${issue.title}"?\n\nThis cannot be undone.`)) return;
  await window.electronAPI.deleteIssue({ id });
  await loadIssues();
  renderIssues();
}

async function confirmDeleteEmployee(id) {
  const emp = state.employees.find(e => e.id === id);
  if (!emp) return;
  if (!confirm(`Delete employee "${emp.name}"?\n\nThis will also permanently delete all ${emp.issue_count || 0} note(s) for this employee.`)) return;
  await window.electronAPI.deleteEmployee({ id });
  await loadEmployees();
  await loadIssues();
  renderEmployeeFilterOptions();
  if (state.filters.employeeId == id) {
    state.filters.employeeId = '';
    document.getElementById('filter-employee').value = '';
  }
  renderEmployees();
}

// ─── Filters ─────────────────────────────────────────────────────────────────

function bindFilterEvents() {
  let searchTimer;
  document.getElementById('search-input').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(async () => {
      state.filters.query = e.target.value.trim();
      await loadIssues();
      renderIssues();
    }, 300);
  });

  document.getElementById('filter-status').addEventListener('change', async (e) => {
    state.filters.status = e.target.value;
    await loadIssues(); renderIssues();
  });

  document.getElementById('filter-category').addEventListener('change', async (e) => {
    state.filters.category = e.target.value;
    await loadIssues(); renderIssues();
  });

  document.getElementById('filter-employee').addEventListener('change', async (e) => {
    state.filters.employeeId = e.target.value;
    await loadIssues(); renderIssues();
  });
}

// ─── Modal Helpers ────────────────────────────────────────────────────────────

function bindModalEvents() {
  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('modal-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'modal-overlay') closeModal();
  });
  document.getElementById('modal-content').addEventListener('click', (e) => {
    if (e.target.classList.contains('modal-cancel')) closeModal();
  });
}

function showModal() {
  document.getElementById('modal-overlay').classList.remove('hidden');
  setTimeout(() => {
    const first = document.querySelector('#modal-content input, #modal-content select');
    if (first) first.focus();
  }, 50);
}

function closeModal() {
  document.getElementById('modal-overlay').classList.add('hidden');
  state.editingIssue = null;
  state.editingEmployee = null;
}

// ─── Utilities ────────────────────────────────────────────────────────────────

function escHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escAttr(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function cap(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function formatDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}
