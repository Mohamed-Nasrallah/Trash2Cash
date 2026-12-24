import { app, api, esc, flash, wrap, pageHead } from './common.js';
import { colors, barList, chartBox, drawCharts } from './charts.js';

const icon = name => `<svg class="icon" aria-hidden="true"><use href="assets/icons.svg#${name}"></use></svg>`;
const points = n => Number(n).toLocaleString();
const kg = n => Number(n).toFixed(1) + ' kg';
const badges = person => (person.badges || []).map(label => `<span>${esc(label)}</span>`).join('');

function statistics(a, stats) {
  const growth = a.monthly_growth_percentage;
  const change = (growth >= 0 ? '+' : '') + growth.toFixed(1) + '%';
  const cards = [
    ['Total Points', points(a.total_points), (stats.plan_name || 'Member plan') + ' | available balance', 'WalletCards', 'accent'],
    ['Points This Month', points(a.points_this_month), points(a.previous_month_points) + ' last month', 'Coins', 'primary'],
    ['Monthly Growth', change, 'Points vs previous month', 'TrendingUp', 'warm'],
    ['Recycled Weight', kg(a.recycled_weight_this_month), kg(a.previous_month_recycled_weight) + ' last month', 'Weight'],
    ['Bags This Month', a.total_bags_this_month, a.previous_month_bags + ' last month', 'ShoppingBag'],
    ['Active Pickups', stats.active_pickups, 'Scheduled, assigned, or on the way', 'CalendarClock']
  ];
  return cards.map(([label, value, meta, symbol, tone], i) => `
    <article class="stat-card glass stat-card-${tone || 'default'}">
      <div class="stat-card-head"><span>${label}</span><i class="stat-card-icon">${icon(symbol)}</i></div>
      <strong>${esc(value)}</strong>
      ${i === 0 ? `<small class="trend ${growth >= 0 ? 'positive' : 'negative'}">${change} vs last month</small>` : ''}
      <small>${esc(meta)}</small>
    </article>`).join('');
}

function ranking(board, compact = false) {
  const rows = board.top_users.slice(0, compact ? 5 : 10);
  return `<article class="panel">
    <div class="section-title"><h2>${icon('Trophy')}${compact ? 'Leaderboard' : 'Top 10 recyclers'}</h2>
      <small>${esc(board.period_label)}</small></div>
    <div class="leaderboard-list ${compact ? 'compact' : ''}">
      ${rows.map(person => `<div class="leaderboard-row ${board.current_user?.user_id === person.user_id ? 'is-current' : ''}">
        <div class="leaderboard-rank">#${person.rank}</div>
        <div><strong>${esc(person.full_name)}</strong>
          <small>${compact ? points(person.points) + ' pts' : esc(person.plan_name || 'Member') + ' | ' + person.total_bags + ' bags'} | ${kg(person.total_recycled_weight)}</small>
        </div>
        ${compact ? '' : `<div class="leaderboard-points"><strong>${points(person.points)}</strong><small>points</small></div>`}
      </div>`).join('') || '<p>No leaderboard entries yet.</p>'}
    </div>
    ${compact && board.current_user ? `<div class="leaderboard-inline-card"><span>Your rank</span>
      <strong>#${board.current_user.rank}</strong><small>${points(board.current_user.points)} pts | ${esc(board.current_user.plan_name || 'Member')}</small></div>` : ''}
    ${compact ? '<a class="btn" href="#leaderboard">Open full leaderboard</a>' : ''}
  </article>`;
}

export async function dashboardPage() {
  const [d, notes, board] = await Promise.all([
    api('/users/dashboard'), api('/notifications'), api('/users/leaderboard?period=all-time')
  ]);
  const months = d.analytics_series;
  const waste = d.waste_distribution.filter(row => row.weight > 0);
  const impact = d.environmental_impact;
  app.innerHTML = wrap(`<div class="analytics">
    ${pageHead('User dashboard', 'Your recycling activity, rewards, and scheduled pickups.')}
    <section class="stats-grid analytics-grid">${statistics(d.analytics_overview, d.stats)}</section>
    <section class="split-grid">
      <article class="panel chart-panel">
        <h2>${icon('TrendingUp')} Analytics Overview</h2>
        <small>Points earned from recycled bags by month.</small>
        ${chartBox('points-chart', 'Monthly points', months)}
      </article>
      <article class="panel"><h2>Waste mix</h2>
        ${barList(d.category_breakdown.map(row => [row.name, row.weight]))}
      </article>
      <article class="panel image-panel">
        <img src="assets/impact.jpg" alt="Recycling" />
        <div><span class="eyebrow">Environmental impact</span>
          <h2>${icon('Leaf')} ${impact.co2_saved_kg} kg CO2 saved</h2>
          <p>${impact.water_saved_liters} liters of water protected by your recycled volume.</p>
        </div>
      </article>
    </section>
    <section class="split-grid">
      <article class="panel chart-panel">
        <h2>${icon('PackageCheck')} Monthly Bags</h2>
        <small>Bags submitted and weight recycled by month.</small>
        ${chartBox('bags-chart', 'Monthly bags and recycled weight in kilograms', months)}
      </article>
      ${ranking(board, true)}
      <article class="panel"><h2>Recent bags</h2><div class="table-lite">
        ${d.recent_bags.map(b => `<div><span>Bag #${b.bag_id}</span><strong>${b.total_weight} kg</strong>
          <small>${esc(b.status)} | ${b.total_points} pts</small></div>`).join('') || 'No bags submitted yet.'}
      </div></article>
    </section>
    <section class="split-grid dashboard-bottom-grid">
      <article class="panel chart-panel">
        <h2>${icon('Leaf')} Waste Distribution</h2>
        <small>Category share based on total recycled weight.</small>
        <div class="${waste.length ? 'pie-layout' : ''}">
          ${chartBox('waste-chart', 'Recycled weight by category', waste)}
          <div class="pie-legend-list">${waste.map((w,i) => `<div>
            <i style="background:${colors[i % colors.length]}"></i><span>${esc(w.name)}</span><strong>${kg(w.weight)}</strong>
          </div>`).join('')}</div>
        </div>
      </article>
      <article class="panel"><h2>Monthly summary</h2><div class="table-lite">
        ${months.slice(-6).reverse().map(m => `<div><span>${esc(m.month_label)}</span><strong>${m.points} pts</strong>
          <small>${m.bags} bags | ${kg(m.recycled_weight)}</small></div>`).join('') || 'No monthly activity yet.'}
      </div></article>
    </section>
    <section class="panel"><h2>Notifications</h2><div class="table-lite">
      ${notes.notifications.slice(0,5).map(n => `<div><span>${esc(n.title)}</span>
        ${n.is_read ? 'Read' : `<button class="btn small" data-read="${n.notification_id}">Mark read</button>`}
        <small>${esc(n.message)}</small></div>`).join('') || 'No alerts yet.'}
    </div></section>
    <section class="panel section"><h2>Upcoming pickups</h2><div class="table-lite">
      ${d.upcoming_bookings.filter(b => ['scheduled','assigned','on_the_way'].includes(b.status)).map(b =>
        `<div><span>#${b.booking_id} | ${esc(String(b.pickup_date).slice(0,10))} | ${esc(String(b.pickup_time).slice(0,5))}</span><small>${esc(b.status)}</small></div>`).join('') || 'No upcoming pickups.'}
    </div><div class="actions"><a class="btn primary" href="#book">Book pickup</a><a class="btn" href="#track">Track a pickup</a><a class="btn" href="#rewards">Explore rewards</a></div></section>
  </div>`);
  drawCharts(months, waste);
  app.querySelectorAll('[data-read]').forEach(button => {
    button.onclick = async () => {
      try {
        await api('/notifications/' + button.dataset.read + '/read', { method: 'PATCH' });
        button.replaceWith('Read');
      } catch (error) { flash(error.message); }
    };
  });
}

export async function leaderboardPage() {
  const monthly = location.hash.endsWith('/monthly');
  const board = await api('/users/leaderboard?period=' + (monthly ? 'monthly' : 'all-time'));
  const me = board.current_user;
  const podium = [2,1,3].map(rank => board.top_users.find(p => p.rank === rank)).filter(Boolean);
  app.innerHTML = wrap(`<div class="analytics">
    ${pageHead('Leaderboard', "The clean-impact rankings for the community's top recyclers.")}
    <section class="leaderboard-hero glass">
      <div><span class="eyebrow">Ranking window</span><h2>${esc(board.period_label)}</h2>
        <p>${board.participants} active recyclers are competing on points first, then recycled weight, then member seniority.</p></div>
      <div class="period-switch">
        <a href="#leaderboard" class="${monthly ? '' : 'active'}">All-time</a>
        <a href="#leaderboard/monthly" class="${monthly ? 'active' : ''}">Monthly</a>
      </div>
    </section>
    <section class="leaderboard-podium">
      ${podium.map(p => `<article class="leader-card glass place-${p.rank}">
        <div class="leader-rank">${icon(p.rank === 1 ? 'Crown' : 'Medal')} #${p.rank}</div>
        <strong>${esc(p.full_name)}</strong><p>${points(p.points)} pts</p><small>${kg(p.total_recycled_weight)} recycled</small>
        <div class="badge-row">${badges(p)}</div></article>`).join('')}
    </section>
    <section class="split-grid leaderboard-layout">
      ${ranking(board)}
      <article class="panel current-rank-panel"><h2>${icon('Sparkles')} Your standing</h2>
        ${me ? `<div class="current-rank-card">
          <span class="eyebrow">Current position</span><strong>#${me.rank}</strong><p>${esc(me.full_name)}</p>
          <div class="current-rank-stats">
            <div><small>Leaderboard points</small><strong>${points(me.points)}</strong></div>
            <div><small>Available balance</small><strong>${points(me.available_points)}</strong></div>
            <div><small>Recycled weight</small><strong>${kg(me.total_recycled_weight)}</strong></div>
            <div><small>Profile summary</small><strong>${me.total_bags} bags | ${esc(me.plan_name || 'Member')}</strong></div>
          </div><div class="badge-row">${badges(me)}</div>
          <small>Member since ${new Date(me.created_at).toLocaleDateString()}</small>
        </div>` : 'Your ranking will appear after your account joins the board.'}
        <a href="#book" class="btn primary">Book pickup</a>
      </article>
    </section>
  </div>`);
}
