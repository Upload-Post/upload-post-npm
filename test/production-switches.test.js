// The SDK offers only what is switched on in production. Features that are
// built but off there (codegen/sdk-map.json "excluded", upload-fields NOT_SENT)
// must not reach the client: customers ask for them and they cannot be turned
// on for them. The ones switched on on 2026-11-25 (and the Threads permissions
// Meta approved, on 2026-12-18, and Instagram music on Reels) are sent here.

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import axios from 'axios';
import { UploadPost } from '../index.js';

const map = JSON.parse(fs.readFileSync(new URL('../codegen/sdk-map.json', import.meta.url)));
const shipped = ['index.js', 'index.d.ts', 'README.md']
  .map((f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n');

let sent;
beforeEach(() => {
  axios.defaults.adapter = async (config) => {
    sent = config;
    return { data: { success: true }, status: 200, statusText: 'OK', headers: {}, config };
  };
});

function formFields() {
  const body = sent.data.getBuffer().toString('utf8');
  const fields = {};
  for (const m of body.matchAll(/name="([^"]+)"\r\n\r\n([\s\S]*?)\r\n--/g)) (fields[m[1]] ||= []).push(m[2]);
  return fields;
}
const json = () => (typeof sent.data === 'string' ? JSON.parse(sent.data) : sent.data);
const client = () => new UploadPost('k');
const base = { user: 'u', title: 't' };

describe('what is off in production is not in the SDK', () => {
  test('no method for an excluded operation', () => {
    for (const id of Object.keys(map.excluded)) {
      assert.ok(!(id in UploadPost.OPENAPI_OPERATIONS), `${id} is in the operation table`);
      assert.ok(!(id in UploadPost.prototype), `${id} has a method`);
    }
  });

  for (const marker of [
    '/ads/meta', 'spark/authorize-post', 'tiktok_spark_scope_missing', 'authorization_days', 'authorizationDays', 'Spark Ads permission', 'instagram_mention_received', 'message_reactions', 'messaging_seen', 'messaging_referral', 'instagram_connection',
    'linkedin/reactions', 'member-analytics', 'tiktok/mentions', 'ad-authorization',
    'visitor-posts', 'whatsapp/flows', 'participant_ids', 'include_users',
    'ads/linkedin/audiences', 'LinkedinAdsAudiences', 'atched audience', 'linkedin_ads_disabled', 'facebookTags', '| /catalogs', 'terms/related', 'trends/keywords',
  ]) {
    test(`index.js, index.d.ts and README.md do not mention ${marker}`, () => {
      assert.ok(!shipped.includes(marker), marker);
    });
  }
});

describe('switched on in production on 2026-11-25', () => {
  test('Threads GIF, spoilers and ghost posts on a text post', async () => {
    await client().uploadText({
      ...base, platforms: ['threads'], threadsGifId: 'g1', threadsTextSpoilers: [{ offset: 0, length: 4 }], threadsGhostPost: true,
    });
    const f = formFields();
    assert.deepEqual(f.threads_gif_id, ['g1']);
    assert.deepEqual(f.threads_text_spoilers, ['[{"offset":0,"length":4}]']);
    assert.deepEqual(f.threads_ghost_post, ['true']);
  });

  test('Threads spoiler media on photos', async () => {
    await client().uploadPhotos(['https://example.com/a.jpg'], { ...base, platforms: ['threads'], threadsSpoilerMedia: true });
    assert.deepEqual(formFields().threads_spoiler_media, ['true']);
  });

  test('Facebook text post: place and backdating', async () => {
    await client().uploadText({
      ...base, platforms: ['facebook'], facebookPlaceId: 'p1', facebookBackdatedTime: '2024-01-02', facebookBackdatedTimeGranularity: 'day',
    });
    const f = formFields();
    assert.deepEqual(f.facebook_place_id, ['p1']);
    assert.deepEqual(f.facebook_backdated_time, ['2024-01-02']);
    assert.deepEqual(f.facebook_backdated_time_granularity, ['day']);
  });

  test('X video card and clip', async () => {
    await client().upload('https://example.com/v.mp4', {
      ...base, platforms: ['x'], xVideoTitle: 'T', xVideoCta: 'visit_site', xVideoCtaUrl: 'https://example.com',
    });
    let f = formFields();
    assert.deepEqual(f.x_video_title, ['T']);
    assert.deepEqual(f.x_video_cta, ['visit_site']);
    assert.deepEqual(f.x_video_cta_url, ['https://example.com']);
    await client().uploadText({ ...base, platforms: ['x'], xClipPostId: '9', xClipStartSeconds: 10, xClipEndSeconds: 30 });
    f = formFields();
    assert.deepEqual(f.x_clip_post_id, ['9']);
    assert.deepEqual(f.x_clip_start_seconds, ['10']);
    assert.deepEqual(f.x_clip_end_seconds, ['30']);
  });

  test('Instagram: a video through uploadPhotos takes the Reel fields', async () => {
    await client().uploadPhotos(['https://example.com/v.mp4'], {
      ...base, platforms: ['instagram'], instagramCoverUrl: 'https://example.com/c.jpg', instagramThumbOffset: 1500,
      instagramShareToFeed: false, instagramAudioName: 'Song',
    });
    const f = formFields();
    assert.deepEqual(f.cover_url, ['https://example.com/c.jpg']);
    assert.deepEqual(f.thumb_offset, ['1500']);
    assert.deepEqual(f.share_to_feed, ['false']);
    assert.deepEqual(f.audio_name, ['Song']);
  });

  test('createComment sends imageUrl', async () => {
    await client().createComment({ user: 'u', platform: 'tiktok', message: 'hi', postId: '1', imageUrl: 'https://example.com/a.jpg' });
    assert.equal(json().image_url, 'https://example.com/a.jpg');
  });

  test('getSuggestions trending with personalized', async () => {
    await client().getSuggestions({ user: 'u', platform: 'tiktok', type: 'trending', personalized: true });
    assert.equal(sent.params.type, 'trending');
    assert.equal(sent.params.personalized, 'true');
  });

  test('sendDm WhatsApp flow, carousel, location request and call button', async () => {
    await client().sendDm({
      platform: 'whatsapp', user: 'u', recipientId: '34600000000', message: 'Hi',
      flow: { flow_id: 'f1', cta: 'Open' }, locationRequest: true, carousel: [{ media_url: 'https://example.com/a.jpg', media_type: 'image' }],
      callButton: { display_text: 'Call' },
    });
    const body = json();
    assert.deepEqual(body.flow, { flow_id: 'f1', cta: 'Open' });
    assert.equal(body.location_request, true);
    assert.equal(body.carousel.length, 1);
    assert.deepEqual(body.call_button, { display_text: 'Call' });
  });

  test('generated methods for the switched-on operations', () => {
    for (const name of [
      'getFacebookInsights', 'listFacebookPageRatings', 'listFacebookPageTaggedPosts', 'listFacebookVideoCaptions',
      'updateFacebookVideoCaptions', 'readPinterestApi', 'postPinterestApi', 'patchPinterestApi', 'deletePinterestApi',
      'listThreadsGhostPosts', 'listInstagramStories', 'listInstagramTaggedMedia', 'editWhatsappTemplate',
      'listWhatsappBlockedUsers', 'blockWhatsappUsers', 'unblockWhatsappUsers', 'getWhatsappAutomation',
      'setWhatsappAutomation', 'getWhatsappNumber', 'updateWhatsappNumber', 'getWhatsappAnalytics',
      'enableWhatsappTemplateInsights', 'listWhatsappTemplateLibrary', 'getInstagramMessagingProfile',
      'setInstagramMessagingProfile', 'deleteInstagramMessagingProfile', 'getXMentions', 'readX', 'manageXLists',
    ]) {
      assert.equal(typeof UploadPost.prototype[name], 'function', name);
      assert.ok(!UploadPost.OPENAPI_OPERATIONS[name][2].na, `${name} is marked not generally available`);
    }
  });

  test('readX sends the kind in the path', async () => {
    await client().readX({ user: 'u', kind: 'search_recent', query: 'upload' });
    assert.match(sent.url, /\/uploadposts\/x\/read\/search_recent$/);
    assert.equal(sent.params.query, 'upload');
  });

  test('Instagram: top-level comment on an own post (no commentId)', async () => {
    await client().createComment({ user: 'u', platform: 'instagram', message: 'hi', postId: '1789' });
    const body = json();
    assert.equal(body.post_id, '1789');
    assert.ok(!('comment_id' in body));
  });

  test('Instagram ice breakers and persistent menu', async () => {
    await client().setInstagramMessagingProfile({ user: 'u', iceBreakers: [{ question: 'Hours?', payload: 'HOURS' }] });
    assert.equal(sent.method, 'post');
    assert.match(sent.url, /\/uploadposts\/dms\/instagram\/profile$/);
    assert.deepEqual(json().ice_breakers, [{ question: 'Hours?', payload: 'HOURS' }]);
    await client().deleteInstagramMessagingProfile({ user: 'u', fields: ['persistent_menu'], confirm: true });
    assert.equal(sent.method, 'delete');
    await client().getInstagramMessagingProfile({ user: 'u' });
    assert.equal(sent.method, 'get');
  });

  test('readX accepts reposts_of_me', async () => {
    await client().readX({ user: 'u', kind: 'reposts_of_me' });
    assert.match(sent.url, /\/uploadposts\/x\/read\/reposts_of_me$/);
  });
});

describe('Threads permissions switched on on 2026-12-18', () => {
  const ops = {
    searchThreadsLocations: [{ user: 'u', q: 'Madrid' }, 'get', /\/uploadposts\/threads\/locations$/, { user: 'u', q: 'Madrid' }],
    getThreadsLocation: [{ user: 'u', locationId: '123' }, 'get', /\/uploadposts\/threads\/locations\/123$/, { user: 'u' }],
    listThreadsMentions: [{ user: 'u', limit: 10 }, 'get', /\/uploadposts\/threads\/mentions$/, { user: 'u', limit: 10 }],
    searchThreadsPosts: [{ user: 'u', q: 'cats', searchType: 'RECENT', searchMode: 'TAG' }, 'get', /\/uploadposts\/threads\/search$/,
      { user: 'u', q: 'cats', search_type: 'RECENT', search_mode: 'TAG' }],
    listThreadsRecentSearches: [{ user: 'u' }, 'get', /\/uploadposts\/threads\/search\/recent$/, { user: 'u' }],
    lookupThreadsProfile: [{ user: 'u', username: 'threads' }, 'get', /\/uploadposts\/threads\/profiles\/threads$/, { user: 'u' }],
    listThreadsProfilePosts: [{ user: 'u', username: 'threads', limit: 5 }, 'get', /\/uploadposts\/threads\/profiles\/threads\/posts$/,
      { user: 'u', limit: 5 }],
    getThreadsGeoGatingEligibility: [{ user: 'u' }, 'get', /\/uploadposts\/threads\/geo-gating$/, { user: 'u' }],
    listThreadsPendingReplies: [{ user: 'u', postId: '1789', approvalStatus: 'pending' }, 'get', /\/uploadposts\/threads\/pending-replies$/,
      { user: 'u', post_id: '1789', approval_status: 'pending' }],
  };

  for (const [name, [options, method, url, params]] of Object.entries(ops)) {
    test(`${name} is generated, available and calls the API`, async () => {
      assert.ok(!(name in map.excluded), `${name} is still excluded`);
      assert.equal(typeof UploadPost.prototype[name], 'function', name);
      assert.ok(!UploadPost.OPENAPI_OPERATIONS[name][2].na, `${name} is marked not generally available`);
      await client()[name](options);
      assert.equal(sent.method, method);
      assert.match(sent.url, url);
      for (const [key, value] of Object.entries(params)) assert.equal(String(sent.params[key]), String(value), key);
    });
  }

  test('upload fields: place, Instagram Story share, reply approvals, geo-gating', async () => {
    await client().uploadText({
      ...base, platforms: ['threads'], threadsLocationId: '123', threadsShareToInstagram: true,
      threadsShareToInstagramDarkMode: true, threadsEnableReplyApprovals: true, threadsAllowlistedCountryCodes: ['US', 'CA'],
    });
    const f = formFields();
    assert.deepEqual(f.threads_location_id, ['123']);
    assert.deepEqual(f.threads_share_to_instagram, ['true']);
    assert.deepEqual(f.threads_share_to_instagram_dark_mode, ['true']);
    assert.deepEqual(f.threads_enable_reply_approvals, ['true']);
    assert.deepEqual(f.threads_allowlisted_country_codes, ['US,CA']);
    await client().uploadPhotos(['https://example.com/a.jpg'], {
      ...base, platforms: ['threads'], threads_location_id: '9', threadsAllowlistedCountryCodes: 'US,MX',
    });
    assert.deepEqual(formFields().threads_location_id, ['9']);
    assert.deepEqual(formFields().threads_allowlisted_country_codes, ['US,MX']);
    await client().upload('https://example.com/v.mp4', { ...base, platforms: ['threads'], threadsShareToInstagram: false });
    assert.deepEqual(formFields().threads_share_to_instagram, ['false']);
  });

  test('a Threads post and a Threads reply can be deleted', async () => {
    await client().unpublishPost({ user: 'u', platform: 'threads', postId: '1789' });
    assert.match(sent.url, /\/uploadposts\/posts\/unpublish$/);
    assert.deepEqual(json(), { platform: 'threads', user: 'u', post_id: '1789' });
    await client().deleteComment({ user: 'u', platform: 'threads', commentId: '1790' });
    assert.equal(sent.method, 'delete');
    assert.match(sent.url, /\/uploadposts\/comments\/delete$/);
    assert.deepEqual(json(), { platform: 'threads', user: 'u', comment_id: '1790' });
  });

  test('approve or ignore a pending Threads reply', async () => {
    for (const action of ['approve', 'ignore']) {
      await client().commentAction({ user: 'u', platform: 'threads', commentId: '1790', action });
      assert.match(sent.url, /\/uploadposts\/comments\/action$/);
      assert.deepEqual(json(), { platform: 'threads', user: 'u', comment_id: '1790', action });
    }
  });
});

describe('Instagram music on Reels switched on', () => {
  test('searchInstagramAudio: trending, search and one audio', async () => {
    await client().searchInstagramAudio('my-profile');
    assert.equal(sent.method, 'get');
    assert.match(sent.url, /\/uploadposts\/instagram\/audio$/);
    assert.deepEqual(sent.params, { profile: 'my-profile' });
    await client().searchInstagramAudio('my-profile', { audioType: 'original_sound', q: 'summer vibes' });
    assert.deepEqual(sent.params, { profile: 'my-profile', audio_type: 'original_sound', q: 'summer vibes' });
    await client().searchInstagramAudio('my-profile', { audioId: 1234567890123456 });
    assert.deepEqual(sent.params, { profile: 'my-profile', audio_id: '1234567890123456' });
  });

  test('upload sends the audio id and both volumes on an Instagram Reel', async () => {
    await client().upload('https://example.com/v.mp4', {
      ...base, platforms: ['instagram'], instagramMediaType: 'REELS',
      instagramAudioId: '1234567890123456', instagramAudioVolume: 80, instagramVideoVolume: 20,
    });
    const f = formFields();
    assert.deepEqual(f.instagram_audio_id, ['1234567890123456']);
    assert.deepEqual(f.instagram_audio_volume, ['80']);
    assert.deepEqual(f.instagram_video_volume, ['20']);
    await client().upload('https://example.com/v.mp4', { ...base, platforms: ['instagram'], instagram_audio_id: '42' });
    assert.deepEqual(formFields().instagram_audio_id, ['42']);
  });

  test('no audio fields when they are not set', async () => {
    await client().upload('https://example.com/v.mp4', { ...base, platforms: ['instagram'] });
    const f = formFields();
    assert.equal(f.instagram_audio_id, undefined);
    assert.equal(f.instagram_audio_volume, undefined);
    assert.equal(f.instagram_video_volume, undefined);
  });
});

describe('Instagram polls, comment prompts, paid partnership and reads switched on (2026-12-20)', () => {
  test('upload sends a poll and the paid partnership label on a Reel', async () => {
    await client().upload('https://example.com/v.mp4', {
      ...base, platforms: ['instagram'],
      instagramPoll: ['Yes', 'No'], instagramPollExtended: true,
      instagramPaidPartnership: true, instagramSponsorIds: ['17841400000000001', '17841400000000002'],
    });
    const f = formFields();
    assert.deepEqual(f.instagram_poll, ['["Yes","No"]']);
    assert.deepEqual(f.instagram_poll_extended, ['true']);
    assert.deepEqual(f.instagram_paid_partnership, ['true']);
    assert.deepEqual(f.instagram_sponsor_ids, ['["17841400000000001","17841400000000002"]']);
    assert.equal(f.instagram_comment_prompt, undefined);
  });

  test('uploadPhotos sends a comment prompt and snake_case aliases', async () => {
    await client().uploadPhotos(['https://example.com/a.jpg'], {
      ...base, platforms: ['instagram'], instagramCommentPrompt: true, instagram_sponsor_ids: '178414,178415',
    });
    const f = formFields();
    assert.deepEqual(f.instagram_comment_prompt, ['true']);
    assert.deepEqual(f.instagram_sponsor_ids, ['178414,178415']);
    assert.equal(f.instagram_poll, undefined);
    await client().uploadPhotos(['https://example.com/a.jpg'], {
      ...base, platforms: ['instagram'], instagramPoll: { option_a: 'A', option_b: 'B' },
    });
    assert.deepEqual(formFields().instagram_poll, ['{"option_a":"A","option_b":"B"}']);
  });

  test('no new Instagram fields when they are not set', async () => {
    await client().uploadPhotos(['https://example.com/a.jpg'], { ...base, platforms: ['instagram'] });
    const f = formFields();
    for (const field of ['instagram_poll', 'instagram_poll_extended', 'instagram_comment_prompt',
      'instagram_paid_partnership', 'instagram_sponsor_ids']) {
      assert.equal(f[field], undefined, field);
    }
  });

  test('getInstagramBusinessDiscovery', async () => {
    await client().getInstagramBusinessDiscovery('p', 'brand', { mediaLimit: 0, after: 'c1' });
    assert.equal(sent.method, 'get');
    assert.match(sent.url, /\/uploadposts\/instagram\/business-discovery$/);
    assert.deepEqual(sent.params, { profile: 'p', username: 'brand', media_limit: 0, after: 'c1' });
    await client().getInstagramBusinessDiscovery('p', 'brand');
    assert.deepEqual(sent.params, { profile: 'p', username: 'brand' });
  });

  test('collaboration invites: list, accept and decline', async () => {
    await client().listInstagramCollaborationInvites('p', { limit: 10 });
    assert.equal(sent.method, 'get');
    assert.match(sent.url, /\/uploadposts\/instagram\/collaboration-invites$/);
    assert.deepEqual(sent.params, { profile: 'p', limit: 10 });
    for (const accept of [true, false]) {
      await client().answerInstagramCollaborationInvite('p', 1790, accept);
      assert.equal(sent.method, 'post');
      assert.match(sent.url, /\/uploadposts\/instagram\/collaboration-invites$/);
      assert.deepEqual(sent.params, { profile: 'p' });
      assert.deepEqual(json(), { profile: 'p', media_id: '1790', accept });
    }
  });

  test('listInstagramCollaborativeMedia', async () => {
    await client().listInstagramCollaborativeMedia('p', { mediaId: 1790, after: 'c' });
    assert.match(sent.url, /\/uploadposts\/instagram\/collaborative-media$/);
    assert.deepEqual(sent.params, { profile: 'p', after: 'c', media_id: '1790' });
  });

  test('poll results, prompt answers and copyright check of one post', async () => {
    await client().getInstagramPollResults('p', '1790');
    assert.match(sent.url, /\/uploadposts\/instagram\/media\/1790\/poll$/);
    assert.deepEqual(sent.params, { profile: 'p' });
    await client().listInstagramPromptResponses('p', '1790', { limit: 25, after: 'x' });
    assert.match(sent.url, /\/uploadposts\/instagram\/media\/1790\/prompt-responses$/);
    assert.deepEqual(sent.params, { profile: 'p', limit: 25, after: 'x' });
    await client().getInstagramCopyrightCheck('p', '1790');
    assert.match(sent.url, /\/uploadposts\/instagram\/media\/1790\/copyright$/);
    assert.deepEqual(sent.params, { profile: 'p' });
  });
});
