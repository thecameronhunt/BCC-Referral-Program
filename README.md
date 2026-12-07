# Brick Church Cards Referral League

Self-service signup and private scorecards for the existing unlisted Squarespace page at /referral-league. Supabase verifies the email. The referral Edge Function reserves one uppercase code per verified owner, creates the matching 10% Squarespace discount, and checks it before showing it. Email holders can sign back in. Existing invite holders can continue using their key or link it to their verified email.

## Deploy

1. Apply both migrations to the linked Supabase project and deploy the referral function using supabase functions deploy referral. Its gateway JWT check is disabled intentionally. The handler verifies the email session with Auth for all account operations, checks the private key for invite access and validates a separate scheduler token for refreshes. No browser has table access.
2. Set SQUARESPACE_API_KEY in Supabase Edge Function secrets. Grant Discounts write, Orders read and Transactions read on the Brick Church Cards store. No API keys, private rosters, or order exports belong in GitHub.
3. In Supabase Auth enable email signup and email confirmation. Configure a BCC-verified custom SMTP sender. In both the Confirm signup and Magic Link email templates include the one-time code using {{ .Token }}. The page accepts the code directly, including when the email opens on another device.
4. With Node 22+ run node tools/legacy.mjs /path/to/private/roster.json locally and execute the output only in the project's private SQL editor. It sets per-invite verifiers and aliases without uploading the sign-in keys. Do not commit the output.
5. Run node --test and node tools/build.mjs. The latter builds dist/page-header.txt for the existing page's header code injection and dist/edge.ts as a standalone dashboard deployment option. Keep the current published page header for rollback and retain the existing Not Linked and search visibility settings.
6. Trigger the scheduled refresh by executing the SQL command stored in cron.job for bcc-referral-refresh in the SQL editor. Check net._http_response for HTTP 200 and confirm the bcc_snapshots review timestamp and totals against an order export. Confirm one existing invite and a verified signup through an authorized test email. Verify 10% in the cart without completing a purchase. Only then replace the old page header and retire its old publishing task.

## Rules and operation

Self-service signup screens the chosen code before reserving it or contacting Squarespace. The server checks common English profanity and slurs, including common digit substitutions and repeated letters. Rejected choices leave the verified session available for another attempt. Existing codes and private invites are unchanged. Maintain the word lists in `supabase/functions/referral/league.mjs` and add a test for each reported miss or false positive.

The first five paid, unrefunded orders per normalized shopper email earn one point each across all codes each Nashville calendar quarter. A sixth order counts toward transactions. An identified self-purchase counts as a transaction and awards no points. Ten points opens the leaderboard. Ties go to the first to reach the tied score, then code. Scores rebuild daily at 12:17 UTC. The first successful run in a new month preserves the previous month's standings based on orders and refunds visible at that run. Review results before awarding prizes. Money and prizes are never distributed automatically.

The pilot rebuild reads paginated orders and payment documents in memory and persists only aggregate results and member records. If a full refresh exceeds the Edge Function limits as order volume grows, move ingestion to a paginated background worker. Failed or incomplete runs leave the prior live snapshot intact. Monitor daily timestamps. Supabase Free projects may pause, and public signup requires custom SMTP. Reserve the four existing shopping codes and keep the legacy page live until cutover is verified.


## Private owner dashboard

Open https://www.brickchurchcards.com/referral-league#owner and sign in by email. The Edge Function checks the verified account ID against bcc_dashboard_owners before fetching any owner report. A private invite grants access only to its scorecard. The roster includes every active code. Official ranks use normal league tiebreaks, provisional ties share a position, and zero-point codes are unplaced. A missing snapshot stays marked as pending. No buyer details, email addresses or sign-in keys are included in the dashboard response.
