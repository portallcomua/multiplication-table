/* Draw & Run — Оживи свій малюнок (v3.0.0) */
(function () {
  'use strict';
  var Rig = window.DrawRunRig;

  /* ====== НАЛАШТУВАННЯ ГРИ (можна сміливо змінювати) ====== */
  var W = 960, H = 540, GROUND = H - 70, HERO_H = 150, HERO_X = 170;
  var GRAVITY = 0.62;       // сила тяжіння
  var JUMP_V = -13.4;       // сила стрибка: висота ≈ JUMP_V² / (2·GRAVITY) ≈ 145 px (було ≈ 390 px)
  var JUMP_BUFFER_MS = 130; // «запам'ятати» натискання за мить до приземлення

  /* ====== МУЗИКА ТА ЗВУКИ (генеруються в браузері, без файлів) ====== */
  var Sound = (function () {
    var ctx = null, master = null, noiseBuf = null, timer = 0, step = 0, next = 0, on = true;
    var STEP = 60 / 138 / 2;
    // 4 такти: C – Am – F – G, по 8 восьмих
    var MEL = [76, 79, 76, 72, 74, 76, 79, 76,  81, 76, 72, 76, 74, 72, 69, 72,
               77, 81, 77, 72, 74, 77, 81, 77,  79, 74, 71, 74, 72, 74, 76, 79];
    var BASS = [48, 55, 48, 55,  45, 52, 45, 52,  41, 48, 41, 48,  43, 50, 43, 50];
    try { on = localStorage.getItem('drawRunSound') !== '0'; } catch (e) {}

    function ensure() {
      if (ctx) return ctx;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = on ? 0.5 : 0;
      var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
      master.connect(lp); lp.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.1, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      return ctx;
    }
    function hz(m) { return 440 * Math.pow(2, (m - 69) / 12); }
    function note(m, t, dur, type, vol) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = hz(m);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.03);
    }
    function hat(t) {
      var s = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
      s.buffer = noiseBuf; f.type = 'highpass'; f.frequency.value = 7000;
      g.gain.setValueAtTime(0.025, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
      s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + 0.05);
    }
    function schedule() {
      if (!ctx) return;
      while (next < ctx.currentTime + 0.25) {
        var s = step % 32;
        note(MEL[s], next, STEP * 0.9, 'square', 0.045);
        if (s % 2 === 0) note(BASS[s >> 1], next, STEP * 1.8, 'triangle', 0.14);
        if (s % 2 === 1) hat(next);
        next += STEP; step++;
      }
    }
    return {
      unlock: function () { var c = ensure(); if (c && c.state === 'suspended') c.resume(); },
      start: function () {
        var c = ensure(); if (!c) return;
        if (c.state === 'suspended') c.resume();
        if (timer) return;
        next = c.currentTime + 0.05; timer = setInterval(schedule, 50);
      },
      stop: function () { if (timer) { clearInterval(timer); timer = 0; } },
      isOn: function () { return on; },
      setOn: function (v) {
        on = !!v;
        try { localStorage.setItem('drawRunSound', on ? '1' : '0'); } catch (e) {}
        if (ctx) master.gain.setTargetAtTime(on ? 0.5 : 0, ctx.currentTime, 0.02);
      },
      sfx: function (f0, f1, dur, type, vol) {
        var c = ensure(); if (!c || !on) return;
        var o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
        o.type = type || 'triangle';
        o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
        g.gain.setValueAtTime(vol || 0.1, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
      }
    };
  })();

  /* ====== ГРА ====== */
  function init(root) {
    if (root.dataset.dr2Ready) return; root.dataset.dr2Ready = '1';
    var cfg = { ajax: root.dataset.ajax || '', remote: root.dataset.remote === '1', manifest: root.dataset.manifest, version: root.dataset.version || '' };
    function $(s) { return root.querySelector(s); }
    var canvas = $('.dr2-canvas'), ctx = canvas.getContext('2d');
    var status = $('[data-dr2-status]'), overlay = $('[data-dr2-overlay]');
    var scoreEl = $('[data-dr2-score]'), bestEl = $('[data-dr2-best]');
    var pauseBtn = $('[data-dr2="pause"]'), newBtn = $('[data-dr2="new"]'), soundBtn = $('[data-dr2="sound"]');
    var jumpBtn = $('[data-dr2="jump"]'), duckBtn = $('[data-dr2="duck"]'), fullBtn = $('[data-dr2="fullscreen"]');
    var speedInput = $('[data-dr2-speed]'), speedValue = $('[data-dr2-speed-value]');

    var startTimer = 0, hooks = { end: null };
    var stage = $('[data-dr2-stage]');
    // У повноекранному режимі поле розтягується на весь екран (ширина підлаштовується під пропорції телефона)
    function resizeCanvas() {
      var nw = 960;
      if (root.classList.contains('dr2-fullscreen')) {
        var sw = Number(stage.clientWidth), sh = Number(stage.clientHeight);
        if (sw > 0 && sh > 0) nw = Math.max(720, Math.min(1500, Math.round(H * sw / sh)));
      }
      if (nw !== W || canvas.width !== nw) { W = nw; canvas.width = W; canvas.height = H; }
    }
    // Герой завжди ≈120 екранних пікселів заввишки, навіть на дрібному екрані
    function fitHeroSize() { var ch = Number(canvas.clientHeight) || H; HERO_H = Math.max(130, Math.min(250, Math.round(150 * H / ch))); }
    var rig = null, mode = 'idle', raf = 0, last = 0, busy = false, deferredInstall = null;
    var starsGot = 0, playMs = 0, score = 0, best = 0, speed = 5, baseSpeed = 5, bg = 0, spawnedCount = 0, nextGap = 520, starTimer = 900;
    var footY = GROUND, vy = 0, jumpBuf = 0, crouching = false, wasAir = false;
    var obstacles = [], stars = [], particles = [];
    var pose = { phase: 0, air: 0, crouch: 0, squash: 0, wave: 0, waveT: 0, vy: 0 }, waveTimer = 0;
    try { best = Number(localStorage.getItem('drawRunBest') || 0); } catch (e) {}
    bestEl.textContent = best;

    function setTx(btn, ic, tx) { var a = btn.querySelector('.ic'), b = btn.querySelector('.tx'); if (a) a.textContent = ic; if (b) b.textContent = tx; if (!a && !b) btn.textContent = ic + tx; }
    function say(t, good) { status.textContent = t; status.style.color = good ? '#aeeedd' : '#ffd166'; }
    function showOverlay(icon, title, body, spin, pic) {
      overlay.hidden = false;
      overlay.innerHTML = '<div class="dr2-overlay-card"><div class="dr2-big-icon"></div><h2></h2><p></p></div>';
      var card = overlay.firstChild, ic = overlay.querySelector('.dr2-big-icon');
      ic.textContent = icon; if (spin) ic.classList.add('dr2-spin');
      if (pic) { ic.style.display = 'none'; var im = document.createElement('img'); im.className = 'dr2-preview'; im.alt = ''; im.src = pic.toDataURL('image/png'); card.insertBefore(im, card.firstChild); }
      overlay.querySelector('h2').textContent = title; overlay.querySelector('p').textContent = body;
    }
    function hideOverlay() { overlay.hidden = true; }
    function setButtons(playing) { pauseBtn.disabled = !playing; newBtn.disabled = !rig; jumpBtn.disabled = !playing; duckBtn.disabled = !playing; }

    /* --- герой: обличчя (від UI) + смішне тіло --- */
    var outfit = Math.floor(Math.random() * Rig.OUTFITS.length), currentFace = null;
    function useFace(face, outfitIdx, msg) {
      if (typeof outfitIdx === 'number' && outfitIdx >= 0) outfit = outfitIdx;
      currentFace = face; rig = Rig.build(face, outfit);
      say(msg || 'Готово! Ти — герой гри! 🎉', true);
      clearTimeout(startTimer); cancelAnimationFrame(raf);
      enterFullscreen(); fitHeroSize();
      reset(); mode = 'over'; waveTimer = 1e9; setButtons(false); newBtn.disabled = false;   // герой махає рукою
      showOverlay('', 'Ось твій герой! 🎉', 'Приготуйся — біжимо!', false, face);
      raf = requestAnimationFrame(loop);
      startTimer = setTimeout(function () { if (rig && mode === 'over') startGame(); }, 1800);
    }
    $('[data-dr2="demo"]').addEventListener('click', function () {
      Sound.unlock();
      useFace(Rig.makeDemoFace(), outfit, 'Граєш за мультяшку. Додай своє обличчя — буде ще смішніше! 📷');
    });

    /* --- стан гри --- */
    function reset() {
      starsGot = 0; playMs = 0; score = 0; speed = baseSpeed; obstacles = []; stars = []; particles = []; bg = 0; spawnedCount = 0; nextGap = 560; starTimer = 1100;
      footY = GROUND; vy = 0; jumpBuf = 0; wasAir = false; waveTimer = 0;
      pose = { phase: 0, air: 0, crouch: 0, squash: 0, wave: 0, waveT: 0, vy: 0 };
      scoreEl.textContent = '0'; last = 0; setTx(pauseBtn, '⏸', ' Пауза');
    }
    function startGame() {
      if (!rig) { say('Спочатку обери фото героя.', false); return; }
      clearTimeout(startTimer); cancelAnimationFrame(raf); fitHeroSize(); reset(); mode = 'run'; setButtons(true); hideOverlay();
      Sound.start(); draw(); raf = requestAnimationFrame(loop);
    }
    function pauseGame() {
      if (mode !== 'run') return;
      mode = 'paused'; cancelAnimationFrame(raf); Sound.stop(); crouching = false;
      setTx(pauseBtn, '▶', ' Далі'); showOverlay('⏸', 'Пауза', 'Натисни «Далі» або «Нова гра».');
    }
    function resumeGame() {
      if (mode !== 'paused') return;
      mode = 'run'; last = 0; setTx(pauseBtn, '⏸', ' Пауза'); hideOverlay(); Sound.start(); raf = requestAnimationFrame(loop);
    }
    function endGame() {
      mode = 'over'; Sound.stop(); crouching = false; waveTimer = 1e9; last = 0;
      Sound.sfx(330, 90, 0.45, 'sawtooth', 0.09);
      var fin = Math.floor(score);
      if (hooks.end) { try { hooks.end({ score: fin, stars: starsGot, seconds: Math.round(playMs / 1000) }); } catch (e) {} }
      if (fin > best) { best = fin; bestEl.textContent = best; try { localStorage.setItem('drawRunBest', String(best)); } catch (e) {} }
      setButtons(false); newBtn.disabled = false;
      showOverlay('⭐', 'Ой! Рахунок: ' + fin, 'Натисни «Нова гра» і спробуй ще раз!');
    }

    /* --- керування --- */
    function jump() { if (mode === 'run') jumpBuf = JUMP_BUFFER_MS; }
    function setCrouch(v) { crouching = !!v && mode === 'run'; }

    /* --- оновлення --- */
    function addObstacle() {
      spawnedCount++;
      // перші 3 перешкоди — тільки «наземні», далі з'являються пташки, під які треба присісти
      var bird = spawnedCount > 3 && Math.random() < 0.34, tall = Math.random() < 0.32;
      if (bird) { var bw = 60, bh = 38; obstacles.push({ type: 'bird', x: W + 40, y: GROUND - HERO_H * 0.72 - bh, w: bw, h: bh, ph: 0 }); }
      else if (tall) obstacles.push({ type: 'spike', x: W + 30, y: GROUND - 84, w: 44, h: 84 });
      else obstacles.push({ type: 'box', x: W + 30, y: GROUND - 48, w: 54, h: 48 });
      nextGap = 440 + Math.random() * 300;
    }
    function burst(x, y, n, spread) {
      for (var i = 0; i < n; i++) particles.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * spread * 0.6, life: 1 });
    }
    function poseTick(f, dtMs, moving) {
      var onGround = footY >= GROUND - 0.01;
      pose.air += ((onGround ? 0 : 1) - pose.air) * Math.min(1, 0.3 * f);
      var ct = (crouching && (onGround || vy > 0)) ? 1 : 0;
      pose.crouch += (ct - pose.crouch) * Math.min(1, 0.35 * f);
      pose.squash = Math.max(0, pose.squash - 0.08 * f);
      pose.vy = vy;
      if (moving) pose.phase += f * speed * 0.14 * (onGround ? 1 : 0.3);
      pose.waveT += dtMs / 1000;
      if (waveTimer > 0) waveTimer -= dtMs;
      pose.wave += ((waveTimer > 0 && onGround ? 1 : 0) - pose.wave) * Math.min(1, 0.2 * f);
      Rig.tick(pose, f, vy);
    }
    function update(dt) {
      var f = dt / 16.667; playMs += dt;
      speed = baseSpeed + Math.min(3, score / 350);
      score += dt * 0.01 * (speed / 5); scoreEl.textContent = Math.floor(score);
      bg = (bg + speed * 0.45 * f) % 220;

      if (jumpBuf > 0) jumpBuf -= dt;
      var onGround = footY >= GROUND - 0.01;
      if (onGround && jumpBuf > 0 && !crouching) {
        vy = JUMP_V; jumpBuf = 0; footY -= 0.5; onGround = false;
        Sound.sfx(380, 760, 0.16, 'triangle', 0.09); burst(HERO_X, GROUND, 7, 4);
      }
      if (!onGround) {
        vy += GRAVITY * f * (crouching ? 2.4 : 1);       // присісти в повітрі = швидко впасти
        footY += vy * f;
        if (footY >= GROUND) { footY = GROUND; vy = 0; pose.squash = 1; Sound.sfx(160, 80, 0.08, 'sine', 0.08); burst(HERO_X, GROUND, 4, 3); }
      }
      poseTick(f, dt, true);

      // перешкоди (відстань між ними залежить від швидкості, тож завжди чесна)
      var lastO = obstacles[obstacles.length - 1];
      if (!lastO || lastO.x < W - nextGap) addObstacle();
      starTimer -= dt;
      if (starTimer <= 0) { if (Math.random() < 0.85) stars.push({ x: W + 20, y: GROUND - 70 - Math.random() * 110, r: 15, phase: Math.random() * 6 }); starTimer = 1300 + Math.random() * 900; }
      obstacles.forEach(function (o) { o.x -= (speed + (o.type === 'bird' ? 1.3 : 0)) * f; o.ph = (o.ph || 0) + 0.25 * f; });
      obstacles = obstacles.filter(function (o) { return o.x + o.w > -30; });
      stars.forEach(function (s) { s.x -= speed * f; s.phase += 0.08 * f; });
      stars = stars.filter(function (s) { return s.x + s.r > -20 && !s.got; });
      particles.forEach(function (p) { p.x += p.vx * f; p.y += p.vy * f; p.vy += 0.18 * f; p.life -= 0.025 * f; });
      particles = particles.filter(function (p) { return p.life > 0; });

      // зона зіткнення: присів — стала нижчою
      var hw = Math.min(HERO_H * 0.3, 66), hh = HERO_H * (0.92 - 0.32 * pose.crouch);
      var box = { x: HERO_X - hw / 2, y: footY - hh, w: hw, h: hh };
      for (var i = 0; i < obstacles.length; i++) {
        var o = obstacles[i], mx = o.type === 'bird' ? 8 : 7, my = o.type === 'bird' ? 8 : 5;
        if (box.x < o.x + o.w - mx && box.x + box.w > o.x + mx && box.y < o.y + o.h - my && box.y + box.h > o.y + my) { endGame(); return; }
      }
      for (var j = 0; j < stars.length; j++) {
        var s = stars[j], cx = box.x + box.w / 2, cy = box.y + box.h / 2;
        if (!s.got && (s.x - cx) * (s.x - cx) + (s.y - cy) * (s.y - cy) < (s.r + 34) * (s.r + 34)) {
          s.got = true; starsGot++; score += 50; scoreEl.textContent = Math.floor(score); waveTimer = 800;
          Sound.sfx(700, 1400, 0.18, 'sine', 0.09); burst(s.x, s.y, 8, 6);
        }
      }
    }

    /* --- малювання --- */
    function drawBird(o) {
      var flap = Math.sin(o.ph) * 14;
      ctx.save(); ctx.translate(o.x + o.w / 2, o.y + o.h / 2);
      ctx.fillStyle = '#ef476f'; ctx.beginPath(); ctx.ellipse(0, 4, 26, 15, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff8fa3'; ctx.beginPath(); ctx.moveTo(-8, 0); ctx.quadraticCurveTo(-4, -22 - flap, 12, -4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.moveTo(-26, 2); ctx.lineTo(-38, 6); ctx.lineTo(-26, 10); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-14, -1, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#101a30'; ctx.beginPath(); ctx.arc(-15, -1, 2.4, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    function draw() {
      var sky = ctx.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#172747'); sky.addColorStop(1, '#6c91b8');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(255,255,255,.5)';
      for (var i = 0; i < 5; i++) { var x = ((i * 230 - bg * 0.25) % (W + 160) + (W + 160)) % (W + 160) - 70, y = 70 + (i % 3) * 42; ctx.beginPath(); ctx.arc(x, y, 22, 0, Math.PI * 2); ctx.arc(x + 25, y - 10, 28, 0, Math.PI * 2); ctx.arc(x + 52, y, 20, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#6b9b83'; for (i = -1; i < 7; i++) { var hx = i * 190 - (bg * 0.65) % 190; ctx.beginPath(); ctx.ellipse(hx, GROUND + 30, 145, 95, 0, Math.PI, 0); ctx.fill(); }
      ctx.fillStyle = '#315d48'; ctx.fillRect(0, GROUND, W, H - GROUND); ctx.fillStyle = '#8ed081'; ctx.fillRect(0, GROUND, W, 7);
      ctx.fillStyle = 'rgba(255,255,255,.35)'; for (i = 0; i < 12; i++) { var gx = ((i * 95 - bg * 1.5) % (W + 40) + (W + 40)) % (W + 40); ctx.fillRect(gx, GROUND + 27, 30, 4); }
      obstacles.forEach(function (o) {
        if (o.type === 'bird') { drawBird(o); return; }
        if (o.type === 'spike') { ctx.fillStyle = '#7b6d9c'; ctx.beginPath(); ctx.moveTo(o.x, o.y + o.h); ctx.lineTo(o.x + 5, o.y + 20); ctx.lineTo(o.x + o.w * 0.6, o.y); ctx.lineTo(o.x + o.w, o.y + o.h); ctx.closePath(); ctx.fill(); }
        else { ctx.fillStyle = '#d98a50'; ctx.fillRect(o.x, o.y, o.w, o.h); ctx.strokeStyle = '#9a5731'; ctx.lineWidth = 4; ctx.strokeRect(o.x + 2, o.y + 2, o.w - 4, o.h - 4); ctx.beginPath(); ctx.moveTo(o.x + 8, o.y + 8); ctx.lineTo(o.x + o.w - 8, o.y + o.h - 8); ctx.stroke(); }
      });
      stars.forEach(function (s) {
        ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.phase * 0.15); ctx.fillStyle = '#ffd166'; ctx.strokeStyle = '#fff0a8'; ctx.lineWidth = 3; ctx.beginPath();
        for (var k = 0; k < 10; k++) { var r = k % 2 ? s.r * 0.45 : s.r, a = -Math.PI / 2 + k * Math.PI / 5; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
        ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
      });
      particles.forEach(function (p) { ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fill(); }); ctx.globalAlpha = 1;
      if (rig) {
        var h = Math.max(0, (GROUND - footY) / 160);
        ctx.fillStyle = 'rgba(0,0,0,' + (0.22 - 0.12 * Math.min(1, h)) + ')';
        ctx.beginPath(); ctx.ellipse(HERO_X, GROUND + 5, HERO_H * (0.34 - 0.1 * Math.min(1, h)) * (1 + 0.2 * pose.crouch), 8, 0, 0, Math.PI * 2); ctx.fill();
        Rig.draw(ctx, rig, pose, HERO_X, footY, HERO_H);
      }
    }
    function loop(ts) {
      if (mode !== 'run' && mode !== 'over') return;
      if (!last) last = ts;
      var dt = Math.min(40, ts - last); last = ts;
      if (mode === 'run') update(dt); else poseTick(dt / 16.667, dt, false);   // після програшу герой махає рукою
      draw();
      if (mode === 'run' || mode === 'over') raf = requestAnimationFrame(loop);
    }

    /* --- події --- */
    canvas.addEventListener('pointerdown', function (e) { e.preventDefault(); canvas.focus({ preventScroll: true }); jump(); });
    function hold(btn, down, up) {
      btn.addEventListener('pointerdown', function (e) { e.preventDefault(); e.stopPropagation(); try { btn.setPointerCapture(e.pointerId); } catch (x) {} down(); });
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (n) { btn.addEventListener(n, function () { up(); }); });
    }
    hold(jumpBtn, jump, function () {});
    hold(duckBtn, function () { setCrouch(true); }, function () { setCrouch(false); });
    document.addEventListener('keydown', function (e) {
      if (mode !== 'run') return;                                  // не заважаємо прокручувати сторінку
      var tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
      if (['input', 'textarea', 'select'].indexOf(tag) >= 0) return;
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); if (!e.repeat) jump(); }
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); setCrouch(true); }
    });
    document.addEventListener('keyup', function (e) { if (e.code === 'ArrowDown' || e.code === 'KeyS') setCrouch(false); });
    document.addEventListener('visibilitychange', function () { if (document.hidden && mode === 'run') pauseGame(); });
    pauseBtn.addEventListener('click', function () { if (mode === 'run') pauseGame(); else if (mode === 'paused') resumeGame(); });
    newBtn.addEventListener('click', function () { if (!rig) { say('Спочатку обери фото героя.', false); return; } Sound.unlock(); startGame(); });
    function syncSound() { if (Sound.isOn()) setTx(soundBtn, '🔊', ' Звук'); else setTx(soundBtn, '🔇', ' Тихо'); }
    soundBtn.addEventListener('click', function () { Sound.unlock(); Sound.setOn(!Sound.isOn()); syncSound(); });
    syncSound();
    $('[data-dr2="exit"]').addEventListener('click', function () {
      mode = 'idle'; clearTimeout(startTimer); cancelAnimationFrame(raf); Sound.stop(); rig = null; crouching = false; leaveFullscreen(); setButtons(false); newBtn.disabled = true;
      scoreEl.textContent = '0'; drawWelcome(); showOverlay('🖍️', 'Ти станеш героєм гри!', 'Обери фото дитини, і вона оживе.'); say('Обери фото, щоб грати знову.', true);
    });
    function enterFullscreen() {
      root.classList.add('dr2-fullscreen'); resizeCanvas(); fitHeroSize();
      var p = (!document.fullscreenElement && root.requestFullscreen) ? root.requestFullscreen() : null;
      if (p && p.catch) p.catch(function () {});
      try { if (screen.orientation && screen.orientation.lock) { var l = screen.orientation.lock('landscape'); if (l && l.catch) l.catch(function () {}); } } catch (e) {}
      setTimeout(function () { resizeCanvas(); fitHeroSize(); draw(); }, 150);
    }
    function leaveFullscreen() {
      root.classList.remove('dr2-fullscreen'); resizeCanvas(); fitHeroSize();
      try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen(); } catch (e) {}
      try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
      setTimeout(function () { resizeCanvas(); fitHeroSize(); draw(); }, 150);
    }
    fullBtn.addEventListener('click', function () { if (root.classList.contains('dr2-fullscreen')) leaveFullscreen(); else enterFullscreen(); });
    window.addEventListener('resize', function () { resizeCanvas(); fitHeroSize(); if (mode !== 'run') draw(); });
    window.addEventListener('orientationchange', function () { setTimeout(function () { resizeCanvas(); fitHeroSize(); if (mode !== 'run') draw(); }, 250); });
    document.addEventListener('fullscreenchange', function () { if (!document.fullscreenElement) root.classList.remove('dr2-fullscreen'); setTimeout(function () { resizeCanvas(); fitHeroSize(); draw(); }, 100); });
    speedInput.addEventListener('input', function () { baseSpeed = Number(speedInput.value); speedValue.textContent = String(baseSpeed); if (mode !== 'run') speed = baseSpeed; });
    $('[data-dr2="install"]').addEventListener('click', function () {
      if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; return; }
      var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      say(ios ? 'На iPhone: «Поділитися» → «На екран Домівка».' : 'Відкрий меню браузера ⋮ і вибери «Встановити додаток» або «Додати на головний екран».', false);
    });
    window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredInstall = e; });
    if (location.protocol === 'https:' && !document.querySelector('link[data-draw-run-manifest]') && cfg.manifest) {
      var link = document.createElement('link'); link.rel = 'manifest'; link.href = cfg.manifest; link.dataset.drawRunManifest = '1'; document.head.appendChild(link);
    }
    function drawWelcome() { ctx.fillStyle = '#172747'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#8ed081'; ctx.fillRect(0, GROUND, W, H - GROUND); }
    drawWelcome(); setButtons(false);

    var api = {
      root: root, cfg: cfg, Sound: Sound, hooks: hooks, say: say, showOverlay: showOverlay, hideOverlay: hideOverlay,
      useFace: useFace, setTx: setTx, enterFullscreen: enterFullscreen,
      pauseIfRunning: function () { if (mode === 'run') pauseGame(); },
      getOutfit: function () { return outfit; },
      setOutfit: function (i) { outfit = i; if (currentFace) rig = Rig.build(currentFace, outfit); },
      getFace: function () { return currentFace; },
      best: function (v) { if (typeof v === 'number' && v > best) { best = v; bestEl.textContent = best; } return best; }
    };
    if (window.DrawRunUI) window.DrawRunUI.init(root, api);

    // для автотестів
    if (window.__DR_TEST) window.__DR_TEST = { useFace: function (c) { rig = Rig.build(c, 0); startGame(); }, step: function (ms) { update(ms); draw(); }, jump: jump, crouch: setCrouch, state: function () { return { footY: footY, vy: vy, mode: mode, score: score, obstacles: obstacles.length, obs: obstacles, heroH: HERO_H }; } };
  }

  function boot() { var r = document.querySelectorAll('.draw-run-v2'); for (var i = 0; i < r.length; i++) init(r[i]); }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  }
})();
