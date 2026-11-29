/* LOGOVO — админ-панель.
   Правит content.json: цены, телефоны, адреса, мастера.
   Публикация: GitHub API (токен хранится только в этом браузере).
   Пароль ниже — мягкая защита формы; настоящая защита публикации — токен. */
(function () {
  'use strict';

  var ADMIN_PASSWORD = 'logovo2026'; // ← смените пароль здесь
  var DRAFT_KEY = 'logovo_admin_draft';
  var TOKEN_KEY = 'logovo_admin_gh_token';
  var REPO_KEY = 'logovo_admin_gh_repo';
  var PHOTO_DIR = 'assets/masters/';

  var SALONS_MAP = [
    { id: 'marksa', display: 'Блюхера, 13' },
    { id: 'gagarina', display: 'Красный проспект, 88' },
    { id: 'garina', display: 'Вокзальная магистраль, 5' }
  ];
  var LEVELS = [
    { id: 'expert', label: 'Эксперт Барбер' },
    { id: 'top', label: 'Топ Барбер' },
    { id: 'barber', label: 'Барбер' }
  ];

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
  [['hair', 'Услуги: стрижка и борода', 12], ['care', 'Услуги: уход', 4],
   ['color', 'Услуги: окрашивание', 4], ['depil', 'Услуги: депиляция', 3]
  ].forEach(function (c) {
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
  var dataReady = null;
  var pendingPhotos = {};   // путь -> dataURL (будут загружены при публикации)
  var pendingDeletes = [];  // пути фото на удаление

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
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  /* ---------- Пароль: sha-256(salt + пароль) ---------- */
  function sha256hex(str) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return b.toString(16).padStart(2, '0');
      }).join('');
    });
  }
  function checkPassword(pw) {
    var adm = data && data.admin;
    if (!adm || !adm.hash) return Promise.resolve(pw === ADMIN_PASSWORD);
    return sha256hex(String(adm.salt) + pw).then(function (h) {
      return h === adm.hash;
    });
  }
  function makeSalt() {
    var a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) {
      return b.toString(16).padStart(2, '0');
    }).join('');
  }

  /* ---------- Фото: сжатие до 800×800, jpg ---------- */
  function resizePhoto(file, cb) {
    var img = new Image();
    var url = URL.createObjectURL(file);
    img.onload = function () {
      var size = 800;
      var canvas = document.createElement('canvas');
      canvas.width = size; canvas.height = size;
      var ctx = canvas.getContext('2d');
      var s = Math.max(size / img.width, size / img.height);
      var w = img.width * s, h = img.height * s;
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      cb(canvas.toDataURL('image/jpeg', 0.85));
      URL.revokeObjectURL(url);
    };
    img.onerror = function () { URL.revokeObjectURL(url); status('Не удалось прочитать изображение', 'err'); };
    img.src = url;
  }

  /* ---------- Редактор мастеров ---------- */
  function renderMastersSection() {
    var box = $('admSections');
    var old = document.getElementById('admMastersSec');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var sec = document.createElement('section');
    sec.className = 'adm-sec';
    sec.id = 'admMastersSec';
    sec.innerHTML = '<h2>Мастера</h2>' +
      '<p class="adm-note" style="margin:-6px 0 14px">Фото мастера: квадратное, лицо в кадре. Файл автоматически сжимается при загрузке. ' +
      'После публикации карточка появится на сайте сама — сетка и фильтр подстроятся автоматически.</p>';
    var addBtn = document.createElement('button');
    addBtn.className = 'btn btn--ghost';
    addBtn.type = 'button';
    addBtn.textContent = '+ Добавить мастера';
    addBtn.addEventListener('click', function () {
      data.masters.push({
        name: 'Новый мастер', role: 'Барбер', salon: SALONS_MAP[0].display,
        salonId: SALONS_MAP[0].id, level: 'barber', bio: '', about: '',
        book: '', photo: ''
      });
      renderMastersSection();
      status('Мастер добавлен — заполните карточку и не забудьте фото.', 'ok');
    });
    sec.appendChild(addBtn);

    var listWrap = document.createElement('div');
    listWrap.id = 'admMastersList';
    listWrap.style.marginTop = '18px';

    data.masters.forEach(function (m, idx) {
      var card = document.createElement('div');
      card.className = 'adm-master';
      card.style.cssText = 'border:1px solid var(--line); border-radius:8px; padding:16px; margin-bottom:14px; background: rgba(14,14,14,.45)';

      var photoSrc = m.photo && pendingPhotos[m.photo] ? pendingPhotos[m.photo] : (m.photo || '');
      var head = document.createElement('div');
      head.style.cssText = 'display:flex; gap:16px; align-items:flex-start; margin-bottom:12px';
      head.innerHTML =
        '<img src="' + esc(photoSrc || 'assets/brand/logo-red.png') + '" alt="" style="width:84px; height:84px; object-fit:cover; border-radius:8px; border:1px solid var(--line)">' +
        '<div style="flex:1; display:grid; grid-template-columns:1fr 1fr; gap:10px">' +
        '  <div class="adm-field"><label>Имя</label><input data-f="name" type="text" value="' + esc(m.name) + '"></div>' +
        '  <div class="adm-field"><label>Должность</label><input data-f="role" type="text" value="' + esc(m.role) + '"></div>' +
        '  <div class="adm-field"><label>Салон</label><select data-f="salon"></select></div>' +
        '  <div class="adm-field"><label>Уровень</label><select data-f="level"></select></div>' +
        '</div>';
      card.appendChild(head);

      var salonSel = head.querySelector('[data-f=salon]');
      SALONS_MAP.forEach(function (sm) {
        var o = document.createElement('option');
        o.value = sm.id; o.textContent = sm.display;
        if (sm.id === m.salonId) o.selected = true;
        salonSel.appendChild(o);
      });
      salonSel.addEventListener('change', function () {
        var sm = SALONS_MAP.find(function (x) { return x.id === salonSel.value; });
        m.salonId = sm.id; m.salon = sm.display;
      });

      var lvlSel = head.querySelector('[data-f=level]');
      LEVELS.forEach(function (lv) {
        var o = document.createElement('option');
        o.value = lv.id; o.textContent = lv.label;
        if (lv.id === m.level) o.selected = true;
        lvlSel.appendChild(o);
      });
      lvlSel.addEventListener('change', function () { m.level = lvlSel.value; });

      head.querySelectorAll('input[data-f]').forEach(function (inp) {
        inp.addEventListener('input', function () { m[inp.getAttribute('data-f')] = inp.value; });
      });

      var txt = document.createElement('div');
      txt.className = 'adm-grid adm-grid--1';
      txt.innerHTML =
        '<div class="adm-field"><label>Короткое описание (под именем)</label><textarea data-f="bio" rows="2"></textarea></div>' +
        '<div class="adm-field"><label>Развёрнутое описание («О мастере»)</label><textarea data-f="about" rows="5"></textarea></div>' +
        '<div class="adm-field"><label>Ссылка на запись (YClients)</label><input data-f="book" type="text" value="' + esc(m.book) + '"></div>';
      card.appendChild(txt);
      txt.querySelector('[data-f=bio]').value = m.bio || '';
      txt.querySelector('[data-f=about]').value = m.about || '';
      txt.querySelectorAll('textarea[data-f]').forEach(function (ta) {
        ta.addEventListener('input', function () { m[ta.getAttribute('data-f')] = ta.value; });
      });
      txt.querySelector('[data-f=book]').addEventListener('input', function (e) { m.book = e.target.value; });

      var row = document.createElement('div');
      row.style.cssText = 'display:flex; gap:10px; align-items:center; margin-top:12px; flex-wrap:wrap';
      var lbl = document.createElement('label');
      lbl.className = 'btn btn--ghost';
      lbl.style.cursor = 'pointer';
      lbl.textContent = 'Заменить фото';
      var file = document.createElement('input');
      file.type = 'file'; file.accept = 'image/*'; file.hidden = true;
      file.addEventListener('change', function () {
        if (!file.files[0]) return;
        resizePhoto(file.files[0], function (dataURL) {
          var newPath = PHOTO_DIR + 'm-' + Date.now() + '-' + (m.name || 'master').replace(/[^a-zA-Zа-яА-Я0-9]+/g, '-').slice(0, 24) + '.jpg';
          if (m.photo && m.photo.indexOf(PHOTO_DIR) === 0 && !data.masters.some(function (x, j) { return j !== idx && x.photo === m.photo; })) {
            pendingDeletes.push(m.photo);
          }
          pendingPhotos[newPath] = dataURL;
          m.photo = newPath;
          renderMastersSection();
          status('Фото подготовлено — появится на сайте после публикации.', 'ok');
        });
      });
      lbl.appendChild(file);

      var del = document.createElement('button');
      del.className = 'btn btn--ghost';
      del.type = 'button';
      del.textContent = 'Удалить мастера';
      del.addEventListener('click', function () {
        if (!confirm('Удалить мастера «' + m.name + '» с сайта?')) return;
        if (m.photo && m.photo.indexOf(PHOTO_DIR) === 0) pendingDeletes.push(m.photo);
        data.masters.splice(idx, 1);
        renderMastersSection();
        status('Мастер удалён. Не забудьте опубликовать изменения.', 'ok');
      });
      row.appendChild(lbl);
      row.appendChild(del);
      card.appendChild(row);

      listWrap.appendChild(card);
    });

    sec.appendChild(listWrap);
    box.appendChild(sec);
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
        var cell = document.createElement('div');
        cell.className = 'adm-field';
        cell.innerHTML = '<label for="f_' + path + '">' + label + '</label>';
        var input = document.createElement('input');
        input.type = 'text';
        input.id = 'f_' + path;
        input.value = get(data, path) == null ? '' : String(get(data, path));
        input.addEventListener('input', function () { set(data, path, input.value); });
        cell.appendChild(input);
        grid.appendChild(cell);
      });
      wrap.appendChild(grid);
      box.appendChild(wrap);
    });
    renderMastersSection();
  }

  function loadContent() {
    return fetch('content.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) throw new Error('content.json не найден');
        data = d;
        if (!Array.isArray(data.masters)) data.masters = [];
        try {
          var draft = localStorage.getItem(DRAFT_KEY);
          if (draft) {
            var parsed = JSON.parse(draft);
            var dd = parsed.content || parsed;
            Object.keys(dd).forEach(function (k) {
              if (k === 'masters') { data.masters = dd.masters; return; }
              if (typeof dd[k] === 'object' && dd[k] !== null && !Array.isArray(dd[k])) {
                data[k] = Object.assign(data[k] || {}, dd[k]);
              } else {
                data[k] = dd[k];
              }
            });
            if (parsed.photos) pendingPhotos = parsed.photos;
            if (parsed.del) pendingDeletes = parsed.del;
            status('Восстановлены изменения с прошлого раза. Нажмите «Опубликовать на сайт», чтобы применить.', 'ok');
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
    status('Файл content.json скачан. Фото мастеров при ручной загрузке передайте отдельно.', 'ok');
  }

  /* ---------- Публикация: фото → content.json ---------- */
  function gh(path, method, body, headers) {
    return fetch('https://api.github.com/repos/' + path, {
      method: method,
      headers: Object.assign({
        'Authorization': 'Bearer ' + $('admToken').value.trim(),
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28'
      }, headers || {}),
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); });
  }

  function putFile(repo, branch, path, contentB64, message) {
    return gh(repo + '/contents/' + path, 'GET').then(function (cur) {
      var body = { message: message, content: contentB64, branch: branch };
      if (cur.ok && cur.d && cur.d.sha) body.sha = cur.d.sha;
      return gh(repo + '/contents/' + path, 'PUT', body, { 'Content-Type': 'application/json' });
    });
  }

  function publish() {
    var token = $('admToken').value.trim();
    var repo = $('admRepo').value.trim();
    var branch = $('admBranch').value.trim();
    if (!token) { status('Публикация не настроена — обратитесь к разработчику сайта.', 'err'); return; }
    if (!repo || repo.indexOf('/') === -1) { status('Репозиторий в формате «владелец/имя».', 'err'); return; }
    try { localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(REPO_KEY, repo); } catch (e) {}

    var photoKeys = Object.keys(pendingPhotos);
    var total = photoKeys.length + 1;
    var done = 0;
    status('Публикация 0 / ' + total + '…');

    var chain = Promise.resolve();
    photoKeys.forEach(function (path) {
      chain = chain.then(function () {
        var b64 = pendingPhotos[path].split(',')[1];
        return putFile(repo, branch, path, b64, 'Загрузка фото мастера').then(function (res) {
          if (!res.ok) throw new Error('фото ' + path + ': ' + (res.d.message || 'ошибка'));
          done++;
          status('Публикация ' + done + ' / ' + total + '…');
        });
      });
    });

    chain
      .then(function () {
        pendingDeletes.forEach(function (path) {
          chain = chain.then(function () {
            return gh(repo + '/contents/' + path, 'GET').then(function (cur) {
              if (!cur.ok) return null;
              return gh(repo + '/contents/' + path, 'DELETE', {
                message: 'Удаление фото мастера', branch: branch, sha: cur.d.sha
              }, { 'Content-Type': 'application/json' });
            }).then(function () {});
          });
        });
        return chain;
      })
      .then(function () {
        var json = JSON.stringify(data, null, 2) + '\n';
        return putFile(repo, branch, 'content.json', btoa(unescape(encodeURIComponent(json))), 'Обновление контента через админ-панель');
      })
      .then(function (res) {
        done++;
        if (res.ok) {
          pendingPhotos = {};
          pendingDeletes = [];
          try { localStorage.removeItem(DRAFT_KEY); } catch (e) {}
          status('Опубликовано! Обновление появится на сайте в течение ~5 минут.', 'ok');
        } else {
          status('Ошибка GitHub: ' + (res.d && res.d.message ? res.d.message : 'неизвестно'), 'err');
        }
      })
      .catch(function (e) { status('Ошибка: ' + e.message, 'err'); });
  }

  /* ---------- Вход и события ---------- */
  function tryEnter() {
    var val = $('admPass').value;
    dataReady.then(function () {
      return checkPassword(val);
    }).then(function (ok) {
      if (ok) {
        sessionStorage.setItem('logovo_admin_ok', '1');
        $('admGate').hidden = true;
        $('admApp').hidden = false;
        render();
        var adm = data && data.admin;
        if (!adm || !adm.hash) {
          status('Вы вошли с паролем по умолчанию. Рекомендуем сменить его в разделе «Сменить пароль».', 'ok');
        }
      } else {
        document.querySelector('[data-error="pass"]').textContent = 'Неверный пароль';
      }
    }).catch(function (e) {
      document.querySelector('[data-error="pass"]').textContent = 'Ошибка проверки пароля';
    });
  }
  $('admLogin').addEventListener('click', tryEnter);
  $('admPass').addEventListener('keydown', function (e) { if (e.key === 'Enter') tryEnter(); });
  if (new URLSearchParams(location.search).get('dev') === '1') {
    var devBox = document.getElementById('admDev');
    if (devBox) devBox.hidden = false;
  }
  dataReady = loadContent();
  dataReady.catch(function (e) { status('Ошибка загрузки: ' + e.message, 'err'); });
  if (sessionStorage.getItem('logovo_admin_ok') === '1') {
    $('admGate').hidden = true;
    $('admApp').hidden = false;
  }
  try {
    if (localStorage.getItem(TOKEN_KEY)) $('admToken').value = localStorage.getItem(TOKEN_KEY);
    if (localStorage.getItem(REPO_KEY)) $('admRepo').value = localStorage.getItem(REPO_KEY);
  } catch (e) {}

  /* Автосохранение черновика при любом изменении */
  var saveTimer = null;
  function saveDraft() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify({ content: data, photos: pendingPhotos, del: pendingDeletes }));
      } catch (e) {}
    }, 400);
  }
  document.addEventListener('input', function (e) {
    if ($('admApp') && !$('admApp').hidden && e.target.closest('#admSections, .adm-master')) saveDraft();
  });

  $('admDownload').addEventListener('click', download);
  $('admReset').addEventListener('click', function () {
    if (!confirm('Убрать сохранённые неопубликованные изменения и вернуться к данным сайта?')) return;
    localStorage.removeItem(DRAFT_KEY);
    location.reload();
  });
  $('admPublish').addEventListener('click', publish);

  /* ---------- Смена пароля ---------- */
  $('pwChange').addEventListener('click', function () {
    var oldPw = $('pwOld').value;
    var newPw = $('pwNew').value;
    var newPw2 = $('pwNew2').value;
    if (newPw.length < 6) { status('Новый пароль должен быть не короче 6 символов.', 'err'); return; }
    if (newPw !== newPw2) { status('Новые пароли не совпадают.', 'err'); return; }
    dataReady.then(function () {
      return checkPassword(oldPw);
    }).then(function (ok) {
      if (!ok) { status('Текущий пароль указан неверно.', 'err'); return; }
      var salt = makeSalt();
      return sha256hex(salt + newPw).then(function (hash) {
        if (!data.admin || typeof data.admin !== 'object') data.admin = {};
        data.admin.salt = salt;
        data.admin.hash = hash;
        $('pwOld').value = ''; $('pwNew').value = ''; $('pwNew2').value = '';
        saveDraft();
        status('Пароль изменён. Нажмите «Опубликовать на сайт», чтобы он действовал на всех устройствах.', 'ok');
      });
    }).catch(function () {
      status('Не удалось сменить пароль — попробуйте ещё раз.', 'err');
    });
  });
})();
