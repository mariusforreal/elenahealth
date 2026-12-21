/* Patient record: profile, medications and discharge summaries. Dialogs live in record-actions.js. */
(function () {
  'use strict';
  var E = window.Elena;
  var R = (E.record = { current: null });

  function profile(r, pid) {
    if (!r.ok) {
      return '<div class="card">' + (r.status === 404 ? 'No profile on file for ' + E.esc(pid) + '.' : E.esc(r.error)) + '</div>';
    }
    var n = (r.data.name && r.data.name[0]) || {};
    var phone = (r.data.telecom && r.data.telecom[0] && r.data.telecom[0].value) || '';
    var age = E.ageOf(r.data.birthDate);
    return '<div class="card profile"><div class="avatar">' + E.esc(((n.given || [''])[0] || '?').charAt(0) + (n.family || '').charAt(0)) + '</div><div>' +
      '<div class="pname">' + E.esc((n.given || []).join(' ') + ' ' + (n.family || '')) + '</div>' +
      '<div class="muted">' + E.esc(pid) + (r.data.birthDate ? ' &middot; Born ' + E.esc(r.data.birthDate) + (age !== '' ? ' (' + age + ')' : '') : '') +
      (r.data.gender ? ' &middot; ' + E.esc(r.data.gender) : '') + (phone ? ' &middot; ' + E.esc(phone) : '') + '</div></div>' +
      (E.isStaff() ? '<button class="secondary" id="editpatient">Edit</button>' : '') + '</div>';
  }

  function meds(r) {
    if (!r.ok) { return E.failed(r.error); }
    if (!r.data.length) { return E.empty('No medications recorded.'); }
    return '<table><tr><th>Drug</th><th>Dose</th><th>Prescribed</th><th>Status</th><th></th></tr>' + r.data.map(function (m) {
      var stopped = !!m.discontinued_at;
      return '<tr class="' + (stopped ? 'stopped' : '') + '"><td>' + E.esc(m.drug) + '</td><td>' + E.esc(m.dose) + '</td><td>' + E.esc(E.fmt(m.created_at)) + '</td><td>' +
        (stopped ? E.pill('stopped ' + E.fmtDate(m.discontinued_at), '') : E.pill('active', 'ok')) + '</td><td>' +
        (!stopped && E.can(['doctor']) ? '<button class="secondary small" data-stop="' + m.id + '" data-drug="' + E.esc(m.drug) + '">Discontinue</button>' : '') + '</td></tr>';
    }).join('') + '</table>';
  }

  function discharges(r) {
    if (!r.ok) { return E.failed(r.error); }
    if (!r.data.length) { return E.empty('No discharge summaries.'); }
    return r.data.map(function (d) {
      return '<div class="card"><div class="muted">' + E.esc(E.fmt(d.issued_at)) + '</div><p>' + E.esc(d.summary) + '</p>' +
        (d.instructions ? '<p><b>Instructions:</b> ' + E.esc(d.instructions) + '</p>' : '') + '</div>';
    }).join('');
  }

  function head(title, id, label) {
    return '<div class="sectionhead"><h3>' + title + '</h3>' + (label ? '<button id="' + id + '" class="secondary small">' + label + '</button>' : '') + '</div>';
  }

  R.show = function (el, pid) {
    R.current = pid;
    el.innerHTML = E.loading('record');
    var p = E.enc(pid);
    Promise.all([
      E.settle(E.call('/api/fhir/Patient/' + p)),
      E.settle(E.call('/api/med/patients/' + p + '/medications')),
      E.settle(E.call('/api/discharge/patients/' + p))
    ]).then(function (r) {
      if (R.current !== pid) { return; }
      var doctor = E.can(['doctor']);
      el.innerHTML = profile(r[0], pid) + head('Medications', 'rx', doctor ? 'Prescribe' : '') + meds(r[1]) +
        head('Discharge summaries', 'dc', doctor ? 'Issue summary' : '') + discharges(r[2]);
      R.bind(el, pid, r[0]);
    });
  };

  E.openPatient = function (pid) { E.state.openPatient = pid; E.navigate('record'); };

  E.views.record = {
    label: 'Patient record',
    roles: ['admin', 'doctor', 'nurse'],
    hidden: true,
    render: function (el) {
      var pid = E.state.openPatient;
      el.innerHTML = '<div class="pagehead"><h2>Patient record</h2><button class="secondary" id="back">Back to patients</button></div><div id="rec"></div>';
      document.getElementById('back').addEventListener('click', function () { E.navigate('patients'); });
      if (!pid) { document.getElementById('rec').innerHTML = E.empty('Choose a patient from the directory.'); return; }
      R.show(document.getElementById('rec'), pid);
    }
  };

  E.views.mine = {
    label: 'My record',
    roles: ['patient'],
    render: function (el) {
      var pid = E.state.user.patientId;
      el.innerHTML = '<h2>My record</h2><div id="rec"></div>';
      if (!pid) { document.getElementById('rec').innerHTML = E.empty('No patient record is linked to this account.'); return; }
      R.show(document.getElementById('rec'), pid);
    }
  };
})();
