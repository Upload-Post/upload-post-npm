# Changelog

## 2.38.0

LinkedIn Ads: run ads on your own LinkedIn ad account (LinkedIn charges the spend;
Upload-Post never does). Only additions: no existing method changes its name,
arguments or result.

### Added

- 57 methods under "LinkedIn Ads":
  - Connection and account: `startLinkedinAdsConnection`,
    `listLinkedinAdsGrantAccounts`, `connectLinkedinAdsAccount`,
    `listLinkedinAdsAccounts`, `disconnectLinkedinAdsAccount`,
    `getLinkedinAdsAccount`, `updateLinkedinAdsAccount`,
    `listLinkedinAdsAccountUsers`, `setLinkedinAdsAccountUser`,
    `removeLinkedinAdsAccountUser`.
  - Boost a post of a Page in one call: `boostLinkedinAdsPost`.
  - Campaign groups, campaigns and creatives: `list*`, `get*`, `create*`, `update*`,
    `pause*`, `resume*`, `archive*`, `delete*` and `get*Insights` of
    `LinkedinAdsCampaignGroup`, `LinkedinAdsCampaign` and `LinkedinAdsCreative`.
  - Targeting and bids: `listLinkedinAdsTargetingFacets`,
    `searchLinkedinAdsTargetingEntities`, `countLinkedinAdsAudience`,
    `getLinkedinAdsBudgetPricing`.
  - Pages, posts and images: `listLinkedinAdsPages`, `listLinkedinAdsPagePosts`,
    `createLinkedinAdsPost`, `uploadLinkedinAdsImage` (a file or `imageUrl`).
  - Metrics: `getLinkedinAdsInsights`.
  - Lead forms and leads: `listLinkedinAdsLeadForms`, `getLinkedinAdsLeadForm`,
    `createLinkedinAdsLeadForm`, `updateLinkedinAdsLeadForm`, `listLinkedinAdsLeads`.
  - Conversions: `listLinkedinAdsConversions`, `createLinkedinAdsConversion`,
    `updateLinkedinAdsConversion`, `associateLinkedinAdsConversion`,
    `sendLinkedinAdsConversionEvents`.
- LinkedIn Ads has its own sign-in: connecting or disconnecting it never touches the
  LinkedIn connection used to publish.
- Everything is created as a draft unless you send another status. Campaign groups,
  campaigns, creatives, lead forms and conversions take LinkedIn's own field names
  (`runSchedule`, `targetingCriteria`...) and the SDK sends them as they are, also the
  ones it does not list.
- The ad account is chosen per call with `accountId` or `profileUsername`.
- Deletes need `confirm: true`. No write is retried: `write_outcome_unknown` means
  that LinkedIn did not confirm the change, so check Campaign Manager before
  repeating it.
- README section "LinkedIn Ads".
- codegen/openapi.json gets only the LinkedIn Ads paths, their tag and their
  components. codegen/generate.py reads "extra_fields" of sdk-map.json: body fields
  the API takes and the spec does not list yet.

## 2.37.0

### Added

- `threadsIsMadeWithAi` on `upload()`, `uploadPhotos()` and `uploadText()`: adds
  Threads' "AI info" label to the post (API field `threads_is_made_with_ai`), on
  text, image, video and carousel posts. The SDK dropped the field until now.
  `false` turns the label off on Threads when the post also carries
  `is_ai_generated`. A ghost post cannot carry it.

### Changed

- `sendDm()` documents media on Instagram, which it already sent: `attachments` is
  one file or up to 10, `{ type: 'image' | 'video' | 'audio' | 'file', url }`, with
  or without `message`.

## 2.36.0

X Ads: run ads on your own X (Twitter) ad account (X charges the spend;
Upload-Post never does). Only additions: no existing method changes its name,
arguments or result.

### Added

- 41 methods under "X Ads":
  - Connection and account: `startXAdsConnection`, `listXAdsGrantAccounts`,
    `connectXAdsAccount`, `listXAdsAccounts`, `disconnectXAdsAccount`,
    `getXAdsAccount`, `getXAdsAccountAccess`, `listXAdsFundingInstruments`,
    `listXAdsPromotableUsers`.
  - Boost a post that is already on X in one call: `boostXPost`.
  - Campaigns and line items: `list*`, `get*`, `create*`, `update*`, `pause*`,
    `resume*` and `delete*` of `XAdsCampaign` and `XAdsLineItem`.
  - Targeting: `listXAdsTargeting`, `addXAdsTargeting`, `deleteXAdsTargeting`,
    `listXAdsTargetingOptions`.
  - Posts: `listXAdsPosts`, `createXAdsPost`, `listXAdsPromotedPosts`,
    `createXAdsPromotedPosts`, `deleteXAdsPromotedPost`.
  - Metrics: `getXAdsInsights`.
  - Custom audiences and lead forms: `listXAdsAudiences`, `getXAdsAudience`,
    `createXAdsAudience`, `updateXAdsAudienceUsers`, `deleteXAdsAudience`,
    `listXAdsLeadForms`, `getXAdsLeadForm`.
- Everything is created paused unless you send `status`. The daily budget goes on
  each line item, where it is required; a campaign only takes an optional total cap.
  Money is in micros and ids are strings.
- The ad account is chosen per call with `accountId` (sent as the `account_id` query
  parameter, which the API reads like the `X-Ads-Account-Id` header) or `profileUsername`.
- Deletes need `confirm: true`. No write is retried: `write_outcome_unknown` means
  that X did not confirm the change, so check X Ads Manager before repeating it.
- TypeScript: the option fields the API empties with `null` accept it
  (`totalBudgetAmountLocalMicro`, and also `displayName` of `renameUserProfile` and
  `forwardTo` of `updatePhoneNumberVoice`).
- README section "X Ads".
- codegen/openapi.json gets only the X Ads paths, their tag and their components;
  nothing else of the newer spec. codegen/generate.py can split an operation whose
  path ends in a choice (`/{action}`) into one method per value.

## 2.35.0

### Added

- Instagram upload options on `upload()` and `uploadPhotos()`: `instagramPoll`
  (2-4 options of 1-25 characters, as a list or `{ option_a..option_d }`; the
  caption is the question), `instagramPollExtended`, `instagramCommentPrompt`
  (the caption becomes a prompt answered in the comments),
  `instagramPaidPartnership` ("Paid partnership" label) and `instagramSponsorIds`
  (up to 2 brands). Polls and prompts: one per post, feed photos, carousels and
  Reels, not Stories.
- Instagram methods: `getInstagramBusinessDiscovery(profile, username, options)`,
  `listInstagramCollaborationInvites(profile, options)`,
  `answerInstagramCollaborationInvite(profile, mediaId, accept)`,
  `listInstagramCollaborativeMedia(profile, options)`,
  `getInstagramPollResults(profile, mediaId)`,
  `listInstagramPromptResponses(profile, mediaId, options)` and
  `getInstagramCopyrightCheck(profile, mediaId)` (videos and Reels; a photo
  answers `instagram_copyright_video_only`).
- All of them need the newer Instagram connection; an account connected before it
  answers `instagram_reconnect_required` with `connect_url`: reconnect Instagram
  once. Instagram post analytics of these accounts also carry extra counters
  (`shares_count`, `saved_count`, `reposts_count`, `total_like_count`,
  `total_comments_count`, `total_views_count`).

## 2.34.0

### Added

- Instagram music on Reels: `searchInstagramAudio(profile, { audioType, q, audioId })`
  searches licensed music (`audioType: 'music'`, the default) or original sounds
  (`'original_sound'`); without `q` it returns what is trending, with `audioId`
  that audio's details.
- `upload()` options for Instagram Reels: `instagramAudioId` (the `audio_id` of a
  search result), `instagramAudioVolume` and `instagramVideoVolume` (1-100).
  Reels only. They need the current Instagram connection (`audio` in the
  Instagram account's `capabilities`); an account connected before it answers
  `instagram_reconnect_required` with `connect_url`: open it (or send a new
  connection link for the profile) to reconnect Instagram once.

## 2.33.0

### Added

- Threads (Meta approved the permissions): `searchThreadsLocations`,
  `getThreadsLocation`, `listThreadsMentions`, `searchThreadsPosts` (keyword or
  topic tag), `listThreadsRecentSearches`, `lookupThreadsProfile`,
  `listThreadsProfilePosts`, `getThreadsGeoGatingEligibility` and
  `listThreadsPendingReplies`.
- Threads upload fields on `upload`, `uploadPhotos` and `uploadText`:
  `threadsLocationId` (tag a place), `threadsShareToInstagram` and
  `threadsShareToInstagramDarkMode` (also share to the Instagram Story),
  `threadsEnableReplyApprovals` (replies wait for approval) and
  `threadsAllowlistedCountryCodes` (geo-gating; an array or `'US,CA'`).
- `commentAction()` takes `approve` and `ignore` for pending Threads replies.

### Changed

- `unpublishPost()` and `deleteComment()` document Threads: delete a post or a
  reply of the account by its numeric media id (100 deletes per account and 24 h).
  A Threads account connected before these permissions answers `403`
  `threads_reconnect_required`: reconnect Threads.

## 2.32.0

### Added

- `tiktokAdsApi(method, endpoint, options)`: any TikTok Marketing API (v1.3)
  operation with the connected ad account (`params`, `body`, `files`,
  `advertiserId`, `profileUsername`, `confirm`, `idempotencyKey`); answers
  TikTok's `data` as is. Created campaigns, ad groups and ads are paused;
  deletes and money operations need `confirm: true`.
- `listTiktokAdsOperations({ area, q })`: the operations `tiktokAdsApi` accepts.
- `getTiktokAdsCapabilities()`: what the ad account has authorized per area and
  which areas need it to be reconnected.
- Typed methods for the full TikTok Ads API (371 new, generated from the spec):
  reports (async tasks, creative, benchmarks, Smart+ and GMV Max), measurement
  (Events API, pixels, offline/CRM sets, custom conversions, apps), Upgraded
  Smart+ and Smart Creative, campaign extras (copy, split tests, Reach &
  Frequency, search keywords, labels), audiences and targeting, DPA catalogs,
  GMV Max, stores and Showcase, creative library and tools, ad account and
  Business Center, leads, ad comments, blocked words and rules, e.g.
  `createTiktokAdsSmartPlusCampaign`, `getTiktokAdsCreativeReport`,
  `listTiktokAdsBusinessCenterAssetGroups`, `uploadTiktokAdsFile`. Created
  objects are paused; deletes and money operations need `confirm: true`.
- Query fields the API reads as JSON (e.g. `metricsFields`, `filtering`) take
  the list or object itself; the SDK JSON-encodes it.
- Methods whose answer is JSON or a file (`getTiktokAdsBusinessCenterInvoiceTask`,
  `downloadTiktokAdsReportTask`, `downloadTiktokAdsMmmRequest`,
  `downloadTiktokAdsChangeLogTask`) and `tiktokAdsApi('GET', ...)` return the
  parsed JSON, or the file as a Buffer (a string for a text file), by the
  answer's `Content-Type`. A finished invoice task (`BILLING_REPORT`) answers
  the `.xlsx` file itself.
- The typed TikTok Ads options follow the API: `getTiktokAdsGmvMaxReport`
  needs `storeIds` and `dimensions`; audience apply, rule audiences, audience
  insights and hashtag date ranges take their enums; `listTiktokAdsPixels`
  events carry `event_id` and `event_code`; identity ids of TikTok accounts
  are UUIDs; `uploadTiktokAdsHtmlFile`'s `fileName` must end in `.html`
  (default: the uploaded file's name).

## 2.31.2

### Added

- `createAutodmRule()` covers TikTok, YouTube, Threads and Bluesky:
  `platform: 'tiktok' | 'youtube' | 'threads' | 'bluesky'` (public reply under
  each new comment, polled), plus `replyMessages` (texts rotated with
  `replyMessage`, up to 5 in total) and `monitoringInterval` (minutes, 15-1440;
  YouTube 30 minimum). New `AutodmRulePlatform` and `AutodmRulePolling` types;
  `AutodmRule` gains `polling`, `reply_messages` and `monitoring_interval`.

## 2.31.1

### Added

- `createAutodmRule()` covers Facebook Pages: `platform: 'facebook'`,
  `replyMode` (`private_reply` by Messenger, the default; `public_reply`;
  `both` with `publicReplyMessage`) and `pageId` for Facebook connections that
  manage several Pages. `AutodmRule.platform` can be `'facebook'`.

## 2.31.0

### Added

- Facebook Messenger DMs: `sendDm()`, `getDmConversations()` and
  `uploadDmMedia()` take `platform: 'facebook'` (types: `DmPlatform` includes
  `'facebook'`, new `MessengerDmAttachment`). Messages go from the profile's
  connected Facebook Page (`pageId` for another connected Page) to a PSID
  (`sender.id` of `dm_received`), inside Meta's 24-hour window (400
  `dm_window_blocked` outside it): text up to 2,000 characters, attachments
  (https `url` or `attachment_id` from `uploadDmMedia`), up to 3 buttons
  (`{ title, url }` or `{ title, payload }`), up to 13 `quickReplies`, `replyTo`
  and `senderAction` `typing_on` / `typing_off` / `mark_seen`.
- `UploadDmMediaResponse` types `attachment_id` and `page_id` (Messenger).

### Docs

- Facebook accounts connected before Messenger was available must reconnect
  Facebook once: 403 `messenger_reconnect_required`, with the link in
  `err.response.reconnect_url`.
- `codegen/openapi.json`: Messenger on `/dms/send`, `/dms/conversations` and
  `/dms/media`.

## 2.30.2

### Added

- Video uploads forward `facebookLongReel` (`facebook_long_reel`): what
  Facebook does with a Reel longer than 90 s. `'video'` (the API default)
  publishes it whole as a regular Page video (`facebook_media_type` becomes
  `VIDEO`, with a warning in the result; collaborators and the AI label are
  then ignored); `'trim'` cuts it to 90 s and keeps it a Reel, as before.

## 2.30.1

Fixes for API changes; no method is renamed and no argument removed.

### Changed

- `getPinterestBoards()` sends the profile as `user` (the name every other
  endpoint uses) and as `profile`, so both the current and older API versions
  read it; it also takes `{ user }`. With several Pinterest accounts and no
  profile, the API answers with the first one's boards and a `warning`
  (typed on `BoardsResponse`, with `pinterest_account_used`).
- `sendDm()` sends `recipientId` as a string: a safe-integer number is
  converted with `String()`, a bigger one throws (it has already lost digits;
  Instagram ids are larger than 2^53).
- Uploads forward `instagramDescription` (`instagram_description`), the
  Instagram caption. The caption is `instagram_description`, else
  `instagram_title` (unless it is a copy of `title` and a description is
  sent), else `description`, else `title`; they are never joined.
- `commentAction()` types accept every platform the endpoint supports
  (`facebook`, `instagram`, `youtube`, `threads`, `bluesky`, `x`), not only
  `tiktok`.

### Docs

- `deleteComment()` and `commentAction()`: on Facebook pass `postId` as
  `{pageId}_{postId}`, as the comment listing returns it, so the API finds
  the comment's Page.
- `sendDm()`: the daily DM limit resets at 00:00 UTC and every attempt counts,
  AutoDM replies and private replies to comments included.

## 2.30.0

Pinterest Ads: run ads on your own Pinterest ad account (Pinterest charges the
spend; Upload-Post never does). Only additions: no existing method changes its
name, arguments or result.

### Added

- 31 methods under "Pinterest Ads": connect the ad account
  (`startPinterestAdsConnection`, `listPinterestAdsGrantAccounts`,
  `connectPinterestAdsAccount`, `listPinterestAdsAccounts`,
  `getPinterestAdsAccount`, `disconnectPinterestAdsAccount`); campaigns, ad
  groups and ads (`createPinterestCampaigns`, `createPinterestAdGroups`,
  `createPinterestAds`, one object or `items`, paused unless an item sets a
  status; `listPinterest*`, `updatePinterest*`, and `pause*`/`resume*`/`archive*`
  per level); metrics (`getPinterestAdsInsights`); the Pins an ad can promote
  (`listPinterestAdsPins`); and the gateway to every other Pinterest API v5 ads
  operation (`describePinterestAdsApi`, `getPinterestAdsApi`,
  `postPinterestAdsApi`, `patchPinterestAdsApi`, `deletePinterestAdsApi` with
  `confirm: true`).
- The ad account is chosen per call with `adAccountId` (sent as the
  `ad_account_id` query parameter, which the API reads like the
  `X-Ads-Account-Id` header) or `profileUsername`.
- README section "Pinterest Ads".
- codegen/openapi.json gets only the Pinterest Ads paths, its tag and their
  parameters and schemas from the published spec
  (docs.upload-post.com/openapi.json), plus the `ad_account_id` and
  `profile_username` query parameters on the operations that take the
  `X-Ads-Account-Id` header (the API reads both; the SDK sends no per-operation
  headers). Nothing else of the newer spec.

## 2.29.0

TikTok Ads: run ads on your own TikTok ad account (TikTok charges the spend;
Upload-Post never does). Only additions: no existing method changes its name,
arguments or result. Launch release: published when TikTok Ads is switched on
for every customer.

### Added

- 39 methods under "TikTok Ads": connect the ad account
  (`startTiktokAdsConnection`, `listTiktokAdsAccounts`, `getTiktokAdsAccount`,
  `listTiktokAdsGrantAdvertisers`, `connectTiktokAdsAccount`,
  `disconnectTiktokAdsAccount`); promote a post in one call (`boostTiktokPost`:
  campaign + ad group + Spark Ad from `identityId` + `postId` of the TikTok
  account linked to the ad account, paused by default, `pauseAllLevels` pauses
  the three) with `listTiktokAdsIdentities` and `listTiktokSparkPosts`;
  campaigns, ad groups and ads (`createTiktokCampaign`, `createTiktokAdgroup`,
  `createTiktokAd`, `listTiktokCampaigns`, `listTiktokAdgroups`, `listTiktokAds`,
  `updateTiktokCampaign`, `updateTiktokAdGroup`, `updateTiktokAd`, and
  `pause*`/`resume*`/`delete*` per level, deletes with `confirm: true`); reports
  (`getTiktokAdsInsights` and per campaign, ad group and ad); targeting
  (`listTiktokAdsLocations`, `listTiktokAdsInterests`), audiences
  (`listTiktokAdsAudiences`, `createTiktokCustomerFileAudience` hashed with
  SHA-256 before it leaves Upload-Post, `createTiktokLookalikeAudience`,
  `deleteTiktokAudience`) and creatives (`uploadTiktokVideoCreative`,
  `uploadTiktokImageCreative`).
- README section "TikTok Ads".
- codegen/openapi.json gets only the TikTok Ads paths, its tag and the
  TiktokAdsAccount / TiktokAdsError schemas from the backend (sass-ai
  origin/staging 9ed25fa5); nothing else of the newer spec. sdk-map.json lists the
  39 operations under "available".

### Not included

- Boosting a post of the profile's own TikTok connection without the linked
  ad-account identity (Upload-Post generating the Spark authorization code): it
  needs a TikTok permission Upload-Post does not have. The tests fail if it
  reaches the SDK.

## 2.28.0

Phone numbers: fix a declined identity review without paying again, and
shareable KYC links for your customers. Only additions: no existing method
changes its name, arguments or result. Until phone numbers are available for
your account, the API answers `403 phone_numbers_not_available`.

### Added

- `getPhoneNumberKycRemediation` (what the identity review declined, `needs_fix`,
  the fields to send again and the reviewer thread), `remediatePhoneNumberKyc`
  (send only the corrections; never charges again; `phoneNumber` when the number
  is gone, 409 `phone_number_unavailable` with `keeps_payment: true`; 409
  `phone_number_remediation_in_progress` and 503 `phone_numbers_capacity` keep the
  payment, try again later; `order` can be `order_unknown`) and
  `replyPhoneNumberKycReviewer` (message and attachments to the reviewer).
- `createPhoneNumberKycLink` (white-label hosted page, single use, 7 days:
  `branding`, `redirectUrl`, `language`; the purchase is billed to your account),
  `listPhoneNumberKycLinks` and `revokePhoneNumberKycLink` (guide:
  https://docs.upload-post.com/guides/phone-number-kyc-link).
- `immediateStartConsent` on `purchasePhoneNumber` and `submitPhoneNumberKyc`:
  required (true) for consumers (`end_user.type` `individual`), who ask to start
  the service within the 14-day withdrawal period; without it 400
  `immediate_start_consent_required`. Ignored for businesses. Terms version
  examples are 2026-11-28.
- Webhook events (opt-in): `phone_number_kyc_comment` (`comment`) and
  `phone_number_kyc_resubmitted` (`order`), in `PhoneNumberWebhookEvent`, the
  webhook subscription event types and `PhoneNumberWebhookPayload`.
- README: "Fix a declined identity review" and "Let your customers verify their
  identity with a link".

### Changed

- A declined identity review no longer refunds at once: `regulatory_declined`
  keeps the payment and pauses the monthly charge; fix it with
  `remediatePhoneNumberKyc`. Not fixed within 30 days, or released, the purchase is
  cancelled and refunded. The docs of `submitPhoneNumberKyc`, `releasePhoneNumber`,
  the README and the webhook types say so.

## 2.27.0

Phone numbers: buy a number inside Upload-Post and use it for WhatsApp, SMS and
calls (paid plans only; no emergency calls). Only additions: no existing method
changes its name, arguments or result. Until phone numbers are available for
your account, the API answers `403 phone_numbers_not_available`.

### Added

- `getPhoneNumbersConfig`, `listPhoneNumberCountries`, `searchAvailablePhoneNumbers`,
  `purchasePhoneNumber` (idempotent on `purchaseIntentId`; `endUser`, `acceptTerms`,
  `termsVersion`; 202 `kyc_required`, `pending_regulatory` or `pending_payment`), `getPhoneNumberKycFields` and `submitPhoneNumberKyc` (identity
  documents base64-encoded in `documents`), `listPhoneNumbers`, `getPhoneNumber`,
  `releasePhoneNumber` (final; needs `confirm: true`), `getPhoneNumberPortOutInfo`.
- `updatePhoneNumberVoice` (forwarding, voicemail, recording, transcription),
  `sendPhoneNumberSms`, `listPhoneNumberMessages`, `listPhoneNumberCalls`,
  `listPhoneNumberCodes` and `preparePhoneNumberWhatsapp` (receive the WhatsApp
  code by phone call), `getPhoneNumbersUsage`. Prices and usage are in the account's
  billing currency (USD, EUR or GBP, same amount; `currency` in the answers).
- Webhook events (opt-in): `sms_received`, `call_received`, `voicemail_received`,
  `phone_number_activated`, `phone_number_declined`, `phone_number_released`,
  `phone_number_port_out`, in `WebhookEvent`, the webhook subscription event types and
  `PhoneNumberWebhookPayload`.
- README section "Phone numbers" (how the price of a number is set, with worked examples).

### Fixed

- Generated DELETE methods whose parameters are all query parameters
  (`releasePhoneNumber`, `disconnectChatgptAdsAccount`, `deletePinterestApi`) send them
  in the query string, as the API reads them, instead of a JSON body. Before,
  `disconnectChatgptAdsAccount({ profileUsername })` unlinked every profile and
  `deletePinterestApi` lost `user` and `confirm`.

## 2.26.0

Covers the API features switched on in production on 2026-11-25, and only
those. Only additions: no existing method changes its name, arguments or result.

### Added

- Facebook Pages: `getFacebookInsights` (Page, post and video), `listFacebookPageRatings`,
  `listFacebookPageTaggedPosts`, `listFacebookVideoCaptions` / `updateFacebookVideoCaptions`
  (upload, set default or delete); `uploadText` `facebookBackdatedTime` and
  `facebookBackdatedTimeGranularity`.
- Pinterest: `readPinterestApi`, `postPinterestApi`, `patchPinterestApi`, `deletePinterestApi`
  (Pinterest API v5 boards, board sections and Pins).
- TikTok: `createComment` `imageUrl`; `getSuggestions` `type: 'trending'` and `personalized`.
- Threads: `threadsGifId`, `threadsSpoilerMedia`, `threadsTextSpoilers`, `threadsGhostPost`
  and `listThreadsGhostPosts`.
- Instagram: `listInstagramStories`, `listInstagramTaggedMedia`; `uploadPhotos` with a single
  video takes `instagramCoverUrl`, `instagramThumbOffset`, `instagramShareToFeed` and
  `instagramAudioName`; `instagramUserTags` also on a video Story; `createComment` posts a
  top-level comment on your own post (`postId`/`postUrl` without `commentId`); comments carry
  `like_count` and `hidden`; `getAnalytics` returns `breakdowns_detail` and post analytics
  `profile_activity`, `profile_activity_breakdown` and `reels_skip_rate` (types);
  `getInstagramMessagingProfile`, `setInstagramMessagingProfile` and
  `deleteInstagramMessagingProfile` (ice breakers and persistent menu).
- WhatsApp: `sendDm` `flow`, `carousel`, `locationRequest`, `callButton`; blocked users,
  commands and ice breakers, number (display name, PIN, quality, limit), analytics and
  templates (`editWhatsappTemplate`, `listWhatsappTemplateLibrary`).
- X: `getXMentions`, `readX` (search and counts, likers, reposters, quotes, bookmarks,
  followers and following, lists, trends, analytics), `manageXLists`; `postAction`
  `unrepost` / `bookmark` / `unbookmark`, `commentAction` `hide` / `unhide` of a reply;
  upload fields `xVideoTitle`, `xVideoDescription`, `xVideoCta*` (videos) and
  `xClipPostId`, `xClipStartSeconds`, `xClipEndSeconds` (text posts). Bookmarks, lists,
  followers/following, likers, `reposts_of_me` and hiding replies need an X account
  connected or reconnected on or after 2026-11-25 (otherwise `403 x_reconnect_required`).

### Changed

- `setYoutubeOauthClient` is deprecated: the API no longer documents it, but it still answers.

## 2.25.1

### Changed

- DM docs and types list the networks that work today: Instagram, WhatsApp,
  Bluesky and Telegram.

## 2.25.0

WhatsApp DMs, fully covered. WhatsApp is open to every account; it is a
messaging channel only (it never publishes posts). Only additions.

### Added

- `uploadDmMedia({ user, file, platform?, type?, pageId?, filename?, contentType? })`:
  multipart upload to `POST /dms/media`; send the answer's `{ type, media_id }` in
  `sendDm` attachments.
- Templates: `listDmTemplates`, `createDmTemplate`, `deleteDmTemplate`
  (`/dms/templates`).
- WhatsApp Business profile: `getWhatsappBusinessProfile`,
  `updateWhatsappBusinessProfile` (optional photo `file`, sent as multipart).
- WhatsApp QR codes / short links: `listWhatsappQrCodes`, `createWhatsappQrCode`,
  `deleteWhatsappQrCode`.

### Changed

- `sendDm` JSDoc and types document every WhatsApp field (attachments with
  `media_id`, `template`, `replyTo`, `location`, `contacts`, reply `buttons`,
  `list`, `ctaUrl`, `header`, `footer`, `reaction`, `senderAction`
  `mark_read`/`typing_on`, `typing`) and the 24-hour window rule. Messenger is
  documented as a limited rollout (`403 messenger_not_enabled`).

## 2.22.0

The SDK now covers every operation of the Upload-Post OpenAPI spec (467). Only
additions: no existing method changes its name, arguments or result.

### Added

- 178 methods generated from the OpenAPI spec (`codegen/openapi.json`) by
  `codegen/generate.py`, with TypeScript types for their options and answers:
  - Webhook subscriptions: `createWebhookSubscription`, `listWebhookSubscriptions`,
    `getWebhookSubscription`, `deleteWebhookSubscription`, `testWebhookSubscription`.
  - Post approvals: `listPostApprovals`, `getPostApproval`, `editPostApproval`,
    `withdrawPostApproval`, `approvePostApproval`, `rejectPostApproval`, and for the
    end client (profile JWT as `token`) `listClientPostApprovals`,
    `approveClientPostApproval`, `rejectClientPostApproval`.
  - Teams: `getTeamRoles`, `listTeamAudit`.
  - ChatGPT Ads (32 methods), FFmpeg jobs (`createFfmpegJob`, `getFfmpegJobStatus`,
    `downloadFfmpegResult`, `getFfmpegConsumption`), Bluesky lists, starter packs,
    feeds and group chats, DM media download, Telegram gifts, payments, business
    account and stories, Google Business admins, invitations, locations,
    notifications and verification, YouTube Analytics, Reporting and push
    notifications, Pinterest boards and sections, Reddit subreddits, flairs and
    post types, Facebook page info, connection of credential-based platforms
    (`connect*Credentials`), Facebook / LinkedIn page pinning,
    `disconnectSocialAccount`, `startOauthConnection`, `getCurrentUser`,
    `getUserProfile`, `renameUserProfile`, scheduled post detail, thumbnail and
    preview, resumable media uploads, `analyzeShorts`, `rewriteCaptions`,
    `sendFeedback`, Instagram / Threads publishing limits.
  - Methods whose operation the spec marks `x-availability: not_generally_available`
    say so in their JSDoc and in the README (generated methods and, in their own
    table, the hand-written ones): they answer an error (usually HTTP 503) until
    the feature is switched on for the account.
  - The six deprecated aliases of the spec (POST/PATCH copies of Google Business
    routes the SDK already calls with the right verb) are left out on purpose.
- `UploadPost.OPENAPI_OPERATIONS`: HTTP method, path and fields of every generated method.
- Upload fields the API accepts and the SDK dropped: `redditTitle`,
  `xExcludeReplyUserIds`, `telegramAllowPaidBroadcast`, `telegramSendTitle`,
  `youtubeThumbnail` (a local file, sent as `thumbnail`), and on `uploadDocument`
  `platforms: ['telegram']` (default still LinkedIn only) with the Telegram options.
- `error.errorType` (the `error_type` of the answer, where the API sends one).
- `firstCommentMedia` is now in the TypeScript types.
- `generateJwt(username, { clientApproval })`: lets the end client approve posts
  from the connect page (post approvals, not generally available yet). It was
  dropped before.
- Types and docs for the new answers: `UploadResponse` gains `pending_approval`,
  `approval_id`, `approval_status` (HTTP 202 for Editors and Contributors),
  team members and shared accounts gain `role` / `profiles`, `getQueueSettings`
  gains `configured`, `validateJwt` gains `profile.client_approval`. README:
  roles and post approvals, and reading Telegram DMs (`getDmConversations`).

### Fixed

- `firstCommentMedia` URLs: the API reads `first_comment_media[]` from uploaded
  files only, so a URL was ignored and the post went out without the images.
  `upload`, `uploadPhotos` and `uploadText` now download each URL (a plain
  request, without the API key) and send it as a file, so code that passed URLs
  gets the images it asked for. A URL that cannot be downloaded fails the
  upload with an error naming it, before anything is sent. Local paths and
  Buffers work as before.

### Tests

- `test/openapi-coverage.test.js`: every operation of the spec has a method and
  each method sends the HTTP method and path of its operation.
- `test/upload-fields.test.js`: the uploads send every form field the spec gives them.
- `test/resource-endpoints.test.js`: `generateJwt` sends every body field of the spec.
- `.github/workflows/test.yml` runs the tests, the generator check and the type
  check on every push and pull request.
