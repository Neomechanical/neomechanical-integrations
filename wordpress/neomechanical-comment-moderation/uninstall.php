<?php
/**
 * Removes the plugin's options, on every site of a network.
 *
 * @package neomechanical-comment-moderation
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

$nmcm_sites = is_multisite() ? get_sites( array( 'fields' => 'ids', 'number' => 0 ) ) : array( 0 );
foreach ( $nmcm_sites as $nmcm_site ) {
	if ( $nmcm_site ) {
		switch_to_blog( $nmcm_site );
	}
	delete_option( 'nmcm_settings' );
	delete_option( 'nmcm_api_key' );
	delete_option( 'nmcm_last_error' );
	if ( $nmcm_site ) {
		restore_current_blog();
	}
}
