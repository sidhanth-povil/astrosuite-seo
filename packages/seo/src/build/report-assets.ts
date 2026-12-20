/** The styles of the HTML report. The report is one file: nothing is loaded from anywhere else. */
export const REPORT_CSS = `
:root {
  --bg: #090909;
  --bar: #111111;
  --surface: #1a1a1a;
  --filter-bg: #1b1b1b;
  --pill-active: #252525;
  --hover: #222222;
  --pressed: #2a2a2a;

  --border-bar: #242424;
  --border-card: #262626;
  --border-tile: #252525;
  --border-filter: #292929;
  --border-pill: #333333;
  --border-thead: #303030;
  --border-row: #202020;
  --rule-url: #454545;
  --rule-legend: #4b4b4b;

  --ink: #fafafa;
  --ink-muted: #868686;
  --ink-dim: #7b7b7b;
  --ink-thead: #8b8b8b;
  --ink-group: #a3a3a3;
  --ink-row: #c9c9c9;
  --ink-selected: #eeeeee;
  --ink-off: #6e6e6e;

  --error: #e5484d;
  --warning: #f5a524;
  --known: #8e8e93;
  --positive: #3fb950;
  --baseline: #484848;

  --font-sans: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace;
}

*, *::before, *::after {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

html {
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 16px;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  scroll-behavior: smooth;
}

body {
  background: var(--bg);
  color: var(--ink);
  min-height: 100vh;
  line-height: 1.5;
}

a {
  color: inherit;
  text-decoration: none;
}

button {
  font-family: inherit;
  background: none;
  border: none;
  color: inherit;
  cursor: pointer;
}

/* Top Bar */
.topbar {
  width: 100%;
  min-height: 54px;
  background: var(--bar);
  border-bottom: 1px solid var(--border-bar);
  padding: 0 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 22px;
}

.topbar-left {
  display: flex;
  align-items: center;
  gap: 22px;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13.5px;
  line-height: 18px;
  font-weight: 500;
  color: var(--ink);
}

.site-badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 13px;
  line-height: 18px;
  color: var(--ink);
  transition: background 150ms ease;
}

.site-badge:hover {
  background: var(--hover);
}

.site-badge svg {
  color: #888888;
  flex-shrink: 0;
}

.topbar-nav {
  display: flex;
  align-items: center;
  gap: 18px;
}

.topbar-nav a {
  font-size: 13px;
  line-height: 18px;
  color: var(--ink-muted);
  transition: color 150ms ease;
}

.topbar-nav a:hover,
.topbar-nav a:focus-visible {
  color: var(--ink);
  outline: none;
}

/* Layout Containers */
.hero {
  max-width: 1088px;
  margin: 0 auto;
  padding: 46px 32px 40px;
}

.hero-title-wrap {
  overflow: hidden;
}

.hero-title {
  font-size: 32px;
  line-height: 38px;
  font-weight: 600;
  letter-spacing: -0.8px;
  color: var(--ink);
  animation: riseIn 400ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.hero-subtitle {
  margin-top: 10px;
  font-size: 15.5px;
  line-height: 23px;
  font-weight: 400;
  color: var(--ink-muted);
}

.report-col {
  max-width: 1024px;
  margin: 0 auto;
  padding: 0 24px;
}

.section {
  margin-top: 56px;
}

.section-heading {
  font-size: 20px;
  line-height: 26px;
  font-weight: 600;
  letter-spacing: -0.3px;
  color: var(--ink);
}

/* Score Card */
.score-card {
  background: var(--surface);
  border: 1px solid var(--border-card);
  border-radius: 12px;
  padding: 28px 30px 26px;
  animation: fadeIn 300ms ease 120ms both;
}

.score-top {
  display: grid;
  grid-template-columns: 44% 1fr;
  gap: 30px;
  align-items: start;
}

.score-value-wrap {
  display: flex;
  align-items: flex-start;
  gap: 6px;
}

.score-value {
  font-size: 76px;
  line-height: 72px;
  font-weight: 400;
  letter-spacing: -2px;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.score-max {
  font-size: 12px;
  line-height: 16px;
  color: var(--ink-muted);
  margin-top: 8px;
}

.score-meta-title {
  font-size: 15.5px;
  line-height: 22px;
  font-weight: 500;
  color: var(--ink);
}

.score-meta-note {
  margin-top: 6px;
  font-size: 12px;
  line-height: 18px;
  color: var(--ink-muted);
}

/* Signature Score Bar */
.score-bar-wrap {
  margin-top: 34px;
  position: relative;
  max-width: 330px;
  padding-bottom: 14px;
}

.score-bar {
  height: 4px;
  width: 100%;
  border-radius: 4px;
  background: var(--border-row);
  display: flex;
  overflow: hidden;
}

.score-seg {
  height: 100%;
  transform-origin: left center;
  transform: scaleX(0);
}

.score-seg--err {
  width: var(--err);
  background: var(--error);
  animation: drawBar 200ms cubic-bezier(0.4, 0, 0.2, 1) 420ms forwards;
}

.score-seg--warn {
  width: var(--warn);
  background: var(--warning);
  animation: drawBar 200ms cubic-bezier(0.4, 0, 0.2, 1) 620ms forwards;
}

.score-seg--ok {
  width: var(--ok);
  background: var(--positive);
  animation: drawBar 320ms cubic-bezier(0.4, 0, 0.2, 1) 820ms forwards;
}

.score-baseline {
  position: absolute;
  left: var(--mark);
  top: 4px;
  width: 1px;
  height: 9px;
  background: var(--baseline);
  opacity: 0;
  transform: translateY(-4px);
  animation: dropMarker 180ms ease 1140ms forwards;
}

/* Totals Row */
.totals-grid {
  margin-top: 20px;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 16px;
}

.total-tile {
  background: var(--surface);
  border: 1px solid var(--border-tile);
  border-radius: 8px;
  padding: 20px 22px;
  min-height: 118px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  animation: fadeIn 250ms ease both;
}

.total-tile:nth-child(1) { animation-delay: 180ms; }
.total-tile:nth-child(2) { animation-delay: 230ms; }
.total-tile:nth-child(3) { animation-delay: 280ms; }
.total-tile:nth-child(4) { animation-delay: 330ms; }

.total-label {
  font-size: 12px;
  line-height: 16px;
  font-weight: 500;
  color: var(--ink-muted);
}

.total-label--err { color: var(--error); }
.total-label--warn { color: var(--warning); }
.total-label--known { color: var(--known); }

.total-value {
  font-size: 22px;
  line-height: 26px;
  font-weight: 600;
  letter-spacing: -0.3px;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

/* Filter Bar */
.filter-bar {
  background: var(--filter-bg);
  border: 1px solid var(--border-filter);
  border-radius: 7px;
  padding: 8px;
  min-height: 46px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.filter-pills {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.pill {
  padding: 5px 12px;
  border-radius: 6px;
  border: 1px solid var(--border-pill);
  font-size: 13px;
  line-height: 18px;
  font-weight: 400;
  color: var(--ink-muted);
  background: transparent;
  transition: background 120ms ease, color 160ms ease, border-color 160ms ease, box-shadow 160ms ease;
}

.pill:hover {
  background: var(--hover);
}

.pill:active {
  background: var(--pressed);
}

.pill--err { color: var(--error); }
.pill--warn { color: var(--warning); }
.pill--known { color: var(--known); }

.pill[aria-pressed="true"] {
  background: #ffffff;
  color: #090909;
  border-color: transparent;
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.06);
}

.filter-count {
  font-size: 12px;
  line-height: 16px;
  color: var(--ink-dim);
  padding-right: 6px;
  font-variant-numeric: tabular-nums;
}

/* Findings Table */
.findings-wrap {
  margin-top: 8px;
}

.findings-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}

.findings-table th {
  height: 44px;
  text-align: left;
  font-size: 13.5px;
  line-height: 18px;
  font-weight: 400;
  color: var(--ink-thead);
  border-bottom: 1px solid var(--border-thead);
  padding: 0 16px 0 0;
}

.findings-table th:first-child { width: 28%; padding-left: 8px; }
.findings-table th:nth-child(2) { width: 48%; }
.findings-table th:last-child { width: 24%; padding-right: 8px; }

.group-row {
  cursor: pointer;
  transition: background 120ms ease;
}

.group-row:hover {
  background: #141414;
}

.group-row td {
  height: 46px;
  font-size: 13px;
  line-height: 18px;
  color: var(--ink-group);
  border-bottom: 1px solid var(--border-row);
  padding: 0 16px 0 0;
}

.group-row td:first-child {
  padding-left: 8px;
}

.group-toggle {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--ink);
}

.group-caret {
  color: var(--known);
  transition: transform 150ms ease;
  flex-shrink: 0;
}

.group-row[aria-expanded="false"] .group-caret {
  transform: rotate(-90deg);
}

.group-count {
  font-size: 12px;
  color: var(--ink-dim);
}

.finding-row {
  transition: background 120ms ease;
  cursor: pointer;
}

.finding-row:hover {
  background: var(--hover);
}

.finding-row.is-selected {
  background: var(--pressed);
}

.finding-row.is-selected td {
  color: var(--ink-selected);
}

.finding-row td {
  min-height: 59px;
  padding: 16px 16px 16px 0;
  font-size: 13px;
  line-height: 18px;
  color: var(--ink-row);
  border-bottom: 1px solid var(--border-row);
  vertical-align: middle;
}

.finding-row td:first-child {
  padding-left: 24px;
}

.finding-row td:last-child {
  padding-right: 8px;
}

.level-cell {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: var(--ink-muted);
  text-transform: capitalize;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  display: inline-block;
}

.dot--error { background: var(--error); }
.dot--warning { background: var(--warning); }
.dot--known { background: var(--known); }

.rule-code {
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 15px;
  color: var(--ink-muted);
}

.is-hidden {
  display: none !important;
}

/* Old URL Coverage (full-width band) */
.coverage-band {
  width: 100%;
  margin-top: 56px;
  padding: 0 32px;
}

.coverage-inner {
  max-width: 1376px;
  margin: 0 auto;
}

.coverage-site {
  margin-top: 10px;
  font-size: 13px;
  line-height: 18px;
  color: var(--ink-muted);
}

.coverage-rule {
  margin-top: 18px;
  height: 1px;
  width: 100%;
  background: var(--rule-url);
}

.coverage-summary {
  margin-top: 24px;
  font-size: 13px;
  line-height: 18px;
  color: var(--ink-muted);
}

.coverage-ratio {
  font-weight: 500;
  color: var(--positive);
  margin-right: 8px;
}

.coverage-list {
  margin-top: 24px;
  list-style: none;
}

.coverage-item {
  min-height: 40px;
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
  font-size: 13px;
  line-height: 18px;
  color: var(--ink-muted);
  border-bottom: 1px solid var(--border-row);
  padding: 10px 0;
}

.coverage-path {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--ink-row);
}

.coverage-closest {
  font-size: 12px;
  color: var(--ink-dim);
}

.coverage-closest code {
  font-family: var(--font-mono);
  color: var(--ink-muted);
}

/* Checks Turned Off */
.off-grid {
  margin-top: 20px;
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 14px;
}

.off-row {
  background: var(--surface);
  border: 1px solid var(--border-card);
  border-radius: 8px;
  padding: 18px 20px;
  min-height: 64px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  transition: border-color 160ms ease;
}

.off-row:hover {
  border-color: var(--border-pill);
}

.off-rule {
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 17px;
  color: var(--ink);
}

.off-tag {
  font-size: 11.5px;
  color: var(--ink-off);
}

/* How the Score Works */
.scoring-copy {
  margin-top: 14px;
  font-size: 12.5px;
  line-height: 19px;
  color: var(--ink-muted);
  max-width: 640px;
}

.legend-rule {
  margin-top: 24px;
  height: 1px;
  background: var(--rule-legend);
}

.legend-list {
  margin-top: 28px;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.legend-item {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  line-height: 16px;
  color: var(--ink-muted);
}

/* Footer */
.footer {
  margin-top: 68px;
  padding: 0 24px 44px;
  text-align: center;
  font-size: 11.5px;
  line-height: 17px;
  color: var(--ink-dim);
}

/* Animations */
@keyframes riseIn {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes fadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes drawBar {
  from { transform: scaleX(0); }
  to { transform: scaleX(1); }
}

@keyframes dropMarker {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* Responsive */
@media (max-width: 900px) {
  .topbar {
    padding: 10px 16px;
    flex-wrap: wrap;
    gap: 10px;
  }

  .topbar-nav {
    gap: 12px;
  }

  .topbar-nav a {
    font-size: 12px;
  }

  .hero {
    padding: 36px 24px 28px;
  }

  .hero-title {
    font-size: 28px;
    line-height: 34px;
  }

  .score-card {
    padding: 24px 22px;
  }

  .score-top {
    grid-template-columns: 1fr;
    gap: 14px;
  }

  .totals-grid {
    grid-template-columns: repeat(2, 1fr);
    gap: 12px;
  }

  .findings-table th:first-child { width: 24%; }
  .findings-table th:nth-child(2) { width: 48%; }
  .findings-table th:last-child { width: 28%; }

  .off-grid {
    grid-template-columns: 1fr;
  }

  .coverage-band {
    padding: 0 24px;
  }
}

@media (max-width: 600px) {
  .hero {
    padding: 28px 20px 24px;
  }

  .report-col {
    padding: 0 20px;
  }

  .coverage-band {
    padding: 0 20px;
  }

  .totals-grid {
    grid-template-columns: 1fr;
  }

  .findings-table thead {
    display: none;
  }

  .finding-row {
    display: flex;
    flex-direction: column;
    padding: 14px 8px;
    border-bottom: 1px solid var(--border-row);
    gap: 6px;
  }

  .finding-row td {
    padding: 0 !important;
    border: none;
    min-height: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  html {
    scroll-behavior: auto;
  }

  .hero-title,
  .score-card,
  .total-tile,
  .score-seg,
  .score-baseline {
    animation: none !important;
    opacity: 1 !important;
    transform: none !important;
  }
}

/* Long paths and messages wrap instead of widening the page. */
.group-row td:first-child,
.finding-row td,
.coverage-item,
.off-rule {
  overflow-wrap: anywhere;
}

/* On a phone a table row cannot be laid out as a block unless the table is one too. */
@media (max-width: 600px) {
  .findings-table,
  .findings-table tbody {
    display: block;
  }

  .group-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 1px solid var(--border-row);
  }

  .group-row td {
    height: auto;
    padding: 14px 8px;
    border: none;
  }

  .group-row td:last-child {
    display: none;
  }

  .group-row td:nth-child(2) {
    flex-shrink: 0;
  }
}

.group-row:focus-visible,
.pill:focus-visible {
  outline: 2px solid var(--ink-muted);
  outline-offset: -2px;
}
`;

/** Filters by level, and opens and closes a page. Each page is one <tbody>, so a click costs one pass over the rows. */
export const REPORT_JS = `
(function () {
  var pills = document.querySelectorAll('.pill[data-filter]');
  var groups = document.querySelectorAll('tbody[data-page]');
  var rows = document.querySelectorAll('.finding-row');
  var count = document.getElementById('visible-count');
  var filter = 'all';
  function problems(n) { return n + (n === 1 ? ' problem' : ' problems'); }
  function apply() {
    var total = 0;
    groups.forEach(function (group) {
      var isOpen = group.querySelector('.group-row').getAttribute('aria-expanded') !== 'false';
      var matching = 0;
      group.querySelectorAll('.finding-row').forEach(function (row) {
        var matches = filter === 'all' || row.getAttribute('data-level') === filter;
        if (matches) matching++;
        row.classList.toggle('is-hidden', !matches || !isOpen);
      });
      group.classList.toggle('is-hidden', matching === 0);
      group.querySelector('.group-count').textContent = problems(matching);
      total += matching;
    });
    if (count) count.textContent = problems(total);
  }
  pills.forEach(function (pill) {
    pill.addEventListener('click', function () {
      pills.forEach(function (p) { p.setAttribute('aria-pressed', String(p === pill)); });
      filter = pill.getAttribute('data-filter');
      apply();
    });
  });
  groups.forEach(function (group) {
    var head = group.querySelector('.group-row');
    function toggle() {
      head.setAttribute('aria-expanded', String(head.getAttribute('aria-expanded') === 'false'));
      apply();
    }
    head.addEventListener('click', toggle);
    head.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
    });
  });
  rows.forEach(function (row) {
    row.addEventListener('click', function () {
      var wasSelected = row.classList.contains('is-selected');
      rows.forEach(function (r) { r.classList.remove('is-selected'); });
      if (!wasSelected) row.classList.add('is-selected');
    });
  });
})();
`;
