<?php
// Must-use plugin for the end-to-end run: answers the plugin's API call locally, records it, and can fail on demand.
// The mode comes from the file `mode` beside this one: ok | down | 401. Never contacts the real API.
add_filter( 'pre_http_request', function ( $pre, $args, $url ) {
	if ( false === strpos( $url, 'api.neomechanical.com' ) ) {
		return $pre;
	}
	$mode = file_exists( __DIR__ . '/mode' ) ? trim( file_get_contents( __DIR__ . '/mode' ) ) : 'ok';
	file_put_contents( __DIR__ . '/calls.log', wp_json_encode( array( 'url' => $url, 'headers' => $args['headers'], 'ua' => $args['user-agent'], 'body' => json_decode( $args['body'], true ) ) ) . "\n", FILE_APPEND );
	if ( 'down' === $mode ) {
		return new WP_Error( 'http_request_failed', 'connection refused' );
	}
	if ( '401' === $mode ) {
		return array( 'response' => array( 'code' => 401, 'message' => 'Unauthorized' ), 'body' => '{}', 'headers' => array(), 'cookies' => array() );
	}
	$text = json_decode( $args['body'], true )['event']['content']['text'];
	$bad  = false !== stripos( $text, 'idiot' );
	$d    = array( 'status' => $bad ? 'blocked' : 'clean', 'categories' => $bad ? array( 'harassment' => 0.97 ) : new stdClass() );
	return array( 'response' => array( 'code' => 200, 'message' => 'OK' ), 'body' => wp_json_encode( array( 'decision' => $d ) ), 'headers' => array(), 'cookies' => array() );
}, 10, 3 );
