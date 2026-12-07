<?php
// Plain PHP, no WordPress: php tests/decision-test.php
define( 'ABSPATH', __DIR__ . '/' );
require __DIR__ . '/../includes/class-nmcm-decision.php';

$fail = 0; $n = 0;
function check( $name, $got, $want ) {
	global $fail, $n;
	$n++;
	if ( $got !== $want ) { $fail++; echo "FAIL $name: got " . var_export( $got, true ) . " want " . var_export( $want, true ) . "\n"; }
}
$s = array( 'threshold' => 0.7, 'categories' => array( 'harassment', 'spam' ), 'act_on_decision' => true );

check( 'clean', NMCM_Decision::evaluate( array( 'status' => 'clean', 'categories' => array( 'harassment' => 0.1 ) ), $s )['flag'], false );
check( 'blocked', NMCM_Decision::evaluate( array( 'status' => 'blocked', 'categories' => array() ), $s )['reason'], 'decision_blocked' );
check( 'blocked ignored when off', NMCM_Decision::evaluate( array( 'status' => 'blocked', 'categories' => array() ), array_merge( $s, array( 'act_on_decision' => false ) ) )['flag'], false );
check( 'category over', NMCM_Decision::evaluate( array( 'status' => 'review', 'categories' => array( 'spam' => 0.7 ) ), $s )['reason'], 'category:spam' );
check( 'category not picked', NMCM_Decision::evaluate( array( 'status' => 'clean', 'categories' => array( 'hate' => 0.99 ) ), $s )['flag'], false );
check( 'string score', NMCM_Decision::evaluate( array( 'categories' => array( 'spam' => '0.9' ) ), $s )['flag'], true );
check( 'junk decision', NMCM_Decision::evaluate( 'x', $s )['flag'], false );
check( 'missing categories', NMCM_Decision::evaluate( array( 'status' => 'clean' ), $s )['flag'], false );

check( 'picked parent matches sub-category', NMCM_Decision::evaluate( array( 'categories' => array( 'harassment/threatening' => 0.8 ) ), $s )['reason'], 'category:harassment/threatening' );
check( 'sub-category below threshold', NMCM_Decision::evaluate( array( 'categories' => array( 'harassment/threatening' => 0.2 ) ), $s )['flag'], false );
check( 'prefix without slash does not match', NMCM_Decision::evaluate( array( 'categories' => array( 'spammy' => 0.99 ) ), $s )['flag'], false );
check( 'picked sub-category does not match its parent', NMCM_Decision::evaluate( array( 'categories' => array( 'hate' => 0.99 ) ), array_merge( $s, array( 'categories' => array( 'hate/threatening' ) ) ) )['flag'], false );

check( 'resolve not flagged', NMCM_Decision::resolve( 1, false, 'hold' ), 1 );
check( 'resolve hold', NMCM_Decision::resolve( 1, true, 'hold' ), 0 );
check( 'resolve spam', NMCM_Decision::resolve( 1, true, 'spam' ), 'spam' );
check( 'resolve keeps spam', NMCM_Decision::resolve( 'spam', true, 'hold' ), 'spam' );
check( 'resolve keeps trash', NMCM_Decision::resolve( 'trash', true, 'hold' ), 'trash' );
check( 'clamp high', NMCM_Decision::clean_threshold( 5 ), 1.0 );
check( 'clamp junk', NMCM_Decision::clean_threshold( 'abc' ), 0.7 );
check( 'clamp low', NMCM_Decision::clean_threshold( -1 ), 0.0 );

check( 'one key for & and &amp; in the email', NMCM_Decision::identity( array( 'comment_post_ID' => 5, 'comment_author_email' => 'a&b@example.com', 'comment_date_gmt' => '2026-12-07 10:00:00' ) ), NMCM_Decision::identity( array( 'comment_post_ID' => 5, 'comment_author_email' => 'a&amp;b@example.com', 'comment_date_gmt' => '2026-12-07 10:00:00' ) ) );
check( 'another email gives another key', NMCM_Decision::identity( array( 'comment_author_email' => 'a@example.com' ) ) !== NMCM_Decision::identity( array( 'comment_author_email' => 'b@example.com' ) ), true );
check( 'another post gives another key', NMCM_Decision::identity( array( 'comment_post_ID' => 1 ) ) !== NMCM_Decision::identity( array( 'comment_post_ID' => 2 ) ), true );

echo $fail ? "$fail of $n failed\n" : "all $n passed\n";
exit( $fail ? 1 : 0 );
