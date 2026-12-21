(function () {
  'use strict';
  var root = document.getElementById('app');
  var accessToken = null;

  function el(html) {
    root.innerHTML = '<main>' + html + '</main>';
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function api(path, options) {
    options = options || {};
    options.credentials = 'same-origin';
    options.headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
    if (accessToken) {
      options.headers.Authorization = 'Bearer ' + accessToken;
    }
    return fetch(path, options);
  }

  function showLogin(message) {
    el(
      '<h1>ElenaHealth</h1><form id="login">' +
        '<label>Email<input name="email" type="email" required autocomplete="username"></label>' +
        '<label>Password<input name="password" type="password" required autocomplete="current-password"></label>' +
        '<button type="submit">Sign in</button>' +
        '<p class="error">' + esc(message || '') + '</p></form>'
    );
    document.getElementById('login').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target;
      api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: f.email.value, password: f.password.value }),
      })
        .then(function (r) {
          return r.ok ? r.json() : Promise.reject(new Error('Invalid email or password'));
        })
        .then(function (data) {
          accessToken = data.accessToken;
          showHome(data.user);
        })
        .catch(function (err) {
          showLogin(err.message);
        });
    });
  }

  function showHome(user) {
    el(
      '<h1>Welcome, ' + esc(user.name) + '</h1><div class="card"><p>Role: <b>' + esc(user.role) + '</b></p>' +
        '<button id="logout">Sign out</button></div>'
    );
    document.getElementById('logout').addEventListener('click', function () {
      api('/api/auth/logout', { method: 'POST' }).then(function () {
        accessToken = null;
        showLogin();
      });
    });
  }

  // Resume an existing session through the HttpOnly refresh cookie.
  api('/api/auth/refresh', { method: 'POST' })
    .then(function (r) {
      return r.ok ? r.json() : Promise.reject(new Error('no session'));
    })
    .then(function (data) {
      accessToken = data.accessToken;
      showHome(data.user);
    })
    .catch(function () {
      showLogin();
    });
})();
