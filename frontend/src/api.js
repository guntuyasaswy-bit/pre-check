const rawUrl = (import.meta.env.VITE_API_URL || 'http://localhost:5001')
  .trim()
  .replace(/\/+$/, '')
  .replace(/\/api$/i, '');

export const API_BASE = `${rawUrl}/api`;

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
