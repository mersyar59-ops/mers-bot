<?php
$miniAppVersion = trim((string) @file_get_contents(__DIR__ . '/version'));
if ($miniAppVersion === '') {
    $miniAppVersion = '1';
}
$appJsVersion = rawurlencode($miniAppVersion) . '-' . substr((string) @md5_file(__DIR__ . '/assets/app.js'), 0, 10);
$appCssVersion = rawurlencode($miniAppVersion) . '-' . substr((string) @md5_file(__DIR__ . '/assets/app.css'), 0, 10);
$qrVersion = rawurlencode($miniAppVersion) . '-' . substr((string) @md5_file(__DIR__ . '/assets/qrcode.min.js'), 0, 10);
$demoFile = __DIR__ . '/js/demo-mode.js';
$demoVersion = is_file($demoFile) ? substr((string) @md5_file($demoFile), 0, 10) : '';
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
?>
<!DOCTYPE html>
<html lang="fa" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#081d42" />
    <meta name="color-scheme" content="dark light" />
    <title>MersConnect | VPN سریع، امن و پایدار</title>
    <meta name="description" content="MersConnect — خرید، تمدید و مدیریت سرویس VPN امن و سریع از داخل تلگرام" />
    <meta name="mers-qrcode" content="./assets/qrcode.min.js?v=<?= htmlspecialchars($qrVersion, ENT_QUOTES, 'UTF-8') ?>" />
    <style>html,body{margin:0;background:#081d42;color:#e8f1ff}html[data-theme="light"],html[data-theme="light"] body{background:#f3f7ff;color:#0b1a33}</style>
    <script>
      (function () {
        try {
          var t = localStorage.getItem('theme');
          if (t === 'light' || t === 'dark') {
            document.documentElement.setAttribute('data-theme', t);
            var m = document.querySelector('meta[name="theme-color"]');
            if (m) m.setAttribute('content', t === 'light' ? '#f3f7ff' : '#081d42');
          }
        } catch (e) {}
      })();
    </script>
    <script src="./js/telegram-web-app.js"></script>
    <script>
      (function () {
        var webApp = window.Telegram && window.Telegram.WebApp;
        if (!webApp) return;
        var light = document.documentElement.getAttribute('data-theme') === 'light';
        try {
          webApp.setHeaderColor(light ? '#f3f7ff' : '#081d42');
          webApp.setBackgroundColor(light ? '#f3f7ff' : '#081d42');
        } catch (e) {}
      })();
    </script>
    <link rel="stylesheet" href="./assets/app.css?v=<?= htmlspecialchars($appCssVersion, ENT_QUOTES, 'UTF-8') ?>" />
  </head>
  <body>
    <div id="app"></div>
    <?php if (is_file($demoFile) && (in_array(strtolower(explode(':', (string) ($_SERVER['HTTP_HOST'] ?? ''))[0]), ['localhost', '127.0.0.1'], true) || isset($_GET['demo']))): ?>
    <script src="./js/demo-mode.js?v=<?= $demoVersion ?>"></script>
    <?php endif; ?>
    <script src="./assets/app.js?v=<?= htmlspecialchars($appJsVersion, ENT_QUOTES, 'UTF-8') ?>"></script>
  </body>
</html>
