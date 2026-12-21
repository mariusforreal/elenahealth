/* App shell: sign in/out, navigation and view routing. Views register themselves on window.Elena.views. */
(function () {
  'use strict';
  var E = window.Elena;
  var root = document.getElementById('app');
  var keepAlive = null;
  var ORDER = ['dashboard', 'beds', 'patients', 'inventory', 'users', 'audit', 'mine'];

  function visibleViews() {
    return ORDER.filter(function (k) { var v = E.views[k]; return v && E.can(v.roles); });
  }

  E.signedOut = function (message) {
    E.stopLive();
    clearInterval(keepAlive);
    E.state.token = null;
    E.state.user = null;
    E.state.openPatient = null;
    E.state.view = null;
    showLogin(message);
  };

  E.showLogin = showLogin;

  function showLogin(message) {
    window.scrollTo(0, 0);
    root.innerHTML = '<main class="narrow"><div class="logo">ElenaHealth</div><form id="login">' +
      E.field('Email', 'email', { type: 'email', required: true, autocomplete: 'username' }) +
      E.field('Password', 'password', { type: 'password', required: true, autocomplete: 'current-password' }) +
      '<button type="submit" id="signin">Sign in</button><p class="error" role="alert">' + E.esc(message || '') + '</p></form>' +
      '<p class="backlink"><a href="#" id="tohome">&larr; Back to the home page</a></p></main>';
    document.getElementById('tohome').addEventListener('click', function (e) { e.preventDefault(); E.showLanding(); });
    var form = document.getElementById('login');
    form.elements.email.focus();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = document.getElementById('signin');
      btn.disabled = true;
      fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: form.elements.email.value, password: form.elements.password.value })
      }).then(function (r) {
        if (r.status === 429) { throw new Error('Too many attempts. Wait a minute and try again.'); }
        if (r.status === 403) { throw new Error('This account has been deactivated. Contact an administrator.'); }
        return r.ok ? r.json() : Promise.reject(new Error('Invalid email or password'));
      }).then(function (d) { E.state.token = d.accessToken; start(d.user); },
        function (err) { showLogin(err instanceof TypeError ? 'Cannot reach the server. Check your connection.' : err.message); });
    });
  }

  function shell() {
    var tabs = visibleViews().map(function (k) {
      return '<button class="tab" data-view="' + k + '">' + E.esc(E.views[k].label) + '</button>';
    }).join('');
    root.innerHTML = '<header class="top"><div class="brand">ElenaHealth</div><nav id="nav">' + tabs + '</nav><div class="who">' +
      E.esc(E.state.user.name) + ' ' + E.pill(E.state.user.role, '') + '<button id="chpw" class="secondary">Password</button><button id="logout" class="secondary">Sign out</button></div></header><main id="view"></main>';
    document.getElementById('chpw').addEventListener('click', E.passwordDialog);
    document.getElementById('nav').addEventListener('click', function (e) {
      var b = e.target.closest('[data-view]');
      if (b) { E.navigate(b.getAttribute('data-view')); }
    });
    document.getElementById('logout').addEventListener('click', function () {
      fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).then(function () { E.signedOut(); }, function () { E.signedOut(); });
    });
  }

  E.navigate = function (key) {
    var view = E.views[key];
    if (!view || !E.can(view.roles)) { return; }
    var prev = E.views[E.state.view];
    if (prev && prev.leave) { prev.leave(); }
    E.state.view = key;
    var tab = view.hidden ? 'patients' : key;
    Array.prototype.forEach.call(document.querySelectorAll('#nav .tab'), function (t) {
      t.classList.toggle('active', t.getAttribute('data-view') === tab);
    });
    var el = document.getElementById('view');
    el.innerHTML = '';
    window.scrollTo(0, 0);
    view.render(el);
  };

  function start(user) {
    E.state.user = user;
    if (user.mustChangePassword) {
      E.forcePasswordChange(start);
      return;
    }
    shell();
    E.navigate(visibleViews()[0]);
    if (E.isStaff()) { E.startLive(); }
    clearInterval(keepAlive);
    // Access tokens last 10 minutes; renew quietly so requests and the live feed keep working.
    keepAlive = setInterval(function () {
      E.refreshSession().catch(function () { E.signedOut('Your session expired. Please sign in again.'); });
    }, 8 * 60 * 1000);
  }

  E.refreshSession().then(function (d) { start(d.user); }, function () { E.showLanding(); });
})();
