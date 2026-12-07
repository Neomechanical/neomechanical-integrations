<?php
/**
 * Removes the plugin's options.
 *
 * @package neomechanical-comment-moderation
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

delete_option( 'nmcm_settings' );
delete_option( 'nmcm_api_key' );
delete_option( 'nmcm_last_error' );
