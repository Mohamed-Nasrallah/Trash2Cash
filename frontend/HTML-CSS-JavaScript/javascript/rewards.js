import { app, api, user, saveUser, esc, flash, post, wrap, pageHead } from './common.js';
function partnerCard(partner, balance) {
  const offers = partner.offers || [];
  return `<article class="partner-card">
    <div class="badge-row">
      <span>${esc(partner.category)}</span>
      <span>${offers.length} ${offers.length === 1 ? 'offer' : 'offers'}</span>
    </div>
    <h3>${esc(partner.name)}</h3>
    <p>${esc(partner.description)}</p>
    ${offers.map(offer => `
      <form class="offer-row" data-id="${offer.offer_id}" data-eligible="${Boolean(offer.can_redeem)}">
        <div><strong>${esc(offer.title)}</strong><small>${esc(offer.description)}</small></div>
        <div class="offer-action">
          ${offer.variable_points
            ? `<label>Points to use<input type="number" min="1" max="${balance}" step="1" required ${balance < 1 ? 'disabled' : ''}></label>`
            : `<strong>${esc(offer.points_required)} pts</strong>`}
          <button class="btn primary" type="submit" ${offer.variable_points || !offer.can_redeem ? 'disabled' : ''}>
            ${offer.variable_points ? 'Create voucher' : offer.can_redeem ? 'Redeem' : 'Need ' + esc(offer.points_shortfall) + ' more'}
          </button>
          ${!offer.can_redeem && offer.variable_points ? '<small>Not enough points.</small>' : ''}
        </div>
      </form>`).join('') || '<small>No active offers.</small>'}
  </article>`;
}

async function rewardsPage() {
  const [r, p, rd] = await Promise.all([
    api('/users/rewards'),
    api('/partners'),
    api('/partners/redemptions'),
  ]);
  const currentPoints = Number(r.total_points ?? user()?.total_points ?? 0);

  app.innerHTML = wrap(
    /* HTML */ `${pageHead('Rewards', 'Redeem your recycling points with curated partners and track every reward you unlock.')}
      <section class="stats-grid rewards-stats">
        <article class="stat-card glass"><span>Available points</span><strong>${currentPoints.toLocaleString()}</strong><small>Ready for redemption</small></article>
        <article class="stat-card glass"><span>Cash wallet</span><strong>${Number(r.cash_balance || 0).toLocaleString()} EGP</strong><small>Available wallet balance</small></article>
        <article class="stat-card glass"><span>Live partner offers</span><strong>${(p.partners || []).reduce((n,x) => n + (x.offers || []).length, 0)}</strong><small>Database-managed rewards</small></article>
        <article class="stat-card glass"><span>Redemptions</span><strong>${(rd.redemptions || []).length}</strong><small>Your claim history</small></article>
        <article class="stat-card glass"><span>Achievements</span><strong>${(r.achievements || []).length}</strong><small>Badges earned so far</small></article>
      </section>
      <section class="panel section">
        <span class="eyebrow">Points to cash</span>
        <h2>Convert points to your cash wallet</h2>
        <form id="cash-conversion-form">
          <button class="btn primary">Convert to cash</button>
          <p role="status"></p>
        </form>
      </section>
      <section class="panel section">
        <span class="eyebrow">Sustainability</span>
        <h2>Donate 150 points to plant a tree</h2>
        <p class="muted">Use your points to support tree planting through Trash2Cash partners.</p>
        <button class="btn primary" id="tree-donation" ${currentPoints < 150 ? 'disabled' : ''}>
          Donate 150 points
        </button>
      </section>
      <section class="dash-grid">
        <article class="panel">
          <h2>Points history</h2>
          ${(r.history || []).map((x) => `<div class="simple-row"><span>${esc(x.reason)}</span><strong>${Number(x.points) > 0 ? '+' : ''}${esc(x.points)} pts</strong></div>`).join('') || '<p class="muted">No points history yet.</p>'}
        </article>
        <article class="panel">
          <h2>Achievements</h2>
          ${(r.achievements || []).map((x) => `<div class="simple-row"><span><strong>${esc(x.title)}</strong><br><small>${esc(x.description)}</small></span><span>✦</span></div>`).join('') || '<p class="muted">Submit bags to unlock achievements.</p>'}
        </article>
      </section>
      <section class="panel section marketplace">
        <div class="section-title">
          <h2><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#Store"></use></svg>Partner marketplace</h2>
          <small>Browse active partners, compare offers, and redeem instantly.</small>
        </div>
        <div class="partner-grid">
          ${(p.partners || []).map(partner => partnerCard(partner, currentPoints)).join('') || '<p class="muted">No active partners.</p>'}
        </div>
      </section>`,
  );
  app.insertAdjacentHTML(
    'beforeend',
    wrap(
      /* HTML */ `<section class="panel">
        <h2>Redemption history</h2>
        ${rd.redemptions.map((r) => `<div class="simple-row"><span>${esc(r.partner_name)} · ${esc(r.title)}<small>${esc(r.status)} · ${esc(r.voucher_code || r.coupon_code || r.confirmation_code)} · ${new Date(r.redeemed_at).toLocaleDateString()}</small></span><strong>${r.points_used} pts</strong></div>`).join('') || 'No redemptions yet.'}
      </section>`,
    ),
  );

  document.querySelector('#tree-donation').onclick = async () => {
    try {
      const result = await api('/users/rewards/tree-donation', post({}));
      saveUser({ ...user(), total_points: result.remaining_points });
      flash(result.confirmation_message);
      await rewardsPage();
    } catch (e) {
      flash(e.message);
    }
  };
  document.querySelector('#cash-conversion-form').onsubmit = (e) => {
    e.preventDefault();
    e.currentTarget.querySelector('[role=status]').textContent = 'Cash conversion is currently unavailable.';
  };
  const forms = app.querySelectorAll('.offer-row');
  let pending = false;
  const updates = [];
  forms.forEach((form) => {
    const button = form.querySelector('button');
    const input = form.querySelector('input');
    const eligible = form.dataset.eligible === 'true';
    function update() {
      button.disabled = pending || !eligible || (input && !input.validity.valid);
    }
    updates.push(update);
    if (input) input.oninput = update;
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (pending || button.disabled || !form.reportValidity()) return;
      pending = true;
      updates.forEach(refresh => refresh());
      try {
        const result = await api(
          `/partners/offers/${form.dataset.id}/redeem`,
          post(input ? { points: Number(input.value) } : {}),
        );
        saveUser({ ...user(), total_points: result.remaining_points });
        if (input) input.value = '';
        const dialog = document.createElement('dialog');
        dialog.setAttribute('aria-label', 'Voucher created');
        const message = document.createElement('p');
        message.textContent = result.confirmation_message;
        const done = document.createElement('button');
        done.textContent = 'Done';
        done.onclick = () => dialog.close();
        dialog.append(message, done);
        dialog.addEventListener('close', () => dialog.remove(), { once: true });
        document.body.append(dialog);
        dialog.showModal();
        await rewardsPage();
      } catch (e) {
        pending = false;
        updates.forEach(refresh => refresh());
        flash(e.message);
      }
    };
  });
}
export { rewardsPage };
