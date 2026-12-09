/*
 * Draw & Run — інтерфейс: вхід / реєстрація / Google, кабінет, обрізання обличчя, рекламний банер.
 */
(function () {
  'use strict';
  var Cut = window.DrawRunCut, Rig = window.DrawRunRig;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.round(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h ? h + ' год ' + m + ' хв' : (m ? m + ' хв ' + s + ' с' : s + ' с');
  }
  function fmtDate(ts) {
    if (!ts) return '—';
    var d = new Date(ts * 1000);
    return ('0' + d.getDate()).slice(-2) + '.' + ('0' + (d.getMonth() + 1)).slice(-2) + '.' + d.getFullYear();
  }
  function nice(e) {
    var m = e && e.message || '';
    if (!m || /Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Немає зв’язку із сервером. Перевір інтернет і спробуй ще раз.';
    return m;
  }

  function init(root, api) {
    var cfg = api.cfg, modal = root.querySelector('[data-dr2-modal]'), accBtn = root.querySelector('[data-dr2="account"]');
    var user = null, ad = null, googleId = '', allowReg = true, adSeen = {}, adFrames = [], gsiReady = false;
    var outfit = api.getOutfit();

    /* ---------- мережа ---------- */
    function post(action, data, file) {
      var fd = new FormData();
      fd.append('action', action);
      for (var k in (data || {})) if (Object.prototype.hasOwnProperty.call(data, k)) fd.append(k, data[k]);
      if (file) fd.append(file.field, file.blob, file.name);
      return fetch(cfg.ajax, { method: 'POST', body: fd, credentials: 'same-origin' })
        .then(function (r) { return r.json().catch(function () { throw new Error('Сервер повернув помилку. Спробуй ще раз.'); }); })
        .then(function (j) {
          if (!j || !j.success) { var e = new Error((j && j.data && j.data.message) || 'Щось пішло не так.'); e.code = j && j.data && j.data.code; throw e; }
          return j.data;
        });
    }
    function dataToCanvas(url) {
      return new Promise(function (resolve, reject) {
        var im = new Image();
        im.onload = function () { var c = document.createElement('canvas'); c.width = c.height = Cut.SIZE; c.getContext('2d').drawImage(im, 0, 0, Cut.SIZE, Cut.SIZE); resolve(c); };
        im.onerror = function () { reject(new Error('face')); };
        im.src = url;
      });
    }
    function refreshMe() {
      return post('draw_run_me').then(function (d) {
        ad = d.ad || null; googleId = d.google || ''; allowReg = d.reg !== false;
        user = d.logged_in ? d.user : null;
        updateAcc();
        if (!user) return;
        if (user.stats && user.stats.best) api.best(user.stats.best);
        if (user.outfit >= 0) { outfit = user.outfit; api.setOutfit(outfit); }
        if (user.face) return dataToCanvas(user.face).then(function (c) { user.faceCanvas = c; }, function () {});
      });
    }
    function updateAcc() {
      var nm = user ? String(user.name).slice(0, 9) : 'Увійти';
      api.setTx(accBtn, user ? '👤' : '🔑', ' ' + nm);
    }

    /* ---------- вікно ---------- */
    function openModal(html, cls) {
      modal.innerHTML = '<div class="dr2-card ' + (cls || '') + '">' + html + '</div>';
      modal.hidden = false; modal.scrollTop = 0; root.classList.add('dr2-modal-open');
      var card = modal.firstChild; fillAd(card); return card;
    }
    function closeModal() { modal.hidden = true; modal.innerHTML = ''; root.classList.remove('dr2-modal-open'); }
    function msgEl(card) { return card.querySelector('[data-msg]'); }
    function setMsg(card, t, good) { var m = msgEl(card); if (!m) return; m.textContent = t || ''; m.className = 'dr2-msg' + (t ? (good ? ' ok' : ' err') : ''); }

    /* ---------- рекламний банер зверху вікна ---------- */
    function wrapAd(code) {
      return '<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>html,body{margin:0;padding:0;overflow:hidden;background:transparent;text-align:center}img{max-width:100%;height:auto}</style></head><body>' +
        code + '<script>function r(){parent.postMessage({drAdH:document.documentElement.scrollHeight},"*")}addEventListener("load",r);setInterval(r,700);r();<\/script></body></html>';
    }
    function fillAd(card) {
      var slot = card.querySelector('[data-ad]');
      if (!slot) return;
      if (!ad) { slot.hidden = true; return; }
      slot.hidden = false; slot.innerHTML = '<span class="dr2-ad-tag">Реклама</span>';
      if (ad.html) {
        var f = document.createElement('iframe');
        f.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox');
        f.setAttribute('title', 'Реклама'); f.setAttribute('scrolling', 'no'); f.style.height = '90px';
        f.srcdoc = wrapAd(ad.html); slot.appendChild(f); adFrames.push(f);
      } else if (ad.img) {
        var img = new Image(); img.alt = ad.title || 'Реклама'; img.src = ad.img;
        if (ad.go) { var a = document.createElement('a'); a.href = ad.go; a.target = '_blank'; a.rel = 'sponsored noopener noreferrer'; a.appendChild(img); slot.appendChild(a); }
        else slot.appendChild(img);
      } else { slot.hidden = true; return; }
      if (!adSeen[ad.id]) { adSeen[ad.id] = 1; post('draw_run_ad_view', { id: ad.id }).catch(function () {}); }
    }
    window.addEventListener('message', function (e) {
      if (!e.data || typeof e.data.drAdH !== 'number') return;
      for (var i = 0; i < adFrames.length; i++) {
        if (adFrames[i].contentWindow === e.source) adFrames[i].style.height = Math.max(40, Math.min(240, Math.ceil(e.data.drAdH))) + 'px';
      }
    });

    /* ---------- вхід / реєстрація ---------- */
    function eye() { return '<button type="button" class="dr2-eye" data-eye aria-label="Показати пароль">👁</button>'; }
    function showAuth(tab) {
      api.pauseIfRunning();
      var card = openModal(
        '<div class="dr2-ad" data-ad hidden></div>' +
        '<div class="dr2-logo">🎨</div><h2 class="dr2-title2">Оживи свій малюнок</h2>' +
        '<p class="dr2-sub">Увійди, щоб зберігати своє обличчя й рекорди <span class="dr2-ver">v' + esc(cfg.version) + '</span></p>' +
        '<div class="dr2-tabs"><button type="button" data-tab="login">Вхід</button>' + (allowReg ? '<button type="button" data-tab="register">Реєстрація</button>' : '') + '</div>' +
        '<form data-form="login" novalidate>' +
          '<label>E-mail або логін<input name="log" type="text" autocomplete="username" required></label>' +
          '<label>Пароль<span class="dr2-pw"><input name="pwd" type="password" autocomplete="current-password" required>' + eye() + '</span></label>' +
          '<button type="button" class="dr2-link" data-go="lost">Забули пароль?</button>' +
          '<button type="submit" class="dr2-btn dr2-btn-go">Увійти ▶</button></form>' +
        '<form data-form="register" novalidate hidden>' +
          '<label>Ім’я гравця<input name="name" type="text" maxlength="40" autocomplete="nickname" required></label>' +
          '<label>E-mail<input name="email" type="email" autocomplete="email" required></label>' +
          '<label>Пароль (мінімум 8 символів)<span class="dr2-pw"><input name="pwd" type="password" minlength="8" autocomplete="new-password" required>' + eye() + '</span></label>' +
          '<input class="dr2-hp" name="website" type="text" tabindex="-1" autocomplete="off" aria-hidden="true">' +
          '<label class="dr2-check"><input type="checkbox" name="agree" value="1"> <span>Мені 18+ (або це роблять батьки) і я згоден(на) на обробку даних. Фото обличчя зберігається лише в моєму кабінеті, його можна видалити.</span></label>' +
          '<button type="submit" class="dr2-btn dr2-btn-go">Створити акаунт ▶</button></form>' +
        '<form data-form="lost" novalidate hidden>' +
          '<label>E-mail або логін<input name="user_login" type="text" autocomplete="username" required></label>' +
          '<button type="submit" class="dr2-btn dr2-btn-go">Надіслати посилання на пошту</button>' +
          '<button type="button" class="dr2-link" data-go="login">← Назад до входу</button></form>' +
        '<div class="dr2-msg" data-msg></div>' +
        '<div class="dr2-or"><span>або</span></div>' +
        '<div class="dr2-google" data-google></div>' +
        '<button type="button" class="dr2-btn dr2-btn-skip" data-act="skip">Пропустити — грати без реєстрації ▶</button>',
        'dr2-auth');

      function show(name) {
        var forms = card.querySelectorAll('form'), tabs = card.querySelectorAll('[data-tab]'), i;
        for (i = 0; i < forms.length; i++) forms[i].hidden = forms[i].dataset.form !== name;
        for (i = 0; i < tabs.length; i++) tabs[i].classList.toggle('on', tabs[i].dataset.tab === name);
        card.querySelector('.dr2-tabs').hidden = name === 'lost';
        setMsg(card, '');
      }
      show(tab || 'login');
      card.addEventListener('click', function (e) {
        var t = e.target.closest ? e.target.closest('[data-tab],[data-go],[data-act],[data-eye]') : null;
        if (!t) return;
        if (t.dataset.tab) show(t.dataset.tab);
        else if (t.dataset.go) show(t.dataset.go);
        else if (t.hasAttribute('data-eye')) { var inp = t.parentNode.querySelector('input'); inp.type = inp.type === 'password' ? 'text' : 'password'; }
        else if (t.dataset.act === 'skip') { closeModal(); api.say('Обери фото обличчя або пограй за мультяшку 👇', true); }
      });
      card.addEventListener('submit', function (e) {
        e.preventDefault();
        var f = e.target, name = f.dataset.form, btn = f.querySelector('[type=submit]'), data = {};
        new FormData(f).forEach(function (v, k) { data[k] = v; });
        if (name === 'register' && !data.agree) { setMsg(card, 'Постав галочку згоди, щоб створити акаунт.'); return; }
        setMsg(card, ''); btn.disabled = true; api.Sound.unlock();
        post({ login: 'draw_run_login', register: 'draw_run_register', lost: 'draw_run_lost' }[name], data).then(function (d) {
          if (name === 'lost') { setMsg(card, d.message, true); btn.disabled = false; return; }
          return refreshMe().then(function () { showWelcome(); });
        }).catch(function (err) { setMsg(card, nice(err)); btn.disabled = false; });
      });
      initGoogle(card);
    }

    function loadGsi() {
      if (window.google && window.google.accounts && window.google.accounts.id) return Promise.resolve();
      return new Promise(function (resolve, reject) {
        var s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client?hl=uk'; s.async = true;
        s.onload = resolve; s.onerror = function () { reject(new Error('gsi')); }; document.head.appendChild(s);
      });
    }
    function initGoogle(card) {
      var box = card.querySelector('[data-google]');
      function plain(text) {
        box.innerHTML = '<button type="button" class="dr2-btn dr2-btn-google"><span class="dr2-g">G</span> Увійти через Google</button>';
        box.firstChild.addEventListener('click', function () { setMsg(card, text); });
      }
      if (!googleId) { plain('Вхід через Google ще не підключений адміністратором сайту.'); return; }
      loadGsi().then(function () {
        if (!gsiReady) {
          window.google.accounts.id.initialize({
            client_id: googleId,
            callback: function (resp) {
              var c = modal.firstChild; if (!c) return;
              setMsg(c, 'Входимо через Google…', true);
              post('draw_run_google', { credential: resp.credential }).then(function () { return refreshMe(); }).then(function () { showWelcome(); })
                .catch(function (err) { setMsg(c, nice(err)); });
            }
          });
          gsiReady = true;
        }
        window.google.accounts.id.renderButton(box, { theme: 'filled_blue', size: 'large', shape: 'pill', text: 'signin_with', width: Math.max(200, Math.min(320, box.clientWidth || 300)), locale: 'uk' });
      }).catch(function () { plain('Не вдалося завантажити вхід через Google. Спробуй пізніше.'); });
    }

    /* ---------- «Привіт» ---------- */
    function pickInputs() {
      return '<div class="dr2-row">' +
        '<label class="dr2-btn dr2-btn-alt">📷 Сфотографувати<input type="file" accept="image/*" capture="user" data-dr2-file></label>' +
        '<label class="dr2-btn dr2-btn-alt">🖼 З галереї<input type="file" accept="image/*" data-dr2-file></label></div>';
    }
    function showWelcome() {
      var has = !!(user && user.faceCanvas);
      var card = openModal(
        '<div class="dr2-ad" data-ad hidden></div>' +
        '<div class="dr2-face-wrap">' + (has ? '<img class="dr2-face-img" alt="Твоє обличчя">' : '<div class="dr2-face-empty">🙂</div>') + '</div>' +
        '<h2 class="dr2-title2">Привіт, ' + esc(user.name) + '! 👋</h2>' +
        '<p class="dr2-sub">' + (has ? 'Твоє обличчя вже збережене. Грай — або зміни його.' : 'Додай своє обличчя — і герой оживе!') + ' <span class="dr2-ver">v' + esc(cfg.version) + '</span></p>' +
        (has ? '<button type="button" class="dr2-btn dr2-btn-go dr2-big" data-act="play">▶ Грати</button>' : '') +
        pickInputs() +
        '<div class="dr2-row"><button type="button" class="dr2-btn dr2-btn-ghost" data-act="cabinet">🏆 Кабінет</button>' +
        '<button type="button" class="dr2-btn dr2-btn-ghost" data-act="demo">🎮 Мультяшка</button>' +
        '<button type="button" class="dr2-btn dr2-btn-ghost" data-act="logout">Вийти</button></div>' +
        '<div class="dr2-msg" data-msg></div>', 'dr2-welcome');
      if (has) card.querySelector('.dr2-face-img').src = user.face;
    }

    /* ---------- кабінет ---------- */
    function outfitsRow(sel) {
      var h = '';
      for (var i = 0; i < Rig.OUTFITS.length; i++) {
        var o = Rig.OUTFITS[i];
        h += '<button type="button" class="dr2-sw' + (i === sel ? ' on' : '') + '" data-sw="' + i + '" aria-label="Костюм ' + (i + 1) + '" style="background:linear-gradient(135deg,' + o.shirt + ' 50%,' + o.pants + ' 50%)"></button>';
      }
      return h;
    }
    function showCabinet() {
      api.pauseIfRunning();
      var s = user.stats || {}, recent = '', i;
      var rec = s.recent || [];
      for (i = 0; i < rec.length; i++) recent += '<li><b>' + esc(rec[i].s) + '</b> <span>' + fmtDate(rec[i].t) + '</span></li>';
      var card = openModal(
        '<div class="dr2-ad" data-ad hidden></div>' +
        '<div class="dr2-cab-head">' + (user.face ? '<img class="dr2-face-img sm" alt="">' : '<div class="dr2-face-empty sm">🙂</div>') +
        '<div><h2 class="dr2-title2 left">' + esc(user.name) + '</h2><p class="dr2-sub left">' + esc(user.email) + '<br>З нами з ' + esc(user.since) + '</p></div></div>' +
        '<div class="dr2-stats">' +
          '<div><b>' + esc(s.best || 0) + '</b><span>🏆 Рекорд</span></div>' +
          '<div><b>' + esc(s.games || 0) + '</b><span>🎮 Ігор</span></div>' +
          '<div><b>' + esc(s.stars || 0) + '</b><span>⭐ Зірок</span></div>' +
          '<div><b>' + (s.games ? Math.round((s.total || 0) / s.games) : 0) + '</b><span>📈 Середній</span></div>' +
          '<div><b>' + fmtTime(s.seconds || 0) + '</b><span>⏱ У грі</span></div>' +
          '<div><b>' + fmtDate(s.last) + '</b><span>🕒 Остання</span></div></div>' +
        (recent ? '<h3 class="dr2-h3">Останні ігри</h3><ol class="dr2-recent">' + recent + '</ol>' : '') +
        '<h3 class="dr2-h3">Костюм героя</h3><div class="dr2-outfits">' + outfitsRow(outfit) + '</div>' +
        pickInputs() +
        '<div class="dr2-row"><button type="button" class="dr2-btn dr2-btn-ghost" data-act="close">← Назад</button>' +
        (user.face ? '<button type="button" class="dr2-btn dr2-btn-ghost" data-act="delface">🗑 Видалити моє фото</button>' : '') +
        '<button type="button" class="dr2-btn dr2-btn-ghost" data-act="logout">Вийти</button></div>' +
        '<div class="dr2-msg" data-msg></div>', 'dr2-cabinet');
      if (user.face) card.querySelector('.dr2-face-img').src = user.face;
    }

    /* ---------- дії у вікнах (делегування) ---------- */
    modal.addEventListener('click', function (e) {
      var sw = e.target.closest ? e.target.closest('[data-sw]') : null;
      if (sw && !modal.querySelector('.dr2-cropcard')) {
        outfit = Number(sw.dataset.sw); api.setOutfit(outfit);
        var all = modal.querySelectorAll('.dr2-sw'); for (var i = 0; i < all.length; i++) all[i].classList.toggle('on', all[i] === sw);
        if (user) post('draw_run_save_face', { nonce: user.nonce, outfit: outfit }).then(function () { user.outfit = outfit; }).catch(function () {});
        return;
      }
      var t = e.target.closest ? e.target.closest('[data-act]') : null;
      if (!t || modal.querySelector('.dr2-auth')) return;
      var act = t.dataset.act, card = modal.firstChild;
      if (act === 'play') { closeModal(); api.Sound.unlock(); api.useFace(user.faceCanvas, outfit); }
      else if (act === 'cabinet') showCabinet();
      else if (act === 'close') { user ? showWelcome() : closeModal(); }
      else if (act === 'demo') { closeModal(); root.querySelector('[data-dr2="demo"]').click(); }
      else if (act === 'logout') {
        post('draw_run_logout', { nonce: user.nonce }).catch(function () {}).then(function () {
          user = null; updateAcc(); return refreshMe().catch(function () {});
        }).then(function () { showAuth('login'); });
      } else if (act === 'delface') {
        if (!window.confirm('Видалити збережене фото обличчя?')) return;
        post('draw_run_delete_face', { nonce: user.nonce }).then(function () { user.face = ''; user.faceCanvas = null; showCabinet(); })
          .catch(function (err) { setMsg(card, nice(err)); });
      }
    });
    modal.addEventListener('change', function (e) {
      if (!e.target.matches || !e.target.matches('[data-dr2-file]')) return;
      var f = e.target.files && e.target.files[0]; e.target.value = '';
      if (f) { api.Sound.unlock(); openCrop(f); }
    });
    root.addEventListener('change', function (e) {
      if (modal.contains(e.target) || !e.target.matches || !e.target.matches('[data-dr2-file]')) return;
      var f = e.target.files && e.target.files[0]; e.target.value = '';
      if (f) { api.Sound.unlock(); openCrop(f); }
    });
    accBtn.addEventListener('click', function () { api.pauseIfRunning(); if (user) showCabinet(); else showAuth('login'); });

    /* ---------- обрізання обличчя ---------- */
    function openCrop(file) {
      api.pauseIfRunning(); api.say('Відкриваю фото…', true);
      Cut.loadImage(file).then(function (img) { buildCrop(Cut.scaled(img, 1280)); api.say('Обери тільки обличчя 👶', true); })
        .catch(function (e) { api.say(e.message || 'Не вдалося відкрити фото.', false); });
    }
    function buildCrop(src) {
      var CS = 360, R = 150, sw = src.width, sh = src.height;
      var card = openModal(
        '<h2 class="dr2-title2">👶 Обери тільки обличчя</h2>' +
        '<p class="dr2-hint">Пересувай фото пальцем і збільшуй його (двома пальцями або повзунком) так, щоб <b>у колі було лише обличчя</b> разом із зачіскою. Решту ми прибережемо для смішного тіла!</p>' +
        '<canvas class="dr2-crop-canvas" width="' + CS + '" height="' + CS + '"></canvas>' +
        '<input type="range" class="dr2-zoom" min="0" max="100" value="0" aria-label="Збільшення">' +
        '<h3 class="dr2-h3">Костюм</h3><div class="dr2-outfits">' + outfitsRow(outfit) + '</div>' +
        '<div class="dr2-row"><button type="button" class="dr2-btn dr2-btn-ghost" data-crop="cancel">Скасувати</button>' +
        '<button type="button" class="dr2-btn dr2-btn-go" data-crop="ok">✓ Готово</button></div>', 'dr2-cropcard');
      var cv = card.querySelector('canvas'), g = cv.getContext('2d'), zoom = card.querySelector('.dr2-zoom');
      var sMin = Math.min(CS / sw, CS / sh) * 0.9, sMax = (2 * R) / 80, s = sMin, cx = sw / 2, cy = sh / 2;
      if (sMax < sMin * 1.5) sMax = sMin * 1.5;
      function setS(v) { s = Math.max(sMin, Math.min(sMax, v)); zoom.value = Math.round(100 * Math.log(s / sMin) / Math.log(sMax / sMin)); }
      function draw() {
        g.fillStyle = '#0d1730'; g.fillRect(0, 0, CS, CS);
        g.drawImage(src, CS / 2 - cx * s, CS / 2 - cy * s, sw * s, sh * s);
        g.save(); g.beginPath(); g.rect(0, 0, CS, CS); g.moveTo(CS / 2 + R, CS / 2); g.arc(CS / 2, CS / 2, R, 0, Math.PI * 2, true);
        g.fillStyle = 'rgba(8,15,30,.66)'; g.fill('evenodd'); g.restore();
        g.lineWidth = 4; g.strokeStyle = '#ffd166'; g.setLineDash([10, 7]); g.beginPath(); g.arc(CS / 2, CS / 2, R, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      }
      setS((2 * R) / (Math.min(sw, sh) * 0.45)); cy = sh > sw * 1.15 ? sh * 0.3 : sh * 0.45;
      draw();
      // Chrome на Android уміє знаходити обличчя — тоді ставимо коло автоматично
      if ('FaceDetector' in window) {
        try {
          new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 }).detect(src).then(function (faces) {
            if (!faces || !faces[0]) return;
            var b = faces[0].boundingBox; cx = b.x + b.width / 2; cy = b.y + b.height / 2 - b.height * 0.05;
            setS((2 * R) / (b.width * 1.7)); draw();
          }).catch(function () {});
        } catch (e) {}
      }
      var pts = {}, pd = 0;
      function dist() { var ids = Object.keys(pts); if (ids.length < 2) return 0; var a = pts[ids[0]], b = pts[ids[1]]; return Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2)); }
      cv.addEventListener('pointerdown', function (e) { e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) {} pts[e.pointerId] = { x: e.clientX, y: e.clientY }; pd = dist(); });
      cv.addEventListener('pointermove', function (e) {
        var old = pts[e.pointerId]; if (!old) return;
        var k = CS / cv.getBoundingClientRect().width; pts[e.pointerId] = { x: e.clientX, y: e.clientY };
        if (Object.keys(pts).length === 1) { cx -= (e.clientX - old.x) * k / s; cy -= (e.clientY - old.y) * k / s; }
        else { var nd = dist(); if (pd > 0 && nd > 0) setS(s * nd / pd); pd = nd; }
        cx = Math.max(0, Math.min(sw, cx)); cy = Math.max(0, Math.min(sh, cy)); draw();
      });
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (n) { cv.addEventListener(n, function (e) { delete pts[e.pointerId]; pd = dist(); }); });
      cv.addEventListener('wheel', function (e) { e.preventDefault(); setS(s * (e.deltaY < 0 ? 1.1 : 0.9)); draw(); }, { passive: false });
      zoom.addEventListener('input', function () { s = sMin * Math.pow(sMax / sMin, zoom.value / 100); draw(); });
      card.addEventListener('click', function (e) {
        var sw2 = e.target.closest ? e.target.closest('[data-sw]') : null;
        if (sw2) { outfit = Number(sw2.dataset.sw); var all = card.querySelectorAll('.dr2-sw'); for (var i = 0; i < all.length; i++) all[i].classList.toggle('on', all[i] === sw2); return; }
        var t = e.target.closest ? e.target.closest('[data-crop]') : null; if (!t) return;
        if (t.dataset.crop === 'cancel') { user ? showWelcome() : closeModal(); return; }
        var side = (2 * R) / s, raw = document.createElement('canvas'); raw.width = raw.height = 400;
        var rx = raw.getContext('2d'); rx.fillStyle = '#ffffff'; rx.fillRect(0, 0, 400, 400);
        rx.drawImage(src, cx - side / 2, cy - side / 2, side, side, 0, 0, 400, 400);
        processFace(raw);
      });
    }
    function processFace(raw) {
      closeModal(); api.setOutfit(outfit);
      api.showOverlay('🪄', 'Чарую…', 'Вирізаю обличчя й оживляю героя. Це кілька секунд!', true);
      Cut.makeFace(raw, cfg, api.say).then(function (face) {
        if (user) { user.faceCanvas = face; saveFace(face); }
        api.useFace(face, outfit, 'Готово! Ти — герой гри! 🎉');
      }).catch(function (err) {
        api.say(err.message || 'Не вдалося обробити фото.', false);
        api.showOverlay('😕', 'Не вийшло', 'Спробуй інше фото: обличчя має бути добре освітлене й чітко видно. Або пограй за мультяшку!');
      });
    }
    function saveFace(face) {
      face.toBlob(function (b) {
        if (!b) return;
        post('draw_run_save_face', { nonce: user.nonce, outfit: outfit }, { field: 'face', blob: b, name: 'face.png' })
          .then(function (d) { user.face = d.face; user.outfit = outfit; api.say('Обличчя збережене в кабінеті ✓', true); })
          .catch(function () { api.say('Не вдалося зберегти обличчя в кабінеті (але грати можна).', false); });
      }, 'image/png');
    }

    /* ---------- статистика після гри ---------- */
    api.hooks.end = function (res) {
      if (!user) return;
      post('draw_run_save_score', { nonce: user.nonce, score: res.score, stars: res.stars, seconds: res.seconds })
        .then(function (d) { user.stats = d.stats; if (d.stats && d.stats.best) api.best(d.stats.best); }).catch(function () {});
    };

    /* ---------- старт: велике вікно при відкритті гри ---------- */
    updateAcc();
    openModal('<div class="dr2-logo dr2-spin">🎨</div><h2 class="dr2-title2">Оживи свій малюнок</h2><p class="dr2-sub">Завантажуємо…</p>', 'dr2-loading');
    refreshMe().then(function () { if (user) showWelcome(); else showAuth('login'); })
      .catch(function () { closeModal(); api.say('Немає зв’язку з сервером — можна грати без реєстрації.', false); });
  }

  window.DrawRunUI = { init: init };
})();
