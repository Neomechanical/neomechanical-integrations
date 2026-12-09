# Neomechanical Comment Moderation for WordPress

A WordPress plugin that checks each new comment with the Neomechanical moderation API. The API returns a decision and a score for each category. You choose which categories count, how high a score has to be, and whether a flagged comment is held for moderation or marked as spam.

- Flagged comments show up in the normal Comments screen, under Pending or Spam.
- The plugin only makes WordPress stricter. A comment WordPress already holds, marks as spam or trashes is left as it is, and the plugin never approves one.
- Logged-in users who can moderate comments are skipped by default. Pingbacks and trackbacks are not sent.
- If the API is slow (3 second limit), down, or refuses the key, the comment follows WordPress's normal rules and an admin notice shows the last error.
- Nothing is sent until you save an API key.

You need a Neomechanical API key. Pricing: https://neomechanical.com/pricing. Docs: https://neomechanical.com/docs.

## Install from the zip

Needs WordPress 5.8 or newer and PHP 7.4 or newer.

1. Build the zip (below), or download it if one is attached to a release.
2. In WordPress, open Plugins, Add New Plugin, Upload Plugin, choose `neomechanical-comment-moderation-0.1.0.zip` and install it.
3. Activate it.
4. Open Settings, Comment Moderation, paste your API key and save.

## Settings

- **API key**: your Neomechanical key. Tick "Remove the saved key" to delete it.
- **Categories**: which categories can flag a comment (harassment, hate, sexual, self-harm, violence, scam, spam, illicit and some sub-categories).
- **Threshold**: the score, from 0 to 1, at which a chosen category flags a comment. Try it on your own comments before you rely on it.
- **Action**: hold the flagged comment for moderation, or mark it as spam.
- **Act on the API's decision**: also flag comments the API itself marks as blocked.
- **Moderators**: skipped by default.

Deleting the plugin removes its settings and the saved key from your database.

## Privacy

When a visitor submits a comment, the text of the comment (the first 10,000 characters) is sent to the Neomechanical moderation API at `https://api.neomechanical.com/v1/events`, together with your API key in the authorization header, a random one-time identifier, and the User-Agent `NeomechanicalCommentModeration/<version>`.

Not sent: your site's address, the commenter's name, email address, IP address or user id. The request asks Neomechanical to keep the check without the comment text. As with any web request, your server's IP address reaches Neomechanical, and its server logs keep it for 15 days. The plugin loads no scripts or styles from other sites and does not track visitors.

Terms: https://neomechanical.com/terms. Privacy policy: https://neomechanical.com/privacy.

## Develop

The code is in `neomechanical-comment-moderation/`. The decision logic has no WordPress dependency, so its tests run in plain PHP:

```sh
cd neomechanical-comment-moderation
for f in $(find . -name '*.php'); do php -l "$f"; done
php tests/decision-test.php
bash tests/e2e/run.sh   # real WordPress on PHP's own server + SQLite, mock API; needs only php, curl, unzip
```

Tested on 9 Dec 2026 in a fresh WordPress 7.2 (PHP 8.5, no Docker): `tests/e2e/run.sh` passed 22 of 22 (15 comment-path checks, 7 admin checks), with no PHP warning from the plugin. `Tested up to` in `readme.txt` is 7.2. It has not been run against the real API: no key was used.

## Build the zip

```sh
rm -f neomechanical-comment-moderation-0.1.0.zip
zip -r neomechanical-comment-moderation-0.1.0.zip neomechanical-comment-moderation -x '*/tests/*' '*.DS_Store'
```

The zip opens with the plugin folder as its top level and leaves the tests out.

## Licence

GPL-2.0-or-later.
