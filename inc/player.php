<?php
/**
 * Гравці: роль «player», вхід, реєстрація, відновлення пароля, Google, обличчя та статистика.
 * Роль «player» спільна для всіх ігор: інші ігри можуть перевіряти in_array( 'player', $user->roles ).
 */
if ( ! defined( 'ABSPATH' ) ) exit;

/* ------------------------------------------------------------------ */
/*  Роль                                                              */
/* ------------------------------------------------------------------ */
function draw_run_ensure_role() {
    if ( ! get_role( 'player' ) ) add_role( 'player', 'Гравець', array( 'read' => true ) );
}
add_action( 'init', 'draw_run_ensure_role' );

/** Допоміжна функція для інших ігор/плагінів. */
function draw_run_is_player( $user_id = 0 ) {
    $user = $user_id ? get_userdata( (int) $user_id ) : wp_get_current_user();
    return $user && in_array( 'player', (array) $user->roles, true );
}

/* ------------------------------------------------------------------ */
/*  Реєстрація AJAX-дій                                               */
/* ------------------------------------------------------------------ */
foreach ( array( 'me', 'login', 'register', 'lost', 'google', 'logout', 'save_face', 'delete_face', 'save_score' ) as $draw_run_a ) {
    add_action( 'wp_ajax_draw_run_' . $draw_run_a, 'draw_run_ajax_' . $draw_run_a );
    add_action( 'wp_ajax_nopriv_draw_run_' . $draw_run_a, 'draw_run_ajax_' . $draw_run_a );
}
unset( $draw_run_a );

/* ------------------------------------------------------------------ */
/*  Хелпери                                                           */
/* ------------------------------------------------------------------ */
function draw_run_err( $message, $code = 'error', $status = 400 ) {
    wp_send_json_error( array( 'message' => $message, 'code' => $code ), $status );
}

function draw_run_ip() {
    return isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : '0';
}

/** Простий ліміт спроб на IP (захист від підбору паролів і спаму). */
function draw_run_rate( $bucket, $max, $ttl ) {
    $key = 'draw_run_rl_' . $bucket . '_' . md5( draw_run_ip() );
    $n   = (int) get_transient( $key );
    if ( $n >= $max ) draw_run_err( 'Забагато спроб. Спробуй трохи пізніше.', 'rate', 429 );
    set_transient( $key, $n + 1, $ttl );
}

function draw_run_post( $key ) {
    return isset( $_POST[ $key ] ) ? wp_unslash( $_POST[ $key ] ) : '';
}

function draw_run_require_user() {
    if ( ! is_user_logged_in() ) draw_run_err( 'Потрібно увійти в акаунт.', 'auth', 401 );
    $user  = wp_get_current_user();
    $nonce = sanitize_text_field( draw_run_post( 'nonce' ) );
    if ( ! wp_verify_nonce( $nonce, 'draw_run_user_' . $user->ID ) ) draw_run_err( 'Сесія застаріла. Онови сторінку.', 'nonce', 403 );
    return $user;
}

function draw_run_google_id() {
    return trim( (string) get_option( 'draw_run_google_client_id', '' ) );
}

/* ------------------------------------------------------------------ */
/*  Обличчя (файл у uploads/draw-run-faces, віддається лише власнику)  */
/* ------------------------------------------------------------------ */
function draw_run_face_dir() {
    $up  = wp_upload_dir();
    $dir = trailingslashit( $up['basedir'] ) . 'draw-run-faces';
    if ( ! is_dir( $dir ) ) {
        wp_mkdir_p( $dir );
        @file_put_contents( $dir . '/index.php', "<?php\n// Silence is golden.\n" );
        @file_put_contents( $dir . '/.htaccess', "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\n" );
    }
    return $dir;
}

function draw_run_face_path( $uid ) {
    $f = get_user_meta( $uid, 'draw_run_face_file', true );
    if ( ! $f || ! preg_match( '/^[a-f0-9\-]{10,70}\.png$/', $f ) ) return '';
    $p = draw_run_face_dir() . '/' . $f;
    return is_file( $p ) ? $p : '';
}

function draw_run_face_data( $uid ) {
    $p = draw_run_face_path( $uid );
    if ( ! $p ) return '';
    $bin = file_get_contents( $p );
    return $bin ? 'data:image/png;base64,' . base64_encode( $bin ) : '';
}

function draw_run_delete_face_file( $uid ) {
    $p = draw_run_face_path( $uid );
    if ( $p ) @unlink( $p );
    delete_user_meta( $uid, 'draw_run_face_file' );
}

/* ------------------------------------------------------------------ */
/*  Статистика та профіль                                             */
/* ------------------------------------------------------------------ */
function draw_run_stats( $uid ) {
    $s = get_user_meta( $uid, 'draw_run_stats', true );
    if ( ! is_array( $s ) ) $s = array();
    return wp_parse_args( $s, array( 'games' => 0, 'best' => 0, 'total' => 0, 'stars' => 0, 'seconds' => 0, 'last' => 0, 'recent' => array() ) );
}

function draw_run_user_payload( $user ) {
    $outfit = get_user_meta( $user->ID, 'draw_run_outfit', true );
    return array(
        'id'     => (int) $user->ID,
        'name'   => $user->display_name ? $user->display_name : $user->user_login,
        'email'  => $user->user_email,
        'since'  => mysql2date( 'd.m.Y', $user->user_registered ),
        'nonce'  => wp_create_nonce( 'draw_run_user_' . $user->ID ),
        'face'   => draw_run_face_data( $user->ID ),
        'outfit' => '' === $outfit ? -1 : (int) $outfit,
        'stats'  => draw_run_stats( $user->ID ),
    );
}

/* ------------------------------------------------------------------ */
/*  AJAX                                                              */
/* ------------------------------------------------------------------ */
function draw_run_ajax_me() {
    $data = array(
        'version'   => DRAW_RUN_VERSION,
        'ad'        => function_exists( 'draw_run_pick_ad' ) ? draw_run_pick_ad() : null,
        'google'    => draw_run_google_id(),
        'reg'       => (bool) get_option( 'draw_run_allow_reg', 1 ),
        'logged_in' => false,
    );
    if ( is_user_logged_in() ) {
        $data['logged_in'] = true;
        $data['user']      = draw_run_user_payload( wp_get_current_user() );
    }
    wp_send_json_success( $data );
}

function draw_run_ajax_login() {
    draw_run_rate( 'login', 12, 15 * MINUTE_IN_SECONDS );
    $login = trim( sanitize_text_field( draw_run_post( 'log' ) ) );
    $pass  = (string) draw_run_post( 'pwd' );
    if ( '' === $login || '' === $pass ) draw_run_err( 'Введи логін (або e-mail) і пароль.' );
    if ( is_email( $login ) ) {
        $u = get_user_by( 'email', $login );
        if ( $u ) $login = $u->user_login;
    }
    $user = wp_signon( array( 'user_login' => $login, 'user_password' => $pass, 'remember' => true ), is_ssl() );
    if ( is_wp_error( $user ) ) draw_run_err( 'Невірний логін або пароль.', 'login', 401 );
    wp_send_json_success( array( 'ok' => 1 ) );
}

function draw_run_ajax_register() {
    if ( ! get_option( 'draw_run_allow_reg', 1 ) ) draw_run_err( 'Реєстрацію вимкнено адміністратором сайту.' );
    draw_run_rate( 'reg', 6, HOUR_IN_SECONDS );
    if ( '' !== (string) draw_run_post( 'website' ) ) draw_run_err( 'Помилка форми.' );   // «медова пастка» для ботів

    $name  = trim( sanitize_text_field( draw_run_post( 'name' ) ) );
    $email = sanitize_email( draw_run_post( 'email' ) );
    $pass  = (string) draw_run_post( 'pwd' );
    if ( function_exists( 'mb_strlen' ) ? mb_strlen( $name ) < 2 : strlen( $name ) < 2 ) draw_run_err( 'Введи ім’я гравця (мінімум 2 літери).' );
    if ( ! is_email( $email ) ) draw_run_err( 'Введи правильний e-mail.' );
    if ( strlen( $pass ) < 8 ) draw_run_err( 'Пароль має бути не коротший за 8 символів.' );
    if ( '1' !== (string) draw_run_post( 'agree' ) ) draw_run_err( 'Потрібна згода на обробку даних.' );
    if ( email_exists( $email ) ) draw_run_err( 'Такий e-mail уже зареєстрований. Спробуй увійти або натисни «Забули пароль?».', 'exists' );

    $base = sanitize_user( (string) strstr( $email, '@', true ), true );
    if ( strlen( $base ) < 3 ) $base = 'player';
    $login = $base;
    for ( $i = 0; username_exists( $login ) && $i < 25; $i++ ) $login = $base . wp_rand( 10, 99999 );

    $uid = wp_insert_user( array(
        'user_login'   => $login,
        'user_pass'    => $pass,
        'user_email'   => $email,
        'display_name' => $name,
        'nickname'     => $name,
        'first_name'   => $name,
        'role'         => 'player',
    ) );
    if ( is_wp_error( $uid ) ) draw_run_err( 'Не вдалося створити акаунт. Спробуй інші дані.' );

    update_user_meta( $uid, 'show_admin_bar_front', 'false' );
    update_user_meta( $uid, 'draw_run_registered', time() );
    do_action( 'draw_run_player_registered', $uid );
    wp_new_user_notification( $uid, null, 'admin' );
    wp_set_current_user( $uid );
    wp_set_auth_cookie( $uid, true, is_ssl() );
    wp_send_json_success( array( 'ok' => 1 ) );
}

/** «Забули пароль»: стандартний лист WordPress із посиланням на зміну пароля. */
function draw_run_ajax_lost() {
    draw_run_rate( 'lost', 5, HOUR_IN_SECONDS );
    $login = trim( sanitize_text_field( draw_run_post( 'user_login' ) ) );
    if ( '' === $login ) draw_run_err( 'Введи e-mail або логін.' );
    if ( ! function_exists( 'retrieve_password' ) ) draw_run_err( 'Відновлення пароля недоступне на цьому сайті.' );
    $_POST['user_login'] = $login;
    retrieve_password( $login );   // результат навмисно не показуємо — щоб не підказувати, які e-mail зареєстровані
    wp_send_json_success( array( 'message' => 'Якщо такий акаунт існує, ми надіслали лист із посиланням для нового пароля. Перевір пошту (і папку «Спам»).' ) );
}

function draw_run_ajax_google() {
    $cid = draw_run_google_id();
    if ( '' === $cid ) draw_run_err( 'Вхід через Google не налаштований.' );
    draw_run_rate( 'google', 20, 15 * MINUTE_IN_SECONDS );
    $tok = sanitize_text_field( draw_run_post( 'credential' ) );
    if ( strlen( $tok ) < 50 || strlen( $tok ) > 4096 ) draw_run_err( 'Помилка входу через Google.' );

    $res = wp_remote_get( 'https://oauth2.googleapis.com/tokeninfo?id_token=' . rawurlencode( $tok ), array( 'timeout' => 12 ) );
    if ( is_wp_error( $res ) || 200 !== (int) wp_remote_retrieve_response_code( $res ) ) draw_run_err( 'Google не підтвердив вхід. Спробуй ще раз.' );
    $d = json_decode( wp_remote_retrieve_body( $res ), true );
    if ( ! is_array( $d ) ) draw_run_err( 'Google не підтвердив вхід.' );

    $ok = isset( $d['aud'], $d['email'], $d['exp'] )
        && hash_equals( $cid, (string) $d['aud'] )
        && in_array( isset( $d['iss'] ) ? $d['iss'] : '', array( 'accounts.google.com', 'https://accounts.google.com' ), true )
        && (int) $d['exp'] > time()
        && in_array( isset( $d['email_verified'] ) ? $d['email_verified'] : '', array( true, 'true', 1, '1' ), true )
        && is_email( $d['email'] );
    if ( ! $ok ) draw_run_err( 'Google не підтвердив вхід.' );

    $email = sanitize_email( $d['email'] );
    $user  = get_user_by( 'email', $email );
    if ( $user ) {
        if ( user_can( $user, 'manage_options' ) ) draw_run_err( 'Для адміністратора використовуй звичайний вхід за паролем.' );
        if ( ! in_array( 'player', (array) $user->roles, true ) ) $user->add_role( 'player' );
    } else {
        if ( ! get_option( 'draw_run_allow_reg', 1 ) ) draw_run_err( 'Реєстрацію вимкнено адміністратором сайту.' );
        $base = sanitize_user( (string) strstr( $email, '@', true ), true );
        if ( strlen( $base ) < 3 ) $base = 'player';
        $login = $base;
        for ( $i = 0; username_exists( $login ) && $i < 25; $i++ ) $login = $base . wp_rand( 10, 99999 );
        $name = isset( $d['given_name'] ) ? sanitize_text_field( $d['given_name'] ) : ( isset( $d['name'] ) ? sanitize_text_field( $d['name'] ) : $base );
        $uid  = wp_insert_user( array(
            'user_login' => $login, 'user_pass' => wp_generate_password( 32, true, true ), 'user_email' => $email,
            'display_name' => $name, 'nickname' => $name, 'first_name' => $name, 'role' => 'player',
        ) );
        if ( is_wp_error( $uid ) ) draw_run_err( 'Не вдалося створити акаунт.' );
        update_user_meta( $uid, 'show_admin_bar_front', 'false' );
        update_user_meta( $uid, 'draw_run_registered', time() );
        update_user_meta( $uid, 'draw_run_google_sub', isset( $d['sub'] ) ? sanitize_text_field( $d['sub'] ) : '' );
        do_action( 'draw_run_player_registered', $uid );
        $user = get_userdata( $uid );
    }
    wp_set_current_user( $user->ID );
    wp_set_auth_cookie( $user->ID, true, is_ssl() );
    wp_send_json_success( array( 'ok' => 1 ) );
}

function draw_run_ajax_logout() {
    draw_run_require_user();
    wp_logout();
    wp_send_json_success( array( 'ok' => 1 ) );
}

function draw_run_ajax_save_face() {
    $user = draw_run_require_user();
    draw_run_rate( 'face', 30, HOUR_IN_SECONDS );

    if ( isset( $_POST['outfit'] ) ) {
        $o = (int) $_POST['outfit'];
        if ( $o >= 0 && $o < 12 ) update_user_meta( $user->ID, 'draw_run_outfit', $o );
    }
    if ( ! empty( $_FILES['face']['tmp_name'] ) ) {
        $tmp = $_FILES['face']['tmp_name'];
        if ( ! is_uploaded_file( $tmp ) ) draw_run_err( 'Не вдалося прийняти файл.' );
        if ( (int) $_FILES['face']['size'] > 900 * 1024 ) draw_run_err( 'Фото завелике.' );
        $info = @getimagesize( $tmp );
        if ( ! $info || 'image/png' !== $info['mime'] || $info[0] > 1200 || $info[1] > 1200 ) draw_run_err( 'Потрібна PNG-картинка до 1200 px.' );

        $png = '';
        $ed  = wp_get_image_editor( $tmp );   // перекодовуємо: прибираємо будь-які сторонні дані з файлу
        if ( ! is_wp_error( $ed ) ) {
            $ed->resize( 400, 400, false );
            $out   = wp_tempnam( 'drface' );
            $saved = $ed->save( $out . '.png', 'image/png' );
            if ( ! is_wp_error( $saved ) && ! empty( $saved['path'] ) && is_file( $saved['path'] ) ) {
                $png = (string) file_get_contents( $saved['path'] );
                @unlink( $saved['path'] );
            }
            @unlink( $out );
        }
        if ( '' === $png ) $png = (string) file_get_contents( $tmp );
        if ( '' === $png || strlen( $png ) > 700 * 1024 ) draw_run_err( 'Не вдалося зберегти фото.' );

        draw_run_delete_face_file( $user->ID );
        $name = $user->ID . '-' . wp_generate_password( 24, false, false ) . '.png';
        $name = strtolower( $name );
        if ( false === file_put_contents( draw_run_face_dir() . '/' . $name, $png ) ) draw_run_err( 'Не вдалося записати фото на сервер.' );
        update_user_meta( $user->ID, 'draw_run_face_file', $name );
    }
    $o = get_user_meta( $user->ID, 'draw_run_outfit', true );
    wp_send_json_success( array( 'face' => draw_run_face_data( $user->ID ), 'outfit' => '' === $o ? -1 : (int) $o ) );
}

function draw_run_ajax_delete_face() {
    $user = draw_run_require_user();
    draw_run_delete_face_file( $user->ID );
    wp_send_json_success( array( 'ok' => 1 ) );
}

function draw_run_ajax_save_score() {
    $user    = draw_run_require_user();
    $score   = max( 0, min( 1000000, (int) draw_run_post( 'score' ) ) );
    $stars   = max( 0, min( 10000, (int) draw_run_post( 'stars' ) ) );
    $seconds = max( 0, min( 7200, (int) draw_run_post( 'seconds' ) ) );

    $s    = draw_run_stats( $user->ID );
    $last = (int) get_user_meta( $user->ID, 'draw_run_last_save', true );
    // Правдоподібність: рахунок росте приблизно 10–30 очок/сек + 50 за зірку.
    $plausible = $seconds >= 2 && ( time() - $last ) >= 2 && $score <= $seconds * 35 + $stars * 50 + 100;
    if ( $plausible ) {
        $s['games']++;
        $s['best']    = max( (int) $s['best'], $score );
        $s['total']   = (int) $s['total'] + $score;
        $s['stars']   = (int) $s['stars'] + $stars;
        $s['seconds'] = (int) $s['seconds'] + $seconds;
        $s['last']    = time();
        array_unshift( $s['recent'], array( 's' => $score, 't' => time() ) );
        $s['recent'] = array_slice( $s['recent'], 0, 8 );
        update_user_meta( $user->ID, 'draw_run_stats', $s );
        update_user_meta( $user->ID, 'draw_run_last_save', time() );
    }
    wp_send_json_success( array( 'stats' => $s ) );
}

/* Видаляємо файл обличчя разом з акаунтом. */
add_action( 'delete_user', function ( $uid ) { draw_run_delete_face_file( (int) $uid ); } );
