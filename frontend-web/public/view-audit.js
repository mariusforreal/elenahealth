/* Admin audit trail: who did what, and when. Server-side filtering and paging. */
(function () {
  'use strict';
  var E = window.Elena;
  var PAGE = 25;
  var SERVICES = [['', 'All services'], ['auth', 'Accounts & sign-in'], ['flow', 'Beds'], ['fhir', 'Patients'], ['med', 'Medications'], ['discharge', 'Discharge'], ['assets', 'Equipment & supplies']];
  var f = { service: '', q: '', offset: 0 };

  function kind(action) {
    if (/failed|blocked|deactivate|delete|discontinue/.test(action)) { return 'bad'; }
    if (/view/.test(action)) { return ''; }
    if (/create|add|issue|prescribe|login$|reactivate/.test(action)) { return 'ok'; }
    return 'warn';
  }

  function who(i) {
    if (i.actorName) { return '<b>' + E.esc(i.actorName) + '</b> <span class="muted">' + E.esc(i.actorRole) + '</span>'; }
    return i.actorId ? '<span class="muted">' + E.esc(i.actorRole || 'unknown') + ' (removed)</span>' : '<span class="muted">anonymous</span>';
  }

  function detail(d) {
    var keys = Object.keys(d || {});
    return keys.length ? keys.map(function (k) { return E.esc(k) + ': ' + E.esc(Array.isArray(d[k]) ? d[k].join(', ') : d[k]); }).join(' &middot; ') : '';
  }

  function load() {
    var holder = document.getElementById('alist');
    holder.innerHTML = E.loading('audit log');
    var url = '/api/auth/audit?limit=' + PAGE + '&offset=' + f.offset + (f.service ? '&service=' + E.enc(f.service) : '') + (f.q ? '&q=' + E.enc(f.q) : '');
    E.guard(E.call(url).then(function (d) {
      if (!d.items.length) { holder.innerHTML = E.empty('No matching events.'); return; }
      holder.innerHTML = '<table class="audit"><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Details</th></tr>' + d.items.map(function (i) {
        return '<tr><td class="nowrap">' + E.esc(E.fmt(i.ts)) + '</td><td>' + who(i) + '</td><td>' + E.pill(i.action, kind(i.action)) + '</td><td>' +
          E.esc(i.target) + '</td><td class="muted">' + detail(i.detail) + '</td></tr>';
      }).join('') + '</table><div class="pager"><span class="muted">' + (f.offset + 1) + '-' + (f.offset + d.items.length) + ' of ' + d.total + '</span>' +
        '<button class="secondary small" data-pg="-1"' + (f.offset === 0 ? ' disabled' : '') + '>Previous</button>' +
        '<button class="secondary small" data-pg="1"' + (f.offset + d.items.length >= d.total ? ' disabled' : '') + '>Next</button></div>';
    }), holder);
  }

  E.views.audit = {
    label: 'Audit log',
    roles: ['admin'],
    render: function (el) {
      el.innerHTML = '<div class="pagehead"><h2>Audit log</h2><div class="tools"><select id="asvc" aria-label="Service">' + SERVICES.map(function (s) {
        return '<option value="' + s[0] + '"' + (s[0] === f.service ? ' selected' : '') + '>' + E.esc(s[1]) + '</option>';
      }).join('') + '</select><input id="aq" type="search" placeholder="Search user, action or target" value="' + E.esc(f.q) + '"></div></div>' +
        '<p class="muted">Every sign-in, account change, clinical write and record view is recorded here.</p><div id="alist"></div>';
      document.getElementById('asvc').addEventListener('change', function (e) { f.service = e.target.value; f.offset = 0; load(); });
      document.getElementById('aq').addEventListener('input', E.debounce(function (e) { f.q = e.target.value.trim(); f.offset = 0; load(); }, 250));
      document.getElementById('alist').addEventListener('click', function (e) {
        var b = e.target.closest('[data-pg]');
        if (b) { f.offset = Math.max(0, f.offset + PAGE * Number(b.getAttribute('data-pg'))); load(); }
      });
      load();
    }
  };
})();
