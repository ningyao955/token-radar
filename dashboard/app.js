// Token Radar dashboard. Static, no network: renders window.RADAR (../data.js, written by main.ts).
// Views by URL hash: #board[?filters], #p/<slug>, #method, #excluded.
(function () {
  'use strict';
  var R = window.RADAR;
  var $ = function (id) { return document.getElementById(id); };
  if (!R || !Array.isArray(R.rows)) {
    document.querySelector('main').innerHTML = '<p class="empty">data.js did not load: run main.ts, then open dashboard/index.html from its output folder.</p>';
    return;
  }

  // ---------- formatting ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function usd(n) {
    if (n == null || !isFinite(n)) return '<span class="na">n/a</span>';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + Math.round(n);
  }
  function usdFull(n) { return n == null ? 'n/a' : '$' + Math.round(n).toLocaleString('en-US'); }
  function pct(d) {
    if (d == null || !isFinite(d)) return '<span class="na">not recorded</span>';
    // Sign and colour follow the shown (rounded) value: a move that rounds to 0.0 reads flat, never -0.0%.
    var r = Math.round(d * 10) / 10 || 0;
    var cls = r > 0 ? 'up' : r < 0 ? 'down' : '';
    return '<span class="' + cls + '">' + (r > 0 ? '+' : '') + r.toFixed(1) + '%</span>';
  }
  function days(a) { return a == null ? '<span class="na">n/a</span>' : a + 'd'; }
  function x(n) { return n == null ? 'n/a' : '×' + Number(n).toFixed(n < 1 ? 4 : 3); }
  function tierBadge(t) {
    return '<span class="tier tier-' + esc(t) + '">' + (t === 'watchlist' ? 'Watchlist' : 'Early') + '</span>';
  }
  function fac(r, k) { return r.f && r.f[k] != null ? Number(r.f[k]) : null; }

  var rows = R.rows.slice();
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.s] = r; });
  var maxV = rows.reduce(function (m, r) { return Math.max(m, r.v); }, 1);

  // ---------- header ----------
  $('asof').textContent = R.as_of;
  $('source').textContent = R.source;
  var c = R.counts || {};
  function kpi(label, val) { return '<div><dt>' + esc(label) + '</dt><dd>' + val + '</dd></div>'; }
  $('kpis').innerHTML =
    kpi('Snapshot protocols', esc(c.protocols)) +
    kpi('Record no token', esc(c.survivors)) +
    kpi('On the board', esc(c.board)) +
    kpi('House watchlist', esc(c.watchlist)) +
    kpi('Board implied total', usd(rows.reduce(function (s, r) { return s + r.v; }, 0)));

  // ---------- filter options ----------
  function uniq(list) { return list.filter(function (v, i, a) { return v && a.indexOf(v) === i; }).sort(); }
  function fill(sel, vals) {
    vals.forEach(function (v) { var o = document.createElement('option'); o.value = v; o.textContent = v; sel.appendChild(o); });
  }
  fill($('f-cat'), uniq(rows.map(function (r) { return r.c; })));
  var chainCount = {};
  rows.forEach(function (r) { (r.ch || []).forEach(function (ch) { chainCount[ch] = (chainCount[ch] || 0) + 1; }); });
  fill($('f-chain'), Object.keys(chainCount).sort(function (a, b) { return chainCount[b] - chainCount[a] || (a < b ? -1 : 1); }));

  // ---------- state in the hash ----------
  var FKEYS = ['q', 'cat', 'chain', 'tier', 'tvl', 'trend', 'complete', 'sort', 'dir'];
  var state = { sort: 'k', dir: 'asc' };
  var lastDetail = rows[0].s;

  function parseHash() {
    var h = decodeURIComponent(location.hash.replace(/^#/, ''));
    if (h.indexOf('p/') === 0) return { view: 'detail', slug: h.slice(2) };
    if (h === 'method') return { view: 'method' };
    if (h === 'excluded') return { view: 'excluded' };
    if (h === 'live') return { view: 'live' };
    var q = {};
    var qi = location.hash.indexOf('?');
    if (qi >= 0) {
      location.hash.slice(qi + 1).split('&').forEach(function (kv) {
        var p = kv.split('=');
        if (p[0]) q[decodeURIComponent(p[0])] = decodeURIComponent((p[1] || '').replace(/\+/g, ' '));
      });
    }
    return { view: 'board', q: q };
  }
  function boardHash() {
    var parts = [];
    FKEYS.forEach(function (k) {
      var v = state[k];
      if (!v) return;
      if (k === 'sort' && v === 'k') return;
      if (k === 'dir' && v === 'asc' && (state.sort || 'k') === 'k') return;
      parts.push(k + '=' + encodeURIComponent(v));
    });
    return '#board' + (parts.length ? '?' + parts.join('&') : '');
  }
  function readForm() {
    state.q = $('f-q').value.trim();
    state.cat = $('f-cat').value;
    state.chain = $('f-chain').value;
    state.tier = $('f-tier').value;
    state.tvl = $('f-tvl').value;
    state.trend = $('f-trend').value;
    state.complete = $('f-complete').checked ? '1' : '';
  }
  function writeForm() {
    $('f-q').value = state.q || '';
    $('f-cat').value = state.cat || '';
    $('f-chain').value = state.chain || '';
    $('f-tier').value = state.tier || '';
    $('f-tvl').value = state.tvl || '';
    $('f-trend').value = state.trend || '';
    $('f-complete').checked = state.complete === '1';
  }
  function pushBoard() { history.replaceState(null, '', boardHash()); renderBoard(); }

  // ---------- board ----------
  var SORTVAL = {
    k: function (r) { return r.k; }, n: function (r) { return r.n.toLowerCase(); }, c: function (r) { return (r.c || '~').toLowerCase(); },
    tvl: function (r) { return r.tvl; }, d7: function (r) { return r.d7 == null ? -Infinity : r.d7; },
    age: function (r) { return r.age == null ? Infinity : r.age; }, m: function (r) { return fac(r, 'multiple') || 0; }, v: function (r) { return r.v; },
  };
  function filtered() {
    var q = (state.q || '').toLowerCase();
    var min = Number(state.tvl) || 0;
    return rows.filter(function (r) {
      if (q && r.n.toLowerCase().indexOf(q) < 0 && r.s.indexOf(q) < 0) return false;
      if (state.cat && r.c !== state.cat) return false;
      if (state.chain && (r.ch || []).indexOf(state.chain) < 0) return false;
      if (state.tier && r.t !== state.tier) return false;
      if (r.tvl < min) return false;
      if (state.trend === 'up' && !(r.d7 > 0)) return false;
      if (state.trend === 'down' && !(r.d7 < 0)) return false;
      if (state.trend === 'none' && r.d7 != null) return false;
      if (state.complete === '1' && r.no && r.no.length) return false;
      return true;
    });
  }
  function renderBoard() {
    var key = SORTVAL[state.sort] ? state.sort : 'k';
    var sign = state.dir === 'desc' ? -1 : 1;
    var list = filtered().sort(function (a, b) {
      var va = SORTVAL[key](a), vb = SORTVAL[key](b);
      return (va < vb ? -1 : va > vb ? 1 : 0) * sign || a.k - b.k;
    });
    // The table is #board-table, not #board: an element id equal to the #board route made the browser
    // scroll to the table on load, so the header, tabs and filters were off screen.
    document.querySelectorAll('#board-table thead th').forEach(function (th) {
      var b = th.querySelector('button');
      if (b && b.dataset.sort === key) th.setAttribute('aria-sort', sign > 0 ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
    });
    var html = list.map(function (r) {
      var notes = r.no && r.no.length ? '<span class="flag" title="' + esc(r.no.join(' ')) + '">!</span>' : '';
      var w = Math.max(2, Math.round((r.v / maxV) * 100));
      return '<tr data-slug="' + esc(r.s) + '">' +
        '<td class="num">' + r.k + '</td>' +
        '<td class="name"><a href="#p/' + encodeURIComponent(r.s) + '">' + esc(r.n) + '</a>' + notes + '<span class="slug">' + esc(r.s) + '</span></td>' +
        '<td>' + (r.c ? esc(r.c) : '<span class="na">none</span>') + '</td>' +
        '<td class="chains">' + esc((r.ch || []).slice(0, 4).join(', ')) + ((r.ch || []).length > 4 ? ' +' + (r.ch.length - 4) : '') + '</td>' +
        '<td class="num">' + usd(r.tvl) + '</td>' +
        '<td class="num">' + pct(r.d7) + '</td>' +
        '<td class="num">' + days(r.age) + '</td>' +
        '<td class="num">' + x(fac(r, 'multiple')) + '</td>' +
        '<td class="num value">' + usd(r.v) + '<span class="bar" style="width:' + w + '%"></span></td>' +
        '<td>' + tierBadge(r.t) + '</td></tr>';
    }).join('');
    $('rows').innerHTML = html || '<tr><td colspan="10" class="empty">No protocol matches these filters.</td></tr>';

    var chips = [];
    if (state.q) chips.push('search "' + state.q + '"');
    if (state.cat) chips.push('category ' + state.cat);
    if (state.chain) chips.push('chain ' + state.chain);
    if (state.tier) chips.push(state.tier === 'watchlist' ? 'watchlist only' : 'early only');
    if (state.tvl) chips.push('TVL ' + usd(Number(state.tvl)).replace(/<[^>]+>/g, '') + '+');
    if (state.trend) chips.push({ up: 'TVL growing', down: 'TVL shrinking', none: '7d not recorded' }[state.trend]);
    if (state.complete) chips.push('complete data only');
    $('active').innerHTML = 'Showing <b>' + list.length + '</b> of ' + rows.length + ' protocols' +
      (chips.length ? ': ' + chips.map(function (t) { return '<span class="chip">' + esc(t) + '</span>'; }).join('') : '.');
    var sum = list.reduce(function (s, r) { return s + r.v; }, 0);
    $('boardfoot').innerHTML = 'Implied value of the rows shown: ' + usd(sum) + '. A <span class="flag">!</span> marks a row with a missing snapshot field; its detail page says which neutral factor was used.';
  }

  $('filters').addEventListener('input', function () { readForm(); pushBoard(); });
  $('filters').addEventListener('change', function () { readForm(); pushBoard(); });
  $('filters').addEventListener('submit', function (e) { e.preventDefault(); });
  $('filters').addEventListener('reset', function () {
    setTimeout(function () { FKEYS.forEach(function (k) { state[k] = ''; }); state.sort = 'k'; state.dir = 'asc'; writeForm(); pushBoard(); }, 0);
  });
  document.querySelector('#board-table thead').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-sort]');
    if (!b) return;
    var k = b.dataset.sort;
    if (state.sort === k) state.dir = state.dir === 'asc' ? 'desc' : 'asc';
    else { state.sort = k; state.dir = k === 'n' || k === 'c' || k === 'k' || k === 'age' ? 'asc' : 'desc'; }
    pushBoard();
  });
  $('rows').addEventListener('click', function (e) {
    if (e.target.closest('a')) return;
    var tr = e.target.closest('tr[data-slug]');
    if (tr) location.hash = '#p/' + encodeURIComponent(tr.dataset.slug);
  });

  // ---------- detail ----------
  var FACTORS = [
    ['multiple', 'Category multiple', 'Median mcap / TVL of launched tokens in this category'],
    ['growth', 'Growth', 'From the 7-day TVL change; 1 is neutral'],
    ['age', 'Age', 'Younger listings are discounted for survival risk; 1 is neutral'],
    ['chain', 'Chain reach', 'More, larger chains widen the user base; 1 is neutral'],
  ];
  function step(s) {
    if (typeof s === 'string') return { text: s };
    if (!s || typeof s !== 'object') return { text: String(s) };
    return { text: s.do || s.action || s.text || s.step || s.what || JSON.stringify(s), cost: s.cost, time: s.time };
  }
  function renderDetail(slug) {
    var r = bySlug[slug];
    if (!r) {
      $('detail').innerHTML = '<p class="empty">No board row for "' + esc(slug) + '". <a href="#board">Back to the board</a>.</p>';
      return;
    }
    lastDetail = r.s;
    $('tab-detail').setAttribute('href', '#p/' + encodeURIComponent(r.s));
    var prev = rows[r.k - 2], next = rows[r.k];
    var meters = FACTORS.map(function (f) {
      var v = fac(r, f[0]);
      var scale = f[0] === 'multiple' ? 1 : 2;
      var w = v == null ? 0 : Math.min(100, (v / scale) * 100);
      var mid = f[0] === 'multiple' ? '' : '<span class="meter-mid" style="left:50%"></span>';
      return '<tr><td class="label">' + esc(f[1]) + '<small>' + esc(f[2]) + '</small></td>' +
        '<td class="meter"><div class="meter-track"><span class="meter-fill" style="width:' + w.toFixed(1) + '%"></span>' + mid + '</div></td>' +
        '<td class="num">' + x(v) + '</td></tr>';
    }).join('');
    var notes = r.no && r.no.length
      ? '<ul class="notes">' + r.no.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>'
      : '<ul class="notes none"><li>Every field this model uses is recorded in the snapshot.</li></ul>';
    var plan = (r.p || []).map(step);
    var steps = plan.map(function (s) {
      return '<li><span class="do">' + esc(s.text) + '</span>' +
        (s.cost ? '<span class="cost"><b>Cost:</b> ' + esc(s.cost) + '</span>' : '') +
        (s.time ? '<span class="cost"><b>Time:</b> ' + esc(s.time) + '</span>' : '') + '</li>';
    }).join('');
    $('detail').innerHTML =
      '<div class="detail-head"><div><a class="back" href="' + esc(boardHash()) + '">&larr; Back to the board</a>' +
      '<h2>#' + r.k + ' ' + esc(r.n) + ' ' + tierBadge(r.t) + '</h2>' +
      '<div class="meta">' + esc(r.c || 'No category') + ' &middot; ' + esc((r.ch || []).join(', ') || 'no chain recorded') + '</div></div>' +
      '<nav class="pager" aria-label="Neighbouring ranks">' +
      (prev ? '<a href="#p/' + encodeURIComponent(prev.s) + '">&larr; #' + prev.k + ' ' + esc(prev.n) + '</a>' : '') +
      (next ? '<a href="#p/' + encodeURIComponent(next.s) + '">#' + next.k + ' ' + esc(next.n) + ' &rarr;</a>' : '') + '</nav></div>' +
      '<div class="cards">' +
      '<section class="card"><h3>Implied launch value</h3><p class="headline">' + usd(r.v) + '</p>' +
      '<p class="headline-sub">' + esc(usdFull(r.v)) + ' = TVL ' + esc(usdFull(r.tvl)) + ' &times; the factors below</p>' +
      '<table class="factors"><tbody>' + meters +
      '<tr class="total"><td class="label">Implied value</td><td></td><td class="num">' + usd(r.v) + '</td></tr></tbody></table></section>' +
      '<section class="card"><h3>Snapshot facts</h3><dl class="facts">' +
      '<dt>Slug</dt><dd><code>' + esc(r.s) + '</code></dd>' +
      '<dt>TVL</dt><dd>' + esc(usdFull(r.tvl)) + '</dd>' +
      '<dt>7-day change</dt><dd>' + pct(r.d7) + '</dd>' +
      '<dt>Listed</dt><dd>' + (r.li ? esc(r.li.slice(0, 10)) + ' (' + days(r.age) + ' before the snapshot)' : '<span class="na">not recorded</span>') + '</dd>' +
      '<dt>Token</dt><dd>None recorded (no CoinGecko id, symbol or market cap)</dd>' +
      '<dt>Tier</dt><dd>' + (r.t === 'watchlist' ? 'On the house watchlist' : 'Early: not on the watchlist') + '</dd></dl>' +
      '<h3 style="margin-top:14px">Data notes</h3>' + notes + '</section>' +
      '<section class="card wide"><h3>Farm plan (' + plan.length + ' steps)</h3><ol class="steps">' + steps + '</ol>' +
      '<p class="plan-total">Deposits carry smart-contract risk and a token may never launch. Use only funds you can lose.</p></section>' +
      '</div>';
  }

  // ---------- method ----------
  (function renderMethod() {
    var M = R.model, items = [];
    if (M && Array.isArray(M.steps)) items = M.steps.map(String);
    else if (Array.isArray(M)) items = M.map(String);
    else if (M && typeof M === 'object') {
      Object.keys(M).forEach(function (k) { if (typeof M[k] === 'string') items.push(k + ': ' + M[k]); });
    } else if (typeof M === 'string') items = [M];
    if (!items.length) {
      items = [
        'TVL: the snapshot reading for the protocol, in USD.',
        'Category multiple: the median market cap / TVL of launched tokens in the same category; the global median (' + x(R.global_multiple) + ') where the category has too few.',
        'Growth: from the 7-day TVL change, capped both ways; neutral (×1) when not recorded.',
        'Age: days from listing to the snapshot; young listings are discounted, neutral when not recorded.',
        'Chain reach: a small premium for protocols deployed on more and larger chains.',
      ];
    }
    $('method-steps').innerHTML = items.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') +
      '<li>Model version <code>' + esc(R.model_version) + '</code>, snapshot of ' + esc(R.as_of) + '.</li>';
    var used = {};
    rows.forEach(function (r) { var m = fac(r, 'multiple'); if (m != null) used[m.toFixed(4)] = true; });
    $('comps').innerHTML = (R.comparables || []).map(function (cp) {
      var u = used[Number(cp.m).toFixed(4)];
      return '<tr><td>' + esc(cp.c) + '</td><td class="num">' + esc(cp.n) + '</td><td class="num">' + x(cp.m) + '</td><td>' + (u ? 'Yes' : '<span class="na">no, global median used</span>') + '</td></tr>';
    }).join('') + '<tr><td><b>Global median</b></td><td></td><td class="num"><b>' + x(R.global_multiple) + '</b></td><td>Fallback</td></tr>';
  })();

  // ---------- excluded ----------
  (function renderExcluded() {
    var by = c.by_reason || {};
    var html = kpi('Excluded', esc(c.excluded));
    if (Array.isArray(by)) by.forEach(function (b) { html += kpi(b.code || b.reason || '?', esc(b.count != null ? b.count : b.n)); });
    else Object.keys(by).forEach(function (k) { html += kpi(k.replace(/_/g, ' '), esc(by[k])); });
    $('ex-counts').innerHTML = html;
    var ex = R.excluded || [];
    $('ex-rows').innerHTML = ex.map(function (e) {
      return '<tr><td><b>' + esc(e.n) + '</b> <span class="code">' + esc(e.s) + '</span></td><td>' + esc(e.c || 'none') + '</td>' +
        '<td class="num">' + usd(e.tvl) + '</td><td class="reason"><span class="code">' + esc(e.code) + '</span> ' + esc(e.why) + '</td></tr>';
    }).join('');
    $('ex-foot').textContent = 'Showing the ' + ex.length + ' largest of ' + c.excluded + ' excluded protocols.';
  })();

  // ---------- token already trades ----------
  (function renderLive() {
    var L = R.live || [];
    $('live-rows').innerHTML = L.map(function (p) {
      return '<tr><td><b>' + esc(p.name) + '</b> <span class="code">' + esc(p.slug) + '</span></td><td>' + esc(p.symbol || 'n/a') + '</td>' +
        '<td>' + esc(p.category || 'none') + '</td><td class="num">' + usd(p.tvl_usd) + '</td><td class="num">' + usd(p.mcap_usd) + '</td>' +
        '<td class="num">' + x(p.tvl_usd > 0 ? p.mcap_usd / p.tvl_usd : null) + '</td></tr>';
    }).join('') || '<tr><td colspan="6" class="empty">No protocol in the snapshot records a traded token.</td></tr>';
  })();

  // ---------- router ----------
  function route() {
    var h = parseHash();
    ['board', 'detail', 'method', 'excluded', 'live'].forEach(function (v) { $('view-' + v).hidden = v !== h.view; });
    document.querySelectorAll('.tabs a').forEach(function (a) {
      if (a.dataset.view === h.view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (h.view === 'board') {
      FKEYS.forEach(function (k) { state[k] = h.q[k] || ''; });
      if (!state.sort) state.sort = 'k';
      if (!state.dir) state.dir = 'asc';
      writeForm();
      renderBoard();
    } else if (h.view === 'detail') {
      renderDetail(h.slug || lastDetail);
      window.scrollTo(0, 0);
    }
  }
  $('tab-detail').setAttribute('href', '#p/' + encodeURIComponent(lastDetail));
  window.addEventListener('hashchange', route);
  if (!location.hash) history.replaceState(null, '', '#board');
  route();
})();
