// src/storage.js — choices kept in the browser. Browsers can block this, and then the defaults apply.
export const load = key => {
  try { return localStorage.getItem(key); } catch { return null; }
};

export const save = (key, value) => {
  try { localStorage.setItem(key, value); } catch { /* storage is blocked */ }
};
