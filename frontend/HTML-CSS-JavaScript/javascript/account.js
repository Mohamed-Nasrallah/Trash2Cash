import { app, api, post, put, saveUser, flash, esc, money, wrap, pageHead } from './common.js';
async function loginPage() {
  app.replaceChildren(document.querySelector('#login-template').content.cloneNode(true));
  document.querySelector('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const data = await api('/auth/login', post(form));
      localStorage.setItem('trash2cash_token', data.token);
      saveUser(data.user);
      location.hash = data.user.role === 'admin' ? '#admin' : '#dashboard';
    } catch (err) {
      document.querySelector('#form-error').innerHTML = /* HTML */ `<div class="error">
        ${esc(err.message)}
      </div>`;
    }
  });
}
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-password-toggle]');
  if (!button) return;
  const input = button.form.elements.password;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  button.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  button.setAttribute('aria-pressed', String(show));
});
async function registerPage() {
  const data = await api('/plans');
  const plans = (data.plans || []).filter((p) => p.is_active);
  app.replaceChildren(document.querySelector('#register-template').content.cloneNode(true));
  const planSelect = app.querySelector('[name=plan_id]');
  for (const plan of plans.filter((plan) => Number(plan.price) === 0)) {
    planSelect.add(
      new Option(plan.name + ' - ' + money(plan.price), plan.plan_id, false, plan.name === 'Starter'),
    );
  }
  document.querySelector('#register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget));
    form.plan_id = Number(form.plan_id);
    try {
      const result = await api('/auth/register', post(form));
      localStorage.setItem('trash2cash_token', result.token);
      saveUser(result.user);
      location.hash = '#dashboard';
    } catch (err) {
      document.querySelector('#form-error').innerHTML = /* HTML */ `<div class="error">
        ${esc(err.message)}
      </div>`;
    }
  });
}
async function profilePage() {
  const result = await api('/users/profile');
  const p = result.profile;
  app.innerHTML = wrap(
    /* HTML */ `${pageHead('Your profile', 'Keep your account details up to date.')}
      <div class="dash-grid">
        <form class="panel" id="profile-form">
          <h2>Personal details</h2>
          <div class="form-grid">
            <div class="field">
              <label>Full name</label><input name="full_name" value="${esc(p.full_name)}" required />
            </div>
            <div class="field">
              <label>Phone</label><input name="phone" value="${esc(p.phone)}" required />
            </div>
            <div class="field full"><label>Email</label><input value="${esc(p.email)}" disabled /></div>
            <div class="field full">
              <label>Address</label><textarea name="address" rows="3" required>${esc(p.address)}</textarea>
            </div>
          </div>
          <div class="form-actions"><button class="btn primary">Save profile</button></div>
        </form>
        <article class="panel">
          <span class="eyebrow">Current plan</span>
          <h2>${esc(p.plan_name || 'No plan')}</h2>
          <div class="category-row">
            <span>Monthly bag limit</span><strong>${esc(p.monthly_bag_limit ?? '—')}</strong>
          </div>
          <div class="category-row">
            <span>Max weight per bag</span><strong>${esc(p.max_weight_per_bag ?? '—')} kg</strong>
          </div>
          <div class="category-row">
            <span>Status</span><strong>${esc(p.subscription_status || p.status || '—')}</strong>
          </div>
          <div class="category-row">
            <span>Total points</span><strong>${Number(p.total_points || 0).toLocaleString()}</strong>
          </div>
          <p>
            Subscription start:
            ${p.subscription_started_at ? new Date(p.subscription_started_at).toLocaleDateString() : 'Unavailable'}
          </p>
          <p class="muted">${esc(p.benefits || '')}</p>
        </article>
      </div>`,
  );
  document.querySelector('#profile-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const form = Object.fromEntries(new FormData(e.currentTarget));
      const updated = await api('/users/profile', put(form));
      saveUser(updated.user);
      flash('Profile updated.');
    } catch (err) {
      flash(err.message);
    }
  };
}
export { loginPage, registerPage, profilePage };
