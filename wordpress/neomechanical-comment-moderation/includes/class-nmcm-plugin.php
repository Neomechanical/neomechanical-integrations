<?php
/**
 * Comment hook and admin notice.
 *
 * @package neomechanical-comment-moderation
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class NMCM_Plugin {

	const OPTION_SETTINGS = 'nmcm_settings';
	const OPTION_KEY      = 'nmcm_api_key';
	const OPTION_ERROR    = 'nmcm_last_error';

	/**
	 * Answers already fetched in this request, by comment identity (never by text). WordPress 6.7 and later
	 * runs pre_comment_approved twice for one comment; the second pass reuses the first answer, so there is one
	 * API call per comment and both passes reach the same result.
	 *
	 * @var array<string, array|WP_Error>
	 */
	private static $answers = array();

	public static function init() {
		add_filter( 'pre_comment_approved', array( __CLASS__, 'filter_comment' ), 20, 2 );
		add_action( 'admin_notices', array( __CLASS__, 'error_notice' ) );
		add_action( 'admin_post_nmcm_dismiss', array( __CLASS__, 'dismiss_error' ) );
		add_action( 'admin_init', array( __CLASS__, 'privacy_policy_content' ) );
	}

	/** Suggested text for the site's privacy policy page (Settings, Privacy). */
	public static function privacy_policy_content() {
		if ( ! function_exists( 'wp_add_privacy_policy_content' ) ) {
			return;
		}
		$text  = '<h2>' . esc_html__( 'Comments checked by Neomechanical', 'neomechanical-comment-moderation' ) . '</h2>';
		$text .= '<p class="privacy-policy-tutorial">' . esc_html__( 'Suggested text. Edit it to fit your site.', 'neomechanical-comment-moderation' ) . '</p>';
		$text .= '<p>' . esc_html__( 'When a visitor submits a comment, the text of the comment (the first 10,000 characters) is sent to the Neomechanical moderation API at api.neomechanical.com, which checks it and answers with scores. Nothing else about the comment, the commenter or this site is sent: no name, email address, IP address or user id. The request asks Neomechanical to keep the check without the comment text. As with any web request, the IP address of this site\'s server reaches Neomechanical, and Neomechanical\'s server logs keep it for 15 days. Neomechanical\'s privacy policy is at https://neomechanical.com/privacy.', 'neomechanical-comment-moderation' ) . '</p>';
		wp_add_privacy_policy_content( __( 'Neomechanical Comment Moderation', 'neomechanical-comment-moderation' ), wp_kses_post( $text ) );
	}

	public static function settings() {
		$saved = get_option( self::OPTION_SETTINGS, array() );
		return array_merge( NMCM_Decision::defaults(), is_array( $saved ) ? $saved : array() );
	}

	/**
	 * @param int|string|WP_Error $approved    WordPress's own result.
	 * @param array               $commentdata Comment data.
	 */
	public static function filter_comment( $approved, $commentdata ) {
		if ( is_wp_error( $approved ) || 'spam' === $approved || 'trash' === $approved || 0 === $approved || '0' === $approved ) {
			return $approved; // Already held or worse; nothing to add.
		}
		$api_key = (string) get_option( self::OPTION_KEY, '' );
		if ( '' === $api_key ) {
			return $approved; // No key: the plugin does nothing and contacts nobody.
		}
		$type = isset( $commentdata['comment_type'] ) ? $commentdata['comment_type'] : '';
		if ( '' !== $type && 'comment' !== $type ) {
			return $approved; // Pingbacks, trackbacks and other types are left alone.
		}
		$text = isset( $commentdata['comment_content'] ) ? trim( (string) $commentdata['comment_content'] ) : '';
		if ( '' === $text ) {
			return $approved;
		}
		$settings = self::settings();
		if ( ! empty( $settings['skip_moderators'] ) && ! empty( $commentdata['user_id'] ) && user_can( (int) $commentdata['user_id'], 'moderate_comments' ) ) {
			return $approved;
		}

		$identity = NMCM_Decision::identity( $commentdata );
		if ( array_key_exists( $identity, self::$answers ) ) {
			$decision = self::$answers[ $identity ];
		} else {
			// WordPress adds slashes to comment fields; the API gets the text as the commenter typed it.
			try {
				$decision = NMCM_Client::check( wp_unslash( $text ), $api_key );
			} catch ( Throwable $e ) {
				// A fault here must never stop the comment from being saved.
				$decision = new WP_Error( 'nmcm_fault', __( 'The check stopped with an error.', 'neomechanical-comment-moderation' ) );
			}
			self::$answers[ $identity ] = $decision;
			if ( is_wp_error( $decision ) ) {
				update_option( self::OPTION_ERROR, array( 'message' => $decision->get_error_message(), 'time' => time() ), false );
			} else {
				delete_option( self::OPTION_ERROR );
			}
		}
		if ( is_wp_error( $decision ) ) {
			return $approved; // Fail open.
		}

		$result = NMCM_Decision::evaluate( $decision, $settings );
		return NMCM_Decision::resolve( $approved, $result['flag'], $settings['action'] );
	}

	public static function error_notice() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$error = get_option( self::OPTION_ERROR );
		if ( ! is_array( $error ) || empty( $error['message'] ) ) {
			return;
		}
		$url = wp_nonce_url( admin_url( 'admin-post.php?action=nmcm_dismiss' ), 'nmcm_dismiss' );
		printf(
			'<div class="notice notice-warning"><p>%s %s <a href="%s">%s</a></p></div>',
			esc_html__( 'Neomechanical Comment Moderation could not check the last comment, so WordPress handled it as usual:', 'neomechanical-comment-moderation' ),
			esc_html( $error['message'] ),
			esc_url( $url ),
			esc_html__( 'Dismiss', 'neomechanical-comment-moderation' )
		);
	}

	public static function dismiss_error() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You do not have permission to do this.', 'neomechanical-comment-moderation' ), '', array( 'response' => 403 ) );
		}
		check_admin_referer( 'nmcm_dismiss' );
		delete_option( self::OPTION_ERROR );
		wp_safe_redirect( wp_get_referer() ? wp_get_referer() : admin_url() );
		exit;
	}
}
