// Token Launch Radar dashboard — static, no network. Data: ../data.js (window.RADAR), written by
// main.ts from the same board as board.json. Search / filter / sort / detail / methodology are all
// client-side over the full ranked universe; URL params (?q=&cat=&conf=&sort=&detail=&view=method)
// restore a view so a shared link lands exactly where the sender was looking.
(function () {
  var D = window.RADAR;
  var app = document.getElementById('app');
  if (!D) { app.innerHTML = '<div class="wrap"><h1>Token Launch Radar</h1><p>No data.js found — run main.ts first.</p></div>'; return; }
  var P = new URLSearchParams(location.search);
  var state = {
    q: P.get('q') || '', cat: P.get('cat') || '', conf: P.get('conf') || '',
    watch: P.get('watch') === '1', sort: P.get('sort') || 'implied',
    detail: P.get('detail') || (D.rows[0] && D.rows[0].slug), view: P.get('view') || 'board', showAll: false
  };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) {
    if (n == null) return '—';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function pct(n) { return n == null ? '—' : (n >= 0 ? '+' : '') + n.toFixed(1) + '%'; }
  function age(r) { return r.age_days == null ? 'unknown' : r.age_days >= 365 ? (r.age_days / 365).toFixed(1) + ' yrs' : r.age_days + ' days'; }
  var cats = [];
  D.rows.forEach(function (r) { if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category); });
  cats.sort();

  function filtered() {
    var q = state.q.toLowerCase();
    var rows = D.rows.filter(function (r) {
      if (state.cat && r.category !== state.cat) return false;
      if (state.conf && r.confidence !== state.conf) return false;
      if (state.watch && !r.watchlist) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = { implied: 'implied_value_usd', tvl: 'tvl_usd', score: 'score', momentum: 'change_7d', pool: 'community_pool_usd' }[state.sort] || 'implied_value_usd';
    rows.sort(function (a, b) { return (b[key] == null ? -1e18 : b[key]) - (a[key] == null ? -1e18 : a[key]) || a.rank - b.rank; });
    return rows;
  }
  function detailRow() {
    for (var i = 0; i < D.rows.length; i++) if (D.rows[i].slug === state.detail) return D.rows[i];
    return D.rows[0];
  }

  function header() {
    var top = D.rows[0];
    return '<header><div><h1>Token Launch Radar<span class="dot">.</span></h1>' +
      '<p class="sub">Every clean pre-token protocol in the snapshot — ranked by <b>implied launch value</b>, ' +
      'calibrated from what token-bearing peers in the same category actually trade at, with a concrete farm plan for each. ' +
      'The watchlist is the floor, never the ceiling: protocols below $50M are ranked before they cross it.</p></div>' +
      '<div class="src">Snapshot ' + esc(D.as_of) + '<br>' + esc(D.source) + '<br>Model ' + esc(D.model_version) + '</div></header>' +
      (state.view === 'detail' ? '' : '<section class="kpis">' +
      kpi(D.board_size, 'pre-token protocols ranked') +
      kpi(D.watchlist_size + ' <span class="g">+ ' + D.early_size + ' early</span>', 'watchlist + below-floor finds') +
      kpi(money(D.total_implied_usd), 'total implied launch value') +
      kpi(money(D.total_tvl_usd), 'pre-token TVL tracked') +
      kpi(esc(top.name) + ' <span class="g">' + money(top.implied_value_usd) + '</span>', '#1 implied value') +
      '</section>');
  }
  function kpi(v, label) { return '<div class="kpi"><b>' + v + '</b><span>' + label + '</span></div>'; }

  function controls(rows) {
    return '<section class="controls" aria-label="Filter the board">' +
      '<input type="search" id="q" placeholder="Search protocol, category or chain… (try: curator, RWA, Solana)" value="' + esc(state.q) + '">' +
      '<select id="cat"><option value="">All categories</option>' + cats.map(function (c) {
        return '<option' + (state.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<select id="conf"><option value="">Any confidence</option>' + ['A', 'B', 'C'].map(function (c) {
        return '<option value="' + c + '"' + (state.conf === c ? ' selected' : '') + '>Confidence ' + c + '</option>'; }).join('') + '</select>' +
      '<select id="sort">' + [['implied', 'Sort: implied value'], ['score', 'Sort: opportunity score'], ['tvl', 'Sort: TVL'], ['momentum', 'Sort: 7d momentum'], ['pool', 'Sort: community pool']].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
      '<div class="toggle"><button id="watch" class="' + (state.watch ? 'on' : '') + '">Watchlist ≥$50M only</button>' +
      '<button id="methodBtn" class="' + (state.view === 'method' ? 'on' : '') + '">Methodology</button></div>' +
      '<span class="mut">' + rows.length + ' of ' + D.board_size + ' shown</span></section>';
  }

  function board(rows) {
    var max = D.rows[0].implied_value_usd;
    var shown = state.showAll ? rows : rows.slice(0, 40);
    var html = '<section class="panel"><h2>The board</h2><p class="hint">Click any row for its valuation breakdown and farm plan. ' +
      'Pool = scenario where ' + D.community_pool_pct + '% of implied value reaches the community. Confidence A = deep peer set, C = thin evidence, wide band.</p>' +
      '<table><thead><tr><th>#</th><th style="text-align:left">Protocol</th><th>Implied value</th><th></th><th>TVL</th><th>7d</th><th>Chains</th><th>Score</th><th>Conf.</th></tr></thead><tbody>';
    shown.forEach(function (r) {
      html += '<tr data-slug="' + esc(r.slug) + '" class="' + (r.slug === state.detail ? 'sel' : '') + '">' +
        '<td class="rank' + (r.rank <= 3 ? ' top3' : '') + '">' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' + (r.watchlist ? ' <span class="wl">WATCHLIST</span>' : '') +
        '<span class="cat">' + esc(r.category || 'Uncategorised') + ' · peer ×' + r.model.peer_multiple.toFixed(2) + ' (' + r.model.peer_count + ' peer' + (r.model.peer_count === 1 ? '' : 's') + ')</span></td>' +
        '<td><b>' + money(r.implied_value_usd) + '</b><span class="cat">' + money(r.implied_low_usd) + ' – ' + money(r.implied_high_usd) + '</span></td>' +
        '<td><div class="bar"><i style="width:' + Math.max(2, 100 * Math.sqrt(r.implied_value_usd / max)) + '%"></i></div></td>' +
        '<td>' + money(r.tvl_usd) + '</td>' +
        '<td class="' + ((r.change_7d || 0) >= 0 ? 'pos' : 'neg') + '">' + pct(r.change_7d) + '</td>' +
        '<td>' + r.chains.length + '</td>' +
        '<td><span class="score ' + (r.score >= 65 ? 'hi' : r.score < 35 ? 'lo' : '') + '">' + r.score + '</span></td>' +
        '<td class="conf conf' + r.confidence + '">' + r.confidence + '</td></tr>';
    });
    html += '</tbody></table>';
    if (!state.showAll && rows.length > 40) html += '<p><button id="more">Show all ' + rows.length + ' rows</button></p>';
    if (!rows.length) html += '<p class="mut">Nothing matches — loosen the filters.</p>';
    return html + '</section>';
  }

  function factor(label, v, note) {
    var w = Math.min(100, Math.max(3, (v / 1.4) * 100));
    return '<div class="factor"><span>' + label + '</span><div class="bar"><i style="width:' + w + '%"></i></div><b>×' + v.toFixed(2) + '</b></div>' +
      (note ? '<p class="hint" style="margin:0 0 4px">' + note + '</p>' : '');
  }
  function detail(rows, wide) {
    var r = detailRow();
    if (rows && rows.length && !rows.some(function (x) { return x.slug === r.slug; })) r = rows[0];
    var m = r.model;
    var html = '<aside class="panel detail"><p class="hint">Rank #' + r.rank + ' · ' + esc(r.category || 'Uncategorised') +
      (r.watchlist ? ' · watchlist (≥$50M, no token)' : ' · early — below the $50M floor') + '</p>' +
      '<h2>' + esc(r.name) + '</h2><div class="big">' + money(r.implied_value_usd) + '</div>' +
      '<p class="band">implied launch value · scenario band ' + money(r.implied_low_usd) + ' – ' + money(r.implied_high_usd) +
      ' · confidence <b class="conf conf' + r.confidence + '">' + r.confidence + '</b></p>' +
      '<div class="chips">' + r.signals.map(function (s) { return '<span class="chip sig">' + esc(s) + '</span>'; }).join('') +
      r.chains.slice(0, 8).map(function (c) { return '<span class="chip">' + esc(c) + '</span>'; }).join('') +
      (r.chains.length > 8 ? '<span class="chip">+' + (r.chains.length - 8) + ' chains</span>' : '') + '</div>' +
      '<div class="facts">' +
      fact('TVL', money(r.tvl_usd)) + fact('7-day TVL change', pct(r.change_7d)) +
      fact('Age tracked', age(r)) + fact('Opportunity score', r.score + ' / 100') +
      fact('Community pool scenario (' + D.community_pool_pct + '%)', money(r.community_pool_usd)) +
      fact('Peer multiple', '×' + m.peer_multiple.toFixed(3) + ' · ' + m.peer_count + ' peer' + (m.peer_count === 1 ? '' : 's')) + '</div>' +
      '<h3>How the number is built</h3>' +
      factor('Peer multiple', m.peer_multiple, m.peer_raw_median == null ? 'No token-bearing peers in category — global median ×' + D.global_peer_median + ' used.' :
        'Median mcap/TVL of ' + m.peer_count + ' token-bearing ' + esc(r.category) + ' peers is ×' + m.peer_raw_median.toFixed(2) + ', log-shrunk toward the global ×' + D.global_peer_median + '.') +
      factor('Launch haircut', m.launch_haircut, 'May never launch; launch float is thinner than mature peers.') +
      factor('Momentum', m.momentum_multiplier) + factor('Chain breadth', m.breadth_multiplier) +
      factor('Maturity', m.maturity_multiplier) + factor('Size (diminishing)', m.size_multiplier) +
      '<h3>Farm plan — ' + esc(r.name) + '</h3><ol class="steps">' +
      r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p class="hint">Sizing assumes one genuine wallet. Never pay to claim; only claim from links the protocol itself publishes.</p></aside>';
    return html;
  }
  function fact(k, v) { return '<div class="fact"><span>' + k + '</span><b>' + v + '</b></div>'; }

  function charts() {
    var catRows = D.categories.slice(0, 9);
    var maxM = Math.max.apply(null, catRows.map(function (c) { return c.multiple; }).concat([0.01]));
    var catHtml = catRows.map(function (c) {
      return '<div class="crow"><span>' + esc(c.category) + ' <span class="mut">(' + c.peers + ')</span></span>' +
        '<div class="bar"><i style="width:' + (100 * c.multiple / maxM) + '%"></i></div><b>×' + c.multiple.toFixed(2) + '</b></div>';
    }).join('');
    var top = D.rows.slice(0, 8), maxI = top[0].implied_value_usd;
    var topHtml = top.map(function (r) {
      return '<div class="crow"><span>#' + r.rank + ' ' + esc(r.name) + '</span>' +
        '<div class="bar"><i style="width:' + Math.max(3, 100 * Math.sqrt(r.implied_value_usd / maxI)) + '%"></i></div><b>' + money(r.implied_value_usd) + '</b></div>';
    }).join('');
    // Scatter: x = 7d momentum (clamped), y = log implied value. Watchlist dots green, early blue.
    var W = 520, H = 230, pad = 34;
    var lo = Math.log10(Math.max(1, D.rows[D.rows.length - 1].implied_value_usd)), hi = Math.log10(maxI);
    var dots = D.rows.map(function (r) {
      var x = pad + (Math.max(-40, Math.min(40, r.change_7d || 0)) + 40) / 80 * (W - 2 * pad);
      var y = H - pad - (Math.log10(r.implied_value_usd) - lo) / (hi - lo) * (H - 2 * pad);
      return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (r.watchlist ? 4 : 2.6) + '" fill="' +
        (r.watchlist ? '#37e0a0' : '#5aa9ff') + '" opacity="0.75"><title>' + esc(r.name) + ' ' + money(r.implied_value_usd) + ' ' + pct(r.change_7d) + '</title></circle>';
    }).join('');
    var scatter = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Momentum versus implied value scatter">' +
      '<line x1="' + (W / 2) + '" y1="' + pad + '" x2="' + (W / 2) + '" y2="' + (H - pad) + '" stroke="#1e2a47"/>' +
      '<line x1="' + pad + '" y1="' + (H - pad) + '" x2="' + (W - pad) + '" y2="' + (H - pad) + '" stroke="#1e2a47"/>' + dots +
      '<text x="' + pad + '" y="' + (H - 10) + '" fill="#8fa3c8" font-size="11">← TVL falling</text>' +
      '<text x="' + (W - pad - 92) + '" y="' + (H - 10) + '" fill="#8fa3c8" font-size="11">TVL growing →</text>' +
      '<text x="' + pad + '" y="18" fill="#8fa3c8" font-size="11">implied value ↑ · green = watchlist, blue = early</text></svg>';
    return '<section class="charts">' +
      '<div class="panel"><h2>Category peer multiples</h2><p class="hint">Shrunk median mcap/TVL of token-bearing peers — the price the market already puts on each category.</p>' + catHtml + '</div>' +
      '<div class="panel"><h2>Top implied values</h2><p class="hint">Square-root scale so #8 is still visible next to #1.</p>' + topHtml + '</div>' +
      '<div class="panel"><h2>Momentum × value map</h2><p class="hint">Top-right is the farm-first quadrant: big implied value and TVL still flowing in. Hover a dot for the protocol.</p>' + scatter + '</div></section>';
  }

  function methodology() {
    return '<section class="panel method" id="method"><h2>Methodology &amp; assumptions</h2>' +
      '<p class="hint">Everything below is computed from the sealed snapshot alone — no hand-kept list, no name is special-cased. Re-run the program on a fresher snapshot and the whole board, including protocols that do not exist yet in this one, re-ranks itself.</p>' +
      '<p class="formula">implied = TVL × peer multiple × ' + D.launch_haircut + ' haircut × momentum × breadth × maturity × size</p>' +
      '<div class="cols"><div><h3>The universe</h3><ul>' +
      '<li>All ' + D.board_size + ' protocols recording no token (no market cap, CoinGecko id or symbol), minus products that are not a future launch of their own: CEX, bridges, liquid staking/restaking, restaked BTC, versioned pools, wrapped/staked names, exchange-prefixed products.</li>' +
      '<li>The ' + D.watchlist_size + '-protocol watchlist (≥$50M) is included in full; the other ' + D.early_size + ' are below the floor and ranked early — that is the point of a radar.</li>' +
      '<li>Token-bearing protocols are never ranked; they are the measuring instrument (below) and listed as live peers in the data.</li></ul>' +
      '<h3>Peer calibration</h3><ul>' +
      '<li>For each category, take token-bearing peers\' mcap/TVL, winsorise ratios to [0.01, 2.5], take the median.</li>' +
      '<li>Log-shrink toward the global peer median (×' + D.global_peer_median + ' across ' + D.peer_protocol_count + ' peers) with weight n/(n+10): a category with one loud peer cannot set its own multiple.</li>' +
      '<li>Cap the multiple to [0.03, 0.90]. Categories with no peers use the global median and get confidence C.</li></ul></div>' +
      '<div><h3>Adjustments</h3><ul>' +
      '<li><b>Haircut ×' + D.launch_haircut + '</b> — some protocols never launch, and launch float/liquidity is thinner than mature peers\' circulating cap. One explicit discount, stated, not hidden.</li>' +
      '<li><b>Momentum</b> <code>1 + 0.35·tanh(change_7d/25)</code> — saturating, so one whale week moves value at most ±35%.</li>' +
      '<li><b>Breadth</b> <code>1 + 0.04·log2(1+chains)</code> capped ×1.18 — distribution widens the future holder base.</li>' +
      '<li><b>Maturity</b> rises over ~8 months of tracked history, decays mildly after 4 tokenless years; unknown age ×0.92.</li>' +
      '<li><b>Size</b> <code>(TVL/$50M)^-0.05</code> clamped [0.82, 1.12] — diminishing returns at heavyweight TVL.</li></ul>' +
      '<h3>Honesty box</h3><ul>' +
      '<li>Implied value is an expected-value proxy, not a price prediction. Read the band: A ×0.45–2.0, B ×0.32–2.6, C ×0.22–3.4.</li>' +
      '<li>TVL can be rented with incentives and vanish; mcap/TVL ignores revenue, float and unlocks — the snapshot carries none of those, so the model invents none.</li>' +
      '<li>Community pool assumes ' + D.community_pool_pct + '% of implied value reaches farmers — a scenario for sizing effort, not a promise. Farm plans assume one genuine wallet; sybil fleets get purged.</li></ul></div></div></section>';
  }

  function render() {
    var rows = filtered();
    app.innerHTML = '<div class="wrap">' + header() + controls(rows) +
      (state.view === 'detail' ? '<div style="margin-top:14px">' + detail(rows, true) + '</div>'
        : '<div class="grid">' + board(rows) + detail(rows) + '</div>') + charts() +
      (state.view === 'method' ? methodology() : '') +
      '<footer>Token Launch Radar · model ' + esc(D.model_version) + ' · snapshot ' + esc(D.as_of) +
      ' · ' + D.universe_size + ' protocols scanned, ' + D.board_size + ' ranked, ' + D.live_size +
      ' live-token peers shown in data · Not financial advice — implied values are model scenarios.</footer></div>';
    app.setAttribute('aria-busy', 'false');
    bind();
  }
  function bind() {
    var q = document.getElementById('q');
    q.addEventListener('input', function () { state.q = q.value; state.showAll = false; var pos = q.selectionStart; render(); var nq = document.getElementById('q'); nq.focus(); nq.setSelectionRange(pos, pos); });
    document.getElementById('cat').addEventListener('change', function (e) { state.cat = e.target.value; render(); });
    document.getElementById('conf').addEventListener('change', function (e) { state.conf = e.target.value; render(); });
    document.getElementById('sort').addEventListener('change', function (e) { state.sort = e.target.value; render(); });
    document.getElementById('watch').addEventListener('click', function () { state.watch = !state.watch; render(); });
    document.getElementById('methodBtn').addEventListener('click', function () {
      state.view = state.view === 'method' ? 'board' : 'method'; render();
      if (state.view === 'method') document.getElementById('method').scrollIntoView();
    });
    var more = document.getElementById('more');
    if (more) more.addEventListener('click', function () { state.showAll = true; render(); });
    Array.prototype.forEach.call(document.querySelectorAll('tbody tr'), function (tr) {
      tr.addEventListener('click', function () { state.detail = tr.getAttribute('data-slug'); render(); });
    });
  }
  render();
  if (P.get('focus') === 'detail') { var el = document.querySelector('.detail'); if (el) el.scrollIntoView(); }
  if (P.get('focus') === 'method') { state.view = 'method'; render(); var m2 = document.getElementById('method'); if (m2) m2.scrollIntoView(); }
})();
