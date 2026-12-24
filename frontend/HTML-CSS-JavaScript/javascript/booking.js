import { app, api, post, esc, flash, wrap, pageHead } from './common.js';
import { mapsLinkMessage, isMapsLink } from './maps-link.mjs';
const pickupClock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
async function bookPage() {
  const [cd, ad] = await Promise.all([api('/categories'), api('/bookings/areas')]);
  const categories = cd.categories || [],
    areas = ad.areas || [];
  app.replaceChildren(document.querySelector('#booking-template').content.cloneNode(true));
  const bookingForm = document.querySelector('#booking-form');
  bookingForm.elements.pickup_date.min = pickupClock.format(new Date()).slice(0, 10);
  for (const area of areas) {
    const label = `${area.area_name}, ${area.city}`;
    bookingForm.elements.area_id.add(new Option(label, area.area_id));
  }
  const rows = document.querySelector('#bag-items');
  function updateRows() {
    const single = rows.children.length === 1;
    for (const row of rows.children) {
      row.querySelector('button').disabled = single;
      row.querySelector('input').min = single ? '1' : '0.01';
    }
    document.querySelector('#quote-result').replaceChildren();
  }
  rows.addEventListener('input', updateRows);
  const addRow = () => {
    const row = document.createElement('div');
    row.className = 'bag-row';
    row.innerHTML = /* HTML */ `<select class="category-select control">
        <option value="">Category</option>
        ${categories.map((c) => /* HTML */ `<option value="${c.category_id}">${esc(c.name)}</option>`).join('')}</select
      ><input
        class="weight-input control"
        type="number"
        min="0.01"
        step="0.01"
        placeholder="Weight kg"
      /><button type="button" aria-label="Remove">×</button>`;
    row.querySelector('button').onclick = () => {
      if (rows.children.length === 1) return;
      row.remove();
      updateRows();
    };
    rows.append(row);
    updateRows();
  };
  addRow();
  document.querySelector('#add-item').onclick = addRow;
  const pending = document.querySelector('#pending');
  async function refreshBags() {
    const { bags } = await api('/bags');
    const ready = bags.filter((b) => b.status === 'pending' && !b.booking_id);
    pending.innerHTML = ready
      .map((b) => `<p>Bag #${b.bag_id} · ${b.total_weight} kg · ${b.total_points} pts after collection</p>`)
      .join('');
  }
  refreshBags().catch((error) => {
    if (error.name !== 'AbortError') flash(error.message);
  });

  const items = () => {
    const selected = [...rows.querySelectorAll('.bag-row')].map((row) => ({
      category_id: Number(row.querySelector('.category-select').value),
      weight: Number(row.querySelector('.weight-input').value),
    }));
    if (selected.some((item) => !item.category_id)) throw new Error('Choose a category for each item.');
    if (selected.some((item) => item.weight <= 0))
      throw new Error(
        selected.length === 1
          ? 'Bag weight must be greater than or equal to 1 kg.'
          : 'Each item must have a positive weight.',
      );
    if (selected.some((item) => Number(item.weight.toFixed(2)) !== item.weight)) {
      throw new Error('Use up to two decimal places for each weight.');
    }
    const total = selected.reduce((sum, item) => sum + Math.round(item.weight * 100), 0);
    if (total < 100) throw new Error('Bag weight must be greater than or equal to 1 kg.');
    return selected;
  };
  const showQuote = (q) => {
    document.querySelector('#quote-result').innerHTML = /* HTML */ `<div class="quote">
      <strong>${esc(q.total_points)} points</strong
      ><span
        >${esc(q.total_weight)} kg · base ${esc(q.base_points)} · plan bonus ${esc(q.plan_bonus_points)}</span
      >${(q.bonuses || []).map((b) => /* HTML */ `<div>${esc(b.label)}: +${esc(b.points)} pts</div>`).join('')}
    </div>`;
  };
  document.querySelector('#quote').onclick = async () => {
    try {
      const result = await api('/bags/quote', post({ items: items() }));
      showQuote(result.quote);
    } catch (e) {
      flash(e.message);
    }
  };
  document.querySelector('#submit-bag').onclick = async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const result = await api('/bags', post({ items: items() }));
      rows.replaceChildren();
      addRow();
      showQuote(result.quote);
      flash('Bag submitted. Points will be credited after collection.');
      await refreshBags();
    } catch (error) {
      flash(error.message);
    } finally {
      button.disabled = false;
    }
  };

  const address = bookingForm.elements.address;
  const validateAddress = () =>
    address.setCustomValidity(address.value && !isMapsLink(address.value) ? mapsLinkMessage : '');
  address.addEventListener('input', validateAddress);
  address.addEventListener('blur', () => {
    validateAddress();
    if (address.validity.customError) address.reportValidity();
  });
  const validateTime = () => {
    const { pickup_date: date, pickup_time: time } = bookingForm.elements;
    const past = date.value && time.value && date.value + ' ' + time.value <= pickupClock.format(new Date());
    time.setCustomValidity(past ? 'Choose a future pickup time (Cairo time).' : '');
    return time;
  };
  bookingForm.addEventListener('input', validateTime);
  bookingForm.elements.pickup_time.addEventListener('blur', () => {
    if (validateTime().validity.customError) bookingForm.elements.pickup_time.reportValidity();
  });
  bookingForm.onsubmit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const payload = Object.fromEntries(new FormData(form));
    payload.area_id = Number(payload.area_id);
    try {
      validateAddress();
      if (!validateTime().reportValidity() || !address.reportValidity()) return;
      const { bags } = await api('/bags');
      payload.bag_ids = bags
        .filter((bag) => bag.status === 'pending' && !bag.booking_id)
        .map((bag) => bag.bag_id);
      if (!payload.bag_ids.length) throw new Error('Submit at least one bag before scheduling a pickup.');
      const result = await api('/bookings', post(payload));
      flash(`Pickup #${result.booking.booking_id} scheduled.`);
      form.reset();
      await refreshBags();
    } catch (err) {
      flash(err.message);
    }
  };
}
async function trackPage() {
  const data = await api('/bookings');
  const bookings = data.bookings || [];
  app.innerHTML = wrap(
    /* HTML */ `${pageHead('Track pickup', 'Follow a scheduled pickup.', 'See its current status, assigned truck, and estimated arrival.')}
      <section class="panel">
        <div class="form-grid">
          <div class="field">
            <label>Choose a booking</label
            ><select id="booking-select">
              <option value="">Choose pickup</option>
              ${bookings.map((b) => /* HTML */ `<option value="${b.booking_id}">#${b.booking_id} · ${esc(b.pickup_date)} · ${esc(b.status)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>&nbsp;</label><button class="btn primary" id="track-button">Track pickup →</button>
          </div>
        </div>
        <div id="tracking-result"></div>
      </section>`,
  );
  document.querySelector('#track-button').onclick = async () => {
    const id = document.querySelector('#booking-select').value;
    if (!id) return;
    try {
      const result = await api(`/bookings/track/${id}`);
      const b = result.booking;
      const steps = ['scheduled', 'assigned', 'on_the_way', 'completed'];
      const active = steps.indexOf(b.status);
      document.querySelector('#tracking-result').innerHTML = /* HTML */ `<div class="section">
        <h2>Pickup #${esc(b.booking_id)}</h2>
        <div class="track-status">
          ${steps.map((s, i) => `<span class="${i <= active ? 'active' : ''}">${s.replaceAll('_', ' ')}</span>`).join('')}
        </div>
        <p>${esc(b.address)}</p>
        <div class="category-row"><span>Area</span><strong>${esc(b.area_name)}, ${esc(b.city)}</strong></div>
        <div class="category-row"><span>Truck</span><strong>${esc(b.plate_number || 'Pending')}</strong></div>
        <div class="category-row"><span>Driver</span><strong>${esc(b.driver_name || 'Pending')}</strong></div>
        <div class="category-row">
          <span>Estimated arrival</span><strong>${esc(b.estimated_arrival || 'To be assigned')}</strong>
        </div>
      </div>`;
      if (['scheduled', 'assigned'].includes(b.status)) {
        const cancel = document.createElement('button');
        cancel.className = 'btn';
        cancel.textContent = 'Cancel pickup';
        cancel.onclick = async () => {
          try {
            await api('/bookings/' + b.booking_id + '/cancel', { method: 'PATCH' });
            flash('Pickup cancelled.');
            await trackPage();
          } catch (err) {
            flash(err.message);
          }
        };
        document.querySelector('#tracking-result').append(cancel);
      } else if (b.status === 'cancelled') document.querySelector('#tracking-result').append('Cancelled');
    } catch (e) {
      flash(e.message);
    }
  };
}
export { bookPage, trackPage };
