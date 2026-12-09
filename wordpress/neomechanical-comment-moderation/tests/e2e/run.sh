#!/usr/bin/env bash
# End-to-end run of the plugin in a real, local WordPress (PHP's own server + SQLite: no Docker, no MySQL, no account).
# Downloads WordPress and the SQLite integration plugin from wordpress.org into $WORK (default: a temp folder).
# The API is replaced by tests/e2e/mock-api.php, so no key is used and nobody is contacted.
#   bash tests/e2e/run.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PLUGIN="$(cd "$HERE/../.." && pwd)"
WORK="${WORK:-$(mktemp -d)}"
PORT="${PORT:-8099}"
export WP_DIR="$WORK/wordpress"
if [ ! -d "$WP_DIR" ]; then
  curl -fsSL https://wordpress.org/latest.tar.gz | tar xz -C "$WORK"
  curl -fsSL -o "$WORK/sq.zip" https://downloads.wordpress.org/plugin/sqlite-database-integration.latest-stable.zip
  unzip -q "$WORK/sq.zip" -d "$WP_DIR/wp-content/plugins/"
  SQ="$WP_DIR/wp-content/plugins/sqlite-database-integration"
  sed -e "s#{SQLITE_IMPLEMENTATION_FOLDER_PATH}#$SQ#" -e 's#{SQLITE_PLUGIN}#sqlite-database-integration/load.php#' "$SQ/db.copy" > "$WP_DIR/wp-content/db.php"
  mkdir -p "$WP_DIR/wp-content/mu-plugins" "$WP_DIR/wp-content/database"
  cat > "$WP_DIR/wp-config.php" <<'PHP'
<?php
define('DB_NAME','x');define('DB_USER','x');define('DB_PASSWORD','x');define('DB_HOST','x');
define('WP_DEBUG',true);define('WP_DEBUG_LOG',true);define('WP_DEBUG_DISPLAY',false);
define('AUTH_KEY','a');define('SECURE_AUTH_KEY','a');define('LOGGED_IN_KEY','a');define('NONCE_KEY','a');define('AUTH_SALT','a');define('SECURE_AUTH_SALT','a');define('LOGGED_IN_SALT','a');define('NONCE_SALT','a');
define('WP_HOME','http://localhost:8099');define('WP_SITEURL','http://localhost:8099');
$table_prefix='wp_';
if(!defined('ABSPATH'))define('ABSPATH',__DIR__.'/');
require_once ABSPATH.'wp-settings.php';
PHP
  php -r '$_SERVER["HTTP_HOST"]="localhost:8099";$_SERVER["REQUEST_URI"]="/";$_SERVER["SERVER_NAME"]="localhost";define("WP_INSTALLING",true);require getenv("WP_DIR")."/wp-load.php";require ABSPATH."wp-admin/includes/upgrade.php";wp_install("t","admin","a@example.com",true,"","pw123456!");'
fi
ln -sfn "$PLUGIN" "$WP_DIR/wp-content/plugins/neomechanical-comment-moderation"
cp "$HERE/mock-api.php" "$WP_DIR/wp-content/mu-plugins/mock-api.php"
: > "$WP_DIR/wp-content/debug.log"
echo "== comments through WordPress"
php "$HERE/e2e.php"

echo "== settings page and privacy text, over HTTP"
php -S "127.0.0.1:$PORT" -t "$WP_DIR" >"$WORK/server.log" 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
for _ in $(seq 1 30); do curl -s -o /dev/null "http://localhost:$PORT/wp-login.php" && break; sleep 1; done
B="http://localhost:$PORT"; JAR="$WORK/cookies"; rm -f "$JAR"; FAIL=0
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1 (got $2, want $3)"; FAIL=1; fi; }
curl -s -c "$JAR" -b "$JAR" -o /dev/null -H "Cookie: wordpress_test_cookie=WP%20Cookie%20check" -d "log=admin&pwd=pw123456!&wp-submit=Log+In&testcookie=1" "$B/wp-login.php"
nonce() { curl -s -b "$JAR" "$B/wp-admin/options-general.php?page=neomechanical-comment-moderation" | grep -o 'name="_wpnonce" value="[^"]*"' | head -1 | sed 's/.*value="//;s/"//'; }
save() { curl -s -b "$JAR" -o /dev/null -w '%{http_code}' -d "option_page=nmcm_group&action=update&_wpnonce=$(nonce)&$1" "$B/wp-admin/options.php"; }
opt() { php -r '$_SERVER["HTTP_HOST"]="localhost:8099";$_SERVER["REQUEST_URI"]="/";$_SERVER["SERVER_NAME"]="localhost";require getenv("WP_DIR")."/wp-load.php";$v=get_option($argv[1]);echo json_encode($argv[2]?($v[$argv[2]]??null):$v);' "$1" "${2:-}"; }
check "settings save redirects" "$(save 'nmcm_api_key=nm_new_key_1234&nmcm_settings[action]=hold&nmcm_settings[threshold]=0.5&nmcm_settings[categories][]=hate&nmcm_settings[categories][]=bogus')" 302
check "key saved" "$(opt nmcm_api_key)" '"nm_new_key_1234"'
check "unknown category dropped" "$(opt nmcm_settings categories)" '["hate"]'
save 'nmcm_api_key=&nmcm_settings[action]=spam' >/dev/null
check "blank field keeps the key" "$(opt nmcm_api_key)" '"nm_new_key_1234"'
save 'nmcm_api_key=&nmcm_remove_key=1&nmcm_settings[action]=spam' >/dev/null
check "remove box clears the key" "$(opt nmcm_api_key)" '""'
check "privacy guide carries the suggested text" "$(curl -s -b "$JAR" "$B/wp-admin/privacy-policy-guide.php" | grep -c 'Comments checked by Neomechanical' | sed 's/^0$/0/;s/^[1-9].*/1/')" 1
PLUGIN_WARN="$(grep -c 'neomechanical-comment-moderation' "$WP_DIR/wp-content/debug.log" || true)"
check "no PHP warning from the plugin" "$PLUGIN_WARN" 0
exit $FAIL
