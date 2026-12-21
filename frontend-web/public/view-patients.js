/* Patient directory: search, paging, register and edit. Opening a patient shows their record (view-record.js). */
(function () {
  'use strict';
  var E = window.Elena;
  var PAGE = 25;
  var query = '', offset = 0;

  function ageOf(birth) {
    if (!birth) { return ''; }
    var b = new Date(birth), now = new Date();
    var age = now.getFullYear() - b.getFullYear();
    if (now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate())) { age--; }
    return age >= 0 ? age : '';
  }
  E.ageOf = ageOf;

  E.patientForm = function (p) {
    p = p || {};
    return E.field('Family name', 'family', { value: p.family, required: true, maxlength: 80 }) +
      E.field('Given name', 'given', { value: p.given, required: true, maxlength: 80 }) +
      E.field('Date of birth', 'birth_date', { type: 'date', value: p.birth_date || '', max: new Date().toISOString().slice(0, 10) }) +
      E.field('Gender', 'gender', { value: p.gender || '', options: [['', 'Not recorded'], ['female', 'Female'], ['male', 'Male'], ['other', 'Other'], ['unknown', 'Unknown']] }) +
      E.field('Phone', 'phone', { type: 'tel', value: p.phone || '', maxlength: 40 });
  };

  E.patientPayload = function (v) {
    return { family: v.family.trim(), given: v.given.trim(), birth_date: v.birth_date || null, gender: v.gender || null, phone: v.phone.trim() || null };
  };

  function registerDialog() {
    E.modal({
      title: 'Register a patient',
      submitLabel: 'Register',
      body: E.patientForm(),
      onSubmit: function (v) {
        return E.call('/api/fhir/patients', 'POST', E.patientPayload(v)).then(function (p) {
          E.toast('Registered ' + p.given + ' ' + p.family + ' as ' + p.id);
          E.openPatient(p.id);
        });
      }
    });
  }

  function load(el) {
    var table = document.getElementById('plist');
    table.innerHTML = E.loading('patients');
    var url = '/api/fhir/patients?limit=' + PAGE + '&offset=' + offset + (query ? '&q=' + E.enc(query) : '');
    E.guard(E.call(url).then(function (d) {
      if (!d.items.length) {
        table.innerHTML = E.empty(query ? 'No patients match "' + query + '".' : 'No patients registered yet.');
        document.getElementById('ppager').innerHTML = '';
        return;
      }
      table.innerHTML = '<table class="clickable"><tr><th>ID</th><th>Name</th><th>Age</th><th>Gender</th><th>Phone</th></tr>' + d.items.map(function (p) {
        return '<tr data-open="' + E.esc(p.id) + '" tabindex="0"><td>' + E.esc(p.id) + '</td><td><b>' + E.esc(p.family) + '</b>, ' + E.esc(p.given) +
          '</td><td>' + E.esc(ageOf(p.birth_date)) + '</td><td>' + E.esc(p.gender || '') + '</td><td>' + E.esc(p.phone || '') + '</td></tr>';
      }).join('') + '</table>';
      var from = offset + 1, to = offset + d.items.length;
      document.getElementById('ppager').innerHTML = '<span class="muted">' + from + '-' + to + ' of ' + d.total + '</span>' +
        '<button class="secondary" data-page="-1"' + (offset === 0 ? ' disabled' : '') + '>Previous</button>' +
        '<button class="secondary" data-page="1"' + (to >= d.total ? ' disabled' : '') + '>Next</button>';
    }), table);
  }

  E.views.patients = {
    label: 'Patients',
    roles: ['admin', 'doctor', 'nurse'],
    render: function (el) {
      el.innerHTML = '<div class="pagehead"><h2>Patients</h2><div class="tools"><input id="psearch" type="search" placeholder="Search by name or ID" value="' +
        E.esc(query) + '" autocomplete="off"><button id="newpatient">Register patient</button></div></div><div id="plist"></div><div id="ppager" class="pager"></div>';
      document.getElementById('newpatient').addEventListener('click', registerDialog);
      document.getElementById('psearch').addEventListener('input', E.debounce(function (e) {
        query = e.target.value.trim();
        offset = 0;
        load(el);
      }, 250));
      el.addEventListener('click', function (e) {
        var row = e.target.closest('[data-open]');
        var page = e.target.closest('[data-page]');
        if (row) { E.openPatient(row.getAttribute('data-open')); }
        if (page) { offset = Math.max(0, offset + PAGE * Number(page.getAttribute('data-page'))); load(el); }
      });
      el.addEventListener('keydown', function (e) {
        var row = e.target.closest && e.target.closest('tr[data-open]');
        if (row && e.key === 'Enter') { E.openPatient(row.getAttribute('data-open')); }
      });
      load(el);
    }
  };
})();
