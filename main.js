'use strict';

const { app, BrowserWindow, ipcMain, safeStorage, Menu, MenuItem } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Database = require('better-sqlite3-multiple-ciphers');

let win = null;
let db = null;
let isProtected = true;

// ─── Schema ───────────────────────────────────────────────────────────────────

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS employees (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    department TEXT,
    email      TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE IF NOT EXISTS issues (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    description TEXT,
    category    TEXT NOT NULL CHECK (category IN
                  ('performance','behavior','attendance','conduct','other')),
    priority    TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN
                  ('low','medium','high')),
    status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN
                  ('open','in-progress','resolved','closed')),
    notes       TEXT,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE INDEX IF NOT EXISTS idx_issues_employee ON issues(employee_id);
  CREATE INDEX IF NOT EXISTS idx_issues_status   ON issues(status);
  CREATE INDEX IF NOT EXISTS idx_issues_created  ON issues(created_at DESC);

  CREATE TABLE IF NOT EXISTS note_entries (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    issue_id   INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    content    TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE INDEX IF NOT EXISTS idx_notes_issue ON note_entries(issue_id);
`;

// ─── Encryption Key ───────────────────────────────────────────────────────────

function loadOrCreateKey() {
  const userDataPath = app.getPath('userData');
  const keyFilePath = path.join(userDataPath, 'dbkey.enc');

  if (!safeStorage.isEncryptionAvailable()) {
    // Fallback for environments without OS keychain (shouldn't happen on Win11)
    console.warn('[warn] safeStorage not available; using fallback key derivation');
    return crypto.createHash('sha256')
      .update(userDataPath + 'en-static-fallback-9x2k')
      .digest('hex');
  }

  if (fs.existsSync(keyFilePath)) {
    const encryptedBuf = fs.readFileSync(keyFilePath);
    return safeStorage.decryptString(encryptedBuf);
  }

  // First launch: generate a new random key and persist it encrypted
  const key = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(userDataPath, { recursive: true });
  const encryptedBuf = safeStorage.encryptString(key);
  fs.writeFileSync(keyFilePath, encryptedBuf);
  return key;
}

// ─── Database ─────────────────────────────────────────────────────────────────

function initDatabase() {
  const userDataPath = app.getPath('userData');
  fs.mkdirSync(userDataPath, { recursive: true });
  const dbPath = path.join(userDataPath, 'issues.db');

  const key = loadOrCreateKey();
  db = new Database(dbPath);
  db.pragma(`key='${key}'`);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA_SQL);
}

// ─── Window ───────────────────────────────────────────────────────────────────

function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    },
    title: 'Employee Notes',
    backgroundColor: '#1a1a2e',
    show: false
  });

  // Auto-lock whenever the window loses focus (user switches apps)
  win.on('blur', () => {
    if (!isProtected) {
      isProtected = true;
      if (win.webContents && !win.webContents.isDestroyed()) {
        win.webContents.send('window:autoLocked');
      }
    }
  });

  // Right-click context menu with spell-check suggestions
  win.webContents.on('context-menu', (event, params) => {
    const menu = new Menu();

    if (params.misspelledWord) {
      if (params.dictionarySuggestions.length > 0) {
        params.dictionarySuggestions.forEach(suggestion => {
          menu.append(new MenuItem({
            label: suggestion,
            click: () => win.webContents.replaceMisspelling(suggestion)
          }));
        });
      } else {
        menu.append(new MenuItem({ label: 'No suggestions', enabled: false }));
      }
      menu.append(new MenuItem({ type: 'separator' }));
      menu.append(new MenuItem({
        label: 'Add to Dictionary',
        click: () => win.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord)
      }));
      menu.append(new MenuItem({ type: 'separator' }));
    }

    if (params.editFlags.canCut)   menu.append(new MenuItem({ label: 'Cut',   role: 'cut' }));
    if (params.editFlags.canCopy)  menu.append(new MenuItem({ label: 'Copy',  role: 'copy' }));
    if (params.editFlags.canPaste) menu.append(new MenuItem({ label: 'Paste', role: 'paste' }));

    if (menu.items.length > 0) menu.popup({ window: win });
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
}

// ─── IPC: Window ─────────────────────────────────────────────────────────────

ipcMain.handle('window:setContentProtection', (event, enabled) => {
  isProtected = !!enabled;
  return { success: true, protected: isProtected };
});

// ─── IPC: Employees ───────────────────────────────────────────────────────────

ipcMain.handle('db:employees:getAll', () => {
  return db.prepare(`
    SELECT e.*, COUNT(i.id) AS issue_count
    FROM employees e
    LEFT JOIN issues i ON i.employee_id = e.id
    GROUP BY e.id
    ORDER BY e.name COLLATE NOCASE
  `).all();
});

ipcMain.handle('db:employees:create', (event, { name, department, email }) => {
  const info = db.prepare(
    'INSERT INTO employees (name, department, email) VALUES (?, ?, ?)'
  ).run(name, department || null, email || null);
  return db.prepare('SELECT * FROM employees WHERE id = ?').get(info.lastInsertRowid);
});

ipcMain.handle('db:employees:update', (event, { id, name, department, email }) => {
  db.prepare(
    'UPDATE employees SET name=?, department=?, email=? WHERE id=?'
  ).run(name, department || null, email || null, id);
  return db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
});

ipcMain.handle('db:employees:delete', (event, { id }) => {
  db.prepare('DELETE FROM employees WHERE id = ?').run(id);
  return { success: true };
});

// ─── IPC: Issues ─────────────────────────────────────────────────────────────

ipcMain.handle('db:issues:getAll', () => {
  return db.prepare(`
    SELECT i.*, e.name AS employee_name, e.department,
           COUNT(n.id) AS note_count,
           (SELECT content FROM note_entries WHERE issue_id = i.id ORDER BY created_at DESC LIMIT 1) AS latest_note
    FROM issues i
    JOIN employees e ON e.id = i.employee_id
    LEFT JOIN note_entries n ON n.issue_id = i.id
    GROUP BY i.id
    ORDER BY i.created_at DESC
  `).all();
});

ipcMain.handle('db:issues:create', (event, data) => {
  const { employee_id, title, category, priority, status } = data;
  const info = db.prepare(`
    INSERT INTO issues (employee_id, title, category, priority, status)
    VALUES (?, ?, ?, ?, ?)
  `).run(employee_id, title, category, priority || 'medium', status || 'open');
  return db.prepare('SELECT * FROM issues WHERE id = ?').get(info.lastInsertRowid);
});

ipcMain.handle('db:issues:update', (event, data) => {
  const { id, title, category, priority, status } = data;
  db.prepare(`
    UPDATE issues
    SET title=?, category=?, priority=?, status=?,
        updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE id=?
  `).run(title, category, priority, status, id);
  return db.prepare('SELECT * FROM issues WHERE id = ?').get(id);
});

ipcMain.handle('db:issues:delete', (event, { id }) => {
  db.prepare('DELETE FROM issues WHERE id = ?').run(id);
  return { success: true };
});

ipcMain.handle('db:issues:search', (event, { query, status, category, employeeId }) => {
  const conditions = [];
  const params = [];
  if (query)      {
    conditions.push('(i.title LIKE ? OR i.category LIKE ? OR EXISTS (SELECT 1 FROM note_entries WHERE issue_id = i.id AND content LIKE ?))');
    params.push(`%${query}%`, `%${query}%`, `%${query}%`);
  }
  if (status)     { conditions.push('i.status = ?');      params.push(status); }
  if (category)   { conditions.push('i.category = ?');    params.push(category); }
  if (employeeId) { conditions.push('i.employee_id = ?'); params.push(parseInt(employeeId)); }

  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  return db.prepare(`
    SELECT i.*, e.name AS employee_name, e.department,
           COUNT(n.id) AS note_count,
           (SELECT content FROM note_entries WHERE issue_id = i.id ORDER BY created_at DESC LIMIT 1) AS latest_note
    FROM issues i
    JOIN employees e ON e.id = i.employee_id
    LEFT JOIN note_entries n ON n.issue_id = i.id
    ${where}
    GROUP BY i.id
    ORDER BY i.created_at DESC
  `).all(...params);
});

// ─── IPC: Note Entries ────────────────────────────────────────────────────────

ipcMain.handle('db:notes:getByIssue', (event, { issueId }) => {
  return db.prepare(
    'SELECT * FROM note_entries WHERE issue_id = ? ORDER BY created_at ASC'
  ).all(issueId);
});

ipcMain.handle('db:notes:create', (event, { issueId, content }) => {
  const info = db.prepare(
    'INSERT INTO note_entries (issue_id, content) VALUES (?, ?)'
  ).run(issueId, content);
  return db.prepare('SELECT * FROM note_entries WHERE id = ?').get(info.lastInsertRowid);
});

ipcMain.handle('db:notes:delete', (event, { id }) => {
  db.prepare('DELETE FROM note_entries WHERE id = ?').run(id);
  return { success: true };
});

// ─── Lifecycle ────────────────────────────────────────────────────────────────

app.whenReady().then(() => {
  initDatabase();
  createWindow();
});

app.on('window-all-closed', () => {
  if (db) db.close();
  app.quit();
});
