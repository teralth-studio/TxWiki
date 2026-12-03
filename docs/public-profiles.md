# Public profiles — UPDATE 17

The public profile lives at `/user/:id`. Its sections have their own reloadable URLs: `/profile`, `/feed`, `/activity`, `/followers` and `/following` below that user path. The default URL shows profile information and the biography, with the available sections in the navigation. The `user` route prefix is reserved.

Users configure publication under **My account → Public profile**. Profiles start private. The account owner can preview a private profile; everyone else receives the same not-found response used for nonexistent profiles. Email, full name, join date, presence and activity are hidden by default. Separate switches control avatar, role and follower visibility. These preferences govern the public profile; they do not remove authorship already displayed on documentation pages or text deliberately published in the biography/feed.

The biography editor uses local TinyMCE with basic formatting, colors, links, images, lists and tables. Documentation-specific blocks and authoring tools are unavailable. The server sanitizes saved and public biography HTML independently of the editor. Feed messages are plain text and are escaped when displayed.

Banner and biography uploads accept raster JPEG, PNG and WebP images up to 5 MB and 20 million input pixels. The server checks signatures and decoded formats, strips metadata by re-encoding to WebP and bounds concurrent processing. Banners are resized to fit 1600 × 480 pixels; biography images fit within 1200 × 1200. Binary image data is stored in `profile_images`, so it is included in the existing database backup and restore process. Image endpoints enforce profile visibility for every request and do not cache private responses. The account limit is 30 stored profile images, including the banner.

Feed permissions are enforced server-side:

- **Nobody (only me):** only the profile owner may post or reply.
- **All users:** verified signed-in accounts may participate.
- **Only users I follow:** the owner and accounts followed by the owner may participate.

Replies belong to a root post on the same profile, with a maximum of 50 replies per thread. Messages are limited to 2,000 characters. Authors can delete their own messages; the profile owner can moderate all messages on their feed. Removing a root post also removes its replies. Posts and relationship lists are paginated in groups of ten. Private accounts are anonymized in public follower lists; the owner of a following list can still remove their own relationships, including when the followed profile has become private.

Presence and activity are opt-in. The server records only coarse, allowlisted actions after successful requests: reading documentation, viewing a profile, updating a profile, editing documentation and managing settings. It does not publish request URLs, document contents, IP addresses, email addresses, authentication details or administrator logs. Repeated identical actions are debounced for a minute; activity history retains 200 recent entries. Turning the switch off immediately blocks the activity endpoint and removes its public tab. Dates use the site's configured time zone.

The **Last edited by** author chip links to `/user/:id`; system entries without a valid author ID remain plain text. Profile URLs retain their ID when a username changes.

Under **My account → Profile settings**, usernames may change once every 30 days. The date comes from the server and is stored separately from public preferences. User-row locking makes simultaneous rename requests atomic. Saving an unchanged username does not restart the waiting period, and other profile fields remain editable. Existing accounts can make their first change immediately; future availability is displayed in the configured time zone. Administrative account-management controls remain separate.

Installation schemas, startup repair and single-statement updater migrations create all required tables. Existing authentication, 2FA/passkeys, CSRF, rate limits, account verification and password-rotation protections remain in force. No signed release or deployment is created by this implementation.
