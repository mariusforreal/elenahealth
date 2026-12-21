/* Bed board dialogs and actions (assign, release, rename, delete, add). Loaded after view-beds.js. */
(function () {
  'use strict';
  var E = window.Elena;
  var B = E.beds;

  function assignDialog(bed) {
    return E.call('/api/fhir/patients?limit=200').then(function (d) {
      var options = d.items.map(function (p) {
        return '<option value="' + E.esc(p.id) + '">' + E.esc(p.family + ', ' + p.given) + '</option>';
      }).join('');
      E.modal({
        title: 'Assign a patient to ' + bed.label,
        submitLabel: 'Assign',
        body: E.field('Patient ID', 'pid', { required: true, maxlength: 40, list: 'patientlist', placeholder: 'Start typing a name or ID', autocomplete: 'off' }) +
          '<datalist id="patientlist">' + options + '</datalist>',
        onSubmit: function (v) {
          return E.call('/api/flow/beds/' + bed.id + '/assign', 'POST', { patient_id: v.pid.trim().split(/\s+/)[0] })
            .then(function (u) { B.apply('bed.assigned', u); E.toast('Bed assigned'); });
        }
      });
    });
  }

  function editDialog(b) {
    E.modal({
      title: 'Edit bed',
      body: E.field('Ward', 'ward', { value: b.ward, required: true, maxlength: 60 }) +
        E.field('Label', 'label', { value: b.label, required: true, maxlength: 30 }),
      onSubmit: function (v) {
        return E.call('/api/flow/beds/' + b.id, 'PATCH', { ward: v.ward.trim(), label: v.label.trim() })
          .then(function (u) { B.apply('bed.updated', u); E.toast('Bed updated'); });
      }
    });
  }

  B.addDialog = function () {
    E.modal({
      title: 'Add a bed',
      submitLabel: 'Add bed',
      body: E.field('Ward', 'ward', { required: true, maxlength: 60, placeholder: 'e.g. Ward A' }) +
        E.field('Label', 'label', { required: true, maxlength: 30, placeholder: 'e.g. A-107' }),
      onSubmit: function (v) {
        return E.call('/api/flow/beds', 'POST', { ward: v.ward.trim(), label: v.label.trim() })
          .then(function (u) { B.apply('bed.created', u); E.toast('Bed added'); });
      }
    });
  };

  B.onClick = function (e) {
    var t = e.target.closest('button, a');
    if (!t) { return; }
    var id;
    if ((id = t.getAttribute('data-assign'))) {
      assignDialog(B.find(id)).catch(function (err) { E.toast(err.message, true); });
    } else if ((id = t.getAttribute('data-release'))) {
      var b = B.find(id);
      E.confirm('Release ' + b.label + '?', 'Patient ' + b.patient_id + ' will be removed from this bed.', 'Release', function () {
        return E.call('/api/flow/beds/' + id + '/release', 'POST').then(function (u) { B.apply('bed.released', u); E.toast('Bed released'); });
      });
    } else if ((id = t.getAttribute('data-edit'))) {
      editDialog(B.find(id));
    } else if ((id = t.getAttribute('data-del'))) {
      var bd = B.find(id);
      var msg = bd.status === 'free' ? 'This bed will be removed permanently.' : 'This bed is occupied. Release it first.';
      E.confirm('Delete ' + bd.label + '?', msg, 'Delete', function () {
        return E.call('/api/flow/beds/' + id, 'DELETE').then(function (u) { B.apply('bed.deleted', u); E.toast('Bed deleted'); });
      });
    } else if ((id = t.getAttribute('data-open'))) {
      e.preventDefault();
      E.openPatient(id);
    }
  };
})();
