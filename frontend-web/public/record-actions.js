/* Patient record actions: edit patient, prescribe, discontinue, issue discharge summary. */
(function () {
  'use strict';
  var E = window.Elena;

  E.record.bind = function (el, pid, prof) {
    var reload = function () { E.record.show(el, pid); };

    var edit = el.querySelector('#editpatient');
    if (edit && prof.ok) {
      edit.addEventListener('click', function () {
        var n = prof.data.name[0];
        var current = {
          family: n.family, given: (n.given || []).join(' '), birth_date: prof.data.birthDate, gender: prof.data.gender,
          phone: prof.data.telecom && prof.data.telecom[0] ? prof.data.telecom[0].value : ''
        };
        E.modal({
          title: 'Edit patient',
          body: E.patientForm(current),
          onSubmit: function (v) {
            return E.call('/api/fhir/patients/' + E.enc(pid), 'PATCH', E.patientPayload(v)).then(function () { E.toast('Patient updated'); reload(); });
          }
        });
      });
    }

    var rx = el.querySelector('#rx');
    if (rx) {
      rx.addEventListener('click', function () {
        E.modal({
          title: 'Prescribe a medication',
          submitLabel: 'Prescribe',
          body: E.field('Drug', 'drug', { required: true, maxlength: 120 }) +
            E.field('Dose and schedule', 'dose', { required: true, maxlength: 60, placeholder: 'e.g. 500 mg twice daily' }),
          onSubmit: function (v) {
            return E.call('/api/med/medications', 'POST', { patient_id: pid, drug: v.drug.trim(), dose: v.dose.trim() })
              .then(function () { E.toast('Prescription saved'); reload(); });
          }
        });
      });
    }

    var dc = el.querySelector('#dc');
    if (dc) {
      dc.addEventListener('click', function () {
        E.modal({
          title: 'Issue a discharge summary',
          submitLabel: 'Issue',
          body: E.field('Summary', 'summary', { type: 'textarea', required: true, maxlength: 4000, rows: 4 }) +
            E.field('Instructions for the patient', 'instructions', { type: 'textarea', maxlength: 4000, rows: 3 }),
          onSubmit: function (v) {
            return E.call('/api/discharge/', 'POST', { patientId: pid, summary: v.summary.trim(), instructions: v.instructions.trim() })
              .then(function () { E.toast('Discharge summary issued'); reload(); });
          }
        });
      });
    }

    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-stop]');
      if (!b) { return; }
      E.confirm('Discontinue ' + b.getAttribute('data-drug') + '?',
        'The medication stays in the record, marked as stopped. This cannot be undone.', 'Discontinue', function () {
          return E.call('/api/med/medications/' + b.getAttribute('data-stop') + '/discontinue', 'POST')
            .then(function () { E.toast('Medication discontinued'); reload(); });
        });
    });
  };
})();
