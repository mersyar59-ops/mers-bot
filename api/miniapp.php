<?php
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../function.php';
require_once __DIR__ . '/utils.php';
require_once __DIR__ . '/../botapi.php';
require_once __DIR__ . '/../panels.php';
require_once __DIR__ . '/../jdf.php';
require_once __DIR__ . '/../keyboard.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
date_default_timezone_set('Asia/Tehran');
ini_set('default_charset', 'UTF-8');
ini_set('error_log', 'error_log');
$ManagePanel = new ManagePanel();
$headers = getallheaders();
$setting = config_all('setting');
$method = $_SERVER['REQUEST_METHOD'];
$data = null;
if ($method == "GET") {
    $data = array(
        'actions' => isset($_GET['actions']) && is_string($_GET['actions']) ? $_GET['actions'] : '',
        'user_id' => isset($_GET['user_id']) && is_numeric($_GET['user_id']) ? (int) $_GET['user_id'] : 0,
        'page' => isset($_GET['page']) && is_numeric($_GET['page']) && $_GET['page'] > 0 ? (int) $_GET['page'] : 1,
        'limit' => isset($_GET['limit']) && is_numeric($_GET['limit']) && $_GET['limit'] > 0 ? (int) $_GET['limit'] : 10,
        'q' => isset($_GET['q']) && is_string($_GET['q']) ? $_GET['q'] : null,
        'username' => isset($_GET['username']) && is_string($_GET['username']) ? $_GET['username'] : null,
        'id_panel' => isset($_GET['country_id']) && is_string($_GET['country_id']) ? $_GET['country_id'] : "",
        'category_id' => isset($_GET['category_id']) && is_string($_GET['category_id']) ? $_GET['category_id'] : 0,
        'time_range_day' => isset($_GET['time_range_day']) && is_string($_GET['time_range_day']) ? $_GET['time_range_day'] : -1,
        'traffic_gb' => isset($_GET['traffic_gb']) && is_string($_GET['traffic_gb']) ? $_GET['traffic_gb'] : 0,
        'time_days' => isset($_GET['time_days']) && is_string($_GET['time_days']) ? $_GET['time_days'] : 0,
        'order_id' => isset($_GET['order_id']) && is_string($_GET['order_id']) ? $_GET['order_id'] : '',
        'help_id' => isset($_GET['help_id']) && is_numeric($_GET['help_id']) ? (int) $_GET['help_id'] : 0,
        'before_id' => isset($_GET['before_id']) && is_string($_GET['before_id']) ? $_GET['before_id'] : '',
        'message_id' => isset($_GET['message_id']) && is_string($_GET['message_id']) ? $_GET['message_id'] : '',
    );
} elseif ($method == "POST") {
    $data = json_decode(file_get_contents("php://input"), true);
}
if (!is_array($data)) {
    echo json_encode([
        'status' => false,
        'msg' => "Data invalid",
        'obj' => []
    ]);
    return;
}

$data = sanitize_recursive($data);

// Authenticate before touching anything else: the session token, not the
// client-supplied user_id, decides whose account this request acts on.
$usercheck = requireMiniappUser($headers, $tokencheck);
$data['user_id'] = $usercheck['id'];
$from_id = $usercheck['id'];
$textbotlang = languagechange();

$errorreport = topicId('errorreport');
$porsantreport = topicId('porsantreport');
$reporttest = topicId('reporttest');
$buyreport = topicId('buyreport');
$action = $data['actions'] ?? '';

function mini_invoices(array $data, string $method): void
{
    global $pdo, $textbotlang, $ManagePanel;

    if ($method !== "GET") {
        echo json_encode([
            'status' => false,
            'msg' => "Method invalid; must be GET",
        ]);
        return;
    }
    $limit = $data['limit'];
    if ($limit > 10)
        $limit = 10;
    $page = $data['page'];
    $user_id = $data['user_id'];
    $username = $data['q'];
    $offset = ($page - 1) * $limit;
    if ($username != null) {
        $querywhere = " AND username LIKE :username";
    } else {
        $querywhere = "";
    }
    $countStmt = $pdo->prepare("SELECT COUNT(*) as total FROM invoice WHERE id_user = :user_id AND (status = 'active' OR status = 'end_of_time'  OR status = 'end_of_volume' OR status = 'sendedwarn' OR Status = 'send_on_hold') $querywhere");
    $countStmt->bindValue(':user_id', $user_id);
    if ($username != null) {
        $username = "%$username%";
        $countStmt->bindValue(':username', $username, PDO::PARAM_STR);
    }
    $countStmt->execute();
    $totalItems = $countStmt->fetchColumn();
    $totalPages = ceil($totalItems / $limit);
    $stmt = $pdo->prepare("SELECT username,note,Service_location FROM invoice WHERE id_user = :user_id AND (status = 'active' OR status = 'end_of_time'  OR status = 'end_of_volume' OR status = 'sendedwarn' OR Status = 'send_on_hold') $querywhere  ORDER BY time_sell DESC LIMIT :limit OFFSET :offset ");
    $stmt->bindValue(':user_id', $user_id, PDO::PARAM_INT);
    $stmt->bindValue(':limit', $limit, PDO::PARAM_INT);
    $stmt->bindValue(':offset', $offset, PDO::PARAM_INT);
    if ($username != null) {
        $username = "%$username%";
        $stmt->bindValue(':username', $username, PDO::PARAM_STR);
    }
    $stmt->execute();
    $invoices = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $datauser = [];
    if (is_array($invoices)) {
        foreach ($invoices as $invoice) {
            $DataUserOut = $ManagePanel->DataUser($invoice['Service_location'], $invoice['username']);
            $expireTs = 0;
            if ($DataUserOut['status'] == "Unsuccessful") {
                $expire = $textbotlang['common']['labels']['unknown'];
            } else {
                $expireTs = (int) ($DataUserOut['expire'] ?? 0);
                $expire = $DataUserOut['expire'] ? jdate('Y/m/d', $DataUserOut['expire']) : $textbotlang['common']['labels']['unlimited'];
            }
            // Extra fields power the Mini App traffic bar and days-left badge.
            $dataLimit = isset($DataUserOut['data_limit']) && is_numeric($DataUserOut['data_limit']) ? (float) $DataUserOut['data_limit'] : 0;
            $usedTraffic = isset($DataUserOut['used_traffic']) && is_numeric($DataUserOut['used_traffic']) ? (float) $DataUserOut['used_traffic'] : 0;
            $datauser[] = [
                'username' => $invoice['username'],
                'status' => $DataUserOut['status'],
                'expire' => $expire,
                'note' => $invoice['note'],
                'days_left' => $expireTs > 0 ? (int) ceil(($expireTs - time()) / 86400) : null,
                'data_limit' => $dataLimit,
                'used_traffic' => $usedTraffic,
            ];
        }
    }
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => $datauser,
        'meta' => [
            'currentPage' => $page,
            'totalPages' => $totalPages,
            'totalItems' => $totalItems,
            'limit' => $limit
        ]
    ]);
}

function mini_service(array $data, string $method): void
{
    global $pdo, $textbotlang, $ManagePanel, $setting, $usercheck;

    if ($method !== "GET") {
        echo json_encode([
            'status' => false,
            'msg' => "Method invalid; must be GET",
        ]);
        return;
    }
    $user_id = $data['user_id'];
    $username = $data['username'];
    $stmt = $pdo->prepare("SELECT * FROM invoice WHERE id_user = :user_id AND (status = 'active' OR status = 'end_of_time'  OR status = 'end_of_volume' OR status = 'sendedwarn' OR Status = 'send_on_hold') AND username = :username");
    $stmt->bindValue(':user_id', $user_id, PDO::PARAM_INT);
    $stmt->bindValue(':username', $username, PDO::PARAM_STR);
    $stmt->execute();
    $invoice = $stmt->fetch(PDO::FETCH_ASSOC);
    if ($invoice) {
        $panel = select("marzban_panel", "*", "name_panel", $invoice['Service_location'], "select");
        if (!$panel) {
            http_response_code(404);
            echo json_encode([
                'status' => false,
                'msg' => "Panel Not Found",
                'obj' => []
            ]);
            return;
        }
        $DataUserOut = $ManagePanel->DataUser($invoice['Service_location'], $invoice['username']);
        if (!is_array($DataUserOut) || !array_key_exists('data_limit', $DataUserOut) || !array_key_exists('used_traffic', $DataUserOut)) {
            http_response_code(502);
            echo json_encode([
                'status' => false,
                'msg' => isset($DataUserOut['msg']) ? $DataUserOut['msg'] : "Service data unavailable",
                'obj' => []
            ]);
            return;
        }
        $data_limit_bytes = is_numeric($DataUserOut['data_limit']) ? (float) $DataUserOut['data_limit'] : 0;
        $used_traffic_bytes = is_numeric($DataUserOut['used_traffic']) ? (float) $DataUserOut['used_traffic'] : 0;
        $remaining_traffic_bytes = max($data_limit_bytes - $used_traffic_bytes, 0);
        $data_limit = $data_limit_bytes / pow(1024, 3);
        $used_Traffic = $used_traffic_bytes / pow(1024, 3);
        $remaining_traffic = $remaining_traffic_bytes / pow(1024, 3);
        $config = [];
        if (in_array($panel['type'], ['marzban', 'marzneshin', 'alireza_single', 'x-ui_single', 'hiddify'])) {
            if ($panel['sublink'] == "onsublink" && !empty($DataUserOut['subscription_url'])) {
                $config[] = [
                    'type' => "link",
                    'value' => $DataUserOut['subscription_url']
                ];
            }
            $user_links = $DataUserOut['links'] ?? ($DataUserOut['configs'] ?? null);
            if (is_array($user_links) && count($user_links) > 0) {
                $config[] = [
                    'type' => "config",
                    'value' => array_values($user_links)
                ];
            }
        } elseif ($panel['type'] == "WGDashboard") {
            $config[] = [
                'type' => "file",
                'value' => $DataUserOut['subscription_url'] ?? '',
                'filename' => $panel['inboundid'] . "_" . $invoice['id_user'] . "_" . $invoice['id_invoice'] . ".config"
            ];
        } elseif (in_array($panel['type'], ['mikrotik', 'ibsng'])) {
            $config[] = [
                'type' => "password",
                'value' => $DataUserOut['password'] ?? ''
            ];
        }
        if (isset($DataUserOut['sub_updated_at']) && $DataUserOut['sub_updated_at'] !== null) {
            $sub_updated = $DataUserOut['sub_updated_at'];
            $dateTime = new DateTime($sub_updated, new DateTimeZone('UTC'));
            $dateTime->setTimezone(new DateTimeZone('Asia/Tehran'));
            $lastupdate = jdate('Y/m/d H:i:s', $dateTime->getTimestamp());
        } else {
            $lastupdate = null;
        }
        if (($DataUserOut['online_at'] ?? null) == "online") {
            $lastonline = $textbotlang['common']['connection']['online'];
        } elseif (($DataUserOut['online_at'] ?? null) == "offline") {
            $lastonline = $textbotlang['common']['connection']['offline'];
        } else {
            if (isset($DataUserOut['online_at']) && $DataUserOut['online_at'] !== null) {
                $dateString = $DataUserOut['online_at'];
                $date = new DateTime($dateString, new DateTimeZone('UTC'));
                $date->setTimezone(new DateTimeZone('Asia/Tehran'));
                $lastonline = jdate('Y/m/d H:i:s', $date->getTimestamp());
            } else {
                $lastonline = $textbotlang['common']['connection']['notConnected'];
            }
        }
        $expireTimestamp = isset($DataUserOut['expire']) && is_numeric($DataUserOut['expire']) ? (int) $DataUserOut['expire'] : 0;
        $expirationDate = $expireTimestamp ? jdate('Y/m/d', $expireTimestamp) : $textbotlang['common']['labels']['unlimited'];
        $usernameOutput = $DataUserOut['username'] ?? $invoice['username'];
        echo json_encode([
            'status' => true,
            'msg' => "Successful",
            'obj' => array(
                'status' => $DataUserOut['status'],
                'username' => $usernameOutput,
                'product_name' => $invoice['name_product'],
                'total_traffic_gb' => round($data_limit, 2),
                'used_traffic_gb' => round($used_Traffic, 2),
                'remaining_traffic_gb' => round($remaining_traffic, 2),
                'expiration_time' => $expirationDate,
                'last_subscription_update' => $lastupdate,
                'online_at' => $lastonline,
                'service_output' => $config,
                'extra_volume' => mini_extra_volume_offer($panel),
                'help_enabled' => mini_help_enabled(),
            ),
        ]);
    } else {
        http_response_code(404);
        echo json_encode([
            'status' => false,
            'msg' => "Service Not  Found",
            'obj' => []
        ]);
    }
}

function mini_user_info(array $data, string $method): void
{
    global $pdo, $textbotlang, $tokencheck, $setting, $usernamebot;

    if ($method !== "GET") {
        echo json_encode([
            'status' => false,
            'msg' => "Method invalid; must be GET",
        ]);
        return;
    }
    $user_info = select("user", "*", "token", $tokencheck, "select");
    if ($user_info) {
        if ($user_info['codeInvitation'] == null) {
            $randomString = bin2hex(random_bytes(4));
            update("user", "codeInvitation", $randomString, "id", $user_info['id']);
            $user_info['codeInvitation'] = $randomString;
        }
        if ($user_info['number'] == "none") {
            $numberphone = $textbotlang['common']['labels']['receiptNotSent'];
        } else {
            $numberphone = $user_info['number'];
        }
        if ($user_info['number'] == "confrim number by admin") {
            $numberphone = $textbotlang['common']['labels']['confirmedByAdmin'];
        }
        $stmt = $pdo->prepare("SELECT COUNT(*) FROM invoice WHERE id_user = :id_user AND name_product != :name_product AND (status = 'active' OR status = 'end_of_time'  OR status = 'end_of_volume' OR status = 'sendedwarn' OR Status = 'send_on_hold')");
        $stmt->bindValue(':name_product', $textbotlang['common']['labels']['testServiceName'], PDO::PARAM_STR);
        $stmt->bindValue(':id_user', $user_info['id'], PDO::PARAM_INT);
        $stmt->execute();
        $countorder = (int) $stmt->fetchColumn();
        $stmt = $pdo->prepare("SELECT COUNT(*) FROM payment_report WHERE id_user = :from_id AND payment_Status = 'paid'");
        $stmt->execute([
            ':from_id' => $user_info['id']
        ]);
        $countpayment = (int) $stmt->fetchColumn();
        $groupuser = [
            'f' => $textbotlang['common']['roles']['normal'],
            'n' => $textbotlang['common']['roles']['agent'],
            'n2' => $textbotlang['common']['roles']['advancedAgent'],
        ][$user_info['agent']];
        $userjoin = jdate('Y/m/d', $user_info['register']);
        $affiliatesEnabled = check_active_btn($setting['keyboardmain'], "text_affiliates");
        echo json_encode([
            'status' => true,
            'msg' => "Successful",
            'obj' => [
                'balance' => $user_info['Balance'],
                'phone' => $numberphone,
                'count_order' => $countorder,
                'count_payment' => $countpayment,
                'group_type' => $groupuser,
                'time_join' => $userjoin,
                'affiliatescount' => $user_info['affiliatescount'],
                'affiliates_enabled' => $affiliatesEnabled,
                'test_enabled' => check_active_btn($setting['keyboardmain'], "text_usertest"),
                'help_enabled' => mini_help_enabled(),
                'invite_link' => $affiliatesEnabled ? "https://t.me/" . $usernamebot . "?start=" . $user_info['id'] : '',
                'invite_share_text' => (string) ($textbotlang['users']['affiliates']['shareInviteText'] ?? ''),

            ]
        ]);
    } else {
        http_response_code(404);
        echo json_encode([
            'status' => false,
            'msg' => "User Not  Found",
        ]);
    }
}

function mini_shop_enabled(): bool
{
    global $setting;

    return check_active_btn($setting['keyboardmain'] ?? '', 'text_sell');
}

function mini_require_shop(): bool
{
    global $textbotlang;

    if (mini_shop_enabled()) {
        return true;
    }
    http_response_code(403);
    echo json_encode([
        'status' => false,
        'msg' => $textbotlang['users']['buttonDisabled'] ?? 'این بخش در حال حاضر غیرفعال است.',
    ]);
    return false;
}

function mini_countries(array $data, string $method): void
{
    global $pdo, $setting, $textbotlang, $tokencheck;

    if ($method !== "GET") {
        echo json_encode([
            'status' => false,
            'msg' => "Method invalid; must be GET",
        ]);
        return;
    }
    if (!mini_require_shop()) {
        return;
    }
    $user_info = select("user", "*", "token", $tokencheck, "select");
    if ($user_info) {
        $stmt = $pdo->prepare("SELECT * FROM marzban_panel WHERE status = 'active' AND (agent = :agent OR agent = 'all') AND type != 'Manualsale'");
        $stmt->bindParam(':agent', $user_info['agent']);
        $stmt->execute();
        $panel_list = [];
        $setting = config_all('setting');
        ;
        $is_note = false;
        if ($setting['statusnamecustom'] == 'onnamecustom')
            $is_note = true;
        if ($setting['statusnoteforf'] == "0" && $user_info['agent'] == "f")
            $is_note = false;
        while ($result = $stmt->fetch(PDO::FETCH_ASSOC)) {
            if (in_array(usernameMethodKey($result['MethodUsername']), ['customUsername', 'customUsernameRandom'], true)) {
                $is_username = true;
            } else {
                $is_username = false;
            }
            $statuscustomvolume = panelAgentValue($result['customvolume'], $user_info['agent']);
            if (intval($statuscustomvolume) == 1 && $result['type'] != "Manualsale") {
                $is_custom = true;
            } else {
                $is_custom = false;
            }
            $hidden_users = json_decode($result['hide_user'] ?? '', true);
            if (is_array($hidden_users) && in_array($user_info['id'], $hidden_users))
                continue;
            $panel_list[] = [
                'id' => $result['code_panel'],
                'name' => $result['name_panel'],
                'is_custom' => $is_custom,
                'is_username' => $is_username,
                'is_note' => $is_note
            ];
        }
        echo json_encode([
            'status' => true,
            'msg' => "Successful",
            'obj' => $panel_list
        ]);
    } else {
        http_response_code(404);
        echo json_encode([
            'status' => false,
            'msg' => "User Not  Found",
        ]);
    }
}

function mini_categories(array $data, string $method): void
{
    global $setting, $tokencheck;

    if ($method !== "GET") {
        echo json_encode([
            'status' => false,
            'msg' => "Method invalid; must be GET",
        ]);
        return;
    }
    if (!mini_require_shop()) {
        return;
    }
    $user_info = select("user", "*", "token", $tokencheck, "select");
    if ($user_info) {
        $setting = config_all('setting');
        if ($setting['statuscategorygenral'] == "offcategorys") {
            echo json_encode(array(
                'status' => true,
                'msg' => "Successful",
                'obj' => []
            ));
            return;
        }
        $panel = select("marzban_panel", "*", "code_panel", $data['id_panel'], "select");
        if (empty($panel)) {
            echo json_encode(array(
                'status' => false,
                'msg' => "panel not fonud!(invalid id_panel)"
            ));
            return;
        }
        $categoryKeyboard = json_decode(KeyboardCategory($panel['name_panel'], $user_info['agent']), true);
        $category_list = [];
        foreach (($categoryKeyboard['inline_keyboard'] ?? []) as $row) {
            foreach ($row as $button) {
                $callback = $button['callback_data'] ?? '';
                if (!is_string($callback) || !str_starts_with($callback, 'categorynames_')) {
                    continue;
                }
                $categoryId = substr($callback, strlen('categorynames_'));
                if (!ctype_digit($categoryId)) {
                    continue;
                }
                $category_list[] = [
                    'id' => (int) $categoryId,
                    'name' => (string) ($button['text'] ?? ''),
                ];
            }
        }
        echo json_encode([
            'status' => true,
            'msg' => "Successful",
            'obj' => $category_list
        ]);
    } else {
        http_response_code(404);
        echo json_encode([
            'status' => false,
            'msg' => "User Not  Found",
        ]);
    }
}

function mini_time_ranges(array $data, string $method): void
{
    global $setting, $tokencheck;

    if ($method !== "GET") {
        echo json_encode([
            'status' => false,
            'msg' => "Method invalid; must be GET",
        ]);
        return;
    }
    if (!mini_require_shop()) {
        return;
    }
    $user_info = select("user", "*", "token", $tokencheck, "select");
    if ($user_info) {
        $setting = config_all('setting');
        if ($setting['statuscategory'] == "offcategory") {
            echo json_encode(array(
                'status' => true,
                'msg' => "Successful",
                'obj' => []
            ));
            return;
        }
        $category_time_list = [];
        $panel = select("marzban_panel", "*", "code_panel", $data['id_panel'], "select");
        if (empty($panel)) {
            echo json_encode(array(
                'status' => false,
                'msg' => "panel not fonud!(invalid id_panel)"
            ));
            return;
        }
        $timeKeyboard = json_decode(keyboardTimeCategory($panel['name_panel'], $user_info['agent'], 'mini_range_', 'backuser'), true);
        foreach (($timeKeyboard['inline_keyboard'] ?? []) as $row) {
            foreach ($row as $button) {
                $callback = $button['callback_data'] ?? '';
                if (!is_string($callback) || !str_starts_with($callback, 'mini_range_')) {
                    continue;
                }
                $day = substr($callback, strlen('mini_range_'));
                if (!preg_match('/^\d+$/', $day)) {
                    continue;
                }
                $category_time_list[] = [
                    'id' => 0,
                    'name' => (string) ($button['text'] ?? ''),
                    'day' => (int) $day,
                ];
            }
        }
        echo json_encode([
            'status' => true,
            'msg' => "Successful",
            'obj' => $category_time_list
        ]);
    } else {
        http_response_code(404);
        echo json_encode([
            'status' => false,
            'msg' => "User Not  Found",
        ]);
    }
}

function mini_services(array $data, string $method): void
{
    global $pdo, $setting, $tokencheck;

    if ($method !== "GET") {
        echo json_encode([
            'status' => false,
            'msg' => "Method invalid; must be GET",
        ]);
        return;
    }
    if (!mini_require_shop()) {
        return;
    }
    $product_list = [];
    $user_info = select("user", "*", "token", $tokencheck, "select");
    if ($user_info) {
        $setting = config_all('setting');
        $panel = select("marzban_panel", "*", "code_panel", $data['id_panel'], "select");
        if (empty($panel)) {
            echo json_encode(array(
                'status' => false,
                'msg' => "panel not fonud!(invalid id_panel)"
            ));
            return;
        }
        $category_remark = null;
        $category_remarks = "";
        $queryParams = [':loc' => $panel['name_panel'], ':ag' => $user_info['agent']];
        $categoryEnabled = ($setting['statuscategorygenral'] ?? '') === "oncategorys";
        $categoryId = $categoryEnabled ? (int)($data['category_id'] ?? 0) : 0;
        $selected_category_id = $categoryId ?: null;
        if ($categoryEnabled && $categoryId > 0) {
            $category_remark = select("category", "*", "id", $categoryId, "select");
            if (!is_array($category_remark) || !isset($category_remark['remark'])) {
                echo json_encode([
                    'status' => false,
                    'msg' => "category not found!(invalid category_id)",
                ]);
                return;
            }
            $category_remarks = "AND category = :catrem";
            $queryParams[':catrem'] = $category_remark['remark'];
            $selected_category_id = $category_remark['id'];
        } elseif ($categoryEnabled) {
            // In category mode, the bot requires a configured category before listing plans.
            $category_remarks = "AND 1 = 0";
        }
        $time_range_day = "";
        $timeCategoryEnabled = ($setting['statuscategory'] ?? '') === "oncategory";
        $timeRangeDay = (int)($data['time_range_day'] ?? -1);
        if ($timeCategoryEnabled && $timeRangeDay >= 0) {
            $allowedTimeRanges = [0, 1, 7, 30, 31, 60, 61, 90, 91, 120, 121, 180, 181, 365];
            if (in_array($timeRangeDay, $allowedTimeRanges, true)) {
                $time_range_day = "AND Service_time = :trd";
                $queryParams[':trd'] = $timeRangeDay;
            } else {
                $time_range_day = "AND 1 = 0";
            }
        }
        $stmt = $pdo->prepare("SELECT * FROM product WHERE (Location = :loc OR Location = '/all') AND agent = :ag $category_remarks $time_range_day ORDER BY display_order, id");
        $stmt->execute($queryParams);
        $product_list = [];
        $countorder = null;
        while ($result = $stmt->fetch(PDO::FETCH_ASSOC)) {
            $hide_panel = json_decode($result['hide_panel'], true);
            if (!is_array($hide_panel)) {
                $hide_panel = [];
            }
            if (in_array($panel['name_panel'], $hide_panel))
                continue;
            if ($result['one_buy_status'] == "1") {
                if ($countorder === null) {
                    $stmts2 = $pdo->prepare("SELECT COUNT(*) FROM invoice WHERE Status != 'Unpaid' AND id_user = :mp4");
                    $stmts2->execute([':mp4' => $user_info['id']]);
                    $countorder = (int) $stmts2->fetchColumn();
                }
                if ($countorder != 0)
                    continue;
            }
            if (intval($user_info['pricediscount']) != 0) {
                $resultper = ($result['price_product'] * $user_info['pricediscount']) / 100;
                $result['price_product'] = $result['price_product'] - $resultper;
            }
            $product_list[] = [
                'id' => $result['code_product'],
                'name' => $result['name_product'],
                'description' => $result['note'],
                'price' => $result['price_product'],
                'available' => ($result['status_product'] ?? '') !== 'disable',
                'traffic_gb' => $result['Volume_constraint'],
                'time_days' => intval($result['Service_time']),
                'category_id' => $selected_category_id,
                'country_id' => $panel['code_panel'],
                'time_range_id' => $result['Service_time']

            ];
        }
        echo json_encode([
            'status' => true,
            'msg' => "Successful",
            'obj' => $product_list
        ]);
    } else {
        http_response_code(404);
        echo json_encode([
            'status' => false,
            'msg' => "User Not  Found",
        ]);
    }
}

function mini_custom_price(array $data, string $method): void
{
    global $tokencheck;

    if ($method !== "GET") {
        echo json_encode([
            'status' => false,
            'msg' => "Method invalid; must be GET",
        ]);
        return;
    }
    if (!mini_require_shop()) {
        return;
    }
    $user_info = select("user", "*", "token", $tokencheck, "select");
    if ($user_info) {
        $panel = select("marzban_panel", "*", "code_panel", $data['id_panel'], "select");
        if (empty($panel)) {
            echo json_encode(array(
                'status' => false,
                'msg' => "panel not fonud!(invalid id_panel)"
            ));
            return;
        }
        $agentKey = $user_info['agent'];
        $statuscustomvolume = panelAgentValue($panel['customvolume'], $agentKey);
        $mainvolume = panelAgentValue($panel['mainvolume'], $agentKey);
        $maxvolume = panelAgentValue($panel['maxvolume'], $agentKey);
        $maintime = panelAgentValue($panel['maintime'], $agentKey);
        $maxtime = panelAgentValue($panel['maxtime'], $agentKey);
        $traffic_price = panelAgentValue($panel['pricecustomvolume'], $agentKey);
        $time_price = panelAgentValue($panel['pricecustomtime'], $agentKey);
        if (intval($statuscustomvolume) == 1 && $panel['type'] != "Manualsale") {
            $price = ($traffic_price * intval($data['traffic_gb'])) + ($time_price * intval($data['time_days']));
        } else {
            $price = false;
        }
        echo json_encode([
            'status' => true,
            'msg' => "Successful",
            'obj' => array(
                'price' => $price,
                'traffic_min' => intval($mainvolume),
                'traffic_max' => intval($maxvolume),
                'time_min' => intval($maintime),
                'time_max' => intval($maxtime)
            )
        ]);
    } else {
        http_response_code(404);
        echo json_encode([
            'status' => false,
            'msg' => "User Not  Found",
        ]);
    }
}

function mini_purchase(array $data, string $method): void
{
    global $pdo, $setting, $textbotlang, $ManagePanel, $errorreport, $porsantreport, $buyreport, $usercheck;

    if ($method !== "POST") {
        echo json_encode([
            'status' => false,
            'msg' => "Method invalid; must be POST",
        ]);
        return;
    }
    if (!mini_require_shop()) {
        return;
    }
    if (!empty($data['custom_username']) && !preg_match('~(?!_)^[a-z][a-z\d_]{2,32}(?<!_)$~i', (string) $data['custom_username'])) {
        http_response_code(400);
        echo json_encode(array(
            'status' => false,
            'msg' => strip_tags($textbotlang['users']['invalidusername'])
        ));
        return;
    }
    $panel = select("marzban_panel", "*", "code_panel", $data['country_id'] ?? '', "select");
    if (empty($panel)) {
        http_response_code(500);
        echo json_encode(array(
            'status' => false,
            'msg' => $textbotlang['users']['sell']['panelMissing']
        ));
        return;
    }
    if ($panel['status'] == "disable") {
        http_response_code(500);
        echo json_encode(array(
            'status' => false,
            'msg' => $textbotlang['users']['sell']['panelInactive']
        ));
        return;
    }
    $needsUsername = in_array(usernameMethodKey($panel['MethodUsername']), ['customUsername', 'customUsernameRandom'], true);
    $customUsername = isset($data['custom_username']) && is_string($data['custom_username']) ? trim($data['custom_username']) : '';
    if ($needsUsername && $customUsername === '') {
        http_response_code(400);
        echo json_encode(array(
            'status' => false,
            'msg' => $textbotlang['users']['selectusername'] ?? 'لطفاً نام کاربری دلخواه را وارد کنید.'
        ));
        return;
    }
    $user_info = $usercheck;
    if (empty($data['custom_service'])) {
        $product = select("product", "*", "code_product", $data['service_id'] ?? '', "select");
        if (!empty($product)) {
            $setting = config_all('setting');
            $productLocation = $product['Location'] ?? '';
            $allowedLocation = ($productLocation === $panel['name_panel'] || $productLocation === '/all');
            $hide_panel = json_decode($product['hide_panel'] ?? '', true);
            if (!is_array($hide_panel)) {
                $hide_panel = [];
            }
            $categoryAllowed = true;
            if (($setting['statuscategorygenral'] ?? '') === 'oncategorys') {
                $categoryStmt = $pdo->prepare("SELECT id FROM category WHERE remark = :remark LIMIT 1");
                $categoryStmt->execute([':remark' => (string)($product['category'] ?? '')]);
                $categoryAllowed = (bool)$categoryStmt->fetchColumn();
            }
            $durationAllowed = true;
            if (($setting['statuscategory'] ?? '') === 'oncategory') {
                $allowedTimeRanges = ['0', '1', '7', '30', '31', '60', '61', '90', '91', '120', '121', '180', '181', '365'];
                $durationAllowed = in_array((string)($product['Service_time'] ?? ''), $allowedTimeRanges, true);
            }
            $blocked = !$allowedLocation
                || ($product['agent'] ?? null) !== $user_info['agent']
                || in_array($panel['name_panel'], $hide_panel)
                || !$categoryAllowed
                || !$durationAllowed
                || ($product['status_product'] ?? '') === 'disable';
            if (!$blocked && ($product['one_buy_status'] ?? null) == "1") {
                $stmtOneBuy = $pdo->prepare("SELECT COUNT(*) FROM invoice WHERE Status != 'Unpaid' AND id_user = :uid");
                $stmtOneBuy->execute([':uid' => $user_info['id']]);
                if ((int) $stmtOneBuy->fetchColumn() != 0) {
                    $blocked = true;
                }
            }
            if ($blocked) {
                http_response_code(403);
                echo json_encode(array(
                    'status' => false,
                    'msg' => $textbotlang['users']['sell']['productNotFound']
                ));
                return;
            }
        }
    } else {
        $agentKey = $user_info['agent'];
        if (intval(panelAgentValue($panel['customvolume'], $agentKey)) !== 1 || $panel['type'] == "Manualsale") {
            http_response_code(403);
            echo json_encode(array(
                'status' => false,
                'msg' => $textbotlang['users']['sell']['invalidVolumeRestart']
            ));
            return;
        }
        $mainvolume = panelAgentValue($panel['mainvolume'], $agentKey);
        $maxvolume = panelAgentValue($panel['maxvolume'], $agentKey);
        $maintime = panelAgentValue($panel['maintime'], $agentKey);
        $maxtime = panelAgentValue($panel['maxtime'], $agentKey);
        $custompricevalue = panelAgentValue($panel['pricecustomvolume'], $agentKey);
        $customtimevalueprice = panelAgentValue($panel['pricecustomtime'], $agentKey);
        $customsrvice = $data['custom_service'];
        if (!is_array($customsrvice) || !isset($customsrvice['traffic_gb'], $customsrvice['time_days'])
            || !is_numeric($customsrvice['traffic_gb']) || !is_numeric($customsrvice['time_days'])) {
            http_response_code(500);
            echo json_encode(array(
                'status' => false,
                'msg' => $textbotlang['users']['sell']['invalidVolumeRestart']
            ));
            return;
        }
        $product = array(
            'code_product' => "customvolume",
            'name_product' => $textbotlang['users']['customSellVolume']['title'],
            'Volume_constraint' => (int) $customsrvice['traffic_gb'],
            'Service_time' => (int) $customsrvice['time_days'],
            'Location' => $panel['name_panel'],
            'category' => null,
            'price_product' => ((int) $customsrvice['traffic_gb'] * $custompricevalue) + ((int) $customsrvice['time_days'] * $customtimevalueprice)
        );
        if (intval($product['Volume_constraint']) > $maxvolume or intval($product['Volume_constraint']) < $mainvolume) {
            http_response_code(500);
            echo json_encode(array(
                'status' => false,
                'msg' => $textbotlang['users']['sell']['invalidVolumeRestart']
            ));
            return;
        }
        if (intval($product['Service_time']) > $maxtime or intval($product['Service_time']) < $maintime) {
            http_response_code(500);
            echo json_encode(array(
                'status' => false,
                'msg' => $textbotlang['users']['sell']['invalidTimeRestart']
            ));
            return;
        }
        if ($product['price_product'] <= 0) {
            http_response_code(403);
            echo json_encode(array(
                'status' => false,
                'msg' => $textbotlang['users']['sell']['invalidVolumeRestart']
            ));
            return;
        }
    }
    if (empty($product)) {
        http_response_code(500);
        echo json_encode(array(
            'status' => false,
            'msg' => $textbotlang['users']['sell']['productNotFound']
        ));
        return;
    }
    if (intval($user_info['pricediscount']) != 0) {
        $result = ($product['price_product'] * $user_info['pricediscount']) / 100;
        $product['price_product'] = $product['price_product'] - $result;
        sendmessage($user_info['id'], sprintf($textbotlang['users']['Discount']['discountapplied'], $user_info['pricediscount']), null, 'HTML');
    }
    $price_product = $product['price_product'];

    $directSettingRow = ['value' => config_get('shop', 'statusdirectpabuy')];
    $directSetting = is_array($directSettingRow) ? $directSettingRow['value'] : '';
    if ($price_product > 0 && $user_info['agent'] != "n2" && (float) $user_info['Balance'] < $price_product) {
        $directMethods = $directSetting === "offdirectbuy" ? array() : mini_wallet_methods($user_info);
        if ($directSetting === "offdirectbuy" || !$directMethods) {
            http_response_code(500);
            echo json_encode(array(
                'status' => false,
                'msg' => $textbotlang['users']['Balance']['lessThanPrice']
            ));
            return;
        }
        try {
            $randomString = bin2hex(random_bytes(4));
            $username_ac = generateUsername($user_info['id'], $panel['MethodUsername'], $user_info['username'], $randomString, $customUsername !== '' ? $customUsername : null, $panel['namecustom'], $user_info['namecustom']);
            $username_ac = strtolower($username_ac);
            $DataUserOut = $ManagePanel->DataUser($panel['name_panel'], $username_ac);
            if (isset($DataUserOut['username']) || rowExists("invoice", "username", $username_ac)) {
                http_response_code(500);
                echo json_encode(array(
                    'status' => false,
                    'msg' => $textbotlang['users']['sell']['usernameExists']
                ));
                return;
            }
            $notifctions = json_encode(array(
                'volume' => false,
                'time' => false,
            ));
            $stmt = $pdo->prepare("INSERT IGNORE INTO invoice (id_user, id_invoice, username,time_sell, Service_location, name_product, price_product, Volume, Service_time,Status,note,refral,notifctions) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $custom_note = isset($data['custom_note']) && strlen(strval($data['custom_note'])) > 1 ? $data['custom_note'] : null;
            $stmt->execute([$user_info['id'], $randomString, $username_ac, time(), $panel['name_panel'], $product['name_product'], $price_product, $product['Volume_constraint'], $product['Service_time'], "unpaid", $custom_note, $user_info['affiliates'], $notifctions]);
            if ($stmt->rowCount() === 0) {
                http_response_code(500);
                echo json_encode(array(
                    'status' => false,
                    'msg' => $textbotlang['users']['sell']['usernameExists']
                ));
                return;
            }
        } catch (Throwable $e) {
            error_log("Direct purchase invoice failed for user {$user_info['id']}: " . $e->getMessage());
            http_response_code(500);
            echo json_encode(array(
                'status' => false,
                'msg' => $textbotlang['users']['sell']['subscriptionError']
            ));
            return;
        }
        echo json_encode(array(
            'success' => true,
            'requires_payment' => true,
            'message' => "payment_required",
            'order_id' => $randomString,
            'service' => array(
                'id' => $randomString,
                'username' => $username_ac,
                'status' => 'unpaid',
            ),
            'payment' => array(
                'amount' => (int) round($price_product - (float) $user_info['Balance']),
                'price' => (int) round($price_product),
                'balance' => (int) $user_info['Balance'],
                'username' => $username_ac,
                'methods' => $directMethods,
            ),
        ));
        return;
    }

    $charged = false;
    if ($price_product > 0) {
        if ($user_info['agent'] == "n2") {
            $min_balance = intval($user_info['maxbuyagent']) != 0 ? -intval($user_info['maxbuyagent']) : PHP_INT_MIN;
            $error_msg = $textbotlang['users']['Balance']['maxpurchasereached'];
        } else {
            $min_balance = 0;
            $error_msg = $textbotlang['users']['Balance']['lessThanPrice'];
        }
        $stmt = $pdo->prepare("UPDATE user SET Balance = Balance - :price WHERE id = :id AND Balance - :price_check >= :min_balance");
        $stmt->execute([':price' => $price_product, ':id' => $user_info['id'], ':price_check' => $price_product, ':min_balance' => $min_balance]);
        if ($stmt->rowCount() === 0) {
            http_response_code(500);
            echo json_encode(array(
                'status' => false,
                'msg' => $error_msg
            ));
            return;
        }
        $charged = true;
    }

    $randomString = bin2hex(random_bytes(4));

    $rolledBack = false;
    $refundOnFailure = function () use ($pdo, $user_info, $price_product, $randomString, &$charged, &$rolledBack) {
        if ($rolledBack) {
            return;
        }
        $rolledBack = true;

        try {
            $stmt = $pdo->prepare("DELETE FROM invoice WHERE id_invoice = :id_invoice");
            $stmt->execute([':id_invoice' => $randomString]);
        } catch (Exception $e) {
            error_log("Failed to roll back invoice {$randomString}: " . $e->getMessage());
        }

        if (!$charged) {
            return;
        }

        try {
            $stmt = $pdo->prepare("UPDATE user SET Balance = Balance + :price WHERE id = :id");
            $stmt->execute([':price' => $price_product, ':id' => $user_info['id']]);
            $charged = false;
        } catch (Exception $e) {
            error_log("Failed to refund user {$user_info['id']}: " . $e->getMessage());
        }
    };

    try {
        $username_ac = generateUsername($user_info['id'], $panel['MethodUsername'], $user_info['username'], $randomString, $customUsername !== '' ? $customUsername : null, $panel['namecustom'], $user_info['namecustom']);
        $username_ac = strtolower($username_ac);
        $DataUserOut = $ManagePanel->DataUser($panel['name_panel'], $username_ac);
        if (isset($DataUserOut['username']) || rowExists("invoice", "username", $username_ac)) {
            $refundOnFailure();
            http_response_code(500);
            echo json_encode(array(
                'status' => false,
                'msg' => $textbotlang['users']['sell']['usernameExists']
            ));
            return;
        }
        $notifctions = json_encode(array(
            'volume' => false,
            'time' => false,
        ));
        $stmt = $pdo->prepare("INSERT IGNORE INTO invoice (id_user, id_invoice, username,time_sell, Service_location, name_product, price_product, Volume, Service_time,Status,note,refral,notifctions) VALUES (?, ?, ?, ?, ?, ?, ?, ?,?,?,?,?,?)");
        $Status = "active";
        $date = time();
        $custom_note = isset($data['custom_note']) && strlen(strval($data['custom_note'])) > 1 ? $data['custom_note'] : null;
        $stmt->execute([$user_info['id'], $randomString, $username_ac, $date, $panel['name_panel'], $product['name_product'], $price_product, $product['Volume_constraint'], $product['Service_time'], $Status, $custom_note, $user_info['affiliates'], $notifctions]);
        $datetimestep = strtotime("+" . $product['Service_time'] . "days");
        if ($product['Service_time'] == 0) {
            $datetimestep = 0;
        } else {
            $datetimestep = strtotime(date("Y-m-d H:i:s", $datetimestep));
        }
        $datac = array(
            'expire' => $datetimestep,
            'data_limit' => $product['Volume_constraint'] * pow(1024, 3),
            'from_id' => $user_info['id'],
            'username' => $user_info['username'],
            'type' => 'buy'
        );
        $dataoutput = $ManagePanel->createUser($panel['name_panel'], $product['code_product'], $username_ac, $datac);
        if (!is_array($dataoutput) || ($dataoutput['username'] ?? null) == null) {
            $refundOnFailure();

            http_response_code(500);
            echo json_encode(array(
                'status' => false,
                'msg' => $textbotlang['users']['sell']['subscriptionError']
            ));

            $errorDetail = json_encode(is_array($dataoutput) ? ($dataoutput['msg'] ?? null) : null);
            $texterros = sprintf($textbotlang['Admin']['reportgroup']['errorSubscriptionCreateAdmin'], $errorDetail, $user_info['id'], $user_info['username'], $panel['name_panel']);
            sendReport($texterros, $setting['Channel_Report'], $errorreport);
            return;
        }
    } catch (Throwable $e) {
        error_log("Purchase failed for user {$user_info['id']}: " . $e->getMessage());
        $refundOnFailure();

        http_response_code(500);
        echo json_encode(array(
            'status' => false,
            'msg' => $textbotlang['users']['sell']['subscriptionError']
        ));
        return;
    }

    $config = "";
    $output_config_link = $panel['sublink'] == "onsublink" ? ($dataoutput['subscription_url'] ?? "") : "";
    if ($panel['config'] == "onconfig" && is_array($dataoutput['configs'] ?? null)) {
        foreach ($dataoutput['configs'] as $link) {
            $config .= "\n" . $link;
        }
    }
    $textbotlang['textbot']['afterPay'] = $panel['type'] == "Manualsale" ? $textbotlang['textbot']['manual'] : $textbotlang['textbot']['afterPay'];
    $textbotlang['textbot']['afterPay'] = $panel['type'] == "WGDashboard" ? $textbotlang['textbot']['wgDashboard'] : $textbotlang['textbot']['afterPay'];
    $textbotlang['textbot']['afterPay'] = $panel['type'] == "ibsng" || $panel['type'] == "mikrotik" ? $textbotlang['textbot']['afterPayIbsng'] : $textbotlang['textbot']['afterPay'];
    if (intval($product['Service_time']) == 0)
        $product['Service_time'] = $textbotlang['users']['status']['unlimited'];
    if (intval($product['Volume_constraint']) == 0)
        $product['Volume_constraint'] = $textbotlang['users']['status']['unlimited'];
    $textcreatuser = str_replace('{username}', "<code>{$dataoutput['username']}</code>", $textbotlang['textbot']['afterPay']);
    $textcreatuser = str_replace('{name_service}', $product['name_product'], $textcreatuser);
    $textcreatuser = str_replace('{location}', $panel['name_panel'], $textcreatuser);
    $textcreatuser = str_replace('{day}', $product['Service_time'], $textcreatuser);
    $textcreatuser = str_replace('{volume}', $product['Volume_constraint'], $textcreatuser);
    $textcreatuser = str_replace('{config}', "<code>{$output_config_link}</code>", $textcreatuser);
    $textcreatuser = str_replace('{links}', $config, $textcreatuser);
    $textcreatuser = str_replace('{links2}', $output_config_link, $textcreatuser);
    sendMessageService($panel, $dataoutput['configs'] ?? null, $output_config_link, $user_info['username'], null, $textcreatuser, $randomString, $user_info['id'], __DIR__ . '/../images.jpg');
    if (in_array(usernameMethodKey($panel['MethodUsername']), ['customTextSequential', 'usernameSequential', 'numericIdSequential', 'agentCustomTextSequential'], true)) {
        $value = intval($user_info['number_username']) + 1;
        update("user", "number_username", $value, "id", $user_info['id']);
        if (in_array(usernameMethodKey($panel['MethodUsername']), ['customTextSequential', 'agentCustomTextSequential'], true)) {
            $value = intval($setting['numbercount']) + 1;
            config_set('setting', 'numbercount', (string) $value);
        }
    }
    $affiliatescommission = select("affiliates", "*", null, null, "select");
    $marzbanporsant_one_buy = select("affiliates", "*", null, null, "select");
    $stmt = $pdo->prepare("SELECT COUNT(*) FROM invoice WHERE name_product != :name_product AND id_user = :id_user");
    $stmt->bindParam(':id_user', $user_info['id']);
    $stmt->bindParam(':name_product', $textbotlang['common']['labels']['testServiceName']);
    $stmt->execute();
    $countinvoice = (int) $stmt->fetchColumn();
    if ($affiliatescommission['status_commission'] == "oncommission" && ($user_info['affiliates'] != null && intval($user_info['affiliates']) != 0)) {
        if ($marzbanporsant_one_buy['porsant_one_buy'] == "on_buy_porsant") {
            if ($countinvoice == 1) {
                $result = ($product['price_product'] * $setting['affiliatespercentage']) / 100;
                $user_Balance = select("user", "*", "id", $user_info['affiliates'], "select");
                $Balance_prim = $user_Balance['Balance'] + $result;
                if (intval($setting['scorestatus']) == 1) {
                    sendmessage($user_info['affiliates'], $textbotlang['users']['affiliates']['pointsEarned2'], null, 'html');
                    $scorenew = $user_Balance['score'] + 2;
                    update("user", "score", $scorenew, "id", $user_info['affiliates']);
                }
                update("user", "Balance", $Balance_prim, "id", $user_info['affiliates']);
                $result = number_format($result);
                $dateacc = date('Y/m/d H:i:s');
                $textadd = sprintf($textbotlang['users']['affiliates']['commissionPaidMiniapp'], $result);
                $textreportport = sprintf($textbotlang['Admin']['reportgroup']['commissionPaidMiniapp'], $result, $user_info['affiliates'], $user_info['id'], $dateacc);
                if (strlen($setting['Channel_Report']) > 0) {
                    telegram('sendmessage', [
                        'chat_id' => $setting['Channel_Report'],
                        'message_thread_id' => $porsantreport,
                        'text' => $textreportport,
                        'parse_mode' => "HTML"
                    ]);
                }
                sendmessage($user_info['affiliates'], $textadd, null, 'HTML');
            } else {

                $result = ($product['price_product'] * $setting['affiliatespercentage']) / 100;
                $user_Balance = select("user", "*", "id", $user_info['affiliates'], "select");
                $Balance_prim = $user_Balance['Balance'] + $result;
                if (intval($setting['scorestatus']) == 1) {
                    sendmessage($user_info['affiliates'], $textbotlang['users']['affiliates']['pointsEarned2b'], null, 'html');
                    $scorenew = $user_Balance['score'] + 2;
                    update("user", "score", $scorenew, "id", $user_info['affiliates']);
                }
                update("user", "Balance", $Balance_prim, "id", $user_info['affiliates']);
                $result = number_format($result);
                $dateacc = date('Y/m/d H:i:s');
                $textadd = sprintf($textbotlang['users']['affiliates']['commissionPaidMiniapp2'], $result);
                $textreportport = sprintf($textbotlang['Admin']['reportgroup']['commissionPaidMiniapp2'], $result, $user_info['affiliates'], $user_info['id'], $dateacc);
                if (strlen($setting['Channel_Report']) > 0) {
                    telegram('sendmessage', [
                        'chat_id' => $setting['Channel_Report'],
                        'message_thread_id' => $porsantreport,
                        'text' => $textreportport,
                        'parse_mode' => "HTML"
                    ]);
                }
                sendmessage($user_info['affiliates'], $textadd, null, 'HTML');
            }
        }
    }
    if (intval($setting['scorestatus']) == 1) {
        sendmessage($user_info['id'], $textbotlang['users']['affiliates']['pointsEarned1'], null, 'html');
        $scorenew = $user_info['score'] + 1;
        update("user", "score", $scorenew, "id", $user_info['id']);
    }
    $balanceformatsell = number_format(select("user", "Balance", "id", $user_info['id'], "select")['Balance'], 0);
    $textonebuy = "";
    if ($countinvoice == 1) {
        $textonebuy = $textbotlang['common']['labels']['firstPurchase'];
    }
    $balanceformatsellbefore = number_format($user_info['Balance'], 0);
    $Response = json_encode([
        'inline_keyboard' => [
            [
                ['text' => $textbotlang['Admin']['manageUser']['manageUserBtn'], 'callback_data' => 'manageuser_' . $user_info['id']],
            ],
        ]
    ]);
    $timejalali = jdate('Y/m/d H:i:s');
    $text_report = sprintf($textbotlang['Admin']['reportgroup']['accountCreatedMiniapp'], $textonebuy, $user_info['id'], $user_info['username'], $username_ac, $panel['name_panel'], $product['name_product'], $product['Service_time'], $product['Volume_constraint'], $balanceformatsellbefore, $balanceformatsell, $randomString, $user_info['agent'], $user_info['number'], $product['category'], $product['price_product'], $timejalali);
    if (strlen($setting['Channel_Report']) > 0) {
        telegram('sendmessage', [
            'chat_id' => $setting['Channel_Report'],
            'message_thread_id' => $buyreport,
            'text' => $text_report,
            'parse_mode' => "HTML",
            'reply_markup' => $Response
        ]);
    }
    echo json_encode(array(
        'success' => true,
        "message" => "ok",
        "order_id" => $randomString,
        "service" => array(
            'id' => $randomString,
            "username" => $username_ac,
            "status" => "active",
            "expire" => $datetimestep,
            "subscription_url" => $output_config_link,
            "configs" => is_array($dataoutput['configs'] ?? null) ? array_values($dataoutput['configs']) : array(),
            "password" => $dataoutput['subscription_url'] ?? '',
            "type" => $panel['type'],
        )
    ));
}

function mini_app_config(array $data, string $method): void
{
    global $usernamebot, $setting;

    if ($method !== "GET") {
        echo json_encode([
            'status' => false,
            'msg' => "Method invalid; must be GET",
        ]);
        return;
    }
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => [
            'bot_username' => $usernamebot,
            'shop_enabled' => mini_shop_enabled(),
            'affiliates_enabled' => check_active_btn($setting['keyboardmain'], "text_affiliates"),
            'support_enabled' => mini_support_enabled(),
        ],
    ]);
}

function mini_pay_range($name, $agent, $default = 0)
{
    $raw = (string) getPaySettingValue($name, '');
    $decoded = json_decode($raw, true);
    if (is_array($decoded)) {
        return isset($decoded[$agent]) ? intval($decoded[$agent]) : $default;
    }
    return $raw === '' ? $default : intval($raw);
}

function mini_wallet_methods($user)
{
    $agent = $user['agent'];
    $globalMin = mini_pay_range('minbalance', $agent);
    $globalMax = mini_pay_range('maxbalance', $agent);
    $methods = [];
    $push = function ($id, $label, $minKey, $maxKey) use (&$methods, $agent, $globalMin, $globalMax) {
        $min = max($globalMin, mini_pay_range($minKey, $agent), 5000);
        $methodMax = mini_pay_range($maxKey, $agent);
        $max = $globalMax > 0 ? ($methodMax > 0 ? min($globalMax, $methodMax) : $globalMax) : $methodMax;
        if ($max > 0 && $max < $min) {
            return;
        }
        $methods[] = ['id' => $id, 'label' => $label, 'min' => $min, 'max' => $max];
    };
    if (trim((string) getPaySettingValue('zarinpalstatus', '')) === 'onzarinpal') {
        $push('zarinpal', 'زرین‌پال', 'minbalancezarinpal', 'maxbalancezarinpal');
    }
    if (trim((string) getPaySettingValue('statusaqayepardakht', '')) === 'onaqayepardakht') {
        $push('aqayepardakht', 'آقای پرداخت', 'minbalanceaqayepardakht', 'maxbalanceaqayepardakht');
    }
    $varizaToken = trim((string) getPaySettingValue('variza_api_token', ''));
    $varizaSecret = trim((string) getPaySettingValue('variza_webhook_secret', ''));
    if (trim((string) getPaySettingValue('variza_status', 'offvariza')) === 'onvariza' && $varizaToken !== '' && $varizaToken !== '0' && $varizaSecret !== '' && $varizaSecret !== '0') {
        $push('variza', 'وریزا', 'minbalancevariza', 'maxbalancevariza');
    }
    $cartStatus = trim((string) getPaySettingValue('Cartstatus', ''));
    if ($cartStatus === 'oncard' && intval($user['cardpayment']) == 1) {
        $cartMin = mini_pay_range('minbalancecart', $agent);
        $cartMax = mini_pay_range('maxbalancecart', $agent);
        if ($cartMin <= 0) {
            $cartMin = 10000;
        }
        if ($cartMax <= 0 || $cartMax >= $cartMin) {
            $methods[] = ['id' => 'cart', 'label' => 'کارت به کارت', 'min' => $cartMin, 'max' => $cartMax];
        }
    }
    return $methods;
}

function mini_wallet_info(array $data, string $method): void
{
    global $setting, $usercheck;

    if ($method !== "GET") {
        echo json_encode([
            'status' => false,
            'msg' => "Method invalid; must be GET",
        ]);
        return;
    }
    $debt = 0;
    if (intval($setting['Debtsettlement']) == 1 && intval($usercheck['Balance']) < 0) {
        $debt = abs(intval($usercheck['Balance']));
    }
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => [
            'balance' => intval($usercheck['Balance']),
            'debt' => $debt,
            'methods' => mini_wallet_methods($usercheck),
        ],
    ]);
}

function mini_wallet_topup(array $data, string $method): void
{
    global $pdo, $setting, $textbotlang, $usercheck, $usernamebot;

    if ($method !== "POST") {
        echo json_encode([
            'status' => false,
            'msg' => "Method invalid; must be POST",
        ]);
        return;
    }
    $price = isset($data['price']) && is_numeric($data['price']) ? intval($data['price']) : 0;
    $gateway = isset($data['method']) && is_string($data['method']) ? $data['method'] : '';
    $methods = [];
    foreach (mini_wallet_methods($usercheck) as $item) {
        $methods[$item['id']] = $item;
    }
    if (!isset($methods[$gateway])) {
        http_response_code(400);
        echo json_encode([
            'status' => false,
            'msg' => $textbotlang['users']['Balance']['selectPayment'] ?? 'روش پرداخت نامعتبر است',
        ]);
        return;
    }
    $range = $methods[$gateway];
    $min = $range['min'];
    if (intval($setting['Debtsettlement']) == 1 && intval($usercheck['Balance']) < 0) {
        $min = max($min, abs(intval($usercheck['Balance'])));
    }
    if ($price < $min || ($range['max'] > 0 && $price > $range['max'])) {
        http_response_code(400);
        $rangeError = $range['max'] > 0
            ? sprintf($textbotlang['users']['Balance']['amountRangeError'] ?? 'مبلغ باید بین %s تا %s تومان باشد', number_format($min), number_format($range['max']))
            : sprintf('مبلغ باید حداقل %s تومان باشد', number_format($min));
        echo json_encode([
            'status' => false,
            'msg' => $rangeError,
        ]);
        return;
    }
    $order_id = bin2hex(random_bytes(5));
    $dateacc = date('Y/m/d H:i:s');
    $errorText = $textbotlang['users']['Balance']['errorLinkPayment'] ?? 'خطا در ایجاد لینک پرداخت';
    try {
        if ($gateway === 'zarinpal') {
            $pay = createPayZarinpal($price, $order_id);
            if (!is_array($pay) || ($pay['data']['code'] ?? null) != 100 || empty($pay['data']['authority'])) {
                throw new RuntimeException('zarinpal link');
            }
            $stmt = $pdo->prepare("INSERT INTO payment_report (id_user,id_order,time,price,payment_Status,Payment_Method,id_invoice,dec_not_confirmed) VALUES (?,?,?,?,?,?,?,?)");
            $stmt->execute([$usercheck['id'], $order_id, $dateacc, $price, 'Unpaid', 'zarinpal', '0|0', $pay['data']['authority']]);
            $url = "https://www.zarinpal.com/pg/StartPay/" . $pay['data']['authority'];
        } elseif ($gateway === 'aqayepardakht') {
            $pay = createPayaqayepardakht($price, $order_id);
            if (!is_array($pay) || ($pay['status'] ?? '') !== 'success' || empty($pay['transid'])) {
                throw new RuntimeException('aqayepardakht link');
            }
            $stmt = $pdo->prepare("INSERT INTO payment_report (id_user,id_order,time,price,payment_Status,Payment_Method,id_invoice) VALUES (?,?,?,?,?,?,?)");
            $stmt->execute([$usercheck['id'], $order_id, $dateacc, $price, 'Unpaid', 'aqayepardakht', '0|0']);
            $url = "https://panel.aqayepardakht.ir/startpay/" . $pay['transid'];
        } elseif ($gateway === 'cart') {
            if (trim((string) getPaySettingValue('Cartstatuspv', '')) === 'oncardpv') {
                $cartDirect = ltrim(trim((string) getPaySettingValue('CartDirect', '')), '@');
                if ($cartDirect === '' || $cartDirect === '0') {
                    throw new RuntimeException('cart agent not set');
                }
                echo json_encode([
                    'status' => true,
                    'msg' => "Successful",
                    'obj' => [
                        'type' => 'redirect',
                        'price' => $price,
                        'url' => 'https://t.me/' . $cartDirect,
                    ],
                ]);
                return;
            }
            $cardQuery = $pdo->query("SELECT * FROM card_number ORDER BY RAND() LIMIT 1");
            $card = $cardQuery ? $cardQuery->fetch(PDO::FETCH_ASSOC) : false;
            if (!$card || empty($card['cardnumber']) || empty($card['namecard'])) {
                throw new RuntimeException('no active card');
            }
            $stmt = $pdo->prepare("INSERT INTO payment_report (id_user,id_order,time,price,payment_Status,Payment_Method,id_invoice) VALUES (?,?,?,?,?,?,?)");
            $stmt->execute([$usercheck['id'], $order_id, $dateacc, $price, 'Unpaid', 'cart to cart', '0|0']);
            $replacements = [
                '{price}' => number_format($price),
                '{card_number}' => $card['cardnumber'],
                '{name_card}' => $card['namecard'],
            ];
            $buttons = [];
            if ($setting['statuscopycart'] == "1") {
                $buttons[] = [
                    ['text' => $textbotlang['keyboard']['copyCardNumber'], 'copy_text' => ['text' => $card['cardnumber']]],
                    ['text' => $textbotlang['keyboard']['copyAmount'], 'copy_text' => ['text' => $price . "0"]],
                ];
            }
            $buttons[] = [
                ['text' => $textbotlang['keyboard']['paidSendReceipt'], 'callback_data' => 'sendresidcart-' . $order_id],
            ];
            $message_id = telegram('sendmessage', [
                'chat_id' => $usercheck['id'],
                'text' => strtr($textbotlang['textbot']['cart'], $replacements),
                'reply_markup' => json_encode(['inline_keyboard' => $buttons]),
                'parse_mode' => "HTML",
            ]);
            updatePaymentMessageId($message_id, $order_id);
            echo json_encode([
                'status' => true,
                'msg' => "Successful",
                'obj' => [
                    'type' => 'cart',
                    'order_id' => $order_id,
                    'price' => $price,
                    'card_number' => $card['cardnumber'],
                    'name_card' => $card['namecard'],
                    'bot_username' => $usernamebot,
                ],
            ]);
            return;
        } elseif ($gateway === 'variza') {
            $pay = createPayVariza($price, $order_id);
            if (!is_array($pay) || empty($pay['pay_url'])) {
                throw new RuntimeException('variza link');
            }
            $stmt = $pdo->prepare("INSERT INTO payment_report (id_user,id_order,time,price,payment_Status,Payment_Method,id_invoice,dec_not_confirmed) VALUES (?,?,?,?,?,?,?,?)");
            $stmt->execute([$usercheck['id'], $order_id, $dateacc, $price, 'Unpaid', 'variza', '0|0', $pay['slug'] ?? $order_id]);
            $url = $pay['pay_url'];
        } else {
            throw new RuntimeException('gateway not supported');
        }
    } catch (Throwable $e) {
        error_log("Mini app wallet topup failed for user {$usercheck['id']}: " . $e->getMessage());
        http_response_code(502);
        echo json_encode([
            'status' => false,
            'msg' => $errorText,
        ]);
        return;
    }
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => [
            'order_id' => $order_id,
            'price' => $price,
            'url' => $url,
        ],
    ]);
}

function mini_wallet_receipt(array $data, string $method): void
{
    global $pdo, $textbotlang, $usercheck;

    if ($method !== "POST") {
        echo json_encode([
            'status' => false,
            'msg' => "Method invalid; must be POST",
        ]);
        return;
    }
    $orderId = isset($data['order_id']) && is_string($data['order_id']) ? trim($data['order_id']) : '';
    $image = isset($data['image']) && is_string($data['image']) ? $data['image'] : '';
    $payment = $orderId !== '' ? select("payment_report", "*", "id_order", $orderId, "select") : null;
    if (!is_array($payment) || (string) $payment['id_user'] !== (string) $usercheck['id'] || $payment['Payment_Method'] !== 'cart to cart') {
        http_response_code(404);
        echo json_encode([
            'status' => false,
            'msg' => "پرداخت موردنظر یافت نشد.",
        ]);
        return;
    }
    if ($payment['payment_Status'] === 'paid') {
        http_response_code(409);
        echo json_encode([
            'status' => false,
            'msg' => $textbotlang['users']['Balance']['alreadyConfirmed'] ?? 'این پرداخت قبلاً تأیید شده است.',
        ]);
        return;
    }
    if ($payment['payment_Status'] === 'expire') {
        http_response_code(409);
        echo json_encode([
            'status' => false,
            'msg' => $textbotlang['users']['Balance']['transactionExpired'] ?? 'این تراکنش منقضی شده است.',
        ]);
        return;
    }
    if ($payment['payment_Status'] === 'reject') {
        http_response_code(409);
        echo json_encode([
            'status' => false,
            'msg' => 'این پرداخت رد شده است؛ برای پرداخت جدید اقدام کنید.',
        ]);
        return;
    }
    $adminIds = select("admin", "id_admin", null, null, "FETCH_COLUMN");
    if (!is_array($adminIds)) {
        $adminIds = [];
    }
    $stmt = $pdo->prepare("SELECT COUNT(*) FROM payment_report WHERE id_user = :id_user AND Payment_Method = 'cart to cart' AND at_updated > :timefivemin");
    $stmt->execute([
        ':id_user' => $usercheck['id'],
        ':timefivemin' => date('Y/m/d H:i:s', time() - 120),
    ]);
    if ((int) $stmt->fetchColumn() > 0 && !in_array($usercheck['id'], $adminIds)) {
        http_response_code(429);
        echo json_encode([
            'status' => false,
            'msg' => $textbotlang['users']['Balance']['receiptCooldown'],
        ]);
        return;
    }
    if (!preg_match('~^data:image/(jpe?g|png|webp);base64,([A-Za-z0-9+/=\s]+)$~i', $image, $match)) {
        http_response_code(400);
        echo json_encode([
            'status' => false,
            'msg' => $textbotlang['users']['Balance']['onlyOneImage'] ?? 'لطفاً یک تصویر رسید ارسال کنید.',
        ]);
        return;
    }
    $binary = base64_decode(preg_replace('/\s+/', '', $match[2]), true);
    if ($binary === false || strlen($binary) < 1000) {
        http_response_code(400);
        echo json_encode([
            'status' => false,
            'msg' => "تصویر رسید معتبر نیست.",
        ]);
        return;
    }
    if (strlen($binary) > 5 * 1024 * 1024) {
        http_response_code(413);
        echo json_encode([
            'status' => false,
            'msg' => "حجم تصویر رسید زیاد است.",
        ]);
        return;
    }
    $extension = strtolower($match[1]) === 'jpeg' ? 'jpg' : strtolower($match[1]);
    $receiptBase = tempnam(sys_get_temp_dir(), 'mers_receipt_');
    $receiptPath = $receiptBase . '.' . $extension;
    @unlink($receiptBase);
    if (@file_put_contents($receiptPath, $binary) === false) {
        http_response_code(500);
        echo json_encode([
            'status' => false,
            'msg' => "ارسال رسید ناموفق بود.",
        ]);
        return;
    }
    $info = @getimagesize($receiptPath);
    if ($info === false) {
        @unlink($receiptPath);
        http_response_code(400);
        echo json_encode([
            'status' => false,
            'msg' => "تصویر رسید معتبر نیست.",
        ]);
        return;
    }
    $formatBalance = number_format(intval($usercheck['Balance']), 0);
    $formatPrice = number_format(intval($payment['price']), 0);
    $formatOrderId = htmlspecialchars($orderId, ENT_QUOTES, 'UTF-8');
    $formatUsername = htmlspecialchars($usercheck['username'], ENT_QUOTES, 'UTF-8');
    $textsendrasid = sprintf(
        $textbotlang['Admin']['reportgroup']['newPaymentBalance2'],
        $formatUsername,
        $usercheck['id'],
        $usercheck['id'],
        $formatBalance,
        $formatOrderId,
        $formatUsername,
        $formatPrice
    );
    $confirmPay = json_encode([
        'inline_keyboard' => [
            [
                ['text' => $textbotlang['users']['Balance']['confirmPaying'], 'callback_data' => "Confirm_pay_{$orderId}"],
                ['text' => $textbotlang['users']['Balance']['rejectPay'], 'callback_data' => "reject_pay_{$orderId}"],
            ],
            [
                ['text' => $textbotlang['users']['Balance']['addBalanceUser'], 'callback_data' => "addbalamceuser_{$orderId}"],
                ['text' => $textbotlang['users']['Balance']['blockedfake'], 'callback_data' => "blockuserfake_{$usercheck['id']}"],
            ]
        ]
    ]);
    $adminIds = select("admin", "id_admin", null, null, "FETCH_COLUMN");
    foreach ((array) $adminIds as $adminId) {
        $adminRule = select("admin", "*", "id_admin", $adminId, "select");
        if (is_array($adminRule) && $adminRule['rule'] == "support") {
            continue;
        }
        telegram('sendphoto', [
            'chat_id' => $adminId,
            'photo' => new CURLFile($receiptPath),
            'caption' => "رسید کارت به کارت | <code>{$formatOrderId}</code>",
            'parse_mode' => "HTML",
        ]);
        sendmessage($adminId, $textsendrasid, $confirmPay, 'HTML');
    }
    @unlink($receiptPath);
    update("payment_report", "payment_Status", "waiting", "id_order", $orderId);
    update("payment_report", "at_updated", date('Y/m/d H:i:s'), "id_order", $orderId);
    sendmessage($usercheck['id'], $textbotlang['users']['Balance']['sendReceipt'] ?? 'رسید شما ارسال شد.', null, 'HTML');
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => [
            'order_id' => $orderId,
        ],
    ]);
}

function mini_test_info(array $data, string $method): void
{
    global $pdo, $textbotlang, $usercheck, $setting, $usernamebot;

    if ($method !== "GET") {
        echo json_encode([
            'status' => false,
            'msg' => "Method invalid; must be GET",
        ]);
        return;
    }
    $panels = [];
    $stmt = $pdo->prepare("SELECT * FROM marzban_panel WHERE TestAccount = 'ONTestAccount' ORDER BY name_panel ASC");
    $stmt->execute();
    while ($panel = $stmt->fetch(PDO::FETCH_ASSOC)) {
        $hidden = json_decode($panel['hide_user'] ?? '', true);
        if (is_array($hidden) && in_array($usercheck['id'], $hidden)) {
            continue;
        }
        $panels[] = [
            'id' => $panel['code_panel'],
            'name' => $panel['name_panel'],
            'need_username' => in_array(usernameMethodKey($panel['MethodUsername']), ['customUsername', 'customUsernameRandom'], true),
            'hours' => intval($panel['time_usertest']),
            'volume_mb' => intval($panel['val_usertest']),
        ];
    }
    $limit = intval($usercheck['limit_usertest']);
    $adminIds = select("admin", "id_admin", null, null, "FETCH_COLUMN");
    if (!is_array($adminIds)) {
        $adminIds = [];
    }
    $isAdmin = in_array($usercheck['id'], $adminIds);
    $testEnabled = check_active_btn($setting['keyboardmain'], "text_usertest");
    $phoneRequired = $setting['get_number'] == "onAuthenticationphone" && $usercheck['number'] == "none";
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => [
            'available' => $testEnabled && !$phoneRequired && count($panels) > 0 && ($limit > 0 || $isAdmin),
            'enabled' => $testEnabled,
            'phone_required' => $phoneRequired,
            'bot_username' => $usernamebot,
            'limit' => $limit,
            'is_admin' => $isAdmin,
            'panels' => $panels,
        ],
    ]);
}

function mini_test_purchase(array $data, string $method): void
{
    global $pdo, $setting, $textbotlang, $ManagePanel, $usercheck, $errorreport, $reporttest;

    if ($method !== "POST") {
        echo json_encode([
            'status' => false,
            'msg' => "Method invalid; must be POST",
        ]);
        return;
    }
    if (!check_active_btn($setting['keyboardmain'], "text_usertest")) {
        http_response_code(403);
        echo json_encode([
            'status' => false,
            'msg' => $textbotlang['users']['usertest']['unavailable'],
        ]);
        return;
    }
    $userlimit = select("user", "*", "id", $usercheck['id'], "select");
    $adminIds = select("admin", "id_admin", null, null, "FETCH_COLUMN");
    if (!is_array($adminIds)) {
        $adminIds = [];
    }
    $isAdmin = in_array($usercheck['id'], $adminIds);
    if (intval($userlimit['limit_usertest']) <= 0 && !$isAdmin) {
        http_response_code(403);
        echo json_encode([
            'status' => false,
            'msg' => "⚠️ محدودیت دریافت اکانت تست شما به پایان رسیده است .",
        ]);
        return;
    }
    if ($setting['get_number'] == "onAuthenticationphone" && $usercheck['number'] == "none") {
        http_response_code(403);
        echo json_encode([
            'status' => false,
            'msg' => $textbotlang['users']['number']['confirming'],
            'phone_required' => true,
        ]);
        return;
    }
    $stmt = $pdo->prepare("SELECT * FROM marzban_panel WHERE TestAccount = 'ONTestAccount'");
    $stmt->execute();
    $testPanels = $stmt->fetchAll(PDO::FETCH_ASSOC);
    if (count($testPanels) == 0) {
        http_response_code(404);
        echo json_encode([
            'status' => false,
            'msg' => "❌ سرویس تست درحال حاضر غیرفعال می باشد.",
        ]);
        return;
    }
    $panel = null;
    if (count($testPanels) == 1) {
        $panel = $testPanels[0];
    } else {
        foreach ($testPanels as $item) {
            if ((string) $item['code_panel'] === (string) ($data['country_id'] ?? '')) {
                $panel = $item;
                break;
            }
        }
    }
    if ($panel === null) {
        http_response_code(400);
        echo json_encode([
            'status' => false,
            'msg' => "موقعیت سرویس تست را انتخاب کنید.",
        ]);
        return;
    }
    $hidden = json_decode($panel['hide_user'] ?? '', true);
    if (is_array($hidden) && in_array($usercheck['id'], $hidden)) {
        http_response_code(403);
        echo json_encode([
            'status' => false,
            'msg' => "❌ سرویس تست درحال حاضر غیرفعال می باشد.",
        ]);
        return;
    }
    if ($panel['type'] == "Manualsale") {
        $stmt = $pdo->prepare("SELECT COUNT(*) FROM manualsell WHERE codepanel = :codepanel AND codeproduct = 'usertest' AND status = 'active'");
        $stmt->bindValue(':codepanel', $panel['code_panel']);
        $stmt->execute();
        if ((int) $stmt->fetchColumn() == 0) {
            http_response_code(409);
            echo json_encode([
                'status' => false,
                'msg' => "❌ موجودی این سرویس به پایان رسیده.",
            ]);
            return;
        }
    }
    $customUsername = isset($data['custom_username']) && is_string($data['custom_username']) ? trim($data['custom_username']) : '';
    $needsUsername = in_array(usernameMethodKey($panel['MethodUsername']), ['customUsername', 'customUsernameRandom'], true);
    if ($needsUsername && $customUsername === '') {
        http_response_code(400);
        echo json_encode([
            'status' => false,
            'msg' => $textbotlang['users']['selectusername'] ?? 'لطفاً نام کاربری دلخواه را وارد کنید.',
        ]);
        return;
    }
    if ($needsUsername && !preg_match('~(?!_)^[a-z][a-z\d_]{2,32}(?<!_)$~i', $customUsername)) {
        http_response_code(400);
        echo json_encode([
            'status' => false,
            'msg' => $textbotlang['users']['invalidusername'] ?? 'نام کاربری نامعتبر است',
        ]);
        return;
    }
    if (!$isAdmin) {
        $decrement = $pdo->prepare("UPDATE user SET limit_usertest = limit_usertest - 1 WHERE id = :id AND limit_usertest > 0");
        $decrement->execute([':id' => $usercheck['id']]);
        if ($decrement->rowCount() === 0) {
            http_response_code(403);
            echo json_encode([
                'status' => false,
                'msg' => "⚠️ محدودیت دریافت اکانت تست شما به پایان رسیده است .",
            ]);
            return;
        }
    }

    $randomString = bin2hex(random_bytes(4));
    $restoreLimit = function () use ($pdo, $usercheck, $isAdmin) {
        if ($isAdmin) {
            return;
        }
        $stmt = $pdo->prepare("UPDATE user SET limit_usertest = limit_usertest + 1 WHERE id = :id");
        $stmt->execute([':id' => $usercheck['id']]);
    };
    $testName = $textbotlang['common']['labels']['testServiceName'];
    $notifctions = json_encode([
        'volume' => false,
        'time' => false,
    ]);
    try {
        $username_ac = generateUsername($usercheck['id'], $panel['MethodUsername'], $usercheck['username'], $randomString, $needsUsername ? $customUsername : null, $panel['namecustom'], $usercheck['namecustom']);
        $username_ac = strtolower($username_ac);
        $DataUserOut = $ManagePanel->DataUser($panel['name_panel'], $username_ac);
        if (isset($DataUserOut['username']) || rowExists("invoice", "username", $username_ac)) {
            $username_ac = rand(1000000, 9999999) . "_" . $username_ac;
        }
        $stmt = $pdo->prepare("INSERT IGNORE INTO invoice (id_user, id_invoice, username, time_sell, Service_location, name_product, price_product, Volume, Service_time, Status, notifctions) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([$usercheck['id'], $randomString, $username_ac, time(), $panel['name_panel'], $testName, 0, intval($panel['val_usertest']), intval($panel['time_usertest']), 'active', $notifctions]);
        $datac = [
            'expire' => strtotime(date("Y-m-d H:i:s", strtotime("+" . intval($panel['time_usertest']) . "hours"))),
            'data_limit' => intval($panel['val_usertest']) * 1048576,
            'from_id' => $usercheck['id'],
            'username' => $usercheck['username'],
            'type' => 'usertest_' . $usercheck['username'],
        ];
        $dataoutput = $ManagePanel->createUser($panel['name_panel'], "usertest", $username_ac, $datac);
    } catch (Throwable $e) {
        $dataoutput = ['username' => null, 'msg' => $e->getMessage()];
    }
    if (!is_array($dataoutput) || ($dataoutput['username'] ?? null) == null) {
        update("invoice", "Status", "Unsuccessful", "id_invoice", $randomString);
        $restoreLimit();
        $detail = json_encode(is_array($dataoutput) ? ($dataoutput['msg'] ?? null) : null);
        sendReport(sprintf($textbotlang['Admin']['reportgroup']['errorTestAccountCreate'], $detail, $usercheck['id'], $usercheck['username'], $panel['name_panel']), $setting['Channel_Report'], $errorreport);
        http_response_code(500);
        echo json_encode([
            'status' => false,
            'msg' => $textbotlang['users']['usertest']['errorcreat'] ?? 'ساخت اکانت تست با خطا مواجه شد',
        ]);
        return;
    }
    $output_config_link = $panel['sublink'] == "onsublink" ? ($dataoutput['subscription_url'] ?? "") : "";
    $config = "";
    if ($panel['config'] == "onconfig" && is_array($dataoutput['configs'] ?? null)) {
        foreach ($dataoutput['configs'] as $link) {
            $config .= "\n" . $link;
        }
    }
    $usertestinfo = json_encode([
        'inline_keyboard' => [
            [
                ['text' => $textbotlang['users']['help']['btninlinebuy'], 'callback_data' => "helpbtn"],
            ]
        ]
    ]);
    $testCaption = $textbotlang['textbot']['afterText'];
    if ($panel['type'] == "WGDashboard") {
        $testCaption = $textbotlang['users']['sell']['created'];
    }
    if ($panel['type'] == "ibsng" || $panel['type'] == "mikrotik") {
        $testCaption = $textbotlang['textbot']['afterPayIbsng'];
    }
    $caption = str_replace('{username}', "<code>{$dataoutput['username']}</code>", $testCaption);
    $caption = str_replace('{name_service}', $textbotlang['common']['labels']['test'], $caption);
    $caption = str_replace('{location}', $panel['name_panel'], $caption);
    $caption = str_replace('{day}', intval($panel['time_usertest']), $caption);
    $caption = str_replace('{volume}', intval($panel['val_usertest']), $caption);
    $caption = str_replace('{config}', "<code>{$output_config_link}</code>", $caption);
    $caption = str_replace('{links}', $config, $caption);
    $caption = str_replace('{links2}', $output_config_link, $caption);
    if ($panel['type'] == "ibsng" || $panel['type'] == "mikrotik") {
        $caption = str_replace('{password}', $dataoutput['subscription_url'], $caption);
        update("invoice", "user_info", $dataoutput['subscription_url'], "id_invoice", $randomString);
    }
    sendMessageService($panel, $dataoutput['configs'] ?? null, $output_config_link, $dataoutput['username'], $usertestinfo, $caption, $randomString, $usercheck['id'], __DIR__ . '/../images.jpg');
    if (in_array(usernameMethodKey($panel['MethodUsername']), ['customTextSequential', 'usernameSequential', 'numericIdSequential', 'agentCustomTextSequential'], true)) {
        $value = intval($usercheck['number_username']) + 1;
        update("user", "number_username", $value, "id", $usercheck['id']);
        if (in_array(usernameMethodKey($panel['MethodUsername']), ['customTextSequential', 'agentCustomTextSequential'], true)) {
            $value = intval($setting['numbercount']) + 1;
            config_set('setting', "numbercount", (string) $value);
        }
    }
    $Response = json_encode([
        'inline_keyboard' => [
            [
                ['text' => $textbotlang['Admin']['manageUser']['manageUserBtn'], 'callback_data' => 'manageuser_' . $usercheck['id']],
            ],
        ]
    ]);
    $timejalali = jdate('Y/m/d H:i:s');
    $text_report = sprintf($textbotlang['Admin']['reportgroup']['testAccountCreated'], $usercheck['id'], $usercheck['username'], $dataoutput['username'], $usercheck['username'], $panel['name_panel'], intval($panel['time_usertest']), intval($panel['val_usertest']), $randomString, $usercheck['agent'], $usercheck['number'], $timejalali);
    sendReport($text_report, $setting['Channel_Report'], $reporttest, $Response);
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => [
            'order_id' => $randomString,
            'username' => $dataoutput['username'],
            'subscription_url' => $output_config_link,
        ],
    ]);
}

function mini_gateway_create(array $user, int $price, string $gateway, string $invoice): array
{
    global $pdo, $setting, $textbotlang, $usernamebot;

    $order_id = bin2hex(random_bytes(5));
    $dateacc = date('Y/m/d H:i:s');
    // 0.9.3 DirectPayment resolves orders via id_payment; FK requires the payment_report row to exist first.
    $linkOrder = function () use ($pdo, $user, $order_id, $invoice) {
        $invoiceParts = explode('|', $invoice);
        if (($invoiceParts[0] ?? '') === 'getconfigafterpay' && !empty($invoiceParts[1])) {
            $stmt = $pdo->prepare("UPDATE invoice SET id_payment = :oid WHERE id_user = :uid AND username = :username AND Status <> 'active'");
            $stmt->execute([':oid' => $order_id, ':uid' => $user['id'], ':username' => $invoiceParts[1]]);
            clearSelectCache('invoice');
        } elseif (in_array($invoiceParts[0] ?? '', ['getextenduser', 'getextravolume'], true) && !empty($invoiceParts[1])) {
            $sub = explode('%', $invoiceParts[1]);
            if (!empty($sub[0]) && !empty($sub[1])) {
                $stmt = $pdo->prepare("UPDATE service_other SET id_payment = :oid WHERE id_user = :uid AND username = :username AND status = 'unpaid' AND value LIKE CONCAT('%', :marker, '%')");
                $stmt->execute([':oid' => $order_id, ':uid' => $user['id'], ':username' => $sub[0], ':marker' => $sub[1]]);
                clearSelectCache('service_other');
            }
        }
    };
    if ($gateway === 'zarinpal') {
        $pay = createPayZarinpal($price, $order_id);
        if (!is_array($pay) || ($pay['data']['code'] ?? null) != 100 || empty($pay['data']['authority'])) {
            throw new RuntimeException('zarinpal link');
        }
        $stmt = $pdo->prepare("INSERT INTO payment_report (id_user,id_order,time,price,payment_Status,Payment_Method,id_invoice,dec_not_confirmed) VALUES (?,?,?,?,?,?,?,?)");
        $stmt->execute([$user['id'], $order_id, $dateacc, $price, 'Unpaid', 'zarinpal', $invoice, $pay['data']['authority']]);
        $linkOrder();
        return ['type' => 'redirect', 'order_id' => $order_id, 'price' => $price, 'url' => "https://www.zarinpal.com/pg/StartPay/" . $pay['data']['authority']];
    }
    if ($gateway === 'aqayepardakht') {
        $pay = createPayaqayepardakht($price, $order_id);
        if (!is_array($pay) || ($pay['status'] ?? '') !== 'success' || empty($pay['transid'])) {
            throw new RuntimeException('aqayepardakht link');
        }
        $stmt = $pdo->prepare("INSERT INTO payment_report (id_user,id_order,time,price,payment_Status,Payment_Method,id_invoice) VALUES (?,?,?,?,?,?,?)");
        $stmt->execute([$user['id'], $order_id, $dateacc, $price, 'Unpaid', 'aqayepardakht', $invoice]);
        $linkOrder();
        return ['type' => 'redirect', 'order_id' => $order_id, 'price' => $price, 'url' => "https://panel.aqayepardakht.ir/startpay/" . $pay['transid']];
    }
    if ($gateway === 'variza') {
        $pay = createPayVariza($price, $order_id);
        if (!is_array($pay) || empty($pay['pay_url'])) {
            throw new RuntimeException('variza link');
        }
        $stmt = $pdo->prepare("INSERT INTO payment_report (id_user,id_order,time,price,payment_Status,Payment_Method,id_invoice,dec_not_confirmed) VALUES (?,?,?,?,?,?,?,?)");
        $stmt->execute([$user['id'], $order_id, $dateacc, $price, 'Unpaid', 'variza', $invoice, $pay['slug'] ?? $order_id]);
        $linkOrder();
        return ['type' => 'redirect', 'order_id' => $order_id, 'price' => $price, 'url' => $pay['pay_url']];
    }
    if ($gateway === 'cart') {
        if (trim((string) getPaySettingValue('Cartstatuspv', '')) === 'oncardpv') {
            $cartDirect = ltrim(trim((string) getPaySettingValue('CartDirect', '')), '@');
            $isServiceOrder = strpos($invoice, 'getconfigafterpay|') === 0 || strpos($invoice, 'getextenduser|') === 0 || strpos($invoice, 'getextravolume|') === 0;
            if (!$isServiceOrder) {
                if ($cartDirect === '' || $cartDirect === '0') {
                    throw new RuntimeException('cart agent not set');
                }
                return ['type' => 'redirect', 'order_id' => $order_id, 'price' => $price, 'url' => 'https://t.me/' . $cartDirect];
            }
            // Private cart: keep the invoice linked so admin approval activates the service; card number stays in admin PV.
            $stmt = $pdo->prepare("INSERT INTO payment_report (id_user,id_order,time,price,payment_Status,Payment_Method,id_invoice) VALUES (?,?,?,?,?,?,?)");
            $stmt->execute([$user['id'], $order_id, $dateacc, $price, 'Unpaid', 'cart to cart', $invoice]);
            $linkOrder();
            return [
                'type' => 'cart',
                'order_id' => $order_id,
                'price' => $price,
                'card_number' => '',
                'name_card' => '',
                'bot_username' => $usernamebot,
                'private_cart' => true,
                'chat_url' => ($cartDirect !== '' && $cartDirect !== '0') ? 'https://t.me/' . $cartDirect : '',
            ];
        }
        $cardQuery = $pdo->query("SELECT * FROM card_number ORDER BY RAND() LIMIT 1");
        $card = $cardQuery ? $cardQuery->fetch(PDO::FETCH_ASSOC) : false;
        if (!$card || empty($card['cardnumber']) || empty($card['namecard'])) {
            throw new RuntimeException('no active card');
        }
        $stmt = $pdo->prepare("INSERT INTO payment_report (id_user,id_order,time,price,payment_Status,Payment_Method,id_invoice) VALUES (?,?,?,?,?,?,?)");
        $stmt->execute([$user['id'], $order_id, $dateacc, $price, 'Unpaid', 'cart to cart', $invoice]);
        $linkOrder();
        $replacements = [
            '{price}' => number_format($price),
            '{card_number}' => $card['cardnumber'],
            '{name_card}' => $card['namecard'],
        ];
        $buttons = [];
        if ($setting['statuscopycart'] == "1") {
            $buttons[] = [
                ['text' => $textbotlang['keyboard']['copyCardNumber'], 'copy_text' => ['text' => $card['cardnumber']]],
                ['text' => $textbotlang['keyboard']['copyAmount'], 'copy_text' => ['text' => $price . "0"]],
            ];
        }
        $buttons[] = [
            ['text' => $textbotlang['keyboard']['paidSendReceipt'], 'callback_data' => 'sendresidcart-' . $order_id],
        ];
        $message_id = telegram('sendmessage', [
            'chat_id' => $user['id'],
            'text' => strtr($textbotlang['textbot']['cart'], $replacements),
            'reply_markup' => json_encode(['inline_keyboard' => $buttons]),
            'parse_mode' => "HTML",
        ]);
        updatePaymentMessageId($message_id, $order_id);
        return [
            'type' => 'cart',
            'order_id' => $order_id,
            'price' => $price,
            'card_number' => $card['cardnumber'],
            'name_card' => $card['namecard'],
            'bot_username' => $usernamebot,
        ];
    }
    throw new RuntimeException('gateway invalid');
}

function mini_purchase_pay(array $data, string $method): void
{
    global $pdo, $textbotlang, $usercheck;

    if ($method !== "POST") {
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be POST"]);
        return;
    }
    $username = isset($data['username']) && is_string($data['username']) ? trim($data['username']) : '';
    $gateway = isset($data['method']) && is_string($data['method']) ? $data['method'] : '';
    if ($username === '') {
        http_response_code(400);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['infoFetchErrorRestart']]);
        return;
    }
    $stmt = $pdo->prepare("SELECT * FROM invoice WHERE id_user = :id_user AND username = :username LIMIT 1");
    $stmt->execute([':id_user' => $usercheck['id'], ':username' => $username]);
    $invoice = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$invoice || $invoice['Status'] === 'active') {
        http_response_code(400);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['Balance']['restartPurchaseOrPay']]);
        return;
    }
    $methods = [];
    foreach (mini_wallet_methods($usercheck) as $item) {
        $methods[$item['id']] = $item;
    }
    if (!isset($methods[$gateway])) {
        http_response_code(400);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['Balance']['selectPayment'] ?? 'روش پرداخت نامعتبر است']);
        return;
    }
    $price = (int) round((float) $invoice['price_product']);
    $balance = (int) $usercheck['Balance'];
    $amount = $price - $balance;
    if ($amount <= 0) {
        http_response_code(400);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['Balance']['lessThanPrice']]);
        return;
    }
    $range = $methods[$gateway];
    if ($amount < $range['min'] || ($range['max'] > 0 && $amount > $range['max'])) {
        http_response_code(400);
        $rangeError = $range['max'] > 0
            ? sprintf($textbotlang['users']['Balance']['amountRangeError'] ?? 'مبلغ باید بین %s تا %s تومان باشد', number_format($range['min']), number_format($range['max']))
            : sprintf('مبلغ باید حداقل %s تومان باشد', number_format($range['min']));
        echo json_encode(['status' => false, 'msg' => $rangeError]);
        return;
    }
    try {
        $pay = mini_gateway_create($usercheck, $amount, $gateway, 'getconfigafterpay|' . $invoice['username']);
    } catch (Throwable $e) {
        error_log("Mini purchase payment failed: " . $e->getMessage());
        http_response_code(500);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['Balance']['errorLinkPayment'] ?? 'خطا در ایجاد لینک پرداخت']);
        return;
    }
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => array_merge($pay, ['username' => $invoice['username'], 'balance' => $balance]),
    ]);
}

function mini_renewal_product(array $invoice, array $data, array $panel, array $user): ?array
{
    global $pdo, $setting;

    $code = isset($data['code_product']) && is_string($data['code_product']) ? trim($data['code_product']) : '';
    if ($code === '') {
        return null;
    }
    $categoryEnabled = ($setting['statuscategorygenral'] ?? '') === 'oncategorys';
    $durationEnabled = ($setting['statuscategory'] ?? '') === 'oncategory';
    $sql = "SELECT * FROM product WHERE (Location = :loc OR Location = '/all') AND agent = :agent AND code_product = :code AND one_buy_status = '0'";
    $params = [':loc' => $panel['name_panel'], ':agent' => $user['agent'], ':code' => $code];
    if ($categoryEnabled) {
        $categoryId = isset($data['category_id']) ? (int) $data['category_id'] : 0;
        $category = $categoryId > 0 ? select('category', '*', 'id', $categoryId, 'select') : false;
        if (!is_array($category)) {
            return null;
        }
        $sql .= ' AND category = :category';
        $params[':category'] = $category['remark'];
    }
    if ($durationEnabled) {
        $day = isset($data['time_range_day']) ? (int) $data['time_range_day'] : -1;
        if (!in_array($day, [0, 1, 7, 30, 31, 60, 61, 90, 91, 120, 121, 180, 181, 365], true)) {
            return null;
        }
        $sql .= ' AND Service_time = :duration';
        $params[':duration'] = $day;
    }
    $stmt = $pdo->prepare($sql . ' LIMIT 1');
    $stmt->execute($params);
    $product = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$product) {
        return null;
    }
    $hiddenPanels = json_decode($product['hide_panel'] ?? '', true);
    return is_array($hiddenPanels) && in_array($panel['name_panel'], $hiddenPanels, true) ? null : $product;
}

function mini_renew_current_product(array $invoice, array $panel, array $user): ?array
{
    global $pdo;

    $stmt = $pdo->prepare("SELECT value FROM service_other WHERE id_user = :id_user AND username = :username AND type = 'extend_user' AND status = 'paid' ORDER BY id DESC LIMIT 1");
    $stmt->execute([':id_user' => $user['id'], ':username' => $invoice['username']]);
    $history = $stmt->fetch(PDO::FETCH_ASSOC);
    $historyValue = is_array($history) ? json_decode((string) $history['value'], true) : null;
    $code = is_array($historyValue) ? (string) ($historyValue['code_product'] ?? '') : '';
    if ($code !== '' && $code !== 'custom_volume' && $code !== 'customvolume') {
        $stmt = $pdo->prepare("SELECT * FROM product WHERE code_product = :code AND (Location = :loc OR Location = '/all') AND agent = :agent AND one_buy_status = '0' LIMIT 1");
        $stmt->execute([':code' => $code, ':loc' => $panel['name_panel'], ':agent' => $user['agent']]);
        $product = $stmt->fetch(PDO::FETCH_ASSOC);
    } else {
        $stmt = $pdo->prepare("SELECT * FROM product WHERE name_product = :name AND (Location = :loc OR Location = '/all') AND agent = :agent AND one_buy_status = '0' ORDER BY display_order, id LIMIT 1");
        $stmt->execute([':name' => $invoice['name_product'], ':loc' => $panel['name_panel'], ':agent' => $user['agent']]);
        $product = $stmt->fetch(PDO::FETCH_ASSOC);
    }
    if (!$product) {
        return null;
    }
    $hiddenPanels = json_decode($product['hide_panel'] ?? '', true);
    return is_array($hiddenPanels) && in_array($panel['name_panel'], $hiddenPanels, true) ? null : $product;
}

function mini_extend_info(array $data, string $method): void
{
    global $pdo, $textbotlang, $usercheck, $ManagePanel, $setting;

    if ($method !== "GET") {
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be GET"]);
        return;
    }
    $username = isset($data['username']) && is_string($data['username']) ? trim($data['username']) : '';
    $stmt = $pdo->prepare("SELECT * FROM invoice WHERE id_user = :id_user AND username = :username AND Status IN ('active', 'end_of_time', 'end_of_volume', 'sendedwarn', 'send_on_hold') LIMIT 1");
    $stmt->execute([':id_user' => $usercheck['id'], ':username' => $username]);
    $invoice = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$invoice) {
        http_response_code(404);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extend']['renewalerror']]);
        return;
    }
    $panel = select("marzban_panel", "*", "name_panel", $invoice['Service_location'], "select");
    if (!$panel) {
        http_response_code(404);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['status']['infoUnavailable']]);
        return;
    }
    if (($panel['status_extend'] ?? '') === "off_extend") {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extend']['notSupportedPanel']]);
        return;
    }
    $liveService = $ManagePanel->DataUser($panel['name_panel'], $invoice['username']);
    if (!is_array($liveService) || ($liveService['status'] ?? '') === 'Unsuccessful') {
        http_response_code(502);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['status']['error']]);
        return;
    }
    if (($liveService['status'] ?? '') === 'on_hold') {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extend']['connectFirst']]);
        return;
    }
    $categoryEnabled = ($setting['statuscategorygenral'] ?? '') === 'oncategorys';
    $durationEnabled = ($setting['statuscategory'] ?? '') === 'oncategory';
    $categoryId = isset($data['category_id']) ? (int) $data['category_id'] : 0;
    $timeRange = isset($data['time_range_day']) ? (int) $data['time_range_day'] : -1;
    $selectionRequired = ($categoryEnabled && $categoryId <= 0) || ($durationEnabled && $timeRange < 0);
    $categories = [];
    $durations = [];
    if ($selectionRequired) {
        $categoryProductsSql = "SELECT p.category, p.hide_panel FROM product p WHERE (p.Location = :loc OR p.Location = '/all') AND p.agent = :agent AND p.one_buy_status = '0'";
        $categoryProductsParams = [':loc' => $panel['name_panel'], ':agent' => $usercheck['agent']];
        if ($durationEnabled && $timeRange >= 0) {
            $categoryProductsSql .= ' AND p.Service_time = :duration';
            $categoryProductsParams[':duration'] = $timeRange;
        }
        $stmt = $pdo->prepare($categoryProductsSql);
        $stmt->execute($categoryProductsParams);
        $availableCategories = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $eligibleProduct) {
            $hiddenPanels = json_decode($eligibleProduct['hide_panel'] ?? '', true);
            if (is_array($hiddenPanels) && in_array($panel['name_panel'], $hiddenPanels, true)) {
                continue;
            }
            $name = $eligibleProduct['category'];
            $availableCategories[mb_strtolower(trim((string) $name), 'UTF-8')] = true;
        }
        if ($categoryEnabled && $categoryId <= 0 && (!$durationEnabled || $timeRange >= 0)) {
            $stmt = $pdo->query("SELECT id, remark FROM category ORDER BY display_order, id");
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                if (!empty($availableCategories[mb_strtolower(trim((string) $row['remark']), 'UTF-8')])) {
                    $categories[] = ['id' => (int) $row['id'], 'name' => (string) $row['remark']];
                }
            }
        }
        if ($durationEnabled && $timeRange < 0) {
            $stmt = $pdo->prepare("SELECT DISTINCT Service_time FROM product WHERE (Location = :loc OR Location = '/all') AND agent = :agent AND one_buy_status = '0'");
            $stmt->execute([':loc' => $panel['name_panel'], ':agent' => $usercheck['agent']]);
            $eligibleDurations = array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));
            $keyboard = json_decode(keyboardTimeCategory($panel['name_panel'], $usercheck['agent'], 'mini_extend_time_', 'backuser'), true);
            foreach (($keyboard['inline_keyboard'] ?? []) as $row) {
                foreach ($row as $button) {
                    $callback = (string) ($button['callback_data'] ?? '');
                    if (preg_match('/^mini_extend_time_(\\d+)$/', $callback, $matches) && in_array((int) $matches[1], $eligibleDurations, true)) {
                        $durations[] = ['day' => (int) $matches[1], 'name' => (string) ($button['text'] ?? '')];
                    }
                }
            }
        }
    }
    $categoryRemark = null;
    if ($categoryEnabled && $categoryId > 0) {
        $categoryRow = select('category', '*', 'id', $categoryId, 'select');
        if (!is_array($categoryRow)) {
            http_response_code(400);
            echo json_encode(['status' => false, 'msg' => $textbotlang['users']['erroroccurred']]);
            return;
        }
        $categoryRemark = (string) $categoryRow['remark'];
    }
    $allowedDurations = [0, 1, 7, 30, 31, 60, 61, 90, 91, 120, 121, 180, 181, 365];
    if ($durationEnabled && $timeRange >= 0 && !in_array($timeRange, $allowedDurations, true)) {
        http_response_code(400);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['erroroccurred']]);
        return;
    }
    $products = [];
    if (!$selectionRequired) {
        $where = " AND one_buy_status = '0'";
        $params = [':loc' => $panel['name_panel'], ':agent' => $usercheck['agent']];
        if ($categoryEnabled) {
            $where .= ' AND category = :category';
            $params[':category'] = $categoryRemark;
        }
        if ($durationEnabled) {
            $where .= ' AND Service_time = :duration';
            $params[':duration'] = $timeRange;
        }
        $stmt = $pdo->prepare("SELECT * FROM product WHERE (Location = :loc OR Location = '/all') AND agent = :agent $where ORDER BY display_order, id");
        $stmt->execute($params);
    }
    $products = [];
    $current_code = '';
    foreach ($selectionRequired ? [] : $stmt->fetchAll(PDO::FETCH_ASSOC) as $product) {
        $hiddenPanels = json_decode($product['hide_panel'] ?? '', true);
        if (is_array($hiddenPanels) && in_array($panel['name_panel'], $hiddenPanels, true)) {
            continue;
        }
        $price = (float) $product['price_product'];
        if (intval($usercheck['pricediscount']) != 0) {
            $price = $price - (($price * $usercheck['pricediscount']) / 100);
        }
        $price = max((int) round($price), 0);
        $products[] = [
            'code_product' => $product['code_product'],
            'name_product' => $product['name_product'],
            'price_product' => $price,
            'Service_time' => intval($product['Service_time']),
            'Volume_constraint' => (float) $product['Volume_constraint'],
            'note' => $product['note'] ?? '',
            'category' => (string) ($product['category'] ?? ''),
        ];
        if ($current_code === '' && (string) $product['name_product'] === (string) $invoice['name_product']) {
            $current_code = (string) $product['code_product'];
        }
    }
    $directSettingRow = ['value' => config_get('shop', 'statusdirectpabuy')];
    $directSetting = is_array($directSettingRow) ? (string) $directSettingRow['value'] : '';
    $directAvailable = $directSetting !== "offdirectbuy" && count(mini_wallet_methods($usercheck)) > 0;
    $canRenewCurrent = $durationEnabled || !$categoryEnabled;
    $currentPlan = $canRenewCurrent ? mini_renew_current_product($invoice, $panel, $usercheck) : null;
    if ($currentPlan) {
        $currentPlan['price_product'] = (float) $currentPlan['price_product'];
        if (intval($usercheck['pricediscount']) !== 0) {
            $currentPlan['price_product'] -= ($currentPlan['price_product'] * $usercheck['pricediscount']) / 100;
        }
        $currentPlan['price_product'] = max((int) round($currentPlan['price_product']), 0);
        $currentPlan = [
            'code_product' => (string) $currentPlan['code_product'],
            'name_product' => (string) $currentPlan['name_product'],
            'price_product' => $currentPlan['price_product'],
            'Service_time' => (int) $currentPlan['Service_time'],
            'Volume_constraint' => (float) $currentPlan['Volume_constraint'],
            'note' => (string) ($currentPlan['note'] ?? ''),
        ];
    }
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => [
            'username' => $invoice['username'],
            'panel' => $panel['name_panel'],
            'balance' => intval($usercheck['Balance']),
            'direct_pay' => $directAvailable,
            'current' => [
                'name_product' => $invoice['name_product'],
                'Service_time' => intval($invoice['Service_time']),
                'Volume_constraint' => (float) $invoice['Volume'],
            ],
            'current_code_product' => $current_code,
            'renew_current' => $currentPlan,
            'category_required' => $categoryEnabled,
            'duration_required' => $durationEnabled,
            'categories' => $categories,
            'durations' => $durations,
            'products' => $products,
        ],
    ]);
}

function mini_extend_purchase(array $data, string $method): void
{
    global $pdo, $setting, $textbotlang, $ManagePanel, $errorreport, $usercheck;

    if ($method !== "POST") {
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be POST"]);
        return;
    }
    $username = isset($data['username']) && is_string($data['username']) ? trim($data['username']) : '';
    $codeproduct = isset($data['code_product']) && is_string($data['code_product']) ? trim($data['code_product']) : '';
    $stmt = $pdo->prepare("SELECT * FROM invoice WHERE id_user = :id_user AND username = :username AND Status IN ('active', 'end_of_time', 'end_of_volume', 'sendedwarn', 'send_on_hold') LIMIT 1");
    $stmt->execute([':id_user' => $usercheck['id'], ':username' => $username]);
    $invoice = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$invoice || $codeproduct === '') {
        http_response_code(404);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extend']['renewalerror']]);
        return;
    }
    $panel = select("marzban_panel", "*", "name_panel", $invoice['Service_location'], "select");
    if (!$panel) {
        http_response_code(404);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['status']['infoUnavailable']]);
        return;
    }
    if (($panel['status_extend'] ?? '') === "off_extend") {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extend']['notSupportedPanel']]);
        return;
    }
    $DataUserOut = $ManagePanel->DataUser($panel['name_panel'], $invoice['username']);
    if (!is_array($DataUserOut) || ($DataUserOut['status'] ?? '') === 'Unsuccessful') {
        http_response_code(502);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['status']['error']]);
        return;
    }
    if (($DataUserOut['status'] ?? '') === 'on_hold') {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extend']['connectFirst']]);
        return;
    }
    $renewCurrent = ($data['renew_current'] ?? false) === true || ($data['renew_current'] ?? '') === '1';
    $canRenewCurrent = ($setting['statuscategory'] ?? '') === 'oncategory' || ($setting['statuscategorygenral'] ?? '') !== 'oncategorys';
    $data['code_product'] = $codeproduct;
    $product = $renewCurrent && $canRenewCurrent
        ? mini_renew_current_product($invoice, $panel, $usercheck)
        : mini_renewal_product($invoice, $data, $panel, $usercheck);
    if (!$product) {
        http_response_code(404);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['erroroccurred']]);
        return;
    }
    $price = (float) $product['price_product'];
    if (intval($usercheck['pricediscount']) != 0) {
        $price = $price - (($price * $usercheck['pricediscount']) / 100);
    }
    $price = max((int) round($price), 0);
    $cashbackRate = $usercheck['agent'] === 'f'
        ? (float) config_get('shop', 'chashbackextend')
        : (float) ((json_decode((string) config_get('shop', 'chashbackextend_agent'), true)[$usercheck['agent']] ?? 0));
    $cashback = $price > 0 && $cashbackRate > 0 ? (int) round(($price * $cashbackRate) / 100) : 0;
    $walletPrice = max($price - $cashback, 0);
    if ($price > 0 && (int) $usercheck['Balance'] < $price && $usercheck['agent'] != "n2") {
        $directSettingRow = ['value' => config_get('shop', 'statusdirectpabuy')];
        $directSetting = is_array($directSettingRow) ? (string) $directSettingRow['value'] : '';
        $directMethods = $directSetting === "offdirectbuy" ? array() : mini_wallet_methods($usercheck);
        if (empty($directMethods)) {
            http_response_code(402);
            $minbalance = number_format(mini_pay_range('minbalance', $usercheck['agent']));
            $maxbalance = number_format(mini_pay_range('maxbalance', $usercheck['agent']));
            echo json_encode(['status' => false, 'msg' => sprintf($textbotlang['users']['Balance']['insufficientbalance'], $minbalance, $maxbalance)]);
            return;
        }
        echo json_encode([
            'success' => true,
            'requires_payment' => true,
            'message' => "payment_required",
            'payment' => [
                'amount' => (int) round($price - (float) $usercheck['Balance']),
                'price' => (int) round($price),
                'payable_price' => $walletPrice,
                'cashback' => $cashback,
                'balance' => (int) $usercheck['Balance'],
                'username' => $invoice['username'],
                'code_product' => $product['code_product'],
                'renew_current' => $renewCurrent,
                'methods' => $directMethods,
            ],
        ]);
        return;
    }
    if (!deductBalance($usercheck, $walletPrice)) {
        http_response_code(402);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['Balance']['notEnoughBalance']]);
        return;
    }
    $extend = $ManagePanel->extend($panel['Methodextend'], $product['Volume_constraint'], $product['Service_time'], $invoice['username'], $product['code_product'], $panel['code_panel']);
    if (!is_array($extend) || ($extend['status'] ?? false) == false) {
        addBalance($usercheck['id'], $walletPrice);
        $extendMsg = json_encode(is_array($extend) ? ($extend['msg'] ?? $extend) : ($extend ?: 'unknown error'));
        $textreports = sprintf($textbotlang['Admin']['reportgroup']['errorRenewService2'] ?? '', $panel['name_panel'], $invoice['username'], $extendMsg);
        sendReport($textreports, $setting['Channel_Report'], $errorreport);
        http_response_code(500);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extend']['errorSupport']]);
        return;
    }
    $value = json_encode([
        "volumebuy" => $product['Volume_constraint'],
        "Service_time" => $product['Service_time'],
        "oldvolume" => is_array($DataUserOut) ? ($DataUserOut['data_limit'] ?? null) : null,
        "oldtime" => is_array($DataUserOut) ? ($DataUserOut['expire'] ?? null) : null,
        'code_product' => $product['code_product'],
    ]);
    $value = json_encode(array_merge(json_decode($value, true) ?: [], ['id_order' => bin2hex(random_bytes(5))]));
    $stmt = $pdo->prepare("INSERT IGNORE INTO service_other (id_user, username, value, type, time, price,output,status) VALUES (:id_user, :username, :value, :type, :time, :price, :output,'paid')");
    $stmt->execute([
        ':id_user' => $usercheck['id'],
        ':username' => $invoice['username'],
        ':value' => $value,
        ':type' => "extend_user",
        ':time' => date('Y/m/d H:i:s'),
        ':price' => $product['price_product'],
        ':output' => json_encode($extend),
    ]);
    clearSelectCache('service_other');
    $pdo->prepare("UPDATE invoice SET Status = 'active' WHERE id_invoice = :id_invoice AND id_user = :id_user")
        ->execute([':id_invoice' => $invoice['id_invoice'], ':id_user' => $usercheck['id']]);
    clearSelectCache('invoice');
    if (intval($setting['scorestatus'] ?? 0) === 1 && !in_array($usercheck['id'], $GLOBALS['admin_ids'] ?? [])) {
        $pdo->prepare('UPDATE user SET score = score + 2 WHERE id = :id')->execute([':id' => $usercheck['id']]);
    }
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => [
            'username' => $invoice['username'],
            'price' => $price,
            'cashback' => $cashback,
            'balance' => intval(select("user", "Balance", "id", $usercheck['id'], "select")['Balance']),
        ],
    ]);
}

function mini_extend_pay(array $data, string $method): void
{
    global $pdo, $setting, $textbotlang, $ManagePanel, $usercheck;

    if ($method !== "POST") {
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be POST"]);
        return;
    }
    $username = isset($data['username']) && is_string($data['username']) ? trim($data['username']) : '';
    $codeproduct = isset($data['code_product']) && is_string($data['code_product']) ? trim($data['code_product']) : '';
    $gateway = isset($data['method']) && is_string($data['method']) ? trim($data['method']) : '';
    if ($username === '' || $codeproduct === '' || $gateway === '') {
        http_response_code(400);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extend']['renewalerror']]);
        return;
    }
    $stmt = $pdo->prepare("SELECT * FROM invoice WHERE id_user = :id_user AND username = :username AND Status IN ('active', 'end_of_time', 'end_of_volume', 'sendedwarn', 'send_on_hold') LIMIT 1");
    $stmt->execute([':id_user' => $usercheck['id'], ':username' => $username]);
    $invoice = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$invoice) {
        http_response_code(404);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extend']['renewalerror']]);
        return;
    }
    $panel = select("marzban_panel", "*", "name_panel", $invoice['Service_location'], "select");
    if (!$panel) {
        http_response_code(404);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['status']['infoUnavailable']]);
        return;
    }
    if (($panel['status_extend'] ?? '') === "off_extend") {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extend']['notSupportedPanel']]);
        return;
    }
    $DataUserOut = $ManagePanel->DataUser($panel['name_panel'], $invoice['username']);
    if (!is_array($DataUserOut) || ($DataUserOut['status'] ?? '') === 'Unsuccessful') {
        http_response_code(502);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['status']['error']]);
        return;
    }
    if (($DataUserOut['status'] ?? '') === 'on_hold') {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extend']['connectFirst']]);
        return;
    }
    $renewCurrent = ($data['renew_current'] ?? false) === true || ($data['renew_current'] ?? '') === '1';
    $canRenewCurrent = ($setting['statuscategory'] ?? '') === 'oncategory' || ($setting['statuscategorygenral'] ?? '') !== 'oncategorys';
    $data['code_product'] = $codeproduct;
    $product = $renewCurrent && $canRenewCurrent
        ? mini_renew_current_product($invoice, $panel, $usercheck)
        : mini_renewal_product($invoice, $data, $panel, $usercheck);
    if (!$product) {
        http_response_code(404);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['erroroccurred']]);
        return;
    }
    $price = (float) $product['price_product'];
    if (intval($usercheck['pricediscount']) != 0) {
        $price = $price - (($price * $usercheck['pricediscount']) / 100);
    }
    $price = max((int) round($price), 0);
    $balance = (int) $usercheck['Balance'];
    $amount = $price - $balance;
    if ($amount <= 0) {
        http_response_code(400);
        echo json_encode(['status' => false, 'msg' => 'موجودی کیف پول شما کافی است؛ تمدید را از کیف پول انجام دهید.']);
        return;
    }
    $directSettingRow = ['value' => config_get('shop', 'statusdirectpabuy')];
    $directSetting = is_array($directSettingRow) ? (string) $directSettingRow['value'] : '';
    if ($directSetting === "offdirectbuy") {
        http_response_code(403);
        $minbalance = number_format(mini_pay_range('minbalance', $usercheck['agent']));
        $maxbalance = number_format(mini_pay_range('maxbalance', $usercheck['agent']));
        echo json_encode(['status' => false, 'msg' => sprintf($textbotlang['users']['Balance']['insufficientbalance'], $minbalance, $maxbalance)]);
        return;
    }
    $methods = [];
    foreach (mini_wallet_methods($usercheck) as $item) {
        $methods[$item['id']] = $item;
    }
    if (!isset($methods[$gateway])) {
        http_response_code(400);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['Balance']['selectPayment'] ?? 'روش پرداخت نامعتبر است']);
        return;
    }
    $range = $methods[$gateway];
    if ($amount < $range['min'] || ($range['max'] > 0 && $amount > $range['max'])) {
        http_response_code(400);
        $rangeError = $range['max'] > 0
            ? sprintf($textbotlang['users']['Balance']['amountRangeError'] ?? 'مبلغ باید بین %s تا %s تومان باشد', number_format($range['min']), number_format($range['max']))
            : sprintf('مبلغ باید حداقل %s تومان باشد', number_format($range['min']));
        echo json_encode(['status' => false, 'msg' => $rangeError]);
        return;
    }
    $marker = bin2hex(random_bytes(5));
    $value = json_encode([
        "volumebuy" => $product['Volume_constraint'],
        "Service_time" => $product['Service_time'],
        "oldvolume" => is_array($DataUserOut) ? ($DataUserOut['data_limit'] ?? null) : null,
        "oldtime" => is_array($DataUserOut) ? ($DataUserOut['expire'] ?? null) : null,
        'code_product' => $product['code_product'],
        'renew_current' => $renewCurrent,
        'id_order' => $marker,
    ]);
    try {
        $stmt = $pdo->prepare("INSERT IGNORE INTO service_other (id_user, username, value, type, time, price, output, status) VALUES (:id_user, :username, :value, :type, :time, :price, :output, :status)");
        $stmt->execute([
            ':id_user' => $usercheck['id'],
            ':username' => $invoice['username'],
            ':value' => $value,
            ':type' => "extend_user",
            ':time' => date('Y/m/d H:i:s'),
            ':price' => (string) $price,
            ':output' => '',
            ':status' => 'unpaid',
        ]);
        $serviceOtherId = (int) $pdo->lastInsertId();
    } catch (Throwable $e) {
        error_log("Mini renew pending order failed: " . $e->getMessage());
        http_response_code(500);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extend']['errorSupport']]);
        return;
    }
    try {
        $pay = mini_gateway_create($usercheck, $amount, $gateway, 'getextenduser|' . $invoice['username'] . '%' . $marker);
    } catch (Throwable $e) {
        if ($serviceOtherId > 0) {
            $stmt = $pdo->prepare("DELETE FROM service_other WHERE id = :id");
            $stmt->execute([':id' => $serviceOtherId]);
        }
        error_log("Mini renew payment failed: " . $e->getMessage());
        http_response_code(500);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['Balance']['errorLinkPayment'] ?? 'خطا در ایجاد لینک پرداخت']);
        return;
    }
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => array_merge($pay, [
            'username' => $invoice['username'],
            'balance' => $balance,
            'amount' => $amount,
        ]),
    ]);
}

function mini_payment_status(array $data, string $method): void
{
    global $pdo, $usercheck;

    if ($method !== "GET") {
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be GET"]);
        return;
    }
    $orderId = isset($data['order_id']) && is_string($data['order_id']) ? trim($data['order_id']) : '';
    if ($orderId === '') {
        http_response_code(400);
        echo json_encode(['status' => false, 'msg' => "شناسه سفارش نامعتبر است."]);
        return;
    }
    $payment = select("payment_report", "*", "id_order", $orderId, "select");
    if (!is_array($payment) || (string) $payment['id_user'] !== (string) $usercheck['id']) {
        http_response_code(404);
        echo json_encode(['status' => false, 'msg' => "پرداخت موردنظر یافت نشد."]);
        return;
    }
    $paymentStatus = (string) $payment['payment_Status'];
    $failed = in_array($paymentStatus, ['reject', 'expire'], true);
    $done = false;
    $username = '';
    $parts = explode('|', (string) $payment['id_invoice']);
    $kind = $parts[0] ?? '';
    if ($kind === 'getconfigafterpay' && !empty($parts[1])) {
        $username = $parts[1];
        $invoice = select("invoice", "*", "username", $username, "select");
        if (is_array($invoice) && (string) $invoice['id_user'] === (string) $usercheck['id']) {
            $done = (string) $invoice['Status'] === 'active';
        }
    } elseif (in_array($kind, ['getextenduser', 'getextravolume'], true) && !empty($parts[1])) {
        $sub = explode('%', $parts[1]);
        $username = $sub[0] ?? '';
        $marker = $sub[1] ?? '';
        if ($username !== '' && $marker !== '') {
            $stmt = $pdo->prepare("SELECT status FROM service_other WHERE username = :username AND id_user = :id_user AND value LIKE CONCAT('%', :marker, '%') ORDER BY id DESC LIMIT 1");
            $stmt->execute([':username' => $username, ':id_user' => $usercheck['id'], ':marker' => $marker]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            $done = is_array($row) && (string) $row['status'] === 'paid';
        }
    } else {
        $done = $paymentStatus === 'paid';
    }
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => [
            'username' => $username,
            'payment_status' => $paymentStatus,
            'done' => $done,
            'failed' => $failed && !$done,
        ],
    ]);
}

function mini_help_enabled(): bool
{
    global $setting;

    return check_active_btn($setting['keyboardmain'], "text_help");
}

function mini_help_apps(): array
{
    global $pdo, $setting;

    $apps = [];
    if (($setting['linkappstatus'] ?? '') == "1") {
        $rows = $pdo->query("SELECT name, link FROM app");
        foreach ($rows ? $rows->fetchAll(PDO::FETCH_ASSOC) : [] as $row) {
            $link = trim((string) ($row['link'] ?? ''));
            if ($link !== '' && preg_match('#^https?://#i', $link)) {
                $apps[] = ['name' => (string) $row['name'], 'link' => $link];
            }
        }
    }
    return $apps;
}

function mini_help_row(array $data): ?array
{
    global $pdo;

    $helpId = isset($data['help_id']) ? (int) $data['help_id'] : 0;
    if ($helpId <= 0) {
        return null;
    }
    $stmt = $pdo->prepare("SELECT * FROM help WHERE id = :id LIMIT 1");
    $stmt->execute([':id' => $helpId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    return is_array($row) ? $row : null;
}

function mini_help_info(array $data, string $method): void
{
    global $pdo, $textbotlang, $setting;

    if ($method !== "GET") {
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be GET"]);
        return;
    }
    if (!mini_help_enabled()) {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['help']['disablehelp']]);
        return;
    }
    $items = [];
    $helpRows = $pdo->query("SELECT * FROM help ORDER BY id ASC")->fetchAll(PDO::FETCH_ASSOC);
    $hasCategories = false;
    foreach ($helpRows as $row) {
        $type = (string) ($row['type_Media_os'] ?? '');
        $category = trim((string) ($row['category'] ?? ''));
        if ($category !== '') {
            $hasCategories = true;
        }
        $items[] = [
            'id' => intval($row['id']),
            'name' => (string) $row['name_os'],
            'category' => $category,
            'media' => strlen((string) ($row['Media_os'] ?? '')) > 0 && in_array($type, ['photo', 'video', 'document'], true) ? $type : '',
        ];
    }
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => [
            'categories' => ($setting['categoryhelp'] ?? '') == "1" && $hasCategories,
            'items' => $items,
            'apps' => mini_help_apps(),
        ],
    ]);
}

function mini_help_detail(array $data, string $method): void
{
    global $textbotlang;

    if ($method !== "GET") {
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be GET"]);
        return;
    }
    if (!mini_help_enabled()) {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['help']['disablehelp']]);
        return;
    }
    $row = mini_help_row($data);
    if (!$row) {
        http_response_code(404);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['erroroccurred']]);
        return;
    }
    $type = (string) ($row['type_Media_os'] ?? '');
    $hasMedia = strlen((string) ($row['Media_os'] ?? '')) > 0 && in_array($type, ['photo', 'video', 'document'], true);
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => [
            'name' => (string) $row['name_os'],
            'description' => (string) ($row['Description_os'] ?? ''),
            'media' => $hasMedia
                ? ['type' => $type, 'url' => '/api/miniapp?actions=help_media&help_id=' . intval($row['id'])]
                : null,
            'apps' => mini_help_apps(),
        ],
    ]);
}

// Telegram file URLs embed the bot token, so media is proxied and never handed to the client.
function mini_help_media(array $data, string $method): void
{
    global $APIKEY, $textbotlang;

    if ($method !== "GET") {
        http_response_code(405);
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be GET"]);
        return;
    }
    if (!mini_help_enabled()) {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['help']['disablehelp']]);
        return;
    }
    $row = mini_help_row($data);
    $type = (string) ($row['type_Media_os'] ?? '');
    if (!$row || strlen((string) ($row['Media_os'] ?? '')) === 0 || !in_array($type, ['photo', 'video', 'document'], true)) {
        http_response_code(404);
        echo json_encode(['status' => false, 'msg' => 'Media not found']);
        return;
    }
    $file = getFileddire($row['Media_os']);
    $path = isset($file['ok']) && $file['ok'] ? (string) ($file['result']['file_path'] ?? '') : '';
    if ($path === '' || strpos($path, '..') !== false) {
        http_response_code(404);
        echo json_encode(['status' => false, 'msg' => 'Media not available']);
        return;
    }
    $statusCode = 0;
    $contentType = '';
    $extension = strtolower(pathinfo($path, PATHINFO_EXTENSION));
    if ($extension === '') {
        $extension = $type === 'photo' ? 'jpg' : ($type === 'video' ? 'mp4' : 'bin');
    }
    $ch = curl_init("https://api.telegram.org/file/bot" . $APIKEY . "/" . $path);
    if ($ch === false) {
        http_response_code(502);
        echo json_encode(['status' => false, 'msg' => 'Media not available']);
        return;
    }
    $started = false;
    curl_setopt_array($ch, [
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_TIMEOUT => 120,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_HEADERFUNCTION => function ($handle, $line) use (&$statusCode, &$contentType) {
            if (strpos($line, 'HTTP/') === 0) {
                $statusCode = (int) (explode(' ', $line)[1] ?? 0);
            } elseif (stripos($line, 'Content-Type:') === 0) {
                $contentType = trim(substr($line, 13));
            }
            return strlen($line);
        },
        CURLOPT_WRITEFUNCTION => function ($handle, $chunk) use (&$started, &$statusCode, &$contentType, $type, $extension, $row) {
            if ($started) {
                echo $chunk;
                return strlen($chunk);
            }
            if ($statusCode !== 200) {
                return strlen($chunk);
            }
            if (!preg_match('#^[\w.+-]+/[\w.+-]+$#', $contentType)) {
                $contentType = 'application/octet-stream';
            }
            header('Content-Type: ' . $contentType);
            $length = (int) curl_getinfo($handle, CURLINFO_CONTENT_LENGTH_DOWNLOAD);
            if ($length > 0) {
                header('Content-Length: ' . (string) $length);
            }
            header('Cache-Control: private, max-age=86400');
            if ($type === 'document') {
                header('Content-Disposition: attachment; filename="help-' . intval($row['id']) . '.' . $extension . '"');
            }
            $started = true;
            echo $chunk;
            return strlen($chunk);
        },
    ]);
    curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if (!$started) {
        http_response_code($code === 200 ? 502 : 404);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['status' => false, 'msg' => 'Media not available']);
    }
}

function mini_extra_volume_offer(array $panel)
{
    global $usercheck;

    if (config_get('shop', "statusextra") != "onextra") {
        return null;
    }
    if (in_array($panel['type'] ?? '', ['ibsng', 'mikrotik'], true) || ($panel['status_extend'] ?? '') === "off_extend") {
        return null;
    }
    $price = (int) panelAgentValue($panel['priceextravolume'] ?? '[]', $usercheck['agent']);
    return $price > 0 ? ['price_per_gb' => $price] : null;
}

// Returns [invoice, panel, price_per_gb] or null after sending the error response.
function mini_extra_context(array $data)
{
    global $pdo, $textbotlang, $usercheck;

    $username = isset($data['username']) && is_string($data['username']) ? trim($data['username']) : '';
    $stmt = $pdo->prepare("SELECT * FROM invoice WHERE id_user = :id_user AND username = :username LIMIT 1");
    $stmt->execute([':id_user' => $usercheck['id'], ':username' => $username]);
    $invoice = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$invoice) {
        http_response_code(404);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extend']['renewalerror']]);
        return null;
    }
    $panel = select("marzban_panel", "*", "name_panel", $invoice['Service_location'], "select");
    if (!$panel) {
        http_response_code(404);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['status']['infoUnavailable']]);
        return null;
    }
    if (($panel['status_extend'] ?? '') === "off_extend") {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extraVolume']['notSupportedPanel']]);
        return null;
    }
    if (!in_array($invoice['Status'], ['active', 'end_of_time', 'end_of_volume', 'sendedwarn', 'send_on_hold'], true)) {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['sell']['purchaseError']]);
        return null;
    }
    $offer = mini_extra_volume_offer($panel);
    if (!$offer) {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['sell']['purchaseError']]);
        return null;
    }
    return [$invoice, $panel, $offer['price_per_gb']];
}

function mini_extra_volume_input(array $data): int
{
    $volume = $data['volume'] ?? null;
    if (is_int($volume) || is_float($volume)) {
        $volume = (string) intval($volume);
    }
    if (!is_string($volume) || !ctype_digit($volume)) {
        return 0;
    }
    $volume = intval($volume);
    return $volume >= 1 && $volume <= 100000 ? $volume : 0;
}

function mini_extra_direct_available(array $user): bool
{
    $directSettingRow = ['value' => config_get('shop', 'statusdirectpabuy')];
    $directSetting = is_array($directSettingRow) ? (string) $directSettingRow['value'] : '';
    return $directSetting !== "offdirectbuy" && count(mini_wallet_methods($user)) > 0;
}

function mini_extra_info(array $data, string $method): void
{
    global $usercheck;

    if ($method !== "GET") {
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be GET"]);
        return;
    }
    $context = mini_extra_context($data);
    if (!$context) {
        return;
    }
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => [
            'username' => $context[0]['username'],
            'panel' => $context[1]['name_panel'],
            'price_per_gb' => $context[2],
            'balance' => intval($usercheck['Balance']),
            'direct_pay' => mini_extra_direct_available($usercheck),
        ],
    ]);
}

function mini_extra_buy(array $data, string $method): void
{
    global $pdo, $setting, $textbotlang, $ManagePanel, $errorreport, $usercheck;

    if ($method !== "POST") {
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be POST"]);
        return;
    }
    $volume = mini_extra_volume_input($data);
    if ($volume < 1) {
        http_response_code(400);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extraVolume']['invalidprice']]);
        return;
    }
    $context = mini_extra_context($data);
    if (!$context) {
        return;
    }
    [$invoice, $panel, $pricePerGb] = $context;
    $price = $volume * $pricePerGb;
    if (intval($usercheck['pricediscount']) != 0) {
        $price = $price - (($price * $usercheck['pricediscount']) / 100);
    }
    $price = max((int) round($price), 0);
    $balance = (int) $usercheck['Balance'];
    if ($price > $balance && $usercheck['agent'] != "n2") {
        $directMethods = mini_extra_direct_available($usercheck) ? mini_wallet_methods($usercheck) : [];
        if (empty($directMethods)) {
            http_response_code(402);
            $minbalance = number_format(mini_pay_range('minbalance', $usercheck['agent']));
            $maxbalance = number_format(mini_pay_range('maxbalance', $usercheck['agent']));
            echo json_encode(['status' => false, 'msg' => sprintf($textbotlang['users']['Balance']['insufficientbalance'], $minbalance, $maxbalance)]);
            return;
        }
        echo json_encode([
            'success' => true,
            'requires_payment' => true,
            'message' => "payment_required",
            'payment' => [
                'amount' => (int) round($price - $balance),
                'price' => $price,
                'balance' => $balance,
                'username' => $invoice['username'],
                'volume' => $volume,
                'methods' => $directMethods,
            ],
        ]);
        return;
    }
    if (!deductBalance($usercheck, $price)) {
        http_response_code(402);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['Balance']['notEnoughBalance']]);
        return;
    }
    $DataUserOut = $ManagePanel->DataUser($panel['name_panel'], $invoice['username']);
    $extra = $ManagePanel->extra_volume($invoice['username'], $panel['code_panel'], $volume);
    if (!is_array($extra) || ($extra['status'] ?? false) == false) {
        addBalance($usercheck['id'], $price);
        $extraMsg = json_encode(is_array($extra) ? ($extra['msg'] ?? $extra) : ($extra ?: 'unknown error'));
        sendReport(sprintf($textbotlang['Admin']['reportgroup']['errorExtraVolume'], $panel['name_panel'], $invoice['username'], $extraMsg), $setting['Channel_Report'], $errorreport);
        http_response_code(500);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extraVolume']['serviceError']]);
        return;
    }
    $value = json_encode([
        'volume_value' => $volume,
        'price_per_gig' => $pricePerGb,
        'old_volume' => is_array($DataUserOut) ? ($DataUserOut['data_limit'] ?? null) : null,
        'expire_old' => is_array($DataUserOut) ? ($DataUserOut['expire'] ?? null) : null,
    ]);
    $stmt = $pdo->prepare("INSERT IGNORE INTO service_other (id_user, username, value, type, time, price, output) VALUES (:id_user, :username, :value, :type, :time, :price, :output)");
    $stmt->execute([
        ':id_user' => $usercheck['id'],
        ':username' => $invoice['username'],
        ':value' => $value,
        ':type' => "extra_user",
        ':time' => date('Y/m/d H:i:s'),
        ':price' => $price,
        ':output' => json_encode($extra),
    ]);
    $adminIds = select("admin", "id_admin", null, null, "FETCH_COLUMN");
    if (intval($setting['scorestatus']) == 1 && !in_array($usercheck['id'], is_array($adminIds) ? $adminIds : [])) {
        $scoreRow = select("user", "score", "id", $usercheck['id'], "select");
        update("user", "score", intval($scoreRow['score'] ?? 0) + 1, "id", $usercheck['id']);
    }
    sendReport(sprintf($textbotlang['Admin']['reportgroup']['extraVolume'], $usercheck['id'], $volume, number_format($price), $invoice['username'], $balance), $setting['Channel_Report'], topicId('otherservice'));
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => [
            'username' => $invoice['username'],
            'volume' => $volume,
            'price' => $price,
            'balance' => intval(select("user", "Balance", "id", $usercheck['id'], "select")['Balance']),
        ],
    ]);
}

function mini_extra_pay(array $data, string $method): void
{
    global $pdo, $textbotlang, $ManagePanel, $usercheck;

    if ($method !== "POST") {
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be POST"]);
        return;
    }
    $volume = mini_extra_volume_input($data);
    $gateway = isset($data['method']) && is_string($data['method']) ? trim($data['method']) : '';
    if ($volume < 1) {
        http_response_code(400);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extraVolume']['invalidprice']]);
        return;
    }
    $context = mini_extra_context($data);
    if (!$context) {
        return;
    }
    [$invoice, $panel, $pricePerGb] = $context;
    $price = $volume * $pricePerGb;
    if (intval($usercheck['pricediscount']) != 0) {
        $price = $price - (($price * $usercheck['pricediscount']) / 100);
    }
    $price = max((int) round($price), 0);
    $balance = (int) $usercheck['Balance'];
    $amount = $price - $balance;
    if ($amount <= 0) {
        http_response_code(400);
        echo json_encode(['status' => false, 'msg' => 'موجودی کیف پول شما کافی است؛ خرید حجم را از کیف پول انجام دهید.']);
        return;
    }
    if (!mini_extra_direct_available($usercheck)) {
        http_response_code(403);
        $minbalance = number_format(mini_pay_range('minbalance', $usercheck['agent']));
        $maxbalance = number_format(mini_pay_range('maxbalance', $usercheck['agent']));
        echo json_encode(['status' => false, 'msg' => sprintf($textbotlang['users']['Balance']['insufficientbalance'], $minbalance, $maxbalance)]);
        return;
    }
    $methods = [];
    foreach (mini_wallet_methods($usercheck) as $item) {
        $methods[$item['id']] = $item;
    }
    if (!isset($methods[$gateway])) {
        http_response_code(400);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['Balance']['selectPayment'] ?? 'روش پرداخت نامعتبر است']);
        return;
    }
    $range = $methods[$gateway];
    if ($amount < $range['min'] || ($range['max'] > 0 && $amount > $range['max'])) {
        http_response_code(400);
        $rangeError = $range['max'] > 0
            ? sprintf($textbotlang['users']['Balance']['amountRangeError'] ?? 'مبلغ باید بین %s تا %s تومان باشد', number_format($range['min']), number_format($range['max']))
            : sprintf('مبلغ باید حداقل %s تومان باشد', number_format($range['min']));
        echo json_encode(['status' => false, 'msg' => $rangeError]);
        return;
    }
    $DataUserOut = $ManagePanel->DataUser($panel['name_panel'], $invoice['username']);
    $marker = bin2hex(random_bytes(5));
    $value = json_encode([
        'volume_value' => $volume,
        'price_per_gig' => $pricePerGb,
        'old_volume' => is_array($DataUserOut) ? ($DataUserOut['data_limit'] ?? null) : null,
        'expire_old' => is_array($DataUserOut) ? ($DataUserOut['expire'] ?? null) : null,
        'id_order' => $marker,
    ]);
    try {
        $stmt = $pdo->prepare("INSERT IGNORE INTO service_other (id_user, username, value, type, time, price, output, status) VALUES (:id_user, :username, :value, :type, :time, :price, :output, :status)");
        $stmt->execute([
            ':id_user' => $usercheck['id'],
            ':username' => $invoice['username'],
            ':value' => $value,
            ':type' => "extra_user",
            ':time' => date('Y/m/d H:i:s'),
            ':price' => (string) $price,
            ':output' => '',
            ':status' => 'unpaid',
        ]);
        $serviceOtherId = (int) $pdo->lastInsertId();
    } catch (Throwable $e) {
        error_log("Mini extra volume pending order failed: " . $e->getMessage());
        http_response_code(500);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['extend']['errorSupport']]);
        return;
    }
    try {
        $pay = mini_gateway_create($usercheck, $amount, $gateway, 'getextravolume|' . $invoice['username'] . '%' . $marker);
    } catch (Throwable $e) {
        if ($serviceOtherId > 0) {
            $stmt = $pdo->prepare("DELETE FROM service_other WHERE id = :id");
            $stmt->execute([':id' => $serviceOtherId]);
        }
        error_log("Mini extra volume payment failed: " . $e->getMessage());
        http_response_code(500);
        echo json_encode(['status' => false, 'msg' => $textbotlang['users']['Balance']['errorLinkPayment'] ?? 'خطا در ایجاد لینک پرداخت']);
        return;
    }
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => array_merge($pay, [
            'username' => $invoice['username'],
            'balance' => $balance,
            'amount' => $amount,
        ]),
    ]);
}

function mini_support_enabled(): bool
{
    global $setting;

    $raw = (string) ($setting['keyboardmain'] ?? '');
    $decoded = json_decode($raw, true);
    if (!is_array($decoded) || !isset($decoded['keyboard']) || !is_array($decoded['keyboard'])) {
        return false;
    }
    return check_active_btn($raw, "text_support");
}

function mini_support_disabled_message(): string
{
    global $textbotlang;

    return (string) ($textbotlang['users']['buttonDisabled'] ?? 'بخش پشتیبانی در حال حاضر غیرفعال است.');
}

function mini_support_thread_id($value): string
{
    $id = is_string($value) ? trim($value) : '';
    return preg_match('/^[A-Za-z0-9_-]{1,64}$/', $id) ? $id : '';
}

// Incoming JSON is HTML-escaped by sanitize_recursive() before handlers run.
// Decode exactly once so the database keeps clean, unambiguous text.
function mini_support_decode_text($value): string
{
    $text = is_string($value) ? htmlspecialchars_decode($value, ENT_QUOTES) : '';
    $text = str_replace(["\r\n", "\r"], "\n", $text);
    return trim($text);
}

function mini_support_parse_image(string $raw): ?array
{
    if (!preg_match('#^data:image/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\r\n]+)$#i', $raw, $match)) {
        return null;
    }
    $subtype = strtolower($match[1]) === 'jpg' ? 'jpeg' : strtolower($match[1]);
    $payload = preg_replace('/\s+/', '', $match[2]);
    if ($payload === '' || strlen($payload) > 3 * 1024 * 1024) {
        return null;
    }
    $bytes = base64_decode($payload, true);
    if ($bytes === false || $bytes === '' || strlen($bytes) > 2 * 1024 * 1024) {
        return null;
    }
    if ($subtype === 'jpeg') {
        $valid = strncmp($bytes, "\xFF\xD8\xFF", 3) === 0;
        $mime = 'image/jpeg';
        $ext = 'jpg';
    } elseif ($subtype === 'png') {
        $valid = strncmp($bytes, "\x89PNG\r\n\x1a\n", 8) === 0;
        $mime = 'image/png';
        $ext = 'png';
    } else {
        $valid = strlen($bytes) >= 12 && substr($bytes, 0, 4) === 'RIFF' && substr($bytes, 8, 4) === 'WEBP';
        $mime = 'image/webp';
        $ext = 'webp';
    }
    return $valid ? ['bytes' => $bytes, 'mime' => $mime, 'ext' => $ext] : null;
}

function mini_support_format_row(array $row): array
{
    $tracking = (string) ($row['Tracking'] ?? '');
    $threadId = trim((string) ($row['thread_id'] ?? ''));
    if ($threadId === '') {
        $threadId = $tracking;
    }
    $result = (string) ($row['result'] ?? '');
    if ($result === '0') {
        $result = '';
    }
    $timeRaw = (string) ($row['time'] ?? '');
    $timestamp = $timeRaw !== '' ? strtotime($timeRaw) : false;
    $answerRaw = (string) ($row['answer_time'] ?? '');
    $answerTs = $answerRaw !== '' ? strtotime($answerRaw) : false;
    $status = (string) ($row['status'] ?? '');
    $mediaType = (string) ($row['media_type'] ?? '');
    $hasMedia = $mediaType === 'photo' && (int) ($row['media_size'] ?? 0) > 0;
    $rating = $row['rating'] ?? null;
    return [
        'order' => (int) ($row['id'] ?? 0),
        'id' => $tracking,
        'thread_id' => $threadId,
        'department' => (string) ($row['name_departman'] ?? ''),
        'text' => (string) ($row['text'] ?? ''),
        'result' => $result,
        'time' => $timestamp ? jdate('Y/m/d H:i', $timestamp) : $timeRaw,
        'answer_time' => $answerTs ? jdate('Y/m/d H:i', $answerTs) : $answerRaw,
        'status' => $status,
        'seen' => ((int) ($row['seen_by_user'] ?? 1)) === 1,
        'media' => $hasMedia ? [
            'type' => 'photo',
            'mime' => (string) ($row['media_mime'] ?? ''),
            'url' => '/api/miniapp?actions=support_media&message_id=' . rawurlencode($tracking),
        ] : null,
        'closed' => trim((string) ($row['closed_at'] ?? '')) !== '' || $status === 'close',
        'rating' => $rating !== null && $rating !== '' ? (int) $rating : null,
        'rating_comment' => (string) ($row['rating_comment'] ?? ''),
    ];
}

function mini_support_info(array $data, string $method): void
{
    global $pdo, $usercheck;

    if ($method !== "GET") {
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be GET"]);
        return;
    }
    if (!mini_support_enabled()) {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => mini_support_disabled_message()]);
        return;
    }
    ensureSupportMessageSchema();

    // The GET parser defaults `limit` to 10 for other endpoints, so only honour
    // an explicit query value and otherwise keep the support page size at 20.
    $limit = isset($_GET['limit']) && is_numeric($_GET['limit']) ? (int) $_GET['limit'] : 20;
    $limit = max(1, min(50, $limit));
    $userId = (string) $usercheck['id'];
    $beforeTrack = isset($data['before_id']) && is_string($data['before_id']) ? trim($data['before_id']) : '';
    $beforeId = 0;
    if ($beforeTrack !== '') {
        $cursor = $pdo->prepare("SELECT id FROM support_message WHERE Tracking = :tracking AND iduser = :iduser LIMIT 1");
        $cursor->execute([':tracking' => $beforeTrack, ':iduser' => $userId]);
        $beforeId = (int) $cursor->fetchColumn();
    }

    $departments = $pdo->query("SELECT id, name_departman FROM departman ORDER BY id ASC")->fetchAll(PDO::FETCH_ASSOC);

    $rows = [];
    $hasMore = false;
    if ($beforeTrack === '' || $beforeId > 0) {
        $sql = "SELECT id, Tracking, thread_id, name_departman, text, result, time, answer_time, status, seen_by_user, media_type, LENGTH(media_data) AS media_size, rating, rating_comment, closed_at
                FROM support_message WHERE iduser = :iduser";
        $params = [':iduser' => $userId];
        if ($beforeId > 0) {
            $sql .= " AND id < :before";
            $params[':before'] = $beforeId;
        }
        $sql .= " ORDER BY id DESC LIMIT " . ($limit + 1);
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $hasMore = count($rows) > $limit;
        if ($hasMore) {
            array_pop($rows);
        }
        $rows = array_reverse($rows);
    }

    $messages = array_map('mini_support_format_row', $rows);

    $unreadStmt = $pdo->prepare("SELECT COUNT(*) FROM support_message WHERE iduser = :iduser AND seen_by_user = 0 AND result IS NOT NULL AND result != '' AND result != '0'");
    $unreadStmt->execute([':iduser' => $userId]);
    $unread = (int) $unreadStmt->fetchColumn();

    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => [
            'support_enabled' => true,
            'departments' => array_map(function ($item) {
                return ['id' => (int) $item['id'], 'name' => (string) $item['name_departman']];
            }, $departments),
            'messages' => $messages,
            'has_more' => $hasMore,
            'unread' => $unread,
        ],
    ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
}

function mini_support_unread(array $data, string $method): void
{
    global $pdo, $usercheck;

    if ($method !== "GET") {
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be GET"]);
        return;
    }
    if (!mini_support_enabled()) {
        echo json_encode(['status' => true, 'msg' => "Successful", 'obj' => ['unread' => 0, 'support_enabled' => false]]);
        return;
    }
    ensureSupportMessageSchema();
    $stmt = $pdo->prepare("SELECT COUNT(*) FROM support_message WHERE iduser = :iduser AND seen_by_user = 0 AND result IS NOT NULL AND result != '' AND result != '0'");
    $stmt->execute([':iduser' => (string) $usercheck['id']]);
    echo json_encode([
        'status' => true,
        'msg' => "Successful",
        'obj' => ['unread' => (int) $stmt->fetchColumn(), 'support_enabled' => true],
    ]);
}

function mini_support_seen(array $data, string $method): void
{
    global $pdo, $usercheck;

    if ($method !== "POST") {
        http_response_code(405);
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be POST"]);
        return;
    }
    if (!mini_support_enabled()) {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => mini_support_disabled_message()]);
        return;
    }
    ensureSupportMessageSchema();
    $userId = (string) $usercheck['id'];
    $threadId = mini_support_thread_id($data['thread_id'] ?? '');
    if ($threadId !== '') {
        $stmt = $pdo->prepare("UPDATE support_message SET seen_by_user = 1 WHERE iduser = :iduser AND thread_id = :thread AND seen_by_user = 0 AND result IS NOT NULL AND result != '' AND result != '0'");
        $stmt->execute([':iduser' => $userId, ':thread' => $threadId]);
    } else {
        $stmt = $pdo->prepare("UPDATE support_message SET seen_by_user = 1 WHERE iduser = :iduser AND seen_by_user = 0 AND result IS NOT NULL AND result != '' AND result != '0'");
        $stmt->execute([':iduser' => $userId]);
    }
    $unreadStmt = $pdo->prepare("SELECT COUNT(*) FROM support_message WHERE iduser = :iduser AND seen_by_user = 0 AND result IS NOT NULL AND result != '' AND result != '0'");
    $unreadStmt->execute([':iduser' => $userId]);
    echo json_encode(['status' => true, 'msg' => "Successful", 'obj' => ['unread' => (int) $unreadStmt->fetchColumn()]]);
}

function mini_support_send(array $data, string $method): void
{
    global $pdo, $textbotlang, $usercheck;

    if ($method !== "POST") {
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be POST"]);
        return;
    }
    if (!mini_support_enabled()) {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => mini_support_disabled_message()]);
        return;
    }
    ensureSupportMessageSchema();

    $userId = (string) $usercheck['id'];
    if (rateLimitHit('support_send:' . $userId, 10, 600)) {
        http_response_code(429);
        echo json_encode(['status' => false, 'msg' => 'تعداد پیام‌های ارسالی زیاد است؛ چند دقیقه دیگر دوباره تلاش کنید.']);
        return;
    }

    $text = mini_support_decode_text($data['text'] ?? '');
    if ($text === '' || !mb_check_encoding($text, 'UTF-8') || mb_strlen($text, 'UTF-8') > 2000) {
        http_response_code(400);
        echo json_encode(['status' => false, 'msg' => (string) ($textbotlang['users']['support']['sendMessage'] ?? 'متن پیام معتبر نیست.')]);
        return;
    }

    $image = null;
    if (isset($data['image']) && is_string($data['image']) && trim($data['image']) !== '') {
        $image = mini_support_parse_image(trim($data['image']));
        if ($image === null) {
            http_response_code(400);
            echo json_encode(['status' => false, 'msg' => 'فایل تصویر معتبر نیست یا حجم آن بیش از ۲ مگابایت است.']);
            return;
        }
    }

    $threadInput = mini_support_thread_id($data['thread_id'] ?? '');
    $threadId = '';
    if ($threadInput !== '') {
        $stmt = $pdo->prepare("SELECT * FROM support_message WHERE thread_id = :thread AND iduser = :iduser ORDER BY id DESC LIMIT 1");
        $stmt->execute([':thread' => $threadInput, ':iduser' => $userId]);
        $threadRow = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($threadRow) || empty($threadRow['Tracking'])) {
            http_response_code(404);
            echo json_encode(['status' => false, 'msg' => 'گفتگوی مورد نظر یافت نشد.']);
            return;
        }
        if (trim((string) ($threadRow['closed_at'] ?? '')) !== '' || (string) $threadRow['status'] === 'close') {
            http_response_code(409);
            echo json_encode(['status' => false, 'msg' => 'این گفتگو بسته شده است؛ لطفاً گفتگوی جدیدی شروع کنید.']);
            return;
        }
        $threadId = $threadInput;
        // Keep the thread on its original department so every bot reply routes
        // to the same support chat, even if other departments change later.
        $department = [
            'idsupport' => (string) $threadRow['idsupport'],
            'name_departman' => (string) $threadRow['name_departman'],
        ];
    } else {
        $departmentId = isset($data['department_id']) ? (int) $data['department_id'] : 0;
        $department = select("departman", "*", "id", $departmentId, "select");
        if (!is_array($department) || empty($department) || !isset($department['idsupport'])) {
            http_response_code(400);
            echo json_encode(['status' => false, 'msg' => (string) ($textbotlang['users']['support']['selectDepartment'] ?? 'دپارتمان را انتخاب کنید.')]);
            return;
        }
    }

    $lastStmt = $pdo->prepare("SELECT time FROM support_message WHERE iduser = :iduser ORDER BY id DESC LIMIT 1");
    $lastStmt->execute([':iduser' => $userId]);
    $lastTime = (string) $lastStmt->fetchColumn();
    if ($lastTime !== '') {
        $lastTs = strtotime($lastTime);
        if ($lastTs !== false && (time() - $lastTs) >= 0 && (time() - $lastTs) < 5) {
            http_response_code(429);
            echo json_encode(['status' => false, 'msg' => 'لطفاً چند لحظه صبر کنید و دوباره ارسال کنید.']);
            return;
        }
    }

    $tracking = bin2hex(random_bytes(8));
    if ($threadId === '') {
        $threadId = $tracking;
    }
    $time = date('Y/m/d H:i:s');
    try {
        $stmt = $pdo->prepare("INSERT INTO support_message (Tracking, thread_id, idsupport, iduser, name_departman, text, result, time, status, seen_by_user, media_type, media_mime, media_data) VALUES (:Tracking, :thread_id, :idsupport, :iduser, :name_departman, :text, :result, :time, :status, 1, :media_type, :media_mime, :media_data)");
        $stmt->bindValue(':Tracking', $tracking);
        $stmt->bindValue(':thread_id', $threadId);
        $stmt->bindValue(':idsupport', (string) $department['idsupport']);
        $stmt->bindValue(':iduser', $userId);
        $stmt->bindValue(':name_departman', (string) $department['name_departman']);
        $stmt->bindValue(':text', $text);
        $stmt->bindValue(':result', '');
        $stmt->bindValue(':time', $time);
        $stmt->bindValue(':status', 'Unseen');
        $stmt->bindValue(':media_type', $image ? 'photo' : '');
        $stmt->bindValue(':media_mime', $image ? $image['mime'] : '');
        if ($image) {
            $stmt->bindValue(':media_data', $image['bytes'], PDO::PARAM_LOB);
        } else {
            $stmt->bindValue(':media_data', null, PDO::PARAM_NULL);
        }
        $stmt->execute();
        if ($stmt->rowCount() !== 1) {
            throw new RuntimeException('support insert affected ' . $stmt->rowCount() . ' rows');
        }
    } catch (Throwable $e) {
        error_log('support send insert failed: ' . $e->getMessage());
        http_response_code(500);
        echo json_encode(['status' => false, 'msg' => 'خطا در ارسال پیام؛ لطفاً دوباره تلاش کنید.']);
        return;
    }

    $escape = static function ($value): string {
        return htmlspecialchars((string) $value, ENT_NOQUOTES | ENT_SUBSTITUTE, 'UTF-8');
    };
    $timejalali = jdate('Y/m/d H:i:s');
    $mediaNote = $image ? "\n🖼 همراه با تصویر" : '';
    $adminTemplate = (string) ($textbotlang['Admin']['reportgroup']['supportMessage'] ?? "پیام جدید پشتیبانی\n\n%s");
    $adminText = sprintf(
        $adminTemplate,
        (int) $usercheck['id'],
        $escape($usercheck['id']),
        $escape($timejalali),
        $escape($usercheck['username'] ?? ''),
        $escape($department['name_departman']),
        $escape($text),
        $mediaNote
    );
    $response = json_encode([
        'inline_keyboard' => [
            [
                ['text' => (string) ($textbotlang['users']['support']['answermessage'] ?? 'پاسخ'), 'callback_data' => 'Responsesupport_' . $tracking],
            ],
        ],
    ]);
    try {
        $sent = sendmessage((string) $department['idsupport'], $adminText, $response, 'HTML');
        if (!is_array($sent) || empty($sent['ok'])) {
            error_log('support notify failed: ' . json_encode(is_array($sent) ? ($sent['description'] ?? $sent) : $sent, JSON_UNESCAPED_UNICODE));
        }
    } catch (Throwable $e) {
        error_log('support notify exception: ' . $e->getMessage());
    }

    if ($image) {
        $tmp = null;
        try {
            $tmp = tempnam(sys_get_temp_dir(), 'mers_support_');
            if ($tmp !== false && file_put_contents($tmp, $image['bytes']) !== false) {
                $senderLabel = !empty($usercheck['username']) ? '@' . $usercheck['username'] : '#' . $usercheck['id'];
                $photoRes = telegram('sendphoto', [
                    'chat_id' => (string) $department['idsupport'],
                    'photo' => new CURLFile($tmp, $image['mime'], 'support-' . $tracking . '.' . $image['ext']),
                    'caption' => '🖼 تصویر پیوست پیام ' . $escape($senderLabel) . ' — ' . $escape($timejalali),
                    'parse_mode' => 'HTML',
                ]);
                if (!is_array($photoRes) || empty($photoRes['ok'])) {
                    error_log('support image notify failed: ' . json_encode(is_array($photoRes) ? ($photoRes['description'] ?? $photoRes) : $photoRes, JSON_UNESCAPED_UNICODE));
                }
            } else {
                error_log('support image temp file failed');
            }
        } catch (Throwable $e) {
            error_log('support image notify exception: ' . $e->getMessage());
        } finally {
            if (is_string($tmp) && $tmp !== '' && is_file($tmp)) {
                @unlink($tmp);
            }
        }
    }

    echo json_encode([
        'status' => true,
        'msg' => (string) ($textbotlang['users']['support']['sentForReview'] ?? 'پیام شما ارسال شد.'),
        'obj' => mini_support_format_row([
            'Tracking' => $tracking,
            'thread_id' => $threadId,
            'name_departman' => (string) $department['name_departman'],
            'text' => $text,
            'result' => '',
            'time' => $time,
            'answer_time' => '',
            'status' => 'Unseen',
            'seen_by_user' => 1,
            'media_type' => $image ? 'photo' : '',
            'media_mime' => $image ? $image['mime'] : '',
            'media_size' => $image ? strlen($image['bytes']) : 0,
            'rating' => null,
            'rating_comment' => '',
            'closed_at' => '',
        ]),
    ]);
}

function mini_support_close(array $data, string $method): void
{
    global $pdo, $usercheck;

    if ($method !== "POST") {
        http_response_code(405);
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be POST"]);
        return;
    }
    if (!mini_support_enabled()) {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => mini_support_disabled_message()]);
        return;
    }
    ensureSupportMessageSchema();

    $threadId = mini_support_thread_id($data['thread_id'] ?? '');
    if ($threadId === '') {
        http_response_code(400);
        echo json_encode(['status' => false, 'msg' => 'شناسه گفتگو معتبر نیست.']);
        return;
    }
    $rating = null;
    if (isset($data['rating']) && $data['rating'] !== '' && $data['rating'] !== null) {
        $ratingRaw = is_int($data['rating']) ? (string) $data['rating'] : (is_string($data['rating']) ? trim($data['rating']) : '');
        if (!preg_match('/^[1-5]$/', $ratingRaw)) {
            http_response_code(400);
            echo json_encode(['status' => false, 'msg' => 'امتیاز باید بین ۱ تا ۵ باشد.']);
            return;
        }
        $rating = (int) $ratingRaw;
    }
    $comment = isset($data['rating_comment']) ? mini_support_decode_text($data['rating_comment']) : '';
    if (!mb_check_encoding($comment, 'UTF-8') || mb_strlen($comment, 'UTF-8') > 500) {
        http_response_code(400);
        echo json_encode(['status' => false, 'msg' => 'متن نظر حداکثر ۵۰۰ کاراکتر است.']);
        return;
    }

    $userId = (string) $usercheck['id'];
    $stmt = $pdo->prepare("SELECT Tracking, status, closed_at FROM support_message WHERE thread_id = :thread AND iduser = :iduser");
    $stmt->execute([':thread' => $threadId, ':iduser' => $userId]);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
    if (!$rows) {
        http_response_code(404);
        echo json_encode(['status' => false, 'msg' => 'گفتگوی مورد نظر یافت نشد.']);
        return;
    }
    foreach ($rows as $row) {
        if (trim((string) ($row['closed_at'] ?? '')) !== '' || (string) $row['status'] === 'close') {
            http_response_code(400);
            echo json_encode(['status' => false, 'msg' => 'این گفتگو قبلاً بسته شده است.']);
            return;
        }
    }

    $now = date('Y/m/d H:i:s');
    $commentValue = $comment === '' ? null : $comment;
    try {
        $pdo->beginTransaction();
        $upd = $pdo->prepare("UPDATE support_message SET closed_at = :now, rating = COALESCE(:rating, rating), rating_comment = COALESCE(:comment, rating_comment), seen_by_user = 1 WHERE thread_id = :thread AND iduser = :iduser");
        $upd->execute([
            ':now' => $now,
            ':rating' => $rating,
            ':comment' => $commentValue,
            ':thread' => $threadId,
            ':iduser' => $userId,
        ]);
        // Preserve "Answered" rows so existing admin reply callbacks stay locked,
        // close only the rows that were still awaiting an answer.
        $upd2 = $pdo->prepare("UPDATE support_message SET status = 'close' WHERE thread_id = :thread AND iduser = :iduser AND status != 'Answered'");
        $upd2->execute([':thread' => $threadId, ':iduser' => $userId]);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error_log('support close failed: ' . $e->getMessage());
        http_response_code(500);
        echo json_encode(['status' => false, 'msg' => 'خطا در بستن گفتگو؛ لطفاً دوباره تلاش کنید.']);
        return;
    }

    $nowTs = strtotime($now);
    echo json_encode([
        'status' => true,
        'msg' => 'گفتگو بسته شد. از بازخورد شما سپاسگزاریم.',
        'obj' => [
            'thread_id' => $threadId,
            'closed' => true,
            'closed_at' => $nowTs ? jdate('Y/m/d H:i', $nowTs) : $now,
            'rating' => $rating,
            'rating_comment' => $comment,
        ],
    ]);
}

function mini_support_media(array $data, string $method): void
{
    global $pdo, $usercheck;

    if ($method !== "GET") {
        http_response_code(405);
        echo json_encode(['status' => false, 'msg' => "Method invalid; must be GET"]);
        return;
    }
    if (!mini_support_enabled()) {
        http_response_code(403);
        echo json_encode(['status' => false, 'msg' => mini_support_disabled_message()]);
        return;
    }
    ensureSupportMessageSchema();

    $tracking = mini_support_thread_id($data['message_id'] ?? '');
    $row = null;
    if ($tracking !== '') {
        $stmt = $pdo->prepare("SELECT Tracking, iduser, media_mime, media_data FROM support_message WHERE Tracking = :tracking LIMIT 1");
        $stmt->execute([':tracking' => $tracking]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
    }
    $allowed = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
    $mime = is_array($row) ? (string) ($row['media_mime'] ?? '') : '';
    $bytes = is_array($row) ? ($row['media_data'] ?? null) : null;
    if (!is_array($row) || (string) $row['iduser'] !== (string) $usercheck['id'] || !isset($allowed[$mime]) || !is_string($bytes) || $bytes === '') {
        http_response_code(404);
        echo json_encode(['status' => false, 'msg' => 'Media not found']);
        return;
    }
    header('Content-Type: ' . $mime);
    header('Content-Length: ' . strlen($bytes));
    header('Content-Disposition: inline; filename="support-' . $tracking . '.' . $allowed[$mime] . '"');
    header('Cache-Control: private, max-age=86400');
    header('X-Content-Type-Options: nosniff');
    echo $bytes;
}

match ($action) {
    'app_config' => mini_app_config($data, $method),
    'wallet_info' => mini_wallet_info($data, $method),
    'wallet_topup' => mini_wallet_topup($data, $method),
    'wallet_receipt' => mini_wallet_receipt($data, $method),
    'test_info' => mini_test_info($data, $method),
    'test_purchase' => mini_test_purchase($data, $method),
    'invoices' => mini_invoices($data, $method),
    'service' => mini_service($data, $method),
    'user_info' => mini_user_info($data, $method),
    'countries' => mini_countries($data, $method),
    'categories' => mini_categories($data, $method),
    'time_ranges' => mini_time_ranges($data, $method),
    'services' => mini_services($data, $method),
    'custom_price' => mini_custom_price($data, $method),
    'purchase' => mini_purchase($data, $method),
    'purchase_pay' => mini_purchase_pay($data, $method),
    'extend_info' => mini_extend_info($data, $method),
    'extend_purchase' => mini_extend_purchase($data, $method),
    'extend_pay' => mini_extend_pay($data, $method),
    'payment_status' => mini_payment_status($data, $method),
    'support_info' => mini_support_info($data, $method),
    'support_send' => mini_support_send($data, $method),
    'support_unread' => mini_support_unread($data, $method),
    'support_seen' => mini_support_seen($data, $method),
    'support_close' => mini_support_close($data, $method),
    'support_media' => mini_support_media($data, $method),
    'help_info' => mini_help_info($data, $method),
    'help_detail' => mini_help_detail($data, $method),
    'help_media' => mini_help_media($data, $method),
    'extra_info' => mini_extra_info($data, $method),
    'extra_buy' => mini_extra_buy($data, $method),
    'extra_pay' => mini_extra_pay($data, $method),
    default => sendJsonResponse(false, "Action Invalid", []),
};

