import { clearCharts } from './charts.js';
import { cancelPageRequests, app, api, token, saveUser, user, esc, flash, wrap, pageHead } from './common.js';
import { adminPage, adminState } from './admin.js';
import { rewardsPage } from './rewards.js';
import { bookPage, trackPage } from './booking.js';
import { dashboardPage, leaderboardPage } from './dashboard.js';
import { homePage, plansPage, paymentPage } from './home.js';
import { loginPage, registerPage, profilePage } from './account.js';
function syncNav() {
  document.body.classList.toggle('logged-in', Boolean(user()));
  const actions = document.querySelector('#account-actions');
  const current = user();
  document.querySelector('#navigation a[href="#admin"]').hidden = current?.role !== 'admin';
  actions.innerHTML = current
    ? `<button class="btn small signed-in" id="logout"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#LogOut"></use></svg>Logout</button>`
    : /* HTML */ `<a class="btn small signed-out" href="#login">Sign In</a
        ><a class="btn primary small signed-out" href="#register">Sign Up</a>`;
  document.querySelector('#logout')?.addEventListener('click', () => {
    localStorage.removeItem('trash2cash_token');
    localStorage.removeItem('trash2cash_user');
    adminState.data = null;
    adminState.edit = null;
    syncNav();
    location.hash = '#home';
  });
}
async function render() {
  clearCharts();
  cancelPageRequests();
  syncNav();
  const route = location.hash.slice(1).split('/')[0] || 'home';
  document
    .querySelectorAll('#navigation a')
    .forEach((a) => a.classList.toggle('current', a.hash === '#' + route));
  window.scrollTo(0, 0);

  if (
    ['dashboard', 'book', 'track', 'profile', 'leaderboard', 'rewards', 'admin'].includes(route) &&
    !user()
  ) {
    location.hash = '#login';
    return;
  }
  if (route === 'admin' && user()?.role !== 'admin') {
    location.hash = '#dashboard';
    return;
  }
  app.innerHTML = '<div class="loading">Loading…</div>';
  try {
    const renderers = {
      home: homePage,
      plans: plansPage,
      login: loginPage,
      register: registerPage,
      dashboard: dashboardPage,
      book: bookPage,
      track: trackPage,
      profile: profilePage,
      leaderboard: leaderboardPage,
      rewards: rewardsPage,
      admin: adminPage,
      payment: paymentPage,
    };
    await (renderers[route] || homePage)();
  } catch (error) {
    if (error.name === 'AbortError') return;
    app.innerHTML = wrap(
      /* HTML */ `${pageHead('Something went wrong', 'We could not load this page.')}
        <div class="error">${esc(error.message)}</div>`,
    );
  }
}
document.querySelector('.menu-toggle').addEventListener('click', (e) => {
  const nav = document.querySelector('#navigation');
  nav.classList.toggle('open');
  e.currentTarget.setAttribute('aria-expanded', nav.classList.contains('open'));
});
document.querySelector('#navigation').addEventListener('click', (e) => {
  if (e.target.closest('a')) {
    document.querySelector('#navigation').classList.remove('open');
    document.querySelector('.menu-toggle').setAttribute('aria-expanded', 'false');
  }
});
window.addEventListener('hashchange', render);
const theme = document.querySelector('#theme');
function setTheme(value) {
  document.documentElement.dataset.theme = value;

  localStorage.setItem('trash2cash_theme', value);
}
setTheme(localStorage.getItem('trash2cash_theme') || 'dark');
theme.onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
if (token()) {
  try {
    saveUser((await api('/auth/me')).user);
  } catch (error) {
    flash(error.message);
  }
} else localStorage.removeItem('trash2cash_user');
render();
