<?php
/**
 * The one place that talks to the Neomechanical API.
 *
 * @package neomechanical-comment-moderation
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class NMCM_Client {

	const ENDPOINT   = 'https://api.neomechanical.com/v1/events';
	const TIMEOUT    = 3;
	const MAX_CHARS  = 10000;

	/**
	 * Check one comment's text.
	 *
	 * @param string $text    Comment text.
	 * @param string $api_key API key.
	 * @return array|WP_Error The `decision` object, or an error. Never throws.
	 */
	public static function check( $text, $api_key ) {
		$body = array(
			'mode'    => 'sync',
			'event'   => array(
				'source'    => 'wordpress-comments',
				'adapter'   => 'wordpress-comments',
				'eventType' => 'content',
				'actor'     => array( 'externalId' => wp_generate_uuid4() ),
				'content'   => array( 'text' => mb_substr( (string) $text, 0, self::MAX_CHARS ) ),
			),
			'options' => array( 'persistence' => 'store_metadata_only' ),
		);

		$response = wp_remote_post(
			self::ENDPOINT,
			array(
				'timeout'     => self::TIMEOUT,
				'redirection' => 0,
				'user-agent'  => 'NeomechanicalCommentModeration/' . NMCM_VERSION,
				'headers'     => array(
					'authorization' => 'Bearer ' . $api_key,
					'content-type'  => 'application/json',
					'accept'        => 'application/json',
				),
				'body'        => wp_json_encode( $body ),
			)
		);

		if ( is_wp_error( $response ) ) {
			return new WP_Error( 'nmcm_unreachable', $response->get_error_message() );
		}
		$code = (int) wp_remote_retrieve_response_code( $response );
		if ( 401 === $code || 403 === $code ) {
			return new WP_Error( 'nmcm_key', __( 'The API refused the key. Check it on the settings page.', 'neomechanical-comment-moderation' ) );
		}
		$data  = json_decode( wp_remote_retrieve_body( $response ), true );
		$error = is_array( $data ) && isset( $data['code'] ) && is_string( $data['code'] ) ? $data['code'] : '';
		if ( 402 === $code || 'plan_limit_reached' === $error || 'insufficient_credits' === $error ) {
			return new WP_Error( 'nmcm_credits', __( 'The checks on this account are used up. See https://neomechanical.com/pricing.', 'neomechanical-comment-moderation' ) );
		}
		if ( 429 === $code ) {
			return new WP_Error( 'nmcm_rate', __( 'The API reported a rate limit.', 'neomechanical-comment-moderation' ) );
		}
		if ( 200 !== $code ) {
			$kind = $code >= 500 ? 'nmcm_server' : 'nmcm_http';
			/* translators: %d: HTTP status code */
			return new WP_Error( $kind, sprintf( __( 'The API answered with status %d.', 'neomechanical-comment-moderation' ), $code ) );
		}
		if ( ! is_array( $data ) || ! isset( $data['decision'] ) || ! is_array( $data['decision'] ) ) {
			return new WP_Error( 'nmcm_shape', __( 'The API answer had no decision.', 'neomechanical-comment-moderation' ) );
		}
		return $data['decision'];
	}
}
