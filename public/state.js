// App-wide state shared by every view.
import { api } from './lib.js';

export const state = {
  status: null,     // /api/status
  tracker: {},      // id -> { status, notes, job, cv, ... }
  history: [],      // tailored CVs
  listeners: new Set(),
};

export function onChange(fn) { state.listeners.add(fn); }
function emit() { for (const fn of state.listeners) fn(); }

export async function loadStatus() {
  state.status = await api('/api/status');
  emit();
}

export async function loadTracker() {
  state.tracker = await api('/api/tracker');
  emit();
}

export async function loadHistory() {
  state.history = await api('/api/history');
  emit();
}

export async function setJobStatus(job, status) {
  const entry = await api(`/api/tracker/${encodeURIComponent(job.id)}`, { method: 'PUT', body: { status, job } });
  state.tracker[job.id] = entry;
  emit();
  return entry;
}

export async function setJobNotes(id, notes) {
  const entry = await api(`/api/tracker/${encodeURIComponent(id)}`, { method: 'PUT', body: { notes } });
  state.tracker[id] = entry;
  emit();
}

export async function untrack(id) {
  await api(`/api/tracker/${encodeURIComponent(id)}`, { method: 'DELETE' });
  delete state.tracker[id];
  emit();
}

export { emit as notify };
