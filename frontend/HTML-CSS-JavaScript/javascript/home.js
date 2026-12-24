import { app, api, user, esc, money, wrap, pageHead } from './common.js';
const goals = [
  [8, 'Decent Work and Economic Growth'],
  [11, 'Sustainable Cities and Communities'],
  [12, 'Responsible Consumption and Production'],
  [13, 'Climate Action'],
  [17, 'Partnerships and the Goals'],
];

async function homePage() {
  const [planData, categoryData] = await Promise.all([api('/plans'), api('/categories')]);
  const plans = (planData.plans || []).filter((p) => p.is_active).slice(0, 3);
  const categories = categoryData.categories || [];
  app.innerHTML = /* HTML */ `<div class="wrap page">
    <section class="hero">
      <div class="hero-copy">
        <span class="eyebrow">Recycling that pays back</span>
        <h1>Turn sorted waste into pickups, points, and visible impact.</h1>
        <p>Book a pickup, submit your recyclable bags, and watch every kilogram become rewards.</p>
        <div class="actions">
          <a class="btn primary" href="${user() ? '#book' : '#register'}"
            >Start Recycling
            <svg class="icon" aria-hidden="true"><use href="assets/icons.svg#ArrowRight"></use></svg></a
          ><a class="btn" href="#plans">Explore plans</a>
        </div>
      </div>
      <div class="impact-strip">
        <span
          ><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#Recycle"></use></svg>Live
          categories</span
        ><span
          ><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#Truck"></use></svg>Routed
          pickups</span
        ><span
          ><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#Leaf"></use></svg>Rewarded
          impact</span
        >
      </div>
    </section>
    <section class="sdg-section">
      <div class="sdg-heading">
        <span class="eyebrow">Sustainable Development Goals</span>
        <h2>This website supports these Sustainable Development Goals.</h2>
      </div>
      <div class="sdg-grid">
        ${goals.map(([id, title]) => `<article class="sdg-card"><img src="assets/sdg-goal-${id}.svg" alt="SDG ${id}"><strong>${title}</strong></article>`).join('')}
      </div>
    </section>
    <section class="section materials">
      <div class="section-title">
        <div>
          <span class="eyebrow">Recyclable materials</span>
          <h2>Every category has a value</h2>
        </div>
      </div>
      <div class="grid">
        ${categories.map((c) => /* HTML */ `<article class="impact-item"><strong>${esc(c.name)}</strong><span>${esc(c.points_per_kg)} points per kg</span></article>`).join('') || '<p class="muted">Categories will appear when the API is available.</p>'}
      </div>
    </section>
    <section class="section">
      <div class="section-title">
        <div>
          <span class="eyebrow">Choose your membership</span>
          <h2>Plans built for your impact</h2>
        </div>
        <a href="#plans" class="btn">All plans →</a>
      </div>
      <div class="grid">${plans.map(planCard).join('')}</div>
    </section>
  </div>`;
}
function planCard(p) {
  const current = user() && Number(user().plan_id) === Number(p.plan_id);
  const starter = !user() && p.name === 'Starter' && Number(p.price) === 0;
  return /* HTML */ `<article class="plan-card glass">
    <span>${esc(p.name)}</span>
    <strong class="price">${money(p.price)}</strong>
    <p>${esc(p.benefits || 'Recycle more and earn more points.')}</p>
    <small>${esc(p.monthly_bag_limit)} bags per month</small>
    <small>${esc(p.max_weight_per_bag)} kg per bag</small>
    <small>${esc(p.bonus_percentage)}% plan bonus</small>
    <button type="button" class="btn primary" ${current || starter ? 'disabled' : ''}>
      ${current ? 'Current plan' : starter ? 'Default plan' : 'Select Plan'}
    </button>
    ${current || starter
      ? `<p>${current ? 'This is your current plan.' : 'New accounts start on this plan.'}</p>`
      : '<p role="status"></p>'}
  </article>`;
}

app.addEventListener('click', (event) => {
  const button = event.target.closest('.plan-card button:enabled');
  if (!button) return;
  for (const message of app.querySelectorAll('.plan-card [role="status"]')) {
    message.textContent = button.parentElement.contains(message)
      ? 'Plan selection is currently unavailable.' : '';
  }
});

async function plansPage() {
  const data = await api('/plans');
  app.innerHTML = wrap(
    /* HTML */ `${pageHead('Plans & pricing', 'Choose how much impact you want to route each month.', 'Plan prices and limits are loaded live from your project database.')}
      <div class="grid">
        ${(data.plans || [])
          .filter((p) => p.is_active)
          .map(planCard)
          .join('')}
      </div>`,
  );
}
function paymentPage() {
  app.innerHTML = wrap(
    '<section class="panel"><h1>Plan selection is currently unavailable.</h1><a href="#plans">View plans</a></section>',
  );
}
export { homePage, plansPage, paymentPage };
