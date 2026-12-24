# Upload-Post SDK for Node.js

Official Node.js client for the [Upload-Post API](https://www.upload-post.com) - Cross-platform social media upload.

Upload videos, photos, text posts, and documents to **TikTok, Instagram, YouTube, LinkedIn, Facebook, Pinterest, Threads, Reddit, Bluesky, X (Twitter), Discord, and Telegram** with a single API.

## Installation

```bash
npm install upload-post
```

## Quick Start

```javascript
import { UploadPost } from 'upload-post';

const client = new UploadPost('YOUR_API_KEY');

// Upload a video to multiple platforms
const response = await client.upload('./video.mp4', {
  title: 'Check out this awesome video! 🎬',
  user: 'my-profile',
  platforms: ['tiktok', 'instagram', 'youtube']
});

console.log(response);
```

### Timeouts

Every request has a timeout: 60 s by default, and 10 minutes for uploads and
other requests that send or download a file (a synchronous upload waits on the
server before it answers, and a big video takes minutes to send). A request
that runs out fails with `error.code === 'ECONNABORTED'`. Change them in
milliseconds (`0` = no limit):

```javascript
const client = new UploadPost('YOUR_API_KEY', {
  timeout: 30000,        // every other call
  uploadTimeout: 1800000 // uploads and file transfers
});
```

A timed-out upload may still have reached the API. Retry it with the same
`idempotencyKey` so it can not be published twice.

## Features

- ✅ **Video Upload** - TikTok, Instagram, YouTube, LinkedIn, Facebook, Pinterest, Threads, Bluesky, X, Discord, Telegram
- ✅ **Photo Upload** - TikTok, Instagram, LinkedIn, Facebook, Pinterest, Threads, Reddit, Bluesky, X, Discord, Telegram
- ✅ **Text Posts** - X, LinkedIn, Facebook, Threads, Reddit, Bluesky, Discord, Telegram
- ✅ **Document Upload** - LinkedIn (PDF, PPT, PPTX, DOC, DOCX)
- ✅ **Scheduling** - Schedule posts for later
- ✅ **Posting Queue** - Add posts to your configured queue
- ✅ **First Comments** - Auto-post first comment after publishing
- ✅ **Analytics** - Get engagement metrics
- ✅ **Audience** - Who follows a profile, per platform
- ✅ **Comments** - Read, reply, moderate; replies under a comment on TikTok, Threads, YouTube, Instagram, Facebook and LinkedIn
- ✅ **Direct messages** - Instagram, Facebook Messenger, WhatsApp (messaging only: WhatsApp does not publish posts), Bluesky and Telegram bot DMs
- ✅ **AutoDM** - Per-post monitors and account-wide Instagram rules (every post, story replies, story mentions, keyword DMs)
- ✅ **Webhooks** - Delivery log, retries and redelivery
- ✅ **Phone numbers** - Buy a number for WhatsApp, SMS and calls (paid plans; no emergency calls)
- ✅ **Teams** - Act on the account you were invited to (`actAsUser`)
- ✅ **Suggestions** - Hashtags and searches to post about, per platform
- ✅ **Full TypeScript Support**

## Using this from an AI agent? Use the MCP server instead

If you are wiring Upload-Post into ChatGPT, Claude, Cursor, Claude Code or any
other MCP-compatible agent, you do not need to write a client on top of this
SDK. The official **[Model Context Protocol server](https://github.com/Upload-Post/upload-post-mcp)**
already wraps the whole API as 50 tools the agent can call directly.

```jsonc
// Hosted (OAuth or API key) — nothing to install
{
  "mcpServers": {
    "upload-post": { "url": "https://mcp.upload-post.com/mcp" }
  }
}
```

```jsonc
// Local stdio, built on this SDK
{
  "mcpServers": {
    "upload-post": {
      "command": "npx",
      "args": ["-y", "@upload-post/mcp"],
      "env": { "UPLOAD_POST_API_KEY": "YOUR_API_KEY" }
    }
  }
}
```

See the [MCP integration guide](https://docs.upload-post.com/guides/mcp-server-integration).
Keep using this SDK when you are writing your own application code.

## API Reference

### Upload Video

```javascript
const response = await client.upload('./video.mp4', {
  title: 'My awesome video',
  user: 'my-profile',
  platforms: ['tiktok', 'instagram', 'youtube'],
  
  // Optional: Schedule for later
  scheduledDate: '2024-12-25T10:00:00Z',
  timezone: 'Europe/Madrid',
  
  // Optional: Add first comment
  firstComment: 'Thanks for watching! 🙏',
  
  // Optional: Platform-specific settings
  tiktokPrivacyLevel: 'PUBLIC_TO_EVERYONE',
  instagramMediaType: 'REELS',
  youtubePrivacyStatus: 'public',
  youtubeTags: ['tutorial', 'coding'],
});
```

### Upload Photos

```javascript
// Upload single or multiple photos
const response = await client.uploadPhotos(
  ['./photo1.jpg', './photo2.jpg', 'https://example.com/photo3.jpg'],
  {
    title: 'Check out these photos! 📸',
    user: 'my-profile',
    platforms: ['instagram', 'facebook', 'x'],
    
    // Optional: Add to queue instead of posting immediately
    addToQueue: true,
    
    // Platform-specific
    instagramMediaType: 'IMAGE', // or 'STORIES'
    facebookPageId: 'your-page-id',
  }
);
```

### Upload Text Posts

```javascript
const response = await client.uploadText({
  title: 'Just shipped a new feature! 🚀 Check it out at example.com',
  user: 'my-profile',
  platforms: ['x', 'linkedin', 'threads'],
  
  // Optional: Create a poll on X
  xPollOptions: ['Option A', 'Option B', 'Option C'],
  xPollDuration: 1440, // 24 hours in minutes
  
  // Optional: Post to a LinkedIn company page
  targetLinkedinPageId: 'company-page-id',
});
```

### Upload Documents (LinkedIn)

```javascript
const response = await client.uploadDocument('./presentation.pdf', {
  title: 'Q4 2024 Report',
  user: 'my-profile',
  description: 'Check out our latest quarterly results!',
  linkedinVisibility: 'PUBLIC',
  targetLinkedinPageId: 'company-page-id', // Optional: post to company page
});

// Any file up to 50 MB to Telegram (or both, with platforms: ['linkedin', 'telegram'])
await client.uploadDocument('./archive.zip', { title: 'Files', user: 'my-profile', platforms: ['telegram'] });
```

### Upload fields added in 2.26.0

- **Threads**: `threadsGifId` (text posts, a GIPHY id), `threadsSpoilerMedia` (images,
  videos, carousels), `threadsTextSpoilers` (`[{ offset, length }]`, up to 10) and
  `threadsGhostPost` (a temporary text post; `listThreadsGhostPosts` shows when it expires).
- **Facebook** (text posts): `facebookBackdatedTime` (a past Unix time or ISO 8601 date)
  and `facebookBackdatedTimeGranularity` (`year`, `month`, `day`, `hour`, `minute`).
- **X**: `xVideoTitle`, `xVideoDescription`, `xVideoCta` (`visit_site`, `watch_now`,
  `app_install`), `xVideoCtaUrl`, `xVideoCtaAppStoreId`, `xVideoCtaIpadAppStoreId`,
  `xVideoCtaPlayStoreId` (videos); `xClipPostId`, `xClipStartSeconds`, `xClipEndSeconds`
  (text posts: a clip of the video of another post of the account).
- **Instagram**: a single video sent with `uploadPhotos` is published as a Reel and takes
  `instagramCoverUrl` (a URL), `instagramThumbOffset`, `instagramShareToFeed` and
  `instagramAudioName`; `instagramUserTags` also works on a video Story.

X reads and actions that need an X permission (bookmarks, lists, followers and following,
likers, `reposts_of_me`, hiding replies) only work with an X account connected or
reconnected on or after 2026-11-25; an older connection answers `403`
`x_reconnect_required` (reconnect X to grant them).

```javascript
await client.uploadText({
  user: 'my-profile',
  title: 'Guess what is coming',
  platforms: ['threads'],
  threadsGhostPost: true,
  threadsTextSpoilers: [{ offset: 6, length: 4 }],
});
```

### Threads: places, Instagram Story share, reply approvals, geo-gating, search (2.33.0)

New upload fields for Threads (`uploadVideo`, `uploadPhotos` and `uploadText`):

- `threadsLocationId` - tag a place: the numeric id from `searchThreadsLocations()`.
- `threadsShareToInstagram` / `threadsShareToInstagramDarkMode` - also share the post
  to the account's Instagram Story; the result carries `crossreshare_to_ig_status`
  (`SUCCESS` / `FAILED`).
- `threadsEnableReplyApprovals` - replies wait for your approval: list them with
  `listThreadsPendingReplies()` and approve or ignore each with `commentAction()`.
- `threadsAllowlistedCountryCodes` - show the post only in these countries (an array or
  `'US,CA'`). Only accounts Meta made eligible: check `getThreadsGeoGatingEligibility()`.

```javascript
// Find a place and tag it, share to the Instagram Story, hold replies for approval
const { items } = await client.searchThreadsLocations({ user: 'my-profile', q: 'Madrid' });
const { request_id } = await client.uploadText({
  user: 'my-profile',
  title: 'Hello from Madrid',
  platforms: ['threads'],
  threadsLocationId: items[0].id,
  threadsShareToInstagram: true,
  threadsEnableReplyApprovals: true,
});

// Approve (or ignore) the replies that wait
const pending = await client.listThreadsPendingReplies({ user: 'my-profile', postId: '18012345678901234' });
for (const reply of pending.items) {
  await client.commentAction({ user: 'my-profile', platform: 'threads', action: 'approve', commentId: reply.id });
}

// Geo-gating: only eligible accounts
const { eligible } = await client.getThreadsGeoGatingEligibility({ user: 'my-profile' });
if (eligible) {
  await client.uploadText({ user: 'my-profile', title: 'US and Canada only', platforms: ['threads'],
    threadsAllowlistedCountryCodes: ['US', 'CA'] });
}

// Mentions, keyword and topic tag search, public profiles
const mentions = await client.listThreadsMentions({ user: 'my-profile', limit: 25 });
const found = await client.searchThreadsPosts({ user: 'my-profile', q: 'upload-post', searchType: 'RECENT' });
const recent = await client.listThreadsRecentSearches({ user: 'my-profile' });
const { profile } = await client.lookupThreadsProfile({ user: 'my-profile', username: 'threads' });
const posts = await client.listThreadsProfilePosts({ user: 'my-profile', username: 'threads', limit: 10 });

// Delete a Threads post, or a reply of the account
await client.unpublishPost({ user: 'my-profile', platform: 'threads', postId: '18012345678901234' });
await client.deleteComment({ user: 'my-profile', platform: 'threads', commentId: '18023456789012345' });
```

Lists answer `items`, `next_cursor`, `previous_cursor` and `has_more` (pass `after` /
`before` for the next page). Keyword search counts against Threads' 2,200 queries per
user and 24 h, profile lookups against 1,000; Threads allows 100 deletes per account and
24 h. A Threads account connected before these permissions answers `403`
`threads_reconnect_required`: reconnect Threads to grant them.

### Instagram music on Reels (2.34.0)

Find a track in Instagram's library and publish a Reel with it:

```javascript
// Trending music (no q), a search, or original sounds from Reels
const trending = await client.searchInstagramAudio('my-profile');
const found = await client.searchInstagramAudio('my-profile', { q: 'summer vibes' });
const sounds = await client.searchInstagramAudio('my-profile', { audioType: 'original_sound', q: 'cooking' });

// Publish the Reel with the audio_id of a result
await client.upload('/path/to/video.mp4', {
  user: 'my-profile',
  title: 'Golden hour at the beach',
  platforms: ['instagram'],
  instagramMediaType: 'REELS',
  instagramAudioId: found.audio[0].audio_id,
  instagramAudioVolume: 80, // music, 1-100
  instagramVideoVolume: 20, // the video's own sound, 1-100
});
```

### Instagram polls, comment prompts, paid partnership and reads (2.35.0)

These need the newer Instagram connection. An account connected before it answers
`400` `instagram_reconnect_required` with `connect_url` (with nothing published):
reconnect Instagram once.

```javascript
// A poll (2-4 options, 1-25 characters each; the caption is the question).
// Feed photos, carousels and Reels, not Stories. One poll or prompt per post.
await client.uploadPhotos(['/path/to/photo.jpg'], {
  user: 'my-profile',
  title: 'Which colour should we launch next?',
  platforms: ['instagram'],
  instagramPoll: ['Green', 'Blue', 'Orange'],
  instagramPollExtended: true, // stay open longer than the default 3 days
});

// A comment prompt: the caption becomes a prompt answered in the comments
await client.upload('/path/to/reel.mp4', {
  user: 'my-profile', title: 'Show us your desk setup', platforms: ['instagram'],
  instagramCommentPrompt: true,
});

// The "Paid partnership" label, naming up to 2 brands by Instagram user id
const brand = await client.getInstagramBusinessDiscovery('my-profile', 'examplebrand', { mediaLimit: 6 });
await client.upload('/path/to/reel.mp4', {
  user: 'my-profile', title: 'Our new collection', platforms: ['instagram'],
  instagramPaidPartnership: true,
  instagramSponsorIds: [brand.account.id],
});

// Results of a post (mediaId = the Instagram media id of the post)
const poll = await client.getInstagramPollResults('my-profile', '17900000000000000');
const answers = await client.listInstagramPromptResponses('my-profile', '17900000000000000', { limit: 25 });

// Collaboration invites and the posts this account co-authors
const invites = await client.listInstagramCollaborationInvites('my-profile');
await client.answerInstagramCollaborationInvite('my-profile', invites.items[0].media_id, true); // false = decline
const collabs = await client.listInstagramCollaborativeMedia('my-profile', { limit: 20 });

// Copyright check of a published video or Reel (a photo answers instagram_copyright_video_only)
const check = await client.getInstagramCopyrightCheck('my-profile', '17900000000000000');
```

Lists answer `items` and `next_cursor` (pass it as `after` for the next page).
Instagram post analytics (`getPostAnalytics()`) of these accounts also carry
`shares_count`, `saved_count`, `reposts_count`, `total_like_count`,
`total_comments_count` and `total_views_count` in `post_metrics` when Instagram
returns them.

Each result has `audio_id`, `title`, `display_artist`, `duration_in_ms`, `audio_type` and
`on_platform_audio_preview_link`; `audioId` returns one audio's details. Music works on
Reels only (`instagram_audio_reels_only` otherwise) and needs the current Instagram
connection: the Instagram account lists `audio` in `capabilities`. An account connected
before it answers `400` `instagram_reconnect_required` with `connect_url`: open it to
reconnect that profile's Instagram once (white label: send your user a new connection
link for the profile with `generateJwt()`). Same Instagram account; posts, schedules and
settings stay as they are. Docs:
[Instagram Music for Reels](https://docs.upload-post.com/api/instagram-audio).

### Check Upload Status

For async uploads, check the status using the request_id:

```javascript
const status = await client.getStatus('request_id_from_upload');
console.log(status);
```

For scheduled or queued posts, check the status using the job_id:

```javascript
const status = await client.getJobStatus('job_id_from_scheduled_post');
console.log(status);
```

### Get Upload History

```javascript
const history = await client.getHistory({ page: 1, limit: 20 });
console.log(history.uploads);
```

### Scheduled Posts

```javascript
// List all scheduled posts
const scheduled = await client.listScheduled();

// Edit a scheduled post
await client.editScheduled('job-id', {
  scheduledDate: '2024-12-26T15:00:00Z',
  timezone: 'America/New_York',
});

// Fix the text of a pending post in place (only the platforms listed change)
await client.editScheduled('job-id', {
  platformContent: {
    instagram: { caption: 'New Instagram caption' },
    tiktok: { caption: 'New TikTok caption' },
  },
});

// Change any other option by its API form name (null removes it), schedule the
// video natively on YouTube, or replace the Reels cover
await client.editScheduled('job-id', {
  fields: { privacyStatus: 'unlisted', disable_comment: true, instagram_first_comment: 'Link in bio' },
  youtubePublishAt: '2026-11-01T09:00:00Z',
  coverImageBase64: 'data:image/jpeg;base64,...', // or removeCover: true
});

// Cancel a scheduled post
await client.cancelScheduled('job-id');
```

### User Management

```javascript
// List all profiles
const users = await client.listUsers();

// Create a new profile (409 "Username already in use" if it exists,
// 403 PROFILE_LIMIT_REACHED at the plan's profile limit)
await client.createUser('new-profile');

// Delete a profile
await client.deleteUser('old-profile');

// Generate JWT for platform integration (white-label)
const jwt = await client.generateJwt('my-profile', {
  redirectUrl: 'https://yourapp.com/callback',
  platforms: ['tiktok', 'instagram'],
  // Optional: force the connection page language for this profile.
  // Supported: 'en' | 'es' | 'de' | 'fr' | 'pt' | 'pl' | 'tr'. When omitted, the
  // page auto-detects the visitor's browser language and falls back to English.
  language: 'es',
  // Optional: override individual connection-page strings. Flat object of i18n
  // dot-path keys to strings. Max 100 entries, keys ^[a-zA-Z0-9_.]+$, values
  // up to 300 chars. Echoed back in the `profile` object of validateJwt.
  uiLabels: {
    'connect.title': 'Link your accounts',
    'connect.subtitle': 'Publish everywhere from one place',
  },
});
```

### Get Analytics

```javascript
const analytics = await client.getAnalytics('my-profile', {
  platforms: ['instagram', 'tiktok'],
});
console.log(analytics);

// Instagram returns two audience breakdowns with the same shape
// ({ age, gender, country, city }):
console.log(analytics.analytics.instagram.follower_demographics);
console.log(analytics.analytics.instagram.engaged_audience_demographics);
```

### Cached Post Analytics

Replays per-post metrics already fetched, instead of calling the platforms again. Only contains posts previously fetched through a live per-post endpoint; there is no background refresh, so captured_at is the last time that post was read live. Not subject to the live
calls, so it is not subject to the live post-analytics rate limit
(100 requests / 5 minutes). Use it to page through a profile's post history.

```javascript
let cursor;
do {
  const page = await client.getCachedPostAnalytics('my-profile', {
    platform: 'youtube',   // optional: instagram, tiktok, youtube, facebook, linkedin, threads, pinterest, reddit
    limit: 50,             // default 50, max 200
    since: '2026-06-01',   // defaults to 30 days ago
    until: '2026-07-01',   // defaults to today
    cursor,
  });
  for (const post of page.posts) {
    console.log(post.platform, post.post_id, post.metrics);
  }
  cursor = page.next_cursor;
} while (cursor);
```

### Get Media

Retrieve recent posts from a connected social account. Supported platforms:
`instagram`, `tiktok`, `youtube`, `linkedin`, `facebook`, `x`, `threads`,
`pinterest`, `bluesky`, `reddit`.

```javascript
const { media } = await client.getMedia('linkedin', 'my-profile');

// Force the personal LinkedIn profile of an account connected as an org admin:
await client.getMedia('linkedin', 'my-profile', { pageUrn: 'me' });

// Target a specific LinkedIn organization page:
await client.getMedia('linkedin', 'my-profile', { pageUrn: '12345' });
```

The response carries a `pagination` object — `{ limit, next_cursor, has_more }`,
with `next_cursor: null` and `has_more: false` on the last page:

```javascript
let cursor;
do {
  const page = await client.getMedia('instagram', 'my-profile', { limit: 50, cursor });
  console.log(page.media.length);
  cursor = page.pagination.next_cursor;
} while (cursor);
```

`limit` defaults to 25 and is clamped to 1-100, with per-platform caps of 20 for
TikTok and 50 for YouTube. **LinkedIn, Discord and Telegram do not support
cursors** — they accept `limit` only, and passing a `cursor` returns HTTP 400.

### Helper Methods

```javascript
// Get Facebook pages for a profile
const fbPages = await client.getFacebookPages('my-profile');

// Get LinkedIn pages for a profile
const liPages = await client.getLinkedinPages('my-profile');

// Get Pinterest boards for a profile (sent as `user`; with several Pinterest
// accounts and no profile, the API returns the first one's boards + `warning`)
const boards = await client.getPinterestBoards('my-profile');

// TikTok: trending Commercial Music Library tracks
const music = await client.getTiktokTrendingMusic('my-profile', {
  genre: 'POP',
  countryCode: 'ES',
  dateRange: '7DAY', // 1DAY, 7DAY, 30DAY, 90DAY
});

// TikTok: find a track by song or artist
const found = await client.searchTiktokMusic('my-profile', {
  q: 'bad bunny',
  countryCode: 'ES',
});

// TikTok: search locations to tag
const locations = await client.getTiktokLocations('my-profile', 'Madrid');

// Instagram: music for Reels (pass audio_id as instagramAudioId on upload)
const igMusic = await client.searchInstagramAudio('my-profile', { q: 'summer vibes' });
```

### LinkedIn mentions

Mention a company Page in a LinkedIn post or comment with
`@[Exact Page Name](urn:li:organization:ID)`, a person with
`@[Name](urn:li:person:ID)`, or a Page by its vanity name (`@company-vanity`).
LinkedIn only links a company mention when the name matches exactly, capitals
included; otherwise it is published as plain text. Get the URN and the exact
name from the Page URL:

```javascript
const org = await client.resolveLinkedinOrganization({
  user: 'my-profile',                              // uses this profile's LinkedIn connection
  url: 'https://www.linkedin.com/company/linkedin/', // or 'linkedin', '@linkedin', '1337', 'urn:li:organization:1337'
});
// { urn: 'urn:li:organization:1337', id: '1337', name: 'LinkedIn', vanity_name: 'linkedin',
//   mention: '@[LinkedIn](urn:li:organization:1337)', cached: false }

await client.uploadText({
  user: 'my-profile',
  platforms: ['linkedin'],
  title: `Great talk by ${org.mention} today`,
});
```

People cannot be resolved (LinkedIn member ids are app-scoped), so a `/in/` URL
fails with `linkedin_person_not_resolvable`. Other errors: `invalid_parameter`,
`linkedin_reauth_required`, `linkedin_permission_missing` (reconnect LinkedIn),
`organization_not_found`, `rate_limited` / `linkedin_rate_limited`,
`linkedin_unavailable`.

### Comments

The same methods cover every platform that has comments — Instagram, Facebook,
YouTube, LinkedIn and TikTok. There is no per-network method: the endpoint
answers one question and `platform` says who to ask.

```javascript
// Read the comments on a post
const { comments } = await client.getPostComments({
  user: 'my-profile',
  platform: 'tiktok',
  postId: '7412345678901234567', // TikTok has no post-URL lookup, pass the video id
  limit: 20,
});

// Read the replies hanging from one of them — same question, one more parameter
const { comments: replies } = await client.getPostComments({
  user: 'my-profile',
  platform: 'tiktok',
  postId: '7412345678901234567',
  commentId: comments[0].id,
});

// LinkedIn (company Pages): pass the full comment_urn for a single call
await client.getPostComments({
  user: 'my-profile',
  platform: 'linkedin',
  postId: 'urn:li:share:7300000000000000000',
  commentId: 'urn:li:comment:(urn:li:activity:7300000000000000000,7300000000000000001)',
});

// Comment on the post, or reply to a comment
await client.createComment({
  user: 'my-profile',
  platform: 'tiktok',
  postId: '7412345678901234567',
  message: 'Thanks for watching!',
});

await client.createComment({
  user: 'my-profile',
  platform: 'tiktok',
  commentId: comments[0].id,
  message: 'Glad you liked it',
});

// Delete one
await client.deleteComment({
  user: 'my-profile',
  platform: 'tiktok',
  commentId: comments[0].id,
});
```

You can also have the first comment posted for you right after publishing, with
`firstComment` for every platform or `tiktokFirstComment` for TikTok alone.

On TikTok all of this needs the `comments` capability, which the account grants
when it connects — see
[What a TikTok connection can do](#what-a-tiktok-connection-can-do-capabilities).

Replies under a comment (`commentId`) can be read on TikTok, Threads, YouTube,
Instagram, Facebook and LinkedIn; X, Bluesky and Reddit answer
`platform_not_supported`.

- **Instagram:** numeric comment id.
- **Facebook:** `postId` is still required (its `{pageId}_` prefix picks the Page).
- **LinkedIn:** company Pages only. A bare numeric id is looked up in the post's
  first 250 comments (`linkedin_comment_not_found` if it is not there: pass the
  `comment_urn`). `after` is a numeric offset. A personal profile post gives
  `linkedin_personal_not_supported`; a Page you no longer administer,
  `linkedin_page_access_denied`.
- A malformed id gives `invalid_comment_id`, an unknown one on Instagram or
  Facebook `comment_not_found`. A comment without replies returns an empty list.

#### Moderating a comment: hide, like, pin

`commentAction()` does the three and undoes them, on any platform that supports
it. Each action carries its own inverse, and `postId` is only sent when the
platform needs it:

```javascript
await client.commentAction({
  user: 'my-profile',
  platform: 'tiktok',
  action: 'hide',
  commentId: '7412345678909999999',
  postId: '7412345678901234567',
});

await client.commentAction({
  user: 'my-profile',
  platform: 'tiktok',
  action: 'like',
  commentId: '7412345678909999999',
});

await client.commentAction({
  user: 'my-profile',
  platform: 'tiktok',
  action: 'unpin',
  commentId: '7412345678909999999',
  postId: '7412345678901234567',
});
```

| `action` | Undo | `postId` |
| --- | --- | --- |
| `hide` | `unhide` | required |
| `like` | `unlike` | not sent |
| `pin` | `unpin` | required |

On Threads, `action: 'approve'` or `'ignore'` answers a pending reply of a post published
with `threadsEnableReplyApprovals` (see `listThreadsPendingReplies()`); `hide` / `unhide`
work on any reply.

### Audience

Where the analytics methods answer *how did my posts do*, `getAudience()`
answers *who is following me*. One endpoint, one `platform` parameter, like
every other question in the API.

```javascript
const audience = await client.getAudience({
  user: 'my-profile',
  platform: 'tiktok',
  startDate: '2026-07-01',
  endDate: '2026-07-30',
});

console.log(audience.range);              // the window actually used
console.log(audience.audience.countries); // and .cities, .ages, .genders
console.log(audience.activity_by_hour);   // [{ hour: '14', followers_online: 1494 }, ...]
console.log(audience.followers_daily);    // [{ date, total, new, lost }, ...]
console.log(audience.profile_actions);    // bio link, address, email, phone, leads
console.log(audience.bio_description);
```

The window is clamped on the server: at most 60 days, and `endDate` always
before today. A wider window is trimmed to what the platform accepts instead of
failing.

Ask for a `benchmarkCategory` and the same call also returns how the account
compares with the average of that category. The accepted categories come back in
`benchmark_categories` on every response, so a picker needs no second call:

```javascript
const { benchmark_categories } = await client.getAudience({
  user: 'my-profile', platform: 'tiktok',
});

const { benchmark } = await client.getAudience({
  user: 'my-profile',
  platform: 'tiktok',
  benchmarkCategory: 'SOFTWARE_AND_APPS',
});
console.log(benchmark.average_engagement_rate, benchmark.average_video_views);
```

### Suggestions

`getSuggestions()` answers *what is worth posting about*: the hashtags or the
searches a platform suggests around a keyword. One endpoint for both, told apart
by `type`.

```javascript
const { hashtags } = await client.getSuggestions({
  user: 'my-profile',
  platform: 'tiktok',
  type: 'hashtags',
  q: 'pilates',
  countryCode: 'ES',
  language: 'es',
});
console.log(hashtags); // [{ name, view_count }, ...]

const { keywords } = await client.getSuggestions({
  user: 'my-profile',
  platform: 'tiktok',
  type: 'keywords',
  q: 'pilates',
});
```

Per-post numbers stay in `getPostAnalytics()`. On TikTok that response carries
more than the usual counters: `retention` (the curve, second by second),
`impression_sources` (For You, search, profile...), `audience_types` (followers
vs non-followers), `new_followers`, `reach` and the watch times.

Asking a platform a question it cannot answer fails with
`platform_not_supported` and the list of the ones that can.

### Direct messages

`sendDm()` and `getDmConversations()` cover Instagram, Facebook Messenger, WhatsApp and Bluesky.
`sendDm()` also sends from your
own Telegram bot (`platform: 'telegram'`) to people who started it, and
`getDmConversations({ platform: 'telegram' })` reads them once the bot's updates
are turned on. Options are camelCase; any other
key is sent to the API as given.

```javascript
// Read the inbox
const { conversations, pagination } = await client.getDmConversations({
  platform: 'instagram',
  user: 'my-profile',
  messagesLimit: 5,
});

// Reply to someone
await client.sendDm({
  platform: 'instagram',
  user: 'my-profile',
  recipientId: '17841400000000000',
  message: 'Thanks for writing!',
  buttons: [{ title: 'Open the guide', url: 'https://example.com/guide' }],
});

// Send a photo (message is optional). Up to 10 files, by public https URL:
// image (JPEG/PNG, 8 MB), video, audio or file (PDF), 25 MB each.
await client.sendDm({
  platform: 'instagram',
  user: 'my-profile',
  recipientId: '17841400000000000',
  message: 'Here is the photo',
  attachments: { type: 'image', url: 'https://example.com/photo.jpg' },
});
```

On Instagram the text goes first, as its own message, and the media follows.

#### WhatsApp DMs

WhatsApp is a messaging channel, not a place to publish: the upload methods
never send to it. Connect the profile's WhatsApp Business number (the connect
page, or `generateJwt(..., { platforms: ['whatsapp'] })`) and write from it with
`sendDm({ platform: 'whatsapp' })`. `recipientId` is the phone number in
international format. Meta bills the conversations to your WhatsApp Business
Account.

Free text, media and interactive messages only go inside the **24-hour
customer-service window** that opens each time the person writes to you.
Outside it Meta refuses (`meta_error_code` 131047): send an approved template.

```javascript
// Inside the 24 h window: text, a reply or interactive buttons
await client.sendDm({
  platform: 'whatsapp', user: 'my-profile', recipientId: '+34600000000',
  message: 'Your order is ready. Pick it up today?',
  buttons: [{ id: 'yes', title: 'Yes' }, { id: 'later', title: 'Tomorrow' }],
});

// Outside the window: an approved template
await client.sendDm({
  platform: 'whatsapp', user: 'my-profile', recipientId: '+34600000000',
  template: {
    name: 'order_ready', language: 'en_US',
    components: [{ type: 'body', parameters: [{ type: 'text', text: '#1042' }] }],
  },
});

// Media: upload a local file (or put an https `url` straight in the attachment)
const media = await client.uploadDmMedia({ platform: 'whatsapp', user: 'my-profile', file: './invoice.pdf' });
await client.sendDm({
  platform: 'whatsapp', user: 'my-profile', recipientId: '+34600000000',
  attachments: { type: media.type, media_id: media.media_id, filename: 'invoice.pdf' },
});

// Mark an inbound message as read and show "typing..." (no DM allowance used)
await client.sendDm({
  platform: 'whatsapp', user: 'my-profile', recipientId: '+34600000000',
  senderAction: 'mark_read', messageId: 'wamid.HBg...', typing: true,
});
```

Other `sendDm` fields for WhatsApp: `attachments` (up to 10, `{ type: 'image' |
'video' | 'audio' | 'document' | 'sticker', url | media_id, caption?, filename? }`),
`replyTo` (wamid), `location` (`{ latitude, longitude, name?, address? }`),
`contacts`, `list` (`{ button, sections }`), `ctaUrl` (`{ display_text, url }`),
`header`, `footer` and `reaction` (`{ message_id, emoji }`). Inbound media arrive
with a `media_id`: download them with `downloadDmMedia({ platform: 'whatsapp',
user, mediaId })`. New messages also reach you as `dm_received` webhooks.

```javascript
// Templates (Meta reviews new ones: PENDING, then APPROVED or REJECTED)
await client.listDmTemplates({ user: 'my-profile', status: 'APPROVED' });
await client.createDmTemplate({
  user: 'my-profile', name: 'order_ready', category: 'UTILITY', language: 'en_US',
  body: 'Your order {{1}} is ready.', examples: ['#1042'],
});
await client.deleteDmTemplate({ user: 'my-profile', name: 'order_ready' });

// Business profile of the number (file = new profile photo, JPEG/PNG)
await client.getWhatsappBusinessProfile({ user: 'my-profile' });
await client.updateWhatsappBusinessProfile({
  user: 'my-profile', about: 'Open 9-18', websites: ['https://example.com'], file: './logo.png',
});

// QR codes / wa.me links that open a chat with a prefilled message
const { qr_code } = await client.createWhatsappQrCode({ user: 'my-profile', prefilledMessage: 'Hi! I want to order' });
await client.listWhatsappQrCodes({ user: 'my-profile' });
await client.deleteWhatsappQrCode({ user: 'my-profile', code: qr_code.code });
```

Errors come as `err.code`: 400 `whatsapp_invalid_request`, 401
`whatsapp_reauth_required` (reconnect the number). Meta's own code is in
`err.response.meta_error_code`: 131047 outside the window (send a template),
131026 undeliverable, 131030 recipient not allowed on a test number.

#### Facebook Messenger DMs

`platform: 'facebook'` is Messenger: it writes from the profile's connected
Facebook Page (`pageId` picks another connected Page). `recipientId` is the
person's PSID, the `sender.id` of the `dm_received` webhook. As on Instagram,
you can only answer inside **Meta's 24-hour window** after the person's last
message; outside it the API answers 400 `dm_window_blocked`.

```javascript
// Inbox of the Page: conversations with the customer's name and picture
const { conversations } = await client.getDmConversations({ platform: 'facebook', user: 'my-profile' });

// Text with buttons (up to 3: { title, url } or { title, payload }) and quick replies (up to 13)
await client.sendDm({
  platform: 'facebook', user: 'my-profile', recipientId: '24680135792468013',
  message: 'Your order is ready. Anything else?',
  buttons: [{ title: 'Track order', url: 'https://example.com/track' }],
});
await client.sendDm({
  platform: 'facebook', user: 'my-profile', recipientId: '24680135792468013',
  message: 'How was it?', quickReplies: ['Great', { title: 'Not good', payload: 'BAD' }],
});

// Media: an https url, or upload a file once and reuse its attachment_id
const media = await client.uploadDmMedia({ platform: 'facebook', user: 'my-profile', file: './menu.pdf', type: 'file' });
await client.sendDm({
  platform: 'facebook', user: 'my-profile', recipientId: '24680135792468013',
  attachments: { type: 'file', attachment_id: media.attachment_id },
});

// Typing indicator / mark as seen
await client.sendDm({ platform: 'facebook', user: 'my-profile', recipientId: '24680135792468013', senderAction: 'typing_on' });
```

- `message`: up to 2,000 characters (640 with `buttons`). `replyTo` quotes a
  message by its id. `senderAction`: `typing_on`, `typing_off` or `mark_seen`.
- `attachments`: `{ type: 'image' | 'video' | 'audio' | 'file', url (https) |
  attachment_id }`; `uploadDmMedia({ platform: 'facebook' })` takes files up to 25 MB.
- Facebook accounts connected before Messenger was available must **reconnect
  Facebook once** to grant the Messenger permissions. Until then the DM calls
  fail with 403 `messenger_reconnect_required`; the link to do it is in
  `err.response.reconnect_url`.
- New Messenger messages reach your webhook as `dm_received`.

#### Bluesky DMs

Bluesky DMs need an app password created with **"Allow access to your direct
messages"** (Bluesky > Settings > Privacy and security > App passwords).
Without it every call fails with `bluesky_dm_scope_missing`: create a new app
password with that box ticked and reconnect Bluesky.

```javascript
// recipientId: handle, @handle, DID or profile link
const sent = await client.sendDm({
  platform: 'bluesky',
  user: 'my-profile',
  recipientId: 'alice.bsky.social',
  message: 'Hi @alice.bsky.social, here it is: https://example.com #launch',
});

// Share a post, reply to a message, react, mark as read...
await client.sendDm({
  platform: 'bluesky', user: 'my-profile', recipientId: 'alice.bsky.social',
  message: 'look at this',
  attachments: { type: 'post', url: 'https://bsky.app/profile/alice.bsky.social/post/3l...' },
});
await client.sendDm({
  platform: 'bluesky', user: 'my-profile', conversationId: sent.conversation_id,
  senderAction: 'react', messageId: sent.message_id, reaction: '🔥',
});

// Conversations: at most 25 per page; requests only, unread only, or one chat's history
await client.getDmConversations({ platform: 'bluesky', user: 'my-profile', status: 'request' });
await client.getDmConversations({ platform: 'bluesky', user: 'my-profile', readState: 'unread' });
await client.getDmConversations({
  platform: 'bluesky', user: 'my-profile',
  conversationId: sent.conversation_id, messagesCursor: '...',
});
```

- `message`: at most 1,000 characters and 10 `@mentions`; links, mentions and
  hashtags are clickable. Too long: `bluesky_message_too_long`.
- `senderAction`: `mark_seen` / `mark_read`, `react` / `unreact` (exactly one
  emoji in `reaction`), `delete` (for you), `accept` (a request), `mute`,
  `unmute`, `leave`. None of them counts towards the daily DM allowance.
- Buttons, quick replies, templates and typing do not exist on Bluesky and are
  rejected with 400.
- `bluesky_send_unconfirmed` (HTTP 504, `retryable: false`): the DM may have gone
  out. Check the conversation before sending it again.
- Other errors: `bluesky_recipient_unavailable` (403, with `reason`),
  `bluesky_recipient_not_found`, `bluesky_conversation_not_found`,
  `bluesky_post_not_found` (404), `bluesky_rejected` (400),
  `bluesky_reauth_required` (401), `bluesky_rate_limited` (429, `retryAfter`),
  `bluesky_chat_unavailable` / `bluesky_edge_rate_limited` (502/503).
- New Bluesky DMs reach your webhook as `dm_received` (subscribe to it with
  `updateNotificationConfig`). They are checked every few minutes, not in real time.

### AutoDM

**Per-post monitors** answer every new comment on one post: a private DM on
Instagram, a public reply on TikTok, YouTube, Facebook, Threads and Bluesky.
They stop after 15 days and a profile can start 2 per day.

```javascript
const monitor = await client.startAutodm({
  profileUsername: 'my-profile',
  postUrl: 'https://www.instagram.com/p/ABC123/',
  replyMessage: 'Here is your guide: https://example.com/guide',
  triggerKeywords: ['guide'],
});

await client.getAutodmStatus({ includeInactive: true });
await client.getAutodmLogs(monitor.monitor_id);
await client.pauseAutodm(monitor.monitor_id);   // resumeAutodm, stopAutodm, deleteAutodm
```

**Account-wide rules (Instagram, Facebook Pages)** watch the whole account instead: every post
and reel, present and future, plus story replies, story mentions and DMs with a
keyword. They never expire, up to 10 per Instagram account, and do not count
towards the 2 monitors per day.

```javascript
const { rule } = await client.createAutodmRule({
  profileUsername: 'my-profile',
  triggers: ['comment', 'story_reply', 'story_mention', 'dm_keyword'],
  triggerKeywords: ['guide'],          // required for dm_keyword
  replyMessage: 'Here is your free guide!',
  buttons: [{ title: 'Get the guide', url: 'https://example.com/guide' }],
  perUserCooldownHours: 24,            // whole number 0-720
});

const { rules } = await client.listAutodmRules({ profileUsername: 'my-profile' });
for (const r of rules) {
  if (!r.webhook.receiving_events || r.webhook.error) console.warn(r.rule_id, r.webhook.hint || r.webhook.error);
}

await client.pauseAutodmRule(rule.rule_id);   // resumeAutodmRule, deleteAutodmRule
```

**Facebook Pages** take `platform: 'facebook'`: the rule answers each new
top-level comment on any post of the Page with one private Messenger message
(`replyMode: 'private_reply'`, the default), a public reply (`'public_reply'`)
or both (`'both'` plus `publicReplyMessage`). Pass `pageId` (from
`getFacebookPages`) when the Facebook connection manages several Pages.

```javascript
await client.createAutodmRule({
  profileUsername: 'my-profile',
  platform: 'facebook',
  replyMessage: 'Here is your free guide!',
  replyMode: 'both',
  publicReplyMessage: 'Sent you the link by DM!',
  pageId: '1234567890',                // only if the connection has several Pages
});
```

**TikTok, YouTube, Threads and Bluesky** take `platform: 'tiktok' | 'youtube' |
'threads' | 'bluesky'`. These networks have no comment webhooks, so the rule
reads the account every `monitoringInterval` minutes (default and minimum 15,
YouTube 30, max 1440) and answers each new comment with a public reply
(`comment` trigger and `public_reply` only, no buttons). TikTok, Threads and
Bluesky watch the account's posts of the last 7 days (newest 10); YouTube reads
the newest comment threads of the whole channel. Only comments written after
the rule was created (or resumed) are answered. Reply max length: TikTok 150,
YouTube 1,000, Threads 500, Bluesky 300. `replyMessages` adds texts rotated
with `replyMessage` (up to 5 in total). TikTok needs a TikTok Business
connection with comment access (`reconnect_required` otherwise); Threads needs
permission to read replies (`threads_read_replies_required`). The rule's
`polling` block shows `last_poll_at`, `next_poll_at` and `last_error`.

```javascript
await client.createAutodmRule({
  profileUsername: 'my-profile',
  platform: 'tiktok',
  replyMessage: 'Link in bio!',
  replyMessages: ['Check my bio for the link', 'The link is in my bio'],
  triggerKeywords: ['link'],
  monitoringInterval: 30,
});
```

- Rules work only from Meta's webhooks. If Meta refuses the subscription the
  rule is not created: `webhook_subscription_failed` (502), reconnect Instagram.
- `status` is `active`, `paused`, `reconnect_required`, `stopped` (with
  `stop_reason`, e.g. `account_moved`) or `disabled`. A stopped rule resumes
  only once its account is back on its profile (`rule_stopped` otherwise).
- For `story_reply`, `story_mention` and `dm_keyword` the cooldown is never below
  24 hours (`message_cooldown_hours`), so two bots cannot answer each other.
- Errors: `duplicate_rule`, `rule_limit_reached`, `rule_creation_in_progress`
  (409, retry in a few seconds), `account_rules_disabled` (503).
- A post with its own monitor is answered by that monitor only.

### Webhooks

```javascript
// Subscribe the account webhook (dm_received / comment_received are opt-in)
await client.updateNotificationConfig({
  webhookUrl: 'https://example.com/upload-post',
  webhookEvents: ['upload_completed', 'dm_received', 'comment_received'],
  channels: { webhook: true },
});

// A different endpoint for one profile
await client.setProfileWebhook({
  profileUsername: 'my-profile',
  webhookUrl: 'https://example.com/hooks/my-profile',
  webhookEvents: { upload_completed: true, comment_received: true },
});

const { webhook_secret } = await client.rotateWebhookSecret();
```

Webhooks are delivered **at least once**. A timeout, connection error, `5xx`,
`408` or `429` is retried up to 6 attempts over about 8.5 hours with the same
body and the same `X-Upload-Post-Delivery` id (deduplicate on it);
`X-Upload-Post-Attempt` says which attempt it is. Other `4xx` answers are final.
Every delivery is logged for 7 days:

```javascript
const { deliveries } = await client.listWebhookDeliveries({
  status: 'failed',          // pending, delivered, failed, cancelled
  event: 'upload_completed',
  // requestId, jobId, profileUsername, limit (1-100), page (1-50)
});

const { delivery } = await client.getWebhookDelivery(deliveries[0].delivery_id); // with payload
const { delivery: again } = await client.redeliverWebhook(delivery.delivery_id);
console.log(again.delivery_id, again.redelivery_of);
```

A redelivery is a new delivery (`X-Upload-Post-Redelivery-Of` names the
original) sent to the webhook URL configured now. It fails with 409 and
`error.reason` `webhook_removed`, `event_unsubscribed` or `blocked_url` when
there is nowhere to send it.

### Phone numbers

Buy a phone number inside Upload-Post and use it for WhatsApp, SMS and calls
([guide](https://docs.upload-post.com/api/phone-numbers)). Paid plans only (a
trial or the Free plan answers `402` `phone_numbers_paid_plan_required` with
`upgrade_url`).

**Price.** There is no single price: it depends on the country and the number
type. The monthly price is our carrier's monthly cost × 1.5, rounded up to the
next whole amount, with a minimum of 3 and a maximum of 30 (a number that
would cost more than 30 is not offered). No setup fee.

| Carrier cost / month | × 1.5 | Monthly price |
| :-- | :-- | :-- |
| $1.00 | $1.50 | 3 (minimum) |
| $2.40 | $3.60 | 4 |
| $7.30 | $10.95 | 11 |
| $19.50 | $29.25 | 30 |
| above $20.00 | over $30 | not offered |

`listPhoneNumberCountries` gives the real price of each country and type (`monthly_cents`,
`currency`). It is charged on your subscription (prorated now, then each
renewal; annual plans pay 12 months) in the account's billing currency, USD,
EUR or GBP, with the same amount in each ($3 = 3 EUR = 3 GBP); an account
billed in another currency gets `409` `phone_numbers_currency_unsupported`.
Usage (outbound SMS, forwarded minutes, recording, transcription) goes on the
next invoice. Numbers
**cannot call emergency services** (112/911) and make no outbound calls. If
phone numbers are not available for your account yet, `getPhoneNumbersConfig`
answers `enabled: false` and the other methods `403` `phone_numbers_not_available`.

```javascript
import { randomUUID } from 'crypto';

// 1. Can this account buy, and which terms apply?
const config = await client.getPhoneNumbersConfig(); // { enabled, can_purchase, reason?, terms_version, terms_url, ... }

// 2. Pick a number (countries: US, GB, ES, FR, DE, IT, MX, BR; types local, mobile, national)
const { countries } = await client.listPhoneNumberCountries(); // per type: monthly_cents, needs_kyc, sms, sms_send
const { numbers } = await client.searchAvailablePhoneNumbers({ country: 'ES', numberType: 'mobile', sms: true });

// 3. Buy it. purchaseIntentId is your idempotency key: repeat it to retry
//    safely, it never charges twice.
const bought = await client.purchasePhoneNumber({
  profileUsername: 'my-profile',
  country: 'ES',
  numberType: 'mobile',
  phoneNumber: numbers[0].phone_number,
  purchaseIntentId: randomUUID(),
  endUser: {
    type: 'business',            // or 'individual'
    first_name: 'Ana', last_name: 'García', business_name: 'Acme SL',
    phone: '+34600111222', email: 'ana@example.com',
    address: { street_address: 'Calle Mayor 1', locality: 'Madrid', postal_code: '28013', country_code: 'ES' },
  },
  acceptTerms: true,             // no emergency calls, acceptable use: config.terms_url
  termsVersion: config.terms_version, // e.g. '2026-11-28'
  immediateStartConsent: true,   // required when endUser.type is 'individual' (consumers)
});
// 200: status 'active'. 202:
// - 'kyc_required': nothing charged yet, send the documents (below);
// - 'pending_regulatory': paid, our carrier is reviewing the documents
//   (phone_number_activated or phone_number_declined webhook);
// - 'pending_payment': paid, our carrier is still confirming the order. Within
//   about 15 minutes it ends 'active' (phone_number_activated webhook) or
//   'failed' with the charge refunded: poll getPhoneNumber({ numberId }).
// Repeating the same purchaseIntentId returns the same number.
```

Consumers (`end_user.type` `individual`) must also send `immediateStartConsent: true`: they ask
to start the service now, within the 14-day withdrawal period (if they withdraw
they pay the days already provided; the right ends once the service has been
fully provided). Without it the API answers `400` `immediate_start_consent_required`
(with `consent_text` and `terms_url`); it is ignored for businesses.

Some countries need identity documents. `getPhoneNumberKycFields` lists them;
send them with the same body as the purchase. The SDK sends the documents
base64-encoded in JSON (PDF, JPG or PNG, up to 10 MB each):

```javascript
import fs from 'fs';

const { fields } = await client.getPhoneNumberKycFields({ country: 'DE', numberType: 'local' });
// fields.requirements: [{ requirement_id, label, kind: 'text' | 'date' | 'address' | 'file', ... }]
await client.submitPhoneNumberKyc({
  ...purchaseBody,               // the same fields as purchasePhoneNumber
  values: { req_tax_id: 'DE123456789' },          // text and date requirements
  documents: {                                    // file requirements
    req_id_document: { filename: 'id.pdf', content_base64: fs.readFileSync('id.pdf').toString('base64') },
  },
});
// 202 pending_regulatory until approved, or pending_payment as for a purchase.
// Declined: regulatory_declined keeps the payment (see "Fix a declined identity review").
```

SMS, calls and the codes to connect WhatsApp (ids are `pn_...`):

```javascript
const numberId = bought.phone_number.id;

// SMS (US/CA numbers receive SMS but cannot send yet; STOP opt-outs are honoured)
await client.sendPhoneNumberSms({ numberId, to: '+34600999888', text: 'Your order has shipped' });
const { messages } = await client.listPhoneNumberMessages({ numberId, limit: 50 });

// Calls: forward to a number of the same country, voicemail with transcription
await client.updatePhoneNumberVoice({
  numberId, forwardTo: 'tel:+34600111222', voicemailEnabled: true, transcriptionLanguage: 'es',
}); // forwardTo: '' turns forwarding off
const { calls } = await client.listPhoneNumberCalls({ numberId }); // recording URL valid 1 h, transcript

// WhatsApp: there are no pre-verified numbers. Prepare the number, then in the
// dashboard's WhatsApp connect add it and choose "Phone call" (not SMS):
// Upload-Post answers Meta's call and the code shows up in listPhoneNumberCodes.
await client.preparePhoneNumberWhatsapp({ numberId, language: 'en' }); // 30-minute window
const { codes } = await client.listPhoneNumberCodes({ numberId });       // poll every few seconds

// Usage and charges of the month
const usage = await client.getPhoneNumbersUsage(); // currency, lines, totals, total, today, daily_cap
```

Releasing is final: WhatsApp on the number stops working, the carrier may give
the number to someone else later and the monthly charge stops (no proration).
Releasing a number whose identity review was declined cancels the purchase and
refunds it. It needs `confirm: true` (otherwise `400` `confirmation_required`). To keep the
number with another carrier, `getPhoneNumberPortOutInfo` gives what the new
carrier needs.

```javascript
await client.releasePhoneNumber({ numberId, confirm: true });
```

Webhooks (opt-in: list them in `webhookEvents`): `sms_received` (`message`),
`call_received` and `voicemail_received` (`call`), `phone_number_activated`,
`phone_number_declined`, `phone_number_released` and `phone_number_port_out`
(`number`, plus `reason` or `port_out_status`), `phone_number_kyc_comment` (the
identity reviewer wrote: `number`, `comment`) and `phone_number_kyc_resubmitted`
(corrections sent: `number`, `order`). Every body has `event`,
`platform: 'phone'`, `account_id` (the `pn_...` id), `phone_number` and
`profile_username` (type `PhoneNumberWebhookPayload`). Only the account owner
can buy, send documents, fix a declined review, create KYC links, release or
port out a number (team members get `403` `phone_numbers_owner_only`). Terms: https://docs.upload-post.com/resources/phone-number-terms

#### Fix a declined identity review

A declined review does not refund at once: the number goes `regulatory_declined`,
the payment is kept and the monthly charge is paused (nothing renews), and you
get an email and the `phone_number_declined` webhook. Fix it and send it again,
with no second charge. The number shows `declined_at` and `remediation_deadline_at`
(the last day to fix it). If nothing is fixed within 30 days, or you release the
number, the purchase is cancelled and refunded and the number released. Once
approved the number goes `active`: nothing more is charged for the period already
paid; after it, billing resumes (the time to the next renewal is prorated).

```javascript
const declinedId = bought.phone_number.id; // a regulatory_declined number

// What was declined, what to send again and what the reviewer wrote
const fix = await client.getPhoneNumberKycRemediation({ numberId: declinedId });
// fix.requirements: [{ requirement_id, label, kind, status, needs_fix }], fix.fields (same shape
// as getPhoneNumberKycFields), fix.comments: [{ id, from: 'reviewer' | 'you', body, created_at }]

// Send ONLY the corrections: values, base64 documents and/or end_user (a new address)
const resent = await client.remediatePhoneNumberKyc({
  numberId: declinedId,
  documents: {
    req_id_document: { filename: 'id.pdf', content_base64: fs.readFileSync('id-new.pdf').toString('base64') },
  },
});
// resent.status: 'pending_regulatory' again (phone_number_kyc_resubmitted webhook).
// If the number is gone the API answers 409 phone_number_unavailable with keeps_payment: true:
// call it again with phoneNumber set to another available number of the same country and
// type at no higher price (a dearer one answers 409 phone_numbers_type_not_offered).
// 409 phone_number_remediation_in_progress (another correction is being sent) or 503
// phone_numbers_capacity (a new carrier order is not possible right now): the payment is
// kept, try again later. order 'order_unknown': resolved automatically, no second order.

// Answer the reviewer (text up to 2000 characters, optional PDF/JPG/PNG attachments up to 10 MB)
await client.replyPhoneNumberKycReviewer({ numberId: declinedId, text: 'The new ID is attached.' });
```

#### Let your customers verify their identity with a link

When the number is for one of your customers, create a link instead of
collecting their documents yourself. The link opens a white-label page (your
`branding`, no login, single use, valid 7 days) where your customer fills in
the identity details and documents and accepts the phone-number terms. The
purchase is billed to **your** account: a paid plan is checked when the link is
created and again when the page is submitted (`402`
`phone_numbers_paid_plan_required`). After submitting, the page sends your
customer to `redirect_url?kyc=submitted&country=XX`, and the number follows the
normal identity review (webhooks as above). At most 20 active links (`409`
`phone_kyc_links_limit`). Step by step: [shareable KYC links guide](https://docs.upload-post.com/guides/phone-number-kyc-link).

```javascript
const link = await client.createPhoneNumberKycLink({
  profileUsername: 'client-a',
  country: 'ES',
  numberType: 'local',
  // phoneNumber: '+34911234567',   // optional: a number from searchAvailablePhoneNumbers
  branding: { company_name: 'Acme', logo_url: 'https://example.com/logo.png', brand_color: '#4F46E5' },
  redirectUrl: 'https://example.com/phone-done', // https only
  language: 'es',                                // en, es or pt-BR
});
// { id: 'kl_...', url: 'https://app.upload-post.com/phone-kyc/...', expires_at }: send url to your customer.

// Status of each link (active, used, expired, revoked) and the number it bought (number_id)
const { links } = await client.listPhoneNumberKycLinks();

// Stop a link at once (the page answers 410). A used link answers 409 phone_kyc_link_used:
// release the number instead.
await client.revokePhoneNumberKycLink({ linkId: link.id });
```

### TikTok Ads

Run TikTok ads on your own TikTok ad account
([guide](https://docs.upload-post.com/api/tiktok-ads)). TikTok charges the ad
spend to that ad account; Upload-Post never does. Everything is created
**paused** unless you send `status: 'active'`.

Connect the ad account once with `startTiktokAdsConnection` (open the returned
`authorize_url` in a browser; the Upload-Post dashboard finishes it). With
several ad accounts, pick one per call with `advertiserId`, or send
`profileUsername` to use only the account linked to that profile.

**Boost a post** of the TikTok account linked to the ad account in one call
(campaign + ad group + Spark Ad):

```javascript
const { identities } = await client.listTiktokAdsIdentities({ profileUsername: 'my-profile' });
const { posts } = await client.listTiktokSparkPosts({ profileUsername: 'my-profile', identityId: identities[0].identity_id });

const boost = await client.boostTiktokPost({
  profileUsername: 'my-profile',
  identityId: identities[0].identity_id,
  postId: posts[0].item_id,
  goal: 'reach',                                   // reach | video_views | traffic | followers
  budget: { amount: 20, type: 'daily' },           // TikTok's minimum is about 20 EUR a day per ad group
  targeting: { countries: ['ES'], age_min: 18, age_max: 44 },  // nested keys go as the API names them
  pauseAllLevels: true,                            // campaign, ad group and ad all paused
  idempotencyKey: 'boost-summer-001',
});

// Start it: with pauseAllLevels resume the three; without it, the campaign alone.
await client.resumeTiktokAd({ profileUsername: 'my-profile', adId: boost.ad_id });
await client.resumeTiktokAdgroup({ profileUsername: 'my-profile', adgroupId: boost.adgroup_id });
await client.resumeTiktokCampaign({ profileUsername: 'my-profile', campaignId: boost.campaign_id });

const report = await client.getTiktokCampaignInsights({ profileUsername: 'my-profile', campaignId: boost.campaign_id, breakdown: 'day' });
```

Step by step: `createTiktokCampaign`, `createTiktokAdgroup` (budget, schedule,
targeting) and `createTiktokAd` (`identityId` + `postId`, optional
`landingPageUrl` and `callToAction`). Edit with `updateTiktokCampaign`,
`updateTiktokAdGroup` and `updateTiktokAd`; `pause*`, `resume*` and `delete*`
(`confirm: true`) per level. TikTok's rules the API reports: a
`callToAction` needs a `landingPageUrl` (`tiktok_ads_cta_needs_landing_page`),
`VIEW_PROFILE` only with the `followers` goal, the text of an ad made from a post
is its caption (`tiktok_ads_spark_text_fixed`), a campaign without its own budget
is edited through its ad groups (`campaign_without_budget`), and without an age
range only people aged 18 and over see the ad. Every method is listed under
"TikTok Ads" in [Everything else in the API](#everything-else-in-the-api).

**Any other TikTok Marketing API endpoint** goes through `tiktokAdsApi(method,
endpoint, options)`: `endpoint` is TikTok's path without `/open_api/v1.3/`, and
the parameters are TikTok's own names, unchanged (GET `params`, POST `body`,
`files` for uploads). Upload-Post fills in the ad account and answers
`{ success, data, request_id, warnings? }` with TikTok's `data` as is.
`listTiktokAdsOperations({ area, q })` lists every accepted operation with its
required parameters and a link to TikTok's documentation.

```javascript
const { data } = await client.tiktokAdsApi('GET', 'report/integrated/get', {
  advertiserId: '7000000000000000001',
  params: {
    report_type: 'BASIC', data_level: 'AUCTION_CAMPAIGN', dimensions: ['campaign_id', 'stat_time_day'],
    metrics: ['spend', 'impressions'], start_date: '2026-12-01', end_date: '2026-12-07',
  },
});

// Created paused: no status means TikTok's DISABLE.
await client.tiktokAdsApi('POST', 'campaign/create', {
  body: { campaign_name: 'Winter', objective_type: 'TRAFFIC', budget_mode: 'BUDGET_MODE_INFINITE' },
  idempotencyKey: 'winter-001',
});
```

Deletes and irreversible changes need `confirm: true`. Operations that move or
commit money also need `confirm: true` and may not be available for your account
(`tiktok_ads_spend_ops_disabled`). Operations the ad account has not authorized
answer `tiktok_ads_permission_denied`; `getTiktokAdsCapabilities()` lists what
needs the ad account to be reconnected (`reconnect_required_for`).

### Pinterest Ads

Run Pinterest ads on your own Pinterest ad account
([guide](https://docs.upload-post.com/api/pinterest-ads)). Pinterest charges the
ad spend to that ad account; Upload-Post never does. Everything is created
**paused** unless an item sets `status: 'ACTIVE'`. Money is in micro-currency of
the ad account (1 EUR = 1000000).

Connect the ad account once with `startPinterestAdsConnection` (open the
returned `authorize_url` in a browser; the Upload-Post dashboard finishes it).
Connecting ads does not change the profile's Pinterest publishing connection.
With several ad accounts, pick one per call with `adAccountId`, or send
`profileUsername` to use only the account linked to that profile.

```javascript
const ad_account = { adAccountId: '549755885175' };

const { items: [campaign] } = await client.createPinterestCampaigns({
  ...ad_account, name: 'Spring sale', objective_type: 'AWARENESS',
  daily_spend_cap: 25000000,                       // 25 EUR a day; then ad groups carry no budget
});
const { items: [adGroup] } = await client.createPinterestAdGroups({
  ...ad_account, campaign_id: campaign.id, name: 'Spain', billable_event: 'IMPRESSION',
  bid_strategy_type: 'AUTOMATIC_BID',
  targeting_spec: { LOCATION: ['ES'] },             // countries here; GEO is for regions and postal codes
});
const { items: pins } = await client.listPinterestAdsPins({ ...ad_account });
const { items: [ad], errors } = await client.createPinterestAds({
  ...ad_account, ad_group_id: adGroup.id, pin_id: pins[0].id, creative_type: 'REGULAR',  // VIDEO for a video Pin
});

// Start it: the ad, its ad group and its campaign must all be ACTIVE.
await client.resumePinterestCampaign({ ...ad_account, campaignId: campaign.id });

const report = await client.getPinterestAdsInsights({ ...ad_account, level: 'campaign', ids: campaign.id, granularity: 'DAY' });
```

`createPinterest*` take one object or `items` (up to 30); Pinterest refuses
some items with a reason, listed in `errors`. Edit with
`updatePinterestCampaign`, `updatePinterestAdGroup` and `updatePinterestAd`
(the status only changes if you send it); `pause*`, `resume*` (can start
spending right away) and `archive*` (cannot be undone) per level. Lists take
Pinterest's filters (`entityStatuses`, `campaignIds`, `adGroupIds`, `adIds`,
`pageSize`, `bookmark`).

Everything else of Pinterest API v5 for ads (audiences, customer lists,
keywords, conversion tags, targeting values, reports...) goes through the
gateway: `describePinterestAdsApi` lists the operations, and
`getPinterestAdsApi`, `postPinterestAdsApi`, `patchPinterestAdsApi` and
`deletePinterestAdsApi` (`confirm: true`) call them with `endpoint` = the
Pinterest path without `ad_accounts/{ad_account_id}/` and Pinterest's own query
parameters and body fields. A body that is a list goes through the
`createPinterest*` / `updatePinterest*` methods. Operations still in beta at
Pinterest answer `503`. Every method is listed under "Pinterest Ads" in
[Everything else in the API](#everything-else-in-the-api).

### X Ads

Run X (Twitter) ads on your own X ad account
([guide](https://docs.upload-post.com/api/x-ads)). X charges the ad spend to the
payment method of that ad account; Upload-Post never does. Everything is created
**paused** unless you send `status: 'ACTIVE'`. Money is a whole number of micros
of the ad account's currency (`5500000` is 5.50), and every id is a string,
post ids included.

Connect the ad account once with `startXAdsConnection` (open the returned
`authorize_url` in a browser; the Upload-Post dashboard finishes it). Ads and
publishing share one X authorization per X user: your profiles keep publishing,
but if that X user is also connected in another Upload-Post account, X has to be
reconnected there. With several ad accounts, pick one per call with `accountId`,
or send `profileUsername` to use only the account linked to that profile.

The shortest way is to boost a post that is already on X:

```javascript
const xAds = { accountId: '18ce54abc1d' };

const { options: [madrid] } = await client.listXAdsTargetingOptions({ ...xAds, kind: 'locations', q: 'Madrid', locationType: 'CITIES' });
const boost = await client.boostXPost({
  ...xAds, postId: '1990000000000000001', name: 'Launch post',
  dailyBudgetAmountLocalMicro: 10000000,           // 10.00 a day
  totalBudgetAmountLocalMicro: 50000000,           // optional cap
  endTime: '2027-01-08T00:00:00Z',
  targeting: [{ targeting_type: 'LOCATION', targeting_value: madrid.targeting_value }],
});

// Start it: the line item and its campaign must both be ACTIVE.
await client.resumeXAdsLineItem({ ...xAds, lineItemId: boost.line_item_id });
await client.resumeXAdsCampaign({ ...xAds, campaignId: boost.campaign_id });

const report = await client.getXAdsInsights({ ...xAds, entity: 'CAMPAIGN', entityIds: boost.campaign_id, granularity: 'DAY' });
```

Or build it yourself, campaign → line item → targeting → promoted post:

```javascript
const { campaign_id } = await client.createXAdsCampaign({ ...xAds, name: 'Spring sale', totalBudgetAmountLocalMicro: 100000000 });
const { line_item_id } = await client.createXAdsLineItem({
  ...xAds, campaignId: campaign_id, objective: 'ENGAGEMENTS', productType: 'PROMOTED_TWEETS',
  placements: ['ALL_ON_TWITTER'], dailyBudgetAmountLocalMicro: 10000000,
  startTime: '2027-01-01T00:00:00Z', endTime: '2027-01-08T00:00:00Z',
});
await client.addXAdsTargeting({ ...xAds, lineItemId: line_item_id, criteria: [{ targeting_type: 'LANGUAGE', targeting_value: 'en' }] });
await client.createXAdsPromotedPosts({ ...xAds, lineItemId: line_item_id, postId: '1990000000000000001' });
```

- **Budgets:** a campaign takes no daily budget, only an optional total cap; the
  daily budget is required on every line item.
- **Objective:** all the line items of a campaign share the same one.
- **Targeting:** without it X serves the ad **worldwide**. Add it before you resume.
- **Edit:** `updateXAdsCampaign` and `updateXAdsLineItem` change only the fields
  you send; `null` empties an optional one, such as the total budget.
- **Delete:** every `deleteXAds*` needs `confirm: true` and X cannot undo it.
  `disconnectXAdsAccount` leaves the campaigns running on X: pause them first.
- **Never repeat a write on your own:** the SDK sends each one once. If the error
  has `err.code === 'write_outcome_unknown'`, the change may be applied: check X
  Ads Manager. A boost that stops half way lists what it created in
  `err.response.details.created`. With `idempotencyKey` (creates, edits, pause and
  resume), a second request with the same key within 10 minutes answers `409`
  `duplicate_request` instead of repeating the change.

`createXAdsAudience` and `updateXAdsAudienceUsers` (up to 2500 users per call,
hashed by Upload-Post before they reach X) reach your own customers, and
`listXAdsLeadForms` reads your lead forms. Every method is listed under "X Ads" in
[Everything else in the API](#everything-else-in-the-api).

### LinkedIn Ads

Run LinkedIn ads on your own LinkedIn ad account
([guide](https://docs.upload-post.com/api/linkedin-ads)). LinkedIn charges the ad
spend to the payment method of that ad account; Upload-Post never does. Everything
is created as a **draft** unless you send another status. Money is an amount in the
ad account's currency.

Connect the ad account once with `startLinkedinAdsConnection` (open the returned
`authorize_url` in a browser; the Upload-Post dashboard finishes it). It is a
sign-in of its own: connecting or disconnecting it never touches the LinkedIn
connection your profiles publish with. With several ad accounts, pick one per call
with `accountId`, or send `profileUsername` to use only the account linked to that
profile.

The shortest way is to boost a post of one of your Pages:

```javascript
const liAds = { accountId: '512345678' };

const { pages: [page] } = await client.listLinkedinAdsPages(liAds);
const { posts: [post] } = await client.listLinkedinAdsPagePosts({ ...liAds, organizationId: page.organization_id });
const { entities: [madrid] } = await client.searchLinkedinAdsTargetingEntities({ ...liAds, facet: 'locations', query: 'Madrid' });
const targeting = { include: { and: [{ or: { 'urn:li:adTargetingFacet:locations': [madrid.urn] } }] } };

const boost = await client.boostLinkedinAdsPost({
  ...liAds, postUrn: post.id, name: 'Launch post',
  dailyBudget: 50, unitCost: 8,                    // in the ad account's currency
  targetingCriteria: targeting, politicalIntent: 'NOT_POLITICAL',
});

// Start it: the campaign group, the campaign and the creative must all be ACTIVE.
await client.resumeLinkedinAdsCampaignGroup({ ...liAds, objectId: boost.campaign_group_id });
await client.resumeLinkedinAdsCreative({ ...liAds, objectId: boost.creative_id });
await client.resumeLinkedinAdsCampaign({ ...liAds, objectId: boost.campaign_id });

const report = await client.getLinkedinAdsInsights({ ...liAds, level: 'campaign', ids: boost.campaign_id, granularity: 'daily' });
```

Or build it yourself, campaign group → campaign → creative. These bodies use
**LinkedIn's own field names** (`runSchedule`, `costType`, `targetingCriteria`...),
sent exactly as you write them:

```javascript
const usd = (amount) => ({ amount: String(amount), currencyCode: 'USD' });
const { campaign_group_id } = await client.createLinkedinAdsCampaignGroup({ ...liAds, name: 'Spring', runSchedule: { start: Date.now() } });
const { campaign_id } = await client.createLinkedinAdsCampaign({
  ...liAds, campaignGroupId: campaign_group_id, name: 'Spring posts',
  type: 'SPONSORED_UPDATES', objectiveType: 'ENGAGEMENT', costType: 'CPM', unitCost: usd(8), dailyBudget: usd(50),
  runSchedule: { start: Date.now() }, locale: { country: 'US', language: 'en' },
  targetingCriteria: targeting, offsiteDeliveryEnabled: false, politicalIntent: 'NOT_POLITICAL',
});
await client.createLinkedinAdsCreative({ ...liAds, campaignId: campaign_id, name: 'Launch post', content: { reference: post.id } });
```

Read the leads of your lead forms, and send conversions back to LinkedIn:

```javascript
const { leads } = await client.listLinkedinAdsLeads({ ...liAds, formId: '901', since: '2027-01-01T00:00:00Z' });

const { conversion_id } = await client.createLinkedinAdsConversion({ ...liAds, name: 'Purchase', type: 'PURCHASE', autoAssociation: 'ALL_CAMPAIGNS' });
await client.sendLinkedinAdsConversionEvents({
  ...liAds, conversionId: conversion_id,
  events: [{ happened_at: Date.now(), email: 'ana@example.com', value: 49.9, currency: 'EUR', event_id: 'order-1' }],
});
```

- **Ids:** campaign groups, campaigns and creatives all take theirs as `objectId`.
- **Audience size:** LinkedIn only serves 300 members or more. Check it with
  `countLinkedinAdsAudience`.
- **Objectives:** `BRAND_AWARENESS`, `ENGAGEMENT`, `WEBSITE_VISIT`, `VIDEO_VIEW`,
  `WEBSITE_CONVERSION` and `LEAD_GENERATION`. A boost with `LEAD_GENERATION` also needs
  `leadgenCallToAction: { destination: 'urn:li:adForm:<form_id>', label: 'SIGN_UP' }`.
- **Bid:** `getLinkedinAdsBudgetPricing` suggests one in the ad account's currency. With
  an automatic bid (`optimizationTargetType` `MAX_CLICK`, `MAX_IMPRESSION`...) leave
  `unitCost` out.
- **Political ads:** `politicalIntent` (`POLITICAL` or `NOT_POLITICAL`) is a legal
  declaration that you make as the advertiser. LinkedIn does not accept political ads
  aimed at the EU.
- **Ads-only posts:** `createLinkedinAdsPost` publishes `commentary` as you write it.
  Do not escape anything; hashtags work.
- **Edit:** `updateLinkedinAds*` change only the fields you send. In a campaign group, a
  campaign or a creative, `null` removes a field: `totalBudget: null`.
- **Stop:** pausing the campaign stops its ads. An ad in review cannot be paused.
- **Delete:** `deleteLinkedinAds*` and `removeLinkedinAdsAccountUser` need
  `confirm: true`. A draft is deleted; anything else goes to `PENDING_DELETION`.
  `disconnectLinkedinAdsAccount` leaves the campaigns running on LinkedIn: pause
  them first. If it was the default ad account and several remain, there is no default
  until you choose one.
- **Leads and conversions** need their LinkedIn permissions on the connection. If
  they answer `403` `linkedin_ads_scope_missing`, connect the ad account again.
- **Leads:** `formId` reads the current version of the form unless you send
  `formVersion`. The leads of events, Page forms and product pages (`leadType`) belong
  to a Page: send `organizationId`.
- **Conversion events:** at most 90 days old. Each one needs `email`, `sha256_email`,
  `user_ids`, `external_ids`, or `first_name` with `last_name`. `currency` is the ad
  account's by default.
- **Personal data:** Upload-Post hashes the emails of conversion events before they
  reach LinkedIn, and stores neither the events nor the leads.
- **Never repeat a write on your own:** the SDK sends each one once. If the error
  has `err.code === 'write_outcome_unknown'`, the change may be applied: check
  LinkedIn Campaign Manager. A boost that LinkedIn rejects half way deletes its
  drafts; what is left on LinkedIn is in `err.response.details.created`. With
  `idempotencyKey`, where the method takes it,
  a second request with the same key within 10 minutes answers `409`
  `duplicate_request` instead of repeating the change.

Every method is listed under "LinkedIn Ads" in
[Everything else in the API](#everything-else-in-the-api).

### Teams

A team member acts on the owner's account by passing the owner's email:

```javascript
const owner = new UploadPost('MEMBER_API_KEY', { actAsUser: 'owner@example.com' });
await owner.listUsers();
```

When the owner's plan covers fewer seats than it has members (after a
downgrade), the last invited members are **suspended, not removed**: their
requests fail with HTTP 403 and `error.code === 'TEAM_SEAT_SUSPENDED'` until the
owner upgrades or removes someone. `listTeamMembers()` (owner) and
`listSharedAccounts()` (member) show `suspended` and `suspended_reason`.

#### Roles and post approvals (not generally available yet)

Team roles (admin, editor, contributor, viewer) and the approval queue are
**not generally available yet**: while they are switched off the approval
methods answer HTTP 503 (`post_approvals_disabled`) and every member acts as an
Admin. The owner invites members and sets their role and profiles in the
dashboard; that is not done with the API key. With the API you can read them:
`getTeamRoles()` (roles and your own), `listTeamMembers()` and
`listSharedAccounts()` (each entry adds `role` and `profiles`, `null` = every
profile) and `listTeamAudit()` (owner and Admins).

When an Editor uploads, the post is **not** published or scheduled: the upload
answers HTTP 202 with `pending_approval: true`, `approval_id`,
`approval_status: 'pending_approval'` and `job_id: null` (a Contributor gets
`approval_status: 'draft'`). A reviewer (owner or Admin) decides:

```javascript
const { items } = await client.listPostApprovals({ status: 'pending_approval' });
const { counts, total } = await client.listPostApprovals({ countOnly: true });

const { item } = await client.getPostApproval({ approvalId: items[0].approval_id });
// version is required: the item.version you reviewed (409 approval_version_changed otherwise)
await client.approvePostApproval({ approvalId: item.approval_id, version: item.version });
// or: comment is required to reject
await client.rejectPostApproval({ approvalId: item.approval_id, comment: 'Fix the caption' });
```

`editPostApproval()` and `withdrawPostApproval()` change or withdraw an open
item. The end client of a white-label profile can decide too: generate the
profile JWT with `generateJwt(username, { clientApproval: true })` and call
`listClientPostApprovals({ token })`, `approveClientPostApproval({ token,
approvalId, version })` or `rejectClientPostApproval({ token, approvalId,
comment })` with that JWT instead of the API key.

### Post actions, best times, queue, Telegram, Bluesky and Google Business

Editing and reposting published posts, the best time to post, the queue, and
the management endpoints of Telegram, Bluesky and Google Business are plain
methods that take one options object and send it to the API **without dropping
anything**: top-level camelCase keys become the API's snake_case names
(`locationId` → `location_id`; snake_case keys are sent as given) and nested
objects keep their own shape, so Telegram and Google objects go through
untouched. A file field (`file`, `photo`, `animation`, `sticker`, `avatar`,
`banner`, `telegramMedia`...) given as a local path, stream or `Buffer` turns
the request into `multipart/form-data`; URLs and Telegram `file_id`s stay
strings. Each method links to its page in the API docs for the full list of
fields.

```javascript
// Best hours to post on Instagram, and a queue that fills them by itself
const { best_times } = await client.getBestTimes({ profileUsername: 'my-profile', platform: 'instagram', top: 3 });
await client.updateQueueSettings({ profileUsername: 'my-profile', slots: 'auto', autoSlotsCount: 3, autoPlatforms: ['instagram', 'tiktok'] });

// Telegram: pin a post, forward it to another chat, delete every message of an album
await client.editPost({ user: 'my-profile', platform: 'telegram', postId: '42', action: 'pin' });
await client.repostPost({ user: 'my-profile', platform: 'telegram', postId: '42', mode: 'copy', targetChatId: '@other_channel' });
await client.unpublishPost({ user: 'my-profile', platform: 'telegram', postId: '42', deleteAllMessages: true });

// Telegram chat management
await client.createTelegramInviteLink({ user: 'my-profile', name: 'Newsletter', createsJoinRequest: true });
await client.updateTelegramChatInfo({ user: 'my-profile', photo: './logo.jpg' });   // multipart

// Bluesky: bookmark a post, read notifications, save a draft
await client.postAction({ user: 'my-profile', platform: 'bluesky', action: 'bookmark', postId: 'at://did:plc:.../app.bsky.feed.post/3l...' });
const { notifications } = await client.getBlueskyNotifications({ user: 'my-profile', limit: 20 });
await client.createBlueskyDraft({ user: 'my-profile', posts: [{ text: 'Coming soon' }] });

// Google Business: reviews, gallery, daily metrics, strict location edits
const { reviews } = await client.listGoogleBusinessReviews({ user: 'my-shop', pageSize: 20 });
await client.replyToGoogleBusinessReview({ user: 'my-shop', reviewName: reviews[0].name, comment: 'Thank you!' });
await client.uploadGoogleBusinessMedia({ user: 'my-shop', file: './dining-room.jpg', category: 'INTERIOR' });
await client.getGoogleBusinessPerformance({ user: 'my-shop', metrics: ['call_clicks', 'website_clicks'], startDate: '2026-10-01', endDate: '2026-10-31' });
await client.updateGoogleBusinessLocationInfo({ user: 'my-shop', editMode: 'strict', dryRun: true, phone: '+34 900 000 000' });
```

Telegram analytics come from `getAnalytics('my-profile', { platforms: ['telegram'] })`
(subscribers or members, reactions, boosts), and Telegram DMs from your own bot
go through `sendDm({ platform: 'telegram', ... })`.

#### Posts: edit, repost, actions

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`editPost`](https://docs.upload-post.com/api/edit-post) | `POST /api/uploadposts/posts/edit` | Edit a published post (Facebook, LinkedIn, X, Google Business, Telegram: text, buttons, pin/unpin, stop a poll, live location, replace the media). |
| [`repostPost`](https://docs.upload-post.com/api/repost) | `POST /api/uploadposts/posts/repost` | Repost / reshare a post (LinkedIn, X, Threads; Telegram forward or copy with `mode`, `post_ids`, `all_messages`). |
| [`postAction`](https://docs.upload-post.com/api/bluesky-post-actions) | `POST /api/uploadposts/posts/action` | Act on a published post: Telegram reactions and forward/copy; Bluesky bookmark/unbookmark, pin/unpin, reply and quote settings, detach/reattach quotes. |
| [`savePost`](https://docs.upload-post.com/api/save-pin) | `POST /api/uploadposts/posts/save` | Save a post: a Pinterest Pin to a board, or a Bluesky bookmark (`platform: "bluesky"`). |

#### Best time to post and queue

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`getBestTimes`](https://docs.upload-post.com/api/best-times) | `GET /api/uploadposts/best-times` | Best hours to publish for a connected account, with `source` and `confidence` (`timezone`, `top`, `refresh`, `page_urn`, `facebook_page_id`). |
| [`getQueueSettings`](https://docs.upload-post.com/api/queue-system) | `GET /api/uploadposts/queue/settings` | Queue settings, including `slots_mode`, `auto_slots` and `effective_slots`. |
| [`updateQueueSettings`](https://docs.upload-post.com/api/queue-system) | `POST /api/uploadposts/queue/settings` | Update the queue. `slots: "auto"` (or `slots_mode: "auto"`) fills the best hours automatically (`auto_slots_count`, `auto_platforms`, `refresh`); a `slots` array switches back to fixed slots. |
| [`getQueuePreview`](https://docs.upload-post.com/api/queue-system) | `GET /api/uploadposts/queue/preview` | Upcoming queue slots and what is scheduled in each (`count`, max 50). |
| [`getNextQueueSlot`](https://docs.upload-post.com/api/queue-system) | `GET /api/uploadposts/queue/next-slot` | Next free queue slot. |
| [`markQueueSlotFull`](https://docs.upload-post.com/api/queue-system) | `POST /api/uploadposts/queue/slot-full` | Mark a queue slot (ISO 8601, UTC) as full. |
| [`unmarkQueueSlotFull`](https://docs.upload-post.com/api/queue-system) | `DELETE /api/uploadposts/queue/slot-full` | Unmark a queue slot marked as full. |

#### Telegram: chat, members and invite links

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`getTelegramChatInfo`](https://docs.upload-post.com/api/telegram-chat-insights) | `GET /api/uploadposts/telegram/chat-info` | Chat details, subscribers/members and administrators (`include_administrators`, `return_bots`). |
| [`updateTelegramChatInfo`](https://docs.upload-post.com/api/telegram-chat) | `PATCH /api/uploadposts/telegram/chat-info` | Change the chat title, description, photo (file or `photo_url`), permissions, slow mode, sticker set... |
| [`getTelegramBoosts`](https://docs.upload-post.com/api/telegram-chat-insights) | `GET /api/uploadposts/telegram/boosts` | Boosts of the chat (with `user_id`: that user's boosts). |
| [`getTelegramMember`](https://docs.upload-post.com/api/telegram-chat) | `GET /api/uploadposts/telegram/members` | Read one member (`user_id`) or list the administrators. |
| [`moderateTelegramMember`](https://docs.upload-post.com/api/telegram-chat) | `POST /api/uploadposts/telegram/members` | Ban, unban, restrict, promote or give a custom title to a member (`action`). |
| [`createTelegramInviteLink`](https://docs.upload-post.com/api/telegram-chat) | `POST /api/uploadposts/telegram/invite-links` | Create an invite link (name, expiry, member limit, join requests, subscription). |
| [`editTelegramInviteLink`](https://docs.upload-post.com/api/telegram-chat) | `PATCH /api/uploadposts/telegram/invite-links` | Edit an invite link. |
| [`revokeTelegramInviteLink`](https://docs.upload-post.com/api/telegram-chat) | `DELETE /api/uploadposts/telegram/invite-links` | Revoke an invite link. |
| [`createTelegramPrimaryInviteLink`](https://docs.upload-post.com/api/telegram-chat) | `POST /api/uploadposts/telegram/invite-links/primary` | Generate a new primary invite link (the previous one stops working). |
| [`answerTelegramJoinRequest`](https://docs.upload-post.com/api/telegram-chat) | `POST /api/uploadposts/telegram/join-requests` | Approve or decline a request to join the chat. |
| [`getTelegramTopicIcons`](https://docs.upload-post.com/api/telegram-chat) | `GET /api/uploadposts/telegram/topics/icons` | Custom emoji that can be used as forum topic icons. |
| [`createTelegramTopic`](https://docs.upload-post.com/api/telegram-chat) | `POST /api/uploadposts/telegram/topics` | Create a forum topic. |
| [`editTelegramTopic`](https://docs.upload-post.com/api/telegram-chat) | `PATCH /api/uploadposts/telegram/topics` | Edit, close, reopen, hide, unhide or unpin a forum topic. |
| [`deleteTelegramTopic`](https://docs.upload-post.com/api/telegram-chat) | `DELETE /api/uploadposts/telegram/topics` | Delete a forum topic. |
| [`unpinAllTelegramMessages`](https://docs.upload-post.com/api/telegram-chat) | `POST /api/uploadposts/telegram/unpin-all` | Unpin every message of the chat (or of a topic). |
| [`leaveTelegramChat`](https://docs.upload-post.com/api/telegram-chat) | `POST /api/uploadposts/telegram/leave` | Make the bot leave the connected chat. |
| [`answerTelegramSuggestedPost`](https://docs.upload-post.com/api/telegram-chat) | `POST /api/uploadposts/telegram/suggested-posts` | Approve or decline a suggested post in a channel direct messages chat. |
| [`getTelegramUserPersonalChatMessages`](https://docs.upload-post.com/api/telegram-chat) | `GET /api/uploadposts/telegram/users/{user_id}/personal-chat-messages` | Last messages of a user's personal channel. |
| [`getTelegramUserProfileAudios`](https://docs.upload-post.com/api/telegram-chat) | `GET /api/uploadposts/telegram/users/{user_id}/profile-audios` | Profile audios of a Telegram user. |
| [`getTelegramShareThemeBackdrops`](https://docs.upload-post.com/api/telegram-chat) | `GET /api/uploadposts/telegram/share-theme-backdrops` | Backdrops available for the Telegram share screen theme. |
| [`getTelegramUpdatesStatus`](https://docs.upload-post.com/api/telegram-inbox) | `GET /api/uploadposts/telegram/updates` | Whether update receiving is on for the bot. |

#### Telegram: bot profile, commands and stickers

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`getTelegramBotProfile`](https://docs.upload-post.com/api/telegram-bot-profile) | `GET /api/uploadposts/telegram/bot-profile` | Bot name, descriptions, photo, menu button and default administrator rights. |
| [`updateTelegramBotProfile`](https://docs.upload-post.com/api/telegram-bot-profile) | `PATCH /api/uploadposts/telegram/bot-profile` | Change the bot profile (`photo`/`animation` as file or URL, `menu_button`, `default_administrator_rights`...). |
| [`getTelegramBotCommands`](https://docs.upload-post.com/api/telegram-bot-profile) | `GET /api/uploadposts/telegram/bot-commands` | Bot commands for a scope and language. |
| [`setTelegramBotCommands`](https://docs.upload-post.com/api/telegram-bot-profile) | `POST /api/uploadposts/telegram/bot-commands` | Set the bot commands (`commands`, `scope`, `language_code`). |
| [`deleteTelegramBotCommands`](https://docs.upload-post.com/api/telegram-bot-profile) | `DELETE /api/uploadposts/telegram/bot-commands` | Delete the bot commands of a scope and language. |
| [`getTelegramStickerSet`](https://docs.upload-post.com/api/telegram-stickers) | `GET /api/uploadposts/telegram/sticker-sets` | Read a sticker set (`name`) or custom emoji stickers. |
| [`createTelegramStickerSet`](https://docs.upload-post.com/api/telegram-stickers) | `POST /api/uploadposts/telegram/sticker-sets` | Create a sticker set. |
| [`editTelegramStickerSet`](https://docs.upload-post.com/api/telegram-stickers) | `PATCH /api/uploadposts/telegram/sticker-sets` | Edit a sticker set (add, replace, reorder stickers, title, thumbnail, emoji, keywords...). |
| [`deleteTelegramStickerSet`](https://docs.upload-post.com/api/telegram-stickers) | `DELETE /api/uploadposts/telegram/sticker-sets` | Delete a sticker set, or a sticker from it. |
| [`uploadTelegramStickerFile`](https://docs.upload-post.com/api/telegram-stickers) | `POST /api/uploadposts/telegram/sticker-sets/upload` | Upload a sticker file (`sticker` file or `sticker_url`, `sticker_format`, `owner_user_id`); returns its `file_id`. |

#### Telegram: Stars, invoices and gifts

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`getTelegramStars`](https://docs.upload-post.com/api/telegram-chat-insights) | `GET /api/uploadposts/telegram/stars` | The bot's Telegram Stars balance. |
| [`getTelegramStarTransactions`](https://docs.upload-post.com/api/telegram-chat-insights) | `GET /api/uploadposts/telegram/stars/transactions` | The bot's Telegram Stars transactions (`offset`, `limit`). |
| [`sendTelegramInvoice`](https://docs.upload-post.com/api/telegram-payments) | `POST /api/uploadposts/telegram/invoices` | Send an invoice to the connected chat or to `chat_id` (payments go to your bot). |
| [`createTelegramInvoiceLink`](https://docs.upload-post.com/api/telegram-payments) | `POST /api/uploadposts/telegram/invoice-links` | Create an invoice link. |
| [`refundTelegramStarPayment`](https://docs.upload-post.com/api/telegram-payments) | `POST /api/uploadposts/telegram/stars/refund` | Refund a Telegram Stars payment (`user_id`, `telegram_payment_charge_id`). |
| [`editTelegramStarSubscription`](https://docs.upload-post.com/api/telegram-payments) | `POST /api/uploadposts/telegram/stars/subscription` | Cancel or re-enable a user's Stars subscription. |
| [`getTelegramAvailableGifts`](https://docs.upload-post.com/api/telegram-payments) | `GET /api/uploadposts/telegram/gifts` | Gifts the bot can send. |
| [`getTelegramOwnedGifts`](https://docs.upload-post.com/api/telegram-payments) | `GET /api/uploadposts/telegram/gifts/owned` | Gifts owned by a user or a chat. |
| [`getTelegramUniqueGift`](https://docs.upload-post.com/api/telegram-payments) | `GET /api/uploadposts/telegram/gifts/unique` | A unique gift by name. |
| [`getTelegramUnansweredPayments`](https://docs.upload-post.com/api/telegram-payments) | `GET /api/uploadposts/telegram/payments/unanswered` | Payment queries that were not answered in time. |

#### Bluesky: reads

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`getPostEngagement`](https://docs.upload-post.com/api/bluesky-reads) | `GET /api/uploadposts/post-engagement` | Who liked, reposted or quoted a post (`type`: likes, reposts, quotes; `limit`, `cursor`). |
| [`getBlueskyProfiles`](https://docs.upload-post.com/api/bluesky-reads) | `GET /api/uploadposts/bluesky/profile` | One or several Bluesky profiles (`actor`: handles or DIDs, comma separated, up to 25; without it, the connected account). |
| [`searchBlueskyPosts`](https://docs.upload-post.com/api/bluesky-reads) | `GET /api/uploadposts/bluesky/search/posts` | Search Bluesky posts (`sort`, `since`, `until`, `author`, `lang`, `tag`, `limit`, `cursor`...). |
| [`searchBlueskyActors`](https://docs.upload-post.com/api/bluesky-reads) | `GET /api/uploadposts/bluesky/search/actors` | Search Bluesky accounts. |
| [`getBlueskyFollowers`](https://docs.upload-post.com/api/bluesky-reads) | `GET /api/uploadposts/bluesky/followers` | Followers of an account (`actor`, or the connected one with `user`; `known=true` for followers you follow). |
| [`getBlueskyFollows`](https://docs.upload-post.com/api/bluesky-reads) | `GET /api/uploadposts/bluesky/follows` | Accounts an account follows. |
| [`blueskyXrpc`](https://docs.upload-post.com/api/bluesky-reads) | `GET /api/uploadposts/bluesky/xrpc/{nsid}` | Read-only gateway to an allow-listed public Bluesky XRPC method (e.g. `app.bsky.feed.getAuthorFeed`); returns Bluesky's answer untouched. |
| [`getBlueskyLabels`](https://docs.upload-post.com/api/bluesky-reads) | `GET /api/uploadposts/bluesky/labels` | Moderation labels on the account and its posts. |

#### Bluesky: notifications

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`getBlueskyNotifications`](https://docs.upload-post.com/api/bluesky-notifications) | `GET /api/uploadposts/bluesky/notifications` | List notifications (`reasons`, `priority`, `limit`, `cursor`). |
| [`getBlueskyUnreadCount`](https://docs.upload-post.com/api/bluesky-notifications) | `GET /api/uploadposts/bluesky/notifications/unread-count` | Unread notification count. |
| [`markBlueskyNotificationsSeen`](https://docs.upload-post.com/api/bluesky-notifications) | `POST /api/uploadposts/bluesky/notifications/seen` | Mark notifications as seen (up to `seen_at`). |
| [`getBlueskyNotificationPreferences`](https://docs.upload-post.com/api/bluesky-notifications) | `GET /api/uploadposts/bluesky/notification-preferences` | Notification preferences. |
| [`updateBlueskyNotificationPreferences`](https://docs.upload-post.com/api/bluesky-notifications) | `POST /api/uploadposts/bluesky/notification-preferences` | Update notification preferences. |
| [`getBlueskyActivitySubscriptions`](https://docs.upload-post.com/api/bluesky-notifications) | `GET /api/uploadposts/bluesky/activity-subscriptions` | Accounts whose activity you are subscribed to. |
| [`setBlueskyActivitySubscription`](https://docs.upload-post.com/api/bluesky-notifications) | `POST /api/uploadposts/bluesky/activity-subscriptions` | Subscribe to (or stop) an account's posts and replies. |

#### Bluesky: profile, settings and drafts

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`getBlueskyOwnProfile`](https://docs.upload-post.com/api/bluesky-profile) | `GET /api/uploadposts/bluesky/profile/self` | The connected account's profile record. |
| [`updateBlueskyProfile`](https://docs.upload-post.com/api/bluesky-profile) | `POST /api/uploadposts/bluesky/profile/self` | Update the profile (display name, description, `avatar`/`banner` files, links, pinned post...). Fields not sent stay as they are. |
| [`getBlueskyStatus`](https://docs.upload-post.com/api/bluesky-profile) | `GET /api/uploadposts/bluesky/status` | Read the live status. |
| [`setBlueskyStatus`](https://docs.upload-post.com/api/bluesky-profile) | `POST /api/uploadposts/bluesky/status` | Set the live status. |
| [`clearBlueskyStatus`](https://docs.upload-post.com/api/bluesky-profile) | `DELETE /api/uploadposts/bluesky/status` | Clear the live status. |
| [`getBlueskySettings`](https://docs.upload-post.com/api/bluesky-profile) | `GET /api/uploadposts/bluesky/settings` | Chat and discovery settings. |
| [`updateBlueskySettings`](https://docs.upload-post.com/api/bluesky-profile) | `POST /api/uploadposts/bluesky/settings` | Change chat and discovery settings. |
| [`getBlueskyPreferences`](https://docs.upload-post.com/api/bluesky-profile) | `GET /api/uploadposts/bluesky/preferences` | App preferences (content filters, feeds, muted words...). |
| [`updateBlueskyPreferences`](https://docs.upload-post.com/api/bluesky-profile) | `PUT /api/uploadposts/bluesky/preferences` | Replace some app preferences. |
| [`listBlueskyDrafts`](https://docs.upload-post.com/api/bluesky-drafts) | `GET /api/uploadposts/bluesky/drafts` | List drafts. |
| [`createBlueskyDraft`](https://docs.upload-post.com/api/bluesky-drafts) | `POST /api/uploadposts/bluesky/drafts` | Create a draft. |
| [`updateBlueskyDraft`](https://docs.upload-post.com/api/bluesky-drafts) | `PATCH /api/uploadposts/bluesky/drafts/{draft_id}` | Replace a draft. |
| [`deleteBlueskyDraft`](https://docs.upload-post.com/api/bluesky-drafts) | `DELETE /api/uploadposts/bluesky/drafts/{draft_id}` | Delete a draft. |

#### Bluesky: chat

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`getBlueskyChatStatus`](https://docs.upload-post.com/api/bluesky-chat) | `GET /api/uploadposts/dms/bluesky/status` | Chat status of the account. |
| [`getBlueskyChatPreferences`](https://docs.upload-post.com/api/bluesky-chat) | `GET /api/uploadposts/dms/bluesky/preferences` | DM notification settings. |
| [`updateBlueskyChatPreferences`](https://docs.upload-post.com/api/bluesky-chat) | `POST /api/uploadposts/dms/bluesky/preferences` | Change DM notification settings. |
| [`exportBlueskyChat`](https://docs.upload-post.com/api/bluesky-chat) | `GET /api/uploadposts/dms/bluesky/export` | Export the account's chat history. |

#### Google Business: posts and reviews

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`listGoogleBusinessPosts`](https://docs.upload-post.com/api/google-business-posts) | `GET /api/uploadposts/google-business/posts` | List the location's posts (`location_id`, `page_size`, `page_token`). Edit them with editPost and delete them with unpublishPost. |
| [`getGoogleBusinessPost`](https://docs.upload-post.com/api/google-business-posts) | `GET /api/uploadposts/google-business/posts/get` | Read one post (`post_id` or `post_name`). |
| [`listGoogleBusinessReviews`](https://docs.upload-post.com/api/google-business-reviews) | `GET /api/uploadposts/google-business/reviews` | List reviews (`location_id`, `page_size`, `page_token`, `order_by`). |
| [`getGoogleBusinessReview`](https://docs.upload-post.com/api/google-business-reviews) | `GET /api/uploadposts/google-business/reviews/get` | Read one review (`review_name`, or `review_id` + `location_id`). |
| [`batchGetGoogleBusinessReviews`](https://docs.upload-post.com/api/google-business-reviews) | `GET /api/uploadposts/google-business/reviews/batch` | Reviews of several locations at once (`location_ids`). |
| [`replyToGoogleBusinessReview`](https://docs.upload-post.com/api/google-business-reviews) | `PUT /api/uploadposts/google-business/reviews/reply` | Reply to a review, or replace the reply (`review_name`, or `review_id` + `location_id`). |
| [`deleteGoogleBusinessReviewReply`](https://docs.upload-post.com/api/google-business-reviews) | `DELETE /api/uploadposts/google-business/reviews/reply` | Delete the reply to a review. |

#### Google Business: gallery and performance

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`listGoogleBusinessMedia`](https://docs.upload-post.com/api/google-business-media) | `GET /api/uploadposts/google-business/media` | List the location's gallery. |
| [`getGoogleBusinessMedia`](https://docs.upload-post.com/api/google-business-media) | `GET /api/uploadposts/google-business/media/get` | Read one gallery item. |
| [`uploadGoogleBusinessMedia`](https://docs.upload-post.com/api/google-business-media) | `POST /api/uploadposts/google-business/media` | Upload a photo or video to the gallery: `file` (local path, stream or Buffer) or `source_url`, plus `category`, `description`, `media_format`. |
| [`updateGoogleBusinessMedia`](https://docs.upload-post.com/api/google-business-media) | `PATCH /api/uploadposts/google-business/media` | Change a gallery item's category. |
| [`deleteGoogleBusinessMedia`](https://docs.upload-post.com/api/google-business-media) | `DELETE /api/uploadposts/google-business/media` | Delete a gallery item. |
| [`listGoogleBusinessCustomerMedia`](https://docs.upload-post.com/api/google-business-media) | `GET /api/uploadposts/google-business/media/customers` | Photos uploaded by customers. |
| [`getGoogleBusinessCustomerMedia`](https://docs.upload-post.com/api/google-business-media) | `GET /api/uploadposts/google-business/media/customers/get` | One customer photo. |
| [`getGoogleBusinessPerformance`](https://docs.upload-post.com/api/google-business-performance) | `GET /api/uploadposts/google-business/performance` | Daily metrics for any date range (impressions, calls, website clicks, directions...: `metrics`, `start_date`, `end_date`). |
| [`getGoogleBusinessSearchKeywords`](https://docs.upload-post.com/api/google-business-performance) | `GET /api/uploadposts/google-business/performance/keywords` | Monthly search keywords that showed the location (`start_month`, `end_month`). |

#### Google Business: location info

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`getGoogleBusinessLocationInfo`](https://docs.upload-post.com/api/google-business-info) | `GET /api/uploadposts/google-business/location-info` | Read the location's info (name, address, hours, phones, categories, service area, open status...). |
| [`updateGoogleBusinessLocationInfo`](https://docs.upload-post.com/api/google-business-info) | `PATCH /api/uploadposts/google-business/location-info` | Edit the location's info. `edit_mode: "legacy"` (default) or `"strict"` (`dry_run`, `confirm`, `include_edit_status`); `validate_only` in both. |
| [`getGoogleBusinessGoogleUpdates`](https://docs.upload-post.com/api/google-business-info) | `GET /api/uploadposts/google-business/location-info/google-updated` | Changes Google suggested for the location (`diff_fields`). |
| [`answerGoogleBusinessGoogleUpdates`](https://docs.upload-post.com/api/google-business-info) | `POST /api/uploadposts/google-business/location-info/google-updates` | Accept or reject Google's suggested changes, field by field. |
| [`getGoogleBusinessLocationInfoExtended`](https://docs.upload-post.com/api/google-business-info) | `GET /api/uploadposts/google-business/location-info/extended` | Edit status of each field (experimental). |
| [`listGoogleBusinessLocations`](https://docs.upload-post.com/api/google-business-info) | `GET /api/uploadposts/google-business/locations/list` | List locations with filters (`account`, `filter`, `order_by`, `read_mask`, `page_size`, `page_token`). |
| [`getGoogleBusinessPinnedLocation`](https://docs.upload-post.com/api/google-business-location) | `GET /api/uploadposts/users/google-business-location` | Locations available to a profile and the one pinned for its uploads. |
| [`pinGoogleBusinessLocation`](https://docs.upload-post.com/api/google-business-location) | `POST /api/uploadposts/users/google-business-location` | Pin the location a profile publishes to (instead of passing gbpLocationId on every upload). |
| [`clearGoogleBusinessLocationPin`](https://docs.upload-post.com/api/google-business-location) | `DELETE /api/uploadposts/users/google-business-location` | Clear the pinned location. |

#### Google Business: catalogs, attributes, Place Actions, menus, services and lodging

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`searchGoogleBusinessCategories`](https://docs.upload-post.com/api/google-business-catalogs) | `GET /api/uploadposts/google-business/categories` | Search categories (`region_code`, `language_code`, `query`). |
| [`batchGetGoogleBusinessCategories`](https://docs.upload-post.com/api/google-business-catalogs) | `GET /api/uploadposts/google-business/categories/batch` | Category details: service types and more-hours types (`names`). |
| [`searchGoogleBusinessChains`](https://docs.upload-post.com/api/google-business-catalogs) | `GET /api/uploadposts/google-business/chains` | Search chains (`name`). |
| [`getGoogleBusinessChain`](https://docs.upload-post.com/api/google-business-catalogs) | `GET /api/uploadposts/google-business/chains/get` | One chain (`chain`). |
| [`searchGoogleBusinessGoogleLocations`](https://docs.upload-post.com/api/google-business-catalogs) | `POST /api/uploadposts/google-business/google-locations/search` | Is the business already on Google? Search Google's listings. |
| [`getGoogleBusinessRecommendedLocations`](https://docs.upload-post.com/api/google-business-catalogs) | `GET /api/uploadposts/google-business/google-locations/recommended` | Locations Google recommends for the account. |
| [`reportGoogleBusinessGoogleLocation`](https://docs.upload-post.com/api/google-business-catalogs) | `POST /api/uploadposts/google-business/google-locations/report` | Report a wrong listing to Google. |
| [`getGoogleBusinessAvailableAttributes`](https://docs.upload-post.com/api/google-business-attributes) | `GET /api/uploadposts/google-business/attributes/available` | Attributes the location can use. |
| [`getGoogleBusinessAttributes`](https://docs.upload-post.com/api/google-business-attributes) | `GET /api/uploadposts/google-business/attributes` | Current attributes of the location. |
| [`updateGoogleBusinessAttributes`](https://docs.upload-post.com/api/google-business-attributes) | `PATCH /api/uploadposts/google-business/attributes` | Update attributes. |
| [`getGoogleBusinessAttributesGoogleUpdated`](https://docs.upload-post.com/api/google-business-attributes) | `GET /api/uploadposts/google-business/attributes/google-updated` | Attributes as Google shows them. |
| [`getGoogleBusinessAttributesExtended`](https://docs.upload-post.com/api/google-business-attributes) | `GET /api/uploadposts/google-business/attributes/extended` | Attributes with their edit status (experimental). |
| [`getGoogleBusinessPlaceActionTypes`](https://docs.upload-post.com/api/google-business-place-actions) | `GET /api/uploadposts/google-business/place-actions/types` | Place Action types (booking, ordering, shopping links...) the location can use. |
| [`listGoogleBusinessPlaceActions`](https://docs.upload-post.com/api/google-business-place-actions) | `GET /api/uploadposts/google-business/place-actions` | List Place Action links. |
| [`getGoogleBusinessPlaceAction`](https://docs.upload-post.com/api/google-business-place-actions) | `GET /api/uploadposts/google-business/place-actions/get` | Read one Place Action link (`link`). |
| [`createGoogleBusinessPlaceAction`](https://docs.upload-post.com/api/google-business-place-actions) | `POST /api/uploadposts/google-business/place-actions` | Create a Place Action link. |
| [`updateGoogleBusinessPlaceAction`](https://docs.upload-post.com/api/google-business-place-actions) | `PATCH /api/uploadposts/google-business/place-actions` | Edit or switch off a Place Action link. |
| [`deleteGoogleBusinessPlaceAction`](https://docs.upload-post.com/api/google-business-place-actions) | `DELETE /api/uploadposts/google-business/place-actions` | Delete a Place Action link. |
| [`getGoogleBusinessFoodMenus`](https://docs.upload-post.com/api/google-business-menus-services) | `GET /api/uploadposts/google-business/food-menus` | Food menus of the location. |
| [`updateGoogleBusinessFoodMenus`](https://docs.upload-post.com/api/google-business-menus-services) | `PUT /api/uploadposts/google-business/food-menus` | Replace the food menus. |
| [`getGoogleBusinessServices`](https://docs.upload-post.com/api/google-business-menus-services) | `GET /api/uploadposts/google-business/services` | Services of the location. |
| [`updateGoogleBusinessServices`](https://docs.upload-post.com/api/google-business-menus-services) | `PUT /api/uploadposts/google-business/services` | Replace the services. |
| [`getGoogleBusinessLodging`](https://docs.upload-post.com/api/google-business-lodging) | `GET /api/uploadposts/google-business/lodging` | Lodging data of a hotel (`read_mask`). |
| [`updateGoogleBusinessLodging`](https://docs.upload-post.com/api/google-business-lodging) | `PATCH /api/uploadposts/google-business/lodging` | Update lodging data. |
| [`getGoogleBusinessLodgingGoogleUpdated`](https://docs.upload-post.com/api/google-business-lodging) | `GET /api/uploadposts/google-business/lodging/google-updated` | Lodging data as Google shows it. |

#### Google Business: accounts and verification (reads)

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`listGoogleBusinessAccounts`](https://docs.upload-post.com/api/google-business-accounts) | `GET /api/uploadposts/google-business/accounts` | Google Business accounts and location groups (`type`). |
| [`getGoogleBusinessAccount`](https://docs.upload-post.com/api/google-business-accounts) | `GET /api/uploadposts/google-business/accounts/get` | Read one account (`account`). |
| [`createGoogleBusinessAccount`](https://docs.upload-post.com/api/google-business-accounts) | `POST /api/uploadposts/google-business/accounts` | Create a location group or user group (`type`, `account_name`, `confirm`). |
| [`listGoogleBusinessAdmins`](https://docs.upload-post.com/api/google-business-accounts) | `GET /api/uploadposts/google-business/admins` | Admins of an account or a location (`scope`, `location_id`). |
| [`listGoogleBusinessInvitations`](https://docs.upload-post.com/api/google-business-accounts) | `GET /api/uploadposts/google-business/invitations` | Pending invitations of an account. |
| [`getGoogleBusinessVerificationState`](https://docs.upload-post.com/api/google-business-verification) | `GET /api/uploadposts/google-business/verification/state` | Whether the location is verified and in good standing. |
| [`getGoogleBusinessVerificationOptions`](https://docs.upload-post.com/api/google-business-verification) | `POST /api/uploadposts/google-business/verification/options` | Verification methods available for the location. |
| [`listGoogleBusinessVerifications`](https://docs.upload-post.com/api/google-business-verification) | `GET /api/uploadposts/google-business/verifications` | Past verifications of the location. |

### YouTube management

Video details and your daily allowance, thumbnails, playlists, captions, the
comments inbox, search and catalogs, subscriptions, ratings and reports, channel
settings, live broadcasts and streams, and the live chat. Same rules as the
methods above (every option is sent, files go multipart). Destructive or
hard-to-undo calls need `confirm: true`, which the SDK never adds for you
(`400 confirmation_required` otherwise). These calls share a daily allowance
per account, in YouTube quota units: check it with `getYoutubeQuota()`.

```javascript
const { videos } = await client.getYoutubeVideos({ user: 'my-profile', ids: 'dQw4w9WgXcQ' });
await client.uploadYoutubeCaption({ user: 'my-profile', videoId: 'dQw4w9WgXcQ', language: 'es', file: './es.srt' });
const srt = await client.downloadYoutubeCaption({ user: 'my-profile', captionId: 'AUieDa...', tfmt: 'srt' }); // text
await client.moderateYoutubeComments({ user: 'my-profile', commentIds: ['Ugz...'], status: 'rejected', confirm: true });
const { broadcast } = await client.createYoutubeBroadcast({ user: 'my-profile', title: 'Live Q&A', scheduledStartTime: '2026-12-01T18:00:00Z' });
await client.transitionYoutubeBroadcast({ user: 'my-profile', broadcastId: broadcast.id, status: 'live', confirm: true });
```

Editing a published video goes through `editPost({ platform: 'youtube', ... })`
with YouTube's own names (`privacyStatus`, `categoryId`, `publishAt`,
`hasPaidProductPlacement`...), plus `localizations`, `localizationsRemove` and
`brandPartner`.

#### YouTube: videos, thumbnail and quota

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`getYoutubeVideos`](https://docs.upload-post.com/api/youtube-videos) | `GET /api/uploadposts/youtube/videos` | Full details of videos: status, processing, statistics, translations, paid placement... (`ids`, `chart` or `my_rating`; `parts`, `include_owner_details`). |
| [`getYoutubeQuota`](https://docs.upload-post.com/api/youtube-videos) | `GET /api/uploadposts/youtube/quota` | Your account's daily allowance for the YouTube management endpoints and what is left. |
| [`setYoutubeThumbnail`](https://docs.upload-post.com/api/youtube-thumbnail) | `POST /api/uploadposts/youtube/thumbnail` | Set a video's thumbnail: `thumbnail` (local file, stream or Buffer) or `thumbnail_url`. |

#### YouTube: playlists

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`listYoutubePlaylists`](https://docs.upload-post.com/api/youtube-playlists) | `GET /api/uploadposts/youtube/playlists` | List the channel's playlists (or `ids`). |
| [`createYoutubePlaylist`](https://docs.upload-post.com/api/youtube-playlists) | `POST /api/uploadposts/youtube/playlists` | Create a playlist (`title`, `description`, `privacy_status`, `default_language`, `localizations`...). |
| [`updateYoutubePlaylist`](https://docs.upload-post.com/api/youtube-playlists) | `PATCH /api/uploadposts/youtube/playlists/{playlist_id}` | Edit a playlist (only what you send changes). |
| [`deleteYoutubePlaylist`](https://docs.upload-post.com/api/youtube-playlists) | `DELETE /api/uploadposts/youtube/playlists/{playlist_id}` | Delete a playlist (needs `confirm: true`; the videos stay). |
| [`listYoutubePlaylistItems`](https://docs.upload-post.com/api/youtube-playlists) | `GET /api/uploadposts/youtube/playlists/{playlist_id}/items` | Videos of a playlist. |
| [`addYoutubePlaylistItem`](https://docs.upload-post.com/api/youtube-playlists) | `POST /api/uploadposts/youtube/playlists/{playlist_id}/items` | Add a video to a playlist (`video_id`, `position`, `note`). |
| [`updateYoutubePlaylistItem`](https://docs.upload-post.com/api/youtube-playlists) | `PATCH /api/uploadposts/youtube/playlists/{playlist_id}/items/{item_id}` | Reorder a playlist video or change its note. |
| [`deleteYoutubePlaylistItem`](https://docs.upload-post.com/api/youtube-playlists) | `DELETE /api/uploadposts/youtube/playlists/{playlist_id}/items/{item_id}` | Remove a video from a playlist (needs `confirm: true`). |
| [`getYoutubePlaylistImage`](https://docs.upload-post.com/api/youtube-playlists) | `GET /api/uploadposts/youtube/playlists/{playlist_id}/image` | The playlist's custom image. |
| [`setYoutubePlaylistImage`](https://docs.upload-post.com/api/youtube-playlists) | `POST /api/uploadposts/youtube/playlists/{playlist_id}/image` | Add the playlist image: `image` (local file, stream or Buffer) or `image_url`. |
| [`replaceYoutubePlaylistImage`](https://docs.upload-post.com/api/youtube-playlists) | `PUT /api/uploadposts/youtube/playlists/{playlist_id}/image` | Replace the playlist image (same fields, needs `confirm: true`). |
| [`deleteYoutubePlaylistImage`](https://docs.upload-post.com/api/youtube-playlists) | `DELETE /api/uploadposts/youtube/playlists/{playlist_id}/image` | Remove the playlist image (needs `confirm: true`). |

#### YouTube: captions

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`listYoutubeCaptions`](https://docs.upload-post.com/api/youtube-captions) | `GET /api/uploadposts/youtube/captions` | Caption tracks of a video. |
| [`uploadYoutubeCaption`](https://docs.upload-post.com/api/youtube-captions) | `POST /api/uploadposts/youtube/captions` | Add a caption track: `file` (local file, stream or Buffer) or `file_url`, plus `language`, `name`, `is_draft`. |
| [`updateYoutubeCaption`](https://docs.upload-post.com/api/youtube-captions) | `PUT /api/uploadposts/youtube/captions/{caption_id}` | Replace a track's file and/or publish a draft (`is_draft: false`). |
| [`downloadYoutubeCaption`](https://docs.upload-post.com/api/youtube-captions) | `GET /api/uploadposts/youtube/captions/{caption_id}/download` | Download a track (`tfmt`: srt, vtt, sbv, scc, ttml; `tlang` to translate). Returns the file's text. |
| [`deleteYoutubeCaption`](https://docs.upload-post.com/api/youtube-captions) | `DELETE /api/uploadposts/youtube/captions/{caption_id}` | Delete a track (needs `confirm: true`). |

#### YouTube: comments inbox

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`listYoutubeComments`](https://docs.upload-post.com/api/youtube-comments) | `GET /api/uploadposts/youtube/comments` | Comment threads of a video (`video_id`), of the whole channel (`scope: "channel"`) or by `ids`; `moderation_status`, `order`, `search_terms`... |
| [`listYoutubeCommentReplies`](https://docs.upload-post.com/api/youtube-comments) | `GET /api/uploadposts/youtube/comments/replies` | Replies to a comment (`parent_id`) or comments by `ids`. |
| [`createYoutubeComment`](https://docs.upload-post.com/api/youtube-comments) | `POST /api/uploadposts/youtube/comments` | Reply to a comment (`parent_id`) or comment on a video (`video_id`); `idempotency_key` optional. |
| [`updateYoutubeComment`](https://docs.upload-post.com/api/youtube-comments) | `PATCH /api/uploadposts/youtube/comments/{comment_id}` | Edit your own comment (`text`). |
| [`deleteYoutubeComment`](https://docs.upload-post.com/api/youtube-comments) | `DELETE /api/uploadposts/youtube/comments/{comment_id}` | Delete your own comment (needs `confirm: true`). |
| [`moderateYoutubeComments`](https://docs.upload-post.com/api/youtube-comments) | `POST /api/uploadposts/youtube/comments/moderate` | Approve, hold or reject comments of your channel (`rejected` needs `confirm: true`; `ban_author`). |

#### YouTube: search and catalogs

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`searchYoutube`](https://docs.upload-post.com/api/youtube-search-catalogs) | `GET /api/uploadposts/youtube/search` | Search videos, channels and playlists (`q`, `for_mine`, `channel_id`, `type`, `order`...). |
| [`getYoutubeCategories`](https://docs.upload-post.com/api/youtube-search-catalogs) | `GET /api/uploadposts/youtube/categories` | Video categories of a region (`region`, `hl`, `assignable_only`). |
| [`getYoutubeLanguages`](https://docs.upload-post.com/api/youtube-search-catalogs) | `GET /api/uploadposts/youtube/languages` | Languages YouTube supports (`hl`). |
| [`getYoutubeRegions`](https://docs.upload-post.com/api/youtube-search-catalogs) | `GET /api/uploadposts/youtube/regions` | Regions (countries) YouTube supports (`hl`). |
| [`getYoutubeAbuseReasons`](https://docs.upload-post.com/api/youtube-search-catalogs) | `GET /api/uploadposts/youtube/abuse-reasons` | Reasons for an abuse report (`hl`). |

#### YouTube: subscriptions, ratings, reports and activity

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`listYoutubeSubscriptions`](https://docs.upload-post.com/api/youtube-channel-actions) | `GET /api/uploadposts/youtube/subscriptions` | Channels the connected channel subscribes to (or its subscribers). |
| [`subscribeYoutubeChannel`](https://docs.upload-post.com/api/youtube-channel-actions) | `POST /api/uploadposts/youtube/subscriptions` | Subscribe the connected channel to a channel (`channel_id`). |
| [`unsubscribeYoutubeChannel`](https://docs.upload-post.com/api/youtube-channel-actions) | `DELETE /api/uploadposts/youtube/subscriptions/{subscription_id}` | Unsubscribe. |
| [`rateYoutubeVideo`](https://docs.upload-post.com/api/youtube-channel-actions) | `POST /api/uploadposts/youtube/videos/{video_id}/rate` | Like, dislike or remove the rating of a video (`rating`: like, dislike, none). |
| [`getYoutubeRating`](https://docs.upload-post.com/api/youtube-channel-actions) | `GET /api/uploadposts/youtube/videos/rating` | The channel's rating of up to 50 videos. |
| [`reportYoutubeVideoAbuse`](https://docs.upload-post.com/api/youtube-channel-actions) | `POST /api/uploadposts/youtube/videos/{video_id}/report-abuse` | Report a video (needs `confirm: true`; it cannot be withdrawn). |
| [`getYoutubeActivities`](https://docs.upload-post.com/api/youtube-channel-actions) | `GET /api/uploadposts/youtube/activities` | Activity of the channel (uploads, likes, playlist additions...). |

#### YouTube: channel settings

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`getYoutubeChannel`](https://docs.upload-post.com/api/youtube-channel) | `GET /api/uploadposts/youtube/channel` | Read the connected channel (settings, branding, translations, statistics). |
| [`updateYoutubeChannel`](https://docs.upload-post.com/api/youtube-channel) | `PATCH /api/uploadposts/youtube/channel` | Change the channel settings or translations (only what you send changes). |
| [`lookupYoutubeChannel`](https://docs.upload-post.com/api/youtube-channel) | `GET /api/uploadposts/youtube/channel/lookup` | Public data of any channel (`for_handle`, `channel_id`...). |
| [`setYoutubeChannelBanner`](https://docs.upload-post.com/api/youtube-channel) | `POST /api/uploadposts/youtube/channel/banner` | Upload and apply the banner: `image` (local file, stream or Buffer) or `image_url`. |
| [`listYoutubeChannelSections`](https://docs.upload-post.com/api/youtube-channel) | `GET /api/uploadposts/youtube/channel/sections` | Sections of the channel page. |
| [`createYoutubeChannelSection`](https://docs.upload-post.com/api/youtube-channel) | `POST /api/uploadposts/youtube/channel/sections` | Create a section. |
| [`updateYoutubeChannelSection`](https://docs.upload-post.com/api/youtube-channel) | `PATCH /api/uploadposts/youtube/channel/sections/{section_id}` | Edit or move a section. |
| [`deleteYoutubeChannelSection`](https://docs.upload-post.com/api/youtube-channel) | `DELETE /api/uploadposts/youtube/channel/sections/{section_id}` | Delete a section (needs `confirm: true`). |
| [`setYoutubeWatermark`](https://docs.upload-post.com/api/youtube-channel) | `POST /api/uploadposts/youtube/channel/watermark` | Set the watermark: `image` (local file, stream or Buffer) or `image_url`, `timing_type`, `offset_ms`, `duration_ms` (needs `confirm: true`). |
| [`removeYoutubeWatermark`](https://docs.upload-post.com/api/youtube-channel) | `DELETE /api/uploadposts/youtube/channel/watermark` | Remove the watermark (needs `confirm: true`). |

#### YouTube: live broadcasts and streams

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`listYoutubeBroadcasts`](https://docs.upload-post.com/api/youtube-live) | `GET /api/uploadposts/youtube/live/broadcasts` | List live broadcasts (`status`, `ids`...). |
| [`createYoutubeBroadcast`](https://docs.upload-post.com/api/youtube-live) | `POST /api/uploadposts/youtube/live/broadcasts` | Create a broadcast (`title`, `scheduled_start_time`, `privacy_status`...). |
| [`getYoutubeBroadcast`](https://docs.upload-post.com/api/youtube-live) | `GET /api/uploadposts/youtube/live/broadcasts/{broadcast_id}` | One broadcast. |
| [`updateYoutubeBroadcast`](https://docs.upload-post.com/api/youtube-live) | `PATCH /api/uploadposts/youtube/live/broadcasts/{broadcast_id}` | Edit a broadcast. |
| [`deleteYoutubeBroadcast`](https://docs.upload-post.com/api/youtube-live) | `DELETE /api/uploadposts/youtube/live/broadcasts/{broadcast_id}` | Delete a broadcast (needs `confirm: true`). |
| [`bindYoutubeBroadcast`](https://docs.upload-post.com/api/youtube-live) | `POST /api/uploadposts/youtube/live/broadcasts/{broadcast_id}/bind` | Bind a stream to the broadcast (`stream_id`), or unbind it. |
| [`transitionYoutubeBroadcast`](https://docs.upload-post.com/api/youtube-live) | `POST /api/uploadposts/youtube/live/broadcasts/{broadcast_id}/transition` | Go `testing`, `live` or `complete` (`live` and `complete` need `confirm: true`). |
| [`insertYoutubeCuepoint`](https://docs.upload-post.com/api/youtube-live) | `POST /api/uploadposts/youtube/live/broadcasts/{broadcast_id}/cuepoint` | Insert an ad break. |
| [`listYoutubeStreams`](https://docs.upload-post.com/api/youtube-live) | `GET /api/uploadposts/youtube/live/streams` | List streams. |
| [`createYoutubeStream`](https://docs.upload-post.com/api/youtube-live) | `POST /api/uploadposts/youtube/live/streams` | Create a stream (its key is a secret). |
| [`getYoutubeStream`](https://docs.upload-post.com/api/youtube-live) | `GET /api/uploadposts/youtube/live/streams/{stream_id}` | One stream. |
| [`updateYoutubeStream`](https://docs.upload-post.com/api/youtube-live) | `PATCH /api/uploadposts/youtube/live/streams/{stream_id}` | Edit a stream. |
| [`deleteYoutubeStream`](https://docs.upload-post.com/api/youtube-live) | `DELETE /api/uploadposts/youtube/live/streams/{stream_id}` | Delete a stream (needs `confirm: true`; encoders using its key stop). |

#### YouTube: live chat, polls and moderation

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| [`getYoutubeLiveChat`](https://docs.upload-post.com/api/youtube-live-chat) | `GET /api/uploadposts/youtube/live/chat` | Read the live chat (`broadcast_id` or `live_chat_id`, `page_token`). |
| [`sendYoutubeLiveChatMessage`](https://docs.upload-post.com/api/youtube-live-chat) | `POST /api/uploadposts/youtube/live/chat` | Post a message or a poll in the live chat (`idempotency_key` optional). |
| [`closeYoutubeLiveChatPoll`](https://docs.upload-post.com/api/youtube-live-chat) | `POST /api/uploadposts/youtube/live/chat/polls/{message_id}/close` | Close a poll. |
| [`deleteYoutubeLiveChatMessage`](https://docs.upload-post.com/api/youtube-live-chat) | `DELETE /api/uploadposts/youtube/live/chat/messages/{message_id}` | Delete a chat message (needs `confirm: true`). |
| [`listYoutubeLiveModerators`](https://docs.upload-post.com/api/youtube-live-chat) | `GET /api/uploadposts/youtube/live/moderators` | Moderators of the live chat. |
| [`addYoutubeLiveModerator`](https://docs.upload-post.com/api/youtube-live-chat) | `POST /api/uploadposts/youtube/live/moderators` | Add a moderator (`channel_id`). |
| [`removeYoutubeLiveModerator`](https://docs.upload-post.com/api/youtube-live-chat) | `DELETE /api/uploadposts/youtube/live/moderators/{moderator_id}` | Remove a moderator (the `id` from the list; needs `confirm: true`). |
| [`banYoutubeLiveChatUser`](https://docs.upload-post.com/api/youtube-live-chat) | `POST /api/uploadposts/youtube/live/bans` | Ban a user from the chat (`permanent` or `temporary` with `ban_duration_seconds`; needs `confirm: true`). |
| [`unbanYoutubeLiveChatUser`](https://docs.upload-post.com/api/youtube-live-chat) | `DELETE /api/uploadposts/youtube/live/bans/{ban_id}` | Lift a ban. |
| [`listYoutubeSuperChats`](https://docs.upload-post.com/api/youtube-live-chat) | `GET /api/uploadposts/youtube/live/super-chats` | Super Chats and Super Stickers received. |

### Not generally available yet

<!-- openapi:availability -->
These hand-written methods call operations that are **not generally available yet**: they answer an error (usually HTTP 503) until the feature is switched on for your account. Generated from `codegen/openapi.json`.

| Method | Endpoint | Until it is switched on |
| :-- | :-- | :-- |
| `listYoutubeBroadcasts` | `GET /api/uploadposts/youtube/live/broadcasts` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `createYoutubeBroadcast` | `POST /api/uploadposts/youtube/live/broadcasts` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `getYoutubeBroadcast` | `GET /api/uploadposts/youtube/live/broadcasts/{broadcast_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `updateYoutubeBroadcast` | `PATCH /api/uploadposts/youtube/live/broadcasts/{broadcast_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `deleteYoutubeBroadcast` | `DELETE /api/uploadposts/youtube/live/broadcasts/{broadcast_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `bindYoutubeBroadcast` | `POST /api/uploadposts/youtube/live/broadcasts/{broadcast_id}/bind` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `transitionYoutubeBroadcast` | `POST /api/uploadposts/youtube/live/broadcasts/{broadcast_id}/transition` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `insertYoutubeCuepoint` | `POST /api/uploadposts/youtube/live/broadcasts/{broadcast_id}/cuepoint` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `listYoutubeStreams` | `GET /api/uploadposts/youtube/live/streams` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `createYoutubeStream` | `POST /api/uploadposts/youtube/live/streams` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `getYoutubeStream` | `GET /api/uploadposts/youtube/live/streams/{stream_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `updateYoutubeStream` | `PATCH /api/uploadposts/youtube/live/streams/{stream_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `deleteYoutubeStream` | `DELETE /api/uploadposts/youtube/live/streams/{stream_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `getYoutubeLiveChat` | `GET /api/uploadposts/youtube/live/chat` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `sendYoutubeLiveChatMessage` | `POST /api/uploadposts/youtube/live/chat` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `closeYoutubeLiveChatPoll` | `POST /api/uploadposts/youtube/live/chat/polls/{message_id}/close` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `deleteYoutubeLiveChatMessage` | `DELETE /api/uploadposts/youtube/live/chat/messages/{message_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `listYoutubeLiveModerators` | `GET /api/uploadposts/youtube/live/moderators` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `addYoutubeLiveModerator` | `POST /api/uploadposts/youtube/live/moderators` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `removeYoutubeLiveModerator` | `DELETE /api/uploadposts/youtube/live/moderators/{moderator_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `banYoutubeLiveChatUser` | `POST /api/uploadposts/youtube/live/bans` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `unbanYoutubeLiveChatUser` | `DELETE /api/uploadposts/youtube/live/bans/{ban_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `listYoutubeSuperChats` | `GET /api/uploadposts/youtube/live/super-chats` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `listYoutubeComments` | `GET /api/uploadposts/youtube/comments` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `createYoutubeComment` | `POST /api/uploadposts/youtube/comments` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `listYoutubeCommentReplies` | `GET /api/uploadposts/youtube/comments/replies` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `moderateYoutubeComments` | `POST /api/uploadposts/youtube/comments/moderate` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `updateYoutubeComment` | `PATCH /api/uploadposts/youtube/comments/{comment_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `deleteYoutubeComment` | `DELETE /api/uploadposts/youtube/comments/{comment_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `getYoutubeCategories` | `GET /api/uploadposts/youtube/categories` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `getYoutubeLanguages` | `GET /api/uploadposts/youtube/languages` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `getYoutubeRegions` | `GET /api/uploadposts/youtube/regions` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `getYoutubeAbuseReasons` | `GET /api/uploadposts/youtube/abuse-reasons` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `searchYoutube` | `GET /api/uploadposts/youtube/search` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `listYoutubeSubscriptions` | `GET /api/uploadposts/youtube/subscriptions` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `subscribeYoutubeChannel` | `POST /api/uploadposts/youtube/subscriptions` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `unsubscribeYoutubeChannel` | `DELETE /api/uploadposts/youtube/subscriptions/{subscription_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `getYoutubeRating` | `GET /api/uploadposts/youtube/videos/rating` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `rateYoutubeVideo` | `POST /api/uploadposts/youtube/videos/{video_id}/rate` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `reportYoutubeVideoAbuse` | `POST /api/uploadposts/youtube/videos/{video_id}/report-abuse` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `getYoutubeActivities` | `GET /api/uploadposts/youtube/activities` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `getYoutubeChannel` | `GET /api/uploadposts/youtube/channel` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `updateYoutubeChannel` | `PATCH /api/uploadposts/youtube/channel` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `lookupYoutubeChannel` | `GET /api/uploadposts/youtube/channel/lookup` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `setYoutubeChannelBanner` | `POST /api/uploadposts/youtube/channel/banner` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `listYoutubeChannelSections` | `GET /api/uploadposts/youtube/channel/sections` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `createYoutubeChannelSection` | `POST /api/uploadposts/youtube/channel/sections` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `updateYoutubeChannelSection` | `PATCH /api/uploadposts/youtube/channel/sections/{section_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `deleteYoutubeChannelSection` | `DELETE /api/uploadposts/youtube/channel/sections/{section_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `setYoutubeWatermark` | `POST /api/uploadposts/youtube/channel/watermark` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `removeYoutubeWatermark` | `DELETE /api/uploadposts/youtube/channel/watermark` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `listYoutubePlaylists` | `GET /api/uploadposts/youtube/playlists` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `createYoutubePlaylist` | `POST /api/uploadposts/youtube/playlists` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `updateYoutubePlaylist` | `PATCH /api/uploadposts/youtube/playlists/{playlist_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `deleteYoutubePlaylist` | `DELETE /api/uploadposts/youtube/playlists/{playlist_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `listYoutubePlaylistItems` | `GET /api/uploadposts/youtube/playlists/{playlist_id}/items` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `addYoutubePlaylistItem` | `POST /api/uploadposts/youtube/playlists/{playlist_id}/items` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `updateYoutubePlaylistItem` | `PATCH /api/uploadposts/youtube/playlists/{playlist_id}/items/{item_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `deleteYoutubePlaylistItem` | `DELETE /api/uploadposts/youtube/playlists/{playlist_id}/items/{item_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `getYoutubePlaylistImage` | `GET /api/uploadposts/youtube/playlists/{playlist_id}/image` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `setYoutubePlaylistImage` | `POST /api/uploadposts/youtube/playlists/{playlist_id}/image` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `replaceYoutubePlaylistImage` | `PUT /api/uploadposts/youtube/playlists/{playlist_id}/image` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `deleteYoutubePlaylistImage` | `DELETE /api/uploadposts/youtube/playlists/{playlist_id}/image` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `listYoutubeCaptions` | `GET /api/uploadposts/youtube/captions` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `uploadYoutubeCaption` | `POST /api/uploadposts/youtube/captions` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `updateYoutubeCaption` | `PUT /api/uploadposts/youtube/captions/{caption_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `deleteYoutubeCaption` | `DELETE /api/uploadposts/youtube/captions/{caption_id}` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
| `downloadYoutubeCaption` | `GET /api/uploadposts/youtube/captions/{caption_id}/download` | Off by default: answers `503` with `youtube_feature_disabled` until the feature is available. |
<!-- /openapi:availability -->

### Everything else in the API

Every operation of the [API reference](https://docs.upload-post.com) has a method. The ones below are generated from the OpenAPI spec, so they stay in step with it.

<!-- openapi:methods -->
Generated from the OpenAPI spec (`codegen/openapi.json`) by `codegen/generate.py`. Each method takes one options object (camelCase or API names; any other API field is sent as well) and its TypeScript type lists the fields.
Methods marked *not generally available* answer HTTP 503 until the feature is switched on for your account.

#### Telegram

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `sendTelegramGift` | `POST /api/uploadposts/telegram/gifts` | Send a gift from the bot's Stars. *Not generally available.* |
| `giftTelegramPremium` | `POST /api/uploadposts/telegram/gifts/premium` | Gift Telegram Premium from the bot's Stars. *Not generally available.* |
| `getTelegramPaymentSettings` | `GET /api/uploadposts/telegram/payments/settings` | Automatic pre-checkout rules. |
| `updateTelegramPaymentSettings` | `PUT /api/uploadposts/telegram/payments/settings` | Set automatic pre-checkout rules. |
| `setTelegramUpdates` | `POST /api/uploadposts/telegram/updates` | Turn Telegram updates on or off. *Not generally available.* |
| `answerTelegramQuery` | `POST /api/uploadposts/telegram/answer` | Answer a Telegram query. |
| `getTelegramBusinessConnections` | `GET /api/uploadposts/telegram/business-connections` | Telegram Business connections. *Not generally available.* |
| `getTelegramBusinessProfile` | `GET /api/uploadposts/telegram/business-profile` | Telegram Business account. *Not generally available.* |
| `updateTelegramBusinessProfile` | `PATCH /api/uploadposts/telegram/business-profile` | Update the Telegram Business profile. *Not generally available.* |
| `postTelegramStory` | `POST /api/uploadposts/telegram/business-stories` | Post a Telegram story. *Not generally available.* |
| `editTelegramStory` | `PATCH /api/uploadposts/telegram/business-stories` | Edit a Telegram story. *Not generally available.* |
| `deleteTelegramStory` | `DELETE /api/uploadposts/telegram/business-stories` | Delete a Telegram story. *Not generally available.* |
| `repostTelegramStory` | `POST /api/uploadposts/telegram/business-stories/repost` | Repost a Telegram story. *Not generally available.* |
| `getTelegramBusinessGifts` | `GET /api/uploadposts/telegram/business-gifts` | Telegram Business gifts. *Not generally available.* |
| `manageTelegramBusinessGift` | `POST /api/uploadposts/telegram/business-gifts` | Convert, upgrade, transfer or delete a gift. *Not generally available.* |
| `getTelegramBusinessStars` | `GET /api/uploadposts/telegram/business-stars` | Telegram Business Stars balance. *Not generally available.* |
| `transferTelegramBusinessStars` | `POST /api/uploadposts/telegram/business-stars/transfer` | Move Stars to the bot. *Not generally available.* |

#### Content Upload

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `analyzeShorts` | `POST /api/uploadposts/analyze-shorts` | AI titles and captions for a short video. |
| `rewriteCaptions` | `POST /api/uploadposts/rewrite-captions` | Translate or rewrite captions with AI. |
| `createMediaUpload` | `POST /api/uploadposts/media-uploads` | Get a signed URL to upload a file. |
| `completeMediaUpload` | `POST /api/uploadposts/media-uploads/{upload_id}/complete` | Confirm a signed upload. |
| `getMediaUpload` | `GET /api/uploadposts/media-uploads/{upload_id}` | Get a signed upload. |
| `deleteMediaUpload` | `DELETE /api/uploadposts/media-uploads/{upload_id}` | Delete a signed upload. |

#### Upload Management

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `getScheduledPost` | `GET /api/uploadposts/schedule/{job_id}` | Get a scheduled post. |
| `getScheduledPostThumbnail` | `GET /api/uploadposts/schedule/{job_id}/thumbnail` | Get a scheduled post's thumbnail. |
| `getScheduledPostPreview` | `GET /api/uploadposts/schedule/{job_id}/preview` | Preview URLs of a scheduled post. |

#### Platform Integration

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `createPinterestBoard` | `POST /api/uploadposts/pinterest/boards` | Create a Pinterest board. |
| `queryYoutubeAnalytics` | `GET /api/uploadposts/youtube/analytics/query` | Run a YouTube Analytics channel report. *Not generally available.* |
| `listYoutubeAnalyticsReports` | `GET /api/uploadposts/youtube/analytics/reports` | YouTube Analytics report catalog. *Not generally available.* |
| `listYoutubeAnalyticsGroups` | `GET /api/uploadposts/youtube/analytics/groups` | List YouTube Analytics groups. *Not generally available.* |
| `listYoutubeAnalyticsGroupItems` | `GET /api/uploadposts/youtube/analytics/groups/{group_id}/items` | List the items of a YouTube Analytics group. *Not generally available.* |
| `getYoutubeAnalyticsUsage` | `GET /api/uploadposts/youtube/analytics/usage` | Daily allowance of YouTube Analytics and bulk reports. *Not generally available.* |
| `listYoutubeReportTypes` | `GET /api/uploadposts/youtube/reporting/report-types` | List YouTube bulk report types. *Not generally available.* |
| `listYoutubeReportingJobs` | `GET /api/uploadposts/youtube/reporting/jobs` | List YouTube reporting jobs. *Not generally available.* |
| `createYoutubeReportingJob` | `POST /api/uploadposts/youtube/reporting/jobs` | Create a YouTube reporting job. *Not generally available.* |
| `getYoutubeReportingJob` | `GET /api/uploadposts/youtube/reporting/jobs/{job_id}` | Get a YouTube reporting job. *Not generally available.* |
| `deleteYoutubeReportingJob` | `DELETE /api/uploadposts/youtube/reporting/jobs/{job_id}` | Delete a YouTube reporting job. *Not generally available.* |
| `listYoutubeReports` | `GET /api/uploadposts/youtube/reporting/jobs/{job_id}/reports` | List the reports of a YouTube reporting job. *Not generally available.* |
| `getYoutubeReport` | `GET /api/uploadposts/youtube/reporting/jobs/{job_id}/reports/{report_id}` | Get a YouTube report. *Not generally available.* |
| `downloadYoutubeReport` | `GET /api/uploadposts/youtube/reporting/jobs/{job_id}/reports/{report_id}/download` | Download a YouTube report (CSV). *Not generally available.* |
| `getYoutubePush` | `GET /api/uploadposts/youtube/push` | YouTube new video notifications status. *Not generally available.* |
| `enableYoutubePush` | `POST /api/uploadposts/youtube/push` | Turn on YouTube new video notifications. *Not generally available.* |
| `disableYoutubePush` | `DELETE /api/uploadposts/youtube/push` | Turn off YouTube new video notifications. *Not generally available.* |
| `getInstagramPublishingLimit` | `GET /api/uploadposts/instagram/publishing_limit` | Instagram publishing quota. |
| `getThreadsPublishingLimit` | `GET /api/uploadposts/threads/publishing_limit` | Threads publishing quota. |
| `listPinterestBoardSections` | `GET /api/uploadposts/pinterest/boards/{board_id}/sections` | List the sections of a Pinterest board. |
| `createPinterestBoardSection` | `POST /api/uploadposts/pinterest/boards/{board_id}/sections` | Create a section in a Pinterest board. |
| `getFacebookPageInfo` | `GET /api/uploadposts/facebook/page-info` | Read a Facebook Page's public info. |
| `updateFacebookPageInfo` | `PATCH /api/uploadposts/facebook/page-info` | Update a Facebook Page's public info. |
| `getFacebookInsights` | `GET /api/uploadposts/facebook/insights` | Read Facebook Page, post or video Insights on demand. |
| `listFacebookVideoCaptions` | `GET /api/uploadposts/facebook/videos/{video_id}/captions` | List the captions of a Facebook Page video. |
| `updateFacebookVideoCaptions` | `POST /api/uploadposts/facebook/videos/{video_id}/captions` | Upload, set default or delete captions of a Facebook Page video. |
| `listFacebookPageRatings` | `GET /api/uploadposts/facebook/ratings` | List a Facebook Page's reviews and recommendations. |
| `listFacebookPageTaggedPosts` | `GET /api/uploadposts/facebook/tagged` | List posts that tag a Facebook Page. |
| `listRedditSubreddits` | `GET /api/uploadposts/reddit/subreddits` | Subreddits the Reddit account belongs to. |
| `getRedditPostTypes` | `GET /api/uploadposts/reddit/post-types` | Post types a subreddit allows. |
| `listRedditFlairs` | `GET /api/uploadposts/reddit/flairs` | Post flairs of a subreddit. |
| `searchThreadsLocations` | `GET /api/uploadposts/threads/locations` | Search Threads locations to tag. |
| `getThreadsLocation` | `GET /api/uploadposts/threads/locations/{location_id}` | Get a Threads location. |
| `listThreadsMentions` | `GET /api/uploadposts/threads/mentions` | List posts that mention the Threads account. |
| `searchThreadsPosts` | `GET /api/uploadposts/threads/search` | Search public Threads posts by keyword or topic tag. |
| `listThreadsRecentSearches` | `GET /api/uploadposts/threads/search/recent` | Recently searched Threads keywords. |
| `lookupThreadsProfile` | `GET /api/uploadposts/threads/profiles/{username}` | Look up a public Threads profile. |
| `listThreadsProfilePosts` | `GET /api/uploadposts/threads/profiles/{username}/posts` | List a public Threads profile's posts. |
| `listThreadsGhostPosts` | `GET /api/uploadposts/threads/ghost-posts` | List the account's Threads ghost posts. |
| `getThreadsGeoGatingEligibility` | `GET /api/uploadposts/threads/geo-gating` | Whether the Threads account can geo-gate posts. |
| `listThreadsPendingReplies` | `GET /api/uploadposts/threads/pending-replies` | List pending replies of a Threads post. |
| `listInstagramStories` | `GET /api/uploadposts/instagram/stories` | Instagram stories live now. |
| `listInstagramTaggedMedia` | `GET /api/uploadposts/instagram/tagged` | Instagram posts where the account is tagged. |

#### User Management

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `getUserProfile` | `GET /api/uploadposts/users/{username}` | Get a specific user profile. |
| `renameUserProfile` | `PATCH /api/uploadposts/users/{username}` | Rename a user profile. |
| `disconnectSocialAccount` | `DELETE /api/uploadposts/users/social` | Disconnect a social account from a profile. |
| `connectDiscordCredentials` | `POST /api/uploadposts/users/discord/credentials` | Connect Discord with credentials. |
| `connectTelegramCredentials` | `POST /api/uploadposts/users/telegram/credentials` | Connect Telegram with credentials. |
| `connectSlackCredentials` | `POST /api/uploadposts/users/slack/credentials` | Connect Slack with credentials. |
| `connectMastodonCredentials` | `POST /api/uploadposts/users/mastodon/credentials` | Connect Mastodon with credentials. |
| `connectNostrCredentials` | `POST /api/uploadposts/users/nostr/credentials` | Connect Nostr with credentials. |
| `connectLemmyCredentials` | `POST /api/uploadposts/users/lemmy/credentials` | Connect Lemmy with credentials. |
| `connectDevtoCredentials` | `POST /api/uploadposts/users/devto/credentials` | Connect Dev.to with credentials. |
| `connectHashnodeCredentials` | `POST /api/uploadposts/users/hashnode/credentials` | Connect Hashnode with credentials. |
| `connectWordpressCredentials` | `POST /api/uploadposts/users/wordpress/credentials` | Connect WordPress with credentials. |
| `connectWhopCredentials` | `POST /api/uploadposts/users/whop/credentials` | Connect Whop with credentials. |
| `connectListmonkCredentials` | `POST /api/uploadposts/users/listmonk/credentials` | Connect Listmonk with credentials. |
| `listFacebookPageChoices` | `GET /api/uploadposts/users/facebook-page` | List the Facebook Pages a profile can publish to. |
| `setFacebookPage` | `POST /api/uploadposts/users/facebook-page` | Select the Facebook Page used when publishing. |
| `clearFacebookPage` | `DELETE /api/uploadposts/users/facebook-page` | Clear the selected Facebook Page. |
| `listLinkedinPageChoices` | `GET /api/uploadposts/users/linkedin-page` | List the LinkedIn Pages a profile can publish to. |
| `setLinkedinPage` | `POST /api/uploadposts/users/linkedin-page` | Select the LinkedIn Page used when publishing. |
| `clearLinkedinPage` | `DELETE /api/uploadposts/users/linkedin-page` | Clear the selected LinkedIn Page. |
| `connectBlueskyCredentials` | `POST /api/uploadposts/users/bluesky/credentials` | Connect Bluesky with an app password. |

#### Authentication

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `getCurrentUser` | `GET /api/uploadposts/me` | Get current user. |
| `startOauthConnection` | `POST /api/uploadposts/oauth/{platform}/start` | Connect API: start connecting a social account. |

#### FFmpeg Editor

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `createFfmpegJob` | `POST /api/uploadposts/ffmpeg/jobs/upload` | Create FFmpeg job. |
| `getFfmpegJobStatus` | `GET /api/uploadposts/ffmpeg/jobs/{job_id}` | Get FFmpeg job status. |
| `downloadFfmpegResult` | `GET /api/uploadposts/ffmpeg/jobs/{job_id}/download` | Download FFmpeg result. |
| `getFfmpegConsumption` | `GET /api/uploadposts/ffmpeg/consumption` | Get FFmpeg consumption. |

#### Webhooks

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `listWebhookSubscriptions` | `GET /api/uploadposts/webhooks/subscriptions` | List webhook subscriptions. *Not generally available.* |
| `createWebhookSubscription` | `POST /api/uploadposts/webhooks/subscriptions` | Create a webhook subscription. *Not generally available.* |
| `getWebhookSubscription` | `GET /api/uploadposts/webhooks/subscriptions/{subscription_id}` | Get a webhook subscription. *Not generally available.* |
| `deleteWebhookSubscription` | `DELETE /api/uploadposts/webhooks/subscriptions/{subscription_id}` | Delete a webhook subscription. *Not generally available.* |
| `testWebhookSubscription` | `POST /api/uploadposts/webhooks/subscriptions/{subscription_id}/test` | Send a test event to a subscription. *Not generally available.* |

#### Instagram Interactions

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `deleteCommentPost` | `POST /api/uploadposts/comments/delete` | Delete a comment (POST alias). |
| `deleteBlueskyChatAccount` | `POST /api/uploadposts/dms/bluesky/account/delete` | Delete the Bluesky chat account. *Not generally available.* |
| `listBlueskyMutualGroups` | `GET /api/uploadposts/dms/bluesky/groups` | Bluesky groups shared with someone. *Not generally available.* |
| `createBlueskyGroup` | `POST /api/uploadposts/dms/bluesky/groups` | Create a Bluesky group chat. *Not generally available.* |
| `editBlueskyGroup` | `PATCH /api/uploadposts/dms/bluesky/groups/{conversation_id}` | Rename, lock or unlock a Bluesky group. *Not generally available.* |
| `listBlueskyGroupMembers` | `GET /api/uploadposts/dms/bluesky/groups/{conversation_id}/members` | Bluesky group members. *Not generally available.* |
| `addBlueskyGroupMembers` | `POST /api/uploadposts/dms/bluesky/groups/{conversation_id}/members` | Add members to a Bluesky group. *Not generally available.* |
| `removeBlueskyGroupMembers` | `DELETE /api/uploadposts/dms/bluesky/groups/{conversation_id}/members` | Remove members from a Bluesky group. *Not generally available.* |
| `manageBlueskyJoinLink` | `POST /api/uploadposts/dms/bluesky/groups/{conversation_id}/join-link` | Manage a Bluesky group join link. *Not generally available.* |
| `listBlueskyJoinRequests` | `GET /api/uploadposts/dms/bluesky/groups/{conversation_id}/join-requests` | Pending requests to join a Bluesky group. *Not generally available.* |
| `answerBlueskyJoinRequest` | `POST /api/uploadposts/dms/bluesky/groups/{conversation_id}/join-requests` | Answer or withdraw a Bluesky join request. *Not generally available.* |
| `previewBlueskyJoinLinks` | `GET /api/uploadposts/dms/bluesky/join-links` | Preview Bluesky join links. *Not generally available.* |
| `joinBlueskyGroup` | `POST /api/uploadposts/dms/bluesky/join-links` | Ask to join a Bluesky group. *Not generally available.* |
| `downloadDmMedia` | `GET /api/uploadposts/dms/media` | Download a DM attachment. |
| `editWhatsappTemplate` | `PATCH /api/uploadposts/dms/templates` | Edit a WhatsApp template. |
| `listWhatsappBlockedUsers` | `GET /api/uploadposts/dms/whatsapp/blocked` | List blocked WhatsApp users. |
| `blockWhatsappUsers` | `POST /api/uploadposts/dms/whatsapp/blocked` | Block WhatsApp users. |
| `unblockWhatsappUsers` | `DELETE /api/uploadposts/dms/whatsapp/blocked` | Unblock WhatsApp users. |
| `getWhatsappAutomation` | `GET /api/uploadposts/dms/whatsapp/automation` | WhatsApp commands and ice breakers. |
| `setWhatsappAutomation` | `POST /api/uploadposts/dms/whatsapp/automation` | Set WhatsApp commands and ice breakers. |
| `getWhatsappNumber` | `GET /api/uploadposts/dms/whatsapp/number` | WhatsApp number status. |
| `updateWhatsappNumber` | `POST /api/uploadposts/dms/whatsapp/number` | Change WhatsApp display name or PIN. |
| `getWhatsappAnalytics` | `GET /api/uploadposts/dms/whatsapp/analytics` | WhatsApp analytics. |
| `enableWhatsappTemplateInsights` | `POST /api/uploadposts/dms/whatsapp/analytics` | Enable WhatsApp template analytics. |
| `listWhatsappTemplateLibrary` | `GET /api/uploadposts/dms/whatsapp/templates/library` | WhatsApp template library. |
| `getInstagramMessagingProfile` | `GET /api/uploadposts/dms/instagram/profile` | Read the Instagram ice breakers and persistent menu. |
| `setInstagramMessagingProfile` | `POST /api/uploadposts/dms/instagram/profile` | Set the Instagram ice breakers and/or persistent menu. |
| `deleteInstagramMessagingProfile` | `DELETE /api/uploadposts/dms/instagram/profile` | Remove the Instagram ice breakers and/or persistent menu. |

#### Bluesky

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `blueskyGraphAction` | `POST /api/uploadposts/bluesky/graph` | Follow, block or mute (one target per call). *Not generally available.* |
| `listBlueskyLists` | `GET /api/uploadposts/bluesky/lists` | The account's lists. *Not generally available.* |
| `createBlueskyList` | `POST /api/uploadposts/bluesky/lists` | Create a list. *Not generally available.* |
| `getBlueskyList` | `GET /api/uploadposts/bluesky/lists/{list_id}` | A list and its members. *Not generally available.* |
| `updateBlueskyList` | `PATCH /api/uploadposts/bluesky/lists/{list_id}` | Update a list. *Not generally available.* |
| `deleteBlueskyList` | `DELETE /api/uploadposts/bluesky/lists/{list_id}` | Delete a list and its members. *Not generally available.* |
| `listBlueskyListMembers` | `GET /api/uploadposts/bluesky/lists/{list_id}/members` | List members. *Not generally available.* |
| `addBlueskyListMember` | `POST /api/uploadposts/bluesky/lists/{list_id}/members` | Add a member. *Not generally available.* |
| `removeBlueskyListMember` | `DELETE /api/uploadposts/bluesky/lists/{list_id}/members` | Remove a member. *Not generally available.* |
| `optOutBlueskyList` | `POST /api/uploadposts/bluesky/lists/opt-out` | Ask not to appear in a reference list. *Not generally available.* |
| `removeOptOutBlueskyList` | `DELETE /api/uploadposts/bluesky/lists/opt-out` | Withdraw the opt-out. *Not generally available.* |
| `listBlueskyStarterPacks` | `GET /api/uploadposts/bluesky/starter-packs` | The account's starter packs. *Not generally available.* |
| `createBlueskyStarterPack` | `POST /api/uploadposts/bluesky/starter-packs` | Create a starter pack. *Not generally available.* |
| `getBlueskyStarterPack` | `GET /api/uploadposts/bluesky/starter-packs/{pack_id}` | A starter pack. *Not generally available.* |
| `updateBlueskyStarterPack` | `PATCH /api/uploadposts/bluesky/starter-packs/{pack_id}` | Update a starter pack. *Not generally available.* |
| `deleteBlueskyStarterPack` | `DELETE /api/uploadposts/bluesky/starter-packs/{pack_id}` | Delete a starter pack. *Not generally available.* |
| `listBlueskyFeeds` | `GET /api/uploadposts/bluesky/feeds` | Feeds declared by the account. *Not generally available.* |
| `createBlueskyFeed` | `POST /api/uploadposts/bluesky/feeds` | Declare a custom feed. *Not generally available.* |
| `updateBlueskyFeed` | `PATCH /api/uploadposts/bluesky/feeds/{rkey}` | Update a feed declaration. *Not generally available.* |
| `deleteBlueskyFeed` | `DELETE /api/uploadposts/bluesky/feeds/{rkey}` | Delete a feed declaration. *Not generally available.* |
| `reportOnBluesky` | `POST /api/uploadposts/bluesky/report` | Report a post or account to Bluesky moderation. *Not generally available.* |

#### Teams and Approvals

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `listPostApprovals` | `GET /api/uploadposts/approvals` | List posts awaiting approval. *Not generally available.* |
| `getPostApproval` | `GET /api/uploadposts/approvals/{approval_id}` | Get a post awaiting approval. *Not generally available.* |
| `editPostApproval` | `PATCH /api/uploadposts/approvals/{approval_id}` | Edit a post awaiting approval. *Not generally available.* |
| `withdrawPostApproval` | `DELETE /api/uploadposts/approvals/{approval_id}` | Withdraw or discard a post awaiting approval. *Not generally available.* |
| `approvePostApproval` | `POST /api/uploadposts/approvals/{approval_id}/approve` | Approve a post. *Not generally available.* |
| `rejectPostApproval` | `POST /api/uploadposts/approvals/{approval_id}/reject` | Reject a post. *Not generally available.* |
| `listClientPostApprovals` | `GET /api/uploadposts/approvals/client` | End client: list posts to approve. *Not generally available.* |
| `approveClientPostApproval` | `POST /api/uploadposts/approvals/client/{approval_id}/approve` | End client: approve a post. *Not generally available.* |
| `rejectClientPostApproval` | `POST /api/uploadposts/approvals/client/{approval_id}/reject` | End client: reject a post. *Not generally available.* |
| `getTeamRoles` | `GET /api/uploadposts/teams/roles` | Team roles and your role. |
| `listTeamAudit` | `GET /api/uploadposts/teams/audit` | Team activity log. |

#### Feedback

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `sendFeedback` | `POST /api/uploadposts/feedback` | Send feedback to the Upload-Post team. |

#### Google Business

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `updateGoogleBusinessAccount` | `PATCH /api/uploadposts/google-business/accounts` | Rename a Google Business account. *Not generally available.* |
| `createGoogleBusinessAdmin` | `POST /api/uploadposts/google-business/admins` | Invite an admin. *Not generally available.* |
| `updateGoogleBusinessAdmin` | `PATCH /api/uploadposts/google-business/admins` | Change an admin's role. *Not generally available.* |
| `deleteGoogleBusinessAdmin` | `DELETE /api/uploadposts/google-business/admins` | Remove an admin. *Not generally available.* |
| `acceptGoogleBusinessInvitation` | `POST /api/uploadposts/google-business/invitations/accept` | Accept an invitation. *Not generally available.* |
| `declineGoogleBusinessInvitation` | `POST /api/uploadposts/google-business/invitations/decline` | Decline an invitation. *Not generally available.* |
| `transferGoogleBusinessLocation` | `POST /api/uploadposts/google-business/locations/transfer` | Transfer a location to another account. *Not generally available.* |
| `createGoogleBusinessLocation` | `POST /api/uploadposts/google-business/locations/create` | Create a location. *Not generally available.* |
| `deleteGoogleBusinessLocation` | `DELETE /api/uploadposts/google-business/locations/delete` | Delete a location. *Not generally available.* |
| `getGoogleBusinessNotificationSettings` | `GET /api/uploadposts/google-business/notifications` | Get real-time notification settings. *Not generally available.* |
| `updateGoogleBusinessNotificationSettings` | `PUT /api/uploadposts/google-business/notifications` | Turn real-time notifications on or off. *Not generally available.* |
| `startGoogleBusinessVerification` | `POST /api/uploadposts/google-business/verification/start` | Start a verification. *Not generally available.* |
| `completeGoogleBusinessVerification` | `POST /api/uploadposts/google-business/verification/complete` | Enter the verification code. *Not generally available.* |
| `generateGoogleBusinessVerificationToken` | `POST /api/uploadposts/google-business/verification/token` | Get an instant verification token. *Not generally available.* |

#### ChatGPT Ads

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `connectChatgptAdsAccount` | `POST /api/uploadposts/ads/chatgpt/connect` | Connect a ChatGPT Ads account. |
| `listChatgptAdsAccounts` | `GET /api/uploadposts/ads/chatgpt/accounts` | List connected ChatGPT Ads accounts. |
| `disconnectChatgptAdsAccount` | `DELETE /api/uploadposts/ads/chatgpt/accounts/{ad_account_id}` | Disconnect a ChatGPT Ads account. |
| `getChatgptAdsAccount` | `GET /api/uploadposts/ads/chatgpt/account` | Get live ad account metadata. |
| `listChatgptAdsCampaigns` | `GET /api/uploadposts/ads/chatgpt/campaigns` | List campaigns. |
| `createChatgptAdsCampaign` | `POST /api/uploadposts/ads/chatgpt/campaigns` | Create a campaign. |
| `getChatgptAdsCampaign` | `GET /api/uploadposts/ads/chatgpt/campaigns/{campaign_id}` | Get a campaign. |
| `updateChatgptAdsCampaign` | `POST /api/uploadposts/ads/chatgpt/campaigns/{campaign_id}` | Update a campaign. |
| `activateChatgptAdsCampaign` | `POST /api/uploadposts/ads/chatgpt/campaigns/{campaign_id}/activate` | Activate a campaign. |
| `pauseChatgptAdsCampaign` | `POST /api/uploadposts/ads/chatgpt/campaigns/{campaign_id}/pause` | Pause a campaign. |
| `archiveChatgptAdsCampaign` | `POST /api/uploadposts/ads/chatgpt/campaigns/{campaign_id}/archive` | Archive a campaign. |
| `getChatgptAdsCampaignInsights` | `GET /api/uploadposts/ads/chatgpt/campaigns/{campaign_id}/insights` | Get campaign insights. |
| `listChatgptAdsAdGroups` | `GET /api/uploadposts/ads/chatgpt/adgroups` | List ad groups. |
| `createChatgptAdsAdGroup` | `POST /api/uploadposts/ads/chatgpt/adgroups` | Create an ad group. |
| `getChatgptAdsAdGroup` | `GET /api/uploadposts/ads/chatgpt/adgroups/{ad_group_id}` | Get an ad group. |
| `updateChatgptAdsAdGroup` | `POST /api/uploadposts/ads/chatgpt/adgroups/{ad_group_id}` | Update an ad group. |
| `activateChatgptAdsAdGroup` | `POST /api/uploadposts/ads/chatgpt/adgroups/{ad_group_id}/activate` | Activate an ad group. |
| `pauseChatgptAdsAdGroup` | `POST /api/uploadposts/ads/chatgpt/adgroups/{ad_group_id}/pause` | Pause an ad group. |
| `archiveChatgptAdsAdGroup` | `POST /api/uploadposts/ads/chatgpt/adgroups/{ad_group_id}/archive` | Archive an ad group. |
| `getChatgptAdsAdGroupInsights` | `GET /api/uploadposts/ads/chatgpt/adgroups/{ad_group_id}/insights` | Get ad group insights. |
| `listChatgptAdsAds` | `GET /api/uploadposts/ads/chatgpt/ads` | List ads. |
| `createChatgptAdsAd` | `POST /api/uploadposts/ads/chatgpt/ads` | Create an ad. |
| `getChatgptAdsAd` | `GET /api/uploadposts/ads/chatgpt/ads/{ad_id}` | Get an ad. |
| `updateChatgptAdsAd` | `POST /api/uploadposts/ads/chatgpt/ads/{ad_id}` | Update an ad. |
| `activateChatgptAdsAd` | `POST /api/uploadposts/ads/chatgpt/ads/{ad_id}/activate` | Activate an ad. |
| `pauseChatgptAdsAd` | `POST /api/uploadposts/ads/chatgpt/ads/{ad_id}/pause` | Pause an ad. |
| `archiveChatgptAdsAd` | `POST /api/uploadposts/ads/chatgpt/ads/{ad_id}/archive` | Archive an ad. |
| `getChatgptAdsAdInsights` | `GET /api/uploadposts/ads/chatgpt/ads/{ad_id}/insights` | Get ad insights. |
| `previewChatgptAdsAd` | `POST /api/uploadposts/ads/chatgpt/ads/{ad_id}/preview` | Preview an ad. |
| `uploadChatgptAdsCreative` | `POST /api/uploadposts/ads/chatgpt/creatives` | Upload a creative image. |
| `getChatgptAdsAccountInsights` | `GET /api/uploadposts/ads/chatgpt/insights` | Get ad account insights. |
| `promoteChatgptAds` | `POST /api/uploadposts/ads/chatgpt/promote` | Launch an ad in one call. |

#### X

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `getXMentions` | `GET /api/uploadposts/x/mentions` | Mentions of the whole X account. |
| `readX` | `GET /api/uploadposts/x/read/{kind}` | Read X data (search, counts, likers, reposters, quotes, bookmarks, followers, lists, trends, analytics). |
| `manageXLists` | `POST /api/uploadposts/x/lists` | Create, edit, delete X lists and add or remove members. |

#### Pinterest

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `readPinterestApi` | `GET /api/uploadposts/pinterest/api/{endpoint}` | Read Pinterest API v5 (boards, board sections, Pins). |
| `postPinterestApi` | `POST /api/uploadposts/pinterest/api/{endpoint}` | Pinterest API v5 POST (create a board or a board section). |
| `patchPinterestApi` | `PATCH /api/uploadposts/pinterest/api/{endpoint}` | Pinterest API v5 PATCH (update a board or a board section). |
| `deletePinterestApi` | `DELETE /api/uploadposts/pinterest/api/{endpoint}` | Pinterest API v5 DELETE (delete a board or a board section). |

#### TikTok Ads

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `startTiktokAdsConnection` | `POST /api/uploadposts/ads/tiktok/connect` | Start connecting a TikTok ad account. |
| `listTiktokAdsGrantAdvertisers` | `GET /api/uploadposts/ads/tiktok/grants/{grant_id}/advertisers` | List the ad accounts an authorization reaches. |
| `listTiktokAdsAccounts` | `GET /api/uploadposts/ads/tiktok/accounts` | List connected TikTok ad accounts. |
| `connectTiktokAdsAccount` | `POST /api/uploadposts/ads/tiktok/accounts` | Connect an ad account of an authorization. |
| `disconnectTiktokAdsAccount` | `DELETE /api/uploadposts/ads/tiktok/accounts/{advertiser_id}` | Disconnect a TikTok ad account. |
| `getTiktokAdsAccount` | `GET /api/uploadposts/ads/tiktok/account` | Get the TikTok ad account. |
| `updateTiktokAdsAccount` | `PATCH /api/uploadposts/ads/tiktok/account` | Update the TikTok ad account or ad account budgets. |
| `boostTiktokPost` | `POST /api/uploadposts/ads/tiktok/boost` | Promote an existing TikTok post (Spark Ads). |
| `listTiktokSparkPosts` | `GET /api/uploadposts/ads/tiktok/spark/posts` | List posts available for Spark Ads. |
| `pauseTiktokCampaign` | `POST /api/uploadposts/ads/tiktok/campaigns/{campaign_id}/pause` | Pause a TikTok campaign. |
| `resumeTiktokCampaign` | `POST /api/uploadposts/ads/tiktok/campaigns/{campaign_id}/resume` | Resume a TikTok campaign. |
| `deleteTiktokCampaign` | `POST /api/uploadposts/ads/tiktok/campaigns/{campaign_id}/delete` | Delete a TikTok campaign. |
| `pauseTiktokAdgroup` | `POST /api/uploadposts/ads/tiktok/adgroups/{adgroup_id}/pause` | Pause a TikTok ad group. |
| `resumeTiktokAdgroup` | `POST /api/uploadposts/ads/tiktok/adgroups/{adgroup_id}/resume` | Resume a TikTok ad group. |
| `deleteTiktokAdgroup` | `POST /api/uploadposts/ads/tiktok/adgroups/{adgroup_id}/delete` | Delete a TikTok ad group. |
| `pauseTiktokAd` | `POST /api/uploadposts/ads/tiktok/ads/{ad_id}/pause` | Pause a TikTok ad. |
| `resumeTiktokAd` | `POST /api/uploadposts/ads/tiktok/ads/{ad_id}/resume` | Resume a TikTok ad. |
| `deleteTiktokAd` | `POST /api/uploadposts/ads/tiktok/ads/{ad_id}/delete` | Delete a TikTok ad. |
| `listTiktokAdsLocations` | `GET /api/uploadposts/ads/tiktok/locations` | List countries for a goal. |
| `listTiktokAdsInterests` | `GET /api/uploadposts/ads/tiktok/interests` | List interest categories. |
| `listTiktokCampaigns` | `GET /api/uploadposts/ads/tiktok/campaigns` | List TikTok campaigns. |
| `createTiktokCampaign` | `POST /api/uploadposts/ads/tiktok/campaigns` | Create a TikTok campaign. |
| `listTiktokAdgroups` | `GET /api/uploadposts/ads/tiktok/adgroups` | List TikTok ad groups. |
| `createTiktokAdgroup` | `POST /api/uploadposts/ads/tiktok/adgroups` | Create a TikTok ad group. |
| `listTiktokAds` | `GET /api/uploadposts/ads/tiktok/ads` | List TikTok ads. |
| `createTiktokAd` | `POST /api/uploadposts/ads/tiktok/ads` | Create a TikTok ad. |
| `getTiktokAdsInsights` | `GET /api/uploadposts/ads/tiktok/insights` | Report TikTok ads metrics. |
| `getTiktokCampaignInsights` | `GET /api/uploadposts/ads/tiktok/campaigns/{campaign_id}/insights` | Report one TikTok campaign. |
| `getTiktokAdgroupInsights` | `GET /api/uploadposts/ads/tiktok/adgroups/{adgroup_id}/insights` | Report one TikTok ad group. |
| `getTiktokAdInsights` | `GET /api/uploadposts/ads/tiktok/ads/{ad_id}/insights` | Report one TikTok ad. |
| `listTiktokAdsVideos` | `GET /api/uploadposts/ads/tiktok/creatives/videos` | List or search library videos. |
| `uploadTiktokVideoCreative` | `POST /api/uploadposts/ads/tiktok/creatives/videos` | Upload a video to the ad account. |
| `listTiktokAdsImages` | `GET /api/uploadposts/ads/tiktok/creatives/images` | List or search library images. |
| `uploadTiktokImageCreative` | `POST /api/uploadposts/ads/tiktok/creatives/images` | Upload an image to the ad account. |
| `listTiktokAdsIdentities` | `GET /api/uploadposts/ads/tiktok/identities` | List TikTok identities of the ad account. |
| `createTiktokAdsIdentity` | `POST /api/uploadposts/ads/tiktok/identities` | Create a TikTok custom identity. |
| `listTiktokAdsPixels` | `GET /api/uploadposts/ads/tiktok/pixels` | List the pixels of the ad account. |
| `createTiktokAdsPixel` | `POST /api/uploadposts/ads/tiktok/pixels` | Create a pixel in the ad account. |
| `listTiktokAdsAudiences` | `GET /api/uploadposts/ads/tiktok/audiences` | List custom and lookalike audiences. |
| `createTiktokCustomerFileAudience` | `POST /api/uploadposts/ads/tiktok/audiences/customer-file` | Create a custom audience from emails or phones. |
| `createTiktokLookalikeAudience` | `POST /api/uploadposts/ads/tiktok/audiences/lookalike` | Create a lookalike audience. |
| `updateTiktokCampaign` | `PATCH /api/uploadposts/ads/tiktok/campaigns/{campaign_id}` | Edit a TikTok campaign. |
| `updateTiktokAdGroup` | `PATCH /api/uploadposts/ads/tiktok/adgroups/{adgroup_id}` | Edit a TikTok ad group. |
| `updateTiktokAd` | `PATCH /api/uploadposts/ads/tiktok/ads/{ad_id}` | Edit a TikTok ad. |
| `deleteTiktokAudience` | `POST /api/uploadposts/ads/tiktok/audiences/{audience_id}/delete` | Delete a TikTok custom audience. |
| `estimateTiktokAdsAudienceSize` | `POST /api/uploadposts/ads/tiktok/adgroups/audience-estimate` | Estimate the audience size of a TikTok targeting. |
| `updateTiktokAdsAdgroupBudgets` | `POST /api/uploadposts/ads/tiktok/adgroups/budgets` | Update the budgets of several TikTok ad groups. |
| `getTiktokAdsAdgroupQuota` | `GET /api/uploadposts/ads/tiktok/adgroups/quota` | TikTok ad group quota. |
| `listTiktokAdsApps` | `GET /api/uploadposts/ads/tiktok/apps` | List apps. |
| `createTiktokAdsApp` | `POST /api/uploadposts/ads/tiktok/apps` | Create an app. |
| `getTiktokAdsApp` | `GET /api/uploadposts/ads/tiktok/apps/{app_id}` | Get an app. |
| `updateTiktokAdsApp` | `PATCH /api/uploadposts/ads/tiktok/apps/{app_id}` | Update an app. |
| `listTiktokAdsAppOptimizationEvents` | `GET /api/uploadposts/ads/tiktok/apps/{app_id}/optimization-events` | Optimization events of an app. |
| `getTiktokAdsAttributionSources` | `GET /api/uploadposts/ads/tiktok/attribution/sources` | Attribution sources of an app. |
| `getTiktokAdsAttributionWindows` | `GET /api/uploadposts/ads/tiktok/attribution/windows` | Attribution windows. |
| `listTiktokAdsCampaignLabels` | `GET /api/uploadposts/ads/tiktok/campaign-labels` | List TikTok campaign labels. |
| `getTiktokAdsCampaignCopyTask` | `GET /api/uploadposts/ads/tiktok/campaigns/copy-tasks/{task_id}` | Status of a TikTok campaign copy task. |
| `getTiktokAdsCampaignQuota` | `GET /api/uploadposts/ads/tiktok/campaigns/quota` | TikTok campaign, ad group, ad and split-test quotas. |
| `copyTiktokAdsCampaign` | `POST /api/uploadposts/ads/tiktok/campaigns/{campaign_id}/copy` | Copy a TikTok campaign. |
| `createTiktokAdsChangeLogTask` | `POST /api/uploadposts/ads/tiktok/change-log/tasks` | Create a TikTok Ads change log task. |
| `getTiktokAdsChangeLogTask` | `GET /api/uploadposts/ads/tiktok/change-log/tasks/{task_id}` | Status of a TikTok Ads change log task. |
| `downloadTiktokAdsChangeLogTask` | `GET /api/uploadposts/ads/tiktok/change-log/tasks/{task_id}/download` | Download a TikTok Ads change log. |
| `listTiktokAdsCrmEventSets` | `GET /api/uploadposts/ads/tiktok/crm-event-sets` | List CRM event sets. |
| `createTiktokAdsCrmEventSet` | `POST /api/uploadposts/ads/tiktok/crm-event-sets` | Create a CRM event set. |
| `listTiktokAdsCustomConversions` | `GET /api/uploadposts/ads/tiktok/custom-conversions` | List custom conversions. |
| `createTiktokAdsCustomConversion` | `POST /api/uploadposts/ads/tiktok/custom-conversions` | Create a custom conversion. |
| `getTiktokAdsCustomConversion` | `GET /api/uploadposts/ads/tiktok/custom-conversions/{custom_conversion_id}` | Get a custom conversion. |
| `updateTiktokAdsCustomConversion` | `PATCH /api/uploadposts/ads/tiktok/custom-conversions/{custom_conversion_id}` | Update a custom conversion. |
| `deleteTiktokAdsCustomConversion` | `POST /api/uploadposts/ads/tiktok/custom-conversions/{custom_conversion_id}/delete` | Delete a custom conversion. |
| `getTiktokAdsDiagnoses` | `GET /api/uploadposts/ads/tiktok/diagnoses` | TikTok Ads diagnoses of ad groups. |
| `getTiktokAdsSearchHealth` | `GET /api/uploadposts/ads/tiktok/diagnoses/search-health` | TikTok Ads Search Ads campaign health. |
| `reportTiktokAdsEvents` | `POST /api/uploadposts/ads/tiktok/events` | Report events (Events API 2.0). |
| `getTiktokAdsMusicAuthorization` | `GET /api/uploadposts/ads/tiktok/identities/music-authorization` | Music authorization of a TikTok post. |
| `getTiktokAdsIdentity` | `GET /api/uploadposts/ads/tiktok/identities/{identity_id}` | Get a TikTok identity. |
| `deleteTiktokAdsIdentity` | `POST /api/uploadposts/ads/tiktok/identities/{identity_id}/delete` | Delete a TikTok custom identity. |
| `listTiktokAdsIdentityLives` | `GET /api/uploadposts/ads/tiktok/identities/{identity_id}/lives` | LIVE videos of a TikTok identity. |
| `listTiktokAdsMessageEventSets` | `GET /api/uploadposts/ads/tiktok/message-event-sets` | List message event sets (click to message). |
| `listTiktokAdsMmmRequests` | `GET /api/uploadposts/ads/tiktok/mmm/requests` | History of TikTok MMM data requests. |
| `createTiktokAdsMmmRequest` | `POST /api/uploadposts/ads/tiktok/mmm/requests` | Request TikTok Media Mix Modeling data. |
| `getTiktokAdsMmmRequest` | `GET /api/uploadposts/ads/tiktok/mmm/requests/{mmm_request_id}` | Status of a TikTok MMM data request. |
| `downloadTiktokAdsMmmRequest` | `GET /api/uploadposts/ads/tiktok/mmm/requests/{mmm_request_id}/download` | Download TikTok MMM data. |
| `listTiktokAdsNegativeKeywords` | `GET /api/uploadposts/ads/tiktok/negative-keywords` | List TikTok Search Ads negative keywords. |
| `addTiktokAdsNegativeKeywords` | `POST /api/uploadposts/ads/tiktok/negative-keywords` | Add TikTok Search Ads negative keywords. |
| `updateTiktokAdsNegativeKeyword` | `PATCH /api/uploadposts/ads/tiktok/negative-keywords` | Update a TikTok Search Ads negative keyword. |
| `deleteTiktokAdsNegativeKeywords` | `POST /api/uploadposts/ads/tiktok/negative-keywords/delete` | Delete TikTok Search Ads negative keywords. |
| `downloadTiktokAdsNegativeKeywords` | `GET /api/uploadposts/ads/tiktok/negative-keywords/download` | Download TikTok Search Ads negative keywords. |
| `listTiktokAdsOfflineEventSets` | `GET /api/uploadposts/ads/tiktok/offline-event-sets` | List offline event sets. |
| `createTiktokAdsOfflineEventSet` | `POST /api/uploadposts/ads/tiktok/offline-event-sets` | Create an offline event set. |
| `updateTiktokAdsOfflineEventSet` | `PATCH /api/uploadposts/ads/tiktok/offline-event-sets/{event_set_id}` | Update an offline event set. |
| `deleteTiktokAdsOfflineEventSet` | `POST /api/uploadposts/ads/tiktok/offline-event-sets/{event_set_id}/delete` | Delete an offline event set. |
| `listTiktokAdsInstantPageEvents` | `GET /api/uploadposts/ads/tiktok/pixels/instant-page-events` | Instant Page events. |
| `updateTiktokAdsPixel` | `PATCH /api/uploadposts/ads/tiktok/pixels/{pixel_id}` | Update a pixel. |
| `createTiktokAdsPixelEvents` | `POST /api/uploadposts/ads/tiktok/pixels/{pixel_id}/events` | Create pixel events. |
| `updateTiktokAdsPixelEvent` | `PATCH /api/uploadposts/ads/tiktok/pixels/{pixel_id}/events` | Update a pixel event. |
| `deleteTiktokAdsPixelEvent` | `POST /api/uploadposts/ads/tiktok/pixels/{pixel_id}/events/delete` | Delete a pixel event. |
| `getTiktokAdsPixelStats` | `GET /api/uploadposts/ads/tiktok/pixels/{pixel_id}/stats` | Pixel event statistics. |
| `createTiktokAdsReachFrequencyAdgroup` | `POST /api/uploadposts/ads/tiktok/reach-frequency/adgroups` | Create a TikTok Reach & Frequency ad group. |
| `getTiktokAdsReachFrequencyEstimates` | `GET /api/uploadposts/ads/tiktok/reach-frequency/adgroups/estimates` | Estimates of TikTok Reach & Frequency ad groups. |
| `updateTiktokAdsReachFrequencyAdgroup` | `PATCH /api/uploadposts/ads/tiktok/reach-frequency/adgroups/{adgroup_id}` | Update a TikTok Reach & Frequency ad group. |
| `getTiktokAdsReachFrequencyContract` | `GET /api/uploadposts/ads/tiktok/reach-frequency/contracts` | TikTok Reach & Frequency contract. |
| `estimateTiktokAdsReachFrequency` | `GET /api/uploadposts/ads/tiktok/reach-frequency/estimate` | Estimate TikTok Reach & Frequency inventory. |
| `cancelTiktokAdsReachFrequencyOrders` | `POST /api/uploadposts/ads/tiktok/reach-frequency/orders/cancel` | Cancel TikTok Reach & Frequency orders. |
| `getTiktokAdsReachFrequencyTimezones` | `GET /api/uploadposts/ads/tiktok/reach-frequency/timezones` | TikTok Reach & Frequency delivery time zones. |
| `getTiktokAdsAdBenchmarks` | `GET /api/uploadposts/ads/tiktok/reports/ad-benchmarks` | TikTok Ads benchmarks of your ads. |
| `getTiktokAdsBidProtection` | `GET /api/uploadposts/ads/tiktok/reports/bid-protection` | TikTok Ads bid protection statuses. |
| `getTiktokAdsBidProtectionHistory` | `GET /api/uploadposts/ads/tiktok/reports/bid-protection/history` | TikTok Ads bid protection history. |
| `getTiktokAdsCreativeReport` | `GET /api/uploadposts/ads/tiktok/reports/creative` | TikTok Ads creative report. |
| `getTiktokAdsCreativeFatigue` | `GET /api/uploadposts/ads/tiktok/reports/creative-fatigue` | TikTok Ads creative fatigue detection. |
| `getTiktokAdsGmvMaxReport` | `GET /api/uploadposts/ads/tiktok/reports/gmv-max` | TikTok Ads GMV Max campaign report. |
| `getTiktokAdsSmartPlusReport` | `GET /api/uploadposts/ads/tiktok/reports/smart-plus` | TikTok Ads Upgraded Smart+ creative overview report. |
| `getTiktokAdsSmartPlusBreakdown` | `GET /api/uploadposts/ads/tiktok/reports/smart-plus/breakdown` | TikTok Ads Upgraded Smart+ creative breakdown report. |
| `createTiktokAdsReportTask` | `POST /api/uploadposts/ads/tiktok/reports/tasks` | Create an asynchronous TikTok Ads report task. |
| `getTiktokAdsReportTask` | `GET /api/uploadposts/ads/tiktok/reports/tasks/{task_id}` | Status of a TikTok Ads report task. |
| `cancelTiktokAdsReportTask` | `POST /api/uploadposts/ads/tiktok/reports/tasks/{task_id}/cancel` | Cancel a TikTok Ads report task. |
| `downloadTiktokAdsReportTask` | `GET /api/uploadposts/ads/tiktok/reports/tasks/{task_id}/download` | Download a TikTok Ads report task. |
| `getTiktokAdsVideoPerformance` | `GET /api/uploadposts/ads/tiktok/reports/video-performance` | TikTok Ads in-second video performance. |
| `getTiktokAdsReviews` | `GET /api/uploadposts/ads/tiktok/reviews` | TikTok Ads review info (why an ad was rejected). |
| `appealTiktokAdsReview` | `POST /api/uploadposts/ads/tiktok/reviews/appeal` | Appeal a TikTok Ads review rejection. |
| `getTiktokAdsSearchKeywordIdeas` | `GET /api/uploadposts/ads/tiktok/search-keywords/ideas` | TikTok Search Ads keyword ideas. |
| `recommendTiktokAdsSearchKeywords` | `GET /api/uploadposts/ads/tiktok/search-keywords/recommendations` | Recommended TikTok Search Ads keywords. |
| `listTiktokAdsSeries` | `GET /api/uploadposts/ads/tiktok/series` | TikTok series of an identity. |
| `listTiktokAdsSmartCreative` | `GET /api/uploadposts/ads/tiktok/smart-creative` | Get Smart Creative materials. |
| `createTiktokAdsSmartCreative` | `POST /api/uploadposts/ads/tiktok/smart-creative` | Create Smart Creative ads. |
| `updateTiktokAdsSmartCreative` | `PATCH /api/uploadposts/ads/tiktok/smart-creative` | Update Smart Creative materials. |
| `updateTiktokAdsSmartCreativeMaterialStatus` | `POST /api/uploadposts/ads/tiktok/smart-creative/materials/status` | Enable or disable a Smart Creative material. |
| `listTiktokAdsSmartPlusAdgroups` | `GET /api/uploadposts/ads/tiktok/smart-plus/adgroups` | List Upgraded Smart+ ad groups. |
| `createTiktokAdsSmartPlusAdgroup` | `POST /api/uploadposts/ads/tiktok/smart-plus/adgroups` | Create an Upgraded Smart+ ad group. |
| `updateTiktokAdsSmartPlusAdgroupBudgets` | `POST /api/uploadposts/ads/tiktok/smart-plus/adgroups/budgets` | Update the budgets of Upgraded Smart+ ad groups. |
| `updateTiktokAdsSmartPlusAdgroup` | `PATCH /api/uploadposts/ads/tiktok/smart-plus/adgroups/{adgroup_id}` | Update an Upgraded Smart+ ad group. |
| `deleteTiktokAdsSmartPlusAdgroup` | `POST /api/uploadposts/ads/tiktok/smart-plus/adgroups/{adgroup_id}/delete` | Delete an Upgraded Smart+ ad group. |
| `pauseTiktokAdsSmartPlusAdgroup` | `POST /api/uploadposts/ads/tiktok/smart-plus/adgroups/{adgroup_id}/pause` | Pause an Upgraded Smart+ ad group. |
| `resumeTiktokAdsSmartPlusAdgroup` | `POST /api/uploadposts/ads/tiktok/smart-plus/adgroups/{adgroup_id}/resume` | Resume an Upgraded Smart+ ad group. |
| `listTiktokAdsSmartPlusAds` | `GET /api/uploadposts/ads/tiktok/smart-plus/ads` | List Upgraded Smart+ ads. |
| `createTiktokAdsSmartPlusAd` | `POST /api/uploadposts/ads/tiktok/smart-plus/ads` | Create an Upgraded Smart+ ad. |
| `previewTiktokAdsSmartPlusAd` | `POST /api/uploadposts/ads/tiktok/smart-plus/ads/preview` | Preview an Upgraded Smart+ ad. |
| `updateTiktokAdsSmartPlusAd` | `PATCH /api/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}` | Update an Upgraded Smart+ ad. |
| `listTiktokAdsSmartPlusAdCreatives` | `GET /api/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}/creatives` | List the creatives of an Upgraded Smart+ ad. |
| `updateTiktokAdsSmartPlusAdCreativesStatus` | `POST /api/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}/creatives/status` | Enable or disable creatives of an Upgraded Smart+ ad. |
| `deleteTiktokAdsSmartPlusAd` | `POST /api/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}/delete` | Delete an Upgraded Smart+ ad. |
| `pauseTiktokAdsSmartPlusAd` | `POST /api/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}/pause` | Pause an Upgraded Smart+ ad. |
| `resumeTiktokAdsSmartPlusAd` | `POST /api/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}/resume` | Resume an Upgraded Smart+ ad. |
| `listTiktokAdsSmartPlusCampaigns` | `GET /api/uploadposts/ads/tiktok/smart-plus/campaigns` | List Upgraded Smart+ campaigns. |
| `createTiktokAdsSmartPlusCampaign` | `POST /api/uploadposts/ads/tiktok/smart-plus/campaigns` | Create an Upgraded Smart+ campaign. |
| `updateTiktokAdsSmartPlusCampaign` | `PATCH /api/uploadposts/ads/tiktok/smart-plus/campaigns/{campaign_id}` | Update an Upgraded Smart+ campaign. |
| `copyTiktokAdsSmartPlusCampaign` | `POST /api/uploadposts/ads/tiktok/smart-plus/campaigns/{campaign_id}/copy` | Copy an Upgraded Smart+ campaign (asynchronous). |
| `deleteTiktokAdsSmartPlusCampaign` | `POST /api/uploadposts/ads/tiktok/smart-plus/campaigns/{campaign_id}/delete` | Delete an Upgraded Smart+ campaign. |
| `pauseTiktokAdsSmartPlusCampaign` | `POST /api/uploadposts/ads/tiktok/smart-plus/campaigns/{campaign_id}/pause` | Pause an Upgraded Smart+ campaign. |
| `resumeTiktokAdsSmartPlusCampaign` | `POST /api/uploadposts/ads/tiktok/smart-plus/campaigns/{campaign_id}/resume` | Resume an Upgraded Smart+ campaign. |
| `getTiktokAdsSmartPlusCopyTask` | `GET /api/uploadposts/ads/tiktok/smart-plus/copy-tasks/{task_id}` | Get an Upgraded Smart+ campaign copy task. |
| `getTiktokAdsSmartPlusQuota` | `GET /api/uploadposts/ads/tiktok/smart-plus/quota` | Get the Upgraded Smart+ campaign quota. |
| `listTiktokAdsSmartPlusRecommendedCreatives` | `GET /api/uploadposts/ads/tiktok/smart-plus/recommended-creatives` | Recommended creatives for an Upgraded Smart+ ad group. |
| `listTiktokAdsSmartPlusValueRuleSets` | `GET /api/uploadposts/ads/tiktok/smart-plus/value-rules` | List value rule sets. |
| `saveTiktokAdsSmartPlusValueRuleSet` | `POST /api/uploadposts/ads/tiktok/smart-plus/value-rules` | Create, update or delete a value rule set. |
| `unbindTiktokAdsSparkPost` | `POST /api/uploadposts/ads/tiktok/spark/posts/unbind` | Unbind a TikTok Spark Ads post. |
| `createTiktokAdsSplitTest` | `POST /api/uploadposts/ads/tiktok/split-tests` | Create a TikTok split test. |
| `updateTiktokAdsSplitTest` | `PATCH /api/uploadposts/ads/tiktok/split-tests/{split_test_id}` | Update the schedule of a TikTok split test. |
| `endTiktokAdsSplitTest` | `POST /api/uploadposts/ads/tiktok/split-tests/{split_test_id}/end` | End a TikTok split test. |
| `promoteTiktokAdsSplitTest` | `POST /api/uploadposts/ads/tiktok/split-tests/{split_test_id}/promote` | Promote the winner of a TikTok split test. |
| `getTiktokAdsSplitTestResults` | `GET /api/uploadposts/ads/tiktok/split-tests/{split_test_id}/results` | Results of a TikTok split test. |
| `getTiktokAdsUrlValidation` | `GET /api/uploadposts/ads/tiktok/url-validation` | Validate a URL. |
| `getTiktokAdsVboStatus` | `GET /api/uploadposts/ads/tiktok/vbo-status` | Value-Based Optimization eligibility. |
| `applyTiktokAdsAudience` | `POST /api/uploadposts/ads/tiktok/audiences/apply` | Apply a TikTok audience to ad groups. |
| `getTiktokAdsAudienceApplyLog` | `GET /api/uploadposts/ads/tiktok/audiences/apply-log` | Get the application log of TikTok audiences. |
| `getTiktokAdsAudienceInsights` | `POST /api/uploadposts/ads/tiktok/audiences/insights` | Get TikTok audience insights. |
| `getTiktokAdsAudienceOverlap` | `GET /api/uploadposts/ads/tiktok/audiences/overlap` | Get the overlap of TikTok audiences. |
| `createTiktokAdsRuleAudience` | `POST /api/uploadposts/ads/tiktok/audiences/rule` | Create a TikTok audience by rule. |
| `segmentTiktokAdsAudience` | `POST /api/uploadposts/ads/tiktok/audiences/segments` | Create or delete a TikTok audience segment. |
| `mapTiktokAdsAudienceSegments` | `POST /api/uploadposts/ads/tiktok/audiences/segments/mappings` | Add or remove TikTok audience segment mappings. |
| `getTiktokAdsAudience` | `GET /api/uploadposts/ads/tiktok/audiences/{custom_audience_id}` | Get a TikTok audience. |
| `updateTiktokAdsAudience` | `PATCH /api/uploadposts/ads/tiktok/audiences/{custom_audience_id}` | Update a TikTok audience. |
| `refreshTiktokAdsLookalikeAudience` | `POST /api/uploadposts/ads/tiktok/audiences/{custom_audience_id}/refresh` | Refresh a TikTok lookalike audience. |
| `shareTiktokAdsAudience` | `POST /api/uploadposts/ads/tiktok/audiences/{custom_audience_id}/share` | Share a TikTok audience. |
| `getTiktokAdsAudienceShareLog` | `GET /api/uploadposts/ads/tiktok/audiences/{custom_audience_id}/share-log` | Get the sharing log of a TikTok audience. |
| `cancelTiktokAdsAudienceSharing` | `POST /api/uploadposts/ads/tiktok/audiences/{custom_audience_id}/share/cancel` | Stop sharing a TikTok audience. |
| `suggestTiktokAdsBid` | `POST /api/uploadposts/ads/tiktok/bids/suggestion` | Get a suggested TikTok bid. |
| `listTiktokAdsCatalogs` | `GET /api/uploadposts/ads/tiktok/catalogs` | List TikTok catalogs. |
| `createTiktokAdsCatalog` | `POST /api/uploadposts/ads/tiktok/catalogs` | Create a TikTok catalog. |
| `getTiktokAdsCatalogAvailableRegions` | `GET /api/uploadposts/ads/tiktok/catalogs/available-regions` | Regions available for TikTok catalogs. |
| `getTiktokAdsCatalogLocationsCurrencies` | `GET /api/uploadposts/ads/tiktok/catalogs/locations-currencies` | Locations and currencies of TikTok catalogs. |
| `getTiktokAdsCatalog` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}` | Get a TikTok catalog. |
| `updateTiktokAdsCatalog` | `PATCH /api/uploadposts/ads/tiktok/catalogs/{catalog_id}` | Rename a TikTok catalog. |
| `deleteTiktokAdsCatalog` | `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/delete` | Delete a TikTok catalog. |
| `getTiktokAdsCatalogDiagnostics` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/diagnostics` | Product diagnostics of a TikTok catalog. |
| `createTiktokAdsCatalogDiagnosticTask` | `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/diagnostics/tasks` | Create a TikTok catalog diagnostics download task. |
| `getTiktokAdsCatalogDiagnosticTask` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/diagnostics/tasks/{task_id}` | Status of a TikTok catalog diagnostics task. |
| `listTiktokAdsCatalogEventSources` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/event-sources` | Event sources bound to a TikTok catalog. |
| `bindTiktokAdsCatalogEventSource` | `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/event-sources/bind` | Bind an event source to a TikTok catalog. |
| `getTiktokAdsCatalogEventSourceIssues` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/event-sources/issues` | Event source issues of a TikTok catalog. |
| `getTiktokAdsCatalogEventSourceMetrics` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/event-sources/metrics` | Event trends and match rate of a TikTok catalog. |
| `unbindTiktokAdsCatalogEventSource` | `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/event-sources/unbind` | Unbind an event source from a TikTok catalog. |
| `listTiktokAdsCatalogFeeds` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds` | List the feeds of a TikTok catalog. |
| `createTiktokAdsCatalogFeed` | `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds` | Create a TikTok catalog feed. |
| `getTiktokAdsCatalogFeed` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds/{feed_id}` | Get a TikTok catalog feed. |
| `updateTiktokAdsCatalogFeed` | `PATCH /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds/{feed_id}` | Update a TikTok catalog feed. |
| `deleteTiktokAdsCatalogFeed` | `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds/{feed_id}/delete` | Delete a TikTok catalog feed. |
| `getTiktokAdsCatalogFeedLog` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds/{feed_id}/log` | Log of a TikTok catalog feed. |
| `switchTiktokAdsCatalogFeedSchedule` | `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds/{feed_id}/schedule` | Turn the schedule of a TikTok catalog feed on or off. |
| `getTiktokAdsCatalogTrendingCategories` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/insights/categories` | Trending TikTok catalog product categories. |
| `getTiktokAdsCatalogInsightFilters` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/insights/filters` | Filters for TikTok catalog product insights. |
| `getTiktokAdsCatalogTrendingProducts` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/insights/products` | Trending TikTok catalog products. |
| `getTiktokAdsCatalogLexicon` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/lexicon` | Lexicon of a TikTok catalog. |
| `migrateTiktokAdsCatalog` | `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/migrate` | Migrate a TikTok catalog to a Business Center. |
| `getTiktokAdsCatalogOverview` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/overview` | Overview of a TikTok catalog. |
| `listTiktokAdsCatalogProducts` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/products` | List the products of a TikTok catalog. |
| `uploadTiktokAdsCatalogProducts` | `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/products` | Upload products to a TikTok catalog. |
| `updateTiktokAdsCatalogProducts` | `PATCH /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/products` | Update products of a TikTok catalog. |
| `deleteTiktokAdsCatalogProducts` | `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/products/delete` | Remove products from a TikTok catalog. |
| `getTiktokAdsCatalogProductLog` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/products/log` | Product handling log of a TikTok catalog. |
| `listTiktokAdsCatalogSets` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/sets` | List the product sets of a TikTok catalog. |
| `createTiktokAdsCatalogSet` | `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/sets` | Create a TikTok product set. |
| `deleteTiktokAdsCatalogSets` | `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/sets/delete` | Delete TikTok product sets. |
| `updateTiktokAdsCatalogSet` | `PATCH /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/sets/{set_id}` | Update a TikTok product set. |
| `listTiktokAdsCatalogSetProducts` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/sets/{set_id}/products` | Products in a TikTok product set. |
| `listTiktokAdsCatalogVideoPackages` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/video-packages` | Video packages of a TikTok catalog. |
| `listTiktokAdsCatalogVideos` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/videos` | List the videos of a TikTok catalog. |
| `uploadTiktokAdsCatalogVideos` | `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/videos` | Upload videos to a TikTok catalog. |
| `deleteTiktokAdsCatalogVideos` | `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/videos/delete` | Delete videos of a TikTok catalog. |
| `getTiktokAdsCatalogVideoLog` | `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/videos/log` | Video handling log of a TikTok catalog. |
| `listTiktokAdsCtaRecommendations` | `GET /api/uploadposts/ads/tiktok/creatives/cta-recommendations` | Recommended CTAs. |
| `deleteTiktokAdsCreatives` | `POST /api/uploadposts/ads/tiktok/creatives/delete` | Delete creative assets. |
| `listTiktokAdsHtmlFiles` | `GET /api/uploadposts/ads/tiktok/creatives/html` | Statuses of HTML end card files. |
| `uploadTiktokAdsHtmlFile` | `POST /api/uploadposts/ads/tiktok/creatives/html` | Upload an HTML end card. |
| `editTiktokAdsImage` | `POST /api/uploadposts/ads/tiktok/creatives/images/edit` | Resize an image. |
| `renameTiktokAdsImage` | `PATCH /api/uploadposts/ads/tiktok/creatives/images/{image_id}` | Rename a library image. |
| `listTiktokAdsMusic` | `GET /api/uploadposts/ads/tiktok/creatives/music` | List or search music. |
| `uploadTiktokAdsMusic` | `POST /api/uploadposts/ads/tiktok/creatives/music` | Upload music. |
| `listTiktokAdsPlayables` | `GET /api/uploadposts/ads/tiktok/creatives/playables` | List playable ads. |
| `uploadTiktokAdsPlayable` | `POST /api/uploadposts/ads/tiktok/creatives/playables` | Upload a playable. |
| `deleteTiktokAdsPlayable` | `POST /api/uploadposts/ads/tiktok/creatives/playables/delete` | Delete a playable. |
| `saveTiktokAdsPlayable` | `POST /api/uploadposts/ads/tiktok/creatives/playables/{playable_id}/save` | Save a playable. |
| `getTiktokAdsPlayableValidation` | `GET /api/uploadposts/ads/tiktok/creatives/playables/{playable_id}/validation` | Validation status of a playable. |
| `listTiktokAdsPortfolios` | `GET /api/uploadposts/ads/tiktok/creatives/portfolios` | List portfolios and end cards. |
| `createTiktokAdsPortfolio` | `POST /api/uploadposts/ads/tiktok/creatives/portfolios` | Create a portfolio or end card. |
| `deleteTiktokAdsPortfolios` | `POST /api/uploadposts/ads/tiktok/creatives/portfolios/delete` | Delete portfolios or end cards. |
| `getTiktokAdsPortfolio` | `GET /api/uploadposts/ads/tiktok/creatives/portfolios/{creative_portfolio_id}` | Get a portfolio or end card. |
| `createTiktokAdsPreReviewTask` | `POST /api/uploadposts/ads/tiktok/creatives/pre-review` | Create a creative pre-review task. |
| `getTiktokAdsPreReviewTask` | `GET /api/uploadposts/ads/tiktok/creatives/pre-review/{task_id}` | Creative pre-review result. |
| `previewTiktokAdsCreative` | `POST /api/uploadposts/ads/tiktok/creatives/preview` | Preview an ad or creative. |
| `shareTiktokAdsCreatives` | `POST /api/uploadposts/ads/tiktok/creatives/share` | Share creative assets. |
| `createTiktokAdsSmartFixTasks` | `POST /api/uploadposts/ads/tiktok/creatives/smart-fix` | Create Smart Fix tasks. |
| `getTiktokAdsSmartFixTask` | `GET /api/uploadposts/ads/tiktok/creatives/smart-fix/{task_id}` | Smart Fix task result. |
| `generateTiktokAdsSmartText` | `POST /api/uploadposts/ads/tiktok/creatives/smart-text` | Smart Text recommendations. |
| `sendTiktokAdsSmartTextFeedback` | `POST /api/uploadposts/ads/tiktok/creatives/smart-text/feedback` | Smart Text feedback. |
| `renameTiktokAdsVideo` | `PATCH /api/uploadposts/ads/tiktok/creatives/videos/{video_id}` | Rename a library video. |
| `listTiktokAdsVideoThumbnails` | `GET /api/uploadposts/ads/tiktok/creatives/videos/{video_id}/thumbnails` | Suggested thumbnails of a video. |
| `listTiktokAdsTrendingHashtags` | `GET /api/uploadposts/ads/tiktok/discovery/hashtags` | Popular hashtags. |
| `listTiktokAdsHashtagVideos` | `GET /api/uploadposts/ads/tiktok/discovery/hashtags/videos` | Trending videos of hashtags. |
| `getTiktokAdsHashtag` | `GET /api/uploadposts/ads/tiktok/discovery/hashtags/{hashtag_id}` | Details of a popular hashtag. |
| `uploadTiktokAdsFile` | `POST /api/uploadposts/ads/tiktok/files` | Upload a file. |
| `finishTiktokAdsChunkedUpload` | `POST /api/uploadposts/ads/tiktok/files/chunked/finish` | Finish a chunked upload. |
| `startTiktokAdsChunkedUpload` | `POST /api/uploadposts/ads/tiktok/files/chunked/start` | Start a chunked upload. |
| `transferTiktokAdsFileChunk` | `POST /api/uploadposts/ads/tiktok/files/chunked/transfer` | Send a file chunk. |
| `checkTiktokAdsFileNames` | `GET /api/uploadposts/ads/tiktok/files/name-check` | Check file names. |
| `listTiktokAdsGmvMaxCampaigns` | `GET /api/uploadposts/ads/tiktok/gmv-max/campaigns` | List TikTok GMV Max campaigns. |
| `createTiktokAdsGmvMaxCampaign` | `POST /api/uploadposts/ads/tiktok/gmv-max/campaigns` | Create a TikTok GMV Max campaign. |
| `getTiktokAdsGmvMaxCampaign` | `GET /api/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}` | Get a TikTok GMV Max campaign. |
| `updateTiktokAdsGmvMaxCampaign` | `PATCH /api/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}` | Update a TikTok GMV Max campaign. |
| `updateTiktokAdsGmvMaxCreatives` | `POST /api/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/creatives` | Remove or add back creatives of a TikTok GMV Max campaign. |
| `deleteTiktokAdsGmvMaxCampaign` | `POST /api/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/delete` | Delete a TikTok GMV Max campaign. |
| `pauseTiktokAdsGmvMaxCampaign` | `POST /api/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/pause` | Pause a TikTok GMV Max campaign. |
| `resumeTiktokAdsGmvMaxCampaign` | `POST /api/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/resume` | Resume a TikTok GMV Max campaign. |
| `listTiktokAdsGmvMaxSessions` | `GET /api/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/sessions` | List the sessions of a TikTok GMV Max campaign. |
| `createTiktokAdsGmvMaxSession` | `POST /api/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/sessions` | Create a TikTok GMV Max session. |
| `createTiktokAdsGmvMaxCustomPosts` | `POST /api/uploadposts/ads/tiktok/gmv-max/custom-posts` | Create shop-level customized TikTok posts. |
| `getTiktokAdsGmvMaxPostAnchors` | `POST /api/uploadposts/ads/tiktok/gmv-max/custom-posts/anchors` | Get product links of customized TikTok posts. |
| `deleteTiktokAdsGmvMaxCustomPosts` | `POST /api/uploadposts/ads/tiktok/gmv-max/custom-posts/delete` | Delete customized TikTok posts. |
| `listTiktokAdsGmvMaxCustomPosts` | `POST /api/uploadposts/ads/tiktok/gmv-max/custom-posts/list` | List customized TikTok posts. |
| `getTiktokAdsGmvMaxExclusiveAuthorization` | `GET /api/uploadposts/ads/tiktok/gmv-max/exclusive-authorization` | Get the TikTok Shop exclusive authorization of the ad account. |
| `grantTiktokAdsGmvMaxExclusiveAuthorization` | `POST /api/uploadposts/ads/tiktok/gmv-max/exclusive-authorization` | Grant the ad account exclusive GMV Max authorization for a TikTok Shop. |
| `listTiktokAdsGmvMaxIdentities` | `GET /api/uploadposts/ads/tiktok/gmv-max/identities` | List identities for TikTok GMV Max. |
| `listTiktokAdsGmvMaxOccupancy` | `GET /api/uploadposts/ads/tiktok/gmv-max/occupancy` | Check TikTok Shopping Ads using identities or products. |
| `getTiktokAdsGmvMaxRecommendation` | `GET /api/uploadposts/ads/tiktok/gmv-max/recommendation` | Get the recommended TikTok GMV Max ROI target and budget. |
| `deleteTiktokAdsGmvMaxSession` | `POST /api/uploadposts/ads/tiktok/gmv-max/sessions/delete` | Delete a TikTok GMV Max session. |
| `getTiktokAdsGmvMaxSession` | `GET /api/uploadposts/ads/tiktok/gmv-max/sessions/{session_id}` | Get a TikTok GMV Max session. |
| `updateTiktokAdsGmvMaxSession` | `PATCH /api/uploadposts/ads/tiktok/gmv-max/sessions/{session_id}` | Update a TikTok GMV Max session. |
| `listTiktokAdsGmvMaxStores` | `GET /api/uploadposts/ads/tiktok/gmv-max/stores` | List TikTok Shops for GMV Max. |
| `checkTiktokAdsGmvMaxStore` | `GET /api/uploadposts/ads/tiktok/gmv-max/stores/availability` | Check a TikTok Shop for Product GMV Max. |
| `listTiktokAdsGmvMaxVideos` | `GET /api/uploadposts/ads/tiktok/gmv-max/videos` | List posts for a TikTok Product GMV Max campaign. |
| `listTiktokAdsInstantPages` | `GET /api/uploadposts/ads/tiktok/instant-pages` | List Instant Pages. |
| `getTiktokAdsOpenUrl` | `GET /api/uploadposts/ads/tiktok/open-url` | Get a TikTok in-app link. |
| `listTiktokAdsPhoneRegionCodes` | `GET /api/uploadposts/ads/tiktok/phone-region-codes` | List TikTok phone region codes. |
| `listTiktokAdsSavedAudiences` | `GET /api/uploadposts/ads/tiktok/saved-audiences` | List TikTok Saved Audiences. |
| `createTiktokAdsSavedAudience` | `POST /api/uploadposts/ads/tiktok/saved-audiences` | Create a TikTok Saved Audience. |
| `deleteTiktokAdsSavedAudiences` | `POST /api/uploadposts/ads/tiktok/saved-audiences/delete` | Delete TikTok Saved Audiences. |
| `listTiktokAdsShowcaseIdentities` | `GET /api/uploadposts/ads/tiktok/showcase/identities` | List identities with a TikTok Showcase. |
| `listTiktokAdsShowcaseProducts` | `GET /api/uploadposts/ads/tiktok/showcase/products` | List the products of a TikTok Showcase. |
| `listTiktokAdsShowcaseRegions` | `GET /api/uploadposts/ads/tiktok/showcase/regions` | List the regions of a TikTok Showcase. |
| `listTiktokAdsStores` | `GET /api/uploadposts/ads/tiktok/stores` | List TikTok Shops of the ad account. |
| `listTiktokAdsStoreProducts` | `GET /api/uploadposts/ads/tiktok/stores/{store_id}/products` | List the products of a TikTok Shop. |
| `listTiktokAdsActionCategories` | `GET /api/uploadposts/ads/tiktok/targeting/actions` | List TikTok action categories. |
| `listTiktokAdsCarriers` | `GET /api/uploadposts/ads/tiktok/targeting/carriers` | List TikTok targetable carriers. |
| `listTiktokAdsContentExclusions` | `GET /api/uploadposts/ads/tiktok/targeting/content-exclusions` | List TikTok content exclusion categories. |
| `getTiktokAdsContentExclusions` | `GET /api/uploadposts/ads/tiktok/targeting/content-exclusions/info` | Get TikTok content exclusion categories by id. |
| `listTiktokAdsContextualTags` | `GET /api/uploadposts/ads/tiktok/targeting/contextual-tags` | List TikTok contextual tags. |
| `getTiktokAdsContextualTags` | `GET /api/uploadposts/ads/tiktok/targeting/contextual-tags/info` | Get TikTok contextual tags by id. |
| `listTiktokAdsDeviceModels` | `GET /api/uploadposts/ads/tiktok/targeting/device-models` | List TikTok targetable device models. |
| `listTiktokAdsTargetingHashtags` | `GET /api/uploadposts/ads/tiktok/targeting/hashtags` | Search or get TikTok targeting hashtags. |
| `listTiktokAdsInterestKeywords` | `GET /api/uploadposts/ads/tiktok/targeting/interest-keywords` | Search or get TikTok additional interest categories. |
| `listTiktokAdsIsps` | `GET /api/uploadposts/ads/tiktok/targeting/isps` | List TikTok targetable internet service providers. |
| `listTiktokAdsTargetingLanguages` | `GET /api/uploadposts/ads/tiktok/targeting/languages` | List TikTok targeting languages. |
| `getTiktokAdsLocationTargetingInfo` | `POST /api/uploadposts/ads/tiktok/targeting/locations/info` | Get TikTok location targeting tags by id. |
| `searchTiktokAdsLocationTargeting` | `POST /api/uploadposts/ads/tiktok/targeting/locations/search` | Search TikTok location targeting tags. |
| `listTiktokAdsOsVersions` | `GET /api/uploadposts/ads/tiktok/targeting/os-versions` | List TikTok targetable OS versions. |
| `recommendTiktokAdsTargetingCategories` | `POST /api/uploadposts/ads/tiktok/targeting/recommendations` | Get recommended TikTok targeting categories. |
| `listTiktokAdsTargetingRegions` | `GET /api/uploadposts/ads/tiktok/targeting/regions` | List TikTok targetable regions. |
| `searchTiktokAdsTargeting` | `GET /api/uploadposts/ads/tiktok/targeting/search` | Search TikTok interest and behavior targeting. |
| `listTiktokAdsTimezones` | `GET /api/uploadposts/ads/tiktok/timezones` | List TikTok time zones. |
| `getTiktokAdsAccountBalance` | `GET /api/uploadposts/ads/tiktok/account/balance` | Balance and budget of the TikTok ad account. |
| `listTiktokAdsAccountTransactions` | `GET /api/uploadposts/ads/tiktok/account/transactions` | Transactions of the TikTok ad account. |
| `listTiktokAdsAdNetworkAudiencePackages` | `GET /api/uploadposts/ads/tiktok/ad-network/audience-packages` | TikTok Ad Network audience packages. |
| `getTiktokAdsAdNetworkBlockList` | `GET /api/uploadposts/ads/tiktok/ad-network/block-list` | TikTok Ad Network block list. |
| `updateTiktokAdsAdNetworkBlockList` | `PATCH /api/uploadposts/ads/tiktok/ad-network/block-list` | Update the TikTok Ad Network block list. |
| `getTiktokAdsAssetBindingQuota` | `GET /api/uploadposts/ads/tiktok/assets/binding-quota` | Get the TikTok binding quota of an asset. |
| `listTiktokAdsBusinessCenters` | `GET /api/uploadposts/ads/tiktok/business-centers` | Business Centers of the connection. |
| `createTiktokAdsBusinessCenterAccessRequest` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/access-requests` | Request access to TikTok ad accounts from a Business Center. |
| `getTiktokAdsBusinessCenterActivityLog` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/activity-log` | Business Center activity log. |
| `getTiktokAdsBusinessCenterAdvertiserAttributes` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/advertiser-attributes` | Currencies and registration areas for ad accounts. |
| `createTiktokAdsBusinessCenterAdvertiser` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/advertisers` | Create a TikTok ad account in a Business Center. |
| `disableTiktokAdsBusinessCenterAdvertiser` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/advertisers/{target_advertiser_id}/disable` | Disable a TikTok ad account of a Business Center. |
| `listTiktokAdsBusinessCenterAssetGroups` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/asset-groups` | List TikTok asset groups. |
| `createTiktokAdsBusinessCenterAssetGroup` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/asset-groups` | Create a TikTok asset group. |
| `deleteTiktokAdsBusinessCenterAssetGroups` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/asset-groups/delete` | Delete TikTok asset groups. |
| `getTiktokAdsBusinessCenterAssetGroup` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/asset-groups/{asset_group_id}` | Get a TikTok asset group. |
| `updateTiktokAdsBusinessCenterAssetGroup` | `PATCH /api/uploadposts/ads/tiktok/business-centers/{bc_id}/asset-groups/{asset_group_id}` | Update a TikTok asset group. |
| `listTiktokAdsBusinessCenterAssets` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/assets` | List TikTok Business Center assets. |
| `listTiktokAdsBusinessCenterAdminAssets` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/admin` | List TikTok Business Center assets as admin. |
| `assignTiktokAdsBusinessCenterAsset` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/assign` | Assign a TikTok Business Center asset to a member. |
| `deleteTiktokAdsBusinessCenterAssets` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/delete` | Delete TikTok assets from a Business Center. |
| `listTiktokAdsBusinessCenterAssetMembers` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/members` | List the members of a TikTok Business Center asset. |
| `listTiktokAdsBusinessCenterAssetPartners` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/partners` | List the partners of a TikTok Business Center asset. |
| `unassignTiktokAdsBusinessCenterAsset` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/unassign` | Unassign a TikTok Business Center asset from a member. |
| `getTiktokAdsBusinessCenterBalance` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/balance` | Business Center balance. |
| `listTiktokAdsBusinessCenterBillingGroups` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/billing-groups` | List TikTok billing groups. |
| `createTiktokAdsBusinessCenterBillingGroup` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/billing-groups` | Create a TikTok billing group. |
| `updateTiktokAdsBusinessCenterBillingGroup` | `PATCH /api/uploadposts/ads/tiktok/business-centers/{bc_id}/billing-groups/{billing_group_id}` | Update a TikTok billing group. |
| `listTiktokAdsBusinessCenterBillingGroupAdvertisers` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/billing-groups/{billing_group_id}/advertisers` | List the ad accounts of a TikTok billing group. |
| `listTiktokAdsAdAccountBudgetChanges` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/budget-changes` | Budget change history of the ad account. |
| `uploadTiktokAdsBusinessCenterCertificate` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/certificates` | Upload a TikTok business certificate. |
| `listTiktokAdsBusinessCenterCosts` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/costs` | Business Center costs. |
| `listTiktokAdsBusinessCenterIndustries` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/industries` | List TikTok industries for new ad accounts. |
| `listTiktokAdsBusinessCenterInvoiceTasks` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/invoice-tasks` | Invoice download tasks. |
| `createTiktokAdsBusinessCenterInvoiceTask` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/invoice-tasks` | Create an invoice download task. |
| `getTiktokAdsBusinessCenterInvoiceTask` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/invoice-tasks/{task_id}` | Invoice download task. |
| `listTiktokAdsBusinessCenterInvoices` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/invoices` | Business Center invoices. |
| `getTiktokAdsBusinessCenterUnpaidAmount` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/invoices/unpaid` | Unpaid amount of a Business Center. |
| `downloadTiktokAdsBusinessCenterInvoice` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/invoices/{invoice_id}/download` | Download a Business Center invoice. |
| `listTiktokAdsBusinessCenterMembers` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/members` | List TikTok Business Center members. |
| `updateTiktokAdsBusinessCenterMember` | `PATCH /api/uploadposts/ads/tiktok/business-centers/{bc_id}/members` | Update a TikTok Business Center member. |
| `deleteTiktokAdsBusinessCenterMember` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/members/delete` | Delete a TikTok Business Center member. |
| `inviteTiktokAdsBusinessCenterMembers` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/members/invite` | Invite members to a TikTok Business Center. |
| `createTiktokAdsBusinessCenterOrganizationAccount` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/organization-accounts` | Create a TikTok Organization Account. |
| `listTiktokAdsBusinessCenterPartners` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/partners` | List TikTok Business Center partners. |
| `addTiktokAdsBusinessCenterPartner` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/partners` | Add a TikTok Business Center partner. |
| `deleteTiktokAdsBusinessCenterPartnerAssets` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/partners/assets/delete` | Stop sharing TikTok assets with a partner. |
| `deleteTiktokAdsBusinessCenterPartner` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/partners/delete` | Delete a TikTok Business Center partner. |
| `listTiktokAdsBusinessCenterPartnerAssets` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/partners/{partner_id}/assets` | List the assets of a TikTok partner. |
| `listTiktokAdsBusinessCenterPixelLinks` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/pixels/links` | List ad accounts linked to a TikTok pixel. |
| `updateTiktokAdsBusinessCenterPixelLinks` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/pixels/links` | Link or unlink a TikTok pixel and ad accounts. |
| `transferTiktokAdsBusinessCenterPixel` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/pixels/transfer` | Transfer a TikTok pixel to a Business Center. |
| `listTiktokAdsBusinessCenterQualifications` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/qualifications` | List TikTok qualifications of a Business Center. |
| `listTiktokAdsBusinessCenterTiktokAccountAdvertisers` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/advertisers` | List ad accounts linked to a TikTok account. |
| `assignTiktokAdsBusinessCenterTiktokAccountAdvertiser` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/advertisers/assign` | Link a TikTok account to an ad account. |
| `unassignTiktokAdsBusinessCenterTiktokAccountAdvertiser` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/advertisers/unassign` | Unlink a TikTok account from an ad account. |
| `getTiktokAdsBusinessCenterTiktokAccountAuthorizationUrl` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/authorization-url` | Get a TikTok account ad delivery authorization URL. |
| `linkTiktokAdsBusinessCenterTiktokAccount` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/link` | Request to link a TikTok account to a Business Center. |
| `unlinkTiktokAdsBusinessCenterTiktokAccount` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/unlink` | Unlink a TikTok account from a Business Center. |
| `listTiktokAdsBusinessCenterTransactions` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/transactions` | Business Center transactions. |
| `transferTiktokAdsBusinessCenterFunds` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/transfer` | Business Center payment. |
| `checkTiktokAdsBusinessCenterUnionpay` | `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/unionpay/check` | Check TikTok UnionPay verification requirement. |
| `submitTiktokAdsBusinessCenterUnionpay` | `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/unionpay/submit` | Submit TikTok UnionPay verification. |
| `getTiktokAdsTerms` | `GET /api/uploadposts/ads/tiktok/terms` | TikTok Terms text. |
| `signTiktokAdsTerms` | `POST /api/uploadposts/ads/tiktok/terms/sign` | Sign TikTok Terms for the ad account. |
| `getTiktokAdsTermsStatus` | `GET /api/uploadposts/ads/tiktok/terms/status` | Whether the ad account signed TikTok Terms. |
| `getTiktokAdsUser` | `GET /api/uploadposts/ads/tiktok/user` | TikTok for Business user of the connection. |
| `listTiktokAdsBlockedWords` | `GET /api/uploadposts/ads/tiktok/blocked-words` | List TikTok blocked words. |
| `createTiktokAdsBlockedWords` | `POST /api/uploadposts/ads/tiktok/blocked-words` | Add TikTok blocked words. |
| `updateTiktokAdsBlockedWord` | `PATCH /api/uploadposts/ads/tiktok/blocked-words` | Replace a TikTok blocked word. |
| `checkTiktokAdsBlockedWords` | `GET /api/uploadposts/ads/tiktok/blocked-words/check` | Check whether words are blocked on TikTok. |
| `deleteTiktokAdsBlockedWords` | `POST /api/uploadposts/ads/tiktok/blocked-words/delete` | Delete TikTok blocked words. |
| `createTiktokAdsBlockedWordExport` | `POST /api/uploadposts/ads/tiktok/blocked-words/exports` | Export TikTok blocked words. |
| `getTiktokAdsBlockedWordExport` | `GET /api/uploadposts/ads/tiktok/blocked-words/exports/{task_id}` | Status of a TikTok blocked word export. |
| `downloadTiktokAdsBlockedWordExport` | `GET /api/uploadposts/ads/tiktok/blocked-words/exports/{task_id}/download` | Download exported TikTok blocked words. |
| `listTiktokAdsAdComments` | `GET /api/uploadposts/ads/tiktok/comments` | List comments on TikTok ads. |
| `deleteTiktokAdsAdComment` | `POST /api/uploadposts/ads/tiktok/comments/delete` | Delete a comment on a TikTok ad. |
| `createTiktokAdsAdCommentExport` | `POST /api/uploadposts/ads/tiktok/comments/exports` | Export comments on TikTok ads. |
| `getTiktokAdsAdCommentExport` | `GET /api/uploadposts/ads/tiktok/comments/exports/{task_id}` | Status of a TikTok comment export. |
| `downloadTiktokAdsAdCommentExport` | `GET /api/uploadposts/ads/tiktok/comments/exports/{task_id}/download` | Download exported TikTok ad comments. |
| `listTiktokAdsRelatedAdComments` | `GET /api/uploadposts/ads/tiktok/comments/related` | Related comments of a TikTok ad comment. |
| `replyTiktokAdsToAdComment` | `POST /api/uploadposts/ads/tiktok/comments/reply` | Reply to a comment on a TikTok ad. |
| `updateTiktokAdsAdCommentStatus` | `POST /api/uploadposts/ads/tiktok/comments/status` | Hide or show comments on TikTok ads. |
| `listTiktokAdsLeadFormLibraries` | `GET /api/uploadposts/ads/tiktok/lead-forms/libraries` | List TikTok lead form libraries. |
| `transferTiktokAdsLeadsToBusinessCenter` | `POST /api/uploadposts/ads/tiktok/lead-forms/libraries/transfer` | Migrate the leads of a TikTok ad account to a Business Center. |
| `getTiktokAdsLeadFormFields` | `GET /api/uploadposts/ads/tiktok/lead-forms/{page_id}/fields` | Fields of a TikTok Instant Form. |
| `getTiktokAdsLead` | `GET /api/uploadposts/ads/tiktok/leads` | Get a TikTok Instant Form or direct message lead. |
| `getTiktokAdsLeadFields` | `GET /api/uploadposts/ads/tiktok/leads/fields` | Fields of TikTok Instant Form or direct message leads. |
| `createTiktokAdsLeadDownloadTask` | `POST /api/uploadposts/ads/tiktok/leads/tasks` | Create a TikTok lead download task. |
| `getTiktokAdsLeadDownloadTask` | `GET /api/uploadposts/ads/tiktok/leads/tasks/{task_id}` | Status of a TikTok lead download task. |
| `downloadTiktokAdsLeads` | `GET /api/uploadposts/ads/tiktok/leads/tasks/{task_id}/download` | Download TikTok leads. |
| `getTiktokAdsTestLead` | `GET /api/uploadposts/ads/tiktok/leads/test` | Get a TikTok test lead. |
| `createTiktokAdsTestLead` | `POST /api/uploadposts/ads/tiktok/leads/test` | Create a TikTok test lead. |
| `deleteTiktokAdsTestLead` | `POST /api/uploadposts/ads/tiktok/leads/test/delete` | Delete a TikTok test lead. |
| `listTiktokAdsRules` | `GET /api/uploadposts/ads/tiktok/rules` | List TikTok automated rules. |
| `createTiktokAdsRules` | `POST /api/uploadposts/ads/tiktok/rules` | Create TikTok automated rules. |
| `updateTiktokAdsRules` | `PATCH /api/uploadposts/ads/tiktok/rules` | Update TikTok automated rules. |
| `bindTiktokAdsRules` | `POST /api/uploadposts/ads/tiktok/rules/bind` | Bind or unbind objects to TikTok automated rules. |
| `listTiktokAdsRuleResults` | `GET /api/uploadposts/ads/tiktok/rules/results` | Results of TikTok automated rules. |
| `getTiktokAdsRuleResult` | `GET /api/uploadposts/ads/tiktok/rules/results/{result_id}` | Details of a TikTok automated rule run. |
| `updateTiktokAdsRuleStatus` | `POST /api/uploadposts/ads/tiktok/rules/status` | Turn TikTok automated rules on or off, or delete them. |
| `listTiktokAdsWelcomeMessages` | `GET /api/uploadposts/ads/tiktok/welcome-messages` | List TikTok welcome messages. |
| `createTiktokAdsWelcomeMessage` | `POST /api/uploadposts/ads/tiktok/welcome-messages` | Create a TikTok welcome message. |

#### Phone Numbers

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `getPhoneNumbersConfig` | `GET /api/uploadposts/phone-numbers/config` | Phone numbers: availability for this account. |
| `listPhoneNumberCountries` | `GET /api/uploadposts/phone-numbers/countries` | Countries and prices of phone numbers. |
| `searchAvailablePhoneNumbers` | `GET /api/uploadposts/phone-numbers/available` | Search numbers to buy. |
| `purchasePhoneNumber` | `POST /api/uploadposts/phone-numbers/purchase` | Buy a phone number. |
| `getPhoneNumberKycFields` | `GET /api/uploadposts/phone-numbers/kyc` | Identity fields a country needs. |
| `submitPhoneNumberKyc` | `POST /api/uploadposts/phone-numbers/kyc` | Send identity documents and buy. |
| `listPhoneNumbers` | `GET /api/uploadposts/phone-numbers` | List phone numbers. |
| `getPhoneNumber` | `GET /api/uploadposts/phone-numbers/{number_id}` | Get a phone number. |
| `releasePhoneNumber` | `DELETE /api/uploadposts/phone-numbers/{number_id}` | Release a phone number. |
| `updatePhoneNumberVoice` | `PATCH /api/uploadposts/phone-numbers/{number_id}/voice` | Call settings of a number. |
| `sendPhoneNumberSms` | `POST /api/uploadposts/phone-numbers/{number_id}/sms` | Send an SMS. |
| `listPhoneNumberMessages` | `GET /api/uploadposts/phone-numbers/{number_id}/messages` | SMS of a number. |
| `listPhoneNumberCalls` | `GET /api/uploadposts/phone-numbers/{number_id}/calls` | Calls and voicemails of a number. |
| `listPhoneNumberCodes` | `GET /api/uploadposts/phone-numbers/{number_id}/codes` | Verification codes received. |
| `preparePhoneNumberWhatsapp` | `POST /api/uploadposts/phone-numbers/{number_id}/whatsapp/prepare` | Get ready to receive the WhatsApp code. |
| `getPhoneNumberPortOutInfo` | `GET /api/uploadposts/phone-numbers/{number_id}/port-out` | Move a number to another carrier. |
| `getPhoneNumbersUsage` | `GET /api/uploadposts/phone-numbers/usage` | Phone usage and charges. |
| `getPhoneNumberKycRemediation` | `GET /api/uploadposts/phone-numbers/{number_id}/remediate` | Why the identity review declined a number. |
| `remediatePhoneNumberKyc` | `POST /api/uploadposts/phone-numbers/{number_id}/remediate` | Fix a declined identity review. |
| `replyPhoneNumberKycReviewer` | `POST /api/uploadposts/phone-numbers/{number_id}/remediate/reply` | Reply to the identity reviewer. |
| `listPhoneNumberKycLinks` | `GET /api/uploadposts/phone-numbers/kyc/share` | List shareable KYC links. |
| `createPhoneNumberKycLink` | `POST /api/uploadposts/phone-numbers/kyc/share` | Shareable KYC link for an end user. |
| `revokePhoneNumberKycLink` | `DELETE /api/uploadposts/phone-numbers/kyc/share/{link_id}` | Revoke a shareable KYC link. |

#### Pinterest Ads

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `startPinterestAdsConnection` | `POST /api/uploadposts/ads/pinterest/connect` | Start connecting a Pinterest ad account. |
| `listPinterestAdsGrantAccounts` | `GET /api/uploadposts/ads/pinterest/grants/{grant_id}/ad-accounts` | List the ad accounts an ads authorization reaches. |
| `listPinterestAdsAccounts` | `GET /api/uploadposts/ads/pinterest/accounts` | List connected Pinterest ad accounts. |
| `connectPinterestAdsAccount` | `POST /api/uploadposts/ads/pinterest/accounts` | Connect one Pinterest ad account. |
| `disconnectPinterestAdsAccount` | `DELETE /api/uploadposts/ads/pinterest/accounts/{ad_account_id}` | Disconnect a Pinterest ad account. |
| `getPinterestAdsAccount` | `GET /api/uploadposts/ads/pinterest/account` | Get the Pinterest ad account. |
| `listPinterestCampaigns` | `GET /api/uploadposts/ads/pinterest/campaigns` | List Pinterest campaigns. |
| `createPinterestCampaigns` | `POST /api/uploadposts/ads/pinterest/campaigns` | Create Pinterest campaigns. |
| `updatePinterestCampaign` | `PATCH /api/uploadposts/ads/pinterest/campaigns/{campaign_id}` | Edit a Pinterest campaign. |
| `pausePinterestCampaign` | `POST /api/uploadposts/ads/pinterest/campaigns/{campaign_id}/pause` | Pause a Pinterest campaign. |
| `resumePinterestCampaign` | `POST /api/uploadposts/ads/pinterest/campaigns/{campaign_id}/resume` | Resume a Pinterest campaign. |
| `archivePinterestCampaign` | `POST /api/uploadposts/ads/pinterest/campaigns/{campaign_id}/archive` | Archive a Pinterest campaign. |
| `listPinterestAdGroups` | `GET /api/uploadposts/ads/pinterest/ad-groups` | List Pinterest ad groups. |
| `createPinterestAdGroups` | `POST /api/uploadposts/ads/pinterest/ad-groups` | Create Pinterest ad groups. |
| `updatePinterestAdGroup` | `PATCH /api/uploadposts/ads/pinterest/ad-groups/{ad_group_id}` | Edit a Pinterest ad group. |
| `pausePinterestAdGroup` | `POST /api/uploadposts/ads/pinterest/ad-groups/{ad_group_id}/pause` | Pause a Pinterest ad group. |
| `resumePinterestAdGroup` | `POST /api/uploadposts/ads/pinterest/ad-groups/{ad_group_id}/resume` | Resume a Pinterest ad group. |
| `archivePinterestAdGroup` | `POST /api/uploadposts/ads/pinterest/ad-groups/{ad_group_id}/archive` | Archive a Pinterest ad group. |
| `listPinterestAds` | `GET /api/uploadposts/ads/pinterest/ads` | List Pinterest ads. |
| `createPinterestAds` | `POST /api/uploadposts/ads/pinterest/ads` | Create Pinterest ads. |
| `updatePinterestAd` | `PATCH /api/uploadposts/ads/pinterest/ads/{ad_id}` | Edit a Pinterest ad. |
| `pausePinterestAd` | `POST /api/uploadposts/ads/pinterest/ads/{ad_id}/pause` | Pause a Pinterest ad. |
| `resumePinterestAd` | `POST /api/uploadposts/ads/pinterest/ads/{ad_id}/resume` | Resume a Pinterest ad. |
| `archivePinterestAd` | `POST /api/uploadposts/ads/pinterest/ads/{ad_id}/archive` | Archive a Pinterest ad. |
| `getPinterestAdsInsights` | `GET /api/uploadposts/ads/pinterest/insights` | Pinterest Ads metrics. |
| `listPinterestAdsPins` | `GET /api/uploadposts/ads/pinterest/pins` | List Pins to promote. |
| `describePinterestAdsApi` | `GET /api/uploadposts/ads/pinterest/api` | List the Pinterest Ads API operations. |
| `getPinterestAdsApi` | `GET /api/uploadposts/ads/pinterest/api/{endpoint}` | Pinterest Ads API v5 GET (110 operations). |
| `postPinterestAdsApi` | `POST /api/uploadposts/ads/pinterest/api/{endpoint}` | Pinterest Ads API v5 POST (59 operations). |
| `patchPinterestAdsApi` | `PATCH /api/uploadposts/ads/pinterest/api/{endpoint}` | Pinterest Ads API v5 PATCH (36 operations). |
| `deletePinterestAdsApi` | `DELETE /api/uploadposts/ads/pinterest/api/{endpoint}` | Pinterest Ads API v5 DELETE (18 operations). |

#### X Ads

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `startXAdsConnection` | `POST /api/uploadposts/ads/x/connect` | Connect an X ad account. |
| `listXAdsGrantAccounts` | `GET /api/uploadposts/ads/x/grants/{grant_id}/accounts` | List the ad accounts of a sign-in. |
| `listXAdsAccounts` | `GET /api/uploadposts/ads/x/accounts` | List connected ad accounts. |
| `connectXAdsAccount` | `POST /api/uploadposts/ads/x/accounts` | Connect one ad account of a sign-in. |
| `disconnectXAdsAccount` | `DELETE /api/uploadposts/ads/x/accounts/{account_id}` | Disconnect an ad account. |
| `getXAdsAccount` | `GET /api/uploadposts/ads/x/account` | Get the ad account. |
| `getXAdsAccountAccess` | `GET /api/uploadposts/ads/x/account/access` | Get what the X user may do. |
| `listXAdsFundingInstruments` | `GET /api/uploadposts/ads/x/funding-instruments` | List funding instruments. |
| `listXAdsPromotableUsers` | `GET /api/uploadposts/ads/x/promotable-users` | List promotable X users. |
| `listXAdsCampaigns` | `GET /api/uploadposts/ads/x/campaigns` | List campaigns. |
| `createXAdsCampaign` | `POST /api/uploadposts/ads/x/campaigns` | Create a campaign. |
| `getXAdsCampaign` | `GET /api/uploadposts/ads/x/campaigns/{campaign_id}` | Get a campaign. |
| `updateXAdsCampaign` | `PATCH /api/uploadposts/ads/x/campaigns/{campaign_id}` | Update a campaign. |
| `deleteXAdsCampaign` | `DELETE /api/uploadposts/ads/x/campaigns/{campaign_id}` | Delete a campaign. |
| `pauseXAdsCampaign` | `POST /api/uploadposts/ads/x/campaigns/{campaign_id}/pause` | Pause a campaign. |
| `resumeXAdsCampaign` | `POST /api/uploadposts/ads/x/campaigns/{campaign_id}/resume` | Resume a campaign. |
| `listXAdsLineItems` | `GET /api/uploadposts/ads/x/line-items` | List line items. |
| `createXAdsLineItem` | `POST /api/uploadposts/ads/x/line-items` | Create a line item. |
| `getXAdsLineItem` | `GET /api/uploadposts/ads/x/line-items/{line_item_id}` | Get a line item. |
| `updateXAdsLineItem` | `PATCH /api/uploadposts/ads/x/line-items/{line_item_id}` | Update a line item. |
| `deleteXAdsLineItem` | `DELETE /api/uploadposts/ads/x/line-items/{line_item_id}` | Delete a line item. |
| `pauseXAdsLineItem` | `POST /api/uploadposts/ads/x/line-items/{line_item_id}/pause` | Pause a line item. |
| `resumeXAdsLineItem` | `POST /api/uploadposts/ads/x/line-items/{line_item_id}/resume` | Resume a line item. |
| `listXAdsPromotedPosts` | `GET /api/uploadposts/ads/x/promoted-posts` | List promoted posts. |
| `createXAdsPromotedPosts` | `POST /api/uploadposts/ads/x/promoted-posts` | Promote posts in a line item. |
| `deleteXAdsPromotedPost` | `DELETE /api/uploadposts/ads/x/promoted-posts/{promoted_post_id}` | Stop promoting a post. |
| `listXAdsPosts` | `GET /api/uploadposts/ads/x/posts` | List posts to promote. |
| `createXAdsPost` | `POST /api/uploadposts/ads/x/posts` | Create a post to promote. |
| `boostXPost` | `POST /api/uploadposts/ads/x/boost` | Boost an existing post. |
| `listXAdsTargeting` | `GET /api/uploadposts/ads/x/targeting` | List targeting criteria. |
| `addXAdsTargeting` | `POST /api/uploadposts/ads/x/targeting` | Add targeting criteria. |
| `deleteXAdsTargeting` | `DELETE /api/uploadposts/ads/x/targeting/{targeting_id}` | Remove a targeting criterion. |
| `listXAdsTargetingOptions` | `GET /api/uploadposts/ads/x/targeting/options/{kind}` | Search targeting values. |
| `getXAdsInsights` | `GET /api/uploadposts/ads/x/insights` | Get ad metrics. |
| `listXAdsAudiences` | `GET /api/uploadposts/ads/x/audiences` | List custom audiences. |
| `createXAdsAudience` | `POST /api/uploadposts/ads/x/audiences` | Create a custom audience. |
| `getXAdsAudience` | `GET /api/uploadposts/ads/x/audiences/{audience_id}` | Get a custom audience. |
| `deleteXAdsAudience` | `DELETE /api/uploadposts/ads/x/audiences/{audience_id}` | Delete a custom audience. |
| `updateXAdsAudienceUsers` | `POST /api/uploadposts/ads/x/audiences/{audience_id}/users` | Add or remove audience users. |
| `listXAdsLeadForms` | `GET /api/uploadposts/ads/x/lead-forms` | List lead forms. |
| `getXAdsLeadForm` | `GET /api/uploadposts/ads/x/lead-forms/{lead_form_id}` | Get a lead form. |

#### LinkedIn Ads

| Method | Endpoint | What it does |
| :-- | :-- | :-- |
| `startLinkedinAdsConnection` | `POST /api/uploadposts/ads/linkedin/connect` | Start connecting a LinkedIn ad account. |
| `listLinkedinAdsGrantAccounts` | `GET /api/uploadposts/ads/linkedin/grants/{grant_id}/accounts` | List the ad accounts a LinkedIn sign-in reaches. |
| `listLinkedinAdsAccounts` | `GET /api/uploadposts/ads/linkedin/accounts` | List connected LinkedIn ad accounts. |
| `connectLinkedinAdsAccount` | `POST /api/uploadposts/ads/linkedin/accounts` | Connect one ad account of a LinkedIn sign-in. |
| `disconnectLinkedinAdsAccount` | `DELETE /api/uploadposts/ads/linkedin/accounts/{account_id}` | Disconnect a LinkedIn ad account. |
| `getLinkedinAdsAccount` | `GET /api/uploadposts/ads/linkedin/account` | Get the LinkedIn ad account. |
| `updateLinkedinAdsAccount` | `PATCH /api/uploadposts/ads/linkedin/account` | Update the LinkedIn ad account. |
| `listLinkedinAdsAccountUsers` | `GET /api/uploadposts/ads/linkedin/account/users` | List the members of the ad account and their roles. |
| `setLinkedinAdsAccountUser` | `POST /api/uploadposts/ads/linkedin/account/users` | Give or change a member's role on the ad account. |
| `removeLinkedinAdsAccountUser` | `DELETE /api/uploadposts/ads/linkedin/account/users/{member_id}` | Remove a member from the ad account. |
| `listLinkedinAdsCampaignGroups` | `GET /api/uploadposts/ads/linkedin/campaign-groups` | List campaign groups. |
| `createLinkedinAdsCampaignGroup` | `POST /api/uploadposts/ads/linkedin/campaign-groups` | Create a campaign group. |
| `getLinkedinAdsCampaignGroup` | `GET /api/uploadposts/ads/linkedin/campaign-groups/{object_id}` | Get a campaign group. |
| `updateLinkedinAdsCampaignGroup` | `PATCH /api/uploadposts/ads/linkedin/campaign-groups/{object_id}` | Update a campaign group. |
| `deleteLinkedinAdsCampaignGroup` | `DELETE /api/uploadposts/ads/linkedin/campaign-groups/{object_id}` | Delete a campaign group. |
| `pauseLinkedinAdsCampaignGroup` | `POST /api/uploadposts/ads/linkedin/campaign-groups/{object_id}/pause` | Pause a campaign group. |
| `resumeLinkedinAdsCampaignGroup` | `POST /api/uploadposts/ads/linkedin/campaign-groups/{object_id}/resume` | Resume a campaign group. |
| `archiveLinkedinAdsCampaignGroup` | `POST /api/uploadposts/ads/linkedin/campaign-groups/{object_id}/archive` | Archive a campaign group. |
| `getLinkedinAdsCampaignGroupInsights` | `GET /api/uploadposts/ads/linkedin/campaign-groups/{object_id}/insights` | Report of a campaign group. |
| `listLinkedinAdsCampaigns` | `GET /api/uploadposts/ads/linkedin/campaigns` | List campaigns. |
| `createLinkedinAdsCampaign` | `POST /api/uploadposts/ads/linkedin/campaigns` | Create a campaign. |
| `getLinkedinAdsCampaign` | `GET /api/uploadposts/ads/linkedin/campaigns/{object_id}` | Get a campaign. |
| `updateLinkedinAdsCampaign` | `PATCH /api/uploadposts/ads/linkedin/campaigns/{object_id}` | Update a campaign. |
| `deleteLinkedinAdsCampaign` | `DELETE /api/uploadposts/ads/linkedin/campaigns/{object_id}` | Delete a campaign. |
| `pauseLinkedinAdsCampaign` | `POST /api/uploadposts/ads/linkedin/campaigns/{object_id}/pause` | Pause a campaign. |
| `resumeLinkedinAdsCampaign` | `POST /api/uploadposts/ads/linkedin/campaigns/{object_id}/resume` | Resume a campaign. |
| `archiveLinkedinAdsCampaign` | `POST /api/uploadposts/ads/linkedin/campaigns/{object_id}/archive` | Archive a campaign. |
| `getLinkedinAdsCampaignInsights` | `GET /api/uploadposts/ads/linkedin/campaigns/{object_id}/insights` | Report of a campaign. |
| `listLinkedinAdsCreatives` | `GET /api/uploadposts/ads/linkedin/creatives` | List creatives (ads). |
| `createLinkedinAdsCreative` | `POST /api/uploadposts/ads/linkedin/creatives` | Create a creative (ad). |
| `getLinkedinAdsCreative` | `GET /api/uploadposts/ads/linkedin/creatives/{object_id}` | Get a creative (ad). |
| `updateLinkedinAdsCreative` | `PATCH /api/uploadposts/ads/linkedin/creatives/{object_id}` | Update a creative (ad). |
| `deleteLinkedinAdsCreative` | `DELETE /api/uploadposts/ads/linkedin/creatives/{object_id}` | Delete a creative (ad). |
| `pauseLinkedinAdsCreative` | `POST /api/uploadposts/ads/linkedin/creatives/{object_id}/pause` | Pause a creative (ad). |
| `resumeLinkedinAdsCreative` | `POST /api/uploadposts/ads/linkedin/creatives/{object_id}/resume` | Resume a creative (ad). |
| `archiveLinkedinAdsCreative` | `POST /api/uploadposts/ads/linkedin/creatives/{object_id}/archive` | Archive a creative (ad). |
| `getLinkedinAdsCreativeInsights` | `GET /api/uploadposts/ads/linkedin/creatives/{object_id}/insights` | Report of a creative (ad). |
| `boostLinkedinAdsPost` | `POST /api/uploadposts/ads/linkedin/boost` | Sponsor an existing Page post. |
| `getLinkedinAdsInsights` | `GET /api/uploadposts/ads/linkedin/insights` | Ads report. |
| `listLinkedinAdsTargetingFacets` | `GET /api/uploadposts/ads/linkedin/targeting/facets` | List targeting facets. |
| `searchLinkedinAdsTargetingEntities` | `GET /api/uploadposts/ads/linkedin/targeting/entities` | Search targeting values. |
| `countLinkedinAdsAudience` | `POST /api/uploadposts/ads/linkedin/targeting/audience-count` | Forecast an audience size. |
| `getLinkedinAdsBudgetPricing` | `POST /api/uploadposts/ads/linkedin/budget-pricing` | Suggested bid and budget limits. |
| `listLinkedinAdsPages` | `GET /api/uploadposts/ads/linkedin/pages` | List LinkedIn Pages of the signed-in member. |
| `listLinkedinAdsPagePosts` | `GET /api/uploadposts/ads/linkedin/pages/{organization_id}/posts` | List posts of a Page to sponsor. |
| `createLinkedinAdsPost` | `POST /api/uploadposts/ads/linkedin/posts` | Create an ads-only post. |
| `uploadLinkedinAdsImage` | `POST /api/uploadposts/ads/linkedin/images` | Upload an image for ads. |
| `listLinkedinAdsLeadForms` | `GET /api/uploadposts/ads/linkedin/lead-forms` | List lead gen forms. |
| `createLinkedinAdsLeadForm` | `POST /api/uploadposts/ads/linkedin/lead-forms` | Create a lead gen form. |
| `getLinkedinAdsLeadForm` | `GET /api/uploadposts/ads/linkedin/lead-forms/{form_id}` | Get a lead gen form. |
| `updateLinkedinAdsLeadForm` | `PATCH /api/uploadposts/ads/linkedin/lead-forms/{form_id}` | Update a lead gen form. |
| `listLinkedinAdsLeads` | `GET /api/uploadposts/ads/linkedin/leads` | List leads. |
| `listLinkedinAdsConversions` | `GET /api/uploadposts/ads/linkedin/conversions` | List conversion rules. |
| `createLinkedinAdsConversion` | `POST /api/uploadposts/ads/linkedin/conversions` | Create a conversion rule. |
| `updateLinkedinAdsConversion` | `PATCH /api/uploadposts/ads/linkedin/conversions/{conversion_id}` | Update a conversion rule. |
| `associateLinkedinAdsConversion` | `POST /api/uploadposts/ads/linkedin/conversions/{conversion_id}/campaigns` | Attach a conversion rule to campaigns. |
| `sendLinkedinAdsConversionEvents` | `POST /api/uploadposts/ads/linkedin/conversions/events` | Send conversion events. |
<!-- /openapi:methods -->

## What a TikTok connection can do (`capabilities`)

Not every TikTok connection can do the same things. `listUsers()`
(`GET /api/uploadposts/users`) returns a `capabilities` array on each profile's
TikTok account; check it before offering a feature.

| Capability | What it unlocks |
| --- | --- |
| `music` | `tiktokMusicId` and the volume/trim fields, plus `getTiktokTrendingMusic()` and `searchTiktokMusic()` |
| `location` | `tiktokLocationId` / `tiktokLocationName`, plus `getTiktokLocations()` |
| `cover_image` | `tiktokCoverImageUrl` |
| `cover_timestamp` | `tiktokCoverTimestamp` |
| `draft` | `tiktokUploadToDraft` |
| `video_privacy` | `tiktokPrivacyLevel` on video |
| `photo_privacy` | `tiktokPrivacyLevel` on photo posts |
| `profile_analytics` | `getAudience()` and `getSuggestions({ type: 'hashtags' })` with `platform: 'tiktok'` |
| `comments` | Comments on TikTok: `getPostComments()` (top-level and replies), `createComment()`, `deleteComment()`, `commentAction()` and `tiktokFirstComment` |
| `trend_search` | `getSuggestions({ type: 'keywords' })` with `platform: 'tiktok'` |

> **`comments` and `trend_search` need the account to be reconnected.** TikTok
> grants them at connect time, so an account linked before they existed keeps
> working for everything else but will not list them — reconnect it from Manage
> Users to enable them.

The Instagram account reports `capabilities` too: `audio` unlocks
`searchInstagramAudio()` and `instagramAudioId` / `instagramAudioVolume` /
`instagramVideoVolume` on Reels; `caption_addons` the poll and comment prompt
options and their results; `paid_partnership` `instagramPaidPartnership` /
`instagramSponsorIds`; `business_discovery`, `collab_invites` and
`copyright_check` the matching methods; `extra_metrics` the extra Instagram post
metrics. An account connected before the newer Instagram connection gets them by
reconnecting Instagram once (open the `connect_url` of
the `instagram_reconnect_required` error, or send a new connection link for the profile).

If a connection lacks a capability the upload field is simply ignored: the post
still publishes and the response carries a per-field `warnings` entry. The
methods above answer with an error asking for a reconnection.

## TikTok music, location, cover and drafts

> Needs the `music`, `location`, `cover_image` or `draft` capability — see
> [What a TikTok connection can do](#what-a-tiktok-connection-can-do-capabilities).

```javascript
// 1. Pick a track and a place
const { tracks } = await client.getTiktokTrendingMusic('my-profile', { countryCode: 'ES' });
// ...or find one by name. TikTok has no music search endpoint, so this searches
// the trending charts Upload-Post caches, not TikTok's whole catalogue.
// const { tracks } = await client.searchTiktokMusic('my-profile', { q: 'bossa', countryCode: 'ES' });
const { locations } = await client.getTiktokLocations('my-profile', 'Madrid');

// 2. Publish with them
await client.upload('./video.mp4', {
  title: 'Shot in Madrid',
  user: 'my-profile',
  platforms: ['tiktok'],

  tiktokMusicId: tracks[0].id,
  tiktokMusicVolume: 70,            // 0-100, defaults to 50 when music is set
  tiktokMusicStart: 0,              // ms
  tiktokMusicEnd: 15000,            // ms
  tiktokOriginalSoundVolume: 30,    // 0-100, defaults to 50 so the original audio is not muted

  tiktokLocationId: locations[0].location_id,
  tiktokLocationName: locations[0].location_name, // required together with the id

  tiktokCoverImageUrl: 'https://example.com/cover.jpg',
  tiktokIsAiGenerated: false,
  tiktokUploadToDraft: true,        // same draft as postMode: 'MEDIA_UPLOAD'
  // postMode: 'MEDIA_UPLOAD',      // alias of the same draft
});
```

#### Analytics of a draft

A draft has no post until the creator publishes it from the TikTok app. Ask
`getPostAnalytics(requestId)` after that: Upload-Post finds the post that came
from the draft and returns its metrics with `platform_post_id`, `post_url` and
`original_publish_id` (the upload's TikTok `publish_id`). While the draft is
still in the inbox, `post_metrics_error` says so. TikTok only gives the id of a
**public** post that passed moderation, so a draft published as private never
gets per-post analytics; after 30 days without a post, use
`getPostAnalyticsByPlatformId()` with the TikTok post id.

### Options

| Option | Type | Notes |
| --- | --- | --- |
| `tiktokMusicId` | string | The track `id` from `getTiktokTrendingMusic()` or `searchTiktokMusic()` (not `commercial_music_id`) |
| `tiktokMusicVolume` | number | 0-100. Defaults to 50 when music is set |
| `tiktokMusicStart` | number | Music start offset in ms |
| `tiktokMusicEnd` | number | Music end offset in ms |
| `tiktokOriginalSoundVolume` | number | 0-100. Defaults to 50 when music is set, so the original audio is not muted |
| `tiktokLocationId` | string | `location_id` from `getTiktokLocations()` |
| `tiktokLocationName` | string | Required whenever `tiktokLocationId` is set |
| `tiktokCoverImageUrl` | string | Custom cover image URL |
| `tiktokIsAiGenerated` | boolean | AI-generated content disclosure |
| `tiktokUploadToDraft` | boolean | Publish to drafts (same as `postMode: 'MEDIA_UPLOAD'` / `tiktokPostMode: 'MEDIA_UPLOAD'`). Aliases: `uploadToDraft`, `tiktok_upload_to_draft`, `upload_to_draft`. TikTok ignores the rest of the post settings |
| `tiktokPhotoCoverIndex` | number | Cover photo index for photo posts (0-based) |
| `tiktokIsAdsOnly` | boolean | Only show the video in ads |
| `tiktokTtoInviteLink` | string | TikTok One invite link (requires branded content) |

## Platform-Specific Options

### TikTok (Video)
- `tiktokPrivacyLevel` - PUBLIC_TO_EVERYONE, MUTUAL_FOLLOW_FRIENDS, FOLLOWER_OF_CREATOR, SELF_ONLY
- `tiktokDisableDuet` - Disable duet
- `tiktokDisableComment` - Disable comments
- `tiktokDisableStitch` - Disable stitch
- `tiktokCoverTimestamp` - Timestamp in ms for cover
- `tiktokIsAigc` - AI-generated content flag
- `tiktokPostMode` / `postMode` - DIRECT_POST or MEDIA_UPLOAD. `MEDIA_UPLOAD` is the same draft as `tiktokUploadToDraft`
- `brandContentToggle` - Branded content toggle
- `brandOrganicToggle` - Brand organic toggle
- `tiktokIsAdsOnly` - Only show the video in ads
- `tiktokTtoInviteLink` - TikTok One invite link (requires branded content)

> **Which privacy levels are available is decided by TikTok per account.** A
> private account, for example, is offered `FOLLOWER_OF_CREATOR`,
> `MUTUAL_FOLLOW_FRIENDS` and `SELF_ONLY` and has no `PUBLIC_TO_EVERYONE`.
> Asking for one the account does not have fails with
> `error_code: "tiktok_privacy_unavailable"` and an error listing the ones it
> does have. Omit `tiktokPrivacyLevel` on video and TikTok keeps the account's
> own default; on **photo** posts it defaults to `PUBLIC_TO_EVERYONE`.

See [TikTok music, location, cover and drafts](#tiktok-music-location-cover-and-drafts)
for those options.

### TikTok (Photos)
- `tiktokAutoAddMusic` - Auto add music
- `tiktokPhotoCoverIndex` - Index of photo for cover (0-based)
- `tiktokDisableComment` - Disable comments
- `tiktokPrivacyLevel` - PUBLIC_TO_EVERYONE, MUTUAL_FOLLOW_FRIENDS, FOLLOWER_OF_CREATOR, SELF_ONLY (same field and same per-account limits as video)
- `tiktokMusicId` - Commercial Music Library track id (see `getTiktokTrendingMusic`)
- `tiktokLocationId` / `tiktokLocationName` - Location tag, both required together
- `tiktokIsAiGenerated` - AI-generated content disclosure
- `tiktokPostMode` / `postMode` - DIRECT_POST or MEDIA_UPLOAD. `MEDIA_UPLOAD` is the same draft as `tiktokUploadToDraft`
- `tiktokUploadToDraft` - Publish to drafts (same draft as `postMode: 'MEDIA_UPLOAD'`)

> TikTok's photo contract takes the music track id alone: `tiktokMusicVolume`,
> `tiktokMusicStart`, `tiktokMusicEnd`, `tiktokOriginalSoundVolume` and
> `tiktokCoverImageUrl` are video-only. Draft (`tiktokUploadToDraft` /
> `postMode: 'MEDIA_UPLOAD'`) works on video and photos.

### Instagram
- `instagramMediaType` - REELS, STORIES, IMAGE
- `instagramShareToFeed` - Share to feed (for Reels/Stories)
- `instagramCollaborators` - Comma-separated collaborator usernames
- `instagramCoverUrl` - Custom cover URL
- `instagramAudioName` - Audio track name
- `instagramUserTags` - Comma-separated user tags
- `instagramLocationId` - Location ID
- `instagramThumbOffset` - Thumbnail offset
- `instagramAltText` - Alt text on photos (string or list, ≤1000 chars each)
- `instagramShareMode` - Trial Reels: `TRIAL_REELS_SHARE_TO_FOLLOWERS_IF_LIKED` or `TRIAL_REELS_DONT_SHARE_TO_FOLLOWERS` (videos only)
- `instagramIsAiGenerated` - AI-generated content label (sent as the generic `is_ai_generated`, which other platforms in the same post also read)

### YouTube
- `youtubeTags` - Array or comma-separated tags
- `youtubeCategoryId` - Category ID (default: "22" People & Blogs)
- `youtubePrivacyStatus` - public, unlisted, private
- `youtubeEmbeddable` - Allow embedding
- `youtubeLicense` - youtube, creativeCommon
- `youtubePublicStatsViewable` - Show public stats
- `youtubeThumbnailUrl` - Custom thumbnail URL
- `youtubeSelfDeclaredMadeForKids` - Made for kids (COPPA)
- `youtubeContainsSyntheticMedia` - AI/synthetic content flag
- `youtubeDefaultLanguage` - Title/description language (BCP-47)
- `youtubeDefaultAudioLanguage` - Audio language (BCP-47)
- `youtubeAllowedCountries` / `youtubeBlockedCountries` - Country restrictions
- `youtubeHasPaidProductPlacement` - Paid placement flag
- `youtubeRecordingDate` - Recording date (ISO 8601)
- `youtubeNotifySubscribers` - Notify subscribers (default true)
- `youtubePublishAt` - RFC3339 time; video stays private until then
- `youtubeLocalizations` - Translated title/description per language: `{ es: { title, description } }`
- `youtubeBrandPartner` - Brand partner channel id (`UC…`) for creator-initiated brand partner access

### LinkedIn
- `linkedinVisibility` - PUBLIC, CONNECTIONS, LOGGED_IN, CONTAINER
- `targetLinkedinPageId` - Page ID for organization posts
- `linkedinAltText` - Alt text per image
- `linkedinDisableReshare` - Disable reshare
- `linkedinLinkTitle` / `linkedinLinkDescription` / `linkedinThumbnailAltText` - Link-share overrides
- `linkedinTargetGeoLocations` / `linkedinTargetIndustries` / `linkedinTargetSeniorities` / `linkedinTargetJobFunctions` / `linkedinTargetStaffCountRanges` / `linkedinTargetInterfaceLocales` / `linkedinTargetDegrees` / `linkedinTargetFieldsOfStudy` / `linkedinTargetOrganizations` - Organic Page targeting
- `linkedinTargetEntities` - Raw targeting facets JSON
- `linkedinTargetCheckAudience` - Reject if LinkedIn reports audience under 300
- `linkedinSubtitles` / `linkedinSubtitlesUrl` / `linkedinSubtitlesText` - English SRT captions on video

### Facebook
- `facebookPageId` - Facebook Page ID (required)
- `facebookVideoState` - PUBLISHED, DRAFT
- `facebookMediaType` - REELS, STORIES, VIDEO (VIDEO for normal page videos with no 9:16 restriction)
- `facebookLongReel` - Reel longer than 90 s: `video` (default: published whole as a Page video, `facebook_media_type` becomes VIDEO, with a warning; collaborators and the AI label are then ignored) or `trim` (cut to 90 s, stays a Reel)
- `thumbnailUrl` - URL for custom video cover (generic field, also read by X, YouTube and LinkedIn; on Facebook only when facebookMediaType is VIDEO)
- `facebookLinkUrl` - URL for text posts
- `facebookAltText` - Alt text per photo
- `facebookMediaType` on photos - POSTS (feed, default) or STORIES (Page photo story)
- `facebookPlaceId` - Place ID
- `facebookTargeting` / `facebookFeedTargeting` - Audience JSON
- `facebookCallToAction` / `facebookChildAttachments` / `facebookMultiShareEndCard` - Link posts
- `facebookIsAiGenerated` - AI disclosure on Reels
- `facebookUnpublishedContentType` - DRAFT, INLINE_CREATED, ADS_POST, PUBLISHED (do not send SCHEDULED; use `scheduledDate`)
- `facebookNoStory` / `facebookSecret` - Page video flags
- `facebookCollaborators` - Page IDs to invite on Reels

### Pinterest
- `pinterestBoardId` - Board ID
- `pinterestLink` - Destination link
- `pinterestAltText` - Alt text for photos
- `pinterestCoverImageUrl` - Cover image URL (video)
- `pinterestCoverImageKeyFrameTime` - Key frame time in seconds (values larger than the video duration are treated as milliseconds)
- `pinterestBoardSectionId` - Board section ID
- `pinterestAiDisclosures` - `AI_MODIFIED` and/or `SYNTHETIC_PERFORMER`
- `pinterestCarouselTitles` / `pinterestCarouselDescriptions` / `pinterestCarouselLinks` / `pinterestCarouselIndex` - 2–5 photo carousel

### X (Twitter)
- `xReplySettings` - everyone, following, mentionedUsers, subscribers, verified
- `xNullcast` - Promoted-only post
- `xTaggedUserIds` - User IDs to tag
- `xPlaceId` / `xGeoPlaceId` - Location place ID
- `xQuoteTweetId` - Tweet ID to quote (X API Enterprise plan)
- `xPollOptions` - Poll options (2-4)
- `xPollDuration` - Poll duration in minutes (5-10080)
- `xForSuperFollowersOnly` - Exclusive for super followers
- `xCommunityId` - Community ID
- `xShareWithFollowers` - Share community post with followers
- `xCardUri` - Card URI for Twitter Cards
- `xLongTextAsPost` - Post long text as single post
- `xThreadImageLayout` - Comma-separated image layout for thread (e.g. "4,4" or "2,3,1")
- `xAltText` - Alt text (≤1000 chars)
- `xSubtitles` / `xSubtitlesUrl` / `xSubtitlesLanguage` / `xSubtitlesName` - Video captions
- `xPaidPartnership` - Paid partnership label
- `madeWithAi` - Disclose AI-generated media on X (`made_with_ai`; alias `isAiGenerated`)
- `thumbnailUrl` - Custom video cover (generic field; applied by X as the post's preview image)
- `xArticleTitle` / `xArticleBody` / `xArticleContentState` / `xArticleDraft` / `xArticleCoverMedia` - X Articles (Premium). Articles have two heading levels: `###` and `header-three` become `header-two`

### Threads
- `threadsLongTextAsPost` - Post long text as single post (vs thread)
- `threadsThreadMediaLayout` - Comma-separated list of how many media items to include in each Threads post. Each value must be 1-20, and the total must equal the number of files. Example: '5,5' splits 10 items into 2 posts with 5 each. If omitted and more than 20 items are provided, auto-chunks into groups of 20.
- `threadsTopicTag` - Topic tag for the Threads post (1-50 characters, no periods or ampersands). One tag per post. Helps increase reach.
- `threadsReplyControl` - Who can reply (`everyone`, `accounts_you_follow`, `mentioned_only`, `parent_post_author_only`, `followers_only`)
- `threadsAltText` - Alt text per image/video
- `threadsReplyToId` / `threadsQuotePostId` - Reply or quote
- `threadsLinkAttachment` - Force a link preview (text)
- `threadsPollOptions` - 2–4 poll options (text)
- `threadsAutoPublishText` - Skip the second publish call on text
- `threadsIsMadeWithAi` - Add Threads' "AI info" label (`threads_is_made_with_ai`), on text, photo and video posts. Not on a ghost post
- `threadsGifId` / `threadsSpoilerMedia` / `threadsTextSpoilers` / `threadsGhostPost` - GIF, spoilers and ghost posts
- `threadsLocationId` - Tag a place (id from `searchThreadsLocations()`)
- `threadsShareToInstagram` / `threadsShareToInstagramDarkMode` - Also share to the Instagram Story
- `threadsEnableReplyApprovals` - Replies wait for approval (`listThreadsPendingReplies()`, `commentAction()` with `approve` / `ignore`)
- `threadsAllowlistedCountryCodes` - Show the post only in these countries (eligible accounts: `getThreadsGeoGatingEligibility()`)

### Reddit

Reddit is currently unavailable. Uploads, OAuth and comments return HTTP 503 with `error_code=reddit_unavailable`.

- `redditSubreddit` - Subreddit name (without r/)
- `redditFlairId` - Flair template ID
- `redditNsfw` / `redditSpoiler` / `redditResubmit` / `redditSendReplies` - Post flags
- `redditFlairText` - Custom text for editable flairs
- `redditGalleryCaptions` / `redditGalleryUrls` - Per-image captions and outbound URLs

### Bluesky
- `blueskyAltText` - Alt text per image/video
- `blueskyLangs` - Up to 3 BCP-47 language codes
- `blueskyLabels` - `porn`, `sexual`, `nudity`, `graphic-media`
- `blueskyGallery` - Publish up to 10 images as a gallery (`app.bsky.embed.gallery`). With 11 or more, the first 10 are published and the response carries a `warnings` entry; without it, Bluesky takes the first 4
- `blueskyThreadgate` / `blueskyReplySettings` - Who can reply
- `blueskyPostgate` / `blueskyQuoteSettings` - Block quotes with `disable_quotes`
- `blueskyQuoteUri` - Quote a post (URL or `at://` URI)
- `blueskyTags` - Up to 8 extra hashtags stored on the post, not shown in the text
- `blueskyCreatedAt` - Date Bluesky shows the post with (ISO 8601 with timezone, not in the future)
- `blueskyThreadOverflow` - Text over 300 characters goes on as replies instead of being cut
- `blueskyGifAsVideo` - A single animated GIF published as a looping video
- `blueskyCaptions` - Video subtitles: `[{ lang: 'es', url: 'https://.../es.vtt' }]` (WebVTT)
- `blueskyVideoPresentation` - `default` or `gif`

### Discord
- `discordThreadId` / `discordThreadName` / `discordAppliedTags` - Thread / forum
- `discordEmbeds` / `discordUsername` / `discordAvatarUrl` / `discordAllowedMentions`
- `discordAltText` / `discordFlags` / `discordTts` / `discordPoll` / `discordMaxFileMb`

### Telegram
- `telegramParseMode` - `MarkdownV2` or `HTML`
- `telegramMessageThreadId` - Forum topic
- `telegramDisableNotification` / `telegramProtectContent` / `telegramHasSpoiler`
- `telegramLinkPreview` / `telegramReplyMarkup` / `telegramCaptionOverflow` (`truncate` or `split`)
- `telegramAsDocument` / `telegramMediaUrls`
- `telegramTitle` / `telegramFirstComment` - Telegram text and first comment
- `telegramPoll` / `telegramLocation` / `telegramVenue` / `telegramContact` / `telegramDice` / `telegramGameShortName` - Send a poll, a (live) location, a venue, a contact or a dice instead of a plain message (Telegram's JSON shapes)
- `telegramPin` / `telegramPinNotify` - Pin the message after sending it
- `telegramReplyToMessageId` / `telegramReplyQuote` / `telegramReplyParameters` - Reply to a message
- `telegramLinkPreviewOptions` / `telegramEntities` / `telegramCaptionEntities` / `telegramShowCaptionAboveMedia` - Formatting
- `telegramFirstCommentAsReply` - The first comment as a reply to the post (default `true`)
- `telegramDirectMessagesTopicId` / `telegramSuggestedPostParameters` / `telegramEphemeralMessageParameters` / `telegramMessageEffectId`
- `telegramSendAs` (`animation`, `video_note`, `live_photo`, `document`, `audio`, `voice`...) with `telegramPerformer` / `telegramTitleAudio` / `telegramDuration` / `telegramLength` / `telegramEmoji` / `telegramLivePhotoPhoto`
- `telegramPaidStarCount` / `telegramPaidPayload` - Paid media unlocked with Telegram Stars
- `telegramCover` / `telegramThumbnail` / `telegramStartTimestamp` / `telegramSendByUrl` / `telegramDisableContentTypeDetection`

### Mastodon
- `mastodonVisibility` - `public`, `unlisted`, `private`, `direct`
- `mastodonSensitive` / `mastodonSpoilerText` / `mastodonLanguage` / `mastodonAltText`
- `mastodonPollOptions` / `mastodonPollExpiresIn` / `mastodonPollMultiple`
- `mastodonScheduledAt` - ISO 8601, at least 5 minutes ahead

### WordPress
- `wordpressStatus` / `wordpressDate` / `wordpressCategories` / `wordpressTags`
- `wordpressExcerpt` / `wordpressSlug` / `wordpressAltText` / `wordpressMediaCaption`
- `wordpressBlockFormat`

### Lemmy
- `lemmyUrl` / `lemmyCommunity` / `lemmyNsfw` / `lemmyLanguageId` / `lemmyAltText`

### Slack
- `slackMarkdown` / `slackBlocks` / `slackMrkdwn` / `slackAltText`
- `slackFirstCommentMode` - `separate` (default) or `inline`

### Nostr
- `nostrKind` - `1`, `20`, `22`, `34235`, `30023`
- `nostrLongForm` - kind 30023

### Dev.to
- `devtoTags` / `devtoCanonicalUrl` / `devtoDescription` / `devtoMainImage` / `devtoSeries` / `devtoPublished`

### Hashnode
- `hashnodeTags` / `hashnodeOriginalArticleUrl` / `hashnodeSubtitle` / `hashnodeCoverImageUrl`
- `hashnodeDraft` / `hashnodeBody` (alias `content`)

### Whop
- `whopBody` / `whopPinned` / `whopIsMention` / `whopPaywallAmount` / `whopPaywallCurrency` / `whopAttachmentIds`

### Listmonk
- `listmonkContentType` / `listmonkSendAt` / `listmonkLists` / `listmonkTemplateId` / `listmonkMediaIds`

## Common Options

These options work across all upload methods:

| Option | Description |
|--------|-------------|
| `title` | Post title/caption (required) |
| `user` | Profile name (required) |
| `platforms` | Target platforms array (required) |
| `firstComment` | First comment to post |
| `tiktokFirstComment` | First comment for TikTok only (needs the `comments` capability) |
| `replyToId` | Publish as a reply to an existing post (X: tweet ID; Bluesky: post URL or AT-URI). Alias: `xReplyToId` |
| `altText` | Alt text for accessibility |
| `scheduledDate` | ISO date for scheduling |
| `timezone` | Timezone for scheduled date |
| `addToQueue` | Add to posting queue |
| `maxPostsPerSlot` | Max posts per queue slot (overrides profile setting) |
| `asyncUpload` | Process asynchronously (default: true) |
| `idempotencyKey` | Collapses duplicate uploads within 24h. Reuse the same value when retrying. Alias: `requestId` |
| `paidPartnership` | Sponsored post. Mapped to each network's native label (TikTok `brand_content_toggle`, YouTube `hasPaidProductPlacement`, X `paid_partnership`); Facebook and Pinterest also need `facebookSponsorId` / `pinterestSponsorId`. Networks without a label publish without it, with a warning. A network-specific field wins. TikTok's own switch: `tiktokDiscloseCommercial` with `tiktokYourBrand` / `tiktokBrandedContent` |

## Google Business Profile

Pass the target location on the upload itself. There is no separate "select a location" call — the API resolves the location per post.

```javascript
const { locations } = await client.getGoogleBusinessLocations('myprofile');

await client.upload('video.mp4', {
  user: 'myprofile',
  platforms: ['google_business'],
  title: 'Now open on Sundays',
  gbpLocationId: locations[0].name,   // "accounts/123/locations/456"
});
```

`gbpLocationId` is **required when the account has more than one location** — the API only auto-selects when exactly one exists. Beyond a standard post you can publish an event or an offer:

```javascript
await client.uploadText({
  user: 'myprofile',
  platforms: ['google_business'],
  title: 'Summer sale',
  gbpLocationId: locations[0].name,
  gbpTopicType: 'OFFER',
  gbpOfferCoupon: 'SUMMER25',
  gbpOfferRedeemUrl: 'https://example.com/redeem',
  gbpOfferTerms: 'One per customer',
});
```

Recurring EVENT/OFFER posts take `gbpRecurrence` (`DAILY`, `WEEKLY`, `MONTHLY`) with `gbpRecurrenceDays`, `gbpRecurrenceDayOfMonth` or `gbpRecurrenceWeekOccurrence` and `gbpRecurrenceEnd`; `gbpScheduledTime` uses Google's own scheduling; `gbpMultiMedia: true` with an array in `gbpMediaUrl` sends several photos (max 10); `gbpAlertType` is for ALERT posts. List, read, edit and delete the posts afterwards with `listGoogleBusinessPosts()`, `getGoogleBusinessPost()`, `editPost()` and `unpublishPost()`, or pin the location a profile publishes to with `pinGoogleBusinessLocation()`.

Also available: `gbpTopicType: 'EVENT'` with `gbpEventTitle` / `gbpEventStartDate` / `gbpEventStartTime` / `gbpEventEndDate` / `gbpEventEndTime`, a call-to-action via `gbpCtaType` + `gbpCtaUrl`, and `gbpMediaUrl` / `gbpMediaFormat`. `gbpLanguageCode` defaults to `en`. Offer aliases: `gbpCouponCode` → `gbpOfferCoupon`, `gbpRedeemUrl` → `gbpOfferRedeemUrl`, `gbpTerms` → `gbpOfferTerms`.

### Gallery photos

Set `gbpPostType` to publish straight into the location's photo gallery instead of creating a Local Post:

```javascript
await client.uploadPhotos(['storefront.jpg'], {
  user: 'myprofile',
  platforms: ['google_business'],
  gbpLocationId: locations[0].name,
  gbpPostType: 'GALLERY',        // MEDIA | PHOTO | GALLERY
  gbpMediaCategory: 'EXTERIOR',  // defaults to ADDITIONAL
});
```

Omitting `gbpPostType` (or sending any other value) keeps the existing Local Post behaviour. `gbpMediaCategory` accepts `COVER`, `PROFILE`, `LOGO`, `EXTERIOR`, `INTERIOR`, `PRODUCT`, `AT_WORK`, `FOOD_AND_DRINK`, `MENU`, `COMMON_AREA`, `ROOMS`, `TEAMS` and `ADDITIONAL`.

## Retrying an upload safely

An upload that times out may still have been accepted by the API. Retrying it without an idempotency key publishes the post a second time.

Pass the same `idempotencyKey` on every attempt and the API returns the original job instead of creating a new one:

```javascript
import { randomUUID } from 'crypto';

const idempotencyKey = randomUUID();   // generate ONCE, outside the retry loop

for (let attempt = 0; attempt < 3; attempt++) {
  try {
    return await client.upload('video.mp4', { user, platforms: ['tiktok'], title, idempotencyKey });
  } catch (err) {
    if (attempt === 2) throw err;
  }
}
```

Generating the key inside the loop defeats the mechanism: each attempt would look like a new upload.

## TypeScript Support

Full TypeScript support with comprehensive type definitions:

```typescript
import { UploadPost, UploadVideoOptions, UploadResponse } from 'upload-post';

const client = new UploadPost('YOUR_API_KEY');

const options: UploadVideoOptions = {
  title: 'My video',
  user: 'my-profile',
  platforms: ['tiktok', 'instagram'],
  tiktokPrivacyLevel: 'PUBLIC_TO_EVERYONE',
};

const response: UploadResponse = await client.upload('./video.mp4', options);
```

## Error Handling

```javascript
try {
  const response = await client.upload('./video.mp4', options);
  console.log('Upload successful:', response);
} catch (error) {
  console.error('Upload failed:', error.message);
  // Machine-readable details:
  console.error(error.status);     // HTTP status
  console.error(error.code);       // `code` / `error_code` of the body, e.g. 'TEAM_SEAT_SUSPENDED'
  console.error(error.reason);     // e.g. 'webhook_removed', 'webhook_subscriptions_disabled'
  console.error(error.errorType);  // `error_type` of the body, where the API sends one
  console.error(error.retryAfter); // seconds, on rate limits
  console.error(error.response);   // the full error body
}
```

`unpublishPost()` cannot delete Instagram posts (Meta only allows it through
Facebook Login, and Upload-Post connects Instagram with Instagram Login), TikTok
posts (no delete API) or Reddit posts: they fail with a 400 that says so.
Threads posts are deleted by their numeric media id (100 deletes per account and 24 h).

Error bodies differ by area of the API (`error_code`, `reason`, `code` or
`error_type`); the [error code catalogue](https://docs.upload-post.com) lists
them. Methods marked *not generally available* answer HTTP 503 (for example
`reason: 'webhook_subscriptions_disabled'` or `error_code: 'post_approvals_disabled'`)
until the feature is switched on for your account.

## Development: methods generated from the OpenAPI spec

`codegen/openapi.json` is a copy of the API's OpenAPI spec. Every operation in it
either has a hand-written method (listed in `codegen/sdk-map.json` under
`existing`), is left out on purpose (`excluded`, with the reason), or gets a
generated method from `codegen/generate.py` (Python 3, standard library only).
The SDK offers only what is switched on in production: operations that are off
there go in `excluded`, the ones production switched on although the spec still
marks them go in `available`, and `hidden_fields` / `descriptions` keep fields and
texts of features that are off out of the generated methods
(`test/production-switches.test.js` checks it):

```bash
cp <spec> codegen/openapi.json        # the API's openapi/openapi.json
python3 codegen/generate.py           # rewrites the generated parts of index.js, index.d.ts and this README
python3 codegen/generate.py --check   # fails if they are out of date
npm test
```

`test/openapi-coverage.test.js` fails when an operation of the spec has no
method, and calls every method to check it sends the HTTP method and path of its
operation. `test/upload-fields.test.js` fails when an upload drops a form field
the spec gives that endpoint. Generated code sits between `<openapi:...>`
markers: do not edit it by hand.

## Links

- [Upload-Post Website](https://www.upload-post.com)
- [API Documentation](https://docs.upload-post.com)
- [Dashboard](https://app.upload-post.com)
- [MCP Server](https://www.upload-post.com/mcp) — connect ChatGPT, Claude, Cursor and any AI agent ([source](https://github.com/Upload-Post/upload-post-mcp), [npm](https://www.npmjs.com/package/@upload-post/mcp))

## License

MIT

<!-- deployed 2026-03-16 17:49 UTC -->
