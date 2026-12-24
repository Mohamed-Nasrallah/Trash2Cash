import '../assets/vendor/chart.umd.min.js';
import { esc } from './common.js';

export const colors = ['#63d471', '#23c7bd', '#ffb84d', '#83e28e', '#6be0d8', '#ff8d72'];
const charts = [];

export function clearCharts() {
  while (charts.length) charts.pop().destroy();
}

export function barList(rows) {
  const peak = Math.max(1, ...rows.map(([, value]) => Number(value)));
  return `<div class="bar-list">${rows.map(([label, value]) =>
    `<div class="bar-row"><div><strong>${esc(label)}</strong><span>${Number(value)}</span></div>
    <i style="width:${100 * Number(value) / peak}%"></i></div>`).join('') || '<p>No data yet.</p>'}</div>`;
}

export function chartBox(id, label, rows) {
  if (!rows.length) return '<div class="chart-empty">No analytics data yet.</div>';
  return `<div class="plot"><canvas id="${id}" role="img" aria-label="${label}"></canvas></div>`;
}

export function drawCharts(months, waste) {
  clearCharts();
  const style = getComputedStyle(document.documentElement);
  const color = style.getPropertyValue('--muted');
  const light = document.documentElement.dataset.theme === 'light';
  const labels = months.map(m => m.month_label);
  function plot(id, type, names, datasets) {
    const canvas = document.getElementById(id);
    if (!canvas) return;
    const ring = type === 'doughnut';
    const options = {
      maintainAspectRatio: false,
      animation: { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700 },
      interaction: { mode: ring ? 'nearest' : 'index', intersect: ring },
      plugins: {
        legend: {
          position: 'bottom', onClick: null,
          labels: { color, boxWidth: 14, boxHeight: 11, font: { size: 14 }, padding: 12 }
        },
        tooltip: {
          backgroundColor: style.getPropertyValue('--panel'),
          titleColor: style.color, bodyColor: style.color,
          borderColor: style.getPropertyValue('--line'), borderWidth: 1, padding: 12,
          callbacks: ring ? { label: ctx => ' Weight: ' + ctx.raw + ' kg' } : {}
        }
      }
    };
    if (ring) options.cutout = '69%';
    else options.scales = {
      x: { grid: { display: false }, border: { display: false }, ticks: { color, maxRotation: 0, autoSkipPadding: 14 } },
      y: { beginAtZero: true, border: { display: false }, grid: { color: light ? '#121f1217' : '#ffffff17' },
           ticks: { color, maxTicksLimit: 6, precision: 0 } }
    };
    charts.push(new window.Chart(canvas, { type, data: { labels: names, datasets }, options }));
  }
  plot('points-chart', 'line', labels, [{
    label: 'Points', data: months.map(m => m.points), borderColor: colors[0],
    cubicInterpolationMode: 'monotone', fill: true, pointRadius: months.length === 1 ? 4 : 0, pointHoverRadius: 5,
    backgroundColor: ({chart}) => {
      const gradient = chart.ctx.createLinearGradient(0, 0, 0, chart.chartArea?.bottom || chart.height);
      gradient.addColorStop(0, '#63d47199');
      gradient.addColorStop(1, '#63d4710a');
      return gradient;
    }
  }]);
  plot('bags-chart', 'bar', labels, [
    { label: 'Bags', data: months.map(m => m.bags), backgroundColor: colors[1], borderRadius: 8 },
    { label: 'Weight (kg)', data: months.map(m => m.recycled_weight), backgroundColor: colors[2], borderRadius: 8 }
  ]);
  plot('waste-chart', 'doughnut', waste.map(w => w.name), [{
    data: waste.map(w => w.weight), backgroundColor: colors, spacing: 4, borderWidth: 0, hoverOffset: 4
  }]);
}

new MutationObserver(() => {
  const light = document.documentElement.dataset.theme === 'light';
  const style = getComputedStyle(document.documentElement);
  const color = style.getPropertyValue('--muted');
  for (const chart of charts) {
    const { plugins, scales } = chart.options;
    plugins.legend.labels.color = color;
    Object.assign(plugins.tooltip, {
      backgroundColor: style.getPropertyValue('--panel'), titleColor: style.color,
      bodyColor: style.color, borderColor: style.getPropertyValue('--line')
    });
    if (scales.y) {
      scales.x.ticks.color = scales.y.ticks.color = color;
      scales.y.grid.color = light ? '#121f1217' : '#ffffff17';
    }
    chart.update('none');
  }
}).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
