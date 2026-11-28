/* LOGOVO — админ-панель.
   Правит content.json: скачивание, черновик в браузере, публикация на GitHub.
   Пароль ниже — мягкая защита формы; настоящая защита публикации — токен GitHub. */
(function () {
  'use strict';

  var ADMIN_PASSWORD = 'logovo2026'; // ← смените пароль здесь
  var DRAFT_KEY = 'logovo_admin_draft';
  var TOKEN_KEY = 'logovo_admin_gh_token';
  var REPO_KEY = 'logovo_admin_gh_repo';

  // Схема полей: путь в content.json → подпись
  var SCHEMA = [
    { title: 'Контакты', fields: [
      ['contacts.phone1.display', 'Телефон 1 — как показывается'],
      ['contacts.phone1.href', 'Телефон 1 — ссылка (tel:...)'],
      ['contacts.phone2.display', 'Телефон 2 — как показывается'],
      ['contacts.phone2.href', 'Телефон 2 — ссылка (tel:...)']
    ]},
    { title: 'Первая страница', fields: [
      ['hero.price', 'Цена в главном экране (например: 900 ₽ – 1600 ₽)']
    ]},
    { title: 'Бонусы', fields: [
      ['bonuses.newClients', 'Новым клиентам'],
      ['bonuses.birthday', 'В день рождения'],
      ['bonuses.cashback', 'Кэшбэк с трат']
    ]},
    { title: 'Салоны', fields: [
      ['salons.0.metro', 'Салон 1 — метро / район'],
      ['salons.0.address', 'Салон 1 — адрес'],
      ['salons.1.metro', 'Салон 2 — метро / район'],
      ['salons.1.address', 'Салон 2 — адрес'],
      ['salons.2.metro', 'Салон 3 — метро / район'],
      ['salons.2.address', 'Салон 3 — адрес']
    ]}
  ];

  var CATS = [
    ['hair', 'Услуги: стрижка и борода', 12],
    ['care', 'Услуги: уход', 4],
    ['color', 'Услуги: окрашивание', 4],
    ['depil', 'Услуги: депиляция', 3]
  ];
  CATS.forEach(function (c) {
    var fields = [];
    for (var i = 0; i < c[2]; i++) {
      fields.push(['services.' + c[0] + '.' + i + '.name', 'Название ' + (i + 1)]);
      fields.push(['services.' + c[0] + '.' + i + '.price', 'Цена ' + (i + 1)]);
    }
    SCHEMA.push({ title: c[1], fields: fields });
  });

  var courseFields = [];
  for (var ci = 0; ci < 3; ci++) {
    courseFields.push(['school.courses.' + ci + '.title', 'Курс ' + (ci + 1) + ' — название']);
    courseFields.push(['school.courses.' + ci + '.aside', 'Курс ' + (ci + 1) + ' — подпись (длительность)']);
    courseFields.push(['school.courses.' + ci + '.meta', 'Курс ' + (ci + 1) + ' — описание строки']);
    courseFields.push(['school.courses.' + ci + '.price', 'Курс ' + (ci + 1) + ' — цена']);
  }
  SCHEMA.push({ title: 'Школа — курсы', fields: courseFields });

  var data = null;

  function $(id) { return document.getElementById(id); }
  function get(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }
  function set(obj, path, val) {
    var parts = path.split('.');
    var last = parts.pop();
    var target = obj;
    parts.forEach(function (k) {
      if (target[k] == null || typeof target[k] !== 'object') target[k] = {};
      target = target[k];
    });
    target[last] = val;
  }
  function status(msg, kind) {
    var el = $('admStatus');
    el.textContent = msg;
    el.className = 'adm-status' + (kind ? ' adm-status--' + kind : '');
  }

  function render() {
    var box = $('admSections');
    box.innerHTML = '';
    SCHEMA.forEach(function (sec) {
      var wrap = document.createElement('section');
      wrap.className = 'adm-sec';
      wrap.innerHTML = '<h2>' + sec.title + '</h2>';
      var grid = document.createElement('div');
      grid.className = 'adm-grid' + (sec.fields.length === 1 ? ' adm-grid--1' : '');
      sec.fields.forEach(function (f) {
        var path = f[0], label = f[1];
        var val = get(data, path);
        var cell = document.createElement('div');
        cell.className = 'adm-field';
        cell.innerHTML = '<label for="f_' + path + '">' + label + '</label>';
        var input = document.createElement('input');
        input.type = 'text';
        input.id = 'f_' + path;
        input.value = val == null ? '' : String(val);
        input.addEventListener('input', function () { set(data, path, input.value); });
        cell.appendChild(input);
        grid.appendChild(cell);
      });
      wrap.appendChild(grid);
      box.appendChild(wrap);
    });
  }

  function loadContent() {
    return fetch('content.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) throw new Error('content.json не найден');
        data = d;
        try {
          var draft = localStorage.getItem(DRAFT_KEY);
          if (draft) {
            var dd = JSON.parse(draft);
            Object.keys(dd).forEach(function (k) {
              if (typeof dd[k] === 'object' && dd[k] !== null) data[k] = Object.assign(data[k] || {}, dd[k]);
              else data[k] = dd[k];
            });
            status('Загружен черновик из браузера. Опубликуйте, чтобы применить на сайте.', 'ok');
          }
        } catch (e) {}
        render();
      });
  }

  function download() {
    var blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'content.json';
    a.click();
    URL.revokeObjectURL(a.href);
    status('Файл content.json скачан.', 'ok');
  }

  function publish() {
    var token = $('admToken').value.trim();
    var repo = $('admRepo').value.trim();
    var branch = $('admBranch').value.trim();
    if (!token) { status('Укажите токен GitHub для публикации (или скачайте файл).', 'err'); return; }
    if (!repo || repo.indexOf('/') === -1) { status('Репозиторий в формате «владелец/имя».', 'err'); return; }
    try { localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(REPO_KEY, repo); } catch (e) {}
    status('Публикация…');
    var json = JSON.stringify(data, null, 2) + '\n';
    var b64 = btoa(unescape(encodeURIComponent(json)));
    var api = 'https://api.github.com/repos/' + repo + '/contents/content.json';
    var headers = {
      'Authorization': 'Bearer ' + token,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    fetch(api + '?ref=' + encodeURIComponent(branch), { headers: headers })
      .then(function (r) { return r.json(); })
      .then(function (cur) {
        var body = {
          message: 'Обновление контента через админ-панель',
          content: b64,
          branch: branch
        };
        if (cur && cur.sha) body.sha = cur.sha;
        return fetch(api, {
          method: 'PUT',
          headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
          body: JSON.stringify(body)
        });
      })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (res) {
        if (res.ok) {
          status('Опубликовано! Обновление появится на сайте в течение ~5 минут.', 'ok');
        } else {
          status('Ошибка GitHub: ' + (res.d && res.d.message ? res.d.message : 'неизвестно'), 'err');
        }
      })
      .catch(function (e) { status('Ошибка сети: ' + e.message, 'err'); });
  }

  // --- вход ---
  function tryEnter() {
    if ($('admPass').value === ADMIN_PASSWORD) {
      sessionStorage.setItem('logovo_admin_ok', '1');
      $('admGate').hidden = true;
      $('admApp').hidden = false;
      loadContent().catch(function (e) { status('Ошибка загрузки: ' + e.message, 'err'); });
    } else {
      document.querySelector('[data-error="pass"]').textContent = 'Неверный пароль';
    }
  }
  $('admLogin').addEventListener('click', tryEnter);
  $('admPass').addEventListener('keydown', function (e) { if (e.key === 'Enter') tryEnter(); });

  if (sessionStorage.getItem('logovo_admin_ok') === '1') {
    $('admGate').hidden = true;
    $('admApp').hidden = false;
    loadContent().catch(function (e) { status('Ошибка загрузки: ' + e.message, 'err'); });
  }
  try {
    var t = localStorage.getItem(TOKEN_KEY);
    if (t) $('admToken').value = t;
    var rp = localStorage.getItem(REPO_KEY);
    if (rp) $('admRepo').value = rp;
  } catch (e) {}

  $('admDownload').addEventListener('click', download);
  $('admDraft').addEventListener('click', function () {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(data));
    status('Черновик сохранён в браузере. Он не виден посетителям — опубликуйте для сайта.', 'ok');
  });
  $('admReset').addEventListener('click', function () {
    localStorage.removeItem(DRAFT_KEY);
    status('Черновик удалён. Перезагрузка значений…');
    location.reload();
  });
  $('admPublish').addEventListener('click', publish);
})();
