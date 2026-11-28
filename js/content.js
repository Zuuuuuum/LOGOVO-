/* LOGOVO — подмена контента из content.json.
   Все значения в HTML остаются запасными: если файла нет — ничего не ломается. */
(function () {
  'use strict';

  function get(obj, path) {
    return path.split('.').reduce(function (o, k) {
      return o == null ? undefined : o[k];
    }, obj);
  }

  function apply(data) {
    document.querySelectorAll('[data-c]').forEach(function (el) {
      var v = get(data, el.getAttribute('data-c'));
      if (v != null && v !== '') el.textContent = v;
    });
    document.querySelectorAll('[data-c-href]').forEach(function (el) {
      var v = get(data, el.getAttribute('data-c-href'));
      if (v != null && v !== '') el.setAttribute('href', v);
    });
    window.LOGOVO_CONTENT = data;
    window.dispatchEvent(new Event('logovo-content'));
  }

  function load(path) {
    return fetch(path + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      return r.ok ? r.json() : null;
    });
  }

  load('content.json')
    .then(function (d) {
      if (d) return d;
      return load('../content.json');
    })
    .then(function (d) {
      if (d) apply(d);
    })
    .catch(function () {});
})();
