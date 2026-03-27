'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {

  // ── Privacy / Window ──────────────────────────────────────────────────────
  setContentProtection: (enabled) =>
    ipcRenderer.invoke('window:setContentProtection', enabled),

  // Push notification from main: window was auto-locked on blur
  onAutoLocked: (callback) => {
    ipcRenderer.on('window:autoLocked', () => callback());
  },

  // ── Employees ─────────────────────────────────────────────────────────────
  getAllEmployees: ()     => ipcRenderer.invoke('db:employees:getAll'),
  createEmployee: (data) => ipcRenderer.invoke('db:employees:create', data),
  updateEmployee: (data) => ipcRenderer.invoke('db:employees:update', data),
  deleteEmployee: (data) => ipcRenderer.invoke('db:employees:delete', data),

  // ── Issues ────────────────────────────────────────────────────────────────
  getAllIssues:   ()     => ipcRenderer.invoke('db:issues:getAll'),
  createIssue:   (data) => ipcRenderer.invoke('db:issues:create', data),
  updateIssue:   (data) => ipcRenderer.invoke('db:issues:update', data),
  deleteIssue:   (data) => ipcRenderer.invoke('db:issues:delete', data),
  searchIssues:  (data) => ipcRenderer.invoke('db:issues:search', data),

  // ── Note Entries ──────────────────────────────────────────────────────────
  getNotesByIssue: (data) => ipcRenderer.invoke('db:notes:getByIssue', data),
  createNote:      (data) => ipcRenderer.invoke('db:notes:create', data),
  deleteNote:      (data) => ipcRenderer.invoke('db:notes:delete', data),
});
