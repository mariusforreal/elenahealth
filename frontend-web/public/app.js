(function () {
  'use strict';
  var root = document.getElementById('app');
  var STAFF = ['admin', 'doctor', 'nurse'];
  var state = { token: null, user: null, view: null, beds: [], ws: null, wsTimer: null, wsDelay: 1000, keepAlive: null };
  var refreshing = null;

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function enc(s) { return encodeURIComponent(s); }
  function fmt(ts) { return ts ? new Date(ts).toLocaleString() : ''; }
  function isStaff() { return !!state.user && STAFF.indexOf(state.user.role) !== -1; }
  function can(roles) { return !!state.user && roles.indexOf(state.user.role) !== -1; }

  function toast(msg, bad) {
    var t = document.getElementById('toast');
    if (!t) { return; }
    t.textContent = msg;
    t.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.className = ''; }, 4000);
  }

  // ---- Session: the access token lives in memory only; the refresh token is an HttpOnly cookie.
  function refreshSession() {
    if (!refreshing) {
      refreshing = fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('Session expired')); })
        .then(function (d) { state.token = d.accessToken; state.user = d.user; return d; })
        .then(function (d) { refreshing = null; return d; }, function (e) { refreshing = null; throw e; });
    }
    return refreshing;
  }

  function api(path, options, retried) {
    options = options || {};
    var headers = { 'Content-Type': 'application/json' };
    if (state.token) { headers.Authorization = 'Bearer ' + state.token; }
    return fetch(path, { method: options.method || 'GET', body: options.body, headers: headers, credentials: 'same-origin' })
      .then(function (r) {
        if (r.status === 401 && !retried && path.indexOf('/api/auth/') !== 0) {
          return refreshSession().then(
            function () { return api(path, options, true); },
            function () { signedOut('Your session expired. Please sign in again.'); throw new Error('Session expired'); }
          );
        }
        return r;
      });
  }

  // Resolves with parsed JSON (null for 204); rejects with a readable message.
  function call(path, method, body) {
    return api(path, { method: method || 'GET', body: body === undefined ? undefined : JSON.stringify(body) }).then(function (r) {
      return r.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (!r.ok) {
          var msg = data && typeof data.detail === 'string' ? data.detail
            : r.status === 403 ? 'You do not have permission to do that'
            : r.status === 422 ? 'Please check the values you entered'
            : r.status === 429 ? 'Too many requests, slow down'
            : 'Request failed (' + r.status + ')';
          var err = new Error(msg);
          err.status = r.status;
          throw err;
        }
        return data;
      });
    });
  }

  function signedOut(message) {
    stopLive();
    clearInterval(state.keepAlive);
    state.token = null;
    state.user = null;
    state.beds = [];
    showLogin(message);
  }

  // ---- Login
  function showLogin(message) {
    root.innerHTML =
      '<main class="narrow"><h1>ElenaHealth</h1><form id="login">' +
      '<label>Email<input name="email" type="email" required autocomplete="username"></label>' +
      '<label>Password<input name="password" type="password" required autocomplete="current-password"></label>' +
      '<button type="submit">Sign in</button><p class="error">' + esc(message || '') + '</p></form></main>';
    document.getElementById('login').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target;
      fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: f.email.value, password: f.password.value })
      })
        .then(function (r) {
          if (r.status === 429) { throw new Error('Too many attempts. Wait a minute and try again.'); }
          return r.ok ? r.json() : Promise.reject(new Error('Invalid email or password'));
        })
        .then(function (d) { state.token = d.accessToken; start(d.user); })
        .catch(function (err) { showLogin(err.message); });
    });
  }

  function start(user) {
    state.user = user;
    state.view = isStaff() ? 'beds' : 'record';
    renderShell();
    renderView();
    if (isStaff()) { startLive(); }
    clearInterval(state.keepAlive);
    // Access tokens last 10 minutes; renew quietly so the live feed and requests keep working.
    state.keepAlive = setInterval(function () {
      refreshSession().catch(function () { signedOut('Your session expired. Please sign in again.'); });
    }, 8 * 60 * 1000);
  }

  // ---- Shell and navigation
  function renderShell() {
    var tabs = isStaff()
      ? [['beds', 'Bed board'], ['records', 'Patient records'], ['inventory', 'Equipment & supplies']]
      : [['record', 'My record']];
    root.innerHTML =
      '<header class="top"><div class="brand">ElenaHealth</div><nav id="nav">' +
      tabs.map(function (t) { return '<button class="tab" data-view="' + t[0] + '">' + esc(t[1]) + '</button>'; }).join('') +
      '</nav><div class="who">' + esc(state.user.name) + ' <span class="pill">' + esc(state.user.role) +
      '</span><button id="logout" class="secondary">Sign out</button></div></header>' +
      '<main id="view"></main><div id="toast" role="status"></div>';
    document.getElementById('nav').addEventListener('click', function (e) {
      var b = e.target.closest('[data-view]');
      if (b) { state.view = b.getAttribute('data-view'); renderView(); }
    });
    document.getElementById('logout').addEventListener('click', function () {
      fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).then(function () { signedOut(); }, function () { signedOut(); });
    });
  }

  function renderView() {
    var tabs = document.querySelectorAll('#nav .tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle('active', tabs[i].getAttribute('data-view') === state.view);
    }
    var v = document.getElementById('view');
    if (state.view === 'beds') { renderBeds(v); }
    else if (state.view === 'records') { renderRecords(v); }
    else if (state.view === 'inventory') { renderInventory(v); }
    else { renderMyRecord(v); }
  }

  function guard(promise, el) {
    return promise.catch(function (err) {
      if (err.message !== 'Session expired') { el.innerHTML = '<p class="error">' + esc(err.message) + '</p>'; }
    });
  }

  // ---- Live updates (bed board) over the authenticated WebSocket
  function setLive(on) {
    var pill = document.getElementById('live');
    if (pill) { pill.textContent = on ? 'live' : 'offline'; pill.className = 'pill ' + (on ? 'ok' : 'warn'); }
  }

  function startLive() {
    stopLive();
    if (!state.token) { return; }
    var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    var ws = new WebSocket(proto + location.host + '/ws?token=' + enc(state.token));
    state.ws = ws;
    ws.onopen = function () { state.wsDelay = 1000; setLive(true); ws.send('hello'); };
    ws.onmessage = function (e) {
      var msg;
      try { msg = JSON.parse(e.data); } catch (err) { return; }
      if (msg && msg.bed) { upsertBed(msg.bed); }
    };
    ws.onclose = function () {
      if (state.ws !== ws) { return; }
      setLive(false);
      state.wsTimer = setTimeout(function () {
        refreshSession().then(startLive, function () { signedOut('Your session expired. Please sign in again.'); });
      }, state.wsDelay);
      state.wsDelay = Math.min(state.wsDelay * 2, 30000);
    };
  }

  function stopLive() {
    clearTimeout(state.wsTimer);
    var ws = state.ws;
    state.ws = null;
    if (ws) { ws.onclose = null; try { ws.close(); } catch (e) { /* already closed */ } }
  }

  function upsertBed(bed) {
    var found = false;
    for (var i = 0; i < state.beds.length; i++) {
      if (state.beds[i].id === bed.id) { state.beds[i] = bed; found = true; }
    }
    if (!found) { state.beds.push(bed); }
    if (state.view === 'beds') { drawBeds(); }
  }

  // ---- Bed board
  function renderBeds(v) {
    var adminForm = can(['admin'])
      ? '<form id="newbed" class="inline"><input name="ward" placeholder="Ward" required maxlength="60">' +
        '<input name="label" placeholder="Bed label" required maxlength="30"><button type="submit">Add bed</button></form>'
      : '';
    v.innerHTML = '<h2>Bed board <span id="live" class="pill warn">connecting</span></h2>' + adminForm +
      '<div id="bedsum"></div><div id="beds"><p>Loading...</p></div>';
    setLive(!!state.ws && state.ws.readyState === 1);
    var holder = document.getElementById('beds');
    guard(call('/api/flow/beds').then(function (beds) { state.beds = beds; drawBeds(); }), holder);

    holder.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target;
      var id = f.getAttribute('data-assign');
      call('/api/flow/beds/' + id + '/assign', 'POST', { patient_id: f.pid.value.trim() })
        .then(function (bed) { upsertBed(bed); toast('Bed assigned'); })
        .catch(function (err) { toast(err.message, true); });
    });
    holder.addEventListener('click', function (e) {
      var b = e.target.closest('[data-release]');
      if (!b) { return; }
      call('/api/flow/beds/' + b.getAttribute('data-release') + '/release', 'POST')
        .then(function (bed) { upsertBed(bed); toast('Bed released'); })
        .catch(function (err) { toast(err.message, true); });
    });
    var nb = document.getElementById('newbed');
    if (nb) {
      nb.addEventListener('submit', function (e) {
        e.preventDefault();
        call('/api/flow/beds', 'POST', { ward: nb.ward.value.trim(), label: nb.label.value.trim() })
          .then(function (bed) { upsertBed(bed); nb.reset(); toast('Bed added'); })
          .catch(function (err) { toast(err.message, true); });
      });
    }
  }

  function drawBeds() {
    var holder = document.getElementById('beds');
    if (!holder) { return; }
    var free = state.beds.filter(function (b) { return b.status === 'free'; }).length;
    document.getElementById('bedsum').innerHTML =
      '<p class="muted">' + free + ' free, ' + (state.beds.length - free) + ' occupied, ' + state.beds.length + ' total</p>';
    if (!state.beds.length) { holder.innerHTML = '<p class="muted">No beds yet.</p>'; return; }
    var wards = {};
    state.beds.forEach(function (b) { (wards[b.ward] = wards[b.ward] || []).push(b); });
    holder.innerHTML = Object.keys(wards).sort().map(function (w) {
      return '<h3>' + esc(w) + '</h3><div class="grid">' + wards[w].sort(function (a, b) {
        return a.label.localeCompare(b.label, undefined, { numeric: true });
      }).map(bedCard).join('') + '</div>';
    }).join('');
  }

  function bedCard(b) {
    var body = b.status === 'free'
      ? '<form class="inline" data-assign="' + b.id + '"><input name="pid" placeholder="Patient ID" required maxlength="40">' +
        '<button type="submit">Assign</button></form>'
      : '<div>Patient <b>' + esc(b.patient_id) + '</b></div><button class="secondary" data-release="' + b.id + '">Release</button>';
    return '<div class="bed ' + esc(b.status) + '"><div class="bedhead"><b>' + esc(b.label) + '</b><span class="pill ' +
      (b.status === 'free' ? 'ok' : 'warn') + '">' + esc(b.status) + '</span></div>' + body + '</div>';
  }

  // ---- Patient records (profile, medications, discharge summaries)
  function settle(promise) {
    return promise.then(function (data) { return { ok: true, data: data }; }, function (err) { return { ok: false, error: err.message }; });
  }

  function renderRecords(v) {
    v.innerHTML = '<h2>Patient records</h2><form id="lookup" class="inline"><input name="pid" placeholder="Patient ID, e.g. P-1001" required maxlength="40">' +
      '<button type="submit">Open</button></form><div id="record" class="muted"><p>Enter a patient ID to open their record.</p></div>';
    document.getElementById('lookup').addEventListener('submit', function (e) {
      e.preventDefault();
      showRecord(document.getElementById('record'), e.target.pid.value.trim());
    });
  }

  function renderMyRecord(v) {
    v.innerHTML = '<h2>My record</h2><div id="record"><p>Loading...</p></div>';
    var pid = state.user.patientId;
    if (!pid) { document.getElementById('record').innerHTML = '<p class="muted">No patient record is linked to this account.</p>'; return; }
    showRecord(document.getElementById('record'), pid);
  }

  function showRecord(el, pid) {
    el.className = '';
    el.innerHTML = '<p>Loading...</p>';
    var p = enc(pid);
    Promise.all([
      settle(call('/api/fhir/Patient/' + p)),
      settle(call('/api/med/patients/' + p + '/medications')),
      settle(call('/api/discharge/patients/' + p))
    ]).then(function (r) {
      el.innerHTML = '<h3>Profile <span class="muted">' + esc(pid) + '</span></h3>' + profileHtml(r[0]) +
        '<h3>Medications</h3>' + medsHtml(r[1]) + (can(['doctor']) ? prescribeForm() : '') +
        '<h3>Discharge summaries</h3>' + dischargeHtml(r[2]) + (can(['doctor']) ? dischargeForm() : '');
      bindRecordForms(el, pid);
    });
  }

  function profileHtml(r) {
    if (!r.ok) { return '<p class="muted">' + esc(r.error === 'Patient not found' ? 'No profile on file for this patient ID.' : r.error) + '</p>'; }
    var n = (r.data.name && r.data.name[0]) || {};
    return '<div class="card"><b>' + esc((n.given || []).join(' ') + ' ' + (n.family || '')) + '</b><br>' +
      '<span class="muted">Born ' + esc(r.data.birthDate || 'unknown') + ' &middot; FHIR ' + esc(r.data.resourceType) + '/' + esc(r.data.id) + '</span></div>';
  }

  function medsHtml(r) {
    if (!r.ok) { return '<p class="error">' + esc(r.error) + '</p>'; }
    if (!r.data.length) { return '<p class="muted">No medications recorded.</p>'; }
    return '<table><tr><th>Drug</th><th>Dose</th><th>Prescribed</th></tr>' + r.data.map(function (m) {
      return '<tr><td>' + esc(m.drug) + '</td><td>' + esc(m.dose) + '</td><td>' + esc(fmt(m.created_at)) + '</td></tr>';
    }).join('') + '</table>';
  }

  function dischargeHtml(r) {
    if (!r.ok) { return '<p class="error">' + esc(r.error) + '</p>'; }
    if (!r.data.length) { return '<p class="muted">No discharge summaries.</p>'; }
    return r.data.map(function (d) {
      return '<div class="card"><div class="muted">' + esc(fmt(d.issued_at)) + '</div><p>' + esc(d.summary) + '</p>' +
        (d.instructions ? '<p><b>Instructions:</b> ' + esc(d.instructions) + '</p>' : '') + '</div>';
    }).join('');
  }

  function prescribeForm() {
    return '<form id="rx" class="inline"><input name="drug" placeholder="Drug" required maxlength="120">' +
      '<input name="dose" placeholder="Dose" required maxlength="60"><button type="submit">Prescribe</button></form>';
  }

  function dischargeForm() {
    return '<form id="dc" class="stack"><label>Summary<textarea name="summary" required rows="3" maxlength="4000"></textarea></label>' +
      '<label>Instructions<textarea name="instructions" rows="2" maxlength="4000"></textarea></label>' +
      '<button type="submit">Issue discharge summary</button></form>';
  }

  function bindRecordForms(el, pid) {
    var rx = el.querySelector('#rx');
    if (rx) {
      rx.addEventListener('submit', function (e) {
        e.preventDefault();
        call('/api/med/medications', 'POST', { patient_id: pid, drug: rx.drug.value.trim(), dose: rx.dose.value.trim() })
          .then(function () { toast('Prescription saved'); showRecord(el, pid); })
          .catch(function (err) { toast(err.message, true); });
      });
    }
    var dc = el.querySelector('#dc');
    if (dc) {
      dc.addEventListener('submit', function (e) {
        e.preventDefault();
        call('/api/discharge/', 'POST', { patientId: pid, summary: dc.summary.value.trim(), instructions: dc.instructions.value.trim() })
          .then(function () { toast('Discharge summary issued'); showRecord(el, pid); })
          .catch(function (err) { toast(err.message, true); });
      });
    }
  }

  // ---- Equipment and supplies
  function renderInventory(v) {
    v.innerHTML = '<h2>Equipment &amp; supplies</h2><div id="inv"><p>Loading...</p></div>';
    var el = document.getElementById('inv');
    guard(Promise.all([call('/api/assets/'), call('/api/supplies/')]).then(function (r) {
      el.innerHTML = '<h3>Equipment</h3>' + assetsHtml(r[0]) + '<h3>Supplies</h3>' + suppliesHtml(r[1]) +
        (can(['admin']) ? '<form id="addsupply" class="inline"><input name="name" placeholder="Supply name" required maxlength="120">' +
          '<input name="quantity" type="number" min="0" step="1" placeholder="Quantity" required><button type="submit">Add stock</button></form>' : '');
      var f = document.getElementById('addsupply');
      if (f) {
        f.addEventListener('submit', function (e) {
          e.preventDefault();
          call('/api/supplies/', 'POST', { name: f.name.value.trim(), quantity: parseInt(f.quantity.value, 10) })
            .then(function () { toast('Stock updated'); renderInventory(v); })
            .catch(function (err) { toast(err.message, true); });
        });
      }
    }), el);
  }

  function assetsHtml(list) {
    if (!list.length) { return '<p class="muted">No equipment registered.</p>'; }
    return '<table><tr><th>Name</th><th>Location</th><th>Status</th></tr>' + list.map(function (a) {
      var cls = a.status === 'available' ? 'ok' : 'warn';
      return '<tr><td>' + esc(a.name) + '</td><td>' + esc(a.location) + '</td><td><span class="pill ' + cls + '">' + esc(a.status) + '</span></td></tr>';
    }).join('') + '</table>';
  }

  function suppliesHtml(list) {
    if (!list.length) { return '<p class="muted">No supplies registered.</p>'; }
    return '<table><tr><th>Item</th><th>Quantity</th><th></th></tr>' + list.map(function (s) {
      return '<tr><td>' + esc(s.name) + '</td><td>' + esc(s.quantity) + '</td><td>' +
        (s.low ? '<span class="pill bad">low stock</span>' : '') + '</td></tr>';
    }).join('') + '</table>';
  }

  // ---- Boot: resume an existing session through the HttpOnly refresh cookie.
  refreshSession().then(function (d) { start(d.user); }, function () { showLogin(); });
})();
