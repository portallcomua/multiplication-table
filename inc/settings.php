<?php
/** Draw & Run → Налаштування. */
if ( ! defined( 'ABSPATH' ) ) exit;

add_action( 'admin_init', function () {
    register_setting( 'draw_run', 'draw_run_removebg_key', array( 'type' => 'string', 'default' => '', 'sanitize_callback' => function ( $v ) {
        return preg_replace( '/[^A-Za-z0-9_\-]/', '', (string) $v );
    } ) );
    register_setting( 'draw_run', 'draw_run_local_only', array( 'type' => 'boolean', 'default' => 0, 'sanitize_callback' => function ( $v ) { return $v ? 1 : 0; } ) );
    register_setting( 'draw_run', 'draw_run_daily_limit', array( 'type' => 'integer', 'default' => 100, 'sanitize_callback' => function ( $v ) { return max( 1, min( 5000, (int) $v ) ); } ) );
    register_setting( 'draw_run', 'draw_run_google_client_id', array( 'type' => 'string', 'default' => '', 'sanitize_callback' => function ( $v ) {
        return preg_replace( '/[^A-Za-z0-9_\-\.]/', '', (string) $v );
    } ) );
    register_setting( 'draw_run', 'draw_run_allow_reg', array( 'type' => 'boolean', 'default' => 1, 'sanitize_callback' => function ( $v ) { return $v ? 1 : 0; } ) );
} );

function draw_run_settings_page() {
    if ( ! current_user_can( 'manage_options' ) ) return;
    $key   = (string) get_option( 'draw_run_removebg_key', '' );
    $check = '';
    if ( '' !== $key ) {
        $res = wp_remote_get( 'https://api.remove.bg/v1.0/account', array( 'timeout' => 15, 'headers' => array( 'X-Api-Key' => $key ) ) );
        if ( is_wp_error( $res ) ) $check = '⚠️ Не вдалося зв’язатися з remove.bg.';
        elseif ( 200 === (int) wp_remote_retrieve_response_code( $res ) ) $check = '✅ Ключ працює.';
        else $check = '❌ remove.bg не прийняв ключ (код ' . (int) wp_remote_retrieve_response_code( $res ) . ').';
    }
    $gid = draw_run_google_id();
    ?>
    <div class="wrap">
        <h1>Draw &amp; Run — «Оживи свій малюнок» <small style="font-size:13px;color:#777">v<?php echo esc_html( DRAW_RUN_VERSION ); ?></small></h1>
        <form method="post" action="options.php">
            <?php settings_fields( 'draw_run' ); ?>
            <h2>Гравці</h2>
            <table class="form-table" role="presentation">
                <tr><th scope="row">Реєстрація</th>
                    <td><label><input type="checkbox" name="draw_run_allow_reg" value="1" <?php checked( get_option( 'draw_run_allow_reg', 1 ) ); ?>> Дозволити реєстрацію гравців з гри</label>
                        <p class="description">Нові гравці отримують роль <code>player</code> («Гравець»). Ця роль спільна: інші ігри можуть перевіряти <code>draw_run_is_player()</code> або <code>in_array('player', $user-&gt;roles)</code>.</p></td></tr>
                <tr><th scope="row"><label for="dr_gid">Google Client ID</label></th>
                    <td><input type="text" id="dr_gid" name="draw_run_google_client_id" value="<?php echo esc_attr( $gid ); ?>" class="large-text" placeholder="1234567890-abc….apps.googleusercontent.com" autocomplete="off">
                        <p class="description"><?php echo $gid ? '✅ Кнопка «Увійти через Google» активна.' : '⚠️ Поки порожньо — кнопка Google показує підказку замість входу.'; ?>
                        Створіть «OAuth client ID» типу <em>Web application</em> у Google Cloud Console (APIs &amp; Services → Credentials) і додайте в «Authorized JavaScript origins» адресу сайту: <code><?php echo esc_html( untrailingslashit( home_url() ) ); ?></code></p></td></tr>
            </table>
            <h2>Вирізання фону</h2>
            <table class="form-table" role="presentation">
                <tr><th scope="row"><label for="dr_key">remove.bg API Key</label></th>
                    <td><input type="password" id="dr_key" name="draw_run_removebg_key" value="<?php echo esc_attr( $key ); ?>" class="regular-text" autocomplete="new-password">
                        <p class="description">Ключ зберігається лише на сервері й не показується відвідувачам. <?php echo esc_html( $check ); ?></p></td></tr>
                <tr><th scope="row">Тільки на пристрої</th>
                    <td><label><input type="checkbox" name="draw_run_local_only" value="1" <?php checked( get_option( 'draw_run_local_only' ) ); ?>> Не надсилати фото нікуди (вирізання нейромережею в браузері, трохи гірша якість)</label></td></tr>
                <tr><th scope="row"><label for="dr_lim">Ліміт фото на добу</label></th>
                    <td><input type="number" id="dr_lim" min="1" max="5000" name="draw_run_daily_limit" value="<?php echo esc_attr( (int) get_option( 'draw_run_daily_limit', 100 ) ); ?>" class="small-text">
                        <p class="description">Захист кредитів remove.bg. Коли ліміт чи кредити закінчуються, гра автоматично вирізає фон у браузері.</p></td></tr>
            </table>
            <?php submit_button(); ?>
        </form>
        <p>Шорткод для сторінки: <code>[draw_and_run_game]</code> · Реклама: меню <a href="<?php echo esc_url( admin_url( 'admin.php?page=draw-run-ads' ) ); ?>">Draw &amp; Run → Реклама</a></p>
    </div>
    <?php
}
