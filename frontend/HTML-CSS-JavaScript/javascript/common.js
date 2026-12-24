const API = 'http://localhost:5002/api';
const app = document.querySelector('#app');
const esc = (value = '') =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const user = () => {
  try {
    return JSON.parse(localStorage.getItem('trash2cash_user') || 'null');
  } catch {
    return null;
  }
};
const saveUser = (value) => localStorage.setItem('trash2cash_user', JSON.stringify(value));
const token = () => localStorage.getItem('trash2cash_token');
const money = (n) => `${Number(n || 0).toLocaleString()} EGP`;
const flash = (message) => {
  const el = document.querySelector('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(flash.timer);
  flash.timer = setTimeout(() => {
    el.hidden = true;
  }, 4200);
};
let pageRequests = new AbortController();
export function cancelPageRequests() {
  pageRequests.abort();
  pageRequests = new AbortController();
}
async function api(path, options = {}) {
  const signal = pageRequests.signal;

  const response = await fetch(`${API}${path}`, {
    signal: options.method ? undefined : signal,
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
      ...(options.headers || {}),
    },
  });
  const data = response.status === 204 ? null : await response.json().catch(() => ({}));
  signal.throwIfAborted();
  if (response.status === 401 && token()) {
    localStorage.removeItem('trash2cash_token');
    localStorage.removeItem('trash2cash_user');
    location.hash = '#login';
  }
  if (!response.ok) throw new Error(data?.message || `Request failed (${response.status})`);
  return data;
}
const post = (body) => ({ method: 'POST', body: JSON.stringify(body) });
const put = (body) => ({ method: 'PUT', body: JSON.stringify(body) });
const pageHead = (tag, title, intro = '') =>
  /* HTML */ `<header class="page-head">
    <span class="eyebrow">${tag}</span>
    <h1>${title}</h1>
    ${intro ? /* HTML */ `<p>${intro}</p>` : ''}
  </header>`;
const wrap = (content) => /* HTML */ `<div class="wrap page">${content}</div>`;
export { app, esc, user, saveUser, token, money, flash, api, post, put, pageHead, wrap };
