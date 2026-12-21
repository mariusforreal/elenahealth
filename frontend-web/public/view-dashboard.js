/* Dashboard: at-a-glance numbers for staff. */
(function () {
  'use strict';
  var E = window.Elena;

  function stat(label, value, sub, kind) {
    return '<div class="stat ' + (kind || '') + '"><div class="num">' + E.esc(value) + '</div><div class="lbl">' + E.esc(label) +
      '</div>' + (sub ? '<div class="sub">' + E.esc(sub) + '</div>' : '') + '</div>';
  }

  E.views.dashboard = {
    label: 'Dashboard',
    roles: ['admin', 'doctor', 'nurse'],
    render: function (el) {
      el.innerHTML = '<h2>Dashboard</h2>' + E.loading('overview');
      Promise.all([
        E.settle(E.call('/api/flow/beds')),
        E.settle(E.call('/api/fhir/patients?limit=1')),
        E.settle(E.call('/api/assets/')),
        E.settle(E.call('/api/supplies/'))
      ]).then(function (r) {
        var cards = [];
        if (r[0].ok) {
          var occ = r[0].data.filter(function (b) { return b.status !== 'free'; }).length;
          var total = r[0].data.length;
          var pct = total ? Math.round((occ * 100) / total) : 0;
          cards.push(stat('Bed occupancy', pct + '%', occ + ' of ' + total + ' beds occupied', pct >= 90 ? 'bad' : pct >= 75 ? 'warn' : 'ok'));
        }
        if (r[1].ok) { cards.push(stat('Registered patients', r[1].data.total)); }
        if (r[2].ok) {
          var ready = r[2].data.filter(function (a) { return a.status === 'available'; }).length;
          var down = r[2].data.filter(function (a) { return a.status === 'maintenance'; }).length;
          cards.push(stat('Equipment available', ready + ' / ' + r[2].data.length, down ? down + ' in maintenance' : 'none in maintenance', down ? 'warn' : 'ok'));
        }
        var lowList = [];
        if (r[3].ok) {
          lowList = r[3].data.filter(function (s) { return s.low; });
          cards.push(stat('Low-stock supplies', lowList.length, lowList.length ? 'reorder soon' : 'all stocked', lowList.length ? 'bad' : 'ok'));
        }
        var low = lowList.length
          ? '<h3>Needs reordering</h3><table><tr><th>Item</th><th>On hand</th><th>Reorder level</th></tr>' + lowList.map(function (s) {
            return '<tr><td>' + E.esc(s.name) + '</td><td>' + E.esc(s.quantity) + '</td><td>' + E.esc(s.reorder_level) + '</td></tr>';
          }).join('') + '</table>' : '';
        el.innerHTML = '<h2>Dashboard</h2><div class="stats">' + cards.join('') + '</div>' + low +
          (cards.length ? '' : E.failed('Could not load the overview.'));
      });
    }
  };
})();
