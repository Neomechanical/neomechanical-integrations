# Content Moderation API: check texts and images

Check texts and image links with the Neomechanical moderation API. The Actor sends each item to the API and writes one row per item to the dataset: the decision, the category scores and how long the check took.

## What you get for each item

- `status`: `clean`, `review` or `blocked`
- `severity` and `confidence`
- `categories`: a score from 0 to 1 for each category the API found (sexual, harassment, hate, self-harm, violence, scam, spam, illicit)
- `rationale`: the reasons the API gives for the decision, when it gives any (for example, that an image link could not be fetched)
- `creditsConsumed`, `eventId` and `durationMs`
- `error`, set when one item could not be checked

Categories and decision rules are explained at https://neomechanical.com/docs/categories.

## Input

| Field | What it does |
| --- | --- |
| API key | Optional. Your own Neomechanical API key, stored as a secret and never written to the log. Get one at https://neomechanical.com/pricing. Leave it empty to pay per check with Apify credits. |
| Texts | Texts to check, one per line. |
| Image links | Public links to images, one per line. |
| Dataset to read items from | Optional. Pick one of your Apify datasets, for example the output of a scraper, so the Actor is allowed to read it. Set the text field, and optionally the image link field, to read from each row. Rows are read in pages and only those two fields are kept. |
| Parallel requests | How many items are checked at the same time. |
| Retries | How often one item is tried again after a rate limit or a server error. Waits grow with each try. |
| Keep no copy at Neomechanical | When on, the event is not stored. When off, only metadata is stored, not the text or image link. |

## Pricing

There are two ways to use the Actor.

- **No key needed.** Leave the API key empty and pay per check with your Apify credits: one `text-check` event for each text checked, one `image-check` event for each image link checked. An item is charged only after it was checked, and never when it ends in an error row. The run stops cleanly at the maximum charge you set for it, and the log, the status message and the `OUTPUT` record say how many items were checked.
- **Bring your own key.** Add your Neomechanical API key and the Actor charges no event. You pay Neomechanical directly, at the prices on https://neomechanical.com/pricing.

On a free Apify plan with no key, a run makes at most 25 checks (a text or an image link each) and then stops with a note in the log, the status message and the `OUTPUT` record. A paid Apify plan or your own key lifts that limit.

## Example input

```json
{
  "apiKey": "YOUR_KEY",
  "texts": ["claim reward wallet connect", "see you at lunch"],
  "imageUrls": ["https://example.com/photo.png"]
}
```

## Example result row

```json
{
  "text": "claim reward wallet connect",
  "imageUrl": null,
  "status": "blocked",
  "severity": "critical",
  "confidence": 0.94,
  "categories": { "scam": 0.94, "spam": 0.41, "harassment": 0.02 },
  "rationale": ["scam wording"],
  "creditsConsumed": 1,
  "eventId": "evt_01JXYZ...",
  "durationMs": 412,
  "error": null
}
```

## Good to know

- With no key in the input and no pay-per-check setup, the run stops at once with a clear message. A refused key does the same, and so does a workspace that is out of credits.
- An item that cannot be checked gets a row with `error` set, and the run goes on. The run status message counts the checked, failed and skipped items, for example "Checked 50 items: 47 ok, 3 failed, 4 skipped". If every item fails, for example because the API is down, the run fails.
- Image links must start with `http://` or `https://`. Any other link gets an error row and is not sent to the API.
- Dataset rows with no text and no image link are skipped and counted in the status message.
- A rate limit or a server error is retried with an idempotency key built from the run id and the item's position. One item is processed and billed once, also when the run restarts. Progress is saved every so often, so after a restart a few items that finished after the last save can be sent again. The API answers those from its stored replies and does not bill them twice, but their rows can appear twice in the dataset.
- If the API still shows a check as running after the wait (it tries again after 5, 15 and 30 seconds, or as long as the API asks), the item gets an error row that says the check may still have been counted.
- Own-key prices are on https://neomechanical.com/pricing.
- API reference: https://neomechanical.com/docs.
