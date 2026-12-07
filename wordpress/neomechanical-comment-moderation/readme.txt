=== Neomechanical Comment Moderation ===
Contributors: robbyradish
Tags: comments, moderation, spam, toxicity, anti-spam
Requires at least: 5.8
Tested up to: 7.1
Requires PHP: 7.4
Stable tag: 0.1.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Checks new comments with the Neomechanical moderation API and holds or marks as spam the ones you choose.

== Description ==

When a visitor posts a comment, this plugin sends the comment text to the Neomechanical moderation API. The API returns a decision and a score for each category. You choose which categories count, how high a score has to be, and whether a flagged comment is held for moderation or marked as spam.

* Held or spam-marked comments appear in the normal WordPress comments screen.
* The plugin only makes WordPress stricter. A comment WordPress already holds, marks as spam or trashes is left as it is.
* Logged-in users who can moderate comments are skipped by default.
* If the API is slow (3 second limit), down, or refuses the key, the comment follows WordPress's normal rules and an admin notice shows the last error.
* Nothing is sent until you save an API key.

Scores are Neomechanical's own, so check the threshold against your own comments before you rely on it.

You need a Neomechanical API key. See [pricing](https://neomechanical.com/pricing).

== External services ==

This plugin sends data to the Neomechanical moderation API, a paid service run by Neomechanical, at https://api.neomechanical.com/v1/events.

* **What is sent:** the text of each new comment (the first 10,000 characters), your API key in the request's authorization header, a random one-time identifier in place of a user id, and the plugin's name and version (`NeomechanicalCommentModeration/0.1.0`) as the User-Agent. Not sent: your site's address, the commenter's name, email address, IP address or user id, or anything else about the comment.
* **Your server's IP address:** as with any web request, your site's server IP address reaches Neomechanical's servers, and the server logs keep it for 15 days.
* **When:** each time a visitor submits a comment, only after you have saved an API key on the settings page. Moderators are skipped by default. Pingbacks and trackbacks are not sent.
* **What is kept:** the request asks the API to keep the check without the comment text. See the privacy policy for the rest.
* Terms of service: https://neomechanical.com/terms
* Privacy policy: https://neomechanical.com/privacy

The plugin does not track visitors, load scripts or styles from other sites, or send data anywhere else.

== Installation ==

1. Upload the plugin folder to `/wp-content/plugins/`, or install it from the Plugins screen.
2. Activate it.
3. Go to Settings, Comment Moderation, paste your API key and choose your settings.

== Frequently Asked Questions ==

= Does it slow down commenting? =

The comment waits for the API up to 3 seconds. After that, WordPress carries on as if the plugin were off.

= What happens if the API is down or my key stops working? =

Comments follow your normal WordPress discussion settings. The settings page and admin screens show a notice with the last error until you dismiss it or a check succeeds.

= Can it approve a comment WordPress would hold? =

No. It can only hold a comment or mark it as spam.

= Where do I see what was flagged? =

On the Comments screen, under Pending or Spam.

= How do I remove my data? =

Delete the plugin. Its settings and saved key are removed from your database. You can also tick "Remove the saved key" on the settings page.

== Changelog ==

= 0.1.0 =
* First release.

== Upgrade Notice ==

= 0.1.0 =
First release.
