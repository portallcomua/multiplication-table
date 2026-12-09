<?php
/**
 * Plugin Name: Draw & Run — Оживи свій малюнок
 * Description: Дитяча гра-раннер: твоє обличчя на смішному герої, який бігає, стрибає, присідає й махає руками. Вхід/реєстрація (роль «Гравець»), Google, кабінет зі статистикою, рекламні банери зі звітами на e-mail.
 * Version: 3.0.0
 * Author: portallcomua
 * License: GPL-2.0-or-later
 * Text Domain: draw-run
 */

if ( ! defined( 'ABSPATH' ) ) exit;

define( 'DRAW_RUN_VERSION', '3.0.0' );

/**
 * PWA routes use a unique app identity. The worker deliberately does not
 * cache arbitrary site pages and never deletes other applications' caches.
 */
add_action( 'init', function () {
    add_rewrite_rule( '^draw-run-app-manifest\.webmanifest$', 'index.php?draw_run_pwa_manifest=1', 'top' );
    add_rewrite_rule( '^draw-run-app-worker\.js$', 'index.php?draw_run_pwa_worker=1', 'top' );
} );

add_filter( 'query_vars', function ( $vars ) {
    $vars[] = 'draw_run_pwa_manifest';
    $vars[] = 'draw_run_pwa_worker';
    return $vars;
} );

define( 'DRAW_RUN_DIR', plugin_dir_path( __FILE__ ) );

register_activation_hook( __FILE__, function () {
    add_rewrite_rule( '^draw-run-app-manifest\\.webmanifest$', 'index.php?draw_run_pwa_manifest=1', 'top' );
    add_rewrite_rule( '^draw-run-app-worker\\.js$', 'index.php?draw_run_pwa_worker=1', 'top' );
    draw_run_ensure_role();
    draw_run_install_db();
    draw_run_schedule_reports();
    flush_rewrite_rules();
} );
register_deactivation_hook( __FILE__, function () {
    wp_clear_scheduled_hook( 'draw_run_cron_report' );
    flush_rewrite_rules();   // роль «player» навмисно НЕ видаляємо: нею користуються інші ігри
} );

require_once DRAW_RUN_DIR . 'inc/removebg.php';
require_once DRAW_RUN_DIR . 'inc/player.php';
require_once DRAW_RUN_DIR . 'inc/ads.php';
require_once DRAW_RUN_DIR . 'inc/settings.php';


add_action( 'template_redirect', function () {
    if ( get_query_var( 'draw_run_pwa_manifest' ) ) {
        header( 'Content-Type: application/manifest+json; charset=utf-8' );
        header( 'Cache-Control: no-cache, must-revalidate' );
        $icon = 'data:image/svg+xml;base64,' . base64_encode( draw_run_icon_svg() );
        $start_url = isset( $_GET['start'] ) ? esc_url_raw( wp_unslash( $_GET['start'] ) ) : home_url( '/' );
        // Only allow launch URLs on this WordPress site.
        if ( ! $start_url || wp_parse_url( $start_url, PHP_URL_HOST ) !== wp_parse_url( home_url( '/' ), PHP_URL_HOST ) ) {
            $start_url = home_url( '/' );
        }
        $app_id = home_url( '/?draw-run-pwa=' . md5( $start_url ) );
        echo wp_json_encode( array(
            'id' => $app_id,
            'name' => 'Draw & Run — Оживи свій малюнок',
            'short_name' => 'Draw & Run',
            'description' => 'Дитяча гра з героєм із власного малюнка',
            'start_url' => $start_url,
            'scope' => home_url( '/' ),
            'display' => 'standalone',
            'orientation' => 'landscape',
            'background_color' => '#101a30',
            'theme_color' => '#101a30',
            'icons' => array(
                array( 'src' => $icon, 'sizes' => 'any', 'type' => 'image/svg+xml', 'purpose' => 'any maskable' ),
            ),
        ), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
        exit;
    }

    if ( get_query_var( 'draw_run_pwa_worker' ) ) {
        header( 'Content-Type: application/javascript; charset=utf-8' );
        header( 'Service-Worker-Allowed: /' );
        header( 'Cache-Control: no-cache, must-revalidate' );
        echo draw_run_worker_js();
        exit;
    }
} );

function draw_run_icon_svg() {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="#101a30"/><circle cx="256" cy="190" r="82" fill="#ffd166"/><path d="M130 430 Q256 280 382 430Z" fill="#06d6a0"/><path d="M195 184h18m86 0h18" stroke="#101a30" stroke-width="16" stroke-linecap="round"/><path d="M218 220q38 34 76 0" fill="none" stroke="#101a30" stroke-width="12" stroke-linecap="round"/></svg>';
}

function draw_run_worker_js() {
    return <<<'JS'
const CACHE_NAME = 'draw-run-app-v3';
self.addEventListener('install', event => { self.skipWaiting(); });
self.addEventListener('activate', event => {
  // Delete only older caches belonging to this game, never caches of other apps.
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key.startsWith('draw-run-app-') && key !== CACHE_NAME)
          .map(key => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', event => {
  // Do not hijack or cache normal website pages. This worker is intentionally minimal.
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate') return;
  event.respondWith(
    caches.open(CACHE_NAME).then(cache =>
      cache.match(event.request).then(cached => cached || fetch(event.request).then(response => {
        if (response && response.ok && response.type === 'basic') cache.put(event.request, response.clone()).catch(() => {});
        return response;
      }))
    )
  );
});
JS;
}

add_shortcode( 'draw_and_run_game', 'draw_run_render_game' );

/* ------------------------------------------------------------------ */
/*  Підключення файлів гри                                            */
/* ------------------------------------------------------------------ */
function draw_run_enqueue() {
    $url = plugin_dir_url( __FILE__ );
    wp_enqueue_style( 'draw-run', $url . 'assets/game.css', array(), DRAW_RUN_VERSION );
    wp_enqueue_script( 'draw-run-rig', $url . 'assets/rig.js', array(), DRAW_RUN_VERSION, true );
    wp_enqueue_script( 'draw-run-cutout', $url . 'assets/cutout.js', array(), DRAW_RUN_VERSION, true );
    wp_enqueue_script( 'draw-run-ui', $url . 'assets/ui.js', array( 'draw-run-rig', 'draw-run-cutout' ), DRAW_RUN_VERSION, true );
    wp_enqueue_script( 'draw-run-game', $url . 'assets/game.js', array( 'draw-run-rig', 'draw-run-ui' ), DRAW_RUN_VERSION, true );
}
add_action( 'wp_enqueue_scripts', function () {
    if ( is_singular() ) {
        $post = get_queried_object();
        if ( $post instanceof WP_Post && has_shortcode( $post->post_content, 'draw_and_run_game' ) ) draw_run_enqueue();
    }
} );

// Put the manifest in <head> before the browser evaluates PWA installability.
add_action( 'wp_head', function () {
    if ( ! is_singular() ) return;
    $post = get_queried_object();
    if ( ! ( $post instanceof WP_Post ) || ! has_shortcode( $post->post_content, 'draw_and_run_game' ) ) return;
    $launch_url = add_query_arg( 'draw-run-app', '1', get_permalink( $post ) );
    $manifest_url = add_query_arg( 'start', $launch_url, home_url( '/draw-run-app-manifest.webmanifest' ) );
    echo '<link rel="manifest" data-draw-run-manifest="1" href="' . esc_url( $manifest_url ) . '">' . "\n";
}, 1 );

function draw_run_remote_enabled() {
    return trim( (string) get_option( 'draw_run_removebg_key', '' ) ) !== '' && ! get_option( 'draw_run_local_only' );
}

function draw_run_render_game() {
    draw_run_enqueue();
    $permalink    = get_permalink();
    $launch_url   = add_query_arg( 'draw-run-app', '1', $permalink ? $permalink : home_url( '/' ) );
    $manifest_url = add_query_arg( 'start', $launch_url, home_url( '/draw-run-app-manifest.webmanifest' ) );
    $remote       = draw_run_remote_enabled() ? '1' : '0';
    // Запам'ятовуємо адресу сторінки з грою — вона потрапляє в листи зі статистикою для рекламодавців.
    if ( $permalink && is_singular() && get_option( 'draw_run_game_url' ) !== $permalink ) update_option( 'draw_run_game_url', $permalink, false );

    ob_start();
    ?>
    <div class="draw-run-v2" data-version="<?php echo esc_attr( DRAW_RUN_VERSION ); ?>" data-manifest="<?php echo esc_url( $manifest_url ); ?>" data-ajax="<?php echo esc_url( admin_url( 'admin-ajax.php' ) ); ?>" data-remote="<?php echo esc_attr( $remote ); ?>">
        <div class="dr2-top">
            <div class="dr2-brand">🎨 <strong class="dr2-title">Оживи свій малюнок</strong> <span class="dr2-ver">v<?php echo esc_html( DRAW_RUN_VERSION ); ?></span></div>
            <div class="dr2-controls">
                <button type="button" data-dr2="account"><span class="ic">🔑</span><span class="tx"> Увійти</span></button>
                <button type="button" data-dr2="pause" disabled><span class="ic">⏸</span><span class="tx"> Пауза</span></button>
                <button type="button" data-dr2="new" disabled><span class="ic">↻</span><span class="tx"> Нова гра</span></button>
                <button type="button" data-dr2="sound"><span class="ic">🔊</span><span class="tx"> Звук</span></button>
                <button type="button" data-dr2="exit"><span class="ic">✕</span><span class="tx"> Вихід</span></button>
                <button type="button" data-dr2="fullscreen"><span class="ic">⛶</span><span class="tx"> Екран</span></button>
                <button type="button" data-dr2="install"><span class="ic">📲</span><span class="tx"> На екран</span></button>
            </div>
        </div>

        <div class="dr2-upload-panel">
            <label class="dr2-file-label"><span>📷 Сфотографувати обличчя</span><input type="file" accept="image/*" capture="user" data-dr2-file></label>
            <label class="dr2-file-label dr2-alt"><span>🖼 З галереї</span><input type="file" accept="image/*" data-dr2-file></label>
            <button type="button" class="dr2-demo" data-dr2="demo">🎮 Грати за мультяшку</button>
            <label class="dr2-speed-control">Швидкість <input type="range" min="3" max="10" step="1" value="5" data-dr2-speed aria-label="Швидкість гри"><b data-dr2-speed-value>5</b></label>
            <span class="dr2-help">Обереш на фото <b>тільки обличчя</b> — а тіло в героя буде смішне й мультяшне.<?php if ( '1' === $remote ) echo ' Для вирізання фото тимчасово надсилається в сервіс remove.bg.'; ?></span>
            <span class="dr2-status" data-dr2-status>Обери фото обличчя або пограй за мультяшку.</span>
        </div>

        <div class="dr2-stage" data-dr2-stage>
            <canvas class="dr2-canvas" width="960" height="540" tabindex="0" aria-label="Ігрове поле. Торкнися, щоб стрибнути."></canvas>
            <div class="dr2-overlay" data-dr2-overlay>
                <div class="dr2-overlay-card">
                    <div class="dr2-big-icon">🖍️</div>
                    <h2>Ти станеш героєм гри!</h2>
                    <p>Обери фото обличчя — і ти бігатимеш, стрибатимеш над ящиками, присідатимеш під пташками й махатимеш руками.</p>
                </div>
            </div>
            <div class="dr2-rotate">📱↻ Поверни телефон горизонтально — персонаж буде більший</div>
            <div class="dr2-hud"><span>⭐ Рахунок: <b data-dr2-score>0</b></span><span>Найкращий: <b data-dr2-best>0</b></span></div>
            <div class="dr2-pad">
                <button type="button" data-dr2="duck" disabled>⬇ ПРИСІСТИ</button>
                <button type="button" data-dr2="jump" disabled>⬆ СТРИБОК</button>
            </div>
        </div>
        <div class="dr2-bottom-hint">Комп’ютер: пробіл / ↑ — стрибок, ↓ — присісти. Телефон: ліва половина екрана — присісти, права — стрибок. Стрибай над ящиками, присідай під пташками!</div>
        <div class="dr2-modal" data-dr2-modal hidden></div>
    </div>
    <?php
    return ob_get_clean();
}
