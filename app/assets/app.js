(function () {
  'use strict';

  var TOKEN_KEY = 'mers_token';
  var STATUS = {
    active: { label: 'فعال', tone: 'ok' },
    end_of_time: { label: 'منقضی', tone: 'bad' },
    end_of_volume: { label: 'پایان حجم', tone: 'warn' },
    sendedwarn: { label: 'هشدار', tone: 'warn' },
    send_on_hold: { label: 'در انتظار', tone: 'info' },
    on_hold: { label: 'متصل نشده', tone: 'warn' },
    disabled: { label: 'غیرفعال', tone: 'muted' },
    Unknown: { label: 'نامشخص', tone: 'muted' },
    Unsuccessful: { label: 'نامشخص', tone: 'muted' }
  };
  var ROOTS = ['home', 'services', 'shop', 'account'];

  var state = { me: null, info: null, invoices: [], meta: null, config: null };
  var initData = '';
  var content = null;
  var toastTimer = null;
  var servicesState = null;
  var shop = null;
  var wallet = null;
  var testFlow = null;
  var serviceConfigPages = [];
  var support = null;
  var supportTimer = null;
  var supportUnreadTimer = null;
  var supportBadgeCount = 0;
  var supportMediaCache = {};
  var supportReturnFocus = null;
  var supportKeyHandler = null;
  var supportHelpCache = null;
  var supportLightboxTrigger = null;
  var SUPPORT_TOPICS = [
    { id: 'connection', label: 'مشکل در اتصال', text: 'سلام، در اتصال به سرویس خود مشکل دارم. لطفاً بررسی کنید.', dept: ['فنی', 'پشتیبانی'] },
    { id: 'speed', label: 'کندی سرعت', text: 'سلام، سرعت سرویس من اخیراً کاهش پیدا کرده است. لطفاً بررسی کنید.', dept: ['فنی', 'پشتیبانی'] },
    { id: 'traffic', label: 'حجم و ترافیک', text: 'سلام، درباره مصرف ترافیک سرویس خود سؤال دارم.', dept: ['فنی', 'پشتیبانی'] },
    { id: 'payment', label: 'مشکل پرداخت', text: 'سلام، در پرداخت یا واریز مشکل دارم. لطفاً راهنمایی کنید.', dept: ['مالی', 'پرداخت'] },
    { id: 'renew', label: 'تمدید سرویس', text: 'سلام، برای تمدید سرویس خود راهنمایی لازم دارم.', dept: ['فروش', 'مالی', 'پشتیبانی'] }
  ];
  var extendFlow = null;
  var volumeFlow = null;
  var helpData = null;
  var helpCategory = '';
  var orderWatch = null;
  var orderTimer = null;
  var ORDER_KEY = 'mersPendingOrder';
  var qrLibPromise = null;

  var nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

  function qs(selector, root) {
    return (root || document).querySelector(selector);
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function fmt(value) {
    var number = Number(value);
    return Number.isFinite(number) ? nf.format(number) : esc(value);
  }

  function toman(value) {
    return fmt(value) + ' <small>تومان</small>';
  }

  function formatDate(value) {
    return esc(toLatinDigits(value));
  }

  function validCustomUsername(value) {
    var name = String(value || '').trim();
    return /^[a-z][a-z\d_]{2,32}$/i.test(name) && name.charAt(name.length - 1) !== '_';
  }

  function chip(status) {
    var info = STATUS[status] || { label: status || 'نامشخص', tone: 'muted' };
    return '<span class="chip ' + info.tone + '">' + esc(info.label) + '</span>';
  }

  function tg() {
    return window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
  }

  function currentTheme() {
    var attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'light' || attr === 'dark') return attr;
    try {
      var saved = localStorage.getItem('theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch (error) {}
    var app = tg();
    if (app && (app.colorScheme === 'light' || app.colorScheme === 'dark')) return app.colorScheme;
    return 'dark';
  }

  function applyTheme(theme, persist) {
    var mode = theme === 'light' ? 'light' : 'dark';
    var color = mode === 'light' ? '#f3f7ff' : '#050b17';
    document.documentElement.setAttribute('data-theme', mode);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', color);
    var btn = qs('#theme-toggle');
    if (btn) btn.setAttribute('aria-pressed', mode === 'light' ? 'true' : 'false');
    var app = tg();
    if (app) {
      try {
        app.setHeaderColor(color);
        app.setBackgroundColor(color);
      } catch (error) {}
    }
    if (persist) {
      try { localStorage.setItem('theme', mode); } catch (error) {}
    }
  }

  function haptic(type) {
    try {
      var h = tg() && tg().HapticFeedback;
      if (!h) return;
      if (type === 'success' || type === 'error') h.notificationOccurred(type);
      else h.impactOccurred(type || 'light');
    } catch (error) {}
  }

  function openLink(url) {
    if (!url) return;
    try {
      if (tg() && tg().openLink) tg().openLink(url);
      else window.open(url, '_blank', 'noopener');
    } catch (error) {
      window.location.href = url;
    }
  }

  function copyText(text) {
    if (!text) return Promise.resolve(false);
    var fallback = function () { return Promise.resolve(legacyCopy(text)); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return Promise.race([
        navigator.clipboard.writeText(text).then(function () { return true; }, fallback),
        new Promise(function (resolve) {
          window.setTimeout(function () { resolve(legacyCopy(text)); }, 700);
        })
      ]);
    }
    return fallback();
  }

  function legacyCopy(text) {
    try {
      var area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.top = '0';
      area.style.left = '0';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.focus();
      area.select();
      area.setSelectionRange(0, text.length);
      var ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch (error) {
      return false;
    }
  }

  function toast(message) {
    var node = qs('.toast');
    if (!node) {
      node = document.createElement('div');
      node.className = 'toast';
      document.body.appendChild(node);
    }
    node.textContent = message;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { node.remove(); }, 1900);
  }

  function token() {
    return sessionStorage.getItem(TOKEN_KEY) || '';
  }

  async function parse(response) {
    var data = null;
    try {
      data = await response.json();
    } catch (error) {}
    if (!response.ok || !data || data.status === false) {
      var problem = new Error((data && data.msg) || 'خطا در ارتباط با سرور');
      problem.status = response.status;
      throw problem;
    }
    return data;
  }

  async function verify(data) {
    var response = await fetch('/api/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData: data })
    });
    var payload = await parse(response);
    sessionStorage.setItem(TOKEN_KEY, payload.token);
    return payload;
  }

  async function refreshSession() {
    if (initData) await verify(initData);
  }

  async function apiGet(action, params, retry) {
    var query = new URLSearchParams({ actions: action });
    Object.keys(params || {}).forEach(function (key) {
      var value = params[key];
      if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
    });
    var response = await fetch('/api/miniapp?' + query.toString(), {
      headers: { Authorization: 'Bearer ' + token() }
    });
    try {
      return await parse(response);
    } catch (error) {
      if (retry !== false && error.status === 401) {
        await refreshSession();
        return apiGet(action, params, false);
      }
      throw error;
    }
  }

  async function apiPost(action, body, retry) {
    var response = await fetch('/api/miniapp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() },
      body: JSON.stringify(Object.assign({ actions: action }, body || {}))
    });
    try {
      return await parse(response);
    } catch (error) {
      if (retry !== false && error.status === 401) {
        await refreshSession();
        return apiPost(action, body, false);
      }
      throw error;
    }
  }

  function go(path) {
    haptic('light');
    window.location.hash = path;
  }

  function parseRoute() {
    var parts = (window.location.hash || '').replace(/^#/, '').split('/').filter(Boolean);
    if (!parts.length) return { name: 'home' };
    if (parts[0] === 'service' && parts[1]) return { name: 'service', username: decodeURIComponent(parts[1]) };
    if (parts[0] === 'help' && parts[1]) return { name: 'help', id: decodeURIComponent(parts[1]) };
    if (parts[0] === 'help') return { name: 'help' };
    if (ROOTS.indexOf(parts[0]) !== -1) return { name: parts[0] };
    return { name: 'home' };
  }

  function spinner(label) {
    return '<div class="center-box"><span class="spinner"></span><p class="mut">' + esc(label || 'در حال بارگذاری…') + '</p></div>';
  }

  function errorBox(message) {
    return '<div class="center-box"><div class="error-ic">×</div><b>تایید ناموفق</b><p class="mut">' +
      esc(message) + '</p><button class="btn primary" data-reload>تلاش مجدد</button></div>';
  }

  function emptyBox(title, sub, extra) {
    return '<div class="empty"><div class="empty-ic">' + icon('spark') + '</div><b>' + esc(title) + '</b>' +
      (sub ? '<p class="mut">' + esc(sub) + '</p>' : '') + (extra || '') + '</div>';
  }

  function sectionTitle(title, sub, action) {
    return '<div class="section-title"><div><h2>' + esc(title) + '</h2>' +
      (sub ? '<p class="mut">' + esc(sub) + '</p>' : '') + '</div>' + (action || '') + '</div>';
  }

  /* ---------- Icons (inline SVG keeps the look identical on every device) ---------- */

  var ICONS = {
    cart: '<path d="M4 6h2l1.5 9.5a2 2 0 0 0 2 1.7h6.8a2 2 0 0 0 2-1.6L20 9H7"/><circle cx="9" cy="20" r="1"/><circle cx="17" cy="20" r="1"/>',
    layers: '<path d="M12 3 3 7.5 12 12l9-4.5z"/><path d="M3 12l9 4.5 9-4.5"/><path d="M3 16.5 12 21l9-4.5"/>',
    gift: '<path d="M20 12v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-8"/><path d="M2 8h20v4H2z"/><path d="M12 21V8"/><path d="M12 8S10.5 3 8 4.5 9.5 8 12 8s4.5-2 2-3.5S12 8 12 8z"/>',
    wallet: '<path d="M3 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v1"/><path d="M3 8v9a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2H5"/><path d="M17 13h.01"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    rocket: '<path d="M12 3c2.8 2 4.4 5.3 4.4 8.8L12 16.5l-4.4-4.7C7.6 8.3 9.2 5 12 3z"/><path d="M12 3v13.5"/><path d="M7.6 11.8 5 14.6V19l2.9-1.6"/><path d="M16.4 11.8 19 14.6V19l-2.9-1.6"/>',
    bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"/>',
    play: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5l6 3.5-6 3.5z"/>',
    file: '<path d="M14 3v5h5"/><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/>',
    image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="M21 16l-5-5-9 8"/>',
    download: '<path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M4 20h16"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.5 2.6 3.8 5.7 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3z"/>',
    check: '<path d="M4 12.5 9 17.5 20 6.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>'
  };

  function icon(name) {
    var body = ICONS[name];
    return body ? '<svg viewBox="0 0 24 24" aria-hidden="true">' + body + '</svg>' : '';
  }

  function prefersReducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (error) {
      return false;
    }
  }

  // Counts a number up so balance changes feel alive instead of jumping.
  function countUp(el, value) {
    if (!el) return;
    var to = Number(value);
    if (!Number.isFinite(to)) {
      el.textContent = fmt(value);
      return;
    }
    if (prefersReducedMotion() || !window.requestAnimationFrame) {
      el.textContent = fmt(to);
      return;
    }
    var started = 0, duration = 600;
    el.textContent = fmt(0);
    function step(ts) {
      if (!started) started = ts;
      var progress = Math.min((ts - started) / duration, 1);
      var eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = fmt(Math.round(to * eased));
      if (progress < 1) window.requestAnimationFrame(step);
    }
    window.requestAnimationFrame(step);
  }

  function skeletonList(count) {
    var rows = '', total = count || 4;
    for (var i = 0; i < total; i++) {
      rows += '<div class="sk-card"><span class="sk-dot"></span>' +
        '<span class="sk-lines"><i class="sk-line"></i><i class="sk-line short"></i></span></div>';
    }
    return '<div class="sk-list" aria-hidden="true">' + rows + '</div>';
  }

  function trafficAmount(bytes) {
    var n = Number(bytes) || 0;
    if (n >= 1073741824) return fmt(Math.round((n / 1073741824) * 100) / 100) + ' گیگ';
    return fmt(Math.round(n / 1048576)) + ' مگ';
  }

  function trafficBar(item) {
    var total = Number(item && item.data_limit) || 0;
    var used = Number(item && item.used_traffic) || 0;
    if (total <= 0) return '';
    var percent = Math.max(0, Math.min(100, (used / total) * 100));
    var tone = percent >= 90 ? ' bad' : (percent >= 70 ? ' warn' : '');
    return '<div class="usage-row">' +
      '<span class="row-bar' + tone + '" role="img" aria-label="مصرف ' +
        fmt(Math.round(percent)) + ' درصد"><i style="width:' + percent.toFixed(1) + '%"></i></span>' +
      '<span class="usage-text">' + trafficAmount(used) + ' از ' + trafficAmount(total) + '</span>' +
    '</div>';
  }

  function daysBadge(item) {
    var days = item ? item.days_left : null;
    if (days === null || days === undefined || !Number.isFinite(Number(days))) return '';
    var value = Number(days);
    var tone = value <= 3 ? 'bad' : (value <= 7 ? 'warn' : 'ok');
    var label = value <= 0 ? 'منقضی' : fmt(value) + ' روز';
    return '<span class="days-badge ' + tone + '">' + label + '</span>';
  }

  function serviceCard(item, withRenew) {
    var needsRenew = item.status === 'sendedwarn' || item.status === 'end_of_volume' || item.status === 'end_of_time' ||
      (item.days_left !== null && item.days_left !== undefined && Number(item.days_left) <= 3);
    return '<div class="card service-row" data-nav="service/' + encodeURIComponent(item.username) + '">' +
      '<div class="service-head">' +
        '<div class="service-main"><b><bdi dir="ltr">' + esc(item.username) + '</bdi></b>' +
          '<span class="mut">' + esc(item.note || 'بدون یادداشت') + '</span></div>' +
        '<div class="service-badges">' + chip(item.status) + daysBadge(item) + '</div>' +
      '</div>' +
      trafficBar(item) +
      '<div class="service-foot">' +
        '<small class="mut">تا <bdi>' + formatDate(item.expire) + '</bdi></small>' +
        (withRenew ? '<button type="button" class="btn renew-mini ' + (needsRenew ? 'primary' : 'ghost') + '" data-renew="' + esc(item.username) + '">تمدید</button>' : '') +
      '</div>' +
    '</div>';
  }

  function shell() {
    var app = qs('#app');
    app.innerHTML =
      '<div class="app">' +
        '<div class="orbs" aria-hidden="true"><span class="orb o1"></span><span class="orb o2"></span></div>' +
        '<header class="app-header">' +
          '<a class="brand" href="#/">' +
            '<svg viewBox="0 0 64 64" class="logo-mark" aria-hidden="true">' +
              '<defs><linearGradient id="logo-gradient" x1="0" y1="0" x2="1" y2="1">' +
                '<stop offset="0" stop-color="#6cc4ff"></stop><stop offset="1" stop-color="#1565d8"></stop>' +
              '</linearGradient></defs>' +
              '<circle cx="32" cy="32" r="22" fill="none" stroke="url(#logo-gradient)" stroke-width="1.8"></circle>' +
              '<ellipse cx="32" cy="32" rx="29" ry="10" transform="rotate(-24 32 32)" fill="none" stroke="url(#logo-gradient)" stroke-width="1.3" opacity=".8"></ellipse>' +
              '<path d="M21 42V23l11 13 11-13v19" fill="none" stroke="url(#logo-gradient)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"></path>' +
              '<circle cx="55" cy="22" r="2.4" fill="#6cc4ff"></circle>' +
            '</svg>' +
            '<span class="brand-text"><span class="brand-name">Mers<span class="brand-accent">Connect</span></span><span class="brand-tag" aria-hidden="true">CONNECT ANYWHERE</span></span>' +
          '</a>' +
          '<div class="header-side">' +
            '<div class="balance-pill" id="balance-pill"></div>' +
            '<button type="button" class="theme-toggle" id="theme-toggle" aria-label="تغییر حالت روشن و تیره" title="حالت روشن / تیره" aria-pressed="false">' +
              '<svg class="sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>' +
              '<svg class="moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>' +
            '</button>' +
          '</div>' +
        '</header>' +
        '<main class="wrap" id="content"></main>' +
        '<nav class="bottom-nav" aria-label="ناوبری اصلی">' +
          navItem('home', 'خانه', 'M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z') +
          navItem('shop', 'خرید', 'M4 6h2l1.5 9.5a2 2 0 0 0 2 1.7h6.8a2 2 0 0 0 2-1.6L20 9H7M9 21a1 1 0 1 0 0-2 1 1 0 0 0 0 2m8 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2') +
          navItem('services', 'سرویس‌ها', 'M4 5h16v5H4zM4 14h7v5H4zM14 14h6v5h-6z') +
          '<button type="button" class="nav-item" data-support="1" data-key="support" id="support-nav" aria-label="پشتیبانی">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13a8 8 0 0 1 16 0M5 14v3a2 2 0 0 0 2 2h1v-7H6a1 1 0 0 0-1 1zM19 14v3a2 2 0 0 1-2 2h-1v-7h2a1 1 0 0 1 1 1z"></path></svg>' +
            '<span>پشتیبانی</span><span class="nav-badge" id="support-badge" hidden></span></button>' +
          navItem('account', 'حساب', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8m-8 9a8 8 0 0 1 16 0') +
        '</nav>' +
      '</div>';
    content = qs('#content');
    updateBalancePill();
    bindHeaderScroll();
  }

  function navItem(key, label, path) {
    return '<button type="button" class="nav-item" data-nav="' + key + '" data-key="' + key + '">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"></path></svg>' +
      '<span>' + label + '</span></button>';
  }

  function updateBalancePill() {
    var pill = qs('#balance-pill');
    if (!pill) return;
    if (!state.info) {
      pill.innerHTML = '';
      pill.removeAttribute('aria-label');
      return;
    }
    var balance = state.info.balance || 0;
    pill.innerHTML = '<span class="balance-ic" aria-hidden="true">' + icon('wallet') + '</span>' +
      '<small class="balance-label">موجودی</small>' +
      '<b><span id="pill-balance">0</span></b>' +
      '<span class="balance-unit">تومان</span>';
    pill.setAttribute('aria-label', 'موجودی ' + fmt(balance) + ' تومان');
    countUp(qs('#pill-balance'), balance);
  }

  var headerScrollBound = false;

  function syncHeader() {
    var header = qs('.app-header');
    if (!header) return;
    header.classList.toggle('scrolled', (window.scrollY || window.pageYOffset || 0) > 6);
  }

  function bindHeaderScroll() {
    if (!headerScrollBound) {
      headerScrollBound = true;
      window.addEventListener('scroll', syncHeader, { passive: true });
    }
    syncHeader();
  }

  function highlightNav(route) {
    var current = route.name === 'service' ? 'services' : route.name;
    document.querySelectorAll('.nav-item').forEach(function (item) {
      item.classList.toggle('on', item.getAttribute('data-key') === current);
    });
  }

  async function loadCore() {
    var results = await Promise.all([
      apiGet('user_info'),
      apiGet('invoices', { page: 1, limit: 10 }),
      apiGet('app_config').catch(function () { return null; })
    ]);
    state.info = results[0].obj || null;
    state.invoices = Array.isArray(results[1].obj) ? results[1].obj : [];
    state.meta = results[1].meta || null;
    state.config = results[2] ? results[2].obj || null : null;
    updateBalancePill();
  }

  function shopEnabled() {
    return !state.config || state.config.shop_enabled !== false;
  }

  function supportEnabled() {
    return !state.config || state.config.support_enabled !== false;
  }

  function setSupportBadge(count) {
    supportBadgeCount = Math.max(0, Number(count) || 0);
    var badge = qs('#support-badge');
    if (badge) {
      if (!supportBadgeCount) {
        badge.hidden = true;
        badge.textContent = '';
      } else {
        badge.hidden = false;
        badge.textContent = supportBadgeCount > 9 ? '+9' : String(supportBadgeCount);
      }
    }
    var btn = qs('#support-nav');
    if (btn) {
      btn.setAttribute('aria-label', supportBadgeCount ? 'پشتیبانی — ' + supportBadgeCount + ' پاسخ جدید' : 'پشتیبانی');
    }
  }

  function syncSupportNav() {
    if (supportEnabled()) return true;
    var btn = qs('#support-nav');
    if (btn) btn.remove();
    document.querySelectorAll('[data-support-service]').forEach(function (el) { el.remove(); });
    document.querySelectorAll('.detail-actions-more').forEach(function (row) { if (!row.children.length) row.remove(); });
    setSupportBadge(0);
    if (support) closeSupportSheet();
    return false;
  }

  async function refreshSupportUnread() {
    if (!supportEnabled() || !initData) {
      setSupportBadge(0);
      return;
    }
    try {
      var res = await apiGet('support_unread');
      var obj = res.obj || {};
      if (obj.support_enabled === false) {
        state.config = Object.assign({}, state.config || {}, { support_enabled: false });
        syncSupportNav();
        return;
      }
      setSupportBadge(obj.unread);
    } catch (error) {}
  }

  function startSupportUnreadPolling() {
    clearInterval(supportUnreadTimer);
    supportUnreadTimer = window.setInterval(function () {
      if (document.visibilityState === 'visible') refreshSupportUnread();
    }, 30000);
  }

  function syncFeatureNavigation() {
    if (!shopEnabled()) {
      var shopButton = document.querySelector('.nav-item[data-key="shop"]');
      if (shopButton) shopButton.remove();
    }
    syncSupportNav();
  }

  async function refreshData() {
    try {
      var results = await Promise.all([
        apiGet('user_info'),
        apiGet('invoices', { page: 1, limit: 10 })
      ]);
      state.info = results[0].obj || null;
      state.invoices = Array.isArray(results[1].obj) ? results[1].obj : [];
      state.meta = results[1].meta || null;
      updateBalancePill();
    } catch (error) {}
  }

  function renderFatal(message) {
    var app = qs('#app');
    app.innerHTML = '<div class="app"><main class="wrap" style="padding-top:60px">' + errorBox(message) + '</main></div>';
    var retry = qs('[data-reload]');
    if (retry) retry.addEventListener('click', function () { window.location.reload(); });
  }

  function renderRoute() {
    var route = parseRoute();
    if (route.name === 'shop' && !shopEnabled()) {
      if (window.location.hash !== '#/') window.location.hash = '#/';
      route = { name: 'home' };
    }
    highlightNav(route);
    window.scrollTo(0, 0);
    closeSheet();
    var back = tg() && tg().BackButton;
    if (back) {
      if (ROOTS.indexOf(route.name) !== -1) back.hide();
      else back.show();
    }
    if (route.name === 'services') renderServices();
    else if (route.name === 'service') renderServiceDetail(route.username);
    else if (route.name === 'help') {
      if (route.id) renderHelpDetail(route.id);
      else renderHelp();
    }
    else if (route.name === 'shop') renderShop();
    else if (route.name === 'account') renderAccount();
    else renderHome();
  }

  /* ---------- Home ---------- */

  function renderHome() {
    var info = state.info || {};
    var me = state.me || {};
    var canShop = shopEnabled();
    var firstName = me.first_name || me.username || 'دوست عزیز';
    var activeCount = state.invoices.filter(function (item) { return item.status === 'active'; }).length;
    var preview = state.invoices.slice(0, 3);

    var listHtml = preview.length
      ? preview.map(function (item) { return serviceCard(item, false); }).join('')
      : emptyBox('هنوز سرویسی ندارید', canShop ? 'اولین سرویس خود را از فروشگاه تهیه کنید.' : 'در حال حاضر سرویسی برای نمایش ندارید.',
          canShop ? '<button class="btn primary" data-nav="shop">شروع خرید</button>' : '');

    content.innerHTML =
      '<div class="page">' +
        '<section class="hero">' +
          '<h1>سلام ' + esc(firstName) + '</h1>' +
          '<p class="hero-note">اتصال سریع، امن و بدون قطعی از داخل تلگرام</p>' +
        '</section>' +
        (canShop ? '<button type="button" class="trial-cta" data-nav="shop">' +
          '<span class="trial-ic">' + icon('rocket') + '</span>' +
          '<span class="trial-text"><b>خرید سرویس جدید</b><small>پلن‌های متنوع با تحویل فوری</small></span>' +
          '<span class="trial-arrow">←</span>' +
        '</button>' : '') +
        '<button type="button" class="card balance-card" data-wallet="1">' +
          '<span class="balance-top">' +
            '<span class="balance-amount"><span class="mut">موجودی کیف پول</span>' +
              '<b class="balance-value"><span id="home-balance">0</span> <small>تومان</small></b></span>' +
            '<span class="balance-charge">' + icon('plus') + 'شارژ</span>' +
          '</span>' +
          '<span class="balance-chips">' +
            '<span class="stat-chip"><b>' + fmt(info.count_order || 0) + '</b><small>سرویس</small></span>' +
            '<span class="stat-chip"><b>' + fmt(activeCount) + '</b><small>فعال</small></span>' +
          '</span>' +
        '</button>' +
        (info.test_enabled !== false
          ? '<button type="button" class="trial-strip" data-test="1">' +
            '<span class="trial-strip-ic">' + icon('bolt') + '</span>' +
            '<span class="trial-strip-text"><b>اکانت تست رایگان</b><small>قبل از خرید، کیفیت سرویس را امتحان کنید</small></span>' +
            '<span class="trial-strip-btn">دریافت</span>' +
          '</button>'
          : '') +
        '<div class="quick-grid">' +
          '<button type="button" class="quick" data-nav="services"><span class="quick-ic">' + icon('layers') + '</span><b>سرویس‌های من</b></button>' +
          '<button type="button" class="quick" data-invite="1"><span class="quick-ic">' + icon('gift') + '</span><b>کد دعوت</b></button>' +
          '<button type="button" class="quick" data-wallet="1"><span class="quick-ic">' + icon('wallet') + '</span><b>شارژ کیف پول</b></button>' +
          (info.help_enabled !== false ? '<button type="button" class="quick" data-nav="help"><span class="quick-ic">' + icon('book') + '</span><b>آموزش</b></button>' : '') +
        '</div>' +
        sectionTitle('سرویس‌های من', 'آخرین سرویس‌های شما', '<button type="button" class="link" data-nav="services">همه</button>') +
        '<div class="list">' + listHtml + '</div>' +
      '</div>';

    countUp(qs('#home-balance'), info.balance || 0);
  }

  /* ---------- Services ---------- */

  function renderServices() {
    servicesState = { page: 1, q: '', loading: true, items: [], meta: null, error: '', timer: null };
    content.innerHTML =
      '<div class="page">' +
        sectionTitle('سرویس‌های من', 'مدیریت و مشاهده وضعیت سرویس‌ها') +
        '<div class="search-box"><span class="search-ic">' + icon('search') + '</span><input id="svc-q" placeholder="جستجوی نام کاربری سرویس" inputmode="search" autocomplete="off"></div>' +
        '<div id="svc-list"></div>' +
        '<div id="svc-pager"></div>' +
      '</div>';
    var input = qs('#svc-q');
    input.addEventListener('input', function () {
      clearTimeout(servicesState.timer);
      servicesState.timer = window.setTimeout(function () {
        servicesState.q = input.value.trim();
        servicesState.page = 1;
        loadServices();
      }, 400);
    });
    loadServices();
  }

  async function loadServices() {
    var list = qs('#svc-list');
    var pager = qs('#svc-pager');
    if (!list) return;
    list.innerHTML = skeletonList(4);
    pager.innerHTML = '';
    try {
      var res = await apiGet('invoices', { page: servicesState.page, limit: 10, q: servicesState.q });
      servicesState.items = Array.isArray(res.obj) ? res.obj : [];
      servicesState.meta = res.meta || null;
      servicesState.error = '';
    } catch (error) {
      servicesState.items = [];
      servicesState.error = error.message;
    }
    paintServices();
  }

  function paintServices() {
    var list = qs('#svc-list');
    var pager = qs('#svc-pager');
    if (!list) return;

    if (servicesState.error) {
      list.innerHTML = errorBox(servicesState.error);
      var retry = qs('[data-reload]', list);
      if (retry) retry.addEventListener('click', loadServices);
      pager.innerHTML = '';
      return;
    }

    if (!servicesState.items.length) {
      list.innerHTML = emptyBox('سرویسی پیدا نشد', 'با تغییر عبارت جستجو دوباره تلاش کنید.');
      pager.innerHTML = '';
      return;
    }

    list.innerHTML = '<div class="list">' + servicesState.items.map(function (item) {
      return serviceCard(item, true);
    }).join('') + '</div>';

    var totalPages = (servicesState.meta && servicesState.meta.totalPages) || 1;
    if (totalPages > 1) {
      pager.innerHTML = '<div class="pager">' +
        '<button type="button" id="pg-prev"' + (servicesState.page <= 1 ? ' disabled' : '') + '>قبلی</button>' +
        '<span class="mut">' + fmt(servicesState.page) + ' از ' + fmt(totalPages) + '</span>' +
        '<button type="button" id="pg-next"' + (servicesState.page >= totalPages ? ' disabled' : '') + '>بعدی</button>' +
      '</div>';
      qs('#pg-prev').addEventListener('click', function () {
        servicesState.page -= 1;
        loadServices();
      });
      qs('#pg-next').addEventListener('click', function () {
        servicesState.page += 1;
        loadServices();
      });
    } else {
      pager.innerHTML = '';
    }
  }

  /* ---------- Service detail ---------- */

  function firstLink(outputs) {
    var found = (outputs || []).filter(function (entry) { return entry.type === 'link'; })[0];
    if (!found) return '';
    return Array.isArray(found.value) ? String(found.value[0] || '') : String(found.value || '');
  }

  function outputText(item) {
    return Array.isArray(item.value) ? item.value.join('\n') : String(item.value == null ? '' : item.value);
  }

  function splitCountryName(name) {
    var raw = String(name || '').trim();
    var flagMatch = /^([\u{1F1E6}-\u{1F1FF}]{2})\s*/u.exec(raw);
    if (flagMatch) return { flag: flagMatch[1], label: raw.slice(flagMatch[0].length).trim() || raw };
    var match = /^([A-Za-z]{2})(?:[\s\-–—:]+|$)/.exec(raw);
    if (!match) return { flag: '', label: raw };
    var code = match[1].toUpperCase();
    return {
      flag: String.fromCodePoint(0x1F1E6 + code.charCodeAt(0) - 65, 0x1F1E6 + code.charCodeAt(1) - 65),
      label: raw.slice(match[0].length).trim() || raw
    };
  }

  async function renderServiceDetail(username) {
    content.innerHTML = '<div class="page">' + spinner() + '</div>';
    var data;
    try {
      var res = await apiGet('service', { username: username });
      data = res.obj;
    } catch (error) {
      content.innerHTML = '<div class="page">' + errorBox(error.message) +
        '<button class="btn ghost" data-nav="services">بازگشت به لیست</button></div>';
      qs('[data-reload]').addEventListener('click', function () { renderServiceDetail(username); });
      return;
    }
    if (!data) {
      content.innerHTML = '<div class="page">' + emptyBox('سرویس پیدا نشد') + '</div>';
      return;
    }

    var total = Number(data.total_traffic_gb) || 0;
    var used = Number(data.used_traffic_gb) || 0;
    var remaining = Number(data.remaining_traffic_gb) || 0;
    var percent = total > 0 ? Math.min((used / total) * 100, 100) : 0;
    var pages = configListPages(data);
    var linkPage = null;
    var configPages = [];
    pages.forEach(function (page) {
      if (page.kind === 'link' && !linkPage) linkPage = page;
      else if (page.kind !== 'link') configPages.push(page);
    });
    serviceConfigPages = configPages;
    var hasConfigs = configPages.length > 0;
    var hasVolume = !!(data.extra_volume);
    var hasHelp = data.help_enabled !== false;
    var hasSupport = supportEnabled();
    var moreActions = (hasVolume
      ? '<button class="btn d-pill d-pill-volume" data-volume="' + esc(data.username) + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>خرید حجم</button>' : '') +
      (hasHelp ? '<button class="btn d-pill d-pill-help" data-nav="help"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>آموزش</button>' : '');
    if (moreActions && !(hasVolume && hasHelp)) {
      moreActions = moreActions.replace('class="btn d-pill', 'class="btn d-pill d-wide');
    }
    var supportStatus = (STATUS[data.status] && STATUS[data.status].label) || data.status || '';

    content.innerHTML = '<div class="page">' +
      '<div class="card detail-head"><div class="detail-top"><div><span class="mut">نام کاربری سرویس</span><b class="detail-username"><bdi dir="ltr">' +
        esc(data.username) + '</bdi></b></div>' + chip(data.status) + '</div>' +
        '<div class="detail-meta">' +
          '<span><small class="mut">پلن</small><b>' + esc(data.product_name || '—') + '</b></span>' +
          '<span><small class="mut">انقضا</small><b>' + formatDate(data.expiration_time || '—') + '</b></span>' +
          '<span><small class="mut">آخرین اتصال</small><b>' + formatDate(data.online_at || '—') + '</b></span>' +
        '</div>' +
        (linkPage ? '<div class="qr-box" id="link-qr">' + spinner() + '</div>' +
          '<p class="cfg-value" dir="ltr">' + esc(linkPage.value) + '</p>' : '') +
        '<div class="detail-actions">' +
          (linkPage ? '<button class="btn d-pill d-wide d-pill-copy" data-copy="' + esc(linkPage.value) + '" data-label="لینک اشتراک"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/></svg>کپی اشتراک</button>' : '') +
          (hasConfigs ? '<button class="btn d-pill d-pill-primary" data-configs="1"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>دریافت کانفیگ</button>' : '') +
          '<button class="btn d-pill d-pill-renew" data-renew="' + esc(data.username) + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/></svg>تمدید</button></div>' +
        (moreActions ? '<div class="detail-actions detail-actions-more">' + moreActions + '</div>' : '') +
        (hasSupport ? '<div class="detail-actions detail-actions-more">' +
          '<button class="btn d-pill d-wide d-pill-support" data-support-service="' + esc(data.username) + '" data-support-plan="' + esc(data.product_name || '') + '" data-support-status="' + esc(supportStatus) + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 13a8 8 0 0 1 16 0"/><path d="M5 14v3a2 2 0 0 0 2 2h1v-7H6a1 1 0 0 0-1 1z"/><path d="M19 14v3a2 2 0 0 1-2 2h-1v-7h2a1 1 0 0 1 1 1z"/></svg>پشتیبانی درباره این سرویس</button></div>' : '') +
      '</div>' +
      '<div class="card ring-card">' +
        '<div class="traffic-head"><span class="mut">مصرف ترافیک</span><b>' +
          (total > 0 ? fmt(used) + ' از ' + fmt(total) + ' گیگ' : 'نامحدود') + '</b></div>' +
        trafficRing(percent, total > 0) +
        '<div class="ring-legend">' +
          '<span class="rl-item"><i class="rl-dot used"></i>مصرف شده <b>' + (total > 0 ? fmt(used) + ' گیگ' : '—') + '</b></span>' +
          '<span class="rl-item"><i class="rl-dot left"></i>باقی‌مانده <b>' + (total > 0 ? fmt(remaining) + ' گیگ' : 'نامحدود') + '</b></span>' +
        '</div>' +
        (data.last_subscription_update ? '<p class="mut tiny">آخرین به‌روزرسانی اشتراک: <bdi>' + formatDate(data.last_subscription_update) + '</bdi></p>' : '') +
      '</div>' +
      '</div>';
    if (linkPage) attachQr(qs('#link-qr'), linkPage.value);
  }

  function configListPages(data) {
    var pages = [];
    var outputs = Array.isArray(data.service_output) ? data.service_output : [];
    if (outputs.length) {
      outputs.forEach(function (item) {
        if (item.type === 'config') {
          var list = Array.isArray(item.value) ? item.value : [item.value];
          list.forEach(function (value) {
            if (value) pages.push({ kind: 'config', label: 'کانفیگ اتصال', value: String(value) });
          });
        } else if (item.type === 'link') {
          var links = Array.isArray(item.value) ? item.value : [item.value];
          links.forEach(function (value) {
            if (value) pages.push({ kind: 'link', label: 'لینک اشتراک', value: String(value) });
          });
        } else if (item.type === 'file') {
          pages.push({ kind: 'file', label: item.filename || 'فایل کانفیگ', value: String(item.value || '') });
        } else if (item.type === 'password') {
          pages.push({ kind: 'password', label: 'رمز اتصال', value: String(item.value || '') });
        }
      });
      return sortConfigPages(pages);
    }
    if (data.subscription_url) {
      if (data.type === 'WGDashboard') pages.push({ kind: 'file', label: 'فایل کانفیگ', value: String(data.subscription_url) });
      else if (data.type !== 'ibsng' && data.type !== 'mikrotik') pages.push({ kind: 'link', label: 'لینک اشتراک', value: String(data.subscription_url) });
    }
    if (Array.isArray(data.configs)) {
      data.configs.forEach(function (value) {
        if (value) pages.push({ kind: 'config', label: 'کانفیگ اتصال', value: String(value) });
      });
    }
    if (data.password) pages.push({ kind: 'password', label: 'رمز اتصال', value: String(data.password) });
    return sortConfigPages(pages);
  }

  function sortConfigPages(pages) {
    var order = { config: 0, link: 1, file: 2, password: 3 };
    return pages.sort(function (a, b) {
      return (order[a.kind] == null ? 9 : order[a.kind]) - (order[b.kind] == null ? 9 : order[b.kind]);
    });
  }

  function trafficRing(percent, limited) {
    var radius = 54;
    var circ = 2 * Math.PI * radius;
    var p = limited ? Math.max(0, Math.min(percent, 100)) : 100;
    var offset = circ * (1 - p / 100);
    return '<div class="ring-wrap"><svg viewBox="0 0 140 140" role="img" aria-label="نمودار مصرف ترافیک">' +
      '<defs><linearGradient id="ring-grad" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0" stop-color="#22c55e"></stop><stop offset="1" stop-color="#2ea0ff"></stop>' +
      '</linearGradient></defs>' +
      '<circle class="ring-track" cx="70" cy="70" r="' + radius + '" fill="none" stroke-width="11"></circle>' +
      '<circle class="ring-val" cx="70" cy="70" r="' + radius + '" fill="none" stroke="url(#ring-grad)" stroke-width="11" stroke-linecap="round" transform="rotate(-90 70 70)" style="--ring-c:' + circ.toFixed(2) + ';--ring-o:' + offset.toFixed(2) + '"></circle>' +
      '<text class="ring-pct" x="70" y="68" text-anchor="middle">' + (limited ? fmt(percent) + '٪' : '∞') + '</text>' +
      '<text class="ring-sub" x="70" y="88" text-anchor="middle">' + (limited ? 'مصرف شده' : 'حجم نامحدود') + '</text>' +
      '</svg></div>';
  }

  function loadQrLib() {
    if (typeof window.qrcode === 'function') return Promise.resolve();
    if (!qrLibPromise) {
      qrLibPromise = new Promise(function (resolve, reject) {
        var meta = document.querySelector('meta[name="mers-qrcode"]');
        var script = document.createElement('script');
        script.src = meta && meta.getAttribute('content') ? meta.getAttribute('content') : './assets/qrcode.min.js';
        script.async = true;
        script.onload = function () {
          if (typeof window.qrcode === 'function') {
            resolve();
          } else {
            qrLibPromise = null;
            reject(new Error('qrcode'));
          }
        };
        script.onerror = function () {
          qrLibPromise = null;
          reject(new Error('qrcode'));
        };
        document.head.appendChild(script);
      });
    }
    return qrLibPromise;
  }

  function attachQr(box, text) {
    if (!box || !text) return;
    loadQrLib().then(function () {
      if (!box.isConnected) return;
      try {
        var qr = window.qrcode(0, 'M');
        qr.addData(text);
        qr.make();
        var img = document.createElement('img');
        img.className = 'qr';
        img.alt = 'QR';
        img.src = qr.createDataURL(6, 8);
        box.innerHTML = '';
        box.appendChild(img);
      } catch (error) {
        box.innerHTML = '<p class="mut tiny">نمایش QR ممکن نشد؛ از متن استفاده کنید.</p>';
      }
    }, function () {
      if (!box.isConnected) return;
      box.innerHTML = '<p class="mut tiny">نمایش QR ممکن نشد؛ از متن استفاده کنید.</p>';
    });
  }

  function paintConfigBox(box, pages, index, rerender) {
    if (!box) return;
    var page = pages[index];
    var html = '<div class="card cfg-card">' +
      '<div class="cfg-head"><b>' + esc(page.label) + '</b>' +
      (pages.length > 1 ? '<span class="mut tiny">' + fmt(index + 1) + ' از ' + fmt(pages.length) + '</span>' : '') +
      '</div>';
    if (page.kind === 'config') {
      html += '<div class="qr-box" id="cfg-qr">' + spinner() + '</div>' +
        '<p class="cfg-value" dir="ltr">' + esc(page.value) + '</p>' +
        '<div class="qr-actions"><button class="btn primary" data-copy="' + esc(page.value) + '" data-label="کانفیگ">کپی کانفیگ</button></div>';
    } else if (page.kind === 'link') {
      html += '<div class="qr-box" id="cfg-qr">' + spinner() + '</div>' +
        '<div class="qr-actions"><button class="btn primary" data-copy="' + esc(page.value) + '" data-label="لینک اشتراک">کپی لینک</button>' +
        '<button class="btn ghost" data-open="' + esc(page.value) + '">باز کردن</button></div>';
    } else if (page.kind === 'file') {
      html += '<div class="qr-actions">' +
        (page.value ? '<button class="btn primary" data-open="' + esc(page.value) + '">دریافت فایل</button>' : '') +
        (page.value ? '<button class="btn ghost" data-copy="' + esc(page.value) + '" data-label="لینک فایل">کپی لینک</button>' : '') + '</div>';
    } else {
      html += '<p class="cfg-value" dir="ltr">' + esc(page.value) + '</p>' +
        '<div class="qr-actions"><button class="btn ghost" data-copy="' + esc(page.value) + '" data-label="رمز">کپی</button></div>';
    }
    if (pages.length > 1) {
      html += '<div class="pager"><button type="button" id="cfg-prev"' + (index <= 0 ? ' disabled' : '') + '>قبلی</button>' +
        '<span class="mut">' + fmt(index + 1) + ' از ' + fmt(pages.length) + '</span>' +
        '<button type="button" id="cfg-next"' + (index >= pages.length - 1 ? ' disabled' : '') + '>بعدی</button></div>';
    }
    html += '</div>';
    box.innerHTML = html;
    if (page.kind === 'config' || page.kind === 'link') attachQr(qs('#cfg-qr', box), page.value);
    var prev = qs('#cfg-prev', box);
    var next = qs('#cfg-next', box);
    if (prev) prev.addEventListener('click', function () { if (index > 0) rerender(index - 1); });
    if (next) next.addEventListener('click', function () { if (index < pages.length - 1) rerender(index + 1); });
  }

  function openConfigSheet(pages, title) {
    if (!pages || !pages.length) return;
    closeSheet();
    var configPages = pages.slice();
    var overlay = document.createElement('div');
    overlay.className = 'sheet-back';
    overlay.id = 'sheet-back';
    overlay.innerHTML = '<div class="sheet" id="sheet"><div class="sheet-grip"></div>' +
      '<div class="sheet-head"><b class="sheet-title">' + esc(title || 'دریافت کانفیگ') + '</b>' +
      '<span class="mut tiny">' + fmt(configPages.length) + ' مورد</span></div>' +
      '<div id="cfg-sheet-box"></div>' +
      '<div class="sheet-actions"><button class="btn ghost" id="cfg-sheet-close">بستن</button></div></div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) closeSheet();
    });
    qs('#cfg-sheet-close').addEventListener('click', closeSheet);
    var rerender = function (index) {
      paintConfigBox(qs('#cfg-sheet-box'), configPages, index, rerender);
    };
    rerender(0);
  }

  /* ---------- Shop ---------- */

  function rangeLabel(day) {
    var n = Number(day) || 0;
    if (n <= 0) return '';
    if (n % 30 === 0) return fmt(n / 30) + ' ماه';
    if (n % 7 === 0) return fmt(n / 7) + ' هفته';
    return fmt(n) + ' روز';
  }

  function periodCard(day, name, sub) {
    var on = shop && String(shop.timeDay) === String(day);
    return '<button type="button" class="period-card' + (on ? ' on' : '') + '" data-day="' + esc(day) + '"' +
      ' aria-pressed="' + (on ? 'true' : 'false') + '">' +
      '<b>' + esc(name) + '</b>' +
      (sub ? '<small>' + esc(sub) + '</small>' : '') +
      (on ? '<span class="period-check">' + icon('check') + '</span>' : '') +
      '</button>';
  }

  function renderShop() {
    if (shop && shop.customQuoteTimer) clearTimeout(shop.customQuoteTimer);
    if (shop) shop.customQuoteRequestId++;
    shop = {
      countries: [], loadingCountries: true, error: '',
      panel: null, categories: [], ranges: [], categoryId: 0, timeDay: -1,
      filterLoading: false, filterError: '', plans: [], loadingPlans: false, planError: '', planRequestId: 0,
      mode: 'plans', traffic: '', days: '', customInfo: null, customLoading: false,
      customQuoteTimer: null, customQuoteRequestId: 0,
      sheet: null, buying: false, buyError: '', done: null, customUsername: '', customNote: '',
      pay: null
    };
    paintShop();
    loadCountries();
  }

  async function loadCountries() {
    var currentShop = shop;
    try {
      var res = await apiGet('countries');
      if (!shop || shop !== currentShop) return;
      currentShop.countries = Array.isArray(res.obj) ? res.obj : [];
    } catch (error) {
      if (!shop || shop !== currentShop) return;
      currentShop.error = error.message;
    }
    currentShop.loadingCountries = false;
    paintShop();
  }

  function paintShop() {
    if (!shop) return;

    if (shop.done) {
      var donePages = configListPages(shop.done);
      var doneLink = null;
      var doneConfigPages = [];
      donePages.forEach(function (page) {
        if (page.kind === 'link' && !doneLink) doneLink = page;
        else if (page.kind !== 'link') doneConfigPages.push(page);
      });
      content.innerHTML = '<div class="page"><div class="success-box"><div class="success-ic">✓</div>' +
        '<b>سرویس با موفقیت ساخته شد</b><p class="mut"><bdi dir="ltr">' + esc(shop.done.username) + '</bdi></p>' +
        (doneLink ? '<button class="btn d-pill d-wide d-pill-copy" data-copy="' + esc(doneLink.value) + '" data-label="لینک اشتراک"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/></svg>کپی اشتراک</button>' : '') +
        (doneConfigPages.length ? '<button class="btn d-pill d-wide d-pill-primary" id="done-configs"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>دریافت کانفیگ</button>' : '') +
        '<button class="btn ghost" data-nav="service/' + encodeURIComponent(shop.done.username) + '">مشاهده سرویس</button>' +
        '<button class="btn ghost" id="shop-again">خرید مجدد</button></div></div>';
      qs('#shop-again').addEventListener('click', function () { renderShop(); });
      var doneConfigs = qs('#done-configs');
      if (doneConfigs) doneConfigs.addEventListener('click', function () { openConfigSheet(doneConfigPages, 'کانفیگ سرویس جدید'); });
      return;
    }

    if (shop.loadingCountries) {
      content.innerHTML = '<div class="page">' + spinner() + '</div>';
      return;
    }

    if (shop.error) {
      content.innerHTML = '<div class="page">' + errorBox(shop.error) + '</div>';
      qs('[data-reload]').addEventListener('click', renderShop);
      return;
    }

    if (!shop.panel) {
      var countriesHtml = shop.countries.length
        ? '<div class="list">' + shop.countries.map(function (item, index) {
            var country = splitCountryName(item.name);
            return '<button type="button" class="card country-row" data-country="' + index + '"><span class="country-ic">' +
              (country.flag ? '<span class="country-flag" aria-hidden="true">' + country.flag + '</span>' : icon('globe')) +
              '</span><b><bdi>' + esc(country.label) + '</bdi></b><span class="chev">←</span></button>';
          }).join('') + '</div>'
        : emptyBox('پنلی در دسترس نیست', 'در حال حاضر امکان خرید آنلاین وجود ندارد.');

      content.innerHTML = '<div class="page">' +
        sectionTitle('فروشگاه', 'کشور و پنل مورد نظر را انتخاب کنید') + countriesHtml + '</div>';

      content.querySelectorAll('[data-country]').forEach(function (row) {
        row.addEventListener('click', function () { selectPanel(shop.countries[Number(row.getAttribute('data-country'))]); });
      });
      return;
    }

    var panel = shop.panel;
    var categoriesHtml = shop.categories.length
      ? '<div class="filter-label">دسته‌بندی</div><div class="chips">' +
        shop.categories.map(function (item) {
          return '<button type="button" class="chip-btn' + (String(shop.categoryId) === String(item.id) ? ' on' : '') +
            '" data-cat="' + esc(item.id) + '" aria-pressed="' + (String(shop.categoryId) === String(item.id) ? 'true' : 'false') + '">' + esc(item.name) + '</button>';
        }).join('') + '</div>'
      : '';

    var periodRanges = shop.ranges;

    var rangesHtml = periodRanges.length
      ? '<section class="period-hero">' +
          '<div class="period-head">' +
            '<span class="period-ic">' + icon('clock') + '</span>' +
            '<span class="period-text"><b>مدت اشتراک را انتخاب کنید</b>' +
              '<small>با انتخاب مدت، پلن‌ها و قیمت‌ها فیلتر می‌شوند</small></span>' +
          '</div>' +
          '<div class="period-row">' +
            periodCard(-1, 'همه مدت‌ها', 'همه پلن‌ها') +
            periodRanges.map(function (item) {
              return periodCard(item.day, item.name, Number(item.day) === 0 ? 'پلن‌های بر اساس حجم' : rangeLabel(item.day));
            }).join('') +
          '</div>' +
        '</section>'
      : '';

    var plansHtml = '';
    if (shop.filterLoading || shop.filterError) plansHtml = '';
    else if (shop.loadingPlans) plansHtml = '<div class="center-box small"><span class="spinner"></span><p class="mut">در حال به‌روزرسانی پلن‌ها…</p></div>' + skeletonList(2);
    else if (shop.planError) plansHtml = errorBox(shop.planError);
    else if (!shop.plans.length) plansHtml = emptyBox('پلنی موجود نیست', 'فیلترها را تغییر دهید یا بعداً دوباره تلاش کنید.');
    else {
      plansHtml = '<div class="list">' + shop.plans.map(function (plan, index) {
        var available = plan.available !== false;
        return '<button type="button" class="card plan-card' + (available ? '' : ' sold-out') + '"' + (available ? ' data-plan="' + index + '"' : ' disabled aria-disabled="true"') + '><span class="plan-main"><b>' + esc(plan.name) +
          (available ? '' : ' | ناموجود') + '</b>' +
          (plan.description ? '<span class="mut tiny">' + esc(plan.description) + '</span>' : '') +
          '<span class="plan-tags"><span class="tag">' + (Number(plan.traffic_gb) === 0 ? 'حجم نامحدود' : fmt(plan.traffic_gb) + ' گیگ') + '</span>' +
          '<span class="tag">' + (Number(plan.time_days) === 0 ? 'زمان نامحدود' : fmt(plan.time_days) + ' روز') + '</span></span></span>' +
          '<span class="plan-price">' + toman(plan.price) + '</span></span></button>';
      }).join('') + '</div>';
    }

    var customHtml = '';
    if (shop.mode === 'custom') {
      var info = shop.customInfo;
      customHtml =
        '<div class="card custom-box">' +
          '<label class="field"><span>حجم (گیگابایت)</span>' +
            '<input type="number" inputmode="numeric" id="custom-traffic" value="' + esc(shop.traffic) + '" placeholder="' +
              (info ? esc(info.traffic_min) + ' تا ' + esc(info.traffic_max) : '') + '"></label>' +
          '<label class="field"><span>مدت (روز)</span>' +
            '<input type="number" inputmode="numeric" id="custom-days" value="' + esc(shop.days) + '" placeholder="' +
              (info ? esc(info.time_min) + ' تا ' + esc(info.time_max) : '') + '"></label>' +
          '<p class="mut tiny" id="custom-meta">' + customMeta() + '</p>' +
          '<div class="custom-foot"><span class="mut">قیمت</span><b id="custom-price">' + customPriceHtml() + '</b></div>' +
          '<button class="btn primary" id="custom-buy"' + (canBuyCustom() ? '' : ' disabled') + '>ادامه خرید</button>' +
        '</div>';
    }

    var panelCountry = splitCountryName(panel.name);
    content.innerHTML = '<div class="page">' +
      '<div class="shop-head"><button type="button" class="link" id="shop-back">تغییر کشور</button><b>' +
        (panelCountry.flag ? '<span class="country-flag" aria-hidden="true">' + panelCountry.flag + '</span> ' : '') +
        '<bdi>' + esc(panelCountry.label) + '</bdi></b></div>' +
      (panel.is_custom
        ? '<div class="seg"><button type="button" class="' + (shop.mode === 'plans' ? 'on' : '') + '" data-mode="plans">پلن‌های آماده</button>' +
          '<button type="button" class="' + (shop.mode === 'custom' ? 'on' : '') + '" data-mode="custom">حجم دلخواه</button></div>'
        : '') +
      (shop.mode === 'plans'
        ? (shop.filterError ? errorBox(shop.filterError) : (shop.filterLoading ? '<div class="center-box small"><span class="spinner"></span><p class="mut">در حال دریافت دسته‌ها و مدت‌ها…</p></div>' : rangesHtml + categoriesHtml)) + plansHtml
        : customHtml) +
      '</div>';

    qs('#shop-back').addEventListener('click', function () {
      shop.panel = null;
      shop.plans = [];
      shop.sheet = null;
      closeSheet();
      paintShop();
    });

    content.querySelectorAll('[data-mode]').forEach(function (button) {
      button.addEventListener('click', function () {
        shop.mode = button.getAttribute('data-mode');
        if (shop.mode !== 'plans') {
          shop.planRequestId++;
          shop.loadingPlans = false;
          paintShop();
        } else if (shop.filterError) {
          selectPanel(panel);
        } else {
          loadPlans();
        }
      });
    });

    content.querySelectorAll('[data-cat]').forEach(function (button) {
      button.addEventListener('click', function () {
        shop.categoryId = Number(button.getAttribute('data-cat'));
        loadPlans();
      });
    });

    content.querySelectorAll('[data-day]').forEach(function (button) {
      button.addEventListener('click', function () {
        shop.timeDay = Number(button.getAttribute('data-day'));
        loadPlans();
      });
    });

    content.querySelectorAll('[data-plan]').forEach(function (card) {
      card.addEventListener('click', function () {
        var plan = shop.plans[Number(card.getAttribute('data-plan'))];
        haptic('light');
        openSheet({ type: 'plan', plan: plan, price: Number(plan.price) });
      });
    });

    var reload = qs('[data-reload]');
    if (reload) reload.addEventListener('click', function () {
      if (shop.filterError) selectPanel(panel);
      else loadPlans();
    });

    if (shop.mode === 'custom') {
      var trafficInput = qs('#custom-traffic');
      var daysInput = qs('#custom-days');
      trafficInput.addEventListener('input', function () { shop.traffic = trafficInput.value; scheduleCustomPrice(); });
      daysInput.addEventListener('input', function () { shop.days = daysInput.value; scheduleCustomPrice(); });
      var buy = qs('#custom-buy');
      if (buy) buy.addEventListener('click', function () { openCustomSheet(); });
    }
  }

  function customMeta() {
    var info = shop.customInfo;
    if (!info) return 'حجم و مدت دلخواه را وارد کنید.';
    return 'محدوده مجاز حجم: ' + fmt(info.traffic_min) + ' تا ' + fmt(info.traffic_max) + ' گیگ — مدت: ' +
      fmt(info.time_min) + ' تا ' + fmt(info.time_max) + ' روز';
  }

  function customPriceHtml() {
    var info = shop.customInfo;
    if (!info || info.price === false) return '—';
    return toman(info.price);
  }

  function canBuyCustom() {
    var info = shop.customInfo;
    if (!info || info.price === false) return false;
    var traffic = Number(shop.traffic);
    var days = Number(shop.days);
    return traffic >= Number(info.traffic_min) && traffic <= Number(info.traffic_max) &&
      days >= Number(info.time_min) && days <= Number(info.time_max) && traffic > 0 && days > 0;
  }

  async function selectPanel(item) {
    if (!item) return;
    if (shop.customQuoteTimer) clearTimeout(shop.customQuoteTimer);
    shop.planRequestId++;
    shop.customQuoteRequestId++;
    shop.panel = item;
    shop.categories = [];
    shop.ranges = [];
    shop.categoryId = 0;
    shop.timeDay = -1;
    shop.filterLoading = true;
    shop.filterError = '';
    shop.loadingPlans = true;
    shop.planError = '';
    shop.mode = 'plans';
    shop.plans = [];
    shop.traffic = '';
    shop.days = '';
    shop.customInfo = null;
    shop.customLoading = false;
    paintShop();
    try {
      var results = await Promise.all([
        apiGet('categories', { country_id: item.id }),
        apiGet('time_ranges', { country_id: item.id })
      ]);
      if (!shop || shop.panel !== item) return;
      shop.categories = Array.isArray(results[0].obj) ? results[0].obj : [];
      shop.ranges = Array.isArray(results[1].obj) ? results[1].obj : [];
      if (shop.categories.length) shop.categoryId = Number(shop.categories[0].id) || 0;
      shop.filterLoading = false;
      shop.loadingPlans = true;
    } catch (error) {
      if (!shop || shop.panel !== item) return;
      shop.filterLoading = false;
      shop.loadingPlans = false;
      shop.filterError = error.message || 'دریافت تنظیمات فروشگاه ممکن نشد.';
    }
    paintShop();
    if (!shop.filterError) loadPlans();
  }

  async function loadPlans() {
    if (!shop || !shop.panel || shop.mode !== 'plans') return;
    var panel = shop.panel;
    var requestId = ++shop.planRequestId;
    shop.loadingPlans = true;
    shop.planError = '';
    paintShop();
    try {
      var res = await apiGet('services', {
        country_id: panel.id,
        category_id: shop.categoryId || '',
        time_range_day: shop.timeDay
      });
      if (!shop || shop.panel !== panel || shop.planRequestId !== requestId || shop.mode !== 'plans') return;
      shop.plans = Array.isArray(res.obj) ? res.obj : [];
    } catch (error) {
      if (!shop || shop.panel !== panel || shop.planRequestId !== requestId || shop.mode !== 'plans') return;
      shop.plans = [];
      shop.planError = error.message;
    }
    if (!shop || shop.panel !== panel || shop.planRequestId !== requestId || shop.mode !== 'plans') return;
    shop.loadingPlans = false;
    paintShop();
  }

  function scheduleCustomPrice() {
    if (!shop) return;
    if (shop.customQuoteTimer) clearTimeout(shop.customQuoteTimer);
    shop.customQuoteRequestId++;
    shop.customInfo = null;
    var traffic = Number(shop.traffic);
    var days = Number(shop.days);
    shop.customLoading = traffic > 0 && days > 0;
    updateCustomUi();
    if (!shop.customLoading) return;
    shop.customQuoteTimer = setTimeout(function () {
      shop.customQuoteTimer = null;
      loadCustomPrice();
    }, 350);
  }

  async function loadCustomPrice() {
    if (!shop || !shop.panel) return;
    var traffic = Number(shop.traffic);
    var days = Number(shop.days);
    var panel = shop.panel;
    var requestId = ++shop.customQuoteRequestId;
    if (!traffic || !days) {
      shop.customInfo = null;
      shop.customLoading = false;
      updateCustomUi();
      return;
    }
    shop.customLoading = true;
    updateCustomUi();
    try {
      var res = await apiGet('custom_price', { country_id: panel.id, traffic_gb: traffic, time_days: days });
      if (!shop || shop.panel !== panel || shop.customQuoteRequestId !== requestId ||
          Number(shop.traffic) !== traffic || Number(shop.days) !== days) return;
      shop.customInfo = res.obj || null;
    } catch (error) {
      if (!shop || shop.panel !== panel || shop.customQuoteRequestId !== requestId ||
          Number(shop.traffic) !== traffic || Number(shop.days) !== days) return;
      shop.customInfo = null;
    }
    shop.customLoading = false;
    updateCustomUi();
  }

  function updateCustomUi() {
    var price = qs('#custom-price');
    var meta = qs('#custom-meta');
    var buy = qs('#custom-buy');
    if (price) price.innerHTML = shop.customLoading ? 'در حال محاسبه…' : customPriceHtml();
    if (meta) meta.textContent = customMeta();
    if (buy) buy.disabled = shop.customLoading || !canBuyCustom();
  }

  function openCustomSheet() {
    if (!canBuyCustom()) return;
    haptic('light');
    openSheet({
      type: 'custom',
      price: Number(shop.customInfo.price),
      traffic_gb: Number(shop.traffic),
      time_days: Number(shop.days)
    });
  }

  function openSheet(order) {
    shop.sheet = order;
    shop.buyError = '';
    shop.customUsername = '';
    shop.customNote = '';
    paintSheet();
  }

  function paintSheet() {
    closeSheet();
    if (!shop || !shop.sheet) return;

    var panel = shop.panel;
    var order = shop.sheet;
    var usernameRequired = !!panel.is_username;
    var usernameOk = !usernameRequired || validCustomUsername(shop.customUsername);
    var overlay = document.createElement('div');
    overlay.className = 'sheet-back';
    overlay.id = 'sheet-back';
    overlay.innerHTML = '<div class="sheet" id="sheet">' +
      '<div class="sheet-grip"></div><b class="sheet-title">تایید سفارش</b>' +
      '<div class="sheet-row"><span class="mut">پنل</span><span>' + esc(panel.name) + '</span></div>' +
      '<div class="sheet-row"><span class="mut">پلن</span><span>' +
        (order.type === 'plan' ? esc(order.plan.name) : fmt(order.traffic_gb) + ' گیگ / ' + fmt(order.time_days) + ' روز') +
      '</span></div>' +
      '<div class="sheet-row"><span class="mut">مبلغ</span><b>' + toman(order.price) + '</b></div>' +
      '<div class="sheet-row"><span class="mut">موجودی کیف پول</span><span>' + toman(state.info ? state.info.balance : 0) + '</span></div>' +
      (usernameRequired
        ? '<div class="username-prompt" role="group" aria-label="نام کاربری دلخواه سرویس، اجباری">' +
          '<div class="username-prompt-heading"><strong>نام کاربری دلخواه سرویس</strong><b>اجباری</b></div>' +
          '<input aria-label="نام کاربری دلخواه سرویس" id="sheet-username" dir="ltr" value="' +
          esc(shop.customUsername) + '" placeholder="مثلاً mers_ali">' +
          '<small class="mut tiny" id="sheet-username-hint">' +
          (usernameOk ? '' : (String(shop.customUsername).trim() === ''
            ? 'برای این پنل وارد کردن نام کاربری دلخواه لازم است.'
            : 'فقط حروف انگلیسی، عدد و _؛ شروع با حرف و بین 3 تا 33 کاراکتر.')) +
          '</small></div>'
        : '') +
      (panel.is_note
        ? '<label class="field"><span>یادداشت (اختیاری)</span><input id="sheet-note" value="' +
          esc(shop.customNote) + '" placeholder="مثلاً سرویس شخصی"></label>'
        : '') +
      (shop.buyError ? '<p class="buy-error">' + esc(shop.buyError) + '</p>' : '') +
      '<div class="sheet-actions"><button class="btn ghost" id="sheet-cancel"' + (shop.buying ? ' disabled' : '') + '>انصراف</button>' +
      '<button class="btn primary" id="sheet-pay"' + (shop.buying || !usernameOk ? ' disabled' : '') + '>' +
        (shop.buying ? 'در حال خرید…' : 'پرداخت') + '</button></div>' +
    '</div>';

    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay && !shop.buying) closeSheet();
    });

    var usernameInput = qs('#sheet-username');
    var noteInput = qs('#sheet-note');
    if (usernameInput) usernameInput.addEventListener('input', function () {
      shop.customUsername = usernameInput.value;
      var ok = validCustomUsername(shop.customUsername);
      var pay = qs('#sheet-pay');
      if (pay && !shop.buying) pay.disabled = !ok;
      var hint = qs('#sheet-username-hint');
      if (hint) hint.textContent = ok ? '' : (String(shop.customUsername).trim() === ''
        ? 'این پنل نام دلخواه می‌خواهد؛ بدون وارد کردن نام، خرید انجام نمی‌شود.'
        : 'فقط حروف انگلیسی، عدد و _؛ شروع با حرف و بین 3 تا 33 کاراکتر.');
    });
    if (noteInput) noteInput.addEventListener('input', function () { shop.customNote = noteInput.value; });

    qs('#sheet-cancel').addEventListener('click', closeSheet);
    qs('#sheet-pay').addEventListener('click', submitPurchase);
  }

  function closeSheet() {
    if (support) {
      closeSupportSheet();
      return;
    }
    var existing = qs('#sheet-back');
    if (existing) existing.remove();
    clearInterval(supportTimer);
    supportTimer = null;
  }

  function watchOrder(order) {
    if (!order || !order.order_id) return;
    orderWatch = order;
    try { sessionStorage.setItem(ORDER_KEY, JSON.stringify(order)); } catch (error) {}
    if (orderTimer) clearInterval(orderTimer);
    orderTimer = setInterval(checkOrderStatus, 6000);
    setTimeout(checkOrderStatus, 1500);
  }

  function unwatchOrder() {
    if (orderTimer) clearInterval(orderTimer);
    orderTimer = null;
    orderWatch = null;
    try { sessionStorage.removeItem(ORDER_KEY); } catch (error) {}
  }

  async function checkOrderStatus() {
    if (!orderWatch) return;
    var current = orderWatch;
    try {
      var res = await apiGet('payment_status', { order_id: current.order_id });
      var obj = (res && res.obj) || {};
      if (!orderWatch || orderWatch.order_id !== current.order_id) return;
      if (obj.done) {
        unwatchOrder();
        extendFlow = null;
        if (shop) shop.pay = null;
        closeSheet();
        haptic('success');
        if (current.kind === 'topup') {
          toast('موجودی کیف پول افزایش یافت.');
          refreshData();
          return;
        }
        toast(current.kind === 'extend' ? 'تمدید با موفقیت انجام شد.' : (current.kind === 'volume' ? 'حجم با موفقیت اضافه شد.' : 'سرویس شما با موفقیت فعال شد.'));
        refreshData();
        var username = obj.username || current.username;
        var target = 'service/' + encodeURIComponent(username);
        if ((window.location.hash || '').replace(/^#/, '') === target) renderRoute();
        else go(target);
        return;
      }
      if (obj.failed) {
        unwatchOrder();
        haptic('error');
        toast('پرداخت تایید نشد؛ در صورت واریز با پشتیبانی در ارتباط باشید.');
      }
    } catch (error) {
      if (!orderWatch || orderWatch.order_id !== current.order_id) return;
      current.fails = (current.fails || 0) + 1;
      if (current.fails === 3) toast('وضعیت پرداخت هنوز قابل بررسی نیست؛ به‌صورت خودکار دوباره تلاش می‌شود.');
    }
  }

  async function submitPurchase() {
    if (!shop || !shop.sheet || shop.buying) return;
    if (shop.panel && shop.panel.is_username && !validCustomUsername(shop.customUsername)) {
      haptic('error');
      shop.buyError = String(shop.customUsername).trim() === ''
        ? 'این پنل نام دلخواه می‌خواهد؛ لطفاً نام کاربری را وارد کنید.'
        : 'نام کاربری معتبر نیست؛ فقط حروف انگلیسی، عدد و _ و شروع با حرف.';
      paintSheet();
      return;
    }
    shop.buying = true;
    shop.buyError = '';
    paintSheet();

    var panel = shop.panel;
    var order = shop.sheet;
    var body = { country_id: panel.id };
    if (order.type === 'plan') body.service_id = order.plan.id;
    else body.custom_service = { traffic_gb: order.traffic_gb, time_days: order.time_days };
    if (shop.customUsername.trim()) body.custom_username = shop.customUsername.trim();
    if (shop.customNote.trim()) body.custom_note = shop.customNote.trim();

    try {
      var res = await apiPost('purchase', body);
      if (res.requires_payment && res.payment) {
        shop.sheet = null;
        shop.buying = false;
        shop.pay = {
          amount: Number(res.payment.amount || 0),
          price: Number(res.payment.price || 0),
          balance: Number(res.payment.balance || 0),
          username: res.payment.username || res.service.username,
          methods: Array.isArray(res.payment.methods) ? res.payment.methods : [],
          method: '',
          busy: false,
          error: '',
          cart: null,
          receipt: { preview: '', busy: false, sent: false, error: '' }
        };
        if (shop.pay.methods.length) shop.pay.method = shop.pay.methods[0].id;
        closeSheet();
        haptic('light');
        paintPaySheet();
        return;
      }
      haptic('success');
      shop.done = res.service || { username: '' };
      shop.sheet = null;
      shop.buying = false;
      closeSheet();
      paintShop();
      refreshData();
    } catch (error) {
      haptic('error');
      shop.buyError = error.message;
      shop.buying = false;
      paintSheet();
    }
  }

  function paintPaySheet() {
    closeSheet();
    if (!shop || !shop.pay) return;
    var pay = shop.pay;
    var html = '<div class="sheet-grip"></div>' +
      '<div class="sheet-head"><b class="sheet-title">پرداخت سفارش</b><span class="secure-tag">پرداخت امن</span></div>';
    if (pay.cart) {
      var receipt = pay.receipt || {};
      html += '<div class="card-info">' +
        '<div class="ci-row"><span>مبلغ قابل پرداخت</span><b>' + fmt(pay.cart.price) + ' تومان</b></div>' +
        (pay.cart.private_cart
          ? '<div class="ci-row"><span>شماره کارت</span>' +
            (pay.cart.chat_url ? '<button type="button" class="btn receipt-pick" id="pay-card-chat">دریافت از ادمین</button>' : '<b>—</b>') + '</div>'
          : '<div class="ci-row"><span>شماره کارت</span><b class="ci-value">' + esc(pay.cart.card_number) + '</b>' +
            '<button type="button" class="ci-copy" data-copy="' + esc(pay.cart.card_number) + '" data-label="شماره کارت">کپی</button></div>' +
            '<div class="ci-row"><span>به نام</span><b>' + esc(pay.cart.name_card) + '</b></div>') +
        '</div>' +
        (pay.cart.private_cart ? '<p class="pay-direct-note">شماره کارت را از چت خصوصی ادمین بگیرید، واریز کنید و تصویر رسید را همین‌جا ارسال کنید.</p>' : '') +
        '<div class="receipt-box">' +
        '<p class="receipt-hint">پس از واریز، تصویر رسید را همین‌جا ارسال کنید.</p>' +
        '<input type="file" id="pay-receipt-file" accept="image/*" hidden>' +
        (receipt.preview ? '<div class="receipt-preview"><img src="' + receipt.preview + '" alt="رسید"></div>' : '') +
        '<button class="btn receipt-pick" id="pay-receipt-pick"' + (receipt.busy ? ' disabled' : '') + '>' +
        (receipt.preview ? 'تغییر تصویر' : 'انتخاب تصویر رسید') + '</button>' +
        '<button class="btn primary" id="pay-receipt-send"' + (!receipt.preview || receipt.busy || receipt.sent ? ' disabled' : '') + '>' +
        (receipt.sent ? 'رسید ارسال شد' : (receipt.busy ? 'در حال ارسال…' : 'تأیید و ارسال رسید')) + '</button>' +
        (receipt.sent ? '<p class="ok-note">رسید شما ارسال شد؛ پس از تأیید، سرویس فعال می‌شود.</p>' : '') +
        (receipt.error ? '<p class="buy-error">' + esc(receipt.error) + '</p>' : '') +
        '</div>' +
        '<div class="sheet-actions"><button class="btn ghost" id="pay-close"' + (receipt.busy ? ' disabled' : '') + '>بستن</button>' +
        '<button class="btn ghost" id="pay-bot"' + (pay.cart.bot_username ? '' : ' disabled') + '>ارسال از طریق ربات</button></div>';
    } else {
      html += '<div class="sheet-row"><span class="mut">مبلغ سفارش</span><b>' + toman(pay.price) + '</b></div>' +
        (pay.balance > 0 ? '<div class="sheet-row"><span class="mut">موجودی کیف پول</span><span>' + toman(pay.balance) + '</span></div>' : '') +
        '<div class="sheet-row"><span class="mut">مبلغ قابل پرداخت</span><b>' + toman(pay.amount) + '</b></div>' +
        (pay.balance > 0
          ? '<div class="pay-notice"><p>موجودی کیف پول شما <b>' + toman(pay.balance) + '</b> از مبلغ سفارش کسر می‌شود؛ مابه‌التفاوت <b>' + toman(pay.amount) + '</b> را مستقیم پرداخت می‌کنید.</p></div>'
          : '<p class="pay-direct-note">پرداخت این سفارش به‌صورت مستقیم (درگاه یا کارت‌به‌کارت) انجام می‌شود.</p>') +
        '<div class="chips pay-methods">' + pay.methods.map(function (item) {
          return '<button type="button" class="chip-btn' + (pay.method === item.id ? ' on' : '') + '" data-pay-method="' + esc(item.id) + '">' + esc(item.label) + '</button>';
        }).join('') + '</div>' +
        (pay.error ? '<p class="buy-error">' + esc(pay.error) + '</p>' : '') +
        '<div class="sheet-actions"><button class="btn ghost" id="pay-close"' + (pay.busy ? ' disabled' : '') + '>انصراف</button>' +
        '<button class="btn primary" id="pay-submit"' + (pay.busy || !pay.method ? ' disabled' : '') + '>' +
        (pay.busy ? 'در حال اتصال…' : 'پرداخت') + '</button></div>';
    }
    var overlay = document.createElement('div');
    overlay.className = 'sheet-back';
    overlay.id = 'sheet-back';
    overlay.innerHTML = '<div class="sheet" id="sheet">' + html + '</div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay && !pay.busy && !(pay.receipt && pay.receipt.busy)) closeSheet();
    });
    qs('#pay-close').addEventListener('click', function () { shop.pay = null; closeSheet(); });
    if (pay.cart) {
      var file = qs('#pay-receipt-file');
      var pick = qs('#pay-receipt-pick');
      if (pick) pick.addEventListener('click', function () { file.click(); });
      if (file) file.addEventListener('change', async function () {
        if (!file.files || !file.files[0]) return;
        try {
          pay.receipt.preview = await readReceipt(file.files[0]);
          pay.receipt.error = '';
        } catch (error) {
          pay.receipt.error = 'خواندن تصویر ممکن نشد.';
        }
        paintPaySheet();
      });
      var send = qs('#pay-receipt-send');
      if (send) send.addEventListener('click', submitPayReceipt);
      var botBtn = qs('#pay-bot');
      if (botBtn) botBtn.addEventListener('click', function () {
        if (pay.cart.bot_username) openLink('https://t.me/' + pay.cart.bot_username);
      });
      var chatBtn = qs('#pay-card-chat');
      if (chatBtn) chatBtn.addEventListener('click', function () {
        if (pay.cart.chat_url) openLink(pay.cart.chat_url);
      });
    } else {
      qs('#pay-submit').addEventListener('click', submitPay);
      document.querySelectorAll('[data-pay-method]').forEach(function (button) {
        button.addEventListener('click', function () {
          pay.method = button.getAttribute('data-pay-method');
          pay.error = '';
          paintPaySheet();
        });
      });
    }
  }

  async function submitPay() {
    if (!shop || !shop.pay || shop.pay.busy) return;
    var pay = shop.pay;
    pay.busy = true;
    pay.error = '';
    paintPaySheet();
    try {
      var res = await apiPost('purchase_pay', { username: pay.username, method: pay.method });
      var obj = res.obj || {};
      if (obj.type === 'cart') {
        pay.cart = obj;
        pay.busy = false;
        pay.receipt = { preview: '', busy: false, sent: false, error: '' };
        watchOrder({ order_id: obj.order_id, username: pay.username, kind: 'purchase' });
        paintPaySheet();
        return;
      }
      pay.busy = false;
      haptic('success');
      toast('لینک پرداخت باز شد؛ پس از پرداخت سرویس فعال می‌شود.');
      if (obj.order_id) watchOrder({ order_id: obj.order_id, username: pay.username, kind: 'purchase' });
      if (obj.url) openLink(obj.url);
      closeSheet();
      shop.pay = null;
    } catch (error) {
      pay.busy = false;
      pay.error = error.message;
      haptic('error');
      paintPaySheet();
    }
  }

  async function submitPayReceipt() {
    if (!shop || !shop.pay || !shop.pay.cart) return;
    var pay = shop.pay;
    var receipt = pay.receipt;
    if (!receipt.preview || receipt.busy) return;
    receipt.busy = true;
    receipt.error = '';
    paintPaySheet();
    try {
      await apiPost('wallet_receipt', { order_id: pay.cart.order_id, image: receipt.preview });
      receipt.sent = true;
      receipt.busy = false;
      watchOrder({ order_id: pay.cart.order_id, username: pay.username, kind: 'purchase' });
      haptic('success');
      paintPaySheet();
    } catch (error) {
      receipt.busy = false;
      receipt.error = error.message;
      haptic('error');
      paintPaySheet();
    }
  }

  /* ---------- Account ---------- */

  function renderAccount() {
    var info = state.info || {};
    var me = state.me || {};
    var name = [me.first_name, me.last_name].filter(Boolean).join(' ') || me.username || 'کاربر MersConnect';
    var initial = String(name || 'M').trim().charAt(0).toUpperCase();
    var photo = typeof me.photo_url === 'string' && me.photo_url ? me.photo_url : '';
    var avatar = '<div class="avatar' + (photo ? ' has-photo' : '') + '"><span>' + esc(initial) + '</span>' +
      (photo ? '<img src="' + esc(photo) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : '') + '</div>';
    content.innerHTML = '<div class="page">' +
      '<div class="card profile-card">' + avatar +
        '<div class="profile-main"><b>' + esc(name) + '</b><span class="mut">' + esc(info.group_type || 'کاربر') + '</span>' +
        (me.username ? '<span class="mut tiny"><bdi dir="ltr">@' + esc(me.username) + '</bdi></span>' : '') + '</div></div>' +
      '<div class="card wallet-card"><div><span class="mut">موجودی کیف پول</span><b class="wallet-value">' + toman(info.balance || 0) + '</b></div>' +
        '<button class="btn primary" data-wallet="1">شارژ کیف پول</button></div>' +
      sectionTitle('اطلاعات حساب') +
      '<div class="card info-list">' +
        '<div class="info-row"><span class="mut">آیدی تلگرام</span><span dir="ltr">' + esc(String(me.id || '—')) + '</span></div>' +
        '<div class="info-row"><span class="mut">یوزرنیم تلگرام</span><span dir="ltr">' + (me.username ? '@' + esc(me.username) : '—') + '</span></div>' +
        '<div class="info-row"><span class="mut">شماره تماس</span><span><bdi dir="ltr">' + esc(info.phone || '—') + '</bdi></span></div>' +
        '<div class="info-row"><span class="mut">تاریخ عضویت</span><span><bdi>' + formatDate(info.time_join || '—') + '</bdi></span></div>' +
        '<div class="info-row"><span class="mut">تعداد خرید</span><span>' + fmt(info.count_payment || 0) + '</span></div>' +
        '<div class="info-row"><span class="mut">تعداد زیرمجموعه</span><span>' + fmt(info.affiliatescount || 0) + '</span></div>' +
      '</div>' +
      sectionTitle('کد دعوت', 'دوستان خود را معرفی کنید و پاداش بگیرید') +
      '<div class="card invite-card"><b class="invite-code" dir="ltr">' + esc(info.codeInvitation || '—') + '</b>' +
        '<button class="btn primary" data-invite="1">لینک دعوت</button></div>' +
      '<p class="brand-foot">MersConnect — سریع، امن، پایدار</p>' +
    '</div>';
  }

  /* ---------- Wallet top-up ---------- */

  function mountSheet(html) {
    closeSheet();
    var overlay = document.createElement('div');
    overlay.className = 'sheet-back';
    overlay.id = 'sheet-back';
    overlay.innerHTML = '<div class="sheet" id="sheet">' + html + '</div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) closeSheet();
    });
    return overlay;
  }

  function walletMethod() {
    if (!wallet || !wallet.methods) return null;
    for (var i = 0; i < wallet.methods.length; i++) {
      if (wallet.methods[i].id === wallet.method) return wallet.methods[i];
    }
    return null;
  }

  function walletPresets(method) {
    if (!method) return [];
    var base = [50000, 100000, 200000, 500000];
    return base.filter(function (amount) {
      return amount >= method.min && (!method.max || amount <= method.max);
    }).slice(0, 4);
  }

  function readReceipt(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('read')); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('image')); };
        img.onload = function () {
          var max = 1600;
          var scale = Math.min(1, max / Math.max(img.width || 1, img.height || 1));
          var canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round((img.width || 1) * scale));
          canvas.height = Math.max(1, Math.round((img.height || 1) * scale));
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function openWalletSheet() {
    haptic('light');
    wallet = { loading: true, methods: [], debt: 0, price: '', method: '', error: '', busy: false };
    paintWallet();
    try {
      var res = await apiGet('wallet_info');
      if (!wallet) return;
      wallet.loading = false;
      wallet.methods = res.obj && Array.isArray(res.obj.methods) ? res.obj.methods : [];
      wallet.debt = Number((res.obj && res.obj.debt) || 0);
      if (!wallet.methods.length) {
        wallet.error = 'در حال حاضر روش پرداخت فعالی برای شارژ کیف پول وجود ندارد.';
      } else {
        wallet.method = wallet.methods[0].id;
        wallet.price = String(wallet.methods[0].min + wallet.debt);
      }
    } catch (error) {
      if (!wallet) return;
      wallet.loading = false;
      wallet.error = error.message;
    }
    paintWallet();
  }

  function paintWallet() {
    if (!wallet) return;
    var html = '<div class="sheet-grip"></div>' +
      '<div class="sheet-head"><b class="sheet-title">شارژ کیف پول</b><span class="secure-tag">پرداخت امن</span></div>';
    if (wallet.cart) {
      var cart = wallet.cart;
      var receipt = wallet.receipt || {};
      var botUrl = cart.bot_username ? 'https://t.me/' + cart.bot_username : '';
      html += '<div class="card-info">' +
          '<div class="ci-row"><span>مبلغ</span><b>' + fmt(cart.price) + ' تومان</b></div>' +
          '<div class="ci-row"><span>شماره کارت</span><b class="ci-value">' + esc(cart.card_number) + '</b>' +
            '<button type="button" class="ci-copy" data-copy="' + esc(cart.card_number) + '" data-label="شماره کارت">کپی</button></div>' +
          '<div class="ci-row"><span>به نام</span><b class="ci-value">' + esc(cart.name_card) + '</b></div>' +
        '</div>';
      if (receipt.sent) {
        html += '<p class="ok-note">رسید شما ارسال شد؛ پس از تأیید مدیریت، موجودی کیف پول به‌روز می‌شود.</p>' +
          '<div class="sheet-actions"><button class="btn primary" id="wallet-cancel">متوجه شدم</button></div>';
      } else {
        html += '<div class="receipt-box">' +
          '<p class="receipt-hint">پس از واریز، تصویر رسید را از همین صفحه ارسال کنید.</p>' +
          '<input id="receipt-file" type="file" accept="image/*" hidden>' +
          (receipt.preview ? '<div class="receipt-preview"><img src="' + receipt.preview + '" alt="رسید"></div>' : '') +
          (receipt.error ? '<p class="buy-error">' + esc(receipt.error) + '</p>' : '') +
          (receipt.preview
            ? '<button class="btn primary" id="receipt-send"' + (receipt.busy ? ' disabled' : '') + '>' + (receipt.busy ? 'در حال ارسال…' : 'تأیید و ارسال رسید') + '</button>'
            : '<button class="btn receipt-pick" id="receipt-pick">انتخاب تصویر رسید</button>') +
          '</div>' +
          '<div class="sheet-actions"><button class="btn ghost" id="wallet-cancel"' + (receipt.busy ? ' disabled' : '') + '>بستن</button>' +
          (botUrl ? '<button class="btn ghost" id="wallet-bot">ارسال از طریق ربات</button>' : '');
      }
      mountSheet(html);
      var cartCancel = qs('#wallet-cancel');
      if (cartCancel) cartCancel.addEventListener('click', function () { wallet = null; closeSheet(); });
      var pick = qs('#receipt-pick');
      var file = qs('#receipt-file');
      if (pick && file) {
        pick.addEventListener('click', function () { file.click(); });
        file.addEventListener('change', function () {
          var selected = file.files && file.files[0];
          if (!selected) return;
          wallet.receipt = { preview: '', busy: false, sent: false, error: '' };
          readReceipt(selected).then(function (dataUrl) {
            wallet.receipt.preview = dataUrl;
            paintWallet();
          }).catch(function () {
            wallet.receipt.error = 'این تصویر قابل استفاده نیست؛ یک عکس دیگر انتخاب کنید.';
            paintWallet();
          });
        });
      }
      var sendReceipt = qs('#receipt-send');
      if (sendReceipt) sendReceipt.addEventListener('click', submitReceipt);
      var botBtn = qs('#wallet-bot');
      if (botBtn) botBtn.addEventListener('click', function () { openLink(botUrl); });
      return;
    }
    if (wallet.loading) {
      html += '<div class="center-box small"><span class="spinner"></span><p class="mut">در حال دریافت روش‌های پرداخت…</p></div>';
    } else if (!wallet.methods.length) {
      html += '<p class="mut">' + esc(wallet.error || 'روش پرداخت فعالی پیدا نشد.') + '</p>' +
        '<div class="sheet-actions"><button class="btn ghost" id="wallet-cancel">بستن</button></div>';
    } else {
      var method = walletMethod();
      var presets = walletPresets(method);
      var payLabel = method && method.id === 'cart' ? 'دریافت شماره کارت' : 'پرداخت آنلاین';
      var hint = method ? 'حداقل ' + fmt(method.min) + ' و حداکثر ' + (method.max > 0 ? fmt(method.max) : 'بدون محدودیت') + ' تومان' : '';
      if (wallet.debt > 0) {
        hint += ' — برای تسویه بدهی حداقل ' + fmt(wallet.debt) + ' تومان';
      }
      html += '<div class="amount-presets">' + presets.map(function (amount) {
        return '<button type="button" class="preset' + (String(amount) === String(wallet.price) ? ' on' : '') + '" data-preset="' + amount + '">' + fmt(amount) + '</button>';
      }).join('') + '</div>' +
        '<label class="field"><span>مبلغ (تومان)</span>' +
          '<input id="wallet-amount" type="number" inputmode="numeric" min="0" value="' + esc(wallet.price) + '" placeholder="مثلاً 100000"></label>' +
        '<p class="wallet-hint mut tiny">' + esc(hint) + '</p>' +
        '<div class="method-grid">' + wallet.methods.map(function (item) {
          return '<button type="button" class="method-btn' + (item.id === wallet.method ? ' on' : '') + '" data-wmethod="' + esc(item.id) + '">' + esc(item.label) + '</button>';
        }).join('') + '</div>' +
        (wallet.error ? '<p class="buy-error">' + esc(wallet.error) + '</p>' : '') +
        '<div class="sheet-actions"><button class="btn ghost" id="wallet-cancel"' + (wallet.busy ? ' disabled' : '') + '>انصراف</button>' +
        '<button class="btn primary" id="wallet-pay"' + (wallet.busy ? ' disabled' : '') + '>' +
          (wallet.busy ? 'در حال پردازش…' : payLabel) + '</button></div>';
    }
    mountSheet(html);
    var cancel = qs('#wallet-cancel');
    if (cancel) cancel.addEventListener('click', function () { wallet = null; closeSheet(); });
    var amount = qs('#wallet-amount');
    if (amount) amount.addEventListener('input', function () { wallet.price = amount.value; });
    var pay = qs('#wallet-pay');
    if (pay) pay.addEventListener('click', submitWallet);
    document.querySelectorAll('[data-preset]').forEach(function (button) {
      button.addEventListener('click', function () {
        wallet.price = button.getAttribute('data-preset');
        paintWallet();
      });
    });
    document.querySelectorAll('[data-wmethod]').forEach(function (button) {
      button.addEventListener('click', function () {
        wallet.method = button.getAttribute('data-wmethod');
        var selected = walletMethod();
        var price = Number(wallet.price);
        if (selected && (!price || price < selected.min || (selected.max > 0 && price > selected.max))) {
          wallet.price = String(selected.min + wallet.debt);
        }
        wallet.error = '';
        paintWallet();
      });
    });
  }

  async function submitWallet() {
    if (!wallet || wallet.busy) return;
    var method = walletMethod();
    var price = Number(wallet.price);
    if (!method) {
      wallet.error = 'روش پرداخت را انتخاب کنید.';
      paintWallet();
      return;
    }
    var min = Math.max(method.min, wallet.debt);
    if (!price || price < min || (method.max > 0 && price > method.max)) {
      wallet.error = 'مبلغ باید بین ' + fmt(min) + ' تا ' + (method.max > 0 ? fmt(method.max) : 'بدون محدودیت') + ' تومان باشد.';
      paintWallet();
      return;
    }
    wallet.busy = true;
    wallet.error = '';
    paintWallet();
    try {
      var res = await apiPost('wallet_topup', { price: price, method: method.id });
      var obj = res.obj || {};
      if (obj.type === 'cart') {
        haptic('success');
        wallet.cart = {
          order_id: String(obj.order_id || ''),
          price: Number(obj.price || price),
          card_number: String(obj.card_number || ''),
          name_card: String(obj.name_card || ''),
          bot_username: String(obj.bot_username || '')
        };
        wallet.receipt = { preview: '', busy: false, sent: false, error: '' };
        wallet.busy = false;
        paintWallet();
        return;
      }
      haptic('success');
      wallet = null;
      closeSheet();
      toast(obj.type === 'redirect' ? 'برای هماهنگی پرداخت، گفتگو با پشتیبانی باز شد.' : 'لینک پرداخت باز شد؛ پس از پرداخت، موجودی به‌روز می‌شود.');
      window.setTimeout(refreshData, 1200);
      openLink(obj.url);
    } catch (error) {
      haptic('error');
      if (!wallet) return;
      wallet.busy = false;
      wallet.error = error.message;
      paintWallet();
    }
  }

  async function submitReceipt() {
    if (!wallet || !wallet.cart || !wallet.receipt || wallet.receipt.busy) return;
    if (!wallet.receipt.preview) return;
    wallet.receipt.busy = true;
    wallet.receipt.error = '';
    paintWallet();
    try {
      await apiPost('wallet_receipt', { order_id: wallet.cart.order_id, image: wallet.receipt.preview });
      haptic('success');
      wallet.receipt.busy = false;
      wallet.receipt.sent = true;
      wallet.receipt.preview = '';
      paintWallet();
      watchOrder({ order_id: wallet.cart.order_id, kind: 'topup' });
      window.setTimeout(refreshData, 1500);
    } catch (error) {
      haptic('error');
      if (!wallet || !wallet.receipt) return;
      wallet.receipt.busy = false;
      wallet.receipt.error = error.message;
      paintWallet();
    }
  }

  /* ---------- Test account ---------- */

  function testPanel() {
    if (!testFlow || !testFlow.panels) return null;
    for (var i = 0; i < testFlow.panels.length; i++) {
      if (testFlow.panels[i].id === testFlow.panelId) return testFlow.panels[i];
    }
    return null;
  }

  async function openTestSheet() {
    haptic('light');
    testFlow = { loading: true, panels: [], limit: 0, isAdmin: false, enabled: true, phoneRequired: false, botUsername: '', panelId: '', username: '', error: '', busy: false };
    paintTest();
    try {
      var res = await apiGet('test_info');
      if (!testFlow) return;
      var info = (res && res.obj) || {};
      testFlow.loading = false;
      testFlow.panels = Array.isArray(info.panels) ? info.panels : [];
      testFlow.limit = Number(info.limit || 0);
      testFlow.isAdmin = !!info.is_admin;
      testFlow.enabled = info.enabled !== false;
      testFlow.phoneRequired = !!info.phone_required;
      testFlow.botUsername = String(info.bot_username || '');
      if (!testFlow.enabled) {
        testFlow.error = 'دریافت اکانت تست در حال حاضر غیرفعال است.';
      } else if (!testFlow.panels.length) {
        testFlow.error = 'سرویس تست در حال حاضر غیرفعال است.';
      } else if (testFlow.limit <= 0 && !testFlow.isAdmin) {
        testFlow.error = 'محدودیت دریافت اکانت تست شما به پایان رسیده است.';
      } else {
        testFlow.panelId = testFlow.panels[0].id;
      }
    } catch (error) {
      if (!testFlow) return;
      testFlow.loading = false;
      testFlow.error = error.message;
    }
    paintTest();
  }

  function paintTest() {
    if (!testFlow) return;
    var html = '<div class="sheet-grip"></div><b class="sheet-title">اکانت تست رایگان</b>';
    if (testFlow.loading) {
      html += '<div class="center-box small"><span class="spinner"></span><p class="mut">در حال بررسی وضعیت…</p></div>';
    } else if (!testFlow.enabled || !testFlow.panels.length || (testFlow.limit <= 0 && !testFlow.isAdmin)) {
      html += '<p class="mut">' + esc(testFlow.error || 'اکانت تست در دسترس نیست.') + '</p>' +
        '<div class="sheet-actions"><button class="btn ghost" id="test-cancel">بستن</button></div>';
    } else if (testFlow.phoneRequired) {
      html += '<p class="mut tiny">یک سرویس آزمایشی رایگان برای تست کیفیت اتصال دریافت کنید.</p>' +
        '<p class="pay-direct-note">برای دریافت اکانت تست، ابتدا شماره تلفن خود را تأیید کنید. دکمهٔ زیر را بزنید و شماره را در چت ربات ارسال کنید؛ سپس به اینجا برگردید.</p>' +
        (testFlow.error ? '<p class="buy-error">' + esc(testFlow.error) + '</p>' : '') +
        '<div class="sheet-actions"><button class="btn ghost" id="test-cancel">بستن</button>' +
        '<button class="btn primary" id="test-phone"' + (testFlow.botUsername ? '' : ' disabled') + '>تأیید شماره در ربات</button></div>';
    } else {
      var panel = testPanel();
      html += '<p class="mut tiny">یک سرویس آزمایشی رایگان برای تست کیفیت اتصال دریافت کنید.</p>' +
        '<div class="sheet-row"><span class="mut">مدت اعتبار</span><b>' + fmt(panel ? panel.hours : 0) + ' ساعت</b></div>' +
        '<div class="sheet-row"><span class="mut">حجم سرویس</span><b>' + fmt(panel ? panel.volume_mb : 0) + ' مگابایت</b></div>' +
        (testFlow.panels.length > 1
          ? '<div class="chips">' + testFlow.panels.map(function (item) {
              return '<button type="button" class="chip-btn' + (item.id === testFlow.panelId ? ' on' : '') + '" data-tpanel="' + esc(item.id) + '">' + esc(item.name) + '</button>';
            }).join('') + '</div>'
          : '') +
        (panel && panel.need_username
          ? '<label class="field"><span>نام کاربری سرویس</span><input id="test-username" dir="ltr" value="' +
            esc(testFlow.username) + '" placeholder="مثلاً mers_test"></label>'
          : '') +
        '<div class="sheet-row"><span class="mut">سهمیه باقی‌مانده</span><span>' + (testFlow.isAdmin ? 'نامحدود (مدیر)' : fmt(testFlow.limit) + ' اکانت') + '</span></div>' +
        (testFlow.error ? '<p class="buy-error">' + esc(testFlow.error) + '</p>' : '') +
        '<div class="sheet-actions"><button class="btn ghost" id="test-cancel"' + (testFlow.busy ? ' disabled' : '') + '>انصراف</button>' +
        '<button class="btn primary" id="test-get"' + (testFlow.busy ? ' disabled' : '') + '>' +
          (testFlow.busy ? 'در حال ساخت…' : 'دریافت اکانت تست') + '</button></div>';
    }
    mountSheet(html);
    var cancel = qs('#test-cancel');
    if (cancel) cancel.addEventListener('click', function () { testFlow = null; closeSheet(); });
    var input = qs('#test-username');
    if (input) input.addEventListener('input', function () { testFlow.username = input.value; });
    var submit = qs('#test-get');
    if (submit) submit.addEventListener('click', submitTest);
    var phone = qs('#test-phone');
    if (phone) phone.addEventListener('click', function () {
      if (testFlow.botUsername) openLink('https://t.me/' + testFlow.botUsername);
    });
    document.querySelectorAll('[data-tpanel]').forEach(function (button) {
      button.addEventListener('click', function () {
        testFlow.panelId = button.getAttribute('data-tpanel');
        testFlow.error = '';
        paintTest();
      });
    });
  }

  async function submitTest() {
    if (!testFlow || testFlow.busy) return;
    var panel = testPanel();
    if (!panel) return;
    if (panel.need_username && !/^[a-z][a-z\d_]{2,32}$/i.test(testFlow.username.trim())) {
      testFlow.error = 'نام کاربری باید با حرف شروع شود و 3 تا 33 کاراکتر باشد.';
      paintTest();
      return;
    }
    testFlow.busy = true;
    testFlow.error = '';
    paintTest();
    try {
      var body = { country_id: panel.id };
      if (panel.need_username) body.custom_username = testFlow.username.trim();
      await apiPost('test_purchase', body);
      haptic('success');
      testFlow = null;
      closeSheet();
      toast('اکانت تست با موفقیت ساخته شد.');
      refreshData();
      go('services');
    } catch (error) {
      haptic('error');
      if (!testFlow) return;
      testFlow.busy = false;
      testFlow.error = error.message;
      paintTest();
    }
  }

  /* ---------- Help ---------- */

  function helpIcon(type) {
    return icon(type === 'video' ? 'play' : (type === 'document' ? 'file' : (type === 'photo' ? 'image' : 'book')));
  }

  function helpAppsHtml(apps) {
    var links = (apps || []).filter(function (app) { return /^https?:\/\//i.test(String(app.link || '')); });
    if (!links.length) return '';
    return sectionTitle('دانلود برنامه', 'برای اتصال، یکی از برنامه‌ها را نصب کنید') +
      '<div class="app-grid">' + links.map(function (app) {
        return '<button type="button" class="app-link" data-open="' + esc(app.link) + '">' +
          '<span class="app-ic">' + icon('download') + '</span><span><b>' + esc(app.name) + '</b><small>دریافت و نصب</small></span></button>';
      }).join('') + '</div>';
  }

  function helpBack(label) {
    return '<button type="button" class="btn ghost help-back" data-nav="' + (location.hash.indexOf('help/') !== -1 ? 'help' : 'home') + '">' + label + '</button>';
  }

  function helpDownloadContext(text) {
    return /(دانلود|دریافت|نصب|download|apk|play\.google|apps\.apple|github\.com)/i.test(String(text || ''));
  }

  function toLatinDigits(value) {
    return String(value == null ? '' : value)
      .replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
      .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); });
  }

  function toPersianDigits(value) {
    return String(value == null ? '' : value)
      .replace(/[0-9]/g, function (d) { return String.fromCharCode(0x06F0 + Number(d)); });
  }

  function isPersianNumber(value) {
    return /[\u06F0-\u06F9\u0660-\u0669]/.test(String(value || ''));
  }

  // Turns a raw URL into a readable label for the button.
  function helpLinkLabel(href) {
    var host = String(href || '').replace(/^https?:\/\//i, '').split('/')[0].replace(/^www\./i, '').toLowerCase();
    if (/play\.google/.test(host)) return 'دریافت از Google Play';
    if (/apps\.apple|itunes\.apple/.test(host)) return 'دریافت از App Store';
    if (/github\.com/.test(host)) return 'دریافت از GitHub';
    if (/^t\.me$|telegram/.test(host)) return 'باز کردن در تلگرام';
    if (/youtu\.be|youtube\.com/.test(host)) return 'تماشای ویدیو';
    return 'باز کردن ' + host;
  }

  // Every link inside a tutorial becomes a tap target, never bare text.
  function styleHelpLinks(body) {
    if (!body || !body.querySelectorAll) return;
    body.querySelectorAll('a[href]').forEach(function (link) {
      var href = link.getAttribute('href') || '';
      if (!/^https?:\/\//i.test(href)) return;
      var text = String(link.textContent || '').trim();
      if (!text || /^https?:\/\//i.test(text)) link.textContent = helpLinkLabel(href);
      link.classList.add('help-inline-btn');
      var parent = link.parentElement;
      if (!parent || parent === body) return;
      var onlyLink = parent.textContent.replace(/\s+/g, ' ').trim() === String(link.textContent).replace(/\s+/g, ' ').trim();
      if (onlyLink && !parent.querySelector('img, video')) link.classList.add('block');
    });
  }

  // Admins usually paste download links as plain text. Telegram auto-links them in the
  // bot, so the Mini App has to do the same or they end up as dead text.
  function linkifyHelpBody(body) {
    if (!body || !body.querySelectorAll) return;
    var walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT), nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) {
      var parent = node.parentElement;
      if (!parent || !node.nodeValue || !/https?:\/\//i.test(node.nodeValue)) return;
      if (parent.closest('a, code, pre, bdi, .help-step-number')) return;
      var context = (parent.closest('p, li, div') || body).textContent || '';
      var re = /https?:\/\/[^\s<>"']+/gi, match, last = 0, found = false;
      var fragment = document.createDocumentFragment();
      while ((match = re.exec(node.nodeValue))) {
        var url = match[0].replace(/[.,;:!?،؛؟)\]}»”'"]+$/, '');
        var host = url.replace(/^https?:\/\//i, '').split('/')[0];
        if (host.indexOf('.') === -1 || host.length < 4) continue;
        found = true;
        if (match.index > last) fragment.appendChild(document.createTextNode(node.nodeValue.slice(last, match.index)));
        var anchor = document.createElement('a');
        anchor.setAttribute('href', url);
        anchor.setAttribute('dir', 'ltr');
        anchor.setAttribute('rel', 'noopener noreferrer');
        anchor.textContent = url;
        if (helpDownloadContext(context)) anchor.className = 'help-inline-btn';
        fragment.appendChild(anchor);
        last = match.index + url.length;
      }
      if (!found) return;
      if (last < node.nodeValue.length) fragment.appendChild(document.createTextNode(node.nodeValue.slice(last)));
      node.parentNode.replaceChild(fragment, node);
    });
  }

  function decorateHelpBody(body) {
    if (!body) return;
    linkifyHelpBody(body);
    var blocks = Array.prototype.slice.call(body.querySelectorAll('p, li'));
    if (!blocks.length) {
      var sourceNodes = Array.prototype.slice.call(body.childNodes);
      var hasBreaks = sourceNodes.some(function (node) { return node.nodeName === 'BR' || (node.nodeType === 3 && /\r?\n/.test(node.nodeValue)); });
      if (hasBreaks) {
        var lines = [], line = document.createElement('p');
        function finishLine() { if (line.textContent.trim() || line.querySelector('*')) lines.push(line); line = document.createElement('p'); }
        sourceNodes.forEach(function (node) {
          if (node.nodeName === 'BR') { finishLine(); return; }
          if (node.nodeType === 3 && /\r?\n/.test(node.nodeValue)) {
            var parts = node.nodeValue.split(/\r?\n/);
            parts.forEach(function (part, index) { if (part) line.appendChild(document.createTextNode(part)); if (index < parts.length - 1) finishLine(); });
          } else line.appendChild(node.cloneNode(true));
        });
        finishLine();
        if (lines.length) { body.replaceChildren.apply(body, lines); blocks = lines; }
      }
    }
    if (!blocks.length && body.children.length) blocks = Array.prototype.slice.call(body.children);
    var stepCounter = 0;
    var persianNumbers = false;
    blocks.forEach(function (block) {
      if (block.closest('pre, blockquote')) return;
      var walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      var first = walker.nextNode();
      if (!first) return;
      var value = first.nodeValue || '';
      var digits = '0-9\\u06F0-\\u06F9\\u0660-\\u0669';
      var numbered = value.match(new RegExp('^\\s*\\(\\s*([' + digits + ']{1,2})\\s*\\)\\s*')) ||
        value.match(new RegExp('^\\s*([' + digits + ']{1,2})\\s*[.)\\-–—:]\\s*(?![' + digits + '])'));
      var bullet = numbered ? null : value.match(/^\s*[•▪●◦‣·*\-–—]\s+/);
      var label = null;
      if (numbered) {
        label = numbered[1];
        persianNumbers = persianNumbers || isPersianNumber(label);
        first.nodeValue = value.slice(numbered[0].length);
        stepCounter = Number(toLatinDigits(label)) || (stepCounter + 1);
      } else if (bullet) {
        stepCounter += 1;
        label = persianNumbers ? toPersianDigits(stepCounter) : String(stepCounter);
        first.nodeValue = value.slice(bullet[0].length);
      }
      if (!label) {
        block.classList.add('help-intro');
        return;
      }
      first.nodeValue = String(first.nodeValue || '').replace(/^\s+/, '');
      block.classList.add('help-step');
      var number = document.createElement('span');
      number.className = 'help-step-number';
      number.textContent = label;
      var copy = document.createElement('div');
      copy.className = 'help-step-copy';
      while (block.firstChild) copy.appendChild(block.firstChild);
      block.appendChild(number);
      block.appendChild(copy);
    });
    var walker2 = document.createTreeWalker(body, NodeFilter.SHOW_TEXT), nodes = [];
    while (walker2.nextNode()) nodes.push(walker2.currentNode);
    nodes.forEach(function (node) {
      if (!node.parentNode || node.parentElement.closest('a, code, pre, bdi, .help-step-number')) return;
      var value = node.nodeValue, re = /([A-Za-z][A-Za-z0-9._+:/-]*(?:\s+[A-Za-z][A-Za-z0-9._+:/-]*)*)/g;
      var match, last = 0, fragment = document.createDocumentFragment(), found = false;
      while ((match = re.exec(value))) {
        if (match.index > last) fragment.appendChild(document.createTextNode(value.slice(last, match.index)));
        var bdi = document.createElement('bdi'); bdi.className = 'help-ltr'; bdi.setAttribute('dir', 'ltr'); bdi.textContent = match[0]; fragment.appendChild(bdi);
        last = re.lastIndex; found = true;
      }
      if (found) { if (last < value.length) fragment.appendChild(document.createTextNode(value.slice(last))); node.parentNode.replaceChild(fragment, node); }
    });
  }
  function safeHelpHtml(html) {
    return String(html || '')
      .replace(/<\s*(script|iframe|object|embed|style|link|meta)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
      .replace(/<\s*(script|iframe|object|embed|style|link|meta)\b[^>]*>/gi, '')
      .replace(/\s+on[a-z]+\s*=\s*(".*?"|'.*?'|[^\s>]+)/gi, '')
      .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1=$2#$2');
  }

  async function apiBlobUrl(url, retry) {
    var response = await fetch(url, { headers: { Authorization: 'Bearer ' + token() } });
    if (response.status === 401 && retry !== false) {
      await refreshSession();
      return apiBlobUrl(url, false);
    }
    if (!response.ok) throw new Error('Media not available');
    return URL.createObjectURL(await response.blob());
  }

  async function renderHelp(category) {
    content.innerHTML = '<div class="page">' + skeletonList(4) + '</div>';
    try {
      helpData = (await apiGet('help_info')).obj || {};
      paintHelp(category || helpCategory);
    } catch (error) {
      content.innerHTML = '<div class="page">' + errorBox(error.message) +
        helpBack('بازگشت') + '</div>';
      var retry = qs('[data-reload]');
      if (retry) retry.addEventListener('click', function () { renderHelp(); });
    }
  }

  function paintHelp(category) {
    var obj = helpData || {};
    var useCategories = obj.categories === true;
    var items = Array.isArray(obj.items) ? obj.items : [];
    var categories = [];
    items.forEach(function (item) {
      if (item.category && categories.indexOf(item.category) === -1) categories.push(item.category);
    });
    var requestedCategory = category || helpCategory;
    var current = useCategories
      ? (categories.indexOf(requestedCategory) !== -1 ? requestedCategory : (categories[0] || ''))
      : '';
    helpCategory = current;
    var list = useCategories ? items.filter(function (item) { return item.category === current; }) : items;
    var apps = Array.isArray(obj.apps) ? obj.apps : [];
    var html = '<div class="page help-page">' +
      '<section class="help-hero"><span class="help-hero-ic">' + icon('book') + '</span><h2>آموزش اتصال</h2>' +
      '<p class="mut">نصب برنامه و اتصال، گام‌به‌گام</p></section>';
    if (useCategories && categories.length) {
      html += '<div class="chips help-cats">' + categories.map(function (name) {
        return '<button type="button" class="chip-btn' + (name === current ? ' on' : '') +
          '" data-help-cat="' + esc(name) + '">' + esc(name) + '</button>';
      }).join('') + '</div>';
    }
    html += helpAppsHtml(apps);
    if (list.length) {
      html += sectionTitle(current || 'آموزش‌ها', 'برای مشاهده روی هر مورد بزنید') +
        '<div class="list">' + list.map(function (item) {
          return '<button type="button" class="card help-item" data-help-id="' + esc(item.id) + '">' +
            '<span class="help-ic">' + helpIcon(item.media) + '</span>' +
            '<span class="help-text"><b>' + esc(item.name) + '</b><small class="mut">' +
            (item.media === 'video' ? 'ویدیو آموزشی' : (item.media === 'document' ? 'فایل آموزشی' : (item.media === 'photo' ? 'آموزش با تصویر' : 'متن آموزشی'))) +
            '</small></span><span class="help-arrow">‹</span></button>';
        }).join('') + '</div>';
    } else if (!apps.length) {
      html += emptyBox('آموزشی ثبت نشده است', 'به‌زودی آموزش‌ها اینجا اضافه می‌شود.');
    }
    content.innerHTML = html + helpBack('بازگشت') + '</div>';
  }

  async function renderHelpDetail(id) {
    content.innerHTML = '<div class="page">' + skeletonList(3) + '</div>';
    var obj;
    try {
      obj = (await apiGet('help_detail', { help_id: id })).obj || {};
    } catch (error) {
      content.innerHTML = '<div class="page">' + errorBox(error.message) + helpBack('بازگشت به آموزش‌ها') + '</div>';
      var retry = qs('[data-reload]');
      if (retry) retry.addEventListener('click', function () { renderHelpDetail(id); });
      return;
    }
    var description = String(obj.description || '').trim();
    var linkOnly = /^https?:\/\/\S+$/i.test(description);
    var media = obj.media || null;
    var mediaHtml = '';
    if (media) {
      if (media.type === 'photo') {
        mediaHtml = '<div class="help-media" id="help-media"><img alt="' + esc(obj.name) + '"></div>';
      } else if (media.type === 'video') {
        mediaHtml = '<div class="help-media help-video-wrap" id="help-media"><video controls playsinline preload="metadata"></video></div>';
      } else if (media.type === 'document') {
        mediaHtml = '<a class="btn primary help-file" id="help-media" href="#" download><span>دانلود فایل آموزش</span></a>';
      }
    }
    content.innerHTML = '<div class="page help-page">' +

      '<section class="help-detail-head"><span class="help-hero-ic">' + helpIcon(media ? media.type : '') + '</span>' +
      '<h2>' + esc(obj.name) + '</h2></section>' + mediaHtml +
      (description ? (linkOnly
        ? '<button type="button" class="btn primary help-link-btn" data-open="' + esc(description) + '">باز کردن لینک آموزش</button>'
        : '<div class="card help-body">' + safeHelpHtml(description) + '</div>') : '') +
      helpAppsHtml(obj.apps) + helpBack('بازگشت به آموزش‌ها') + '</div>';
    var body = qs('.help-body');
    if (body) {
      decorateHelpBody(body);
      styleHelpLinks(body);
      body.addEventListener('click', function (event) {
        var link = event.target.closest('a[href]');
        if (link && /^https?:\/\//i.test(link.getAttribute('href'))) {
          event.preventDefault();
          openLink(link.getAttribute('href'));
        }
      });
    }
    if (media) attachHelpMedia(media);
  }

  async function attachHelpMedia(media) {
    var box = qs('#help-media');
    if (!box) return;
    try {
      var url = await apiBlobUrl(media.url);
      if (media.type === 'document') {
        box.href = url;
        box.download = 'help-file';
      } else {
        var element = box.querySelector('img, video');
        if (!element) return;
        element.src = url;
        if (media.type === 'photo') element.addEventListener('load', function () { box.classList.add('ready'); });
        else element.addEventListener('loadedmetadata', function () { box.classList.add('ready'); });
      }
    } catch (error) {
      var username = state.config && state.config.bot_username ? state.config.bot_username : 'mersyar_bot';
      box.outerHTML = '<button type="button" class="btn ghost help-media-fallback" data-open="https://t.me/' +
        esc(username) + '">مشاهده آموزش در ربات</button>';
    }
  }

  /* ---------- Extra volume ---------- */

  function openVolumeSheet(username, volume) {
    haptic('light');
    volumeFlow = {
      loading: true, error: '', username: username, pricePerGb: 0, balance: 0,
      directPay: false, volume: Number(volume) > 0 ? Number(volume) : 10,
      busy: false, buyError: '', paintedState: ''
    };
    paintVolumeSheet();
    loadVolumeInfo();
  }

  async function loadVolumeInfo() {
    if (!volumeFlow) return;
    var username = volumeFlow.username;
    try {
      var res = await apiGet('extra_info', { username: username });
      if (!volumeFlow || volumeFlow.username !== username) return;
      var obj = res.obj || {};
      volumeFlow.loading = false;
      volumeFlow.pricePerGb = Number(obj.price_per_gb || 0);
      volumeFlow.balance = Number(obj.balance || 0);
      volumeFlow.directPay = obj.direct_pay === true;
    } catch (error) {
      if (!volumeFlow) return;
      volumeFlow.loading = false;
      volumeFlow.error = error.message;
    }
    paintVolumeSheet();
  }

  function paintVolumeSheet() {
    closeSheet();
    if (!volumeFlow) return;
    var flow = volumeFlow;
    var html = '<div class="sheet-grip"></div>' +
      '<div class="sheet-head"><b class="sheet-title">خرید حجم اضافه</b><span class="mut tiny" dir="ltr">' + esc(flow.username) + '</span></div>';
    if (flow.loading) {
      html += spinner('در حال دریافت تعرفه حجم…');
    } else if (flow.error) {
      html += '<p class="buy-error">' + esc(flow.error) + '</p>' +
        '<div class="sheet-actions"><button class="btn ghost" id="vol-cancel">بستن</button>' +
        '<button class="btn primary" id="vol-retry">تلاش مجدد</button></div>';
    } else {
      var total = flow.volume * flow.pricePerGb;
      var insufficient = total > flow.balance;
      var canDirectPay = insufficient && flow.directPay;
      flow.paintedState = insufficient ? (canDirectPay ? 'direct' : 'topup') : 'wallet';
      html += '<p class="mut tiny">حجم به همین سرویس اضافه می‌شود؛ نام کاربری و لینک اشتراک تغییر نمی‌کند.</p>' +
        '<div class="vol-stepper">' +
          '<button type="button" class="vol-step" data-vol-step="-1" aria-label="کاهش">−</button>' +
          '<label class="vol-field"><input type="number" id="vol-input" inputmode="numeric" min="1" step="1" value="' + flow.volume + '"><small class="mut">گیگابایت</small></label>' +
          '<button type="button" class="vol-step" data-vol-step="1" aria-label="افزایش">+</button>' +
        '</div>' +
        '<div class="chips vol-chips">' + [5, 10, 20, 50, 100].map(function (value) {
          return '<button type="button" class="chip-btn' + (value === flow.volume ? ' on' : '') + '" data-vol="' + value + '">' + fmt(value) + ' گیگ</button>';
        }).join('') + '</div>' +
        '<div class="sheet-row"><span class="mut">تعرفه هر گیگ</span><span>' + toman(flow.pricePerGb) + '</span></div>' +
        '<div class="sheet-row"><span class="mut">موجودی کیف پول</span><span>' + toman(flow.balance) + '</span></div>' +
        '<div class="sheet-row"><span class="mut">مبلغ خرید حجم</span><b id="vol-total">' + toman(total) + '</b></div>' +
        (canDirectPay ? '<div class="sheet-row"><span class="mut">مبلغ قابل پرداخت</span><b id="vol-diff">' + toman(total - flow.balance) + '</b></div>' : '') +
        (insufficient ? '<p class="mut tiny">' + (canDirectPay
          ? 'موجودی کیف پول کافی نیست؛ تفاوت مبلغ را همین‌جا پرداخت کنید.'
          : 'موجودی کافی نیست؛ ابتدا کیف پول را شارژ کنید.') + '</p>' : '') +
        (flow.buyError ? '<p class="buy-error">' + esc(flow.buyError) + '</p>' : '') +
        '<div class="sheet-actions"><button class="btn ghost" id="vol-cancel"' + (flow.busy ? ' disabled' : '') + '>انصراف</button>' +
        (insufficient && !canDirectPay
          ? '<button class="btn primary" id="vol-topup">شارژ کیف پول</button>'
          : '<button class="btn primary" id="vol-submit"' + (flow.busy ? ' disabled' : '') + '>' +
            (flow.busy ? 'در حال انجام…' : (canDirectPay ? 'پرداخت و خرید حجم' : 'خرید حجم')) + '</button>') + '</div>';
    }
    var overlay = document.createElement('div');
    overlay.className = 'sheet-back';
    overlay.id = 'sheet-back';
    overlay.innerHTML = '<div class="sheet" id="sheet">' + html + '</div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) closeSheet();
    });
    var cancel = qs('#vol-cancel');
    if (cancel) cancel.addEventListener('click', function () { volumeFlow = null; closeSheet(); });
    var retry = qs('#vol-retry');
    if (retry) retry.addEventListener('click', function () {
      flow.loading = true;
      flow.error = '';
      paintVolumeSheet();
      loadVolumeInfo();
    });
    var topup = qs('#vol-topup');
    if (topup) topup.addEventListener('click', function () {
      volumeFlow = null;
      closeSheet();
      openWalletSheet();
    });
    var submit = qs('#vol-submit');
    if (submit) submit.addEventListener('click', submitVolume);
    document.querySelectorAll('[data-vol]').forEach(function (button) {
      button.addEventListener('click', function () {
        flow.volume = Number(button.getAttribute('data-vol'));
        flow.buyError = '';
        paintVolumeSheet();
      });
    });
    document.querySelectorAll('[data-vol-step]').forEach(function (button) {
      button.addEventListener('click', function () {
        var step = Number(button.getAttribute('data-vol-step'));
        flow.volume = Math.min(100000, Math.max(1, flow.volume + step));
        flow.buyError = '';
        paintVolumeSheet();
      });
    });
    var input = qs('#vol-input');
    if (input) {
      input.addEventListener('input', function () {
        flow.volume = Math.min(100000, Math.max(1, Math.floor(Number(input.value) || 1)));
        updateVolumeTotals();
      });
      input.addEventListener('blur', function () { input.value = flow.volume; });
    }
  }

  function updateVolumeTotals() {
    if (!volumeFlow) return;
    var flow = volumeFlow;
    var total = flow.volume * flow.pricePerGb;
    var insufficient = total > flow.balance;
    var state = insufficient ? (flow.directPay ? 'direct' : 'topup') : 'wallet';
    if (state !== flow.paintedState) {
      paintVolumeSheet();
      return;
    }
    var totalEl = qs('#vol-total');
    if (totalEl) totalEl.textContent = toman(total);
    var diff = qs('#vol-diff');
    if (diff) diff.textContent = toman(total - flow.balance);
    document.querySelectorAll('[data-vol]').forEach(function (button) {
      button.classList.toggle('on', Number(button.getAttribute('data-vol')) === flow.volume);
    });
  }

  async function submitVolume() {
    if (!volumeFlow || volumeFlow.busy) return;
    var flow = volumeFlow;
    flow.busy = true;
    flow.buyError = '';
    paintVolumeSheet();
    try {
      var res = await apiPost('extra_buy', { username: flow.username, volume: flow.volume });
      if (res && res.requires_payment && res.payment) {
        var payment = res.payment;
        var methods = Array.isArray(payment.methods) ? payment.methods : [];
        if (!methods.length) throw new Error('در حال حاضر روش پرداخت فعالی موجود نیست.');
        volumeFlow = null;
        extendFlow = {
          pay: {
            kind: 'volume',
            amount: Number(payment.amount || 0),
            price: Number(payment.price || 0),
            balance: Number(payment.balance || 0),
            username: payment.username || flow.username,
            volume: Number(payment.volume || flow.volume),
            methods: methods,
            method: methods[0].id,
            busy: false,
            error: '',
            cart: null,
            receipt: { preview: '', busy: false, sent: false, error: '' },
            onBack: function () { openVolumeSheet(payment.username || flow.username, payment.volume || flow.volume); }
          }
        };
        haptic('light');
        paintRenewPaySheet();
        return;
      }
      var username = flow.username;
      volumeFlow = null;
      extendFlow = null;
      closeSheet();
      haptic('success');
      toast('حجم با موفقیت اضافه شد.');
      refreshData();
      if (parseRoute().name === 'service') renderServiceDetail(username);
    } catch (error) {
      haptic('error');
      if (!volumeFlow) return;
      volumeFlow.busy = false;
      volumeFlow.buyError = error.message;
      paintVolumeSheet();
    }
  }

  /* ---------- Renewal ---------- */

  function openRenewSheet(username) {
    haptic('light');
    extendFlow = {
      loading: true, error: '', username: username, products: [], balance: 0, directPay: false,
      selected: '', currentCode: '', current: null, busy: false, buyError: '', pay: null,
      categoryId: 0, timeDay: -1, categories: [], durations: [], currentPlan: null, renewCurrent: false
    };
    paintRenewSheet();
    loadRenewInfo();
  }

  async function loadRenewInfo() {
    if (!extendFlow) return;
    var username = extendFlow.username;
    try {
      var res = await apiGet('extend_info', { username: username, category_id: extendFlow.categoryId || '', time_range_day: extendFlow.timeDay });
      if (!extendFlow || extendFlow.username !== username) return;
      var obj = res.obj || {};
      extendFlow.loading = false;
      extendFlow.products = Array.isArray(obj.products) ? obj.products : [];
      extendFlow.balance = Number(obj.balance || 0);
      extendFlow.directPay = obj.direct_pay === true;
      extendFlow.currentCode = String(obj.current_code_product || '');
      extendFlow.current = obj.current || null;
      extendFlow.categories = Array.isArray(obj.categories) ? obj.categories : [];
      extendFlow.durations = Array.isArray(obj.durations) ? obj.durations : [];
      extendFlow.currentPlan = obj.renew_current || null;
      if (extendFlow.currentCode) {
        var currentIndex = -1;
        for (var i = 0; i < extendFlow.products.length; i++) {
          if (String(extendFlow.products[i].code_product) === extendFlow.currentCode) {
            currentIndex = i;
            break;
          }
        }
        if (currentIndex > 0) {
          var currentProduct = extendFlow.products.splice(currentIndex, 1)[0];
          extendFlow.products.unshift(currentProduct);
        }
      }
      if (extendFlow.products.length && !extendFlow.selected) {
        extendFlow.selected = extendFlow.currentCode || extendFlow.products[0].code_product;
      }
    } catch (error) {
      if (!extendFlow) return;
      extendFlow.loading = false;
      extendFlow.error = error.message;
    }
    paintRenewSheet();
  }

  function renewProduct() {
    if (!extendFlow) return null;
    if (extendFlow.renewCurrent && extendFlow.currentPlan) return extendFlow.currentPlan;
    for (var i = 0; i < extendFlow.products.length; i++) {
      if (extendFlow.products[i].code_product === extendFlow.selected) return extendFlow.products[i];
    }
    return null;
  }

  function paintRenewSheet() {
    closeSheet();
    if (!extendFlow) return;
    var flow = extendFlow;
    var html = '<div class="sheet-grip"></div>' +
      '<div class="sheet-head"><b class="sheet-title">تمدید سرویس</b><span class="mut tiny" dir="ltr">' + esc(flow.username) + '</span></div>';
    if (flow.loading) {
      html += spinner('در حال دریافت پلن‌های تمدید…');
    } else if (flow.error) {
      html += '<p class="buy-error">' + esc(flow.error) + '</p>' +
        '<div class="sheet-actions"><button class="btn ghost" id="renew-cancel">بستن</button>' +
        '<button class="btn primary" id="renew-retry">تلاش مجدد</button></div>';
    } else if ((flow.durations.length || flow.categories.length) && !flow.renewCurrent) {
      var choices = flow.durations.length
        ? flow.durations.map(function (item) {
            return '<button type="button" class="card renew-option" data-renew-day="' + esc(item.day) + '"><b>' + esc(item.name) + '</b><span class="chev">←</span></button>';
          }).join('')
        : flow.categories.map(function (item) {
            return '<button type="button" class="card renew-option" data-renew-category="' + esc(item.id) + '"><b>' + esc(item.name) + '</b><span class="chev">←</span></button>';
          }).join('');
      if (flow.durations.length && flow.currentPlan) {
        choices += '<button type="button" class="card renew-option" data-renew-current="1"><b>تمدید پلن فعلی: ' + esc(flow.currentPlan.name_product) + '</b><span class="chev">←</span></button>';
      }
      html += '<p class="mut tiny">' + (flow.durations.length ? 'مدت اشتراک را مطابق تنظیم ربات انتخاب کنید.' : 'دسته‌بندی را مطابق تنظیم ربات انتخاب کنید.') + '</p>' +
        '<div class="list renew-list">' + choices + '</div>' +
        '<div class="sheet-actions"><button class="btn ghost" id="renew-cancel">بستن</button></div>';
    } else if (!flow.products.length && !flow.currentPlan) {
      html += '<p class="mut">در حال حاضر پلنی برای تمدید این سرویس موجود نیست.</p>' +
        '<div class="sheet-actions"><button class="btn ghost" id="renew-cancel">بستن</button></div>';
    } else {
      var product = renewProduct();
      var insufficient = !!(product && Number(product.price_product) > Number(flow.balance));
      var canDirectPay = insufficient && flow.directPay;
      var diff = insufficient ? Number(product.price_product) - Number(flow.balance) : 0;
      html += '<p class="mut tiny">' +
        (flow.currentCode
          ? 'پلن فعلی شما انتخاب شده است؛ با تمدید، نام کاربری و لینک اشتراک تغییر نمی‌کند.'
          : 'پلن تمدید را انتخاب کنید؛ مبلغ از کیف پول کسر می‌شود.') +
        '</p>' +
        '<div class="list renew-list">' + flow.products.map(function (item) {
          var isCurrent = String(item.code_product) === flow.currentCode;
          return '<button type="button" class="card renew-option' + (flow.selected === item.code_product ? ' on' : '') +
            '" data-renew-code="' + esc(item.code_product) + '">' +
            '<div><b>' + esc(item.name_product) + (isCurrent ? ' <span class="renew-current-tag">پلن فعلی</span>' : '') + '</b><span class="mut tiny">' +
              (Number(item.Service_time) === 0 ? 'زمان نامحدود' : fmt(item.Service_time) + ' روز') + ' — ' +
              (Number(item.Volume_constraint) === 0 ? 'حجم نامحدود' : fmt(item.Volume_constraint) + ' گیگ') + '</span></div>' +
            '<b class="renew-price">' + toman(item.price_product) + '</b>' +
          '</button>';
        }).join('') +
        (flow.currentPlan ? '<button type="button" class="card renew-option' + (flow.renewCurrent ? ' on' : '') + '" data-renew-current="1"><div><b>تمدید پلن فعلی</b><span class="mut tiny">' + esc(flow.currentPlan.name_product) + '</span></div><b class="renew-price">' + toman(flow.currentPlan.price_product) + '</b></button>' : '') +
        '</div>' +
        '<div class="sheet-row"><span class="mut">موجودی کیف پول</span><span>' + toman(flow.balance) + '</span></div>' +
        (canDirectPay
          ? '<div class="sheet-row"><span class="mut">مبلغ قابل پرداخت</span><b>' + toman(diff) + '</b></div>' : '') +
        (insufficient
          ? '<p class="mut tiny">' + (canDirectPay
              ? 'موجودی کیف پول کافی نیست؛ تفاوت مبلغ را همین‌جا پرداخت کنید تا سرویس تمدید شود.'
              : 'موجودی کافی نیست؛ ابتدا کیف پول را شارژ کنید.') + '</p>' : '') +
        (flow.buyError ? '<p class="buy-error">' + esc(flow.buyError) + '</p>' : '') +
        '<div class="sheet-actions"><button class="btn ghost" id="renew-cancel"' + (flow.busy ? ' disabled' : '') + '>انصراف</button>' +
        (insufficient && !canDirectPay
          ? '<button class="btn primary" id="renew-topup">شارژ کیف پول</button>'
          : '<button class="btn primary" id="renew-submit"' + (flow.busy || !flow.selected ? ' disabled' : '') + '>' +
            (flow.busy ? 'در حال تمدید…' : (canDirectPay ? 'پرداخت و تمدید' : (flow.renewCurrent || flow.selected === flow.currentCode ? 'تمدید پلن فعلی' : 'تمدید اشتراک'))) + '</button>') +
        '</div>';
    }
    var overlay = document.createElement('div');
    overlay.className = 'sheet-back';
    overlay.id = 'sheet-back';
    overlay.innerHTML = '<div class="sheet" id="sheet">' + html + '</div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) closeSheet();
    });
    var cancel = qs('#renew-cancel');
    if (cancel) cancel.addEventListener('click', function () { extendFlow = null; closeSheet(); });
    var retry = qs('#renew-retry');
    if (retry) retry.addEventListener('click', function () {
      flow.loading = true;
      flow.error = '';
      paintRenewSheet();
      loadRenewInfo();
    });
    document.querySelectorAll('[data-renew-code]').forEach(function (button) {
      button.addEventListener('click', function () {
        flow.selected = button.getAttribute('data-renew-code');
        flow.renewCurrent = false;
        flow.buyError = '';
        paintRenewSheet();
      });
    });
    document.querySelectorAll('[data-renew-current]').forEach(function (button) {
      button.addEventListener('click', function () {
        if (!flow.currentPlan) return;
        flow.selected = flow.currentPlan.code_product;
        flow.renewCurrent = true;
        flow.buyError = '';
        paintRenewSheet();
      });
    });
    document.querySelectorAll('[data-renew-day]').forEach(function (button) {
      button.addEventListener('click', function () {
        flow.timeDay = Number(button.getAttribute('data-renew-day'));
        flow.loading = true;
        paintRenewSheet();
        loadRenewInfo();
      });
    });
    document.querySelectorAll('[data-renew-category]').forEach(function (button) {
      button.addEventListener('click', function () {
        flow.categoryId = Number(button.getAttribute('data-renew-category'));
        flow.loading = true;
        paintRenewSheet();
        loadRenewInfo();
      });
    });
    var submit = qs('#renew-submit');
    if (submit) submit.addEventListener('click', submitRenew);
    var topup = qs('#renew-topup');
    if (topup) topup.addEventListener('click', function () {
      extendFlow = null;
      closeSheet();
      openWalletSheet();
    });
  }

  async function submitRenew() {
    if (!extendFlow || extendFlow.busy || !extendFlow.selected) return;
    var flow = extendFlow;
    flow.busy = true;
    flow.buyError = '';
    paintRenewSheet();
    try {
      var res = await apiPost('extend_purchase', {
        username: flow.username, code_product: flow.selected,
        category_id: flow.categoryId || '', time_range_day: flow.timeDay,
        renew_current: flow.renewCurrent
      });
      if (res && res.requires_payment && res.payment) {
        var payment = res.payment;
        var methods = Array.isArray(payment.methods) ? payment.methods : [];
        if (!methods.length) throw new Error('در حال حاضر روش پرداخت فعالی موجود نیست.');
        flow.busy = false;
        flow.pay = {
          amount: Number(payment.amount || 0),
          price: Number(payment.price || 0),
          balance: Number(payment.balance || 0),
          username: payment.username || flow.username,
          code_product: payment.code_product || flow.selected,
          category_id: flow.categoryId || '', time_range_day: flow.timeDay,
          renew_current: flow.renewCurrent,
          methods: methods,
          method: methods[0].id,
          busy: false,
          error: '',
          cart: null,
          receipt: { preview: '', busy: false, sent: false, error: '' }
        };
        haptic('light');
        paintRenewPaySheet();
        return;
      }
      haptic('success');
      var username = flow.username;
      extendFlow = null;
      closeSheet();
      toast('سرویس با موفقیت تمدید شد.');
      refreshData();
      var route = parseRoute();
      if (route.name === 'service') renderServiceDetail(username);
      else if (route.name === 'services') loadServices();
    } catch (error) {
      haptic('error');
      if (!extendFlow) return;
      extendFlow.busy = false;
      extendFlow.buyError = error.message;
      paintRenewSheet();
    }
  }

  function paintRenewPaySheet() {
    closeSheet();
    if (!extendFlow || !extendFlow.pay) return;
    var pay = extendFlow.pay;
    var isExtra = pay.kind === 'volume';
    var html = '<div class="sheet-grip"></div>' +
      '<div class="sheet-head"><b class="sheet-title">' + (isExtra ? 'پرداخت خرید حجم' : 'پرداخت تمدید') + '</b><span class="secure-tag">پرداخت امن</span></div>';
    if (pay.cart) {
      var receipt = pay.receipt || {};
      html += '<div class="card-info">' +
        '<div class="ci-row"><span>مبلغ قابل پرداخت</span><b>' + fmt(pay.cart.price) + ' تومان</b></div>' +
        (pay.cart.private_cart
          ? '<div class="ci-row"><span>شماره کارت</span>' +
            (pay.cart.chat_url ? '<button type="button" class="btn receipt-pick" id="renew-card-chat">دریافت از ادمین</button>' : '<b>—</b>') + '</div>'
          : '<div class="ci-row"><span>شماره کارت</span><b class="ci-value">' + esc(pay.cart.card_number) + '</b>' +
            '<button type="button" class="ci-copy" data-copy="' + esc(pay.cart.card_number) + '" data-label="شماره کارت">کپی</button></div>' +
            '<div class="ci-row"><span>به نام</span><b>' + esc(pay.cart.name_card) + '</b></div>') +
        '</div>' +
        (pay.cart.private_cart ? '<p class="pay-direct-note">شماره کارت را از چت خصوصی ادمین بگیرید، واریز کنید و تصویر رسید را همین‌جا ارسال کنید.</p>' : '') +
        '<div class="receipt-box">' +
        '<p class="receipt-hint">پس از واریز، تصویر رسید را همین‌جا ارسال کنید.</p>' +
        '<input type="file" id="renew-receipt-file" accept="image/*" hidden>' +
        (receipt.preview ? '<div class="receipt-preview"><img src="' + receipt.preview + '" alt="رسید"></div>' : '') +
        '<button class="btn receipt-pick" id="renew-receipt-pick"' + (receipt.busy ? ' disabled' : '') + '>' +
        (receipt.preview ? 'تغییر تصویر' : 'انتخاب تصویر رسید') + '</button>' +
        '<button class="btn primary" id="renew-receipt-send"' + (!receipt.preview || receipt.busy || receipt.sent ? ' disabled' : '') + '>' +
        (receipt.sent ? 'رسید ارسال شد' : (receipt.busy ? 'در حال ارسال…' : 'تأیید و ارسال رسید')) + '</button>' +
        (receipt.sent ? '<p class="ok-note">رسید شما ارسال شد؛ پس از تأیید، ' + (isExtra ? 'حجم اضافه می‌شود.' : 'سرویس تمدید می‌شود.') + '</p>' : '') +
        (receipt.error ? '<p class="buy-error">' + esc(receipt.error) + '</p>' : '') +
        '</div>' +
        '<div class="sheet-actions"><button class="btn ghost" id="renew-pay-close">بستن</button>' +
        '<button class="btn ghost" id="renew-pay-bot"' + (pay.cart.bot_username ? '' : ' disabled') + '>ارسال از طریق ربات</button></div>';
    } else {
      html += '<div class="sheet-row"><span class="mut">' + (isExtra ? 'مبلغ خرید حجم' : 'مبلغ تمدید') + '</span><b>' + toman(pay.price) + '</b></div>' +
        (pay.balance > 0 ? '<div class="sheet-row"><span class="mut">موجودی کیف پول</span><span>' + toman(pay.balance) + '</span></div>' : '') +
        '<div class="sheet-row"><span class="mut">مبلغ قابل پرداخت</span><b>' + toman(pay.amount) + '</b></div>' +
        (pay.balance > 0
          ? '<div class="pay-notice"><p>موجودی کیف پول شما <b>' + toman(pay.balance) + '</b> از ' + (isExtra ? 'مبلغ خرید حجم' : 'مبلغ تمدید') + ' کسر می‌شود؛ مابه‌التفاوت <b>' + toman(pay.amount) + '</b> را مستقیم پرداخت می‌کنید تا ' + (isExtra ? 'حجم به همین سرویس اضافه شود.' : 'سرویس با همان نام کاربری و لینک تمدید شود.') + '</p></div>'
          : '<p class="pay-direct-note">پرداخت مستقیم (درگاه یا کارت‌به‌کارت)؛ پس از پرداخت، ' + (isExtra ? 'حجم به همین سرویس اضافه می‌شود.' : 'سرویس با همان نام کاربری و لینک تمدید می‌شود.') + '</p>') +
        '<div class="chips pay-methods">' + pay.methods.map(function (item) {
          return '<button type="button" class="chip-btn' + (pay.method === item.id ? ' on' : '') + '" data-renew-pay-method="' + esc(item.id) + '">' + esc(item.label) + '</button>';
        }).join('') + '</div>' +
        (pay.error ? '<p class="buy-error">' + esc(pay.error) + '</p>' : '') +
        '<div class="sheet-actions"><button class="btn ghost" id="renew-pay-back"' + (pay.busy ? ' disabled' : '') + '>بازگشت</button>' +
        '<button class="btn primary" id="renew-pay-submit"' + (pay.busy || !pay.method ? ' disabled' : '') + '>' +
        (pay.busy ? 'در حال اتصال…' : 'پرداخت') + '</button></div>';
    }
    var overlay = document.createElement('div');
    overlay.className = 'sheet-back';
    overlay.id = 'sheet-back';
    overlay.innerHTML = '<div class="sheet" id="sheet">' + html + '</div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) closeSheet();
    });
    if (pay.cart) {
      var close = qs('#renew-pay-close');
      if (close) close.addEventListener('click', function () { extendFlow = null; closeSheet(); });
      var file = qs('#renew-receipt-file');
      var pick = qs('#renew-receipt-pick');
      if (pick) pick.addEventListener('click', function () { file.click(); });
      if (file) file.addEventListener('change', async function () {
        if (!file.files || !file.files[0]) return;
        try {
          pay.receipt.preview = await readReceipt(file.files[0]);
          pay.receipt.error = '';
        } catch (error) {
          pay.receipt.error = 'خواندن تصویر ممکن نشد.';
        }
        paintRenewPaySheet();
      });
      var send = qs('#renew-receipt-send');
      if (send) send.addEventListener('click', submitRenewReceipt);
      var botBtn = qs('#renew-pay-bot');
      if (botBtn) botBtn.addEventListener('click', function () {
        if (pay.cart.bot_username) openLink('https://t.me/' + pay.cart.bot_username);
      });
      var chatBtn = qs('#renew-card-chat');
      if (chatBtn) chatBtn.addEventListener('click', function () {
        if (pay.cart.chat_url) openLink(pay.cart.chat_url);
      });
    } else {
      var back = qs('#renew-pay-back');
      if (back) back.addEventListener('click', function () {
        if (!extendFlow) return;
        extendFlow.pay = null;
        if (pay.onBack) {
          extendFlow = null;
          pay.onBack();
        } else {
          paintRenewSheet();
        }
      });
      qs('#renew-pay-submit').addEventListener('click', submitRenewPay);
      document.querySelectorAll('[data-renew-pay-method]').forEach(function (button) {
        button.addEventListener('click', function () {
          pay.method = button.getAttribute('data-renew-pay-method');
          pay.error = '';
          paintRenewPaySheet();
        });
      });
    }
  }

  async function submitRenewPay() {
    if (!extendFlow || !extendFlow.pay || extendFlow.pay.busy) return;
    var pay = extendFlow.pay;
    var isExtra = pay.kind === 'volume';
    pay.busy = true;
    pay.error = '';
    paintRenewPaySheet();
    try {
      var body = isExtra
        ? { username: pay.username, volume: pay.volume, method: pay.method }
        : {
            username: pay.username, code_product: pay.code_product, method: pay.method,
            category_id: pay.category_id || '', time_range_day: pay.time_range_day,
            renew_current: pay.renew_current || false
          };
      var res = await apiPost(isExtra ? 'extra_pay' : 'extend_pay', body);
      var obj = res.obj || {};
      if (obj.type === 'cart') {
        pay.cart = obj;
        pay.busy = false;
        pay.receipt = { preview: '', busy: false, sent: false, error: '' };
        watchOrder({ order_id: obj.order_id, username: pay.username, kind: isExtra ? 'volume' : 'extend' });
        paintRenewPaySheet();
        return;
      }
      pay.busy = false;
      haptic('success');
      toast('لینک پرداخت باز شد؛ پس از پرداخت ' + (isExtra ? 'حجم اضافه می‌شود.' : 'سرویس تمدید می‌شود.'));
      if (obj.order_id) watchOrder({ order_id: obj.order_id, username: pay.username, kind: isExtra ? 'volume' : 'extend' });
      extendFlow = null;
      closeSheet();
      if (obj.url) openLink(obj.url);
    } catch (error) {
      pay.busy = false;
      pay.error = error.message;
      haptic('error');
      paintRenewPaySheet();
    }
  }

  async function submitRenewReceipt() {
    if (!extendFlow || !extendFlow.pay || !extendFlow.pay.cart) return;
    var pay = extendFlow.pay;
    var receipt = pay.receipt;
    if (!receipt.preview || receipt.busy) return;
    receipt.busy = true;
    receipt.error = '';
    paintRenewPaySheet();
    try {
      await apiPost('wallet_receipt', { order_id: pay.cart.order_id, image: receipt.preview });
      receipt.sent = true;
      receipt.busy = false;
      watchOrder({ order_id: pay.cart.order_id, username: pay.username, kind: pay.kind === 'volume' ? 'volume' : 'extend' });
      haptic('success');
      paintRenewPaySheet();
    } catch (error) {
      receipt.busy = false;
      receipt.error = error.message;
      haptic('error');
      paintRenewPaySheet();
    }
  }

  /* ---------- Invite friends ---------- */

  async function openInviteSheet() {
    haptic('light');
    try {
      var res = await apiGet('user_info');
      if (res && res.obj) {
        state.info = res.obj;
        updateBalancePill();
      }
    } catch (error) {}
    paintInviteSheet();
  }

  function paintInviteSheet() {
    var info = state.info || {};
    var enabled = !!info.affiliates_enabled;
    var link = enabled && typeof info.invite_link === 'string' ? info.invite_link : '';
    var code = info.codeInvitation || '';
    var body = '';
    if (enabled && link) {
      body =
        '<div class="invite-link-box" dir="ltr">' + esc(link) + '</div>' +
        '<p class="invite-note">این لینک مخصوص شماست؛ با بازکردن آن توسط دوستانتان، زیرمجموعه شما ثبت می‌شود.</p>' +
        '<div class="sheet-actions">' +
          '<button class="btn primary" data-copy="' + esc(link) + '" data-label="لینک دعوت">کپی لینک دعوت</button>' +
          '<button class="btn ghost" id="invite-share">ارسال به دوستان</button>' +
        '</div>';
    } else {
      body = '<div class="invite-off">بخش دعوت دوستان توسط مدیریت ربات غیرفعال شده است.</div>';
    }
    mountSheet(
      '<div class="sheet-head"><b class="sheet-title">دعوت دوستان</b><span class="mut tiny">' + fmt(info.affiliatescount || 0) + ' زیرمجموعه</span></div>' +
      '<div class="invite-sheet">' +
        body +
        '<div class="invite-code-box"><div><small class="mut">کد معرف شما</small><b class="invite-code" dir="ltr">' + esc(code || '—') + '</b></div>' +
          '<button type="button" class="ci-copy" data-copy="' + esc(code) + '" data-label="کد دعوت">کپی</button></div>' +
      '</div>' +
      '<div class="sheet-actions"><button class="btn ghost" id="invite-close">بستن</button></div>'
    );
    qs('#invite-close').addEventListener('click', closeSheet);
    var share = qs('#invite-share');
    if (share) {
      share.addEventListener('click', function () {
        openLink('https://t.me/share/url?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent('به MersConnect بپیوندید'));
      });
    }
  }

  /* ---------- Support center ---------- */

  function supportIcon(name) {
    var icons = {
      headset: '<path d="M4 13a8 8 0 0 1 16 0"/><path d="M5 14v3a2 2 0 0 0 2 2h1v-7H6a1 1 0 0 0-1 1z"/><path d="M19 14v3a2 2 0 0 1-2 2h-1v-7h2a1 1 0 0 1 1 1z"/>',
      refresh: '<path d="M20 11a8 8 0 0 0-14.9-3.5L4 9"/><path d="M4 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 3.5L20 15"/><path d="M20 20v-5h-5"/>',
      close: '<path d="M6 6l12 12M18 6 6 18"/>',
      image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m4 17 5-5 4 4 3-3 4 4"/>',
      star: '<path d="m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8z"/>',
      book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
      check: '<path d="M4 12.5 9 17.5 20 6.5"/>',
      chat: '<path d="M21 12a8.5 8.5 0 0 1-12.3 7.6L4 21l1.4-4.3A8.5 8.5 0 1 1 21 12z"/>',
      down: '<path d="M12 5v14"/><path d="m6 13 6 6 6-6"/>',
      plus: '<path d="M12 5v14M5 12h14"/>'
    };
    return '<svg class="sup-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (icons[name] || '') + '</svg>';
  }

  function setHtmlIfChanged(el, html) {
    if (!el) return false;
    if (el.__supHtml === html) return false;
    el.innerHTML = html;
    el.__supHtml = html;
    return true;
  }

  function announceSupport(message) {
    var live = qs('#sup-live');
    if (live) live.textContent = String(message || '');
  }

  function supportServicePrefill(service) {
    if (!service || !service.username) return '';
    var lines = ['سلام، درباره این سرویس سؤال یا مشکلی دارم:'];
    lines.push('• نام کاربری سرویس: ' + service.username);
    if (service.plan) lines.push('• پلن: ' + service.plan);
    if (service.status) lines.push('• وضعیت سرویس: ' + service.status);
    return lines.join('\n');
  }

  function pickSupportDepartment(words) {
    var depts = (support && support.departments) || [];
    if (!depts.length) return 0;
    var list = Array.isArray(words) ? words : [];
    for (var i = 0; i < list.length; i++) {
      for (var j = 0; j < depts.length; j++) {
        if (String(depts[j].name || '').indexOf(list[i]) !== -1) return depts[j].id;
      }
    }
    return depts[0].id;
  }

  function mergeSupportMessages(existing, incoming) {
    var map = {};
    var maxOrder = 0;
    (existing || []).forEach(function (m) {
      if (m && m.id) map[m.id] = m;
      if (m) maxOrder = Math.max(maxOrder, Number(m.order) || 0);
    });
    (incoming || []).forEach(function (m) {
      if (m) maxOrder = Math.max(maxOrder, Number(m.order) || 0);
    });
    (incoming || []).forEach(function (m) {
      if (!m || !m.id) return;
      if (!(Number(m.order) > 0)) m.order = maxOrder + 1;
      map[m.id] = m;
    });
    var out = Object.keys(map).map(function (key) { return map[key]; });
    out.sort(function (a, b) { return (Number(a.order) || 0) - (Number(b.order) || 0); });
    return out;
  }

  function groupSupportThreads(messages) {
    var map = {};
    var order = [];
    (messages || []).forEach(function (m) {
      var id = m.thread_id || m.id;
      if (!id) return;
      if (!map[id]) {
        map[id] = { id: id, department: '', messages: [], closed: false, rating: null, ratingComment: '', lastIndex: 0 };
        order.push(id);
      }
      var thread = map[id];
      thread.messages.push(m);
      thread.lastIndex = Math.max(thread.lastIndex, Number(m.order) || 0);
      if (m.department) thread.department = m.department;
      if (m.closed) thread.closed = true;
      if (m.rating != null) thread.rating = Number(m.rating);
      if (m.rating_comment) thread.ratingComment = String(m.rating_comment);
    });
    var list = order.map(function (id) { return map[id]; });
    list.forEach(function (thread) {
      thread.messages.sort(function (a, b) { return (Number(a.order) || 0) - (Number(b.order) || 0); });
      thread.latest = thread.messages[thread.messages.length - 1] || null;
      thread.hasUnread = thread.messages.some(function (m) { return !!m.result && !m.seen; });
    });
    list.sort(function (a, b) { return b.lastIndex - a.lastIndex; });
    return list;
  }

  function getSupportThreadFrom(threads, threadId) {
    if (!threadId) return null;
    for (var i = 0; i < threads.length; i++) {
      if (threads[i].id === threadId) return threads[i];
    }
    return null;
  }

  function getSupportThread(threadId) {
    if (!support || !threadId) return null;
    return getSupportThreadFrom(groupSupportThreads(support.messages), threadId);
  }

  function supportThreadStatus(thread) {
    if (thread.closed) return { label: 'بسته شده', tone: 'muted' };
    var pending = thread.messages.some(function (m) { return !m.result; });
    if (pending) return { label: 'در انتظار پاسخ', tone: 'warn' };
    return { label: 'پاسخ داده شده', tone: 'ok' };
  }

  function openSupportSheet(opts) {
    opts = opts || {};
    if (!supportEnabled()) {
      toast('بخش پشتیبانی در حال حاضر غیرفعال است.');
      return;
    }
    haptic('light');
    closeSheet();
    var active = document.activeElement;
    supportReturnFocus = active && typeof active.focus === 'function' ? active : null;
    var service = opts.service && opts.service.username ? opts.service : null;
    support = {
      loading: true, loadingOlder: false, requestBusy: false, loadedOnce: false,
      allLoaded: false, error: '', disabled: false,
      departments: [], messages: [], hasMore: false, dept: 0, draftThread: '',
      text: service ? supportServicePrefill(service) : '',
      sending: false, sendError: '', attach: null,
      helpItems: [], helpLoaded: false,
      service: service, prefillPending: !!service,
      ratingThread: '', rating: 0, ratingComment: '', ratingBusy: false, ratingError: '',
      newNotice: false, forceScrollBottom: false, preserveScroll: false, scrollBottomPending: false
    };
    mountSupportSheet();
    document.body.classList.add('sheet-open');
    bindSupportGlobalKeys();
    renderAllSupport();
    loadSupport(false);
    loadSupportHelp();
    startSupportTimer();
  }

  function closeSupLightbox(refocus) {
    var lightbox = qs('#sup-lightbox');
    if (lightbox) lightbox.remove();
    var trigger = supportLightboxTrigger;
    supportLightboxTrigger = null;
    if (refocus !== false && trigger && document.contains(trigger)) {
      try { trigger.focus({ preventScroll: true }); } catch (error) { try { trigger.focus(); } catch (e2) {} }
    }
  }

  function closeSupportSheet(skipFocus) {
    clearInterval(supportTimer);
    supportTimer = null;
    if (supportKeyHandler) {
      document.removeEventListener('keydown', supportKeyHandler, true);
      supportKeyHandler = null;
    }
    closeSupLightbox(false);
    var overlay = qs('#sheet-back');
    if (overlay && overlay.classList.contains('support-back')) overlay.remove();
    document.body.classList.remove('sheet-open');
    support = null;
    Object.keys(supportMediaCache).forEach(function (key) {
      try { URL.revokeObjectURL(supportMediaCache[key]); } catch (error) {}
    });
    supportMediaCache = {};
    var focusEl = supportReturnFocus;
    supportReturnFocus = null;
    if (!skipFocus && focusEl && document.contains(focusEl) && typeof focusEl.focus === 'function') {
      try { focusEl.focus({ preventScroll: true }); } catch (error) { try { focusEl.focus(); } catch (e2) {} }
    }
  }

  function mountSupportSheet() {
    var previous = qs('#sheet-back');
    if (previous) previous.remove();
    var overlay = document.createElement('div');
    overlay.className = 'sheet-back support-back';
    overlay.id = 'sheet-back';
    var stars = '';
    for (var s = 1; s <= 5; s++) {
      stars += '<button type="button" class="sup-star" role="radio" aria-checked="false" aria-label="امتیاز ' + s + ' از ۵" data-sup-star="' + s + '">' + supportIcon('star') + '</button>';
    }
    overlay.innerHTML =
      '<div class="sheet support-sheet" id="sheet" role="dialog" aria-modal="true" aria-labelledby="support-title" tabindex="-1">' +
        '<div class="sheet-grip" aria-hidden="true"></div>' +
        '<div class="sheet-head sup-head">' +
          '<div class="sup-heading"><span class="sup-head-ic" aria-hidden="true">' + supportIcon('headset') + '</span>' +
            '<div class="sup-heading-text"><b class="sheet-title" id="support-title">پشتیبانی</b><span class="sup-sub" id="sup-sub"></span></div></div>' +
          '<div class="sup-head-actions">' +
            '<button type="button" class="sup-icon-btn" id="sup-new" aria-label="گفتگوی جدید" title="گفتگوی جدید" hidden>' + supportIcon('plus') + '</button>' +
            '<button type="button" class="sup-icon-btn" id="sup-refresh" aria-label="به‌روزرسانی گفتگوها" title="به‌روزرسانی">' + supportIcon('refresh') + '</button>' +
            '<button type="button" class="sup-icon-btn" id="sup-close" aria-label="بستن پشتیبانی" title="بستن">' + supportIcon('close') + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="sup-body">' +
          '<div class="sup-state" id="sup-state"></div>' +
          '<div class="sup-threads" id="sup-threads" role="group" aria-label="گفتگوهای پشتیبانی"></div>' +
          '<div class="sup-convo" id="sup-convo"></div>' +
          '<div class="sup-rate" id="sup-rate" hidden>' +
            '<div class="sup-rate-head"><b>گفتگو بسته شود؟</b><span class="mut tiny">تجربه‌تان از این گفتگو چطور بود؟ (اختیاری)</span></div>' +
            '<div class="sup-stars" role="radiogroup" aria-label="امتیاز به پشتیبانی">' + stars + '</div>' +
            '<label class="field sup-rate-comment"><span class="sr-only">توضیح امتیاز (اختیاری)</span>' +
              '<textarea id="sup-rate-comment" rows="2" maxlength="500" placeholder="توضیح اختیاری درباره کیفیت پشتیبانی…"></textarea></label>' +
            '<div class="sup-compose-error" id="sup-rate-error" hidden></div>' +
            '<div class="sup-rate-actions">' +
              '<button type="button" class="btn ghost" id="sup-rate-cancel">انصراف</button>' +
              '<button type="button" class="btn primary" id="sup-rate-submit">ثبت و بستن گفتگو</button>' +
            '</div>' +
          '</div>' +
          '<div class="sup-help" id="sup-help" hidden></div>' +
          '<div class="sup-composer" id="sup-composer" hidden>' +
            '<div class="sup-attach" id="sup-attach-preview" hidden></div>' +
            '<div class="sup-topics" id="sup-topics" role="group" aria-label="موضوع پیشنهادی" hidden></div>' +
            '<label class="field sup-dept" id="sup-dept-wrap"><span>دپارتمان</span><select id="support-dept"></select></label>' +
            '<label class="field sup-input"><span class="sr-only">متن پیام</span>' +
              '<textarea id="support-text" rows="1" maxlength="2000" placeholder="پیام خود را بنویسید…" enterkeyhint="send" aria-describedby="sup-hint"></textarea>' +
            '</label>' +
            '<div class="sup-compose-foot">' +
              '<div class="sup-compose-tools">' +
                '<button type="button" class="sup-icon-btn sup-attach-btn" id="sup-attach" aria-label="پیوست تصویر" title="پیوست تصویر">' + supportIcon('image') + '</button>' +
                '<span class="sup-counter" id="sup-counter">0/2000</span>' +
              '</div>' +
              '<button type="button" class="btn primary sup-send" id="support-send">ارسال</button>' +
            '</div>' +
            '<p class="sup-hint" id="sup-hint">Ctrl + Enter برای ارسال سریع</p>' +
            '<input type="file" id="sup-file" accept="image/png,image/jpeg,image/webp" hidden>' +
            '<div class="sup-compose-error" id="sup-compose-error" hidden></div>' +
          '</div>' +
          '<div class="sup-closed-note" id="sup-closed-note" hidden>' +
            '<button type="button" class="btn primary" id="sup-new-ticket">شروع گفتگوی جدید</button>' +
          '</div>' +
          '<div class="sr-only" id="sup-live" aria-live="polite"></div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);

    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) closeSupportSheet();
    });
    qs('#sup-close', overlay).addEventListener('click', function () { closeSupportSheet(); });
    qs('#sup-new', overlay).addEventListener('click', function () { selectSupportThread(''); });
    qs('#sup-refresh', overlay).addEventListener('click', function () {
      if (!support || support.requestBusy) return;
      haptic('light');
      loadSupport(false);
    });
    qs('#sup-new-ticket', overlay).addEventListener('click', function () { selectSupportThread(''); });

    qs('#sup-state', overlay).addEventListener('click', function (event) {
      if (event.target.closest('[data-sup-retry]')) { loadSupport(false); return; }
      if (event.target.closest('[data-sup-close-sheet]')) closeSupportSheet();
    });

    qs('#sup-threads', overlay).addEventListener('click', function (event) {
      var btn = event.target.closest('[data-sup-thread]');
      if (!btn || !support) return;
      selectSupportThread(btn.getAttribute('data-sup-thread') || '');
    });

    qs('#sup-convo', overlay).addEventListener('click', function (event) {
      if (!support) return;
      var mediaBtn = event.target.closest('[data-sup-media-id]');
      if (mediaBtn) { openSupportMedia(mediaBtn); return; }
      if (event.target.closest('#sup-older')) { loadSupportOlder(); return; }
      if (event.target.closest('#sup-close-thread')) { openSupportRating(support.draftThread); return; }
      if (event.target.closest('[data-sup-new-ticket]')) { selectSupportThread(''); return; }
      if (event.target.closest('#sup-jump')) { jumpSupportToBottom(); }
    });

    qs('#sup-rate', overlay).addEventListener('click', function (event) {
      if (!support) return;
      var star = event.target.closest('[data-sup-star]');
      if (star) {
        if (support.ratingBusy) return;
        support.rating = Number(star.getAttribute('data-sup-star')) || 0;
        haptic('light');
        renderSupportRate();
        return;
      }
      if (event.target.closest('#sup-rate-cancel')) { cancelSupportRating(); return; }
      if (event.target.closest('#sup-rate-submit')) submitSupportRating();
    });
    qs('#sup-rate-comment', overlay).addEventListener('input', function () {
      if (support) support.ratingComment = this.value;
    });

    qs('#sup-help', overlay).addEventListener('click', function (event) {
      var helpBtn = event.target.closest('[data-sup-help]');
      if (helpBtn) {
        var helpId = helpBtn.getAttribute('data-sup-help') || '';
        closeSupportSheet(true);
        if (helpId) go('help/' + encodeURIComponent(helpId));
        return;
      }
      if (event.target.closest('[data-sup-all-help]')) {
        closeSupportSheet(true);
        go('help');
      }
    });

    qs('#sup-composer', overlay).addEventListener('click', function (event) {
      if (!support) return;
      var topic = event.target.closest('[data-sup-topic]');
      if (topic) { applySupportTopic(topic.getAttribute('data-sup-topic')); return; }
      if (event.target.closest('[data-sup-remove-attach]')) { removeSupportAttach(); return; }
      if (event.target.closest('#sup-attach')) {
        var fileInput = qs('#sup-file');
        if (fileInput) fileInput.click();
        return;
      }
      if (event.target.closest('#support-send')) submitSupport();
    });
    qs('#support-dept', overlay).addEventListener('change', function () {
      if (!support) return;
      support.dept = Number(this.value) || 0;
    });
    var textInput = qs('#support-text', overlay);
    textInput.addEventListener('input', onSupportInput);
    textInput.addEventListener('keydown', function (event) {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        submitSupport();
      }
    });
    qs('#sup-file', overlay).addEventListener('change', function () {
      var file = this.files && this.files[0];
      this.value = '';
      if (file) onSupportFile(file);
    });

    var sheet = qs('#sheet', overlay);
    try { sheet.focus({ preventScroll: true }); } catch (error) { try { sheet.focus(); } catch (e2) {} }
  }

  function bindSupportGlobalKeys() {
    if (supportKeyHandler) document.removeEventListener('keydown', supportKeyHandler, true);
    supportKeyHandler = function (event) {
      if (!support) return;
      if (event.key === 'Escape' || event.key === 'Esc') {
        var lightbox = qs('#sup-lightbox');
        if (lightbox) {
          event.preventDefault();
          closeSupLightbox();
          return;
        }
        if (support.ratingThread) {
          event.preventDefault();
          cancelSupportRating();
          return;
        }
        event.preventDefault();
        closeSupportSheet();
        return;
      }
      if (event.key === 'Tab') {
        var sheet = qs('#sheet');
        if (!sheet) return;
        var nodes = sheet.querySelectorAll('button, [href], select, textarea, input:not([type="hidden"]), [tabindex]:not([tabindex="-1"])');
        var list = [];
        for (var i = 0; i < nodes.length; i++) {
          var node = nodes[i];
          if (node.disabled || node.closest('[hidden]') || node.getAttribute('tabindex') === '-1') continue;
          if (node.offsetParent === null && node !== document.activeElement) continue;
          list.push(node);
        }
        if (!list.length) return;
        var first = list[0];
        var last = list[list.length - 1];
        var inside = sheet.contains(document.activeElement);
        if (event.shiftKey) {
          if (!inside || document.activeElement === first || document.activeElement === sheet) {
            event.preventDefault();
            last.focus();
          }
        } else if (!inside || document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', supportKeyHandler, true);
  }

  function startSupportTimer() {
    clearInterval(supportTimer);
    supportTimer = window.setInterval(function () {
      if (support && !support.requestBusy && document.visibilityState === 'visible') loadSupport(true);
    }, 15000);
  }

  function setSupportRefreshing(on) {
    var btn = qs('#sup-refresh');
    if (btn) btn.classList.toggle('spinning', !!on);
    var sheet = qs('#sheet');
    if (sheet) sheet.setAttribute('aria-busy', on ? 'true' : 'false');
  }

  async function loadSupport(silent) {
    if (!support) return;
    if (support.requestBusy) return;
    support.requestBusy = true;
    if (!silent) {
      if (!support.loadedOnce) support.loading = true;
      support.error = '';
      renderSupportState();
    }
    setSupportRefreshing(true);
    try {
      var res = await apiGet('support_info', { limit: 20 });
      if (!support) return;
      applySupportData(res.obj || {}, { silent: !!silent });
    } catch (error) {
      if (!support) return;
      var status = error && error.status;
      if (status === 403) {
        support.disabled = true;
        support.error = (error && error.message) || 'بخش پشتیبانی در حال حاضر غیرفعال است.';
        support.loading = false;
        state.config = Object.assign({}, state.config || {}, { support_enabled: false });
        setSupportBadge(0);
        renderAllSupport();
      } else if (!silent || !support.loadedOnce) {
        support.loading = false;
        support.error = (error && error.message) || 'خطا در دریافت گفتگوها';
        renderAllSupport();
      }
    } finally {
      if (support) {
        support.requestBusy = false;
        setSupportRefreshing(false);
      }
    }
  }

  function markSupportSeen(threadId) {
    if (!support) return false;
    var tid = threadId || '';
    var changed = false;
    support.messages.forEach(function (m) {
      if (m.result && !m.seen && (tid === '' || m.thread_id === tid)) {
        m.seen = true;
        changed = true;
      }
    });
    var body = {};
    if (tid !== '') body.thread_id = tid;
    apiPost('support_seen', body).then(function (res) {
      if (!support) return;
      var remaining = res && res.obj && res.obj.unread != null ? Number(res.obj.unread) : 0;
      setSupportBadge(remaining);
    }).catch(function () {});
    return changed;
  }

  function applySupportData(obj, opts) {
    if (!support) return;
    opts = opts || {};
    var firstLoad = !support.loadedOnce;
    var prevMap = {};
    support.messages.forEach(function (m) { prevMap[m.id] = m; });
    var oldThread = qs('#support-thread');
    var nearBottom = !oldThread || (oldThread.scrollHeight - oldThread.scrollTop - oldThread.clientHeight < 64);

    var incoming = Array.isArray(obj.messages) ? obj.messages.slice() : [];
    var departments = Array.isArray(obj.departments) ? obj.departments : [];
    if (departments.length || firstLoad) support.departments = departments;
    if (!support.allLoaded) support.hasMore = !!obj.has_more;
    support.messages = mergeSupportMessages(support.messages, incoming);

    var threads = groupSupportThreads(support.messages);
    if (support.draftThread !== '' && !getSupportThreadFrom(threads, support.draftThread)) {
      support.draftThread = '';
    }
    if (firstLoad && support.draftThread === '' && !support.prefillPending && !(support.service && support.service.username)) {
      var newest = threads[0];
      if (newest && !newest.closed) support.draftThread = newest.id;
    }
    if (!support.dept || !support.departments.some(function (d) { return String(d.id) === String(support.dept); })) {
      support.dept = pickSupportDepartment(support.prefillPending && support.service ? ['فنی', 'فنی و پشتیبانی', 'پشتیبانی'] : []);
    }
    support.prefillPending = false;
    if (typeof obj.unread !== 'undefined') setSupportBadge(Math.max(0, Number(obj.unread) || 0));

    var newAdminThreads = {};
    var hasNewAdmin = false;
    if (!firstLoad) {
      incoming.forEach(function (m) {
        if (m && m.result && (!prevMap[m.id] || !prevMap[m.id].result)) {
          hasNewAdmin = true;
          newAdminThreads[m.thread_id || m.id] = true;
        }
      });
    }

    var selected = support.draftThread !== '' ? getSupportThreadFrom(threads, support.draftThread) : null;
    var selectedHasUnseen = !!(selected && selected.messages.some(function (m) { return m.result && !m.seen; }));

    if (firstLoad) {
      if (!document.hidden && selectedHasUnseen) markSupportSeen(support.draftThread);
    } else if (hasNewAdmin) {
      if (newAdminThreads[support.draftThread]) {
        if (!document.hidden && nearBottom) {
          markSupportSeen(support.draftThread);
          support.forceScrollBottom = true;
        } else {
          support.newNotice = true;
        }
        announceSupport('پاسخ پشتیبانی دریافت شد.');
      } else if (!document.hidden) {
        toast('پاسخ جدید در یکی از گفتگوهای پشتیبانی ثبت شد.');
        announceSupport('پاسخ جدید در گفتگوی دیگری از پشتیبانی ثبت شد.');
      }
      haptic('light');
    }

    support.loadedOnce = true;
    support.loading = false;
    support.disabled = false;
    support.error = '';
    renderAllSupport();
  }

  async function loadSupportOlder() {
    if (!support || support.loadingOlder || !support.messages.length) return;
    var oldest = support.messages[0];
    if (!oldest || !oldest.id) return;
    support.loadingOlder = true;
    renderSupportConvo();
    try {
      var res = await apiGet('support_info', { before_id: oldest.id, limit: 20 });
      if (!support) return;
      var older = res.obj && Array.isArray(res.obj.messages) ? res.obj.messages : [];
      support.messages = mergeSupportMessages(support.messages, older);
      support.hasMore = !!(res.obj && res.obj.has_more);
      if (!support.hasMore) support.allLoaded = true;
      support.loadingOlder = false;
      support.preserveScroll = true;
      renderAllSupport();
    } catch (error) {
      if (!support) return;
      support.loadingOlder = false;
      renderSupportConvo();
      toast((error && error.message) || 'خطا در دریافت پیام‌های قدیمی‌تر');
    }
  }

  function renderAllSupport() {
    if (!support) return;
    renderSupportHeader();
    renderSupportState();
    renderSupportThreads();
    renderSupportConvo();
    renderSupportComposer();
    renderSupportRate();
    renderSupportHelp();
    if (support.scrollBottomPending) {
      var threadEl = qs('#support-thread');
      if (threadEl) {
        try { threadEl.scrollTop = threadEl.scrollHeight; } catch (error) {}
      }
      support.scrollBottomPending = false;
    }
    syncSupportNav();
  }

  function renderSupportHeader() {
    var sub = qs('#sup-sub');
    var refresh = qs('#sup-refresh');
    var newBtn = qs('#sup-new');
    if (!sub || !support) return;
    if (support.disabled) sub.textContent = 'غیرفعال';
    else if (support.loading && !support.loadedOnce) sub.textContent = 'در حال دریافت گفتگوها…';
    else sub.textContent = 'پاسخگوی شما هستیم';
    if (refresh) refresh.hidden = !!support.disabled;
    if (newBtn) newBtn.hidden = !!support.disabled || support.draftThread === '';
  }

  function renderSupportState() {
    var box = qs('#sup-state');
    if (!box || !support) return;
    var html = '';
    if (support.disabled) {
      html = '<div class="sup-disabled">' +
        '<span class="sup-disabled-ic" aria-hidden="true">' + supportIcon('headset') + '</span>' +
        '<b>پشتیبانی در حال حاضر غیرفعال است</b>' +
        '<p class="mut tiny">برای پیگیری درخواست‌های پشتیبانی، لطفاً بعداً دوباره تلاش کنید.</p>' +
        '<button type="button" class="btn ghost" data-sup-close-sheet="1">بستن</button>' +
        '</div>';
    } else if (support.loading && !support.loadedOnce) {
      html = '<div class="sup-loading"><span class="spinner"></span><span class="mut tiny">در حال دریافت گفتگوها…</span></div>';
    } else if (support.error && !support.messages.length) {
      html = '<div class="sup-error-box"><p class="buy-error">' + esc(support.error) + '</p>' +
        '<button type="button" class="btn ghost" data-sup-retry="1">تلاش دوباره</button></div>';
    } else if (support.error) {
      html = '<div class="sup-error-box"><p class="buy-error">' + esc(support.error) + '</p>' +
        '<button type="button" class="btn ghost" data-sup-retry="1">تلاش دوباره</button></div>';
    }
    box.hidden = !html;
    setHtmlIfChanged(box, html);
  }

  function renderSupportThreads() {
    var box = qs('#sup-threads');
    if (!box || !support) return;
    if (support.disabled || (support.loading && !support.loadedOnce)) {
      box.hidden = true;
      setHtmlIfChanged(box, '');
      return;
    }
    box.hidden = false;
    var threads = groupSupportThreads(support.messages);
    var isNew = support.draftThread === '';
    var html = '<button type="button" class="sup-thread-card sup-thread-new' + (isNew ? ' on' : '') +
      '" data-sup-thread="" aria-pressed="' + (isNew ? 'true' : 'false') + '">' +
      '<span class="sup-thread-plus" aria-hidden="true">+</span>' +
      '<span class="sup-thread-main"><b>گفتگوی جدید</b><small class="mut">ارسال درخواست تازه</small></span></button>';
    html += threads.map(function (thread) {
      var selected = thread.id === support.draftThread;
      var status = supportThreadStatus(thread);
      var latest = thread.latest || {};
      var snippet = latest.result ? ('پاسخ: ' + latest.result) : (latest.text || (latest.media ? 'تصویر پیوست' : ''));
      return '<button type="button" class="sup-thread-card' + (selected ? ' on' : '') +
        '" data-sup-thread="' + esc(thread.id) + '" aria-pressed="' + (selected ? 'true' : 'false') + '">' +
        '<span class="sup-thread-top"><b class="sup-thread-dept">' + esc(thread.department || 'پشتیبانی') + '</b>' +
          '<span class="chip ' + status.tone + ' sup-mini-chip">' + esc(status.label) + '</span></span>' +
        '<span class="sup-thread-snippet">' + (thread.hasUnread ? '<i class="sup-dot" aria-label="پاسخ خوانده‌نشده"></i>' : '') + esc(snippet) + '</span>' +
        '<span class="sup-thread-meta"><small class="mut">' + esc((latest.result ? (latest.answer_time || latest.time) : latest.time) || '') + '</small></span>' +
        '</button>';
    }).join('');
    setHtmlIfChanged(box, html);
    var activeCard = box.querySelector('.sup-thread-card.on');
    if (activeCard && box.scrollWidth > box.clientWidth + 2) {
      try {
        var boxRect = box.getBoundingClientRect();
        var cardRect = activeCard.getBoundingClientRect();
        if (cardRect.left < boxRect.left || cardRect.right > boxRect.right) {
          activeCard.scrollIntoView({ block: 'nearest', inline: 'center' });
        }
      } catch (error) {}
    }
  }

  function supportMediaHtml(item) {
    if (!item.media) return '';
    var cached = supportMediaCache[item.id];
    if (cached) {
      return '<button type="button" class="chat-media ready" data-sup-media-id="' + esc(item.id) + '" data-sup-media-url="' + esc(item.media.url) + '" aria-label="بزرگ‌نمایی تصویر پیوست"><img src="' + esc(cached) + '" alt="تصویر پیوست"></button>';
    }
    return '<button type="button" class="chat-media" data-sup-media-id="' + esc(item.id) + '" data-sup-media-url="' + esc(item.media.url) + '" aria-label="تصویر پیوست در حال بارگذاری"><span class="chat-media-ph">در حال بارگذاری تصویر…</span></button>';
  }

  function supportStarsHtml(rating) {
    var html = '';
    for (var i = 1; i <= 5; i++) {
      html += '<span class="sup-rated-star' + (i <= rating ? ' on' : '') + '" aria-hidden="true">' + supportIcon('star') + '</span>';
    }
    return html;
  }

  function renderSupportConvo() {
    var box = qs('#sup-convo');
    if (!box || !support) return;
    if (support.disabled || (support.loading && !support.loadedOnce)) {
      box.hidden = true;
      setHtmlIfChanged(box, '');
      return;
    }
    box.hidden = false;
    var html = '';
    var thread = support.draftThread !== '' ? getSupportThread(support.draftThread) : null;
    if (!thread) {
      html = '<div class="sup-welcome">' +
        '<span class="sup-welcome-ic" aria-hidden="true">' + supportIcon('chat') + '</span>' +
        '<div><b>چطور می‌توانیم کمکتان کنیم؟</b>' +
        '<p class="mut tiny">پیام خود را بنویسید؛ پاسخ پشتیبانی در همین بخش نمایش داده می‌شود. می‌توانید تصویر هم پیوست کنید.</p></div>' +
        '</div>';
    } else {
      var closed = !!thread.closed;
      var status = supportThreadStatus(thread);
      html += '<div class="sup-convo-head">' +
        '<div class="sup-convo-title"><b>' + esc(thread.department || 'پشتیبانی') + '</b>' +
        '<span class="sup-convo-meta"><span class="chip ' + status.tone + ' sup-mini-chip">' + esc(status.label) + '</span></span></div>' +
        (!closed ? '<button type="button" class="btn ghost sup-close-thread" id="sup-close-thread">بستن گفتگو</button>' : '') +
        '</div>';
      if (support.hasMore) {
        html += '<div class="sup-older-row"><button type="button" class="btn ghost sup-older" id="sup-older"' +
          (support.loadingOlder ? ' disabled' : '') + '>' + (support.loadingOlder ? 'در حال دریافت…' : 'نمایش پیام‌های قدیمی‌تر') + '</button></div>';
      }
      var bubbles = thread.messages.map(function (item) {
        var userBubble = '<div class="chat-msg user"><div class="bubble">' +
          supportMediaHtml(item) +
          (item.text ? '<p>' + esc(item.text) + '</p>' : '') +
          '<small class="chat-meta"><span>' + esc(item.time) + '</span></small>' +
          (!item.result && !item.closed && !closed ? '<small class="chat-state">در انتظار پاسخ پشتیبانی</small>' : '') +
          '</div></div>';
        var adminBubble = item.result
          ? '<div class="chat-msg admin"><div class="bubble"><span class="chat-from">پاسخ پشتیبانی</span><p>' + esc(item.result) + '</p>' +
            '<small class="chat-meta"><span>' + esc(item.answer_time || item.time) + '</span>' +
            (!item.seen ? '<i class="sup-dot" aria-label="پاسخ جدید"></i>' : '') + '</small></div></div>'
          : '';
        return userBubble + adminBubble;
      }).join('');
      html += '<div class="support-thread" id="support-thread" tabindex="0" role="group" aria-label="پیام‌های گفتگو">' + bubbles + '</div>';
      if (closed) {
        var rating = thread.rating ? Number(thread.rating) : 0;
        html += '<div class="sup-closed-card">' +
          '<span class="sup-closed-ic" aria-hidden="true">' + supportIcon('check') + '</span>' +
          '<div class="sup-closed-text"><b>این گفتگو بسته شده است</b>' +
          (rating
            ? '<span class="sup-rated"><span class="sup-rated-stars">' + supportStarsHtml(rating) + '</span>' +
              '<span class="mut tiny">امتیاز شما: ' + rating + ' از ۵</span></span>' +
              (thread.ratingComment ? '<p class="sup-rated-comment">' + esc(thread.ratingComment) + '</p>' : '')
            : '<span class="mut tiny">بدون امتیاز ثبت‌شده</span>') +
          '</div>' +
          '</div>';
      }
      if (support.newNotice) {
        html += '<button type="button" class="sup-jump" id="sup-jump" aria-label="رفتن به آخرین پیام">' + supportIcon('down') + ' پیام جدید</button>';
      }
    }
    var oldThread = qs('#support-thread');
    var prevTop = oldThread ? oldThread.scrollTop : 0;
    var prevHeight = oldThread ? oldThread.scrollHeight : 0;
    var hadThread = !!oldThread;
    var nearBottom = !oldThread || (prevHeight - prevTop - oldThread.clientHeight < 64);
    var activeInConvo = false;
    var activeId = '';
    if (document.activeElement && box.contains(document.activeElement)) {
      activeInConvo = true;
      activeId = document.activeElement.id || '';
    }
    var changed = setHtmlIfChanged(box, html);
    if (!changed) return;
    var threadEl = qs('#support-thread');
    if (threadEl) {
      if (support.preserveScroll && oldThread) {
        support.scrollBottomPending = false;
        threadEl.scrollTop = prevTop + (threadEl.scrollHeight - prevHeight);
        support.preserveScroll = false;
      } else if (support.forceScrollBottom || !hadThread || nearBottom) {
        support.scrollBottomPending = true;
        threadEl.scrollTop = threadEl.scrollHeight;
      } else {
        support.scrollBottomPending = false;
        threadEl.scrollTop = prevTop;
      }
      support.forceScrollBottom = false;
      threadEl.addEventListener('scroll', onSupportThreadScroll, { passive: true });
    }
    hydrateSupportMedia();
    if (activeInConvo) {
      var target = activeId ? qs('#' + activeId, box) : null;
      if (!target) target = threadEl;
      if (target) {
        try { target.focus({ preventScroll: true }); } catch (error) { try { target.focus(); } catch (e2) {} }
      }
    }
  }

  function onSupportThreadScroll() {
    if (!support || !support.newNotice) return;
    var threadEl = qs('#support-thread');
    if (!threadEl) return;
    if (threadEl.scrollHeight - threadEl.scrollTop - threadEl.clientHeight < 48) {
      support.newNotice = false;
      var jump = qs('#sup-jump');
      if (jump) jump.remove();
      if (support.draftThread !== '') markSupportSeen(support.draftThread);
      renderSupportThreads();
    }
  }

  function hydrateSupportMedia() {
    if (!support) return;
    var nodes = document.querySelectorAll('#sup-convo .chat-media');
    for (var i = 0; i < nodes.length; i++) {
      (function (node) {
        if (node.classList.contains('ready')) return;
        var msgId = node.getAttribute('data-sup-media-id');
        var url = node.getAttribute('data-sup-media-url');
        if (!msgId || !url) return;
        var paint = function (blobUrl) {
          if (!node || !document.contains(node)) return;
          var img = document.createElement('img');
          img.src = blobUrl;
          img.alt = 'تصویر پیوست';
          node.innerHTML = '';
          node.appendChild(img);
          node.classList.add('ready');
          node.setAttribute('aria-label', 'بزرگ‌نمایی تصویر پیوست');
        };
        if (supportMediaCache[msgId]) {
          paint(supportMediaCache[msgId]);
          return;
        }
        if (node.getAttribute('data-sup-media-state')) return;
        node.setAttribute('data-sup-media-state', 'loading');
        apiBlobUrl(url).then(function (blobUrl) {
          if (!support) {
            try { URL.revokeObjectURL(blobUrl); } catch (error) {}
            return;
          }
          supportMediaCache[msgId] = blobUrl;
          paint(blobUrl);
        }).catch(function () {
          if (!node || !document.contains(node)) return;
          node.setAttribute('data-sup-media-state', 'error');
          node.classList.add('failed');
          node.innerHTML = '<span class="chat-media-ph">تصویر در دسترس نیست</span>';
        });
      })(nodes[i]);
    }
  }

  function openSupportMedia(btn) {
    if (!btn || !btn.classList.contains('ready')) return;
    var img = btn.querySelector('img');
    if (!img || !img.getAttribute('src')) return;
    var overlay = qs('#sheet-back');
    if (!overlay) return;
    haptic('light');
    closeSupLightbox(false);
    var lightbox = document.createElement('div');
    lightbox.className = 'sup-lightbox';
    lightbox.id = 'sup-lightbox';
    lightbox.setAttribute('role', 'dialog');
    lightbox.setAttribute('aria-modal', 'true');
    lightbox.setAttribute('aria-label', 'نمایش تصویر پیوست');
    lightbox.innerHTML = '<button type="button" class="sup-icon-btn sup-lightbox-x" aria-label="بستن تصویر">' + supportIcon('close') + '</button>' +
      '<img src="' + esc(img.getAttribute('src')) + '" alt="تصویر پیوست">';
    overlay.appendChild(lightbox);
    supportLightboxTrigger = btn;
    lightbox.addEventListener('click', function (event) {
      if (event.target === lightbox || event.target.closest('.sup-lightbox-x')) closeSupLightbox();
    });
    var closeBtn = lightbox.querySelector('.sup-lightbox-x');
    if (closeBtn) {
      try { closeBtn.focus({ preventScroll: true }); } catch (error) { closeBtn.focus(); }
    }
  }

  function renderSupportComposer() {
    if (!support) return;
    var composer = qs('#sup-composer');
    var closedNote = qs('#sup-closed-note');
    if (!composer || !closedNote) return;
    var loaded = !!support.loadedOnce;
    var disabled = !!support.disabled;
    var isNew = support.draftThread === '';
    var thread = isNew ? null : getSupportThread(support.draftThread);
    var isClosed = !!(thread && thread.closed);
    var noDept = isNew && loaded && !support.departments.length;
    var canCompose = !disabled && loaded && !isClosed && !noDept;
    composer.hidden = !canCompose || !!support.ratingThread;
    closedNote.hidden = !(isClosed && !disabled && loaded) || !!support.ratingThread;
    if (!canCompose) return;

    var deptWrap = qs('#sup-dept-wrap');
    if (deptWrap) deptWrap.hidden = !isNew;
    var select = qs('#support-dept');
    if (select) {
      var sig = support.departments.map(function (d) { return d.id + ':' + d.name; }).join('|');
      if (select.__supSig !== sig) {
        select.innerHTML = support.departments.map(function (d) {
          return '<option value="' + esc(d.id) + '">' + esc(d.name) + '</option>';
        }).join('');
        select.__supSig = sig;
      }
      if (support.departments.some(function (d) { return String(d.id) === String(support.dept); })) {
        select.value = String(support.dept);
      }
    }
    var topics = qs('#sup-topics');
    if (topics) {
      topics.hidden = !isNew;
      if (isNew) {
        setHtmlIfChanged(topics, SUPPORT_TOPICS.map(function (topic) {
          return '<button type="button" class="sup-topic" data-sup-topic="' + esc(topic.id) + '">' + esc(topic.label) + '</button>';
        }).join(''));
      }
    }
    var preview = qs('#sup-attach-preview');
    if (preview) {
      var att = support.attach;
      preview.hidden = !att;
      if (!att) {
        setHtmlIfChanged(preview, '');
      } else {
        var attHtml;
        if (att.busy) {
          attHtml = '<div class="sup-attach-card is-busy"><span class="spinner sup-attach-spin"></span>' +
            '<div class="sup-attach-meta"><b>در حال آماده‌سازی تصویر…</b><small class="mut">' + esc(att.name) + '</small></div></div>';
        } else if (att.error) {
          attHtml = '<div class="sup-attach-card is-error"><div class="sup-attach-meta"><b>پیوست ناموفق</b>' +
            '<small class="sup-attach-error">' + esc(att.error) + '</small></div>' +
            '<button type="button" class="sup-icon-btn" data-sup-remove-attach="1" aria-label="حذف پیوست">' + supportIcon('close') + '</button></div>';
        } else {
          attHtml = '<div class="sup-attach-card"><img src="' + esc(att.preview) + '" alt="پیش‌نمایش تصویر پیوست">' +
            '<div class="sup-attach-meta"><b>تصویر پیوست</b><small class="mut">' + esc(att.name) + '</small></div>' +
            '<button type="button" class="sup-icon-btn" data-sup-remove-attach="1" aria-label="حذف تصویر پیوست">' + supportIcon('close') + '</button></div>';
        }
        setHtmlIfChanged(preview, attHtml);
      }
    }
    var input = qs('#support-text');
    if (input && input.value !== support.text) input.value = support.text;
    updateSupportComposerControls();
  }

  function updateSupportComposerControls() {
    if (!support) return;
    var input = qs('#support-text');
    var send = qs('#support-send');
    var counter = qs('#sup-counter');
    var attach = qs('#sup-attach');
    var err = qs('#sup-compose-error');
    var len = String(support.text || '').length;
    if (counter) {
      counter.textContent = len + '/2000';
      counter.classList.toggle('warn', len > 1800);
    }
    var threadEl = qs('#support-thread');
    var stickBottom = !!(threadEl && (threadEl.scrollHeight - threadEl.scrollTop - threadEl.clientHeight < 40));
    if (input) {
      input.style.height = 'auto';
      input.style.height = Math.max(44, Math.min(132, input.scrollHeight || 44)) + 'px';
    }
    if (stickBottom && threadEl) {
      try { threadEl.scrollTop = threadEl.scrollHeight; } catch (error) {}
    }
    var attachBusy = !!(support.attach && support.attach.busy);
    if (send) {
      send.disabled = !!support.sending || attachBusy || !String(support.text || '').trim();
      send.textContent = support.sending ? 'در حال ارسال…' : 'ارسال';
      send.setAttribute('aria-busy', support.sending ? 'true' : 'false');
    }
    if (attach) attach.disabled = !!support.sending || attachBusy;
    if (err) {
      err.hidden = !support.sendError;
      err.textContent = support.sendError || '';
    }
  }

  function renderSupportRate() {
    var box = qs('#sup-rate');
    if (!box || !support) return;
    var open = !!support.ratingThread && !!getSupportThread(support.ratingThread);
    if (!open) support.ratingThread = '';
    box.hidden = !open;
    if (!open) return;
    var stars = box.querySelectorAll('[data-sup-star]');
    for (var i = 0; i < stars.length; i++) {
      var btn = stars[i];
      var val = Number(btn.getAttribute('data-sup-star'));
      var on = val <= support.rating;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-checked', val === support.rating ? 'true' : 'false');
      btn.disabled = !!support.ratingBusy;
    }
    var comment = qs('#sup-rate-comment');
    if (comment) {
      if (comment.value !== support.ratingComment) comment.value = support.ratingComment;
      comment.disabled = !!support.ratingBusy;
    }
    var err = qs('#sup-rate-error');
    if (err) {
      err.hidden = !support.ratingError;
      err.textContent = support.ratingError || '';
    }
    var submit = qs('#sup-rate-submit');
    if (submit) {
      submit.disabled = !!support.ratingBusy;
      submit.textContent = support.ratingBusy ? 'در حال بستن…' : 'ثبت و بستن گفتگو';
    }
    var cancel = qs('#sup-rate-cancel');
    if (cancel) cancel.disabled = !!support.ratingBusy;
  }

  function supportHelpSuggestions() {
    var items = (support && support.helpItems) || [];
    if (!items.length) return [];
    if (support.draftThread !== '') return [];
    var raw = String(support.text || '');
    var stop = ['سلام', 'لطفا', 'لطفاً', 'بررسی', 'مشکل', 'سرویس', 'دارم', 'کنید', 'برای', 'خیلی', 'ممنون', 'درباره', 'است', 'هست', 'کنم', 'خود', 'شود', 'این', 'یک', 'های', 'را', 'با', 'از', 'به', 'در', 'که', 'می'];
    var words = raw.split(/[\s،.,!?؟:;()\-_/\\«»"']+/).filter(function (w) {
      return w && w.length >= 3 && stop.indexOf(w) === -1 && /[آ-یA-Za-z]/.test(w);
    });
    var scored = items.map(function (item, index) {
      var score = 0;
      var name = String(item.name || '');
      words.forEach(function (w) { if (name.indexOf(w) !== -1) score += 2; });
      return { item: item, score: score, index: index };
    });
    var matched = scored.filter(function (s) { return s.score > 0; }).sort(function (a, b) { return b.score - a.score || a.index - b.index; });
    var pick = matched.length ? matched : scored;
    return pick.slice(0, 3).map(function (s) { return s.item; });
  }

  function renderSupportHelp() {
    var box = qs('#sup-help');
    if (!box || !support) return;
    var composer = qs('#sup-composer');
    if (!support.helpLoaded || (composer && composer.hidden)) {
      box.hidden = true;
      setHtmlIfChanged(box, '');
      return;
    }
    var items = supportHelpSuggestions();
    if (!items.length) {
      box.hidden = true;
      setHtmlIfChanged(box, '');
      return;
    }
    box.hidden = false;
    var prevThread = qs('#support-thread');
    var stickBottom = !!(prevThread && (prevThread.scrollHeight - prevThread.scrollTop - prevThread.clientHeight < 40));
    var html = '<span class="sup-help-title">' + supportIcon('book') + 'آموزش‌های مرتبط</span>' +
      '<div class="sup-help-list">' + items.map(function (item) {
        return '<button type="button" class="sup-help-item" data-sup-help="' + esc(item.id) + '">' + esc(item.name) + '</button>';
      }).join('') +
      '<button type="button" class="sup-help-all" data-sup-all-help="1">همه آموزش‌ها ‹</button></div>';
    if (setHtmlIfChanged(box, html) && stickBottom) {
      var threadEl = qs('#support-thread');
      if (threadEl) {
        try { threadEl.scrollTop = threadEl.scrollHeight; } catch (error) {}
      }
    }
  }

  async function loadSupportHelp() {
    if (supportHelpCache) {
      if (support) { support.helpItems = supportHelpCache; support.helpLoaded = true; renderSupportHelp(); }
      return;
    }
    try {
      var res = await apiGet('help_info');
      var items = res.obj && Array.isArray(res.obj.items) ? res.obj.items : [];
      supportHelpCache = items.map(function (it) {
        return { id: it.id, name: String(it.name || ''), media: it.media || '' };
      });
    } catch (error) {
      supportHelpCache = [];
    }
    if (!support) return;
    support.helpItems = supportHelpCache;
    support.helpLoaded = true;
    renderSupportHelp();
  }

  function selectSupportThread(threadId) {
    if (!support) return;
    haptic('light');
    support.draftThread = threadId || '';
    support.newNotice = false;
    support.forceScrollBottom = true;
    support.ratingThread = '';
    support.ratingError = '';
    support.sendError = '';
    var selected = support.draftThread !== '' ? getSupportThread(support.draftThread) : null;
    if (selected && selected.messages.some(function (m) { return m.result && !m.seen; })) {
      markSupportSeen(support.draftThread);
    }
    renderAllSupport();
    if (selected && selected.closed) {
      var newBtn = qs('#sup-new-ticket');
      if (newBtn) { try { newBtn.focus({ preventScroll: true }); } catch (error) {} }
    } else {
      var input = qs('#support-text');
      if (input) {
        try { input.focus({ preventScroll: true }); } catch (error) { input.focus(); }
      }
    }
  }

  function openSupportRating(threadId) {
    if (!support || !threadId) return;
    support.ratingThread = threadId;
    support.rating = 0;
    support.ratingComment = '';
    support.ratingError = '';
    support.ratingBusy = false;
    renderSupportRate();
    renderSupportConvo();
    renderSupportComposer();
    var box = qs('#sup-rate');
    if (box) {
      try { box.scrollIntoView({ block: 'nearest' }); } catch (error) {}
    }
    var firstStar = qs('#sup-rate [data-sup-star="1"]');
    if (firstStar) { try { firstStar.focus({ preventScroll: true }); } catch (error) { firstStar.focus(); } }
    announceSupport('برای بستن گفتگو امتیاز و توضیح اختیاری ثبت کنید.');
  }

  function cancelSupportRating() {
    if (!support || support.ratingBusy) return;
    support.ratingThread = '';
    support.ratingError = '';
    renderSupportRate();
    renderSupportConvo();
    renderSupportComposer();
    var closeBtn = qs('#sup-close-thread');
    if (closeBtn) { try { closeBtn.focus({ preventScroll: true }); } catch (error) { closeBtn.focus(); } }
  }

  async function submitSupportRating() {
    if (!support || !support.ratingThread || support.ratingBusy) return;
    var threadId = support.ratingThread;
    support.ratingBusy = true;
    support.ratingError = '';
    renderSupportRate();
    try {
      var body = { thread_id: threadId };
      if (support.rating) body.rating = support.rating;
      var comment = String(support.ratingComment || '').trim();
      if (comment) body.rating_comment = comment;
      var res = await apiPost('support_close', body);
      if (!support) return;
      var obj = res.obj || {};
      support.messages.forEach(function (m) {
        if (m.thread_id === threadId) {
          m.closed = true;
          if (obj.rating != null) m.rating = Number(obj.rating);
          if (obj.rating_comment != null) m.rating_comment = String(obj.rating_comment);
        }
      });
      support.ratingBusy = false;
      support.ratingThread = '';
      support.rating = 0;
      support.ratingComment = '';
      support.sendError = '';
      haptic('success');
      toast('گفتگو بسته شد. از بازخورد شما سپاسگزاریم.');
      announceSupport('گفتگو بسته شد.');
      renderAllSupport();
      var newBtn = qs('#sup-new-ticket');
      if (newBtn) { try { newBtn.focus({ preventScroll: true }); } catch (error) { newBtn.focus(); } }
      loadSupport(true);
    } catch (error) {
      if (!support) return;
      support.ratingBusy = false;
      support.ratingError = (error && error.message) || 'خطا در بستن گفتگو';
      haptic('error');
      renderSupportRate();
    }
  }

  function jumpSupportToBottom() {
    if (!support) return;
    support.newNotice = false;
    support.forceScrollBottom = true;
    if (support.draftThread !== '') markSupportSeen(support.draftThread);
    renderSupportThreads();
    renderSupportConvo();
    var threadEl = qs('#support-thread');
    if (threadEl) {
      threadEl.scrollTop = threadEl.scrollHeight;
      try { threadEl.focus({ preventScroll: true }); } catch (error) { try { threadEl.focus(); } catch (e2) {} }
    }
  }

  function onSupportInput() {
    if (!support) return;
    var input = qs('#support-text');
    support.text = input ? input.value : '';
    if (support.sendError) support.sendError = '';
    updateSupportComposerControls();
    renderSupportHelp();
  }

  function applySupportTopic(topicId) {
    if (!support) return;
    var topic = null;
    for (var i = 0; i < SUPPORT_TOPICS.length; i++) {
      if (SUPPORT_TOPICS[i].id === topicId) topic = SUPPORT_TOPICS[i];
    }
    if (!topic) return;
    haptic('light');
    support.dept = pickSupportDepartment(topic.dept);
    support.text = topic.text;
    support.sendError = '';
    renderSupportComposer();
    renderSupportHelp();
    var input = qs('#support-text');
    if (input) {
      try { input.focus({ preventScroll: true }); } catch (error) { input.focus(); }
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (error) {}
    }
    announceSupport('موضوع انتخاب شد: ' + topic.label);
  }

  function readSupportImage(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('خواندن فایل ناموفق بود.')); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('فایل انتخاب‌شده تصویر معتبری نیست.')); };
        img.onload = function () {
          var max = 1280;
          var w = img.width || 1;
          var h = img.height || 1;
          var scale = Math.min(1, max / Math.max(w, h));
          var canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(w * scale));
          canvas.height = Math.max(1, Math.round(h * scale));
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          var quality = 0.82;
          var dataUrl = canvas.toDataURL('image/jpeg', quality);
          var attempts = 0;
          while (dataUrl.length > 2400000 && attempts < 4) {
            quality -= 0.12;
            attempts++;
            dataUrl = canvas.toDataURL('image/jpeg', Math.max(0.4, quality));
          }
          if (dataUrl.length > 2800000) {
            reject(new Error('حجم تصویر زیاد است؛ تصویر کوچک‌تری انتخاب کنید.'));
            return;
          }
          resolve(dataUrl);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function onSupportFile(file) {
    if (!support || !file) return;
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type || '')) {
      support.sendError = 'فقط تصویر PNG، JPG یا WEBP قابل پیوست است.';
      updateSupportComposerControls();
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      support.sendError = 'حجم فایل تصویر زیاد است؛ تصویر کوچک‌تری انتخاب کنید.';
      updateSupportComposerControls();
      return;
    }
    support.sendError = '';
    support.attach = { busy: true, name: file.name || 'تصویر', preview: '', data: '', error: '' };
    renderSupportComposer();
    readSupportImage(file).then(function (dataUrl) {
      if (!support || !support.attach) return;
      support.attach = { busy: false, name: file.name || 'تصویر', preview: dataUrl, data: dataUrl, error: '' };
      renderSupportComposer();
      haptic('light');
      announceSupport('تصویر پیوست آماده ارسال است.');
    }).catch(function (error) {
      if (!support) return;
      support.attach = { busy: false, name: file.name || 'تصویر', preview: '', data: '', error: (error && error.message) || 'خطا در پردازش تصویر.' };
      renderSupportComposer();
      haptic('error');
    });
  }

  function removeSupportAttach() {
    if (!support) return;
    support.attach = null;
    support.sendError = '';
    renderSupportComposer();
    var attachBtn = qs('#sup-attach');
    if (attachBtn) { try { attachBtn.focus({ preventScroll: true }); } catch (error) { attachBtn.focus(); } }
  }

  async function submitSupport() {
    if (!support || support.sending || support.disabled) return;
    if (!support.loadedOnce) return;
    var text = String(support.text || '').trim();
    if (!text) {
      support.sendError = 'متن پیام را وارد کنید.';
      updateSupportComposerControls();
      var input = qs('#support-text');
      if (input) input.focus();
      return;
    }
    if (support.attach && support.attach.busy) {
      support.sendError = 'لطفاً تا آماده‌شدن تصویر صبر کنید.';
      updateSupportComposerControls();
      return;
    }
    var isNew = support.draftThread === '';
    if (isNew && !support.departments.length) {
      support.sendError = 'دپارتمان پشتیبانی فعالی یافت نشد.';
      updateSupportComposerControls();
      return;
    }
    var body = { text: text };
    if (isNew) body.department_id = support.dept;
    else body.thread_id = support.draftThread;
    var attachSent = '';
    if (support.attach && support.attach.data && !support.attach.busy && !support.attach.error) {
      attachSent = support.attach.data;
      body.image = attachSent;
    }
    support.sending = true;
    support.sendError = '';
    updateSupportComposerControls();
    try {
      var res = await apiPost('support_send', body);
      haptic('success');
      if (!support) return;
      var created = res.obj || null;
      support.sending = false;
      if (String(support.text || '').trim() === text) support.text = '';
      if (support.attach && (!attachSent || support.attach.data === attachSent)) support.attach = null;
      if (created) {
        support.messages = mergeSupportMessages(support.messages, [created]);
        if (isNew) support.draftThread = created.thread_id || created.id || '';
        support.newNotice = false;
        support.forceScrollBottom = true;
      }
      renderAllSupport();
      announceSupport('پیام شما برای پشتیبانی ارسال شد.');
      toast(isNew ? 'درخواست شما ثبت شد؛ پاسخ در همین بخش نمایش داده می‌شود.' : 'پیام شما ارسال شد.');
      var input = qs('#support-text');
      if (input) { try { input.focus({ preventScroll: true }); } catch (error) { input.focus(); } }
      loadSupport(true);
    } catch (error) {
      haptic('error');
      if (!support) return;
      support.sending = false;
      support.sendError = (error && error.message) || 'خطا در ارسال پیام';
      if (error && (error.status === 409 || error.status === 404) && !isNew) {
        var closedThread = support.draftThread;
        if (support.messages.some(function (m) { return m.thread_id === closedThread; })) {
          support.messages.forEach(function (m) { if (m.thread_id === closedThread) m.closed = true; });
        }
        loadSupport(true);
      }
      renderAllSupport();
    }
  }

  /* ---------- Global interactions ---------- */

  document.addEventListener('click', function (event) {
    var target = event.target.closest('[data-configs]');
    if (target) {
      haptic('light');
      openConfigSheet(serviceConfigPages, 'دریافت کانفیگ');
      return;
    }

    target = event.target.closest('[data-renew]');
    if (target) {
      openRenewSheet(target.getAttribute('data-renew'));
      return;
    }

    target = event.target.closest('#theme-toggle');
    if (target) {
      haptic('light');
      applyTheme(currentTheme() === 'light' ? 'dark' : 'light', true);
      return;
    }

    target = event.target.closest('[data-invite]');
    if (target) {
      openInviteSheet();
      return;
    }

    target = event.target.closest('[data-support-service]');
    if (target) {
      openSupportSheet({
        service: {
          username: target.getAttribute('data-support-service') || '',
          plan: target.getAttribute('data-support-plan') || '',
          status: target.getAttribute('data-support-status') || ''
        }
      });
      return;
    }

    target = event.target.closest('[data-support]');
    if (target) {
      openSupportSheet();
      return;
    }

    target = event.target.closest('[data-help-id]');
    if (target) {
      go('help/' + encodeURIComponent(target.getAttribute('data-help-id')));
      return;
    }

    target = event.target.closest('[data-help-cat]');
    if (target) {
      paintHelp(target.getAttribute('data-help-cat'));
      return;
    }

    target = event.target.closest('[data-volume]');
    if (target) {
      openVolumeSheet(target.getAttribute('data-volume'));
      return;
    }

    target = event.target.closest('[data-nav]');
    if (target) {
      go(target.getAttribute('data-nav'));
      return;
    }

    target = event.target.closest('[data-open]');
    if (target) {
      openLink(target.getAttribute('data-open'));
      return;
    }

    target = event.target.closest('[data-toast]');
    if (target) {
      toast(target.getAttribute('data-toast'));
      return;
    }

    target = event.target.closest('[data-wallet]');
    if (target) {
      openWalletSheet();
      return;
    }

    target = event.target.closest('[data-test]');
    if (target) {
      openTestSheet();
      return;
    }

    target = event.target.closest('[data-copy]');
    if (target) {
      var text = target.getAttribute('data-copy');
      var label = target.getAttribute('data-label') || 'متن';
      copyText(text).then(function (ok) {
        haptic(ok ? 'light' : 'error');
        toast(ok ? label + ' کپی شد' : 'کپی انجام نشد');
      });
    }
  });

  window.addEventListener('hashchange', function () {
    if (state.info) renderRoute();
  });

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) {
      if (state.info) refreshData();
      if (orderWatch) checkOrderStatus();
      if (initData) refreshSupportUnread();
      if (support && support.loadedOnce && !support.requestBusy) loadSupport(true);
    }
  });

  async function boot() {
    var app = tg();
    try {
      if (app) {
        app.ready();
        app.expand();
        applyTheme(currentTheme(), false);
      }
    } catch (error) {}

    state.me = app && app.initDataUnsafe ? app.initDataUnsafe.user || null : null;
    initData = app ? app.initData || '' : '';

    if (!initData) {
      renderFatal('این صفحه فقط داخل تلگرام باز می‌شود. مینی‌اپ را از دکمه ربات اجرا کنید.');
      return;
    }

    shell();
    applyTheme(currentTheme(), false);
    if (app && app.onEvent) {
      app.onEvent('themeChanged', function () {
        var saved = null;
        try { saved = localStorage.getItem('theme'); } catch (error) {}
        if (saved) return;
        applyTheme(app.colorScheme === 'light' ? 'light' : 'dark', false);
      });
    }
    content.innerHTML = spinner('در حال اتصال…');

    try {
      await verify(initData);
      await loadCore();
    } catch (error) {
      renderFatal(error.message || 'خطای ناشناخته');
      return;
    }
    syncFeatureNavigation();
    refreshSupportUnread();
    startSupportUnreadPolling();

    if (app && app.BackButton) {
      app.BackButton.onClick(function () { window.history.back(); });
    }

    try {
      var storedOrder = sessionStorage.getItem(ORDER_KEY);
      if (storedOrder) {
        var pendingOrder = JSON.parse(storedOrder);
        if (pendingOrder && pendingOrder.order_id) watchOrder(pendingOrder);
      }
    } catch (error) {}

    renderRoute();
  }

  boot();
})();
