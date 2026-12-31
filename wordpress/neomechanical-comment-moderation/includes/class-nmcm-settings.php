<?php
/**
 * Settings page (Settings API).
 *
 * @package neomechanical-comment-moderation
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class NMCM_Settings {

	const GROUP = 'nmcm_group';
	const PAGE  = 'neomechanical-comment-moderation';

	const SIGNUP_URL = 'https://neomechanical.com/signup?src=wordpress';
	const TEST_TEXT  = 'This is a test comment.';

	/** Adds a Settings link on the Plugins screen. */
	public static function action_links( $links ) {
		$url = admin_url( 'options-general.php?page=' . self::PAGE );
		array_unshift( $links, '<a href="' . esc_url( $url ) . '">' . esc_html__( 'Settings', 'neomechanical-comment-moderation' ) . '</a>' );
		return $links;
	}

	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_init', array( __CLASS__, 'register' ) );
	}

	public static function menu() {
		add_options_page(
			__( 'Neomechanical Comment Moderation', 'neomechanical-comment-moderation' ),
			__( 'Comment Moderation', 'neomechanical-comment-moderation' ),
			'manage_options',
			self::PAGE,
			array( __CLASS__, 'render' )
		);
	}

	public static function register() {
		register_setting( self::GROUP, NMCM_Plugin::OPTION_SETTINGS, array( 'type' => 'array', 'sanitize_callback' => array( __CLASS__, 'sanitize_settings' ), 'default' => NMCM_Decision::defaults() ) );
		register_setting( self::GROUP, NMCM_Plugin::OPTION_KEY, array( 'type' => 'string', 'sanitize_callback' => array( __CLASS__, 'sanitize_key_field' ), 'default' => '' ) );
	}

	public static function sanitize_key_field( $value ) {
		$old = (string) get_option( NMCM_Plugin::OPTION_KEY, '' );
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- the Settings API verified the nonce.
		if ( ! empty( $_POST['nmcm_remove_key'] ) ) {
			delete_option( NMCM_Plugin::OPTION_ERROR );
			return '';
		}
		$value = is_string( $value ) ? trim( sanitize_text_field( $value ) ) : '';
		$value = '' === $value ? $old : $value; // A blank field keeps the saved key.
		if ( $value !== $old ) {
			delete_option( NMCM_Plugin::OPTION_ERROR ); // It was about the previous key.
		}
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- the Settings API verified the nonce.
		if ( ! empty( $_POST['nmcm_test'] ) ) {
			self::test_key( $value );
		}
		return $value;
	}

	/** Sends one fixed test sentence with the key and reports the result on the settings page. */
	private static function test_key( $key ) {
		static $done = false; // WordPress sanitises an option twice the first time it is saved.
		if ( $done || ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$done = true;
		$type = 'error';
		if ( '' === $key ) {
			$message = __( 'There is no key to test. Paste your key first.', 'neomechanical-comment-moderation' );
		} else {
			try {
				$result = NMCM_Client::check( self::TEST_TEXT, $key );
			} catch ( Throwable $e ) {
				// A fault here must never stop the settings from being saved.
				$result = new WP_Error( 'nmcm_fault', __( 'The check stopped with an error.', 'neomechanical-comment-moderation' ) );
			}
			if ( is_wp_error( $result ) && in_array( $result->get_error_code(), array( 'nmcm_unreachable', 'nmcm_server' ), true ) ) {
				$message = __( 'The key was saved, but not tested, because the API could not be reached. Try again in a few minutes.', 'neomechanical-comment-moderation' ) . ' ' . $result->get_error_message();
			} elseif ( is_wp_error( $result ) ) {
				$message = __( 'The key was saved, but the test did not pass.', 'neomechanical-comment-moderation' ) . ' ' . $result->get_error_message();
			} else {
				$type    = 'success';
				$message = __( 'The key works. New comments will be checked.', 'neomechanical-comment-moderation' );
				delete_option( NMCM_Plugin::OPTION_ERROR );
			}
		}
		add_settings_error( NMCM_Plugin::OPTION_KEY, 'nmcm_test', esc_html( $message ), $type );
	}

	public static function sanitize_settings( $input ) {
		$input   = is_array( $input ) ? $input : array();
		$allowed = NMCM_Decision::category_keys();
		$cats    = isset( $input['categories'] ) && is_array( $input['categories'] ) ? array_map( 'sanitize_text_field', $input['categories'] ) : array();
		return array(
			'action'          => ( isset( $input['action'] ) && 'spam' === $input['action'] ) ? 'spam' : 'hold',
			'threshold'       => NMCM_Decision::clean_threshold( isset( $input['threshold'] ) ? $input['threshold'] : 0.7 ),
			'categories'      => array_values( array_intersect( $allowed, $cats ) ),
			'act_on_decision' => ! empty( $input['act_on_decision'] ),
			'skip_moderators' => ! empty( $input['skip_moderators'] ),
		);
	}

	private static function category_label( $key ) {
		$labels = array(
			'harassment'             => __( 'Harassment', 'neomechanical-comment-moderation' ),
			'harassment/threatening' => __( 'Harassment with threats', 'neomechanical-comment-moderation' ),
			'hate'                   => __( 'Hate', 'neomechanical-comment-moderation' ),
			'hate/threatening'       => __( 'Hate with threats', 'neomechanical-comment-moderation' ),
			'sexual'                 => __( 'Sexual content', 'neomechanical-comment-moderation' ),
			'self-harm'              => __( 'Self-harm', 'neomechanical-comment-moderation' ),
			'violence'               => __( 'Violence', 'neomechanical-comment-moderation' ),
			'scam'                   => __( 'Scams', 'neomechanical-comment-moderation' ),
			'spam'                   => __( 'Spam', 'neomechanical-comment-moderation' ),
			'illicit'                => __( 'Illicit activity', 'neomechanical-comment-moderation' ),
		);
		return isset( $labels[ $key ] ) ? $labels[ $key ] : $key;
	}

	public static function render() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$s   = NMCM_Plugin::settings();
		$key = (string) get_option( NMCM_Plugin::OPTION_KEY, '' );
		$o   = NMCM_Plugin::OPTION_SETTINGS;
		?>
		<div class="wrap">
			<h1><?php echo esc_html( get_admin_page_title() ); ?></h1>
			<?php if ( '' === $key ) : ?>
				<ol>
					<li><a href="<?php echo esc_url( self::SIGNUP_URL ); ?>" target="_blank" rel="noopener noreferrer"><?php esc_html_e( 'Get a free API key', 'neomechanical-comment-moderation' ); ?></a>. <?php esc_html_e( 'Sign up with a code sent to your email. No card needed.', 'neomechanical-comment-moderation' ); ?></li>
					<li><?php esc_html_e( 'Paste the key below and press "Save and test key".', 'neomechanical-comment-moderation' ); ?></li>
				</ol>
			<?php endif; ?>
			<p>
				<?php esc_html_e( 'New comments are sent to the Neomechanical API once you save an API key. Sent: the comment text (the first 10,000 characters), your API key, a random one-time identifier and the plugin name and version as the User-Agent. Not sent: your site address, or the name, email address, IP address or user id of the commenter. As with any web request, the IP address of your server reaches Neomechanical, whose server logs keep it for 15 days. Without a key, nothing is sent.', 'neomechanical-comment-moderation' ); ?>
				<a href="https://neomechanical.com/pricing"><?php esc_html_e( 'Pricing', 'neomechanical-comment-moderation' ); ?></a> ·
				<a href="https://neomechanical.com/terms"><?php esc_html_e( 'Terms', 'neomechanical-comment-moderation' ); ?></a> ·
				<a href="https://neomechanical.com/privacy"><?php esc_html_e( 'Privacy', 'neomechanical-comment-moderation' ); ?></a>
			</p>
			<form method="post" action="options.php">
				<?php settings_fields( self::GROUP ); ?>
				<?php // The first submit button is the one the Enter key presses: it must save, not test. ?>
				<input type="submit" class="screen-reader-text" tabindex="-1" aria-hidden="true" value="<?php esc_attr_e( 'Save Changes', 'neomechanical-comment-moderation' ); ?>" />
				<table class="form-table" role="presentation">
					<tr>
						<th scope="row"><label for="nmcm_api_key"><?php esc_html_e( 'API key', 'neomechanical-comment-moderation' ); ?></label></th>
						<td>
							<input type="password" id="nmcm_api_key" name="<?php echo esc_attr( NMCM_Plugin::OPTION_KEY ); ?>" value="" class="regular-text" autocomplete="off"
								placeholder="<?php echo esc_attr( '' === $key ? '' : '••••••••' . substr( $key, -4 ) ); ?>" />
							<p class="description"><?php esc_html_e( 'Leave blank to keep the saved key.', 'neomechanical-comment-moderation' ); ?></p>
							<p><button type="submit" name="nmcm_test" value="1" class="button button-secondary"><?php esc_html_e( 'Save and test key', 'neomechanical-comment-moderation' ); ?></button></p>
							<p class="description"><?php esc_html_e( 'The test sends one fixed sentence to the API and uses one check.', 'neomechanical-comment-moderation' ); ?></p>
							<?php if ( '' !== $key ) : ?>
								<label><input type="checkbox" name="nmcm_remove_key" value="1" /> <?php esc_html_e( 'Remove the saved key', 'neomechanical-comment-moderation' ); ?></label>
							<?php endif; ?>
						</td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'When a comment is flagged', 'neomechanical-comment-moderation' ); ?></th>
						<td>
							<label><input type="radio" name="<?php echo esc_attr( $o ); ?>[action]" value="hold" <?php checked( $s['action'], 'hold' ); ?> /> <?php esc_html_e( 'Hold it for moderation', 'neomechanical-comment-moderation' ); ?></label><br />
							<label><input type="radio" name="<?php echo esc_attr( $o ); ?>[action]" value="spam" <?php checked( $s['action'], 'spam' ); ?> /> <?php esc_html_e( 'Mark it as spam', 'neomechanical-comment-moderation' ); ?></label>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="nmcm_threshold"><?php esc_html_e( 'Score threshold', 'neomechanical-comment-moderation' ); ?></label></th>
						<td>
							<input type="number" id="nmcm_threshold" name="<?php echo esc_attr( $o ); ?>[threshold]" value="<?php echo esc_attr( $s['threshold'] ); ?>" min="0" max="1" step="0.05" />
							<p class="description"><?php esc_html_e( 'A comment is flagged when any category below, or any of its sub-categories, scores at or above this number (0 to 1). Lower flags more.', 'neomechanical-comment-moderation' ); ?></p>
						</td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Categories', 'neomechanical-comment-moderation' ); ?></th>
						<td>
							<?php foreach ( NMCM_Decision::category_keys() as $cat ) : ?>
								<label><input type="checkbox" name="<?php echo esc_attr( $o ); ?>[categories][]" value="<?php echo esc_attr( $cat ); ?>" <?php checked( in_array( $cat, (array) $s['categories'], true ) ); ?> /> <?php echo esc_html( self::category_label( $cat ) ); ?></label><br />
							<?php endforeach; ?>
						</td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'The API\'s own decision', 'neomechanical-comment-moderation' ); ?></th>
						<td>
							<label><input type="checkbox" name="<?php echo esc_attr( $o ); ?>[act_on_decision]" value="1" <?php checked( ! empty( $s['act_on_decision'] ) ); ?> /> <?php esc_html_e( 'Also flag a comment when the API marks it as blocked', 'neomechanical-comment-moderation' ); ?></label>
						</td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Moderators', 'neomechanical-comment-moderation' ); ?></th>
						<td>
							<label><input type="checkbox" name="<?php echo esc_attr( $o ); ?>[skip_moderators]" value="1" <?php checked( ! empty( $s['skip_moderators'] ) ); ?> /> <?php esc_html_e( 'Skip comments from logged-in users who can moderate comments', 'neomechanical-comment-moderation' ); ?></label>
						</td>
					</tr>
				</table>
				<?php submit_button(); ?>
			</form>
		</div>
		<?php
	}
}
