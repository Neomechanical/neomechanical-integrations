<?php
/**
 * Plugin Name:       Neomechanical Comment Moderation
 * Plugin URI:        https://github.com/Neomechanical/neomechanical-integrations/tree/main/wordpress
 * Description:       Checks new comments with the Neomechanical moderation API and holds or spam-marks the ones you choose.
 * Version:           0.2.0
 * Requires at least: 5.8
 * Requires PHP:      7.4
 * Author:            Neomechanical
 * Author URI:        https://neomechanical.com
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       neomechanical-comment-moderation
 *
 * @package neomechanical-comment-moderation
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'NMCM_VERSION', '0.2.0' );

require_once __DIR__ . '/includes/class-nmcm-decision.php';
require_once __DIR__ . '/includes/class-nmcm-client.php';
require_once __DIR__ . '/includes/class-nmcm-plugin.php';
require_once __DIR__ . '/includes/class-nmcm-settings.php';

NMCM_Plugin::init();
if ( is_admin() ) {
	NMCM_Settings::init();
	add_filter( 'plugin_action_links_' . plugin_basename( __FILE__ ), array( 'NMCM_Settings', 'action_links' ) );
}
