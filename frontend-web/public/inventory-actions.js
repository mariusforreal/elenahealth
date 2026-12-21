/* Equipment and supply dialogs and actions. Loaded after view-inventory.js. */
(function () {
  'use strict';
  var E = window.Elena;
  var I = E.inventory;

  I.assetDialog = function (a) {
    var admin = E.can(['admin']);
    var body = (admin ? E.field('Name', 'name', { value: a && a.name, required: true, maxlength: 120 }) +
      E.field('Location', 'location', { value: a && a.location, maxlength: 120, placeholder: 'e.g. ICU' }) : '') +
      E.field('Status', 'status', { value: a ? a.status : 'available', options: I.STATUSES });
    E.modal({
      title: a ? (admin ? 'Edit equipment' : 'Set status for ' + a.name) : 'Add equipment',
      submitLabel: a ? 'Save' : 'Add',
      body: body,
      onSubmit: function (v) {
        var payload = admin ? { name: v.name.trim(), location: v.location.trim(), status: v.status } : { status: v.status };
        return E.call(a ? '/api/assets/' + a.id : '/api/assets/', a ? 'PATCH' : 'POST', payload)
          .then(function () { E.toast('Equipment saved'); return I.reload(); });
      }
    });
  };

  I.supplyDialog = function (s) {
    E.modal({
      title: s ? 'Edit supply' : 'Add a supply',
      submitLabel: s ? 'Save' : 'Add',
      body: E.field('Name', 'name', { value: s && s.name, required: true, maxlength: 120, help: s ? '' : 'Adding an existing name adds to its stock.' }) +
        E.field(s ? 'Quantity on hand' : 'Initial quantity', 'quantity', { type: 'number', value: s ? s.quantity : 0, min: 0, max: 1000000, step: 1, required: true }) +
        (s ? E.field('Reorder level', 'level', { type: 'number', value: s.reorder_level, min: 0, max: 1000000, step: 1, required: true, help: 'Flagged as low at or below this amount.' }) : ''),
      onSubmit: function (v) {
        var qty = parseInt(v.quantity, 10);
        var call = s
          ? E.call('/api/supplies/' + s.id, 'PATCH', { name: v.name.trim(), quantity: qty, reorder_level: parseInt(v.level, 10) })
          : E.call('/api/supplies/', 'POST', { name: v.name.trim(), quantity: qty });
        return call.then(function () { E.toast('Supply saved'); return I.reload(); });
      }
    });
  };

  function useDialog(s) {
    E.modal({
      title: 'Use ' + s.name,
      submitLabel: 'Record use',
      body: '<p class="muted">' + E.esc(s.quantity) + ' on hand.</p>' + E.field('Amount used', 'amount', { type: 'number', value: 1, min: 1, max: s.quantity, step: 1, required: true }),
      onSubmit: function (v) {
        return E.call('/api/supplies/' + s.id + '/use', 'POST', { amount: parseInt(v.amount, 10) })
          .then(function (u) { E.toast(u.low ? u.name + ' is now low on stock' : 'Stock updated', u.low); return I.reload(); });
      }
    });
  }

  I.onClick = function (e) {
    var b = e.target.closest('button');
    if (!b) { return; }
    var id;
    if (b.getAttribute('data-pg')) { I.page(b.closest('[data-list]').getAttribute('data-list'), Number(b.getAttribute('data-pg'))); return; }
    if ((id = b.getAttribute('data-aedit'))) { I.assetDialog(I.find('asset', id)); }
    else if ((id = b.getAttribute('data-sedit'))) { I.supplyDialog(I.find('supply', id)); }
    else if ((id = b.getAttribute('data-use'))) { useDialog(I.find('supply', id)); }
    else if ((id = b.getAttribute('data-adel'))) {
      var a = I.find('asset', id);
      E.confirm('Delete ' + a.name + '?', 'This equipment will be removed from the register. This cannot be undone.', 'Delete', function () {
        return E.call('/api/assets/' + id, 'DELETE').then(function () { E.toast('Equipment deleted'); return I.reload(); });
      });
    } else if ((id = b.getAttribute('data-sdel'))) {
      var s = I.find('supply', id);
      E.confirm('Delete ' + s.name + '?', 'This supply will be removed along with its stock count. This cannot be undone.', 'Delete', function () {
        return E.call('/api/supplies/' + id, 'DELETE').then(function () { E.toast('Supply deleted'); return I.reload(); });
      });
    }
  };
})();
