/* Admin user management: list, create, edit (name, role, linked patient), deactivate and reset passwords. */
(function () {
  'use strict';
  var E = window.Elena;
  var ROLES = ['admin', 'doctor', 'nurse', 'patient'];
  var PAGE = 15;
  var users = [], page = 1;

  function find(id) { return users.filter(function (u) { return u.id === id; })[0]; }

  function table() {
    var pg = E.pageSlice(users, page, PAGE);
    page = pg.page;
    return '<table><tr><th>Name</th><th>Email</th><th>Role</th><th>Linked patient</th><th>Status</th><th></th></tr>' + pg.items.map(function (u) {
      var me = u.id === E.state.user.id;
      return '<tr class="' + (u.active ? '' : 'stopped') + '"><td><b>' + E.esc(u.name) + '</b>' + (me ? ' <span class="muted">(you)</span>' : '') + '</td><td>' + E.esc(u.email) +
        '</td><td>' + E.pill(u.role, u.role === 'admin' ? 'bad' : '') + '</td><td>' + E.esc(u.patientId || '') + '</td><td>' +
        (u.active ? E.pill('active', 'ok') : E.pill('deactivated', '')) + '</td><td class="rowtools"><button class="secondary small" data-uedit="' + E.esc(u.id) + '">Edit</button>' +
        (me ? '' : '<button class="secondary small" data-utoggle="' + E.esc(u.id) + '">' + (u.active ? 'Deactivate' : 'Reactivate') + '</button>') + '</td></tr>';
    }).join('') + '</table>' + pg.html;
  }

  function load() {
    var holder = document.getElementById('ulist');
    return E.guard(E.call('/api/auth/users').then(function (list) { users = list; holder.innerHTML = list.length ? table() : E.empty('No users.'); }), holder);
  }

  function userDialog(u) {
    var editing = !!u;
    E.modal({
      title: editing ? 'Edit user' : 'Create a user',
      submitLabel: editing ? 'Save' : 'Create',
      body: (editing ? '' : E.field('Email', 'email', { type: 'email', required: true, maxlength: 200, autocomplete: 'off' })) +
        E.field('Full name', 'name', { value: u && u.name, required: true, maxlength: 120 }) +
        E.field('Role', 'role', { value: u ? u.role : 'nurse', options: ROLES }) +
        E.field('Linked patient ID', 'patientId', { value: u && u.patientId, maxlength: 40, help: 'Required for patient accounts, e.g. P-1001. Leave empty for staff.' }) +
        E.field(editing ? 'New password (leave empty to keep)' : 'Temporary password', 'password', { type: 'password', required: !editing, maxlength: 200, autocomplete: 'new-password', help: 'At least 10 characters.' }),
      onSubmit: function (v) {
        var payload = { name: v.name.trim(), role: v.role, patientId: v.role === 'patient' ? v.patientId.trim() : null };
        if (v.password) { payload.password = v.password; }
        if (!editing) { payload.email = v.email.trim(); }
        return E.call(editing ? '/api/auth/users/' + E.enc(u.id) : '/api/auth/users', editing ? 'PATCH' : 'POST', payload)
          .then(function () { E.toast(editing ? 'User updated' : 'User created'); return load(); });
      }
    });
  }

  function toggle(u) {
    var on = u.active;
    E.confirm((on ? 'Deactivate ' : 'Reactivate ') + u.name + '?',
      on ? 'They will be signed out and unable to sign in until reactivated.' : 'They will be able to sign in again.', on ? 'Deactivate' : 'Reactivate', function () {
        return E.call('/api/auth/users/' + E.enc(u.id), 'PATCH', { active: !on }).then(function () { E.toast(on ? 'User deactivated' : 'User reactivated'); return load(); });
      });
  }

  E.views.users = {
    label: 'Users',
    roles: ['admin'],
    render: function (el) {
      el.innerHTML = '<div class="pagehead"><h2>Users</h2><button id="newuser">Create user</button></div><div id="ulist">' + E.loading('users') + '</div>';
      document.getElementById('newuser').addEventListener('click', function () { userDialog(null); });
      document.getElementById('ulist').addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b) { return; }
        if (b.getAttribute('data-pg')) { page += Number(b.getAttribute('data-pg')); document.getElementById('ulist').innerHTML = table(); return; }
        if (b.getAttribute('data-uedit')) { userDialog(find(b.getAttribute('data-uedit'))); }
        if (b.getAttribute('data-utoggle')) { toggle(find(b.getAttribute('data-utoggle'))); }
      });
      load();
    }
  };
})();
