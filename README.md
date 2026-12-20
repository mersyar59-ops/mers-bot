<div align="center">

# MersBot

### A Telegram VPN storefront with a fully redesigned customer Mini App.

<p>
  <a href="https://github.com/mersyar59-ops/mers-bot/releases/latest">
    <img src="https://img.shields.io/github/v/release/mersyar59-ops/mers-bot?style=for-the-badge&color=38BDF8" alt="Latest release"/>
  </a>
  <a href="https://github.com/mersyar59-ops/mers-bot/blob/main/LICENSE">
    <img src="https://img.shields.io/github/license/mersyar59-ops/mers-bot?style=for-the-badge&color=22c55e" alt="License: AGPL-3.0"/>
  </a>
  <img src="https://img.shields.io/badge/PHP-8.4%2B-777BB4?style=for-the-badge&logo=php&logoColor=white" alt="PHP 8.4+"/>
  <img src="https://img.shields.io/badge/Mini%20App-Telegram-2CA5E0?style=for-the-badge&logo=telegram&logoColor=white" alt="Telegram Mini App"/>
</p>

**MersBot** is a customized fork of **[Mirza Bot](https://github.com/mahdiMGF2/mirzabot)** — a Telegram bot that sells VPN subscriptions with fully automated config creation.

The bot engine, panel integrations and web admin panel come from upstream. This fork focuses on the **customer-facing Mini App (MersConnect)** and adds **Telegram channel post buttons** to the main bot.

</div>

---

## 📸 Screenshots

<p align="center">
  <img src="docs/screenshots/miniapp-home-light.png" width="300" alt="MersConnect Mini App — home screen, light theme">
  <img src="docs/screenshots/miniapp-home-dark.png" width="300" alt="MersConnect Mini App — home screen, dark theme">
</p>
<p align="center"><sub><b>Mini App home</b> — light and dark themes</sub></p>

<p align="center">
  <img src="docs/screenshots/miniapp-support-dark.png" width="300" alt="MersConnect Mini App — threaded support center, dark theme">
  <img src="docs/screenshots/miniapp-support-light.png" width="300" alt="MersConnect Mini App — threaded support center, light theme">
</p>
<p align="center"><sub><b>Threaded support center</b> — dark and light themes</sub></p>

---

## 📚 Contents

- [Overview](#-overview)
- [What this fork adds](#-what-this-fork-adds)
- [Mini App](#-mini-app)
- [Support center](#-support-center)
- [Channel post buttons](#-channel-post-buttons)
- [Inherited features](#-inherited-features)
- [Installation](#-installation)
- [Updating](#-updating)
- [Documentation](#-documentation)
- [Credits](#-credits)
- [License](#-license)

---

## ✨ Overview

**MersBot** sells VPN subscriptions on Telegram and automates the whole flow: purchase, payment, config creation and service management.

It connects to your panels, creates configs automatically, accepts many payment methods, and ships with a **Telegram Mini App** for customers and a **web admin panel** for you.

Compared to upstream Mirza Bot, the only changes outside the Mini App are the **channel post buttons** and the **support threading fields** used by the Mini App support center. Everything else is upstream Mirza Bot.

---

## 🆕 What this fork adds

### 🎨 Mini App

The customer Mini App was rebuilt from the ground up and lives in [`app/`](app/):

- **New MersConnect design system** — Persian RTL UI, the variable **Estedad** font, a blue brand palette, and complete **light / dark** themes that follow the Telegram theme.
- **Home dashboard** — wallet balance, active services, trial account shortcut and quick actions.
- **Shop** — product plans, categories and a complete order flow with wallet payment.
- **Service management** — traffic usage, expiry date, config links and QR codes, renewal, extra volume, extra time, location change and test accounts.
- **Account area** — profile, wallet top-up, purchase history, referrals, discount and gift codes.
- **Help center** — categorized tutorials and connection guides.
- **Support center** — threaded conversations with images, unread badges and ratings (see below).
- **Accessibility & performance** — focus trap and focus restoration, layered `Escape` handling, screen-reader announcements, 44 px touch targets, reduced-motion support, `no-store` HTML, immutable hashed assets and Brotli/Deflate compression.

### 💬 Support center

A complete threaded support center on top of the existing bot support flow:

- **Conversation threads** — messages are grouped by `thread_id`, with a horizontal conversation switcher above the chat.
- **Unread tracking** — unread badge on the bottom navigation, checked every 30 seconds, refreshed every 15 seconds while the sheet is open, and refreshed immediately when the app becomes visible.
- **Read state** — an admin reply is flagged as unread for the Mini App; opening or reading the conversation marks it as seen.
- **Pagination** — the newest 20 messages load first; 20 older messages load per tap of “نمایش پیام‌های قدیمی‌تر” without losing scroll position.
- **Image attachments** — PNG / JPEG / WebP up to 2 MB, compressed in the browser, previewed in a lightbox, stored in the database and forwarded to the Telegram support chat.
- **Close with rating** — users can close a conversation with a 1–5 star rating and an optional comment, then start a new conversation.
- **Smarter intake** — department selection, a suggested department based on the message, quick topic chips, and a **“Support about this service”** button on the service detail page.
- **Safety** — 10 messages per 10 minutes plus a 5 second cooldown, server-side validation, UTF-8-safe encoding and ownership checks on every media request.
- **Backward compatible** — the existing `Responsesupport_*` and `Responsesusera_*` bot callbacks still work. New database columns and indexes are created automatically on the first support request, and legacy tickets are backfilled into threads.

### 📣 Channel post buttons

A small admin tool for the main bot, in [`channelbuttons.php`](channelbuttons.php):

- Send `/channelbtn` to the bot to configure inline URL buttons for **every new post of one Telegram channel**.
- Up to **8 buttons** — free trial, buy subscription, connection tutorial, Mini App, or any custom link.
- Configurable buttons per row.
- Stored as JSON in the `config` table; nothing else in the bot is touched.
- To roll back, delete `channelbuttons.php` and the two hooks marked `channelbuttons` in `index.php`.

---

## 🧩 Inherited features

The rest of the bot comes from Mirza Bot and works as documented upstream.

### Supported panels

| | | |
|---|---|---|
| Marzban | Pasarguard | Marzneshin |
| 3x-ui (Sanaei) | Hiddify | Rebecca |
| Nexora | WGDashboard (WireGuard) | WG-Mate |
| MikroTik | IBSng | Mirza Agent |
| Manual sale | | |

### Payment gateways

| Gateway | Type |
|---------|------|
| Card-to-card | Manual (receipt + admin approval) |
| Variza | Automated card-to-card |
| AbanGateway | Automated card-to-card |
| Zarinpal | Online gateway |
| Aqayepardakht | Online gateway |
| IranPay | Online gateway |
| NOWPayments | Crypto |
| Plisio | Crypto |
| CubePay | Crypto |
| Offline crypto | Manual (admin approval) |
| Telegram Stars | Telegram |

### Bot & admin panel

- Automated config creation with QR codes, trial accounts, bulk purchase and On-Hold services
- Renewal, extra volume, extra time and location change
- Wallet, purchase history, referrals, cashback, discount and gift codes
- Lottery and wheel of fortune, agent / reseller system
- Web admin panel in four languages, multiple admins with roles
- Editable bot texts, forced channel join, expiry reminders, reports and automatic backups

---

## 🚀 Installation

### Requirements

| | |
|---|---|
| **PHP** | 8.4 or newer with PDO MySQL, cURL, mbstring, GD (or Imagick) and OpenSSL |
| **Database** | MySQL 5.7+ or MariaDB 10.3+ |
| **Web server** | Apache with `mod_rewrite` and `mod_headers`, or Nginx with equivalent rules |
| **Domain** | A domain with a valid HTTPS certificate (required by Telegram for webhooks and Mini Apps) |

### Install on hosting

1. Download the latest **`MersBot-vX-Hosting-Installer.zip`** from [Releases](https://github.com/mersyar59-ops/mers-bot/releases/latest).
2. Upload the archive to your hosting root and extract it. Files such as `index.php`, `function.php`, `app/`, `api/` and `db/` must sit in the public root.
3. Create a MySQL database and user.
4. Open **`https://your-domain/install/`** and complete the wizard:
   - server requirements check,
   - bot token and numeric admin ID,
   - database credentials.
5. The installer writes `config.php`, creates the tables, sets the Telegram webhook and removes the `install/` directory.
6. In **@BotFather**, set the Mini App / menu button URL to **`https://your-domain/app/`**.
7. Send `/start` to your bot and finish the setup in the admin panel (panels, products, payment methods).

> If the installer cannot delete `install/` automatically, delete it manually and open `https://your-domain/table.php` once to reactivate the bot.

---

## 🔄 Updating

1. Download the new release ZIP and upload its files over the old ones — **keep your `config.php`**.
2. Database changes for the support center are applied automatically on the first support request (`ensureSupportMessageSchema()`); no manual SQL is required.
3. `app/index.php` versions `app.js` and `app.css` by file hash, so browsers pick up new assets immediately.

---

## 📖 Documentation

The upstream Mirza Bot manual (Persian, 61 pages) covers the bot core, panels, payments, administration and operations:

**[mirzabot.com/docs](https://mirzabot.com/docs/)**

Mini App support endpoints: `support_info`, `support_send`, `support_unread`, `support_seen`, `support_close`, `support_media`.

---

## 🤝 Credits

- Built on **[Mirza Bot](https://github.com/mahdiMGF2/mirzabot)** by [mahdiMGF2](https://github.com/mahdiMGF2) — AGPL-3.0.
- Mini App redesign, threaded support center and channel post buttons by the **MersBot** team.
- Typography: [Estedad](https://github.com/aminabedi68/Estedad) variable font (SIL Open Font License).

---

## 📄 License

Licensed under the **GNU Affero General Public License v3.0**. See [LICENSE](LICENSE) for the full text.

---

<div align="center">

⬇️ [Latest release](https://github.com/mersyar59-ops/mers-bot/releases/latest) · 📖 [Upstream documentation](https://mirzabot.com/docs/) · ⭐ [Star on GitHub](https://github.com/mersyar59-ops/mers-bot)

</div>
