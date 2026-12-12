<?php
/**
 * BeatAPI client for Mirza Bot
 *
 * One key for models, social data, web search and media workflows.
 * The API is a three-step loop: Search -> Inspect -> Run.
 *
 * Docs: https://beatapi.io/SKILL.md
 * Key:  https://beatapi.io/dashboard/apikeys
 *
 * Every public function returns an envelope:
 *   [
 *     'ok'        => bool,        // HTTP 2xx and a JSON body
 *     'code'      => int,         // HTTP status, 0 when no response was received
 *     'data'      => array|null,  // decoded response body
 *     'error'     => string|null, // readable message, null on success
 *     'retryable' => bool|null,   // BeatAPI's error.retryable when it is present
 *   ]
 *
 * Configure the key in config.php ($BEATAPI_API_KEY) or with the environment
 * variable BEATAPI_API_KEY. Never commit a real key.
 */

if (isset($_SERVER['SCRIPT_FILENAME']) && realpath($_SERVER['SCRIPT_FILENAME']) === realpath(__FILE__)) {
    http_response_code(404);
    exit;
}

if (!defined('BEATAPI_BASE_URL')) {
    define('BEATAPI_BASE_URL', 'https://api.beatapi.io');
}

if (!defined('BEATAPI_DEFAULT_MODEL')) {
    define('BEATAPI_DEFAULT_MODEL', 'deepseek-v4.1-flash');
}

if (!defined('BEATAPI_TIMEOUT')) {
    define('BEATAPI_TIMEOUT', 60);
}

/**
 * Read the BeatAPI key: environment first, then config globals or constant.
 *
 * @return string|null
 */
function beatapi_get_key()
{
    $key = getenv('BEATAPI_API_KEY');
    if (is_string($key) && trim($key) !== '') {
        return trim($key);
    }

    if (isset($GLOBALS['BEATAPI_API_KEY']) && is_string($GLOBALS['BEATAPI_API_KEY'])) {
        $key = trim($GLOBALS['BEATAPI_API_KEY']);
        if ($key !== '') {
            return $key;
        }
    }

    if (defined('BEATAPI_API_KEY') && is_string(BEATAPI_API_KEY) && trim(BEATAPI_API_KEY) !== '') {
        return trim(BEATAPI_API_KEY);
    }

    return null;
}

/**
 * Diagnostics for the most recent call.
 *
 * @return array
 */
function &beatapi_state()
{
    static $state = ['error' => null, 'code' => 0, 'request_id' => null];

    return $state;
}

function beatapi_last_error()
{
    $state = &beatapi_state();

    return $state['error'];
}

function beatapi_last_http_code()
{
    $state = &beatapi_state();

    return (int) $state['code'];
}

function beatapi_last_request_id()
{
    $state = &beatapi_state();

    return $state['request_id'];
}

/**
 * Build a result envelope and remember it as the last call.
 *
 * @return array
 */
function beatapi_envelope($ok, $code = 0, $data = null, $error = null, $retryable = null)
{
    $state = &beatapi_state();
    $state['error'] = $error;
    $state['code'] = (int) $code;
    $state['request_id'] = is_array($data) && isset($data['request_id']) ? $data['request_id'] : null;

    return [
        'ok' => (bool) $ok,
        'code' => (int) $code,
        'data' => $data,
        'error' => $error,
        'retryable' => $retryable,
    ];
}

/**
 * Pull a readable message out of a BeatAPI error body.
 *
 * @return string
 */
function beatapi_error_message(array $data, $httpCode)
{
    $error = $data['error'] ?? null;

    if (is_array($error)) {
        if (isset($error['message']) && is_string($error['message']) && $error['message'] !== '') {
            return $error['message'];
        }
        if (isset($error['code']) && is_string($error['code']) && $error['code'] !== '') {
            return $error['code'];
        }
    }

    if (is_string($error) && $error !== '') {
        return $error;
    }

    foreach (['message', 'msg', 'detail'] as $field) {
        if (isset($data[$field]) && is_string($data[$field]) && $data[$field] !== '') {
            return $data[$field];
        }
    }

    return 'HTTP ' . (int) $httpCode;
}

/**
 * Read error.retryable from a BeatAPI error body.
 *
 * @return bool|null
 */
function beatapi_error_retryable(array $data)
{
    if (isset($data['error']['retryable'])) {
        return (bool) $data['error']['retryable'];
    }

    return null;
}

/**
 * Turn a raw response into an envelope.
 *
 * @return array
 */
function beatapi_decode_response($raw, $httpCode)
{
    $data = json_decode((string) $raw, true);
    if (!is_array($data)) {
        error_log('BeatAPI: invalid JSON response (HTTP ' . (int) $httpCode . '): ' . substr((string) $raw, 0, 200));

        return beatapi_envelope(false, $httpCode, null, 'Invalid JSON response from BeatAPI (HTTP ' . (int) $httpCode . ').');
    }

    $ok = $httpCode >= 200 && $httpCode < 300 && !isset($data['error']);
    if (!$ok) {
        $message = beatapi_error_message($data, $httpCode);
        error_log('BeatAPI error (HTTP ' . (int) $httpCode . '): ' . $message);

        return beatapi_envelope(false, $httpCode, $data, $message, beatapi_error_retryable($data));
    }

    return beatapi_envelope(true, $httpCode, $data);
}

/**
 * Perform one HTTP call. cURL is preferred, HTTPS streams are the fallback.
 *
 * @return array
 */
function beatapi_http($method, $path, array $payload = [])
{
    $method = strtoupper((string) $method) === 'GET' ? 'GET' : 'POST';
    $url = BEATAPI_BASE_URL . $path;

    $body = null;
    if ($payload !== []) {
        $body = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($body === false) {
            return beatapi_envelope(false, 0, null, 'Unable to encode the request body as JSON: ' . json_last_error_msg());
        }
    }

    $key = beatapi_get_key();
    $headers = ['Content-Type: application/json', 'Accept: application/json'];
    if ($key !== null) {
        $headers[] = 'Authorization: Bearer ' . $key;
    }

    if (function_exists('curl_init')) {
        return beatapi_http_curl($method, $url, $headers, $body);
    }

    if (ini_get('allow_url_fopen') && in_array('https', stream_get_wrappers(), true)) {
        return beatapi_http_stream($method, $url, $headers, $body);
    }

    return beatapi_envelope(false, 0, null, 'No HTTPS transport available: enable the PHP cURL extension, or allow_url_fopen together with OpenSSL.');
}

/**
 * cURL transport.
 *
 * @return array
 */
function beatapi_http_curl($method, $url, array $headers, $body)
{
    $ch = curl_init($url);
    if ($ch === false) {
        return beatapi_envelope(false, 0, null, 'Unable to initialise cURL.');
    }

    $options = [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_TIMEOUT => BEATAPI_TIMEOUT,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_FOLLOWLOCATION => false,
    ];

    if ($method === 'GET') {
        $options[CURLOPT_HTTPGET] = true;
    } else {
        $options[CURLOPT_POST] = true;
        $options[CURLOPT_POSTFIELDS] = $body === null ? '{}' : $body;
    }

    curl_setopt_array($ch, $options);

    $raw = curl_exec($ch);
    $curlError = $raw === false ? curl_error($ch) : '';
    $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($raw === false) {
        error_log('BeatAPI request failed: ' . $curlError);

        return beatapi_envelope(false, 0, null, $curlError !== '' ? $curlError : 'BeatAPI request failed.');
    }

    return beatapi_decode_response($raw, $httpCode);
}

/**
 * Stream transport, used when the cURL extension is missing.
 *
 * @return array
 */
function beatapi_http_stream($method, $url, array $headers, $body)
{
    $context = stream_context_create([
        'http' => [
            'method' => $method,
            'header' => implode("\r\n", $headers),
            'content' => $body === null ? '' : $body,
            'timeout' => BEATAPI_TIMEOUT,
            'ignore_errors' => true,
        ],
    ]);

    $raw = @file_get_contents($url, false, $context);
    if ($raw === false) {
        $lastError = error_get_last();
        $message = isset($lastError['message']) ? $lastError['message'] : 'BeatAPI request failed.';
        error_log('BeatAPI stream request failed: ' . $message);

        return beatapi_envelope(false, 0, null, $message);
    }

    $httpCode = 0;
    $responseHeaders = isset($http_response_header) ? $http_response_header : [];
    foreach ($responseHeaders as $headerLine) {
        if (preg_match('#^HTTP/\S+\s+(\d{3})#', $headerLine, $match)) {
            $httpCode = (int) $match[1];
        }
    }

    return beatapi_decode_response($raw, $httpCode);
}

/**
 * Low level entry point for any BeatAPI path.
 *
 * @return array
 */
function beatapi_request($path, array $payload = [], $method = 'POST')
{
    return beatapi_http($method, $path, $payload);
}

/**
 * Step 1: search for a capability and read the returned references.
 * Search needs no key.
 *
 * @param string $query Platform + action, in Chinese or English
 * @return array
 */
function beatapi_search($query, array $options = [])
{
    $query = trim((string) $query);
    if ($query === '') {
        return beatapi_envelope(false, 0, null, 'Search query is empty.');
    }

    return beatapi_http('POST', '/v1/capabilities/search', array_merge(['query' => $query], $options));
}

/**
 * Step 2: read a reference's input schema and price. Needs no key.
 *
 * @param string $reference Reference string returned by search
 * @return array
 */
function beatapi_inspect($reference, array $options = [])
{
    $reference = trim((string) $reference);
    if ($reference === '') {
        return beatapi_envelope(false, 0, null, 'Reference is empty.');
    }

    return beatapi_http('POST', '/v1/capabilities/inspect', array_merge(['reference' => $reference], $options));
}

/**
 * Step 3: run a capability. Spends the account balance and needs the key.
 *
 * The body follows the documented contract:
 *   {"reference": "...", "input": {...}, "view": "preview"}
 * Inputs are nested under "input" and must match the inspected input_schema.
 *
 * @param string $reference Reference string returned by search
 * @param array  $input     Inputs matching the capability schema
 * @param array  $options   Top level fields: view, idempotency_key, operation,
 *                          task_id, request_id, fields, max_items, callback_url
 * @return array
 */
function beatapi_run($reference, array $input = [], array $options = [])
{
    $built = beatapi_run_body($reference, $input, $options);
    if (isset($built['error'])) {
        return beatapi_envelope(false, 0, null, $built['error']);
    }

    return beatapi_http('POST', '/v1/capabilities/run', $built['body']);
}

/**
 * Build the documented run body: {"reference": "...", "input": {...}}.
 * Pure function, so it can be tested without network access.
 *
 * @return array ['body' => array] or ['error' => string]
 */
function beatapi_run_body($reference, array $input = [], array $options = [])
{
    $reference = trim((string) $reference);
    if ($reference === '') {
        return ['error' => 'Reference is empty.'];
    }

    if ($input !== [] && array_is_list($input)) {
        return ['error' => 'input must be an associative array that matches the inspected input_schema.'];
    }

    $body = ['reference' => $reference];
    if ($input !== []) {
        $body['input'] = $input;
    }

    $allowedOptions = ['operation', 'task_id', 'request_id', 'fields', 'view', 'max_items', 'idempotency_key', 'callback_url'];
    foreach ($allowedOptions as $option) {
        if (array_key_exists($option, $options)) {
            $body[$option] = $options[$option];
        }
    }

    return ['body' => $body];
}

/**
 * Ask a text model a question and return its answer.
 *
 * Returns null on failure; read beatapi_last_error() for the reason.
 *
 * @param string      $prompt Prompt sent as input.input
 * @param string|null $model  Model id, with or without the "model:" prefix
 * @param array       $input  Extra input fields allowed by the model schema
 * @return string|null
 */
function beatapi_text($prompt, $model = null, array $input = [])
{
    $prompt = (string) $prompt;
    if (trim($prompt) === '') {
        beatapi_envelope(false, 0, null, 'Prompt is empty.');

        return null;
    }

    $model = ($model === null || $model === '') ? BEATAPI_DEFAULT_MODEL : (string) $model;
    $reference = str_starts_with($model, 'model:') ? $model : 'model:' . $model;

    $result = beatapi_run($reference, array_merge(['input' => $prompt], $input));
    if (!$result['ok']) {
        return null;
    }

    $data = is_array($result['data']) ? $result['data'] : [];

    foreach (['output_text', 'text', 'output'] as $field) {
        if (isset($data[$field]) && is_string($data[$field]) && $data[$field] !== '') {
            return $data[$field];
        }
    }

    if (isset($data['output']['text']) && is_string($data['output']['text'])) {
        return $data['output']['text'];
    }

    beatapi_envelope(false, $result['code'], $data, 'Response did not contain output_text.');

    return null;
}

/**
 * Poll an async task until it finishes or the wait budget runs out.
 *
 * @param string $reference      The reference the task was started with
 * @param string $taskId         Task id returned by the run call
 * @param int    $maxWaitSeconds Upper bound for the whole wait
 * @return array
 */
function beatapi_poll($reference, $taskId, $maxWaitSeconds = 120)
{
    $reference = trim((string) $reference);
    $taskId = trim((string) $taskId);
    if ($reference === '' || $taskId === '') {
        return beatapi_envelope(false, 0, null, 'Reference and task id are required for polling.');
    }

    $deadline = time() + max(0, (int) $maxWaitSeconds);
    $result = beatapi_envelope(false, 0, null, 'Task was not polled.');

    do {
        $result = beatapi_run($reference, [], ['operation' => 'status', 'task_id' => $taskId]);
        if (!$result['ok']) {
            return $result;
        }

        $status = strtolower((string) ($result['data']['status'] ?? $result['data']['data']['status'] ?? ''));
        if (in_array($status, ['succeeded', 'success', 'completed', 'failed', 'error', 'cancelled', 'canceled'], true)) {
            return $result;
        }

        $wait = (int) ($result['data']['poll_after_seconds'] ?? 5);
        $wait = max(1, min(30, $wait));

        if (time() + $wait >= $deadline) {
            return $result;
        }

        sleep($wait);
    } while (time() < $deadline);

    return $result;
}

/**
 * Verify the key and connectivity with GET /v1/usage. Read only.
 *
 * @return array
 */
function beatapi_verify()
{
    if (beatapi_get_key() === null) {
        return beatapi_envelope(false, 0, null, 'BEATAPI_API_KEY is not set.');
    }

    return beatapi_http('GET', '/v1/usage');
}
