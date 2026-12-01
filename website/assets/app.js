/* ============================================================
   MiviPlayer 站点交互
   ============================================================ */
(function () {
  'use strict';

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- 首屏：标题逐字拆分 ---------- */
  function splitTitle() {
    var title = document.querySelector('[data-split]');
    if (!title) return;
    var text = title.textContent.trim();
    title.textContent = '';
    var frag = document.createDocumentFragment();
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      var span = document.createElement('span');
      span.className = 'ch';
      span.textContent = ch;
      span.style.setProperty('--d', (0.9 + i * 0.055).toFixed(3) + 's');
      frag.appendChild(span);
    }
    title.appendChild(frag);
  }

  /* ---------- 进场：淡入 + 排版出现 ---------- */
  function playIntro() {
    document.body.classList.add('is-ready');
    // 数字滚动
    var counters = document.querySelectorAll('[data-count]');
    counters.forEach(function (el) {
      var target = parseInt(el.getAttribute('data-count'), 10);
      if (reduceMotion) { el.textContent = target; return; }
      var start = performance.now();
      var dur = 1100;
      var delay = 2200;
      function tick(now) {
        var t = Math.max(0, Math.min(1, (now - start - delay) / dur));
        var eased = 1 - Math.pow(1 - t, 3);
        el.textContent = Math.round(target * eased);
        if (t < 1) requestAnimationFrame(tick);
        else el.textContent = target;
      }
      requestAnimationFrame(tick);
    });
  }

  /* ---------- 滚动揭示 ---------- */
  function initReveal() {
    var items = document.querySelectorAll('[data-reveal]');
    if (reduceMotion || !('IntersectionObserver' in window)) {
      items.forEach(function (el) { el.classList.add('is-in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var d = entry.target.getAttribute('data-reveal-delay');
        entry.target.style.setProperty('--rd', d || 0);
        entry.target.classList.add('is-in');
        io.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });

    items.forEach(function (el) { io.observe(el); });
  }

  /* ---------- 导航状态 + 进度条 + 回到顶部 ---------- */
  function initScroll() {
    var nav = document.getElementById('nav');
    var bar = document.getElementById('progressBar');
    var toTop = document.getElementById('toTop');
    var hero = document.getElementById('hero');
    var lastY = window.scrollY;
    var ticking = false;

    function update() {
      var y = window.scrollY;
      var docH = document.documentElement.scrollHeight - window.innerHeight;
      var pct = docH > 0 ? (y / docH) * 100 : 0;
      if (bar) bar.style.width = pct.toFixed(2) + '%';

      if (nav) {
        var past = y > 40;
        nav.classList.toggle('is-solid', past);
        // 向下滚动时隐藏导航，向上滚动时显示
        if (y > 400 && y > lastY + 4) nav.classList.add('is-hidden');
        else if (y < lastY - 4 || y < 200) nav.classList.remove('is-hidden');
      }
      if (toTop) toTop.classList.toggle('is-visible', y > 700);
      lastY = y;
      ticking = false;
    }

    window.addEventListener('scroll', function () {
      if (!ticking) { requestAnimationFrame(update); ticking = true; }
    }, { passive: true });
    update();

    if (toTop) {
      toTop.addEventListener('click', function () {
        window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
      });
    }
  }

  /* ---------- 导航高亮 ---------- */
  function initActiveNav() {
    var links = Array.prototype.slice.call(document.querySelectorAll('.nav__links a'));
    var sections = links
      .map(function (a) { return document.querySelector(a.getAttribute('href')); })
      .filter(Boolean);
    if (!sections.length || !('IntersectionObserver' in window)) return;

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var id = '#' + entry.target.id;
        links.forEach(function (a) {
          a.classList.toggle('is-active', a.getAttribute('href') === id);
        });
      });
    }, { rootMargin: '-45% 0px -50% 0px' });

    sections.forEach(function (s) { io.observe(s); });
  }

  /* ---------- 卡片指针光效 ---------- */
  function initPointer() {
    if (reduceMotion || !window.matchMedia('(hover: hover)').matches) return;
    document.querySelectorAll('.card').forEach(function (card) {
      card.addEventListener('pointermove', function (e) {
        var r = card.getBoundingClientRect();
        card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
        card.style.setProperty('--my', (e.clientY - r.top) + 'px');
      });
    });
  }

  /* ---------- 媒体位：从 manifest.json 读取，文件缺失自动降级 ---------- */
  function fileExists(url) {
    return fetch(url, { method: 'HEAD' })
      .then(function (r) { return r.ok; })
      .catch(function () { return false; });
  }

  /* 媒体缓存版本：换素材时递增此值即可让浏览器/CDN 取新文件，
     不必改动站点资源名（用户侧不会看到旧缓存） */
  var MV = '12';
  function mediaURL(name) {
    return 'assets/media/' + name + (name.indexOf('?') >= 0 ? '&' : '?') + 'v=' + MV;
  }

  var MANIFEST = mediaURL('manifest.json');

  function loadManifest() {
    return fetch(MANIFEST)
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  /* 视频无交互控件：进入视区自动播放，离开暂停。
     播放/暂停交给 film 上的控制器（双视频交叉淡化用） */
  function initFilmAutoplay() {
    var films = document.querySelectorAll('.film');
    if (!films.length || !('IntersectionObserver' in window)) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var ctl = entry.target._filmControl;
        if (!ctl) return;
        if (entry.isIntersecting) ctl.play();
        else ctl.pause();
      });
    }, { threshold: 0.35 });
    films.forEach(function (f) { io.observe(f); });
  }

  /* ============================================================
     视频：原文件零压缩直出，循环与淡入淡出全部在播放端完成
     双 <video> 交叉淡化（crossfade）：
       · A 正在播放；临近结尾时 B 从开头起播并逐渐淡入，A 淡出
       · 到剪辑终点时交换 A / B 角色，于是「结尾画面淡入到开头画面」
       · 全程不出现白色遮罩，两个视频都按此方式无缝循环
     manifest 里用 start / duration 指定要播放的片段，fade 指定交叉时长
     ============================================================ */
  function loadFilm(film, item) {
    var videos = Array.prototype.slice.call(film.querySelectorAll('.film__video'));
    var poster = film.querySelector('.film__poster');
    var lenEl  = film.querySelector('[data-len]');
    if (videos.length < 2) return;

    var start    = typeof item.start === 'number' ? item.start : 0;
    var duration = item.duration || 0;      // 0 = 播到文件结尾
    var fadeSec  = typeof item.fade === 'number' ? item.fade : 1.2;
    var src      = mediaURL(item.file);

    videos.forEach(function (v) {
      v.src = src;
      v.loop = false;                       // 由交叉逻辑接管循环
      v.preload = 'auto';                   // 提前加载，避免进入视区才下载
      v.addEventListener('error', function () { film.classList.remove('is-playing'); });
    });

    // 时长标签
    if (lenEl) {
      var secs = duration || 0;
      if (!secs && videos[0].duration) secs = videos[0].duration;
      if (secs) {
        var m = Math.floor(secs / 60), s = Math.round(secs % 60);
        lenEl.textContent = (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
      }
    }

    var A = videos[0], B = videos[1];
    var front = A, back = B;                // front 可见，back 待命
    var end = duration ? start + duration : 0;
    var xfade = false;                      // 是否处于交叉段
    var xStart = 0;                         // 交叉起点时刻（媒体时间）
    var metaReady = false;
    var wantPlay = false;                   // 视区内希望播放

    function setFront() {
      front.classList.add('is-on');
      back.classList.remove('is-on');
      front.style.opacity = '1';
      back.style.opacity = '0';
    }
    function play(v) {
      if (!v) return;
      var p = v.play();
      if (p && p.catch) p.catch(function () {});
    }

    videos[0].addEventListener('loadedmetadata', function () {
      metaReady = true;
      if (!end && videos[0].duration) end = videos[0].duration;
      if (start) { A.currentTime = start; B.currentTime = start; }
      if (poster) poster.style.opacity = '0';
      setFront();
      if (wantPlay) play(front);
    });

    /* 每帧推进交叉淡化；用媒体时间驱动，掉帧也不会错过切换点 */
    function tick() {
      if (!metaReady || !wantPlay) { requestAnimationFrame(tick); return; }

      var t = front.currentTime;
      var effEnd = end || front.duration || 0;
      if (!effEnd) { requestAnimationFrame(tick); return; }

      // 进入交叉段：让待命层从开头起播
      if (!xfade && effEnd - t <= fadeSec) {
        xfade = true;
        xStart = effEnd - fadeSec;
        back.currentTime = start;
        play(back);
      }

      if (xfade) {
        var k = (t - xStart) / fadeSec;     // 0 → 1
        if (k < 0) k = 0;
        if (k > 1) k = 1;
        front.style.opacity = String(1 - k);
        back.style.opacity  = String(k);

        if (k >= 1) {
          // 交换角色：待命层成为新的可见层
          front.pause();
          var tmp = front; front = back; back = tmp;
          xfade = false;
          setFront();                       // 重设两层不透明度，进入下一周期
        }
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);

    // 暴露给视区控制器
    film._filmControl = {
      play: function () {
        wantPlay = true;
        if (metaReady) play(front);
      },
      pause: function () {
        wantPlay = false;
        videos.forEach(function (v) { v.pause(); });
      }
    };

    // 若脚本就绪时影片已在视区内，立即起播
    var rect = film.getBoundingClientRect();
    if (rect.top < window.innerHeight && rect.bottom > 0) {
      wantPlay = true;
      if (metaReady) play(front);
    }
  }

  function initMediaSlots() {
    var films = Array.prototype.slice.call(document.querySelectorAll('.film'));
    var figures = Array.prototype.slice.call(document.querySelectorAll('[data-effect]'));

    loadManifest().then(function (mf) {
      // 双视频
      films.forEach(function (film) {
        var key = film.querySelector('video').getAttribute('data-key');
        var item = mf && mf[key];
        if (!item) return;
        if (typeof item === 'string') item = { file: item };
        // 封面图（若 manifest 指定）
        var posterName = mf && (key + 'Poster');
        var poster = film.querySelector('.film__poster');
        if (poster && mf && mf[posterName]) {
          poster.src = mediaURL(mf[posterName]);
        }
        fileExists(mediaURL(item.file)).then(function (ok) {
          if (ok) loadFilm(film, item);
        });
      });

      // 效果图（按 data-effect 序号对应 manifest.effects）
      figures.forEach(function (fig) {
        var i = parseInt(fig.getAttribute('data-effect'), 10);
        var item = mf && mf.effects && mf.effects[i];
        var img = fig.querySelector('img');
        if (!item || !img) return;
        fileExists(mediaURL(item.file)).then(function (ok) {
          if (!ok) return;
          img.src = mediaURL(item.file);
          var t = item.title, d = item.desc;
          if (t) fig.querySelector('h4').textContent = t;
          if (d) fig.querySelector('p').textContent = d;
        });
      });
    });

    initFilmAutoplay();
  }

  /* ---------- 平滑滚动（带导航偏移） ---------- */
  function initSmoothScroll() {
    document.addEventListener('click', function (e) {
      var a = e.target.closest('a[href^="#"]');
      if (!a) return;
      var id = a.getAttribute('href');
      if (!id || id === '#') return;
      var target = document.querySelector(id);
      if (!target) return;
      e.preventDefault();
      var top = target.getBoundingClientRect().top + window.scrollY - 80;
      window.scrollTo({ top: top, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }

  /* ---------- 启动 ---------- */
  function boot() {
    splitTitle();
    initReveal();
    initScroll();
    initActiveNav();
    initPointer();
    initMediaSlots();
    initSmoothScroll();
    playIntro();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
