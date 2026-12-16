const rawUrl = (import.meta.env.VITE_API_URL || 'http://localhost:5001')
  .trim()
  .replace(/\/+$/, '')
  .replace(/\/api$/i, '');

export const API_BASE = `${rawUrl}/api`;

const memoryStorage = {};

export const safeStorage = {
  getItem(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return memoryStorage[key] ?? null;
    }
  },
  setItem(key, value) {
    memoryStorage[key] = String(value);
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Fallback to in-memory storage when Safari blocks localStorage
    }
  },
  removeItem(key) {
    delete memoryStorage[key];
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore when Safari blocks localStorage
    }
  }
};

export async function parseJsonSafe(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {
      error: response.ok
        ? 'Received an unexpected non-JSON response from the server.'
        : `Server error (${response.status}). Please try again.`
    };
  }
}
