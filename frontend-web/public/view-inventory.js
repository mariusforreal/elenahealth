/* Equipment and supplies. Staff can update equipment status and record stock use; admins manage the registers. */
(function () {
  'use strict';
  var E = window.Elena;
  var STATUSES = ['available', 'in use', 'maintenance', 'retired'];
  var PAGE = 12;
  var assets = [], supplies = [], pageA = 1, pageS = 1;

  function statusKind(s) { return s === 'available' ? 'ok' : s === 'retired' ? '' : 'warn'; }

  function assetsHtml() {
    if (!assets.length) { return E.empty('No equipment registered.'); }
    var admin = E.can(['admin']);
    var pg = E.pageSlice(assets, pageA, PAGE);
    pageA = pg.page;
    return '<div data-list="assets"><table><tr><th>Name</th><th>Location</th><th>Status</th><th></th></tr>' + pg.items.map(function (a) {
      return '<tr><td>' + E.esc(a.name) + '</td><td>' + E.esc(a.location) + '</td><td>' + E.pill(a.status, statusKind(a.status)) + '</td><td class="rowtools">' +
        '<button class="secondary small" data-aedit="' + a.id + '">' + (admin ? 'Edit' : 'Set status') + '</button>' +
        (admin ? '<button class="secondary small" data-adel="' + a.id + '">Delete</button>' : '') + '</td></tr>';
    }).join('') + '</table>' + pg.html + '</div>';
  }

  function suppliesHtml() {
    if (!supplies.length) { return E.empty('No supplies registered.'); }
    var admin = E.can(['admin']);
    var pg = E.pageSlice(supplies, pageS, PAGE);
    pageS = pg.page;
    return '<div data-list="supplies"><table><tr><th>Item</th><th>On hand</th><th>Reorder level</th><th></th><th></th></tr>' + pg.items.map(function (s) {
      return '<tr><td>' + E.esc(s.name) + '</td><td>' + E.esc(s.quantity) + '</td><td>' + E.esc(s.reorder_level) + '</td><td>' +
        (s.low ? E.pill('low stock', 'bad') : '') + '</td><td class="rowtools"><button class="secondary small" data-use="' + s.id + '"' + (s.quantity < 1 ? ' disabled' : '') + '>Use stock</button>' +
        (admin ? '<button class="secondary small" data-sedit="' + s.id + '">Edit</button><button class="secondary small" data-sdel="' + s.id + '">Delete</button>' : '') + '</td></tr>';
    }).join('') + '</table>' + pg.html + '</div>';
  }

  function find(list, id) { return list.filter(function (x) { return String(x.id) === String(id); })[0]; }

  function draw() {
    var admin = E.can(['admin']);
    document.getElementById('inv').innerHTML =
      '<div class="sectionhead"><h3>Equipment</h3>' + (admin ? '<button id="addasset" class="secondary small">Add equipment</button>' : '') + '</div>' + assetsHtml() +
      '<div class="sectionhead"><h3>Supplies</h3>' + (admin ? '<button id="addsupply" class="secondary small">Add supply</button>' : '') + '</div>' + suppliesHtml();
    var a = document.getElementById('addasset'), s = document.getElementById('addsupply');
    if (a) { a.addEventListener('click', function () { E.inventory.assetDialog(null); }); }
    if (s) { s.addEventListener('click', function () { E.inventory.supplyDialog(null); }); }
  }

  function load() {
    var inv = document.getElementById('inv');
    return E.guard(Promise.all([E.call('/api/assets/'), E.call('/api/supplies/')]).then(function (r) {
      assets = r[0];
      supplies = r[1];
      draw();
    }), inv);
  }

  function page(which, delta) {
    if (which === 'assets') { pageA += delta; } else { pageS += delta; }
    draw();
  }

  E.inventory = { STATUSES: STATUSES, reload: load, page: page, find: function (kind, id) { return find(kind === 'asset' ? assets : supplies, id); } };

  E.views.inventory = {
    label: 'Equipment & supplies',
    roles: ['admin', 'doctor', 'nurse'],
    render: function (el) {
      el.innerHTML = '<h2>Equipment &amp; supplies</h2><div id="inv">' + E.loading('inventory') + '</div>';
      document.getElementById('inv').addEventListener('click', E.inventory.onClick);
      load();
    }
  };
})();
