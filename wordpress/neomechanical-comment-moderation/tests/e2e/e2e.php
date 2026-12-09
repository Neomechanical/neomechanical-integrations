<?php
// Runs inside a real WordPress (see run.sh). Posts comments through wp_new_comment, the same path the comment form takes.
$_SERVER['HTTP_HOST']   = 'localhost:8099';
$_SERVER['REQUEST_URI'] = '/';
$_SERVER['SERVER_NAME'] = 'localhost';
$_SERVER['REMOTE_ADDR'] = '127.0.0.1';
require getenv( 'WP_DIR' ) . '/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
remove_filter( 'check_comment_flood', 'check_comment_flood_db', 10 );

$fails = 0;
function expect( $label, $got, $want ) {
	global $fails;
	$ok = $got === $want;
	$fails += $ok ? 0 : 1;
	echo ( $ok ? 'ok   ' : 'FAIL ' ) . $label . ( $ok ? '' : ' (got ' . var_export( $got, true ) . ', want ' . var_export( $want, true ) . ')' ) . "\n";
}
$mu = WPMU_PLUGIN_DIR;
$n  = 0;
$pid = wp_insert_post( array( 'post_title' => 'p', 'post_status' => 'publish', 'post_content' => 'x' ) );
update_option( 'comment_moderation', 0 );
update_option( 'comment_previously_approved', 0 );
/** Posts one comment; returns [approved, number of API calls]. Each gets its own email: one request is one comment. */
function post_comment( $text, $mode, $extra = array() ) {
	global $pid, $n, $mu;
	file_put_contents( "$mu/mode", $mode );
	file_put_contents( "$mu/calls.log", '' );
	$id = wp_new_comment( wp_slash( array_merge( array( 'comment_post_ID' => $pid, 'comment_author' => 'A', 'comment_author_email' => 'a&b' . ( ++$n ) . '@example.com', 'comment_content' => $text, 'comment_type' => 'comment' ), $extra ) ), true );
	return array( (string) get_comment( $id )->comment_approved, count( array_filter( explode( "\n", file_get_contents( "$mu/calls.log" ) ) ) ) );
}
foreach ( array( 'nmcm_api_key', 'nmcm_settings', 'nmcm_last_error' ) as $o ) {
	delete_option( $o );
}
$r = activate_plugin( 'neomechanical-comment-moderation/neomechanical-comment-moderation.php' );
expect( 'plugin activates', is_wp_error( $r ), false );

expect( 'no key: comment untouched, no call', post_comment( 'you idiot', 'ok' ), array( '1', 0 ) );
update_option( 'nmcm_api_key', 'nm_test_key' );
expect( 'clean comment approved, one call', post_comment( 'hello friend', 'ok' ), array( '1', 1 ) );
expect( 'flagged comment held, one call', post_comment( 'you idiot', 'ok' ), array( '0', 1 ) );
expect( 'quotes and backslashes: still one call', post_comment( "it's \"quoted\" idiot \\ x", 'ok' ), array( '0', 1 ) );
expect( 'API down: fails open', post_comment( 'you idiot', 'down' ), array( '1', 1 ) );
expect( 'refused key: fails open', post_comment( 'you idiot', '401' ), array( '1', 1 ) );
expect( 'refused key leaves the dashboard notice', is_array( get_option( 'nmcm_last_error' ) ), true );
expect( 'pingback left alone', post_comment( 'you idiot', 'ok', array( 'comment_type' => 'pingback' ) ), array( '1', 0 ) );
update_option( 'nmcm_settings', array( 'action' => 'spam' ) + NMCM_Decision::defaults() );
expect( 'action spam marks it spam', post_comment( 'you idiot', 'ok' ), array( 'spam', 1 ) );

file_put_contents( "$mu/mode", 'ok' );
file_put_contents( "$mu/calls.log", '' );
post_comment( 'x "idiot"', 'ok' );
$call = json_decode( trim( file_get_contents( "$mu/calls.log" ) ), true );
expect( 'sends the bearer key', $call['headers']['authorization'], 'Bearer nm_test_key' );
expect( 'sends the plugin User-Agent', $call['ua'], 'NeomechanicalCommentModeration/' . NMCM_VERSION );
expect( 'sends only the text, as typed', $call['body']['event']['content']['text'], 'x "idiot"' );
expect( 'sends no commenter details', array_keys( $call['body']['event'] ), array( 'source', 'adapter', 'eventType', 'actor', 'content' ) );

delete_option( 'nmcm_api_key' );
update_option( 'nmcm_api_key', 'k' );
define( 'WP_UNINSTALL_PLUGIN', 'neomechanical-comment-moderation/neomechanical-comment-moderation.php' );
include WP_PLUGIN_DIR . '/neomechanical-comment-moderation/uninstall.php';
expect( 'uninstall removes the key and settings', array( get_option( 'nmcm_api_key' ), get_option( 'nmcm_settings' ) ), array( false, false ) );
exit( $fails ? 1 : 0 );
