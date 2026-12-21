/* Shared UI helpers: escaping, formatting, toasts, modals and form fields. Loaded first. */
(function () {
  'use strict';
  var E = (window.Elena = window.Elena || {});
  E.views = E.views || {};
  E.state = E.state || { token: null, user: null };

  E.esc = function (s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  E.enc = encodeURIComponent;
  E.fmt = function (ts) { return ts ? new Date(ts).toLocaleString() : ''; };
  E.fmtDate = function (d) { return d ? String(d).slice(0, 10) : ''; };
  E.can = function (roles) { return !!E.state.user && roles.indexOf(E.state.user.role) !== -1; };
  E.isStaff = function () { return E.can(['admin', 'doctor', 'nurse']); };

  E.debounce = function (fn, ms) {
    var t;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  };

  E.pill = function (text, kind) {
    return '<span class="pill ' + (kind || '') + '">' + E.esc(text) + '</span>';
  };
  E.loading = function (what) { return '<div class="state"><span class="spinner"></span> Loading ' + E.esc(what || '') + '...</div>'; };
  E.empty = function (msg) { return '<div class="state empty">' + E.esc(msg) + '</div>'; };
  E.failed = function (msg) { return '<div class="state error">' + E.esc(msg) + '</div>'; };

  E.toast = function (msg, bad) {
    var t = document.getElementById('toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast';
      t.setAttribute('role', 'status');
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(E.toast.timer);
    E.toast.timer = setTimeout(function () { t.className = ''; }, 4000);
  };

  // Builds a labelled form control. o: type, value, required, maxlength, min, max, step, placeholder, options, list, help.
  E.field = function (label, name, o) {
    o = o || {};
    var common = ' name="' + name + '"' + (o.required ? ' required' : '') + (o.placeholder ? ' placeholder="' + E.esc(o.placeholder) + '"' : '');
    var control;
    if (o.options) {
      control = '<select' + common + '>' + o.options.map(function (opt) {
        var v = Array.isArray(opt) ? opt[0] : opt;
        var l = Array.isArray(opt) ? opt[1] : opt;
        return '<option value="' + E.esc(v) + '"' + (String(v) === String(o.value === undefined ? '' : o.value) ? ' selected' : '') + '>' + E.esc(l) + '</option>';
      }).join('') + '</select>';
    } else if (o.type === 'textarea') {
      control = '<textarea' + common + ' rows="' + (o.rows || 3) + '"' + (o.maxlength ? ' maxlength="' + o.maxlength + '"' : '') + '>' + E.esc(o.value) + '</textarea>';
    } else {
      control = '<input type="' + (o.type || 'text') + '"' + common + ' value="' + E.esc(o.value) + '"' +
        (o.maxlength ? ' maxlength="' + o.maxlength + '"' : '') + (o.min !== undefined ? ' min="' + o.min + '"' : '') +
        (o.max !== undefined ? ' max="' + o.max + '"' : '') + (o.step ? ' step="' + o.step + '"' : '') +
        (o.list ? ' list="' + o.list + '"' : '') + (o.autocomplete ? ' autocomplete="' + o.autocomplete + '"' : '') + '>';
    }
    return '<label>' + E.esc(label) + control + (o.help ? '<small class="muted">' + E.esc(o.help) + '</small>' : '') + '</label>';
  };

  // Modal form. opts: title, body (html), submitLabel, danger, onSubmit(values) -> promise (rejection text is shown inline).
  E.modal = function (opts) {
    var previous = document.activeElement;
    var overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-label="' + E.esc(opts.title) + '">' +
      '<h3>' + E.esc(opts.title) + '</h3><form>' + (opts.body || '') + '<p class="error" role="alert"></p>' +
      '<div class="actions"><button type="button" class="secondary" data-cancel>Cancel</button>' +
      '<button type="submit" class="' + (opts.danger ? 'danger' : '') + '">' + E.esc(opts.submitLabel || 'Save') + '</button></div></form></div>';
    document.body.appendChild(overlay);
    var form = overlay.querySelector('form');
    var err = overlay.querySelector('.error');
    var submit = overlay.querySelector('button[type=submit]');

    function close() {
      document.removeEventListener('keydown', onKey);
      overlay.remove();
      if (previous && previous.focus) { previous.focus(); }
    }
    function onKey(e) { if (e.key === 'Escape') { close(); } }
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('mousedown', function (e) { if (e.target === overlay) { close(); } });
    overlay.querySelector('[data-cancel]').addEventListener('click', close);

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var values = {};
      Array.prototype.forEach.call(form.elements, function (f) {
        if (f.name) { values[f.name] = f.type === 'checkbox' ? f.checked : f.value; }
      });
      submit.disabled = true;
      err.textContent = '';
      Promise.resolve(opts.onSubmit(values)).then(close, function (ex) {
        err.textContent = ex && ex.message ? ex.message : 'Something went wrong';
        submit.disabled = false;
      });
    });
    var first = form.querySelector('input, select, textarea');
    (first || submit).focus();
    return { close: close };
  };

  // Client-side paging for in-memory lists. Returns the visible items plus ready-made pager markup
  // (buttons carry data-pg="-1"/"1"; the caller handles the click and re-renders).
  E.pageSlice = function (list, page, size) {
    var pages = Math.max(1, Math.ceil(list.length / size));
    page = Math.min(Math.max(1, page), pages);
    var from = (page - 1) * size;
    var html = list.length <= size ? '' : '<div class="pager"><span class="muted">' + (from + 1) + '-' + Math.min(from + size, list.length) + ' of ' + list.length +
      '</span><button class="secondary small" data-pg="-1"' + (page === 1 ? ' disabled' : '') + '>Previous</button>' +
      '<button class="secondary small" data-pg="1"' + (page === pages ? ' disabled' : '') + '>Next</button></div>';
    return { items: list.slice(from, from + size), page: page, pages: pages, html: html };
  };

  E.confirm = function (title, message, label, action) {
    return E.modal({ title: title, body: '<p>' + E.esc(message) + '</p>', submitLabel: label, danger: true, onSubmit: action });
  };
})();
