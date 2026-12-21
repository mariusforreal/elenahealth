/* Live bed updates over the authenticated WebSocket, with reconnect and token renewal. */
(function () {
  'use strict';
  var E = window.Elena;
  var ws = null, timer = null, delay = 1000;

  E.liveHandlers = []; // functions (type, bed) called for every bed event

  E.setLive = function (on) {
    var pill = document.getElementById('live');
    if (pill) { pill.textContent = on ? 'live' : 'offline'; pill.className = 'pill ' + (on ? 'ok' : 'warn'); }
  };
  E.isLive = function () { return !!ws && ws.readyState === 1; };

  E.stopLive = function () {
    clearTimeout(timer);
    var s = ws;
    ws = null;
    if (s) { s.onclose = null; try { s.close(); } catch (e) { /* already closed */ } }
  };

  E.startLive = function () {
    E.stopLive();
    if (!E.state.token) { return; }
    var s = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws?token=' + E.enc(E.state.token));
    ws = s;
    s.onopen = function () { delay = 1000; E.setLive(true); s.send('hello'); };
    s.onmessage = function (e) {
      var msg;
      try { msg = JSON.parse(e.data); } catch (err) { return; }
      if (msg && msg.bed) {
        E.liveHandlers.forEach(function (h) { h(msg.type, msg.bed); });
      }
    };
    s.onclose = function () {
      if (ws !== s) { return; }
      E.setLive(false);
      timer = setTimeout(function () {
        E.refreshSession().then(E.startLive, function () { E.signedOut('Your session expired. Please sign in again.'); });
      }, delay);
      delay = Math.min(delay * 2, 30000);
    };
  };
})();
