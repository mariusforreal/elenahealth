/* Bed board: display, filtering and live updates. Dialogs and actions live in beds-actions.js. */
(function () {
  'use strict';
  var E = window.Elena;
  var B = (E.beds = { list: [], active: false, filter: '' });

  B.apply = function (type, bed) {
    B.list = B.list.filter(function (b) { return b.id !== bed.id; });
    if (type !== 'bed.deleted') { B.list.push(bed); }
    if (B.active) { draw(); }
  };
  E.liveHandlers.push(B.apply);

  B.find = function (id) { return B.list.filter(function (b) { return String(b.id) === String(id); })[0]; };

  function draw() {
    var holder = document.getElementById('beds');
    if (!holder) { return; }
    var q = B.filter.toLowerCase();
    var shown = B.list.filter(function (b) {
      return !q || (b.label + ' ' + b.ward + ' ' + (b.patient_id || '')).toLowerCase().indexOf(q) !== -1;
    });
    var free = B.list.filter(function (b) { return b.status === 'free'; }).length;
    document.getElementById('bedsum').textContent = free + ' free, ' + (B.list.length - free) + ' occupied, ' + B.list.length + ' total';
    if (!shown.length) { holder.innerHTML = E.empty(B.list.length ? 'No beds match your search.' : 'No beds yet.'); return; }
    var wards = {};
    shown.forEach(function (b) { (wards[b.ward] = wards[b.ward] || []).push(b); });
    holder.innerHTML = Object.keys(wards).sort().map(function (w) {
      var list = wards[w].sort(function (a, b) { return a.label.localeCompare(b.label, undefined, { numeric: true }); });
      var occ = list.filter(function (b) { return b.status !== 'free'; }).length;
      return '<h3>' + E.esc(w) + ' <span class="muted">' + occ + '/' + list.length + '</span></h3><div class="grid">' + list.map(card).join('') + '</div>';
    }).join('');
  }

  function card(b) {
    var body = b.status === 'free'
      ? '<button data-assign="' + b.id + '">Assign patient</button>'
      : '<div class="bedpatient">Patient <a href="#" data-open="' + E.esc(b.patient_id) + '">' + E.esc(b.patient_id) + '</a></div>' +
        '<button class="secondary" data-release="' + b.id + '">Release</button>';
    var tools = E.can(['admin']) ? '<span class="tools"><button class="icon" title="Rename or move" data-edit="' + b.id + '">&#9998;</button>' +
      '<button class="icon" title="Delete bed" data-del="' + b.id + '">&#128465;</button></span>' : '';
    return '<div class="bed ' + E.esc(b.status) + '"><div class="bedhead"><b>' + E.esc(b.label) + '</b>' + tools + '</div>' +
      E.pill(b.status, b.status === 'free' ? 'ok' : 'warn') + '<div class="bedbody">' + body + '</div></div>';
  }

  E.views.beds = {
    label: 'Bed board',
    roles: ['admin', 'doctor', 'nurse'],
    leave: function () { B.active = false; },
    render: function (el) {
      B.active = true;
      el.innerHTML = '<div class="pagehead"><h2>Bed board <span id="live" class="pill warn">connecting</span></h2><div class="tools">' +
        '<input id="bedfilter" type="search" placeholder="Filter by bed, ward or patient" value="' + E.esc(B.filter) + '">' +
        (E.can(['admin']) ? '<button id="addbed">Add bed</button>' : '') + '</div></div><p id="bedsum" class="muted"></p><div id="beds">' + E.loading('beds') + '</div>';
      E.setLive(E.isLive());
      var holder = document.getElementById('beds');
      holder.addEventListener('click', B.onClick);
      document.getElementById('bedfilter').addEventListener('input', E.debounce(function (e) { B.filter = e.target.value.trim(); draw(); }, 150));
      var add = document.getElementById('addbed');
      if (add) { add.addEventListener('click', B.addDialog); }
      E.guard(E.call('/api/flow/beds').then(function (list) { B.list = list; draw(); }), holder);
    }
  };
})();
