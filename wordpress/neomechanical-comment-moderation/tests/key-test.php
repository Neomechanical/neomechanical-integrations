<?php
/**
 * The "Save and test key" button and the comment hook when the API fails, with WordPress stubbed.
 * Run: php tests/key-test.php
 */

define( 'ABSPATH', __DIR__ );
define( 'NMCM_VERSION', 'test' );

$case = isset( $argv[1] ) ? $argv[1] : '';

// One process per case: the button runs its test once per request.
if ( '' === $case ) {
	$failed = 0;
	foreach ( array( 'works', 'refused', 'used-up', 'server', 'timeout', 'fault' ) as $name ) {
		passthru( escapeshellarg( PHP_BINARY ) . ' ' . escapeshellarg( __FILE__ ) . ' ' . $name, $code );
		$failed += $code ? 1 : 0;
	}
	echo $failed ? "$failed case(s) failed\n" : "All key test cases passed\n";
	exit( $failed ? 1 : 0 );
}

class WP_Error {
	private $code;
	private $message;
	public function __construct( $code, $message ) {
		$this->code    = $code;
		$this->message = $message;
	}
	public function get_error_code() {
		return $this->code;
	}
	public function get_error_message() {
		return $this->message;
	}
}

$options = array( 'nmcm_api_key' => 'old-key' );
$notices = array();

function __( $text ) { return $text; }
function esc_html( $text ) { return $text; }
function is_wp_error( $value ) { return $value instanceof WP_Error; }
function get_option( $name, $fallback = false ) { global $options; return isset( $options[ $name ] ) ? $options[ $name ] : $fallback; }
function update_option( $name, $value ) { global $options; $options[ $name ] = $value; }
function delete_option( $name ) { global $options; unset( $options[ $name ] ); }
function current_user_can() { return true; }
function sanitize_text_field( $value ) { return $value; }
function wp_unslash( $value ) { return $value; }
function add_settings_error( $setting, $code, $message, $type ) { global $notices; $notices[] = array( $type, $message ); }
function wp_generate_uuid4() { return '00000000-0000-4000-8000-000000000000'; }
function wp_json_encode( $value ) { return json_encode( $value ); }
function wp_remote_retrieve_response_code( $response ) { return $response['code']; }
function wp_remote_retrieve_body( $response ) { return $response['body']; }
function wp_remote_post() {
	global $case;
	if ( 'timeout' === $case ) {
		return new WP_Error( 'http_request_failed', 'cURL error 28' );
	}
	if ( 'fault' === $case ) {
		throw new RuntimeException( 'fault' );
	}
	$codes = array( 'works' => 200, 'refused' => 401, 'used-up' => 402, 'server' => 502 );
	return array( 'code' => $codes[ $case ], 'body' => '{"decision":{}}' );
}

require dirname( __DIR__ ) . '/includes/class-nmcm-decision.php';
require dirname( __DIR__ ) . '/includes/class-nmcm-client.php';
require dirname( __DIR__ ) . '/includes/class-nmcm-plugin.php';
require dirname( __DIR__ ) . '/includes/class-nmcm-settings.php';

$expected = array(
	'works'   => 'The key works.',
	'refused' => 'The key was saved, but the test did not pass. The API refused the key.',
	'used-up' => 'The key was saved, but the test did not pass. The checks on this account are used up.',
	'server'  => 'The key was saved, but not tested, because the API could not be reached.',
	'timeout' => 'The key was saved, but not tested, because the API could not be reached.',
	'fault'   => 'The key was saved, but the test did not pass. The check stopped with an error.',
);

$_POST['nmcm_test'] = '1';
$saved              = NMCM_Settings::sanitize_key_field( 'new-key' );
$ok                 = 'new-key' === $saved
	&& 1 === count( $notices )
	&& ( 'works' === $case ? 'success' : 'error' ) === $notices[0][0]
	&& 0 === strpos( $notices[0][1], $expected[ $case ] );

// The comment keeps WordPress's own result in every case.
$options['nmcm_api_key'] = $saved;
$ok                      = $ok && 1 === NMCM_Plugin::filter_comment( 1, array( 'comment_content' => 'Hello' ) );

echo ( $ok ? 'ok   ' : 'FAIL ' ) . $case . "\n";
exit( $ok ? 0 : 1 );
