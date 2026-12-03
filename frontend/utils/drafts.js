const prefix = 'agriloop_draft:';
export const draftKey = (user, kind) => `${prefix}${user.id}:${kind}`;
export const readDraft = (key) => {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
};
export const saveDraft = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
};
export const removeDraft = (key) => {
  try { localStorage.removeItem(key); } catch { /* storage is unavailable */ }
};
