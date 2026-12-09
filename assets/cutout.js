/*
 * Draw & Run — обробка фото: вирізаємо обличчя, прибираємо фон і робимо «наклейку».
 * Порядок: remove.bg (якщо ввімкнено на сервері) → нейромережа в браузері (MediaPipe) → просто кругле фото.
 */
(function (root) {
  'use strict';
  var N = 360;   // розмір готового обличчя

  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Не вдалося відкрити це фото. Спробуй інше.')); };
      img.src = url;
    });
  }
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src; s.crossOrigin = 'anonymous'; s.onload = resolve;
      s.onerror = function () { reject(new Error('Не вдалося завантажити модуль видалення фону.')); };
      document.head.appendChild(s);
    });
  }
  function scaled(img, maxSide) {
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    var k = Math.min(1, maxSide / Math.max(iw, ih));
    var w = Math.max(1, Math.round(iw * k)), h = Math.max(1, Math.round(ih * k));
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, w, h);
    return c;
  }
  function toJpegBlob(src) {
    return new Promise(function (resolve, reject) {
      var c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
      var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(src, 0, 0);
      c.toBlob(function (b) { b ? resolve(b) : reject(new Error('Не вдалося підготувати фото.')); }, 'image/jpeg', 0.9);
    });
  }
  function pngToCanvas(dataUrl) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0); resolve(c);
      };
      img.onerror = function () { reject(new Error('Сервіс повернув пошкоджену картинку.')); };
      img.src = dataUrl;
    });
  }

  // Професійне вирізання (remove.bg). Ключ лежить лише на сервері WordPress.
  function removeViaServer(cfg, blob) {
    var fd = new FormData();
    fd.append('action', 'draw_run_removebg');
    fd.append('image', blob, 'face.jpg');
    return fetch(cfg.ajax, { method: 'POST', body: fd, credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.success) throw new Error((j && j.data && j.data.code) || 'server');
        return 'data:image/png;base64,' + j.data.png;
      });
  }

  // Запасний варіант: нейромережа MediaPipe прямо в браузері (фото нікуди не надсилається).
  var segmenter = null, segPromise = null;
  function getSegmenter() {
    if (segmenter) return Promise.resolve(segmenter);
    if (segPromise) return segPromise;
    var base = 'https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation/';
    segPromise = (window.SelfieSegmentation ? Promise.resolve() : loadScript(base + 'selfie_segmentation.js')).then(function () {
      var seg = new window.SelfieSegmentation({ locateFile: function (f) { return base + f; } });
      seg.setOptions({ modelSelection: 0 });
      return seg.initialize().then(function () { segmenter = seg; return seg; });
    });
    segPromise.catch(function () { segPromise = null; });
    return segPromise;
  }
  function localCut(src) {
    return getSegmenter().then(function (seg) {
      var w = src.width, h = src.height;
      return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () { reject(new Error('Обробка фото зависла.')); }, 25000);
        seg.onResults(function (res) {
          clearTimeout(timer);
          if (!res || !res.segmentationMask) { reject(new Error('Не вдалося знайти обличчя.')); return; }
          var mc = document.createElement('canvas'); mc.width = w; mc.height = h;
          var mx = mc.getContext('2d', { willReadFrequently: true }); mx.drawImage(res.segmentationMask, 0, 0, w, h);
          var md = mx.getImageData(0, 0, w, h).data;
          var out = document.createElement('canvas'); out.width = w; out.height = h;
          var ox = out.getContext('2d', { willReadFrequently: true }); ox.drawImage(src, 0, 0);
          var id = ox.getImageData(0, 0, w, h), d = id.data;
          for (var i = 0; i < w * h; i++) {
            var t = Math.max(0, Math.min(1, (md[i * 4] / 255 - 0.22) / 0.48));
            d[i * 4 + 3] = Math.round(d[i * 4 + 3] * t * t * (3 - 2 * t));
          }
          ox.putImageData(id, 0, 0); resolve(out);
        });
        seg.send({ image: src }).catch(function (e) { clearTimeout(timer); reject(e); });
      });
    });
  }

  // Лишаємо тільки найбільшу «пляму» (обличчя + волосся), дрібні уламки фону прибираємо.
  function cleanIslands(c) {
    var w = c.width, h = c.height, x = c.getContext('2d', { willReadFrequently: true });
    var id = x.getImageData(0, 0, w, h), d = id.data, n = w * h;
    var label = new Int32Array(n), queue = new Int32Array(n), sizes = [0], cur = 0, i;
    for (i = 0; i < n; i++) {
      if (label[i] || d[i * 4 + 3] < 100) continue;
      cur++; var qs = 0, qe = 0, size = 0;
      queue[qe++] = i; label[i] = cur;
      while (qs < qe) {
        var p = queue[qs++], px = p % w; size++;
        var nb = [px > 0 ? p - 1 : -1, px < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < n - w ? p + w : -1];
        for (var k = 0; k < 4; k++) {
          var q = nb[k];
          if (q >= 0 && !label[q] && d[q * 4 + 3] >= 100) { label[q] = cur; queue[qe++] = q; }
        }
      }
      sizes.push(size);
    }
    var maxSize = 0; for (i = 1; i < sizes.length; i++) if (sizes[i] > maxSize) maxSize = sizes[i];
    if (maxSize < n * 0.04) throw new Error('Не вдалося знайти обличчя на фото.');
    for (i = 0; i < n; i++) {
      if (d[i * 4 + 3] > 0 && !(label[i] && sizes[label[i]] >= maxSize * 0.15)) {
        var xx = i % w, yy = (i / w) | 0, near = false;
        for (var dy = -2; dy <= 2 && !near; dy++) for (var dx = -2; dx <= 2; dx++) {
          var X = xx + dx, Y = yy + dy;
          if (X >= 0 && X < w && Y >= 0 && Y < h) { var L = label[Y * w + X]; if (L && sizes[L] >= maxSize * 0.15) { near = true; break; } }
        }
        if (!near) d[i * 4 + 3] = 0;
      }
    }
    x.putImageData(id, 0, 0);
    return c;
  }

  // Залишаємо тільки круг навколо обличчя: плечі й шия, що потрапили в кадр, зникають.
  function circleMask(src) {
    var w = src.width, h = src.height, c = document.createElement('canvas'); c.width = w; c.height = h;
    var x = c.getContext('2d'); x.drawImage(src, 0, 0);
    var r = Math.min(w, h) / 2;
    x.globalCompositeOperation = 'destination-in';
    var g = x.createRadialGradient(w / 2, h / 2, r - 8, w / 2, h / 2, r - 1);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    return c;
  }

  // «Наклейка»: біла кайма + темний контур, щоб обличчя виглядало як мультяшна наліпка.
  function stickerize(src) {
    var out = document.createElement('canvas'); out.width = N; out.height = N;
    var x = out.getContext('2d'), inner = Math.round(N * 0.9), pad = (N - inner) / 2;
    var sil = document.createElement('canvas'); sil.width = inner; sil.height = inner;
    var sx = sil.getContext('2d'); sx.drawImage(src, 0, 0, inner, inner);
    sx.globalCompositeOperation = 'source-in'; sx.fillStyle = '#ffffff'; sx.fillRect(0, 0, inner, inner);
    var dark = document.createElement('canvas'); dark.width = inner; dark.height = inner;
    var dx = dark.getContext('2d'); dx.drawImage(src, 0, 0, inner, inner);
    dx.globalCompositeOperation = 'source-in'; dx.fillStyle = '#1b2436'; dx.fillRect(0, 0, inner, inner);
    var a, ring;
    ring = N * 0.034; for (a = 0; a < 6.283; a += 0.35) x.drawImage(dark, pad + Math.cos(a) * ring, pad + Math.sin(a) * ring);
    ring = N * 0.02; for (a = 0; a < 6.283; a += 0.35) x.drawImage(sil, pad + Math.cos(a) * ring, pad + Math.sin(a) * ring);
    x.drawImage(src, pad, pad, inner, inner);
    return out;
  }

  /** raw — квадратне фото, яке користувач обвів колом. Повертає готове обличчя-наклейку. */
  function makeFace(raw, cfg, say) {
    var fallbackUsed = false;
    return toJpegBlob(raw).then(function (blob) {
      var p;
      if (cfg.remote) {
        say('✨ Чарівна гумка стирає фон…', true);
        p = removeViaServer(cfg, blob).then(pngToCanvas).catch(function () { say('Запасний режим: вирізаю на пристрої…', false); return localCut(raw); });
      } else {
        say('Вирізаю фон на пристрої…', true);
        p = localCut(raw);
      }
      return p.then(function (c) { return cleanIslands(circleMask(c)); }, function () {
        fallbackUsed = true;
        say('Не вдалося прибрати фон — залишаю кругле фото.', false);
        return circleMask(raw);
      });
    }).then(function (c) { var s = stickerize(c); s.fallback = fallbackUsed; return s; });
  }

  root.DrawRunCut = { loadImage: loadImage, scaled: scaled, makeFace: makeFace, stickerize: stickerize, circleMask: circleMask, SIZE: N };
})(window);
