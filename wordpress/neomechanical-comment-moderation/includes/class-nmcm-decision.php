<?php
/**
 * Pure decision logic. No WordPress functions here, so it runs in plain PHP (tests/decision-test.php).
 *
 * @package neomechanical-comment-moderation
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class NMCM_Decision {

	/** Categories an admin can pick. Keys are the API's own category names. */
	public static function category_keys() {
		return array(
			'harassment',
			'harassment/threatening',
			'hate',
			'hate/threatening',
			'sexual',
			'self-harm',
			'violence',
			'scam',
			'spam',
			'illicit',
		);
	}

	/**
	 * What names one comment within a request: post, parent, author email and GMT date. Not its text.
	 * The email is decoded first: WordPress turns "&" into "&amp;" between the two passes of one comment,
	 * and the key must not change with it.
	 *
	 * @param array $commentdata Comment data.
	 * @return string
	 */
	public static function identity( $commentdata ) {
		$parts = array();
		foreach ( array( 'comment_post_ID', 'comment_parent', 'comment_author_email', 'comment_date_gmt' ) as $field ) {
			$value = isset( $commentdata[ $field ] ) ? (string) $commentdata[ $field ] : '';
			if ( 'comment_author_email' === $field ) {
				if ( function_exists( 'wp_unslash' ) ) {
					$value = wp_unslash( $value );
				}
				$value = html_entity_decode( $value, ENT_QUOTES );
			}
			$parts[] = $value;
		}
		return md5( implode( '|', $parts ) );
	}

	public static function defaults() {
		return array(
			'action'          => 'hold',
			'threshold'       => 0.7,
			'categories'      => array( 'harassment', 'harassment/threatening', 'hate', 'hate/threatening', 'scam', 'spam' ),
			'act_on_decision' => true,
			'skip_moderators' => true,
		);
	}

	/**
	 * Whether the API's answer calls for action under the admin's settings.
	 *
	 * @param array $decision The `decision` object of the API response.
	 * @param array $settings Plugin settings.
	 * @return array{flag: bool, reason: string}
	 */
	public static function evaluate( $decision, $settings ) {
		$settings = array_merge( self::defaults(), is_array( $settings ) ? $settings : array() );
		if ( ! is_array( $decision ) ) {
			return array( 'flag' => false, 'reason' => 'no_decision' );
		}
		if ( ! empty( $settings['act_on_decision'] ) && isset( $decision['status'] ) && 'blocked' === $decision['status'] ) {
			return array( 'flag' => true, 'reason' => 'decision_blocked' );
		}
		$scores    = isset( $decision['categories'] ) && is_array( $decision['categories'] ) ? $decision['categories'] : array();
		$threshold = (float) $settings['threshold'];
		foreach ( (array) $settings['categories'] as $key ) {
			// A picked category also covers its sub-categories: "hate" matches "hate/threatening".
			foreach ( $scores as $name => $score ) {
				$name = (string) $name;
				if ( ( $name === $key || 0 === strpos( $name, $key . '/' ) ) && is_numeric( $score ) && (float) $score >= $threshold ) {
					return array( 'flag' => true, 'reason' => 'category:' . $name );
				}
			}
		}
		return array( 'flag' => false, 'reason' => 'below_threshold' );
	}

	/**
	 * The value for pre_comment_approved. This only ever makes the result stricter than WordPress's own.
	 *
	 * @param mixed  $approved Value WordPress computed: 1, 0, 'spam' or 'trash'.
	 * @param bool   $flag     Whether the API's answer calls for action.
	 * @param string $action   'hold' or 'spam'.
	 * @return mixed
	 */
	public static function resolve( $approved, $flag, $action ) {
		if ( ! $flag ) {
			return $approved;
		}
		if ( 'spam' === $approved || 'trash' === $approved ) {
			return $approved;
		}
		if ( 'spam' === $action ) {
			return 'spam';
		}
		return 0;
	}

	/** Clamp a threshold to 0..1. */
	public static function clean_threshold( $value ) {
		$value = is_numeric( $value ) ? (float) $value : 0.7;
		return max( 0.0, min( 1.0, $value ) );
	}
}
