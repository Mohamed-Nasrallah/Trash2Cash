import { barList } from './charts.js';
import { app, api, esc, money, flash, post, put, wrap, pageHead } from './common.js';
const adminTabs = [
  ['overview', 'Overview', 'Boxes'],
  ['plans', 'Plans', 'WalletCards'],
  ['categories', 'Categories', 'Boxes'],
  ['areas', 'Areas & Trucks', 'Truck'],
  ['users', 'Users', 'Users'],
  ['bookings', 'Bookings', 'CalendarDays'],
  ['partners', 'Partners & Rewards', 'Gift'],
  ['settings', 'Rewards Rules', 'Settings'],
  ['notifications', 'Notifications', 'Bell'],
  ['reports', 'Reports', 'BarChart3'],
];
const adminState = { tab: 'overview', data: null, edit: null };
async function loadAdminData() {
  const [
    overview,
    plans,
    categories,
    areas,
    trucks,
    usersData,
    bookings,
    bags,
    partners,
    offers,
    redemptions,
    settings,
    monthly,
  ] = await Promise.all([
    api('/admin/overview'),
    api('/plans'),
    api('/categories?includeInactive=true'),
    api('/bookings/areas?includeInactive=true'),
    api('/trucks'),
    api('/admin/users'),
    api('/admin/bookings'),
    api('/admin/bags'),
    api('/admin/partners'),
    api('/admin/partner-offers'),
    api('/admin/redemptions'),
    api('/admin/settings'),
    api('/admin/reports/monthly'),
  ]);
  adminState.data = {
    overview,
    plans: plans.plans || [],
    categories: categories.categories || [],
    areas: areas.areas || [],
    trucks: trucks.trucks || [],
    users: usersData.users || [],
    bookings: bookings.bookings || [],
    bags: bags.bags || [],
    partners: partners.partners || [],
    offers: offers.offers || [],
    redemptions: redemptions.redemptions || [],
    settings: settings.settings || [],
    monthly: monthly.monthly || [],
  };
}
const statusField = {
  name: 'is_active', label: 'Status', type: 'select', default: true,
  options: [[true, 'Active'], [false, 'Inactive']],
};

function adminForm(entity, fields) {
  const editing = adminState.edit?.entity === entity;
  const row = editing ? adminState.edit.record : {};
  const controls = fields.map(f => {
    const raw = editing ? (row[f.name] ?? '') : (f.default ?? '');
    const value = f.type === 'date' ? String(raw).slice(0, 10) : raw;
    const required = f.required === false ? '' : 'required';
    let control;
    if (f.type === 'textarea') {
      control = `<textarea name="${f.name}" rows="3" minlength="10" maxlength="500" ${required}>${esc(value)}</textarea>`;
    } else if (f.type === 'select') {
      control = `<select name="${f.name}" ${required}>
        ${f.options.map(([id, label]) => `<option value="${esc(id)}" ${String(id) === String(value) ? 'selected' : ''}>${esc(label)}</option>`).join('')}
      </select>`;
    } else if (f.type === 'areas') {
      const selected = new Set((row.areas || []).map(area => area.area_id));
      control = `<select name="area_ids" multiple size="4">
        ${adminState.data.areas.map(a => `<option value="${a.area_id}" ${selected.has(a.area_id) ? 'selected' : ''}>${esc(a.area_name)}, ${esc(a.city)}</option>`).join('')}
      </select>`;
    } else {
      control = `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(value)}"
        ${f.min != null ? `min="${f.min}"` : ''}
        ${f.step ? `step="${f.step}"` : ''} ${required}>`;
    }
    return `<label class="field ${f.type === 'areas' ? 'full' : ''}">${esc(f.label)}${control}</label>`;
  }).join('');
  return `<form class="admin-entity-form glass" data-entity="${entity}">
    <h3>${editing ? 'Edit' : 'Create'} ${entity}</h3>
    <div class="form-grid">${controls}</div>
    <div class="button-row">
      <button type="submit" class="btn primary">${entity === 'truck' ? 'Save truck' : 'Save'}</button>
      ${editing ? '<button class="btn" type="button" id="cancel-edit">Cancel</button>' : ''}
    </div>
  </form>`;
}

function adminRecords(rows, entity, idKey, fields, deletable = true) {
  return `<div class="admin-records glass" data-records="${entity}">
    ${rows.map(row => `<article class="record-row">
      ${fields.map(k => `<span>${esc(k === 'expiry_date' ? row[k]?.slice(0,10) : row[k])}<small>${k.replaceAll('_',' ')}</small></span>`).join('')}
      <div class="button-row">
        <button class="btn" data-admin-edit="${entity}" data-id="${row[idKey]}">Edit</button>
        ${deletable ? `<button class="btn" data-admin-delete="${entity}" data-id="${row[idKey]}">Delete</button>` : ''}
      </div>
    </article>`).join('') || '<p class="empty">No records yet.</p>'}
  </div>`;
}

function redemptionRows(rows) {
  const next = { pending: ['confirmed', 'cancelled'], confirmed: ['fulfilled', 'cancelled'] };
  return `<div class="admin-records glass" data-records="redemptions" aria-label="Redemptions">
    ${rows.map(r => `<article class="record-row">
      <span>${esc(r.full_name)}<small>${esc(r.email)}</small></span>
      <span>${esc(r.partner_name)}<small>${esc(r.offer_title)}</small></span>
      <span>${esc(r.points_used)} pts<small>${new Date(r.redeemed_at).toLocaleDateString()}</small></span>
      <select aria-label="Redemption #${r.redemption_id} status" data-code="${Boolean(r.requires_code)}"
        data-redemption="${r.redemption_id}" ${next[r.status] ? '' : 'disabled'}>
        ${[r.status, ...(next[r.status] || [])].map(status => `<option>${esc(status)}</option>`).join('')}
      </select>
    </article>`).join('') || '<p class="empty">No redemptions yet.</p>'}
  </div>`;
}

function planEditor(plans, record) {
  const plan = record || {
    name: '', monthly_bag_limit: 1, max_weight_per_bag: 1,
    price: 0, bonus_percentage: 0, is_active: true, benefits: '',
  };
  const columns = ['name', 'price', 'monthly_bag_limit', 'max_weight_per_bag', 'bonus_percentage', 'is_active'];
  return /* HTML */ `<section class="admin-editor">
    <h2>Plans &amp; Pricing</h2>
    <form class="admin-entity-form glass" data-entity="plan">
      <h3>${record ? 'Edit' : 'Create'} plan</h3>
      <div class="form-grid">
        <label class="field">Name
          <input name="name" value="${esc(plan.name)}" minlength="2" maxlength="120" required>
        </label>
        <label class="field">Monthly bag limit
          <input name="monthly_bag_limit" type="number" min="1" value="${esc(plan.monthly_bag_limit)}" required>
        </label>
        <label class="field">Max weight per bag (kg)
          <input name="max_weight_per_bag" type="number" min="1" step="0.01" value="${esc(plan.max_weight_per_bag)}" required>
        </label>
        <label class="field">Price
          <input name="price" type="number" min="0" step="0.01" value="${esc(plan.price)}" required>
        </label>
        <label class="field">Bonus percentage
          <input name="bonus_percentage" type="number" min="0" max="999.99" step="0.01" value="${esc(plan.bonus_percentage)}" required>
        </label>
        <label class="field">Status
          <select name="is_active" required>
            <option value="true" ${plan.is_active ? 'selected' : ''}>Active</option>
            <option value="false" ${plan.is_active ? '' : 'selected'}>Inactive</option>
          </select>
        </label>
        <label class="field">Benefits
          <textarea name="benefits" rows="3">${esc(plan.benefits)}</textarea>
        </label>
      </div>
      <div class="button-row">
        <button class="btn primary" type="submit">Save</button>
        ${record ? '<button class="btn" type="button" id="cancel-edit">Cancel</button>' : ''}
      </div>
    </form>
    ${adminRecords(plans, 'plan', 'plan_id', columns)}
  </section>`;
}

function adminTabContent() {
  const d = adminState.data,
    tab = adminState.tab,
    edit = adminState.edit;
  if (tab === 'overview') {
    const s = d.overview.stats;
    return /* HTML */ `<section class="stats-grid analytics-grid">
        ${[
          ['Users', s.users],
          ['Bookings', s.bookings],
          ['Recycled weight', `${Number(s.recycled_weight).toFixed(1)} kg`],
          ['Points issued', s.points_issued],
          ['Trucks', s.trucks],
          ['Active areas', s.active_areas],
          ['Active partners', s.active_partners],
          ['Live partner offers', s.active_partner_offers],
          ['Redemptions', s.redemptions],
        ]
          .map(([l, v]) => `<article class="stat-card glass"><span>${l}</span><strong>${esc(v)}</strong></article>`)
          .join('')}
      </section>
      <div class="split-grid">
        <article class="panel"><h2>Most active areas</h2>
          ${barList(d.overview.active_areas.map(x => [x.area_name + ', ' + x.city, x.pickups]))}
        </article>
        <article class="panel"><h2>Most common waste types</h2>
          ${barList(d.overview.waste_types.map(x => [x.name, x.total_weight]))}
        </article>
      </div>`;
  }
  if (tab === 'plans') return planEditor(d.plans, edit?.record);
  if (tab === 'categories')
    return `<section class="admin-editor">
      <h2>Waste Categories</h2>
      ${adminForm('category', [
        { name: 'name', label: 'Name' },
        { name: 'points_per_kg', label: 'Points per kg', type: 'number', min: 0, step: 0.01, default: 0 },
        statusField,
      ])}
      ${adminRecords(d.categories, 'category', 'category_id', ['name', 'points_per_kg', 'is_active'])}
    </section>`;
  if (tab === 'areas')
    return `<section class="admin-editor">
      <h2>Service Areas &amp; Trucks</h2>
      <div class="editor-pair">
        ${adminForm('area', [
          { name: 'area_name', label: 'Area name' },
          { name: 'city', label: 'City' },
          { name: 'delivery_fee', label: 'Delivery fee', type: 'number', min: 0, step: 0.01, default: 0 },
          statusField,
        ])}
        ${adminForm('truck', [
          { name: 'plate_number', label: 'Plate number' },
          { name: 'driver_name', label: 'Driver' },
          { name: 'current_status', label: 'Status', type: 'select',
            options: ['available', 'assigned', 'maintenance'].map(x => [x, x]) },
          { name: 'current_area', label: 'Current area', required: false },
          { name: 'area_ids', label: 'Reachable areas', type: 'areas' },
        ])}
      </div>
      ${adminRecords(d.areas, 'area', 'area_id', ['area_name', 'city', 'delivery_fee', 'is_active'], false)}
      ${adminRecords(d.trucks, 'truck', 'truck_id', ['plate_number', 'driver_name', 'current_status', 'current_area'])}
    </section>`;
  if (tab === 'users')
    return /* HTML */ `<div class="panel">
      <h2>Accounts and subscriptions</h2>
      ${d.users.map((u) => `<div class="record-row"><span><strong>${esc(u.full_name)}</strong><small>${esc(u.email)} · ${Number(u.total_points || 0)} pts</small></span><select data-user-plan="${u.user_id}">${d.plans.map((p) => `<option value="${p.plan_id}" ${Number(p.plan_id) === Number(u.plan_id) ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select><select data-user-status="${u.user_id}">${['active', 'suspended'].map((s) => `<option ${u.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>`).join('')}
    </div>`;
  if (tab === 'bookings') {
    const actions = {
      scheduled: ['assigned', 'Assign pickup'],
      assigned: ['on_the_way', 'Start pickup'],
      on_the_way: ['completed', 'Accept bags & credit points'],
    };
    return /* HTML */ `<section class="panel">
      <h2>Bookings</h2>
      ${d.bookings
        .map((b) => {
          const action = actions[b.status];
          const trucks = d.trucks.filter(
            (t) =>
              t.truck_id === b.truck_id ||
              (['available', 'assigned'].includes(t.current_status) &&
                t.areas.some((a) => a.area_id === b.area_id)),
          );
          const bags = d.bags.filter((item) => item.booking_id === b.booking_id);
          return /* HTML */ `<div class="record-row">
            <div>
              #${b.booking_id} · ${esc(b.full_name)}
              <small>${esc(b.area_name)} · ${esc(b.status.replaceAll('_', ' '))}</small>
              <small
                >Pickup (Cairo): ${esc(String(b.pickup_date).slice(0, 10))} ·
                ${esc(String(b.pickup_time).slice(0, 5))}</small
              >
              <small
                >${bags.map((item) => '#' + item.bag_id).join(', ')} ·
                ${bags.reduce((total, item) => total + Number(item.total_points), 0)} pts</small
              >
            </div>
            <select
              aria-label="Pickup truck"
              data-booking-truck="${b.booking_id}"
              ${action ? '' : 'disabled'}
            >
              <option value="" ${b.status === 'scheduled' ? '' : 'disabled'}>No truck</option>
              ${trucks.map((t) => `<option value="${t.truck_id}" ${t.truck_id === b.truck_id ? 'selected' : ''}>${esc(t.plate_number)}</option>`).join('')}
            </select>
            ${action ? `<button class="btn primary" data-status="${action[0]}" data-id="${b.booking_id}" ${b.truck_id ? '' : 'disabled'}>${action[1]}</button><button class="btn" data-status="cancelled" data-id="${b.booking_id}">Cancel pickup</button>` : ''}
          </div>`;
        })
        .join('')}
    </section>`;
  }
  if (tab === 'partners')
    return `<section class="admin-editor">
      <h2>Partners, Offers, and Redemptions</h2>
      <div class="editor-pair">
        ${adminForm('partner', [
          { name: 'name', label: 'Partner name' },
          { name: 'category', label: 'Category' },
          { name: 'contact_email', label: 'Contact email', type: 'email', required: false },
          { name: 'phone', label: 'Phone', type: 'tel', required: false },
          { name: 'logo_url', label: 'Logo URL', type: 'url', required: false },
          statusField,
          { name: 'description', label: 'Description', type: 'textarea' },
        ])}
        ${adminForm('offer', [
          { name: 'partner_id', label: 'Partner', type: 'select',
            options: [['', 'Select partner'], ...d.partners.map(p => [p.partner_id, p.name])] },
          { name: 'title', label: 'Offer title' },
          { name: 'points_required', label: 'Points required', type: 'number', min: 1, default: 50 },
          { name: 'discount_type', label: 'Discount type', type: 'select',
            options: ['percentage', 'fixed', 'coupon', 'benefit', 'service'].map(x => [x,x]) },
          { name: 'discount_value', label: 'Discount value', type: 'number', min: 0, step: 0.01, default: 10, required: false },
          { name: 'coupon_code', label: 'Coupon code', required: false },
          { name: 'expiry_date', label: 'Expiry date', type: 'date', required: false },
          statusField,
          { name: 'description', label: 'Description', type: 'textarea' },
        ])}
      </div>
      ${adminRecords(d.partners, 'partner', 'partner_id', ['name', 'category', 'offer_count', 'redemption_count', 'is_active'], false)}
      ${adminRecords(d.offers, 'offer', 'offer_id', ['partner_name', 'title', 'points_required', 'discount_type', 'expiry_date', 'is_active'])}
      ${redemptionRows(d.redemptions)}
    </section>`;
  if (tab === 'settings')
    return /* HTML */ `<form id="settings-form" class="panel">
      <h2>Database driven rewards rules</h2>
      <p class="muted">Edit each live system setting. Values are saved to the backend database.</p>
      <div class="form-grid">
        ${d.settings.map((s) => `<label class="field"><span>${esc(s.setting_key.replaceAll('_', ' '))}</span><input name="${esc(s.setting_key)}" value="${esc(s.setting_value)}"></label>`).join('')}
      </div>
      <div class="form-actions"><button class="btn primary">Save rules</button></div>
    </form>`;
  if (tab === 'notifications')
    return /* HTML */ `<form id="notification-form" class="panel">
      <h2>Send a notification</h2>
      <div class="form-grid">
        <label class="field"
          ><span>Recipient</span
          ><select name="user_id">
            <option value="">All users</option>
            ${d.users.map((u) => `<option value="${u.user_id}">${esc(u.full_name)} · ${esc(u.email)}</option>`).join('')}
          </select></label
        ><label class="field"
          ><span>Type</span
          ><select name="type">
            ${['system', 'booking', 'reward', 'subscription'].map((x) => `<option>${x}</option>`).join('')}
          </select></label
        ><label class="field full"><span>Title</span><input name="title" required /></label
        ><label class="field full"><span>Message</span><textarea name="message" required></textarea></label>
      </div>
      <div class="form-actions"><button class="btn primary">Send notification</button></div>
    </form>`;
  if (tab === 'reports')
    return /* HTML */ `<h2>Reports</h2><section class="split-grid">
        <article class="panel"><h2>Monthly recycling</h2><div class="table-lite">
          ${d.monthly.map(m => `<div><span>${esc(m.month)}</span><strong>${Number(m.recycled_weight).toFixed(1)} kg</strong><small>${m.bags} bags | ${m.points} pts</small></div>`).join('') || 'No report data yet.'}
        </div></article>
        <article class="panel"><h2>Booking status</h2>
          ${barList(d.overview.booking_statuses.map(x => [x.status.replaceAll('_',' '), x.count]))}
        </article>
      </section>
      <div class="panel section">
        <h2>All submitted bags</h2>
        ${d.bags.map((b) => `<div class="record-row"><span><strong>Bag #${b.bag_id} · ${esc(b.full_name)}</strong><small>${esc(b.created_at)}</small></span><span>${esc(b.total_weight)} kg · ${esc(b.total_points)} pts</span><strong>${esc(b.status)}</strong></div>`).join('')}
      </div>`;
  return '';
}
async function adminPage() {
  await loadAdminData();
  app.innerHTML = wrap(
    /* HTML */ `${pageHead('Admin dashboard', 'Control platform data, routing, rewards, pricing, and operations.')}
      <div class="admin-layout">
        <nav class="admin-tabs panel glass">
          ${adminTabs.map(([key, label, icon]) => `<button class="btn small ${adminState.tab === key ? 'primary' : ''}" data-admin-tab="${key}"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#${icon}"></use></svg>${label}</button>`).join('')}
        </nav>
        <section id="admin-content">${adminTabContent()}</section>
      </div>`,
  );
  const reload = async () => {
    await adminPage();
  };
  app.querySelectorAll('[data-admin-tab]').forEach(
    (b) =>
      (b.onclick = () => {
        adminState.tab = b.dataset.adminTab;
        adminState.edit = null;
        adminPage().catch((e) => flash(e.message));
      }),
  );
  app.querySelectorAll('[data-admin-edit]').forEach(
    (b) =>
      (b.onclick = () => {
        const kind = b.dataset.adminEdit,
          id = Number(b.dataset.id),
          d = adminState.data;
        const map = {
          plan: ['plans', 'plan_id'],
          category: ['categories', 'category_id'],
          area: ['areas', 'area_id'],
          truck: ['trucks', 'truck_id'],
          partner: ['partners', 'partner_id'],
          offer: ['offers', 'offer_id'],
        };
        const [list, key] = map[kind];
        adminState.edit = { entity: kind, record: d[list].find((x) => Number(x[key]) === id) };
        adminPage().then(() => {
          app.querySelector(`form[data-entity="${kind}"]`)?.scrollIntoView({ block: 'start' });
        }).catch((e) => flash(e.message));
      }),
  );
  app.querySelectorAll('[data-admin-delete]').forEach(
    (b) =>
      (b.onclick = async () => {
        const kind = b.dataset.adminDelete,
          id = b.dataset.id;
        const routes = {
          plan: `/plans/${id}`,
          category: `/categories/${id}`,
          truck: `/trucks/${id}`,
          offer: `/admin/partner-offers/${id}`,
        };
        try {
          await api(routes[kind], { method: 'DELETE' });
          flash('Record removed or deactivated.');
          adminState.edit = null;
          await reload();
        } catch (e) {
          flash(e.message);
        }
      }),
  );
  document.querySelector('#cancel-edit')?.addEventListener('click', () => {
    adminState.edit = null;
    adminPage().catch((e) => flash(e.message));
  });
  for (const editor of app.querySelectorAll('.admin-entity-form'))
    editor.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget,
        fd = new FormData(form),
        payload = {};
      for (const [k, v] of fd.entries()) {
        if (k === 'area_ids') continue;
        payload[k] = v;
      }
      form
        .querySelectorAll('input[type=number]')
        .forEach((x) => (payload[x.name] = x.value === '' ? null : Number(x.value)));
      if (fd.has('is_active')) payload.is_active = fd.get('is_active') === 'true';
      if (form.dataset.entity === 'truck')
        payload.area_ids = fd.getAll('area_ids').map(Number);
      if (form.dataset.entity === 'offer') {
        payload.partner_id = Number(payload.partner_id);
        payload.points_required = Number(payload.points_required);
        payload.discount_value = payload.discount_value === '' ? null : Number(payload.discount_value);
      }
      const id =
        adminState.edit?.entity === form.dataset.entity &&
        adminState.edit.record[`${form.dataset.entity}_id`];
      const routes = {
        plan: '/plans',
        category: '/categories',
        area: '/trucks/areas',
        truck: '/trucks',
        partner: '/admin/partners',
        offer: '/admin/partner-offers',
      };
      try {
        await api(
          id ? `${routes[form.dataset.entity]}/${id}` : routes[form.dataset.entity],
          id ? put(payload) : post(payload),
        );
        adminState.edit = null;
        flash('Saved successfully.');
        await reload();
      } catch (err) {
        flash(err.message);
      }
    });
  app.querySelectorAll('[data-user-plan],[data-user-status]').forEach(
    (sel) =>
      (sel.onchange = async () => {
        const body = sel.dataset.userPlan ? { plan_id: Number(sel.value) } : { status: sel.value };
        try {
          await api(`/admin/users/${sel.dataset.userPlan || sel.dataset.userStatus}`, put(body));
          flash('User updated.');
          await reload();
        } catch (e) {
          flash(e.message);
        }
      }),
  );
  async function updateBooking(control, id, body) {
    control.disabled = true;
    try {
      await api('/admin/bookings/' + id, put(body));
      flash('Booking updated.');
    } catch (error) {
      flash(error.message);
    }
    await reload();
  }
  app
    .querySelectorAll('[data-booking-truck]')
    .forEach(
      (s) =>
        (s.onchange = () => updateBooking(s, s.dataset.bookingTruck, { truck_id: Number(s.value) || null })),
    );
  app
    .querySelectorAll('[data-status]')
    .forEach((b) => (b.onclick = () => updateBooking(b, b.dataset.id, { status: b.dataset.status })));
  app.querySelectorAll('[data-redemption]').forEach(
    (sel) =>
      (sel.onchange = async () => {
        try {
          await api(
            `/admin/redemptions/${sel.dataset.redemption}`,
            put({
              status: sel.value,
              code:
                sel.dataset.code === 'true' && sel.value === 'fulfilled'
                  ? window.prompt('Customer voucher code') || undefined
                  : undefined,
            }),
          );
          flash('Redemption updated.');
        } catch (e) {
          flash(e.message);
        }
        await reload();
      }),
  );
  document.querySelector('#settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const settings = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api('/admin/settings', put({ settings }));
      flash('Reward rules saved.');
      await reload();
    } catch (err) {
      flash(err.message);
    }
  });
  document.querySelector('#notification-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.currentTarget));
    payload.user_id = payload.user_id ? Number(payload.user_id) : null;
    try {
      await api('/admin/notifications', post(payload));
      flash('Notification sent.');
      document.querySelector('#notification-form')?.reset();
    } catch (err) {
      flash(err.message);
    }
  });
}
export { adminPage, adminState };
