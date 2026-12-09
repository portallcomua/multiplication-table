<?php
if ( ! defined( 'ABSPATH' ) ) exit;

/* remove.bg через сервер (ключ ніколи не потрапляє в браузер) */
add_action( 'wp_ajax_draw_run_removebg', 'draw_run_ajax_removebg' );
add_action( 'wp_ajax_nopriv_draw_run_removebg', 'draw_run_ajax_removebg' );

function draw_run_fail( $code, $status = 400 ) {
    wp_send_json_error( array( 'code' => $code ), $status );
}

function draw_run_ajax_removebg() {
    if ( ! draw_run_remote_enabled() ) draw_run_fail( 'disabled' );
    $key = trim( (string) get_option( 'draw_run_removebg_key', '' ) );

    // Захист від зливу кредитів: ліміт на IP за годину і загальний ліміт на добу.
    $ip_key  = 'draw_run_ip_' . md5( isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : 'x' );
    $day_key = 'draw_run_day_' . gmdate( 'Ymd' );
    $ip_n    = (int) get_transient( $ip_key );
    $day_n   = (int) get_transient( $day_key );
    if ( $ip_n >= (int) apply_filters( 'draw_run_ip_limit', 20 ) ) draw_run_fail( 'rate', 429 );
    if ( $day_n >= max( 1, (int) get_option( 'draw_run_daily_limit', 100 ) ) ) draw_run_fail( 'daily', 429 );

    if ( empty( $_FILES['image']['tmp_name'] ) || ! is_uploaded_file( $_FILES['image']['tmp_name'] ) ) draw_run_fail( 'nofile' );
    if ( (int) $_FILES['image']['size'] > 6 * 1024 * 1024 ) draw_run_fail( 'toobig' );
    $info = @getimagesize( $_FILES['image']['tmp_name'] );
    if ( ! $info || ! in_array( $info['mime'], array( 'image/jpeg', 'image/png', 'image/webp' ), true ) ) draw_run_fail( 'badtype' );
    $bytes = file_get_contents( $_FILES['image']['tmp_name'] );
    if ( false === $bytes ) draw_run_fail( 'read' );

    set_transient( $ip_key, $ip_n + 1, HOUR_IN_SECONDS );
    set_transient( $day_key, $day_n + 1, DAY_IN_SECONDS );

    $res = wp_remote_post( 'https://api.remove.bg/v1.0/removebg', array(
        'timeout' => 50,
        'headers' => array( 'X-Api-Key' => $key ),
        'body'    => array( 'image_file_b64' => base64_encode( $bytes ), 'size' => 'auto', 'format' => 'png' ),
    ) );
    if ( is_wp_error( $res ) ) draw_run_fail( 'network', 502 );
    $code = (int) wp_remote_retrieve_response_code( $res );
    $body = wp_remote_retrieve_body( $res );
    if ( 200 !== $code ) draw_run_fail( 402 === $code ? 'credits' : 'api_' . $code, 502 );
    if ( strncmp( $body, "\x89PNG", 4 ) !== 0 ) draw_run_fail( 'badresponse', 502 );
    wp_send_json_success( array( 'png' => base64_encode( $body ) ) );
}

