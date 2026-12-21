/* Password change: the forced screen shown after an admin sets a temporary password, and the self-service dialog. */
(function () {
  'use strict';
  var E = window.Elena;

  function submit(values) {
    if (values.next !== values.confirm) { return Promise.reject(new Error('The new passwords do not match')); }
    return E.call('/api/auth/password', 'POST', { current: values.current, next: values.next }).then(function (d) {
      E.state.token = d.accessToken;
      E.state.user = d.user;
      return d;
    });
  }

  function fields() {
    return E.field('Current password', 'current', { type: 'password', required: true, maxlength: 200, autocomplete: 'current-password' }) +
      E.field('New password', 'next', { type: 'password', required: true, maxlength: 200, autocomplete: 'new-password', help: 'At least 10 characters.' }) +
      E.field('Confirm new password', 'confirm', { type: 'password', required: true, maxlength: 200, autocomplete: 'new-password' });
  }

  // Full-page screen: the account cannot do anything else until the password has been changed.
  E.forcePasswordChange = function (onDone) {
    var root = document.getElementById('app');
    root.innerHTML = '<main class="narrow"><div class="logo">ElenaHealth</div><form id="pwform"><h3>Choose a new password</h3>' +
      '<p class="muted">An administrator set a temporary password for you. Choose your own to continue.</p>' + fields() +
      '<button type="submit" id="pwsave">Save and continue</button> <button type="button" class="secondary" id="pwout">Sign out</button>' +
      '<p class="error" role="alert"></p></form></main>';
    var form = document.getElementById('pwform');
    var err = form.querySelector('.error');
    form.elements.current.focus();
    document.getElementById('pwout').addEventListener('click', function () {
      fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).then(function () { E.signedOut(); }, function () { E.signedOut(); });
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = document.getElementById('pwsave');
      btn.disabled = true;
      err.textContent = '';
      submit({ current: form.elements.current.value, next: form.elements.next.value, confirm: form.elements.confirm.value })
        .then(function (d) { onDone(d.user); }, function (ex) { err.textContent = ex.message; btn.disabled = false; });
    });
  };

  E.passwordDialog = function () {
    E.modal({
      title: 'Change your password',
      submitLabel: 'Change password',
      body: fields(),
      onSubmit: function (v) { return submit(v).then(function () { E.toast('Password changed'); }); }
    });
  };
})();
