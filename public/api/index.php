<?php
/**
 * Galerie-Schnittstelle für Kan Artizzzt (PHP, keine Datenbank, keine Abhängigkeiten).
 *
 * Jede Galerie heißt `name-1234`: 4–8 Zeichen (a–z, 0–9) und vier vom Server vergebene Ziffern. Der Name allein ist der Zugang: Ansehen, Herunterladen,
 * Hinzufügen und Löschen darf jeder, der ihn kennt (so bestellt). Pro Name höchstens 50 Poster (das älteste wird automatisch gelöscht), ein Poster höchstens 12 MB.
 *
 * Aufrufe (alle über ?a=…):
 *   claim   POST  base=<4–8 Zeichen>                 → { name }          legt eine neue Galerie an (Ziffern zufällig)
 *   exists  GET   name                                → { exists, count, max }
 *   list    GET   name                                → { posters: [ Meta… ], count, max }
 *   get     GET   name, id, file=png|final|thumb|sketch|meta  (png = Canvas transparent, final = auf Papierfarbe zum Herunterladen; &download=1 als Datei)
 *   put     POST  name, id, meta (JSON), png, thumb, sketch?   multipart; legt an oder überschreibt
 *   delete  POST  name, id
 *   zip     GET   name                                → alle Poster als ZIP (PNG)
 */
declare(strict_types=1);

const MAX_POSTERS = 50;
const MAX_BYTES = 12 * 1024 * 1024;          // alle Dateien eines Posters zusammen
const NAME_BASE_RE = '/^[a-z0-9]{4,8}$/';
const NAME_RE = '/^[a-z0-9]{4,8}-[0-9]{4}$/';
const ID_RE = '/^[A-Za-z0-9-]{8,64}$/';
const META_KEYS = ['id', 'name', 'createdAt', 'updatedAt', 'widthM', 'heightM', 'pxW', 'pxH', 'wall', 'rect'];

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');

function out(array $data, int $code = 200): never {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}
function fail(string $msg, int $code = 400): never { out(['error' => $msg], $code); }

/** Datenordner: bevorzugt außerhalb des Webroots (ein Verzeichnis über httpdocs), sonst api/data (per .htaccess gesperrt). */
function dataDir(): string {
    static $dir = null;
    if ($dir !== null) return $dir;
    $env = getenv('ARTIZZZT_DATA');
    $candidates = array_filter([$env ?: null, dirname(__DIR__, 2) . '/artizzzt-data', __DIR__ . '/data']);
    foreach ($candidates as $c) {
        if ((is_dir($c) || @mkdir($c, 0750, true)) && is_writable($c)) return $dir = $c;
    }
    fail('Kein beschreibbarer Datenordner (ARTIZZZT_DATA setzen oder api/data beschreibbar machen).', 500);
}

/** Einfache Mengenbegrenzung je IP und Art (Dateien im Temp-Ordner). */
function limit(string $kind, int $max, int $perSeconds): void {
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'x';
    $file = sys_get_temp_dir() . '/artizzzt-rate-' . $kind . '-' . substr(hash('sha256', $ip), 0, 16);
    $now = time();
    $hits = [];
    if (is_file($file)) foreach (explode(',', (string)@file_get_contents($file)) as $t) if ($t !== '' && (int)$t > $now - $perSeconds) $hits[] = (int)$t;
    if (count($hits) >= $max) fail('Zu viele Anfragen, bitte später wieder versuchen.', 429);
    $hits[] = $now;
    @file_put_contents($file, implode(',', $hits), LOCK_EX);
}

function galleryDir(string $name): string {
    $name = strtolower($name);
    if (!preg_match(NAME_RE, $name)) fail('Ungültiger Name (4–8 Zeichen, a–z und 0–9, dann - und vier Ziffern).');
    return dataDir() . '/' . $name;
}
function existingGallery(string $name): string {
    $d = galleryDir($name);
    if (!is_dir($d)) fail('Diese Galerie gibt es nicht.', 404);
    return $d;
}
function posterId(): string {
    $id = (string)($_REQUEST['id'] ?? '');
    if (!preg_match(ID_RE, $id)) fail('Ungültige Poster-Id.');
    return $id;
}
function readMeta(string $dir): ?array {
    $m = json_decode((string)@file_get_contents($dir . '/meta.json'), true);
    return is_array($m) ? $m : null;
}
/** Alle Poster einer Galerie, neueste zuerst. */
function posters(string $gdir): array {
    $list = [];
    foreach (glob($gdir . '/*', GLOB_ONLYDIR) ?: [] as $pdir) {
        $m = readMeta($pdir);
        if (!$m) continue;
        $m['hasSketch'] = is_file($pdir . '/sketch.png');
        $m['bytes'] = array_sum(array_map('filesize', glob($pdir . '/*.png') ?: []));
        $m['hasFinal'] = is_file($pdir . '/final.png');
        $list[] = $m;
    }
    usort($list, fn($a, $b) => ($b['updatedAt'] ?? 0) <=> ($a['updatedAt'] ?? 0));
    return $list;
}
function rrmdir(string $dir): void {
    foreach (glob($dir . '/*') ?: [] as $f) is_dir($f) ? rrmdir($f) : @unlink($f);
    @rmdir($dir);
}
function isPng(string $path): bool { $h = @file_get_contents($path, false, null, 0, 8); return $h === "\x89PNG\r\n\x1a\n"; }
/** Fertiges Poster: das transparente Canvas auf die Papierfarbe (#f4f1ea) gelegt, wie der Download der lokalen Galerie. */
function composeFinal(string $png, string $target): void {
    if (function_exists('imagecreatefrompng')) {
        $src = @imagecreatefrompng($png);
        if ($src) {
            $w = imagesx($src); $h = imagesy($src);
            $dst = imagecreatetruecolor($w, $h);
            imagefill($dst, 0, 0, imagecolorallocate($dst, 0xf4, 0xf1, 0xea));
            imagealphablending($dst, true);
            imagecopy($dst, $src, 0, 0, 0, 0, $w, $h);
            imagepng($dst, $target . '.tmp', 6);
            imagedestroy($src); imagedestroy($dst);
            if (is_file($target . '.tmp')) { @rename($target . '.tmp', $target); return; }
        }
    }
    @copy($png, $target);                                                       // ohne GD: transparentes PNG
}
function safeFilename(string $s): string { $s = preg_replace('/[^\w.\-]+/u', '_', $s) ?: 'poster'; return substr($s, 0, 60); }

$a = (string)($_GET['a'] ?? '');
$post = $_SERVER['REQUEST_METHOD'] === 'POST';

switch ($a) {
    case 'claim': {
        if (!$post) fail('POST nötig.', 405);
        limit('claim', 10, 3600);
        $base = strtolower(trim((string)($_POST['base'] ?? '')));
        if (!preg_match(NAME_BASE_RE, $base)) fail('Der Name braucht 4–8 Zeichen (a–z, 0–9).');
        for ($i = 0; $i < 60; $i++) {
            $name = $base . '-' . str_pad((string)random_int(0, 9999), 4, '0', STR_PAD_LEFT);
            $d = dataDir() . '/' . $name;
            if (!is_dir($d) && @mkdir($d, 0750, true)) out(['name' => $name, 'max' => MAX_POSTERS]);
        }
        fail('Zu viele Namen mit diesem Anfang, bitte einen anderen wählen.', 409);
    }

    case 'exists': {
        limit('read', 600, 3600);
        $d = galleryDir((string)($_GET['name'] ?? ''));
        out(['exists' => is_dir($d), 'count' => is_dir($d) ? count(posters($d)) : 0, 'max' => MAX_POSTERS]);
    }

    case 'list': {
        limit('read', 600, 3600);
        $d = existingGallery((string)($_GET['name'] ?? ''));
        $p = posters($d);
        out(['name' => strtolower((string)$_GET['name']), 'posters' => $p, 'count' => count($p), 'max' => MAX_POSTERS]);
    }

    case 'get': {
        limit('read', 600, 3600);
        $d = existingGallery((string)($_GET['name'] ?? '')) . '/' . posterId();
        if (!is_dir($d)) fail('Dieses Poster gibt es nicht.', 404);
        $file = (string)($_GET['file'] ?? 'png');
        if ($file === 'meta') { $m = readMeta($d); $m ? out($m) : fail('Poster ohne Daten.', 404); }
        $map = ['png' => 'poster.png', 'final' => 'final.png', 'thumb' => 'thumb.png', 'sketch' => 'sketch.png'];
        if (!isset($map[$file]) || !is_file($d . '/' . $map[$file])) fail('Datei nicht gefunden.', 404);
        $path = $d . '/' . $map[$file];
        $etag = '"' . substr(md5_file($path), 0, 16) . '"';
        header('ETag: ' . $etag);
        header('Cache-Control: private, max-age=0, must-revalidate');
        if (($_SERVER['HTTP_IF_NONE_MATCH'] ?? '') === $etag) { http_response_code(304); exit; }
        header('Content-Type: image/png');
        header('Content-Length: ' . filesize($path));
        if (isset($_GET['download'])) {
            $m = readMeta($d);
            header('Content-Disposition: attachment; filename="' . safeFilename((string)($m['name'] ?? 'poster')) . ($file === 'sketch' ? '-skizze' : '') . '.png"');
        }
        readfile($path);
        exit;
    }

    case 'put': {
        if (!$post) fail('POST nötig.', 405);
        limit('write', 200, 3600);
        $gdir = existingGallery((string)($_POST['name'] ?? ''));
        $id = posterId();
        $meta = json_decode((string)($_POST['meta'] ?? ''), true);
        if (!is_array($meta) || strlen((string)$_POST['meta']) > 65536) fail('Poster-Daten fehlen oder sind zu groß.');
        $clean = [];
        foreach (META_KEYS as $k) if (array_key_exists($k, $meta)) $clean[$k] = $meta[$k];
        $clean['id'] = $id;
        $clean['name'] = mb_substr((string)($clean['name'] ?? 'Poster'), 0, 80);
        $clean['updatedAt'] = (int)($clean['updatedAt'] ?? round(microtime(true) * 1000));
        $clean['createdAt'] = (int)($clean['createdAt'] ?? $clean['updatedAt']);
        $files = [];
        $total = 0;
        foreach (['png' => 'poster.png', 'thumb' => 'thumb.png', 'sketch' => 'sketch.png'] as $field => $target) {
            if (empty($_FILES[$field]) || $_FILES[$field]['error'] === UPLOAD_ERR_NO_FILE) { if ($field !== 'sketch') fail("Datei „$field“ fehlt."); continue; }
            $f = $_FILES[$field];
            if ($f['error'] === UPLOAD_ERR_INI_SIZE || $f['error'] === UPLOAD_ERR_FORM_SIZE) fail('Poster ist zu groß (höchstens 12 MB).', 413);
            if ($f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) fail("Upload von „$field“ fehlgeschlagen.");
            if (!isPng($f['tmp_name'])) fail("„$field“ ist kein PNG.", 415);
            $total += (int)$f['size'];
            $files[$target] = $f['tmp_name'];
        }
        if ($total > MAX_BYTES) fail('Poster ist zu groß (höchstens 12 MB).', 413);
        $pdir = $gdir . '/' . $id;
        $isNew = !is_dir($pdir);
        if ($isNew) {                                                       // 50er-Grenze: das älteste Poster wird automatisch gelöscht
            $all = posters($gdir);
            while (count($all) >= MAX_POSTERS) { $old = array_pop($all); rrmdir($gdir . '/' . $old['id']); }
            if (!@mkdir($pdir, 0750, true)) fail('Speichern nicht möglich.', 500);
        }
        foreach ($files as $target => $tmp) { if (!@move_uploaded_file($tmp, $pdir . '/' . $target . '.tmp') || !@rename($pdir . '/' . $target . '.tmp', $pdir . '/' . $target)) fail('Speichern nicht möglich.', 500); }
        if (empty($files['sketch.png']) && empty($_POST['keepSketch'])) @unlink($pdir . '/sketch.png');   // Skizze nur behalten, wenn mitgeschickt oder ausdrücklich gewünscht
        composeFinal($pdir . '/poster.png', $pdir . '/final.png');
        file_put_contents($pdir . '/meta.json', json_encode($clean, JSON_UNESCAPED_SLASHES), LOCK_EX);
        out(['ok' => true, 'id' => $id, 'new' => $isNew, 'count' => count(posters($gdir)), 'max' => MAX_POSTERS]);
    }

    case 'delete': {
        if (!$post) fail('POST nötig.', 405);
        limit('write', 200, 3600);
        $pdir = existingGallery((string)($_POST['name'] ?? '')) . '/' . posterId();
        if (!is_dir($pdir)) fail('Dieses Poster gibt es nicht.', 404);
        rrmdir($pdir);
        out(['ok' => true]);
    }

    case 'zip': {
        limit('read', 600, 3600);
        $name = strtolower((string)($_GET['name'] ?? ''));
        $d = existingGallery($name);
        if (!class_exists('ZipArchive')) fail('ZIP ist auf diesem Server nicht verfügbar.', 501);
        $list = posters($d);
        if (!$list) fail('Die Galerie ist leer.', 404);
        $tmp = tempnam(sys_get_temp_dir(), 'artizzzt-zip');
        $zip = new ZipArchive();
        if ($zip->open($tmp, ZipArchive::OVERWRITE) !== true) fail('ZIP konnte nicht erstellt werden.', 500);
        $used = [];
        foreach ($list as $m) {
            $png = $d . '/' . $m['id'] . '/final.png';
            if (!is_file($png)) $png = $d . '/' . $m['id'] . '/poster.png';
            if (!is_file($png)) continue;
            $base = safeFilename((string)($m['name'] ?? $m['id']));
            $fn = $base . '.png'; for ($i = 2; isset($used[$fn]); $i++) $fn = $base . '-' . $i . '.png';
            $used[$fn] = true;
            $zip->addFile($png, $fn);
        }
        $zip->close();
        header('Content-Type: application/zip');
        header('Content-Length: ' . filesize($tmp));
        header('Content-Disposition: attachment; filename="' . $name . '.zip"');
        readfile($tmp);
        @unlink($tmp);
        exit;
    }

    default:
        fail('Unbekannte Anfrage.', 404);
}
