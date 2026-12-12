<?php
/**
 * Channel post buttons.
 *
 * 1) cbtn_handle_channel_post(): adds inline URL buttons (free test / buy / tutorial /
 *    mini app / custom link) to every NEW post of ONE configured channel.
 * 2) cbtn_handle_admin(): small admin UI in the bot (send /channelbtn) to configure it.
 *
 * Config: JSON in config(scope='setting', name='channelpostbuttons'). Nothing else is touched.
 * Rollback: delete this file and the two hooks in index.php (marked "channelbuttons").
 */

const CBTN_CONFIG_NAME = 'channelpostbuttons';
const CBTN_MAX_BUTTONS = 8;

function cbtn_default(): array
{
    return ['enabled' => false, 'channel_id' => '', 'channel_title' => '', 'per_row' => 2, 'buttons' => []];
}

function cbtn_load(): array
{
    $raw = config_get('setting', CBTN_CONFIG_NAME);
    $cfg = is_string($raw) ? json_decode($raw, true) : null;
    if (!is_array($cfg)) {
        return cbtn_default();
    }
    $cfg = array_merge(cbtn_default(), $cfg);
    if (!is_array($cfg['buttons'])) {
        $cfg['buttons'] = [];
    }
    return $cfg;
}

function cbtn_save(array $cfg): void
{
    config_set('setting', CBTN_CONFIG_NAME, $cfg);
}

function cbtn_kinds(): array
{
    return [
        't' => ['label' => '🎁 دریافت اکانت تست', 'style' => 'success'],
        'b' => ['label' => '🛒 خرید اشتراک', 'style' => 'primary'],
        'h' => ['label' => '📚 آموزش اتصال', 'style' => null],
        'a' => ['label' => '🚀 ورود به مینی‌اپ', 'style' => null],
        'u' => ['label' => '🔗 لینک دلخواه (مثلاً دانلود نرم‌افزار)', 'style' => null],
    ];
}

function cbtn_kind_title(string $kind): string
{
    $titles = ['t' => 'اکانت تست', 'b' => 'خرید اشتراک', 'h' => 'آموزش اتصال', 'a' => 'مینی‌اپ', 'u' => 'لینک دلخواه'];
    return $titles[$kind] ?? $kind;
}

function cbtn_bot_username(): string
{
    global $usernamebot;
    $name = isset($usernamebot) ? ltrim((string) $usernamebot, '@') : '';
    if ($name !== '') {
        return $name;
    }
    $me = telegram('getMe');
    return (string) ($me['result']['username'] ?? '');
}

function cbtn_button_url(array $button, string $bot): string
{
    $kind = (string) ($button['kind'] ?? '');
    if ($kind === 'u') {
        $url = trim((string) ($button['url'] ?? ''));
        return preg_match('~^https?://~i', $url) && filter_var($url, FILTER_VALIDATE_URL) ? $url : '';
    }
    if ($bot === '') {
        return '';
    }
    if ($kind === 't') {
        return "https://t.me/{$bot}?start=usertest";
    }
    if ($kind === 'b') {
        return "https://t.me/{$bot}?start=buy";
    }
    if ($kind === 'h') {
        return "https://t.me/{$bot}?start=help";
    }
    if ($kind === 'a') {
        return "https://t.me/{$bot}?startapp";
    }
    return '';
}

function cbtn_markup(array $cfg, bool $withStyle): ?string
{
    $bot = cbtn_bot_username();
    $kinds = cbtn_kinds();
    $items = [];
    foreach ($cfg['buttons'] as $button) {
        if (!is_array($button)) {
            continue;
        }
        $url = cbtn_button_url($button, $bot);
        $label = trim((string) ($button['label'] ?? ''));
        if ($url === '' || $label === '') {
            continue;
        }
        $item = ['text' => $label, 'url' => $url];
        $style = $kinds[(string) ($button['kind'] ?? '')]['style'] ?? null;
        if ($withStyle && $style) {
            $item['style'] = $style;
        }
        $items[] = $item;
    }
    if (!$items) {
        return null;
    }
    $rows = array_chunk($items, ((int) $cfg['per_row'] === 1) ? 1 : 2);
    return json_encode(['inline_keyboard' => $rows], JSON_UNESCAPED_UNICODE);
}

/* ------------------------------------------------------------------ */
/* Part 1: add buttons to new channel posts                            */
/* ------------------------------------------------------------------ */

function cbtn_edit_markup(string $chatId, int $messageId, string $markup): array
{
    $result = telegram('editMessageReplyMarkup', [
        'chat_id' => $chatId,
        'message_id' => $messageId,
        'reply_markup' => $markup,
    ]);
    return is_array($result) ? $result : ['ok' => false];
}

function cbtn_handle_channel_post(array $post): void
{
    $cfg = cbtn_load();
    if (empty($cfg['enabled']) || (string) $cfg['channel_id'] === '' || empty($cfg['buttons'])) {
        return;
    }
    $chatId = (string) ($post['chat']['id'] ?? '');
    if ($chatId === '' || $chatId !== (string) $cfg['channel_id']) {
        return;
    }
    // Albums cannot carry an inline keyboard; posts that already have one are left alone.
    if (isset($post['reply_markup']) || isset($post['media_group_id'])) {
        return;
    }
    $hasContent = false;
    foreach (['text', 'photo', 'video', 'document', 'animation', 'audio', 'voice', 'video_note', 'sticker'] as $key) {
        if (isset($post[$key])) {
            $hasContent = true;
            break;
        }
    }
    if (!$hasContent) {
        return;
    }
    $body = (string) ($post['text'] ?? ($post['caption'] ?? ''));
    if (stripos($body, '#nobtn') !== false) {
        return;
    }
    $messageId = (int) ($post['message_id'] ?? 0);
    if ($messageId <= 0) {
        return;
    }
    $markup = cbtn_markup($cfg, true);
    if ($markup === null) {
        return;
    }
    $result = cbtn_edit_markup($chatId, $messageId, $markup);
    if (empty($result['ok'])) {
        // Retry without the optional colour "style" in case Telegram rejects it.
        $plain = cbtn_markup($cfg, false);
        if ($plain !== null && $plain !== $markup) {
            $result = cbtn_edit_markup($chatId, $messageId, $plain);
        }
    }
    if (empty($result['ok'])) {
        error_log('channelbuttons: editMessageReplyMarkup failed: ' . json_encode($result, JSON_UNESCAPED_UNICODE));
    }
}

/* ------------------------------------------------------------------ */
/* Part 2: admin UI (/channelbtn)                                      */
/* ------------------------------------------------------------------ */

function cbtn_h(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function cbtn_access_status(array $cfg): string
{
    if ((string) $cfg['channel_id'] === '') {
        return '⚠️ کانال هنوز تنظیم نشده است.';
    }
    $me = telegram('getMe');
    $botId = (int) ($me['result']['id'] ?? 0);
    $member = telegram('getChatMember', ['chat_id' => $cfg['channel_id'], 'user_id' => $botId]);
    if (empty($member['ok'])) {
        return '⚠️ ربات به این کانال دسترسی ندارد؛ آن را ادمین کانال کنید.';
    }
    $info = $member['result'] ?? [];
    $status = (string) ($info['status'] ?? '');
    if ($status === 'creator') {
        return '✅ ربات مالک کانال است.';
    }
    if ($status !== 'administrator') {
        return '⚠️ ربات ادمین کانال نیست.';
    }
    if (empty($info['can_edit_messages'])) {
        return '⚠️ دسترسی «Edit Messages of Others» برای ربات فعال نیست.';
    }
    return '✅ ربات ادمین است و دسترسی ویرایش پست‌ها را دارد.';
}

function cbtn_menu_text(array $cfg): string
{
    $lines = [];
    $lines[] = '📣 <b>دکمه‌های پست کانال</b>';
    $lines[] = '';
    $lines[] = 'وضعیت: ' . (!empty($cfg['enabled']) ? '✅ فعال' : '⛔️ غیرفعال');
    if ((string) $cfg['channel_id'] !== '') {
        $title = (string) $cfg['channel_title'] !== '' ? cbtn_h((string) $cfg['channel_title']) . ' ' : '';
        $lines[] = 'کانال: ' . $title . '<code>' . cbtn_h((string) $cfg['channel_id']) . '</code>';
    } else {
        $lines[] = 'کانال: تنظیم نشده';
    }
    $lines[] = 'دسترسی: ' . cbtn_access_status($cfg);
    $lines[] = 'چیدمان: ' . ((int) $cfg['per_row'] === 1 ? '۱ دکمه در هر ردیف' : '۲ دکمه در هر ردیف');
    $lines[] = '';
    if ($cfg['buttons']) {
        $lines[] = 'دکمه‌ها:';
        foreach (array_values($cfg['buttons']) as $index => $button) {
            $lines[] = ($index + 1) . '. ' . cbtn_h((string) ($button['label'] ?? '')) . ' — ' . cbtn_kind_title((string) ($button['kind'] ?? ''));
        }
    } else {
        $lines[] = 'هنوز دکمه‌ای اضافه نشده است.';
    }
    $lines[] = '';
    $lines[] = 'فقط پست‌های جدید دکمه می‌گیرند. برای نگرفتن دکمه، #nobtn را در متن یا کپشن پست بنویسید.';
    return implode("\n", $lines);
}

function cbtn_menu_keyboard(array $cfg): string
{
    $rows = [];
    $rows[] = [['text' => !empty($cfg['enabled']) ? '⛔️ غیرفعال کردن' : '✅ فعال کردن', 'callback_data' => 'cbtn:tog']];
    $rows[] = [['text' => '📡 تنظیم کانال', 'callback_data' => 'cbtn:ch']];
    $rows[] = [
        ['text' => '➕ افزودن دکمه', 'callback_data' => 'cbtn:add'],
        ['text' => '🗑 پاک کردن همه', 'callback_data' => 'cbtn:clr'],
    ];
    $delete = [];
    foreach (array_values($cfg['buttons']) as $index => $button) {
        $delete[] = ['text' => '❌ ' . ($index + 1), 'callback_data' => 'cbtn:d:' . $index];
    }
    foreach (array_chunk($delete, 4) as $chunk) {
        $rows[] = $chunk;
    }
    $rows[] = [['text' => '↔️ تغییر چیدمان (۱ یا ۲ ستون)', 'callback_data' => 'cbtn:row']];
    return json_encode(['inline_keyboard' => $rows], JSON_UNESCAPED_UNICODE);
}

function cbtn_cancel_keyboard(): string
{
    return json_encode(['inline_keyboard' => [[['text' => '❌ انصراف', 'callback_data' => 'cbtn:menu']]]], JSON_UNESCAPED_UNICODE);
}

function cbtn_reply(string $text, string $keyboard, bool $edit): void
{
    global $from_id, $message_id;
    if ($edit && !empty($message_id)) {
        Editmessagetext($from_id, $message_id, $text, $keyboard, 'HTML');
        return;
    }
    sendmessage($from_id, $text, $keyboard, 'HTML');
}

function cbtn_show_menu(bool $edit): void
{
    $cfg = cbtn_load();
    cbtn_reply(cbtn_menu_text($cfg), cbtn_menu_keyboard($cfg), $edit);
}

function cbtn_set_step(string $step, string $state = ''): void
{
    global $from_id;
    update("user", "step", $step, "id", $from_id);
    update("user", "Processing_value", $state === '' ? 'none' : $state, "id", $from_id);
}

function cbtn_answer(string $text = '', bool $alert = false): void
{
    global $callback_query_id;
    if (empty($callback_query_id)) {
        return;
    }
    $payload = ['callback_query_id' => $callback_query_id];
    if ($text !== '') {
        $payload['text'] = $text;
        $payload['show_alert'] = $alert ? 'true' : 'false';
    }
    telegram('answerCallbackQuery', $payload);
}

function cbtn_resolve_channel(string $input, array $message): ?array
{
    $candidate = '';
    $origin = $message['forward_origin'] ?? null;
    if (is_array($origin) && ($origin['type'] ?? '') === 'channel' && isset($origin['chat']['id'])) {
        $candidate = (string) $origin['chat']['id'];
    } elseif (isset($message['forward_from_chat']['id'])) {
        $candidate = (string) $message['forward_from_chat']['id'];
    } else {
        $candidate = trim($input);
        $candidate = preg_replace('~^https?://t\.me/~i', '@', $candidate);
        if ($candidate !== '' && $candidate[0] !== '@' && !preg_match('~^-?\d+$~', $candidate)) {
            $candidate = '@' . $candidate;
        }
    }
    if ($candidate === '') {
        return null;
    }
    $chat = telegram('getChat', ['chat_id' => $candidate]);
    if (empty($chat['ok']) || ($chat['result']['type'] ?? '') !== 'channel') {
        return null;
    }
    return ['id' => (string) $chat['result']['id'], 'title' => (string) ($chat['result']['title'] ?? '')];
}

function cbtn_add_button(string $kind, string $label, string $url = ''): bool
{
    $cfg = cbtn_load();
    if (count($cfg['buttons']) >= CBTN_MAX_BUTTONS) {
        return false;
    }
    $button = ['kind' => $kind, 'label' => $label];
    if ($kind === 'u') {
        $button['url'] = $url;
    }
    $cfg['buttons'][] = $button;
    cbtn_save($cfg);
    return true;
}

/**
 * Returns true when the update was consumed by this module (so admin.php must not run).
 */
function cbtn_handle_admin(): bool
{
    global $from_id, $text, $datain, $user, $update, $admin_ids;

    $data = is_string($datain ?? null) ? $datain : '';
    $input = is_string($text ?? null) ? $text : '';
    $step = (string) ($user['step'] ?? '');
    $isCallback = strpos($data, 'cbtn:') === 0;
    $isCommand = preg_match('~^/channelbtn(?:@[A-Za-z0-9_]+)?$~i', $input) === 1;
    $inStep = strpos($step, 'cbtn_') === 0;

    if (!$isCallback && !$isCommand && !$inStep) {
        return false;
    }

    $adminIds = is_array($admin_ids ?? null) ? array_map('strval', $admin_ids) : [];
    if (!in_array((string) $from_id, $adminIds, true)) {
        if ($inStep) {
            cbtn_set_step('home');
        }
        if ($isCallback) {
            cbtn_answer('⛔️ این بخش فقط برای مدیران ربات است.', true);
        } else {
            sendmessage($from_id, '⛔️ این دستور فقط برای مدیران ربات است.');
        }
        return true;
    }

    if ($isCommand) {
        cbtn_set_step('home');
        cbtn_show_menu(false);
        return true;
    }

    if ($isCallback) {
        $parts = explode(':', $data);
        $action = $parts[1] ?? '';
        $cfg = cbtn_load();

        if ($action === 'menu') {
            cbtn_answer();
            cbtn_set_step('home');
            cbtn_show_menu(true);
        } elseif ($action === 'tog') {
            if (empty($cfg['enabled']) && ((string) $cfg['channel_id'] === '' || !$cfg['buttons'])) {
                cbtn_answer('ابتدا کانال را تنظیم کنید و حداقل یک دکمه اضافه کنید.', true);
                return true;
            }
            $cfg['enabled'] = empty($cfg['enabled']);
            cbtn_save($cfg);
            cbtn_answer();
            cbtn_show_menu(true);
        } elseif ($action === 'row') {
            $cfg['per_row'] = ((int) $cfg['per_row'] === 1) ? 2 : 1;
            cbtn_save($cfg);
            cbtn_answer();
            cbtn_show_menu(true);
        } elseif ($action === 'clr') {
            $cfg['buttons'] = [];
            $cfg['enabled'] = false;
            cbtn_save($cfg);
            cbtn_answer('همه‌ی دکمه‌ها پاک شدند.');
            cbtn_show_menu(true);
        } elseif ($action === 'd') {
            $index = (int) ($parts[2] ?? -1);
            $buttons = array_values($cfg['buttons']);
            if (isset($buttons[$index])) {
                array_splice($buttons, $index, 1);
                $cfg['buttons'] = $buttons;
                if (!$buttons) {
                    $cfg['enabled'] = false;
                }
                cbtn_save($cfg);
            }
            cbtn_answer();
            cbtn_show_menu(true);
        } elseif ($action === 'ch') {
            cbtn_answer();
            cbtn_set_step('cbtn_ch');
            cbtn_reply("📡 یک پست از کانال را همین‌جا <b>فوروارد</b> کنید، یا آیدی عددی (مثل <code>-100123…</code>) یا @username کانال را بفرستید.\n\nربات باید ادمین کانال باشد و دسترسی «Edit Messages of Others» داشته باشد.", cbtn_cancel_keyboard(), true);
        } elseif ($action === 'add') {
            if (count($cfg['buttons']) >= CBTN_MAX_BUTTONS) {
                cbtn_answer('حداکثر ' . CBTN_MAX_BUTTONS . ' دکمه مجاز است.', true);
                return true;
            }
            cbtn_answer();
            $rows = [];
            foreach (cbtn_kinds() as $code => $kindInfo) {
                $rows[] = [['text' => $kindInfo['label'], 'callback_data' => 'cbtn:k:' . $code]];
            }
            $rows[] = [['text' => '❌ انصراف', 'callback_data' => 'cbtn:menu']];
            cbtn_reply('نوع دکمه را انتخاب کنید:', json_encode(['inline_keyboard' => $rows], JSON_UNESCAPED_UNICODE), true);
        } elseif ($action === 'k') {
            $kind = (string) ($parts[2] ?? '');
            $kinds = cbtn_kinds();
            if (!isset($kinds[$kind])) {
                cbtn_answer();
                return true;
            }
            cbtn_answer();
            cbtn_set_step('cbtn_label', json_encode(['kind' => $kind], JSON_UNESCAPED_UNICODE));
            $rows = [];
            if ($kind !== 'u') {
                $rows[] = [['text' => 'استفاده از متن پیش‌فرض', 'callback_data' => 'cbtn:def:' . $kind]];
            }
            $rows[] = [['text' => '❌ انصراف', 'callback_data' => 'cbtn:menu']];
            $hint = $kind !== 'u' ? "\n\nمتن پیش‌فرض: " . cbtn_h($kinds[$kind]['label']) : '';
            cbtn_reply('متن روی دکمه را بفرستید (حداکثر ۶۴ کاراکتر).' . $hint, json_encode(['inline_keyboard' => $rows], JSON_UNESCAPED_UNICODE), true);
        } elseif ($action === 'def') {
            $kind = (string) ($parts[2] ?? '');
            $kinds = cbtn_kinds();
            if ($kind === '' || $kind === 'u' || !isset($kinds[$kind])) {
                cbtn_answer();
                return true;
            }
            cbtn_add_button($kind, $kinds[$kind]['label']);
            cbtn_answer('دکمه اضافه شد.');
            cbtn_set_step('home');
            cbtn_show_menu(true);
        } else {
            cbtn_answer();
        }
        return true;
    }

    // Text input while in one of our steps.
    if ($input === '' && $step !== 'cbtn_ch') {
        return true;
    }
    $incoming = is_array($update['message'] ?? null) ? $update['message'] : [];
    $isForward = isset($incoming['forward_origin']) || isset($incoming['forward_from_chat']);
    if ($input !== '' && $input[0] === '/' && !$isForward) {
        cbtn_set_step('home');
        return false;
    }
    $state = json_decode((string) ($user['Processing_value'] ?? ''), true);
    $state = is_array($state) ? $state : [];

    if ($step === 'cbtn_ch') {
        $channel = cbtn_resolve_channel($input, $incoming);
        if ($channel === null) {
            sendmessage($from_id, '❌ کانال پیدا نشد. یک پست کانال را فوروارد کنید یا آیدی/یوزرنیم صحیح را بفرستید.', cbtn_cancel_keyboard(), 'HTML');
            return true;
        }
        $cfg = cbtn_load();
        $cfg['channel_id'] = $channel['id'];
        $cfg['channel_title'] = $channel['title'];
        cbtn_save($cfg);
        cbtn_set_step('home');
        cbtn_show_menu(false);
        return true;
    }

    if ($step === 'cbtn_label') {
        $kinds = cbtn_kinds();
        $kind = (string) ($state['kind'] ?? '');
        $label = trim($input);
        if (!isset($kinds[$kind]) || $label === '' || mb_strlen($label) > 64) {
            sendmessage($from_id, '❌ متن دکمه باید بین ۱ تا ۶۴ کاراکتر باشد.', cbtn_cancel_keyboard(), 'HTML');
            return true;
        }
        if ($kind === 'u') {
            cbtn_set_step('cbtn_url', json_encode(['kind' => $kind, 'label' => $label], JSON_UNESCAPED_UNICODE));
            sendmessage($from_id, 'آدرس لینک را بفرستید (باید با https:// شروع شود).', cbtn_cancel_keyboard(), 'HTML');
            return true;
        }
        cbtn_add_button($kind, $label);
        cbtn_set_step('home');
        cbtn_show_menu(false);
        return true;
    }

    if ($step === 'cbtn_url') {
        $url = trim($input);
        $label = (string) ($state['label'] ?? '');
        if ($label === '' || !preg_match('~^https?://~i', $url) || !filter_var($url, FILTER_VALIDATE_URL)) {
            sendmessage($from_id, '❌ آدرس نامعتبر است. آدرس کامل با https:// را بفرستید.', cbtn_cancel_keyboard(), 'HTML');
            return true;
        }
        cbtn_add_button('u', $label, $url);
        cbtn_set_step('home');
        cbtn_show_menu(false);
        return true;
    }

    cbtn_set_step('home');
    return false;
}
