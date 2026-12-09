<?php
/**
 * Реклама: рекламодавці й банери (адмінка), показ у вікні входу, облік переглядів/кліків,
 * автоматичні звіти на e-mail рекламодавця.
 */
if ( ! defined( 'ABSPATH' ) ) exit;

/* ------------------------------------------------------------------ */
/*  Таблиці                                                           */
/* ------------------------------------------------------------------ */
function draw_run_install_db() {
    global $wpdb;
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $c  = $wpdb->get_charset_collate();
    $a  = $wpdb->prefix . 'draw_run_ads';
    $st = $wpdb->prefix . 'draw_run_ad_stats';
    dbDelta( "CREATE TABLE $a (
        id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
        advertiser varchar(190) NOT NULL DEFAULT '',
        contacts text NULL,
        cost decimal(12,2) NOT NULL DEFAULT 0,
        start_date date NULL,
        end_date date NULL,
        banner_code longtext NULL,
        banner_image_id bigint(20) unsigned NOT NULL DEFAULT 0,
        banner_url text NULL,
        report_email varchar(190) NOT NULL DEFAULT '',
        report_freq varchar(10) NOT NULL DEFAULT 'weekly',
        active tinyint(1) NOT NULL DEFAULT 1,
        last_report date NULL,
        final_sent tinyint(1) NOT NULL DEFAULT 0,
        created datetime NULL,
        PRIMARY KEY  (id)
    ) $c;" );
    dbDelta( "CREATE TABLE $st (
        ad_id bigint(20) unsigned NOT NULL,
        day date NOT NULL,
        views int(10) unsigned NOT NULL DEFAULT 0,
        clicks int(10) unsigned NOT NULL DEFAULT 0,
        PRIMARY KEY  (ad_id,day)
    ) $c;" );
    update_option( 'draw_run_db_version', '2' );
}
add_action( 'plugins_loaded', function () {
    if ( get_option( 'draw_run_db_version' ) !== '2' ) draw_run_install_db();
} );

function draw_run_ads_table() { global $wpdb; return $wpdb->prefix . 'draw_run_ads'; }
function draw_run_stats_table() { global $wpdb; return $wpdb->prefix . 'draw_run_ad_stats'; }

function draw_run_game_name() { return 'Оживи свій малюнок'; }
function draw_run_game_url() {
    $u = get_option( 'draw_run_game_url' );
    return $u ? $u : home_url( '/' );
}

/* ------------------------------------------------------------------ */
/*  Вибір і облік банера                                              */
/* ------------------------------------------------------------------ */
function draw_run_ad_is_active_row( $ad ) {
    $today = current_time( 'Y-m-d' );
    return $ad && (int) $ad->active === 1
        && ( empty( $ad->start_date ) || $ad->start_date <= $today )
        && ( empty( $ad->end_date ) || $ad->end_date >= $today );
}

function draw_run_get_ad( $id ) {
    global $wpdb;
    $t = draw_run_ads_table();
    return $wpdb->get_row( $wpdb->prepare( "SELECT * FROM $t WHERE id = %d", (int) $id ) );
}

/** Випадковий активний банер для вікна входу. */
function draw_run_pick_ad() {
    global $wpdb;
    $t     = draw_run_ads_table();
    $today = current_time( 'Y-m-d' );
    $rows  = $wpdb->get_results( $wpdb->prepare(
        "SELECT * FROM $t WHERE active = 1 AND (start_date IS NULL OR start_date <= %s) AND (end_date IS NULL OR end_date >= %s)",
        $today, $today
    ) );
    if ( ! $rows ) return null;
    shuffle( $rows );
    foreach ( $rows as $row ) {
        $out = array( 'id' => (int) $row->id, 'title' => $row->advertiser );
        if ( '' !== trim( (string) $row->banner_code ) ) {
            $out['html'] = $row->banner_code;
            return $out;
        }
        $img = $row->banner_image_id ? wp_get_attachment_image_url( (int) $row->banner_image_id, 'large' ) : '';
        if ( $img ) {
            $out['img'] = $img;
            $out['go']  = '' !== trim( (string) $row->banner_url )
                ? add_query_arg( array( 'action' => 'draw_run_ad_go', 'id' => (int) $row->id ), admin_url( 'admin-ajax.php' ) )
                : '';
            return $out;
        }
    }
    return null;
}

function draw_run_count( $id, $col ) {
    global $wpdb;
    $s = draw_run_stats_table();
    $col = 'clicks' === $col ? 'clicks' : 'views';
    $wpdb->query( $wpdb->prepare(
        "INSERT INTO $s (ad_id, day, views, clicks) VALUES (%d, %s, %d, %d) ON DUPLICATE KEY UPDATE $col = $col + 1",
        $id, current_time( 'Y-m-d' ), 'views' === $col ? 1 : 0, 'clicks' === $col ? 1 : 0
    ) );
}

add_action( 'wp_ajax_draw_run_ad_view', 'draw_run_ajax_ad_view' );
add_action( 'wp_ajax_nopriv_draw_run_ad_view', 'draw_run_ajax_ad_view' );
function draw_run_ajax_ad_view() {
    $id = isset( $_POST['id'] ) ? (int) $_POST['id'] : 0;
    draw_run_rate( 'adview' . $id, 60, HOUR_IN_SECONDS );
    if ( $id && draw_run_ad_is_active_row( draw_run_get_ad( $id ) ) ) draw_run_count( $id, 'views' );
    wp_send_json_success( array( 'ok' => 1 ) );
}

/** Клік по банеру: рахуємо й перенаправляємо на посилання рекламодавця. */
add_action( 'wp_ajax_draw_run_ad_go', 'draw_run_ajax_ad_go' );
add_action( 'wp_ajax_nopriv_draw_run_ad_go', 'draw_run_ajax_ad_go' );
function draw_run_ajax_ad_go() {
    $id = isset( $_GET['id'] ) ? (int) $_GET['id'] : 0;
    $ad = $id ? draw_run_get_ad( $id ) : null;
    $to = $ad ? esc_url_raw( (string) $ad->banner_url, array( 'http', 'https' ) ) : '';
    if ( ! $to ) wp_die( 'Посилання недоступне.', '', array( 'response' => 404 ) );
    if ( draw_run_ad_is_active_row( $ad ) ) draw_run_count( $id, 'clicks' );
    wp_redirect( $to, 302, 'DrawRun' );   // phpcs:ignore WordPress.Security.SafeRedirect
    exit;
}

function draw_run_totals( $id, $from = '', $to = '' ) {
    global $wpdb;
    $s = draw_run_stats_table();
    $where = 'ad_id = %d'; $args = array( (int) $id );
    if ( $from ) { $where .= ' AND day >= %s'; $args[] = $from; }
    if ( $to )   { $where .= ' AND day <= %s'; $args[] = $to; }
    $r = $wpdb->get_row( $wpdb->prepare( "SELECT COALESCE(SUM(views),0) AS v, COALESCE(SUM(clicks),0) AS c FROM $s WHERE $where", $args ) );
    return array( (int) $r->v, (int) $r->c );
}

function draw_run_ctr( $v, $c ) { return $v > 0 ? number_format( $c / $v * 100, 2, ',', '' ) . '%' : '—'; }

/* ------------------------------------------------------------------ */
/*  Листи зі статистикою                                              */
/* ------------------------------------------------------------------ */
function draw_run_send_report( $ad, $final = false ) {
    global $wpdb;
    $to = sanitize_email( (string) $ad->report_email );
    if ( ! is_email( $to ) ) return false;

    $today = current_time( 'Y-m-d' );
    list( $v, $c ) = draw_run_totals( $ad->id );
    $from_p = $ad->last_report ? gmdate( 'Y-m-d', strtotime( $ad->last_report . ' +1 day' ) ) : ( $ad->start_date ? $ad->start_date : '' );
    list( $pv, $pc ) = draw_run_totals( $ad->id, $from_p, $final && $ad->end_date ? $ad->end_date : $today );
    $s    = draw_run_stats_table();
    $days = $wpdb->get_results( $wpdb->prepare( "SELECT day, views, clicks FROM $s WHERE ad_id = %d ORDER BY day DESC LIMIT 14", $ad->id ) );

    $name = draw_run_game_name();
    $url  = draw_run_game_url();
    $th   = 'style="text-align:left;padding:6px 10px;border-bottom:1px solid #ddd;background:#f4f6fb"';
    $td   = 'style="padding:6px 10px;border-bottom:1px solid #eee"';

    $html  = '<div style="font-family:Arial,Helvetica,sans-serif;color:#1b2436;max-width:620px">';
    $html .= '<h2 style="margin:0 0 10px">' . ( $final ? 'Підсумковий звіт по рекламі' : 'Звіт по рекламі' ) . '</h2>';
    $html .= '<p style="font-size:15px"><b>Гра:</b> ' . esc_html( $name ) . '<br><b>Посилання:</b> <a href="' . esc_url( $url ) . '">' . esc_html( $url ) . '</a></p>';
    $html .= '<p><b>Рекламодавець:</b> ' . esc_html( $ad->advertiser ) . '<br><b>Період кампанії:</b> '
        . esc_html( $ad->start_date ? $ad->start_date : '—' ) . ' — ' . esc_html( $ad->end_date ? $ad->end_date : '—' ) . '</p>';
    $html .= '<table style="border-collapse:collapse;width:100%;font-size:14px"><tr><th ' . $th . '></th><th ' . $th . '>Перегляди</th><th ' . $th . '>Кліки</th><th ' . $th . '>CTR</th></tr>';
    $html .= '<tr><td ' . $td . '><b>За весь час</b></td><td ' . $td . '>' . $v . '</td><td ' . $td . '>' . $c . '</td><td ' . $td . '>' . esc_html( draw_run_ctr( $v, $c ) ) . '</td></tr>';
    $html .= '<tr><td ' . $td . '>З ' . esc_html( $from_p ? $from_p : 'початку' ) . '</td><td ' . $td . '>' . $pv . '</td><td ' . $td . '>' . $pc . '</td><td ' . $td . '>' . esc_html( draw_run_ctr( $pv, $pc ) ) . '</td></tr></table>';
    if ( $days ) {
        $html .= '<h3 style="margin:16px 0 6px">Останні дні</h3><table style="border-collapse:collapse;width:100%;font-size:13px"><tr><th ' . $th . '>Дата</th><th ' . $th . '>Перегляди</th><th ' . $th . '>Кліки</th></tr>';
        foreach ( $days as $d ) $html .= '<tr><td ' . $td . '>' . esc_html( $d->day ) . '</td><td ' . $td . '>' . (int) $d->views . '</td><td ' . $td . '>' . (int) $d->clicks . '</td></tr>';
        $html .= '</table>';
    }
    if ( '' !== trim( (string) $ad->banner_code ) ) {
        $html .= '<p style="font-size:12px;color:#667">Примітка: кліки по банерах-кодах (HTML/JS) рахує система самого банера, тут їх немає.</p>';
    }
    $html .= '<p style="font-size:12px;color:#889;margin-top:18px">Це автоматичний лист. Відповідати на нього не потрібно.</p></div>';

    $subject = ( $final ? 'Підсумковий звіт' : 'Звіт' ) . ' по рекламі «' . $name . '»: ' . $ad->advertiser;
    $ok = wp_mail( $to, $subject, $html, array( 'Content-Type: text/html; charset=UTF-8' ) );
    if ( $ok ) {
        $data = array( 'last_report' => $today );
        if ( $final ) $data['final_sent'] = 1;
        $wpdb->update( draw_run_ads_table(), $data, array( 'id' => (int) $ad->id ) );
    }
    return $ok;
}

function draw_run_schedule_reports() {
    if ( ! wp_next_scheduled( 'draw_run_cron_report' ) ) wp_schedule_event( time() + 600, 'daily', 'draw_run_cron_report' );
}
add_action( 'init', 'draw_run_schedule_reports' );
add_action( 'draw_run_cron_report', 'draw_run_process_reports' );

function draw_run_process_reports() {
    global $wpdb;
    $t     = draw_run_ads_table();
    $today = current_time( 'Y-m-d' );
    $ads   = $wpdb->get_results( "SELECT * FROM $t WHERE report_email <> ''" );
    foreach ( (array) $ads as $ad ) {
        if ( $ad->start_date && $ad->start_date > $today ) continue;
        if ( $ad->end_date && $ad->end_date < $today ) {
            if ( ! (int) $ad->final_sent ) draw_run_send_report( $ad, true );
            continue;
        }
        if ( ! (int) $ad->active || 'final' === $ad->report_freq ) continue;
        $due = false;
        if ( 'daily' === $ad->report_freq ) $due = ( $ad->last_report !== $today );
        else $due = ! $ad->last_report || ( strtotime( $today ) - strtotime( $ad->last_report ) ) >= 7 * DAY_IN_SECONDS;
        if ( $due ) draw_run_send_report( $ad, false );
    }
}

/* ------------------------------------------------------------------ */
/*  Адмінка: Draw & Run → Реклама                                     */
/* ------------------------------------------------------------------ */
add_action( 'admin_menu', function () {
    add_menu_page( 'Draw & Run — Реклама', 'Draw & Run', 'manage_options', 'draw-run-ads', 'draw_run_ads_page', 'dashicons-games', 58 );
    add_submenu_page( 'draw-run-ads', 'Реклама', 'Реклама', 'manage_options', 'draw-run-ads', 'draw_run_ads_page' );
    add_submenu_page( 'draw-run-ads', 'Налаштування', 'Налаштування', 'manage_options', 'draw-run', 'draw_run_settings_page' );
} );
add_action( 'admin_enqueue_scripts', function ( $hook ) {
    if ( false !== strpos( (string) $hook, 'draw-run-ads' ) ) wp_enqueue_media();
} );

function draw_run_ads_url( $args = array() ) {
    return add_query_arg( array_merge( array( 'page' => 'draw-run-ads' ), $args ), admin_url( 'admin.php' ) );
}

function draw_run_ad_status( $ad ) {
    $today = current_time( 'Y-m-d' );
    if ( ! (int) $ad->active ) return array( 'Вимкнено', '#777' );
    if ( $ad->start_date && $ad->start_date > $today ) return array( 'Очікує', '#b8860b' );
    if ( $ad->end_date && $ad->end_date < $today ) return array( 'Завершено', '#b32d2e' );
    return array( 'Активний', '#1a7f37' );
}

function draw_run_ads_page() {
    if ( ! current_user_can( 'manage_options' ) ) return;
    $do = isset( $_GET['do'] ) ? sanitize_key( $_GET['do'] ) : '';
    echo '<div class="wrap">';
    $msgs = array(
        'saved' => array( 'updated', 'Збережено.' ), 'deleted' => array( 'updated', 'Рекламодавця видалено.' ),
        'sent' => array( 'updated', 'Звіт надіслано на e-mail рекламодавця.' ), 'senderr' => array( 'error', 'Не вдалося надіслати лист. Перевірте e-mail і налаштування пошти сайту.' ),
        'need_name' => array( 'error', 'Вкажіть назву рекламодавця.' ), 'bad_email' => array( 'error', 'E-mail для звітів вказано неправильно.' ),
        'bad_dates' => array( 'error', 'Дата закінчення раніше за дату початку.' ),
    );
    if ( isset( $_GET['msg'], $msgs[ $_GET['msg'] ] ) ) {
        $m = $msgs[ $_GET['msg'] ];
        echo '<div class="notice notice-' . ( 'error' === $m[0] ? 'error' : 'success' ) . ' is-dismissible"><p>' . esc_html( $m[1] ) . '</p></div>';
    }
    if ( 'new' === $do || 'edit' === $do ) draw_run_ad_form( 'edit' === $do && isset( $_GET['id'] ) ? (int) $_GET['id'] : 0 );
    else draw_run_ads_list();
    echo '</div>';
}

function draw_run_ads_list() {
    global $wpdb;
    $a = draw_run_ads_table(); $s = draw_run_stats_table();
    $rows = $wpdb->get_results( "SELECT a.*, COALESCE(SUM(s.views),0) AS v, COALESCE(SUM(s.clicks),0) AS c FROM $a a LEFT JOIN $s s ON s.ad_id = a.id GROUP BY a.id ORDER BY a.id DESC" );
    echo '<h1 class="wp-heading-inline">Реклама — Оживи свій малюнок</h1> <a href="' . esc_url( draw_run_ads_url( array( 'do' => 'new' ) ) ) . '" class="page-title-action">+ Додати рекламодавця</a><hr class="wp-header-end">';
    echo '<p>Банер показується зверху у великому вікні входу гри. Зображення-банер рахує перегляди й кліки; банер-код (HTML/JS) — лише перегляди.</p>';
    echo '<table class="wp-list-table widefat striped"><thead><tr><th>ID</th><th>Рекламодавець</th><th>Контакти</th><th>Вартість</th><th>Період</th><th>Статус</th><th>Перегляди</th><th>Кліки</th><th>CTR</th><th>Звіти на e-mail</th><th></th></tr></thead><tbody>';
    if ( ! $rows ) echo '<tr><td colspan="11">Поки що немає рекламодавців. Натисніть «Додати рекламодавця».</td></tr>';
    foreach ( (array) $rows as $r ) {
        $st = draw_run_ad_status( $r );
        $del = wp_nonce_url( admin_url( 'admin-post.php?action=draw_run_delete_ad&id=' . (int) $r->id ), 'draw_run_delete_ad_' . (int) $r->id );
        $snd = wp_nonce_url( admin_url( 'admin-post.php?action=draw_run_send_now&id=' . (int) $r->id ), 'draw_run_send_now_' . (int) $r->id );
        echo '<tr><td>' . (int) $r->id . '</td><td><strong><a href="' . esc_url( draw_run_ads_url( array( 'do' => 'edit', 'id' => (int) $r->id ) ) ) . '">' . esc_html( $r->advertiser ) . '</a></strong></td>'
            . '<td>' . nl2br( esc_html( (string) $r->contacts ) ) . '</td><td>' . esc_html( number_format_i18n( (float) $r->cost, 2 ) ) . '</td>'
            . '<td>' . esc_html( ( $r->start_date ? $r->start_date : '—' ) . ' → ' . ( $r->end_date ? $r->end_date : '—' ) ) . '</td>'
            . '<td><span style="color:' . esc_attr( $st[1] ) . ';font-weight:600">' . esc_html( $st[0] ) . '</span></td>'
            . '<td>' . (int) $r->v . '</td><td>' . (int) $r->c . '</td><td>' . esc_html( draw_run_ctr( (int) $r->v, (int) $r->c ) ) . '</td>'
            . '<td>' . ( $r->report_email ? esc_html( $r->report_email ) . '<br><small>' . esc_html( array( 'daily' => 'щодня', 'weekly' => 'щотижня', 'final' => 'лише підсумок' )[ $r->report_freq ] ?? $r->report_freq ) . '</small>' : '—' ) . '</td>'
            . '<td><a href="' . esc_url( draw_run_ads_url( array( 'do' => 'edit', 'id' => (int) $r->id ) ) ) . '">Редагувати</a>'
            . ( $r->report_email ? ' | <a href="' . esc_url( $snd ) . '">Надіслати звіт зараз</a>' : '' )
            . ' | <a href="' . esc_url( $del ) . '" onclick="return confirm(\'Видалити рекламодавця та його статистику?\')" style="color:#b32d2e">Видалити</a></td></tr>';
    }
    echo '</tbody></table>';
}

function draw_run_ad_form( $id ) {
    $ad = $id ? draw_run_get_ad( $id ) : null;
    $v  = function ( $k, $d = '' ) use ( $ad ) { return $ad && isset( $ad->$k ) && null !== $ad->$k ? $ad->$k : $d; };
    $img_url = $v( 'banner_image_id' ) ? wp_get_attachment_image_url( (int) $v( 'banner_image_id' ), 'medium' ) : '';
    echo '<h1>' . ( $ad ? 'Редагувати рекламодавця' : 'Додати рекламодавця' ) . '</h1>';
    echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
    echo '<input type="hidden" name="action" value="draw_run_save_ad"><input type="hidden" name="id" value="' . (int) $id . '">';
    wp_nonce_field( 'draw_run_save_ad' );
    echo '<table class="form-table" role="presentation">';
    echo '<tr><th><label for="dr_adv">Рекламодавець *</label></th><td><input id="dr_adv" name="advertiser" type="text" class="regular-text" required value="' . esc_attr( $v( 'advertiser' ) ) . '"></td></tr>';
    echo '<tr><th><label for="dr_con">Контакти</label></th><td><textarea id="dr_con" name="contacts" rows="3" class="large-text" placeholder="Телефон, e-mail, Telegram…">' . esc_textarea( $v( 'contacts' ) ) . '</textarea></td></tr>';
    echo '<tr><th><label for="dr_cost">Вартість</label></th><td><input id="dr_cost" name="cost" type="text" class="small-text" value="' . esc_attr( $v( 'cost', '' ) !== '' ? number_format( (float) $v( 'cost' ), 2, '.', '' ) : '' ) . '" placeholder="0.00"> <span class="description">сума договору (для вашого обліку)</span></td></tr>';
    echo '<tr><th><label for="dr_from">Дата початку</label></th><td><input id="dr_from" name="start_date" type="date" value="' . esc_attr( $v( 'start_date' ) ) . '"></td></tr>';
    echo '<tr><th><label for="dr_to">Дата закінчення</label></th><td><input id="dr_to" name="end_date" type="date" value="' . esc_attr( $v( 'end_date' ) ) . '"> <span class="description">банер показується тільки в ці дати</span></td></tr>';
    echo '<tr><th><label for="dr_img_id">Завантажити банер</label></th><td>'
        . '<input type="hidden" id="dr_img_id" name="banner_image_id" value="' . (int) $v( 'banner_image_id', 0 ) . '">'
        . '<img id="dr_img_prev" src="' . esc_url( $img_url ) . '" alt="" style="max-width:320px;height:auto;display:' . ( $img_url ? 'block' : 'none' ) . ';margin:0 0 8px;border:1px solid #ccd">'
        . '<button type="button" class="button" id="dr_pick">Обрати / завантажити зображення</button> <button type="button" class="button-link-delete" id="dr_clear">Прибрати</button>'
        . '<p class="description">Рекомендовано широкий банер, наприклад 728×90 або 468×60 — він сам підлаштується під екран телефона.</p></td></tr>';
    echo '<tr><th><label for="dr_url">Посилання на банер</label></th><td><input id="dr_url" name="banner_url" type="url" class="large-text" placeholder="https://" value="' . esc_attr( $v( 'banner_url' ) ) . '"><p class="description">Куди веде клік по зображенню. Кліки рахуються.</p></td></tr>';
    echo '<tr><th><label for="dr_code">Код банера</label></th><td><textarea id="dr_code" name="banner_code" rows="6" class="large-text code" placeholder="&lt;a href=&quot;…&quot;&gt;&lt;img …&gt;&lt;/a&gt; або HTML/JS-код">' . esc_textarea( $v( 'banner_code' ) ) . '</textarea>'
        . '<p class="description">Якщо заповнено — показується замість зображення (в ізольованій рамці, адаптивно). Кліки по такому коду не рахуються.</p></td></tr>';
    echo '<tr><th><label for="dr_mail">E-mail для звітів</label></th><td><input id="dr_mail" name="report_email" type="email" class="regular-text" value="' . esc_attr( $v( 'report_email' ) ) . '">'
        . '<p class="description">Автоматично надсилається лист: назва гри та посилання, перегляди, кліки, CTR. Фінальний звіт — після завершення кампанії.</p></td></tr>';
    $freq = $v( 'report_freq', 'weekly' );
    echo '<tr><th><label for="dr_freq">Як часто слати</label></th><td><select id="dr_freq" name="report_freq">'
        . '<option value="weekly"' . selected( $freq, 'weekly', false ) . '>Щотижня</option><option value="daily"' . selected( $freq, 'daily', false ) . '>Щодня</option>'
        . '<option value="final"' . selected( $freq, 'final', false ) . '>Лише підсумковий звіт</option></select></td></tr>';
    echo '<tr><th>Статус</th><td><label><input type="checkbox" name="active" value="1"' . checked( (int) $v( 'active', 1 ), 1, false ) . '> Показувати банер</label></td></tr>';
    echo '</table>';
    submit_button( $ad ? 'Зберегти' : 'Додати рекламодавця' );
    echo ' <a href="' . esc_url( draw_run_ads_url() ) . '">← До списку</a></form>';
    $GLOBALS['draw_run_form_js'] = true;
}

add_action( 'admin_footer', function () {
    if ( empty( $GLOBALS['draw_run_form_js'] ) ) return;
    ?>
    <script>
    jQuery(function ($) {
        var frame;
        $('#dr_pick').on('click', function (e) {
            e.preventDefault();
            if (!frame) {
                frame = wp.media({ title: 'Банер', button: { text: 'Обрати' }, multiple: false, library: { type: 'image' } });
                frame.on('select', function () {
                    var a = frame.state().get('selection').first().toJSON();
                    $('#dr_img_id').val(a.id);
                    $('#dr_img_prev').attr('src', a.url).show();
                });
            }
            frame.open();
        });
        $('#dr_clear').on('click', function () { $('#dr_img_id').val(0); $('#dr_img_prev').hide().attr('src', ''); });
    });
    </script>
    <?php
} );

add_action( 'admin_post_draw_run_save_ad', function () {
    if ( ! current_user_can( 'manage_options' ) ) wp_die( 'Недостатньо прав.' );
    check_admin_referer( 'draw_run_save_ad' );
    global $wpdb;
    $t  = draw_run_ads_table();
    $id = isset( $_POST['id'] ) ? (int) $_POST['id'] : 0;
    $back = function ( $msg ) use ( $id ) {
        wp_safe_redirect( draw_run_ads_url( $id ? array( 'do' => 'edit', 'id' => $id, 'msg' => $msg ) : array( 'do' => 'new', 'msg' => $msg ) ) );
        exit;
    };
    $p   = function ( $k ) { return isset( $_POST[ $k ] ) ? wp_unslash( $_POST[ $k ] ) : ''; };
    $adv = sanitize_text_field( $p( 'advertiser' ) );
    if ( '' === $adv ) $back( 'need_name' );
    $mail = sanitize_email( $p( 'report_email' ) );
    if ( '' !== trim( (string) $p( 'report_email' ) ) && ! is_email( $mail ) ) $back( 'bad_email' );
    $date = function ( $d ) { $d = trim( (string) $d ); return ( preg_match( '/^\d{4}-\d{2}-\d{2}$/', $d ) && strtotime( $d ) ) ? $d : null; };
    $start = $date( $p( 'start_date' ) ); $end = $date( $p( 'end_date' ) );
    if ( $start && $end && $end < $start ) $back( 'bad_dates' );
    $code = current_user_can( 'unfiltered_html' ) ? (string) $p( 'banner_code' ) : wp_kses_post( (string) $p( 'banner_code' ) );
    $img  = absint( $p( 'banner_image_id' ) );
    if ( $img && ! wp_attachment_is_image( $img ) ) $img = 0;
    $freq = in_array( $p( 'report_freq' ), array( 'daily', 'weekly', 'final' ), true ) ? $p( 'report_freq' ) : 'weekly';

    $row = array(
        'advertiser' => $adv, 'contacts' => sanitize_textarea_field( $p( 'contacts' ) ),
        'cost' => round( (float) str_replace( ',', '.', (string) $p( 'cost' ) ), 2 ),
        'start_date' => $start, 'end_date' => $end, 'banner_code' => $code, 'banner_image_id' => $img,
        'banner_url' => esc_url_raw( (string) $p( 'banner_url' ), array( 'http', 'https' ) ),
        'report_email' => $mail, 'report_freq' => $freq, 'active' => ! empty( $_POST['active'] ) ? 1 : 0,
    );
    $fmt = array( '%s', '%s', '%f', '%s', '%s', '%s', '%d', '%s', '%s', '%s', '%d' );
    if ( $id ) {
        $wpdb->update( $t, $row, array( 'id' => $id ), $fmt, array( '%d' ) );
    } else {
        $row['created'] = current_time( 'mysql' ); $fmt[] = '%s';
        $wpdb->insert( $t, $row, $fmt );
    }
    wp_safe_redirect( draw_run_ads_url( array( 'msg' => 'saved' ) ) );
    exit;
} );

add_action( 'admin_post_draw_run_delete_ad', function () {
    $id = isset( $_GET['id'] ) ? (int) $_GET['id'] : 0;
    if ( ! current_user_can( 'manage_options' ) ) wp_die( 'Недостатньо прав.' );
    check_admin_referer( 'draw_run_delete_ad_' . $id );
    global $wpdb;
    $wpdb->delete( draw_run_ads_table(), array( 'id' => $id ), array( '%d' ) );
    $wpdb->delete( draw_run_stats_table(), array( 'ad_id' => $id ), array( '%d' ) );
    wp_safe_redirect( draw_run_ads_url( array( 'msg' => 'deleted' ) ) );
    exit;
} );

add_action( 'admin_post_draw_run_send_now', function () {
    $id = isset( $_GET['id'] ) ? (int) $_GET['id'] : 0;
    if ( ! current_user_can( 'manage_options' ) ) wp_die( 'Недостатньо прав.' );
    check_admin_referer( 'draw_run_send_now_' . $id );
    $ad = draw_run_get_ad( $id );
    $ok = $ad ? draw_run_send_report( $ad, false ) : false;
    wp_safe_redirect( draw_run_ads_url( array( 'msg' => $ok ? 'sent' : 'senderr' ) ) );
    exit;
} );
