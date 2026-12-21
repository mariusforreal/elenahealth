/* API client with silent token refresh. The access token lives in memory only; the refresh token is an HttpOnly cookie. */
(function () {
  'use strict';
  var E = window.Elena;
  var refreshing = null;

  E.refreshSession = function () {
    if (!refreshing) {
      refreshing = fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('Session expired')); })
        .then(function (d) { E.state.token = d.accessToken; E.state.user = d.user; refreshing = null; return d; },
          function (e) { refreshing = null; throw e; });
    }
    return refreshing;
  };

  function raw(path, options, retried) {
    var headers = { 'Content-Type': 'application/json' };
    if (E.state.token) { headers.Authorization = 'Bearer ' + E.state.token; }
    return fetch(path, { method: options.method || 'GET', body: options.body, headers: headers, credentials: 'same-origin' })
      .then(function (r) {
        // A 401 from login or change-password means wrong credentials, not an expired token: do not refresh.
        if (r.status === 401 && !retried && path.indexOf('/api/auth/login') !== 0 && path.indexOf('/api/auth/password') !== 0) {
          return E.refreshSession().then(
            function () { return raw(path, options, true); },
            function () { E.signedOut('Your session expired. Please sign in again.'); throw new Error('Session expired'); }
          );
        }
        return r;
      }, function () { throw new Error('Cannot reach the server. Check your connection.'); });
  }

  var MESSAGES = { 403: 'You do not have permission to do that', 404: 'Not found', 422: 'Please check the values you entered',
    429: 'Too many requests, slow down', 502: 'The service is temporarily unavailable', 503: 'The service is temporarily unavailable' };

  // Resolves with parsed JSON (null for empty bodies); rejects with an Error carrying a readable message and .status.
  E.call = function (path, method, body) {
    return raw(path, { method: method || 'GET', body: body === undefined ? undefined : JSON.stringify(body) }).then(function (r) {
      return r.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (!r.ok) {
          var msg = data && typeof data.detail === 'string' ? data.detail
            : data && Array.isArray(data.detail) && data.detail[0] && data.detail[0].msg ? 'Invalid value: ' + data.detail[0].msg
            : MESSAGES[r.status] || 'Request failed (' + r.status + ')';
          var err = new Error(msg);
          err.status = r.status;
          throw err;
        }
        return data;
      });
    });
  };

  // Resolves to {ok, data|error} so one failing panel does not break a whole page.
  E.settle = function (promise) {
    return promise.then(function (data) { return { ok: true, data: data }; }, function (err) { return { ok: false, error: err.message, status: err.status }; });
  };

  // Shows an error in `el` for a failed load (ignores the expired-session case, which already redirects to login).
  E.guard = function (promise, el) {
    return promise.catch(function (err) {
      if (err.message !== 'Session expired') { el.innerHTML = E.failed(err.message); }
    });
  };
})();
