import axios from 'axios';
import FormData from 'form-data';
import fs from 'fs';
import { createReadStream } from 'fs';

const API_BASE_URL = 'https://api.upload-post.com/api';

/**
 * Upload-Post API client
 * 
 * Supports uploading to: TikTok, Instagram, YouTube, LinkedIn, Facebook,
 * Pinterest, Threads, Reddit, Bluesky, X (Twitter), Discord, Telegram
 */
export class UploadPost {
  /**
   * @param {string} apiKey - Your API key from Upload-Post
   * @param {Object} [options] - Client options
   * @param {string} [options.actAsUser] - Team members only: email of the account
   *   owner to act on. Sent as the `X-Act-As-User` header on every request. If the
   *   owner's current plan no longer covers your team seat, requests fail with HTTP
   *   403 and `error.code === 'TEAM_SEAT_SUSPENDED'` until the owner upgrades or
   *   frees a seat.
   * @param {number} [options.timeout=60000] - Milliseconds a request may take
   *   before it fails with `error.code === 'ECONNABORTED'`. `0` = no limit.
   * @param {number} [options.uploadTimeout=600000] - The same for uploads and
   *   other requests that send or download a file (multipart bodies, file
   *   answers). A synchronous upload waits on the server before it answers and
   *   a big video takes minutes to send, so this one is longer. `0` = no limit.
   */
  constructor(apiKey, options = {}) {
    this.apiKey = apiKey;
    this.baseUrl = API_BASE_URL;
    this.actAsUser = options.actAsUser || null;
    this.timeout = UploadPost._timeoutOption(options.timeout, 60000);
    this.uploadTimeout = UploadPost._timeoutOption(options.uploadTimeout, 600000);
  }

  /** @private */
  static _timeoutOption(value, fallback) {
    const ms = Number(value);
    return value === undefined || value === null || !Number.isFinite(ms) || ms < 0 ? fallback : ms;
  }

  /**
   * Make an API request
   * @private
   */
  /**
   * An answer read as bytes that may be JSON or a file: the parsed JSON, the
   * text of a text file, or the file as a Buffer.
   */
  _decodeAnswer(response) {
    const { data } = response;
    if (!Buffer.isBuffer(data) && !(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data)) return data;
    const bytes = Buffer.from(data);
    const type = String(response.headers?.['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (type === 'application/json' || type.endsWith('+json')) {
      return bytes.length ? JSON.parse(bytes.toString('utf8')) : {};
    }
    if (type.startsWith('text/')) return bytes.toString('utf8');
    return bytes;
  }

  async _request(endpoint, method = 'GET', data = null, isFormData = false, extraHeaders = {}, requestConfig = {}) {
    const config = {
      method,
      url: `${this.baseUrl}${endpoint}`,
      headers: {
        'Authorization': `Apikey ${this.apiKey}`,
        'X-Upload-Post-Source': 'npm',
        ...(this.actAsUser ? { 'X-Act-As-User': this.actAsUser } : {}),
        ...extraHeaders,
      },
      maxContentLength: Infinity,
      maxBodyLength: Infinity
    };

    if (data) {
      if (isFormData) {
        config.headers = { ...config.headers, ...data.getHeaders() };
        config.data = data;
      } else if (method === 'GET') {
        config.params = data;
      } else {
        config.headers['Content-Type'] = 'application/json';
        config.data = data;
      }
    }

    // Query string on a request with a body, and file answers (generated methods).
    if (requestConfig.params) config.params = { ...(config.params || {}), ...requestConfig.params };
    if (requestConfig.responseType) config.responseType = requestConfig.responseType;
    // Without a timeout axios waits for ever on a connection that stalls.
    config.timeout = (isFormData || requestConfig.responseType) ? this.uploadTimeout : this.timeout;

    try {
      const response = await axios(config);
      if (requestConfig.decode) return this._decodeAnswer(response);
      return response.data;
    } catch (error) {
      let data = error.response?.data;
      // A file request (responseType arraybuffer) gets its JSON error as bytes.
      if (Buffer.isBuffer(data) || data instanceof ArrayBuffer) {
        const text = Buffer.from(data).toString('utf8');
        try { data = JSON.parse(text); } catch { data = text; }
      }
      const apiError = typeof data?.error === 'string' ? data.error : undefined;
      const message = data?.message || data?.detail || apiError || error.message;
      const err = new Error(`Upload-Post API error: ${message}`);
      // Machine-readable details, so callers can branch on the code instead of
      // parsing the message (e.g. TEAM_SEAT_SUSPENDED, bluesky_dm_scope_missing,
      // webhook_subscription_failed, linkedin_comment_not_found).
      err.status = error.response?.status;
      // No response at all (DNS, timeout): keep the network code (ECONNABORTED...).
      err.code = (data && (data.code || data.error_code)) || (error.response ? undefined : error.code);
      err.errorCode = data?.error_code;
      err.reason = data?.reason;
      err.errorType = data?.error_type;
      const retryAfter = error.response?.headers?.['retry-after'];
      if (retryAfter !== undefined) err.retryAfter = Number(retryAfter);
      err.response = data;
      throw err;
    }
  }

  /**
   * The API collapses two uploads carrying the same key within 24 hours into a
   * single post. Retrying an upload without one publishes it twice.
   * @private
   */
  _idempotencyHeaders(options) {
    const key = options.idempotencyKey || options.requestId;
    return key ? { 'Idempotency-Key': String(key) } : {};
  }

  /**
   * A required value that goes in the URL path, encoded. An empty one would
   * send `/undefined` (or drop the segment), so it fails before the request.
   * @private
   */
  _pathParam(name, value) {
    if (value === undefined || value === null || String(value).trim() === '') {
      throw new Error(`Upload-Post: ${name} is required`);
    }
    return encodeURIComponent(String(value));
  }

  /**
   * First defined alias. Upload option keys are camelCase; a few fields also
   * accept the snake_case name the API uses.
   * @private
   */
  _pick(options, ...keys) {
    for (const key of keys) {
      if (options[key] !== undefined) return options[key];
    }
  }

  /**
   * Append a whitelist field. Objects/arrays go as JSON; booleans and numbers
   * as strings. Empty strings are omitted.
   * @private
   */
  _appendField(form, field, value) {
    if (value === undefined || value === null) return;
    if (typeof value === 'boolean' || typeof value === 'number') {
      form.append(field, String(value));
      return;
    }
    if (Array.isArray(value)) {
      form.append(field, JSON.stringify(value));
      return;
    }
    if (typeof value === 'object' && typeof value.pipe !== 'function' && !Buffer.isBuffer(value)) {
      form.append(field, JSON.stringify(value));
      return;
    }
    if (value === '') return;
    form.append(field, value);
  }

  /**
   * Local path becomes a file stream; http(s) URLs and other values pass through.
   * @private
   */
  _appendFileField(form, field, value) {
    if (value === undefined || value === null || value === '') return;
    if (typeof value === 'string') {
      const lower = value.toLowerCase();
      if (lower.startsWith('http://') || lower.startsWith('https://') || !fs.existsSync(value)) {
        form.append(field, value);
      } else {
        form.append(field, createReadStream(value));
      }
      return;
    }
    form.append(field, value);
  }

  /**
   * Repeat `field[]` once per item (carousel titles, alt-text lists, …).
   * @private
   */
  _appendRepeated(form, field, value) {
    if (value === undefined || value === null || value === '') return;
    const items = Array.isArray(value) ? value : [value];
    for (const item of items) {
      if (item === undefined || item === null || item === '') continue;
      form.append(field, typeof item === 'object' ? JSON.stringify(item) : String(item));
    }
  }

  /**
   * Add common upload parameters to form
   * @private
   */
  _addCommonParams(form, options) {
    form.append('user', options.user);
    if (options.title) form.append('title', options.title);

    // Platforms
    const platforms = Array.isArray(options.platforms) ? options.platforms : [options.platforms];
    platforms.forEach(p => form.append('platform[]', p));

    // Optional common parameters
    if (options.firstComment) form.append('first_comment', options.firstComment);
    // Reply to an existing post (X: tweet ID; Bluesky: post URL or AT-URI). The
    // API has always accepted `reply_to_id`; the SDK simply never mapped it.
    const replyToId = options.replyToId || options.xReplyToId || options.blueskyReplyToId;
    if (replyToId) form.append('reply_to_id', replyToId);
    if (options.altText) form.append('alt_text', options.altText);
    if (options.scheduledDate) form.append('scheduled_date', options.scheduledDate);
    if (options.timezone) form.append('timezone', options.timezone);
    if (options.addToQueue !== undefined) form.append('add_to_queue', String(options.addToQueue));
    if (options.maxPostsPerSlot !== undefined) form.append('max_posts_per_slot', String(options.maxPostsPerSlot));
    if (options.asyncUpload !== undefined) form.append('async_upload', String(options.asyncUpload));
    // AI auto-generation of native per-platform copy from the media (fills blank fields)
    // Sponsored / paid-partnership post, mapped by the API to each network's
    // native label (TikTok brand_content_toggle, YouTube hasPaidProductPlacement,
    // X paid_partnership; Facebook and Pinterest also need their sponsor id).
    // A network-specific field wins over it.
    this._appendField(form, 'paid_partnership', this._pick(options, 'paidPartnership', 'paid_partnership'));

    // Platform-specific title overrides
    if (options.blueskyTitle) form.append('bluesky_title', options.blueskyTitle);
    if (options.instagramTitle) form.append('instagram_title', options.instagramTitle);
    if (options.facebookTitle) form.append('facebook_title', options.facebookTitle);
    if (options.tiktokTitle) form.append('tiktok_title', options.tiktokTitle);
    if (options.linkedinTitle) form.append('linkedin_title', options.linkedinTitle);
    if (options.xTitle) form.append('x_title', options.xTitle);
    if (options.youtubeTitle) form.append('youtube_title', options.youtubeTitle);
    if (options.pinterestTitle) form.append('pinterest_title', options.pinterestTitle);
    if (options.threadsTitle) form.append('threads_title', options.threadsTitle);
    this._appendField(form, 'telegram_title', this._pick(options, 'telegramTitle', 'telegram_title'));
    // New credential-based platforms
    if (options.slackTitle) form.append('slack_title', options.slackTitle);
    if (options.mastodonTitle) form.append('mastodon_title', options.mastodonTitle);
    if (options.nostrTitle) form.append('nostr_title', options.nostrTitle);
    if (options.lemmyTitle) form.append('lemmy_title', options.lemmyTitle);
    if (options.devtoTitle) form.append('devto_title', options.devtoTitle);
    if (options.hashnodeTitle) form.append('hashnode_title', options.hashnodeTitle);
    if (options.wordpressTitle) form.append('wordpress_title', options.wordpressTitle);
    if (options.whopTitle) form.append('whop_title', options.whopTitle);
    if (options.listmonkTitle) form.append('listmonk_title', options.listmonkTitle);

    // Platform-specific description overrides
    if (options.description) form.append('description', options.description);
    if (options.linkedinDescription) form.append('linkedin_description', options.linkedinDescription);
    if (options.youtubeDescription) form.append('youtube_description', options.youtubeDescription);
    if (options.facebookDescription) form.append('facebook_description', options.facebookDescription);
    if (options.tiktokDescription) form.append('tiktok_description', options.tiktokDescription);
    if (options.pinterestDescription) form.append('pinterest_description', options.pinterestDescription);
    // Instagram caption: instagram_description > instagram_title (unless a copy
    // of title with a description sent) > description > title; never joined.
    this._appendField(form, 'instagram_description', this._pick(options, 'instagramDescription', 'instagram_description'));

    // Platform-specific first comment overrides
    if (options.instagramFirstComment) form.append('instagram_first_comment', options.instagramFirstComment);
    if (options.facebookFirstComment) form.append('facebook_first_comment', options.facebookFirstComment);
    if (options.xFirstComment) form.append('x_first_comment', options.xFirstComment);
    if (options.threadsFirstComment) form.append('threads_first_comment', options.threadsFirstComment);
    if (options.youtubeFirstComment) form.append('youtube_first_comment', options.youtubeFirstComment);
    if (options.redditFirstComment) form.append('reddit_first_comment', options.redditFirstComment);
    if (options.blueskyFirstComment) form.append('bluesky_first_comment', options.blueskyFirstComment);
    if (options.linkedinFirstComment) form.append('linkedin_first_comment', options.linkedinFirstComment);
    // TikTok takes a first comment like everyone else. It needs the `comments`
    // capability on the connection: without it the post still publishes and the
    // response carries a warning instead of the comment.
    if (options.tiktokFirstComment) form.append('tiktok_first_comment', options.tiktokFirstComment);
    this._appendField(form, 'telegram_first_comment', this._pick(options, 'telegramFirstComment', 'telegram_first_comment'));

    if (options.firstCommentMedia) {
      const mediaItems = Array.isArray(options.firstCommentMedia) ? options.firstCommentMedia : [options.firstCommentMedia];
      for (const mediaItem of mediaItems) {
        if (typeof mediaItem === 'string') {
          if (mediaItem.toLowerCase().startsWith('http://') || mediaItem.toLowerCase().startsWith('https://')) {
            form.append('first_comment_media[]', mediaItem);
          } else {
            if (fs.existsSync(mediaItem)) {
              form.append('first_comment_media[]', createReadStream(mediaItem));
            }
          }
        } else if (mediaItem && Buffer.isBuffer(mediaItem.buffer) && mediaItem.filename) {
          // A URL downloaded by _withFirstCommentFiles().
          form.append('first_comment_media[]', mediaItem.buffer, { filename: mediaItem.filename, contentType: mediaItem.contentType });
        } else if (Buffer.isBuffer(mediaItem)) {
          form.append('first_comment_media[]', mediaItem, { filename: 'image.jpg' });
        } else {
          form.append('first_comment_media[]', mediaItem);
        }
      }
    }
  }

  /**
   * The API takes first comment images (`first_comment_media[]`) as files only: a
   * URL in that field was ignored without a word. URLs in `firstCommentMedia` are
   * downloaded here and sent as files; a URL that cannot be downloaded fails the
   * upload with an error that says which one, instead of publishing without it.
   * @private
   */
  async _withFirstCommentFiles(options) {
    if (!options || !options.firstCommentMedia) return options;
    const items = Array.isArray(options.firstCommentMedia) ? options.firstCommentMedia : [options.firstCommentMedia];
    const isUrl = (v) => typeof v === 'string' && /^https?:\/\//i.test(v);
    if (!items.some(isUrl)) return options;
    const resolved = [];
    for (const item of items) {
      if (!isUrl(item)) {
        resolved.push(item);
        continue;
      }
      let response;
      try {
        // Plain request: no API key or Upload-Post headers go to a third-party host.
        response = await axios.get(item, { responseType: 'arraybuffer', timeout: 60000, maxContentLength: 50 * 1024 * 1024, headers: {} });
      } catch (error) {
        throw new Error(`Upload-Post: could not download firstCommentMedia ${item} (${error.message}). `
          + 'The API takes first comment images as files: pass a local path or a Buffer instead.');
      }
      const name = decodeURIComponent(new URL(item).pathname.split('/').pop() || '') || 'image.jpg';
      const contentType = String(response.headers?.['content-type'] || '').split(';')[0] || undefined;
      resolved.push({ buffer: Buffer.from(response.data), filename: name, contentType });
    }
    return { ...options, firstCommentMedia: resolved };
  }

  /**
   * Add TikTok-specific parameters
   * @private
   */
  _addTiktokParams(form, options, isVideo = true) {
    // [form field, option key, "flag" when the value is a boolean/number sent as
    // soon as it is defined, "text" when an empty value means "not set"].
    //
    // The shared block is shared on purpose: the backend reads privacy_level and
    // post_mode on both /upload and /upload_photos, and TikTok's photo endpoint
    // also accepts the music track id, the location pair and is_ai_generated.
    // Gating them behind isVideo made photo carousels always publish as
    // PUBLIC_TO_EVERYONE / DIRECT_POST and unable to carry music or a location.
    //
    // The music/location/cover/draft fields need the matching capability on the
    // connection (see `capabilities` on the TikTok account returned by
    // listUsers() / GET /api/uploadposts/users). Without it the field is ignored,
    // the post still publishes, and the response carries a per-field `warnings`
    // entry.
    const shared = [
      ['disable_comment', 'tiktokDisableComment', 'flag'],
      ['brand_content_toggle', 'brandContentToggle', 'flag'],
      ['brand_organic_toggle', 'brandOrganicToggle', 'flag'],
      ['privacy_level', 'tiktokPrivacyLevel', 'text'],
      ['tiktok_music_id', 'tiktokMusicId', 'text'],
      ['tiktok_location_id', 'tiktokLocationId', 'text'],
      ['tiktok_location_name', 'tiktokLocationName', 'text'],
      ['tiktok_is_ai_generated', 'tiktokIsAiGenerated', 'flag'],
    ];
    // Video-only: TikTok's photo contract takes the track id alone, with no
    // volume or trim, and has no custom cover.
    const videoOnly = [
      ['disable_duet', 'tiktokDisableDuet', 'flag'],
      ['disable_stitch', 'tiktokDisableStitch', 'flag'],
      ['cover_timestamp', 'tiktokCoverTimestamp', 'flag'],
      ['is_aigc', 'tiktokIsAigc', 'flag'],
      ['tiktok_music_volume', 'tiktokMusicVolume', 'flag'],
      ['tiktok_music_start', 'tiktokMusicStart', 'flag'],
      ['tiktok_music_end', 'tiktokMusicEnd', 'flag'],
      ['tiktok_original_sound_volume', 'tiktokOriginalSoundVolume', 'flag'],
      ['tiktok_cover_image_url', 'tiktokCoverImageUrl', 'text'],
    ];
    const photoOnly = [
      ['auto_add_music', 'tiktokAutoAddMusic', 'flag'],
      ['photo_cover_index', 'tiktokPhotoCoverIndex', 'flag'],
    ];

    for (const [field, key, kind] of shared.concat(isVideo ? videoOnly : photoOnly)) {
      const value = options[key];
      if (kind === 'flag' ? value === undefined : !value) continue;
      form.append(field, String(value));
    }
    // TikTok's "Disclose post content" switch and its two kinds (your own brand,
    // branded content for a third party).
    this._appendField(form, 'disclose_commercial', this._pick(options, 'tiktokDiscloseCommercial', 'discloseCommercial', 'disclose_commercial'));
    this._appendField(form, 'your_brand', this._pick(options, 'tiktokYourBrand', 'yourBrand', 'your_brand'));
    this._appendField(form, 'branded_content', this._pick(options, 'tiktokBrandedContent', 'brandedContent', 'branded_content'));

    // Draft: postMode MEDIA_UPLOAD and tiktokUploadToDraft are the same draft.
    // Pass both through (camelCase and snake_case). Do not collapse them.
    const postMode = this._pick(options, 'tiktokPostMode', 'postMode', 'post_mode');
    if (postMode) form.append('post_mode', String(postMode));
    const uploadToDraft = this._pick(
      options,
      'tiktokUploadToDraft', 'uploadToDraft', 'tiktok_upload_to_draft', 'upload_to_draft'
    );
    if (uploadToDraft !== undefined) form.append('tiktok_upload_to_draft', String(uploadToDraft));

    if (isVideo) {
      const adsOnly = this._pick(options, 'tiktokIsAdsOnly', 'isAdsOnly', 'tiktok_is_ads_only', 'is_ads_only');
      if (adsOnly !== undefined) form.append('tiktok_is_ads_only', String(adsOnly));
      const tto = this._pick(options, 'tiktokTtoInviteLink', 'ttoInviteLink', 'tiktok_tto_invite_link', 'tto_invite_link');
      if (tto) form.append('tiktok_tto_invite_link', String(tto));
    }
  }

  /**
   * Add Instagram-specific parameters
   * @private
   */
  _addInstagramParams(form, options, isVideo = true) {
    if (options.instagramMediaType) form.append('media_type', options.instagramMediaType);
    if (options.instagramCollaborators) form.append('collaborators', options.instagramCollaborators);
    if (options.instagramUserTags) form.append('user_tags', options.instagramUserTags);
    if (options.instagramLocationId) form.append('location_id', options.instagramLocationId);
    // AI-content label. The API field is the generic is_ai_generated, which other
    // platforms in the same post also read (it is the same media).
    this._appendField(form, 'is_ai_generated', this._pick(options, 'instagramIsAiGenerated', 'isAiGenerated', 'is_ai_generated'));
    // Newer Instagram connection: a poll or a comment prompt in the caption (feed
    // posts, carousels and Reels; not Stories) and the "Paid partnership" label.
    this._appendField(form, 'instagram_poll', this._pick(options, 'instagramPoll', 'instagram_poll'));
    this._appendField(form, 'instagram_poll_extended', this._pick(options, 'instagramPollExtended', 'instagram_poll_extended'));
    this._appendField(form, 'instagram_comment_prompt', this._pick(options, 'instagramCommentPrompt', 'instagram_comment_prompt'));
    this._appendField(form, 'instagram_paid_partnership', this._pick(options, 'instagramPaidPartnership', 'instagram_paid_partnership'));
    this._appendField(form, 'instagram_sponsor_ids', this._pick(options, 'instagramSponsorIds', 'instagram_sponsor_ids'));

    if (isVideo) {
      if (options.instagramShareToFeed !== undefined) form.append('share_to_feed', String(options.instagramShareToFeed));
      // Trial Reels: TRIAL_REELS_SHARE_TO_FOLLOWERS_IF_LIKED or TRIAL_REELS_DONT_SHARE_TO_FOLLOWERS.
      this._appendField(form, 'share_mode', this._pick(options, 'instagramShareMode', 'share_mode'));
      if (options.instagramCoverUrl) {
        const coverVal = options.instagramCoverUrl;
        if (typeof coverVal === 'string' && (coverVal.toLowerCase().startsWith('http://') || coverVal.toLowerCase().startsWith('https://'))) {
          form.append('cover_url', coverVal);
        } else if (typeof coverVal === 'string') {
          form.append('cover_image', createReadStream(coverVal));
        } else {
          form.append('cover_image', coverVal);
        }
      }
      if (options.instagramAudioName) form.append('audio_name', options.instagramAudioName);
      if (options.instagramThumbOffset) form.append('thumb_offset', options.instagramThumbOffset);
      // Music from Instagram's library on a Reel: the audio_id of searchInstagramAudio().
      this._appendField(form, 'instagram_audio_id', this._pick(options, 'instagramAudioId', 'instagram_audio_id'));
      this._appendField(form, 'instagram_audio_volume', this._pick(options, 'instagramAudioVolume', 'instagram_audio_volume'));
      this._appendField(form, 'instagram_video_volume', this._pick(options, 'instagramVideoVolume', 'instagram_video_volume'));
    } else {
      this._appendField(form, 'instagram_alt_text', this._pick(options, 'instagramAltText', 'instagram_alt_text'));
      // A single video posted through /upload_photos is published as a Reel and
      // takes the Reel's cover (a URL), thumbnail offset, feed sharing and audio name.
      const coverUrl = this._pick(options, 'instagramCoverUrl', 'cover_url');
      if (typeof coverUrl === 'string' && /^https?:\/\//i.test(coverUrl)) form.append('cover_url', coverUrl);
      this._appendField(form, 'thumb_offset', this._pick(options, 'instagramThumbOffset', 'thumb_offset'));
      this._appendField(form, 'share_to_feed', this._pick(options, 'instagramShareToFeed', 'share_to_feed'));
      this._appendField(form, 'audio_name', this._pick(options, 'instagramAudioName', 'audio_name'));
    }
  }

  /**
   * Add YouTube-specific parameters
   * @private
   */
  _addYoutubeParams(form, options) {
    if (options.youtubeTags) {
      const tags = Array.isArray(options.youtubeTags) ? options.youtubeTags : options.youtubeTags.split(',').map(t => t.trim());
      tags.forEach(tag => form.append('tags[]', tag));
    }
    if (options.youtubeCategoryId) form.append('categoryId', options.youtubeCategoryId);
    if (options.youtubePrivacyStatus) form.append('privacyStatus', options.youtubePrivacyStatus);
    if (options.youtubeEmbeddable !== undefined) form.append('embeddable', String(options.youtubeEmbeddable));
    if (options.youtubeLicense) form.append('license', options.youtubeLicense);
    if (options.youtubePublicStatsViewable !== undefined) form.append('publicStatsViewable', String(options.youtubePublicStatsViewable));
    if (options.youtubeThumbnailUrl) form.append('thumbnail_url', options.youtubeThumbnailUrl);
    // Custom thumbnail as a file (local path, stream or Buffer); youtubeThumbnailUrl takes a URL.
    const thumbnail = this._pick(options, 'youtubeThumbnail', 'thumbnail');
    if (thumbnail && this._isUploadValue(thumbnail)) {
      if (typeof thumbnail === 'string') form.append('thumbnail', createReadStream(thumbnail));
      else if (Buffer.isBuffer(thumbnail)) form.append('thumbnail', thumbnail, { filename: 'thumbnail.jpg' });
      else form.append('thumbnail', thumbnail);
    }
    if (options.youtubeSelfDeclaredMadeForKids !== undefined) form.append('selfDeclaredMadeForKids', String(options.youtubeSelfDeclaredMadeForKids));
    if (options.youtubeContainsSyntheticMedia !== undefined) form.append('containsSyntheticMedia', String(options.youtubeContainsSyntheticMedia));
    if (options.youtubeDefaultLanguage) form.append('defaultLanguage', options.youtubeDefaultLanguage);
    if (options.youtubeDefaultAudioLanguage) form.append('defaultAudioLanguage', options.youtubeDefaultAudioLanguage);
    if (options.youtubeAllowedCountries) form.append('allowedCountries', options.youtubeAllowedCountries);
    if (options.youtubeBlockedCountries) form.append('blockedCountries', options.youtubeBlockedCountries);
    if (options.youtubeHasPaidProductPlacement !== undefined) form.append('hasPaidProductPlacement', String(options.youtubeHasPaidProductPlacement));
    if (options.youtubeRecordingDate) form.append('recordingDate', options.youtubeRecordingDate);
    if (options.youtubeNotifySubscribers !== undefined) form.append('youtube_notify_subscribers', String(options.youtubeNotifySubscribers));
    if (options.youtubePublishAt) form.append('youtube_publish_at', options.youtubePublishAt);
    // Translated title/description per language ({ es: { title, description } }) and the
    // brand partner channel id (UC…) for creator-initiated brand partner access.
    this._appendField(form, 'youtube_localizations', this._pick(options, 'youtubeLocalizations', 'youtube_localizations'));
    this._appendField(form, 'youtube_brand_partner', this._pick(options, 'youtubeBrandPartner', 'youtube_brand_partner'));
    if (options.youtubePlaylistId) {
      const playlistIds = Array.isArray(options.youtubePlaylistId)
        ? options.youtubePlaylistId.join(',')
        : options.youtubePlaylistId;
      form.append('youtube_playlist_id', playlistIds);
    }
    if (options.youtubeSubtitles && Array.isArray(options.youtubeSubtitles)) {
      options.youtubeSubtitles.forEach((sub, idx) => {
        if (sub.language) {
          form.append(`youtube_subtitle_language_${idx}`, sub.language);
          if (sub.name) form.append(`youtube_subtitle_name_${idx}`, sub.name);
          if (sub.file) {
            // file can be a string path or a ReadableStream
            if (typeof sub.file === 'string') {
              form.append(`youtube_subtitle_file_${idx}`, createReadStream(sub.file));
            } else {
              form.append(`youtube_subtitle_file_${idx}`, sub.file);
            }
          } else if (sub.url) {
            form.append(`youtube_subtitle_file_${idx}`, sub.url);
          }
        }
      });
    }
  }

  /**
   * Add LinkedIn-specific parameters
   * @private
   */
  _addLinkedinParams(form, options, isText = false) {
    if (options.linkedinVisibility) form.append('visibility', options.linkedinVisibility);
    if (options.targetLinkedinPageId) form.append('target_linkedin_page_id', options.targetLinkedinPageId);
    if (isText && (options.linkedinLinkUrl || options.linkUrl)) {
      form.append('linkedin_link_url', options.linkedinLinkUrl || options.linkUrl);
    }
    this._appendField(form, 'linkedin_alt_text', this._pick(options, 'linkedinAltText', 'linkedin_alt_text'));
    this._appendField(form, 'linkedin_disable_reshare', this._pick(options, 'linkedinDisableReshare', 'linkedin_disable_reshare'));
    this._appendField(form, 'linkedin_link_title', this._pick(options, 'linkedinLinkTitle', 'linkedin_link_title'));
    this._appendField(form, 'linkedin_link_description', this._pick(options, 'linkedinLinkDescription', 'linkedin_link_description'));
    this._appendField(form, 'linkedin_thumbnail_alt_text', this._pick(options, 'linkedinThumbnailAltText', 'linkedin_thumbnail_alt_text'));
    this._appendField(form, 'linkedin_target_geo_locations', this._pick(options, 'linkedinTargetGeoLocations', 'linkedin_target_geo_locations'));
    this._appendField(form, 'linkedin_target_industries', this._pick(options, 'linkedinTargetIndustries', 'linkedin_target_industries'));
    this._appendField(form, 'linkedin_target_seniorities', this._pick(options, 'linkedinTargetSeniorities', 'linkedin_target_seniorities'));
    this._appendField(form, 'linkedin_target_job_functions', this._pick(options, 'linkedinTargetJobFunctions', 'linkedin_target_job_functions'));
    this._appendField(form, 'linkedin_target_staff_count_ranges', this._pick(options, 'linkedinTargetStaffCountRanges', 'linkedin_target_staff_count_ranges'));
    this._appendField(form, 'linkedin_target_interface_locales', this._pick(options, 'linkedinTargetInterfaceLocales', 'linkedin_target_interface_locales'));
    this._appendField(form, 'linkedin_target_degrees', this._pick(options, 'linkedinTargetDegrees', 'linkedin_target_degrees'));
    this._appendField(form, 'linkedin_target_fields_of_study', this._pick(options, 'linkedinTargetFieldsOfStudy', 'linkedin_target_fields_of_study'));
    this._appendField(form, 'linkedin_target_organizations', this._pick(options, 'linkedinTargetOrganizations', 'linkedin_target_organizations'));
    this._appendField(form, 'linkedin_target_entities', this._pick(options, 'linkedinTargetEntities', 'linkedin_target_entities'));
    this._appendField(form, 'linkedin_target_check_audience', this._pick(options, 'linkedinTargetCheckAudience', 'linkedin_target_check_audience'));
    this._appendFileField(form, 'linkedin_subtitles', this._pick(options, 'linkedinSubtitles', 'linkedin_subtitles'));
    this._appendField(form, 'linkedin_subtitles_url', this._pick(options, 'linkedinSubtitlesUrl', 'linkedin_subtitles_url'));
    this._appendField(form, 'linkedin_subtitles_text', this._pick(options, 'linkedinSubtitlesText', 'linkedin_subtitles_text'));
  }

  /**
   * Add Facebook-specific parameters
   * @private
   */
  _addFacebookParams(form, options, isVideo = false, isText = false) {
    if (options.facebookPageId) form.append('facebook_page_id', options.facebookPageId);

    this._appendField(form, 'facebook_place_id', this._pick(options, 'facebookPlaceId', 'facebook_place_id'));
    this._appendField(form, 'facebook_targeting', this._pick(options, 'facebookTargeting', 'facebook_targeting'));
    this._appendField(form, 'facebook_feed_targeting', this._pick(options, 'facebookFeedTargeting', 'facebook_feed_targeting'));
    // Branded content tag: the sponsor's Facebook Page id (not on Reels/Stories).
    this._appendField(form, 'facebook_sponsor_id', this._pick(options, 'facebookSponsorId', 'facebook_sponsor_id'));

    if (isVideo) {
      if (options.facebookVideoState) form.append('video_state', options.facebookVideoState);
      if (options.facebookMediaType) form.append('facebook_media_type', options.facebookMediaType);
      // Reel over 90 s: 'video' (default, published whole as a Page video) or 'trim' (cut to 90 s, stays a Reel).
      this._appendField(form, 'facebook_long_reel', this._pick(options, 'facebookLongReel', 'facebook_long_reel'));
      if (options.thumbnailUrl) form.append('thumbnail_url', options.thumbnailUrl);
      this._appendField(form, 'facebook_is_ai_generated', this._pick(options, 'facebookIsAiGenerated', 'facebook_is_ai_generated'));
      this._appendField(form, 'facebook_unpublished_content_type', this._pick(options, 'facebookUnpublishedContentType', 'facebook_unpublished_content_type'));
      this._appendField(form, 'facebook_no_story', this._pick(options, 'facebookNoStory', 'facebook_no_story'));
      this._appendField(form, 'facebook_secret', this._pick(options, 'facebookSecret', 'facebook_secret'));
      this._appendField(form, 'facebook_collaborators', this._pick(options, 'facebookCollaborators', 'facebook_collaborators'));
    }

    if (!isVideo && !isText) {
      this._appendField(form, 'facebook_alt_text', this._pick(options, 'facebookAltText', 'facebook_alt_text'));
      // POSTS (default) or STORIES for a Page photo story.
      this._appendField(form, 'facebook_media_type', this._pick(options, 'facebookMediaType', 'facebook_media_type'));
    }

    if (isText && options.facebookLinkUrl) {
      form.append('facebook_link_url', options.facebookLinkUrl);
    }
    if (isText) {
      this._appendField(form, 'facebook_call_to_action', this._pick(options, 'facebookCallToAction', 'facebook_call_to_action'));
      this._appendField(form, 'facebook_child_attachments', this._pick(options, 'facebookChildAttachments', 'facebook_child_attachments'));
      this._appendField(form, 'facebook_multi_share_end_card', this._pick(options, 'facebookMultiShareEndCard', 'facebook_multi_share_end_card'));
      // Backdate the Page post: a past Unix time or ISO 8601 date, with an
      // optional granularity (year|month|day|hour|minute).
      this._appendField(form, 'facebook_backdated_time', this._pick(options, 'facebookBackdatedTime', 'facebook_backdated_time'));
      this._appendField(form, 'facebook_backdated_time_granularity', this._pick(options, 'facebookBackdatedTimeGranularity', 'facebook_backdated_time_granularity'));
    }
  }

  /**
   * Add Pinterest-specific parameters
   * @private
   */
  _addPinterestParams(form, options, isVideo = false) {
    if (options.pinterestBoardId) form.append('pinterest_board_id', options.pinterestBoardId);
    if (options.pinterestAltText) form.append('pinterest_alt_text', options.pinterestAltText);
    if (options.pinterestLink) form.append('pinterest_link', options.pinterestLink);
    this._appendField(form, 'pinterest_board_section_id', this._pick(options, 'pinterestBoardSectionId', 'pinterest_board_section_id'));
    this._appendField(form, 'pinterest_ai_disclosures', this._pick(options, 'pinterestAiDisclosures', 'pinterest_ai_disclosures'));
    this._appendField(form, 'pinterest_sponsor_id', this._pick(options, 'pinterestSponsorId', 'pinterest_sponsor_id'));

    if (!isVideo) {
      this._appendRepeated(form, 'pinterest_carousel_titles[]', this._pick(options, 'pinterestCarouselTitles', 'pinterest_carousel_titles'));
      this._appendRepeated(form, 'pinterest_carousel_descriptions[]', this._pick(options, 'pinterestCarouselDescriptions', 'pinterest_carousel_descriptions'));
      this._appendRepeated(form, 'pinterest_carousel_links[]', this._pick(options, 'pinterestCarouselLinks', 'pinterest_carousel_links'));
      this._appendField(form, 'pinterest_carousel_index', this._pick(options, 'pinterestCarouselIndex', 'pinterest_carousel_index'));
    }

    if (isVideo) {
      if (options.pinterestCoverImageUrl) form.append('pinterest_cover_image_url', options.pinterestCoverImageUrl);
      if (options.pinterestCoverImageContentType) form.append('pinterest_cover_image_content_type', options.pinterestCoverImageContentType);
      if (options.pinterestCoverImageData) form.append('pinterest_cover_image_data', options.pinterestCoverImageData);
      if (options.pinterestCoverImageKeyFrameTime !== undefined) form.append('pinterest_cover_image_key_frame_time', options.pinterestCoverImageKeyFrameTime);
    }
  }

  /**
   * Add X (Twitter) specific parameters
   * @private
   */
  _addXParams(form, options, isText = false, isVideo = false) {
    if (options.xReplySettings && options.xReplySettings !== 'everyone') form.append('reply_settings', options.xReplySettings);
    if (options.xNullcast !== undefined) form.append('nullcast', String(options.xNullcast));
    if (options.xQuoteTweetId) form.append('quote_tweet_id', options.xQuoteTweetId);
    if (options.xGeoPlaceId) form.append('geo_place_id', options.xGeoPlaceId);
    if (options.xForSuperFollowersOnly !== undefined) form.append('for_super_followers_only', String(options.xForSuperFollowersOnly));
    if (options.xCommunityId) form.append('community_id', options.xCommunityId);
    if (options.xShareWithFollowers !== undefined) form.append('share_with_followers', String(options.xShareWithFollowers));
    if (options.xDirectMessageDeepLink) form.append('direct_message_deep_link', options.xDirectMessageDeepLink);
    if (options.xLongTextAsPost !== undefined) form.append('x_long_text_as_post', String(options.xLongTextAsPost));
    this._appendField(form, 'x_paid_partnership', this._pick(options, 'xPaidPartnership', 'x_paid_partnership'));
    // Users who may not reply (with replyToId): an array, or comma-separated.
    const excludeReply = this._pick(options, 'xExcludeReplyUserIds', 'excludeReplyUserIds', 'exclude_reply_user_ids');
    if (Array.isArray(excludeReply)) excludeReply.forEach((id) => form.append('exclude_reply_user_ids[]', String(id)));
    else this._appendField(form, 'exclude_reply_user_ids', excludeReply);

    if (!isText) {
      if (options.xTaggedUserIds) {
        const ids = Array.isArray(options.xTaggedUserIds) ? options.xTaggedUserIds : options.xTaggedUserIds.split(',').map(t => t.trim());
        ids.forEach(id => form.append('tagged_user_ids[]', id));
      }
      if (options.xPlaceId) form.append('place_id', options.xPlaceId);
      if (options.xThreadImageLayout) form.append('x_thread_image_layout', options.xThreadImageLayout);
      this._appendField(form, 'x_alt_text', this._pick(options, 'xAltText', 'x_alt_text'));
      this._appendField(form, 'x_subtitles_url', this._pick(options, 'xSubtitlesUrl', 'x_subtitles_url'));
      this._appendField(form, 'x_subtitles', this._pick(options, 'xSubtitles', 'x_subtitles'));
      this._appendField(form, 'x_subtitles_language', this._pick(options, 'xSubtitlesLanguage', 'x_subtitles_language'));
      this._appendField(form, 'x_subtitles_name', this._pick(options, 'xSubtitlesName', 'x_subtitles_name'));
      // AI-media disclosure (X "made_with_ai"); is_ai_generated is the cross-platform alias.
      this._appendField(form, 'made_with_ai', this._pick(options, 'xMadeWithAi', 'madeWithAi', 'made_with_ai', 'isAiGenerated', 'is_ai_generated'));
      if (isVideo) {
        // Video card title/description and call to action.
        for (const [field, key] of [
          ['x_video_title', 'xVideoTitle'],
          ['x_video_description', 'xVideoDescription'],
          ['x_video_cta', 'xVideoCta'],
          ['x_video_cta_url', 'xVideoCtaUrl'],
          ['x_video_cta_app_store_id', 'xVideoCtaAppStoreId'],
          ['x_video_cta_ipad_app_store_id', 'xVideoCtaIpadAppStoreId'],
          ['x_video_cta_play_store_id', 'xVideoCtaPlayStoreId'],
        ]) {
          this._appendField(form, field, this._pick(options, key, field));
        }
      }
    } else {
      if (options.xPostUrl) form.append('post_url', options.xPostUrl);
      if (options.xCardUri) form.append('card_uri', options.xCardUri);

      // Poll options
      if (options.xPollOptions) {
        const pollOpts = Array.isArray(options.xPollOptions) ? options.xPollOptions : options.xPollOptions.split(',').map(t => t.trim());
        pollOpts.forEach(opt => form.append('poll_options[]', opt));
        if (options.xPollDuration) form.append('poll_duration', options.xPollDuration);
        if (options.xPollReplySettings) form.append('poll_reply_settings', options.xPollReplySettings);
      }
      this._appendField(form, 'x_article_title', this._pick(options, 'xArticleTitle', 'x_article_title'));
      this._appendField(form, 'x_article_body', this._pick(options, 'xArticleBody', 'x_article_body'));
      this._appendField(form, 'x_article_content_state', this._pick(options, 'xArticleContentState', 'x_article_content_state'));
      this._appendField(form, 'x_article_draft', this._pick(options, 'xArticleDraft', 'x_article_draft'));
      this._appendFileField(form, 'x_article_cover_media', this._pick(options, 'xArticleCoverMedia', 'x_article_cover_media'));
      // Clip of the video of another post of the account.
      this._appendField(form, 'x_clip_post_id', this._pick(options, 'xClipPostId', 'x_clip_post_id'));
      this._appendField(form, 'x_clip_start_seconds', this._pick(options, 'xClipStartSeconds', 'x_clip_start_seconds'));
      this._appendField(form, 'x_clip_end_seconds', this._pick(options, 'xClipEndSeconds', 'x_clip_end_seconds'));
    }
  }

  /**
   * Add Threads-specific parameters
   * @private
   */
  _addThreadsParams(form, options) {
    if (options.threadsLongTextAsPost !== undefined) form.append('threads_long_text_as_post', String(options.threadsLongTextAsPost));
    if (options.threadsThreadMediaLayout) form.append('threads_thread_media_layout', options.threadsThreadMediaLayout);
    if (options.threadsTopicTag) form.append('threads_topic_tag', options.threadsTopicTag);
    this._appendField(form, 'threads_reply_control', this._pick(options, 'threadsReplyControl', 'threads_reply_control'));
    this._appendField(form, 'threads_alt_text', this._pick(options, 'threadsAltText', 'threads_alt_text'));
    this._appendField(form, 'threads_reply_to_id', this._pick(options, 'threadsReplyToId', 'threads_reply_to_id'));
    this._appendField(form, 'threads_quote_post_id', this._pick(options, 'threadsQuotePostId', 'threads_quote_post_id'));
    this._appendField(form, 'threads_link_attachment', this._pick(options, 'threadsLinkAttachment', 'threads_link_attachment'));
    this._appendField(form, 'threads_poll_options', this._pick(options, 'threadsPollOptions', 'threads_poll_options'));
    this._appendField(form, 'threads_auto_publish_text', this._pick(options, 'threadsAutoPublishText', 'threads_auto_publish_text'));
    // GIF (GIPHY id) and ghost posts are for text posts; spoiler media for
    // image, video and carousel posts; text spoilers for any post.
    for (const [field, key] of [
      ['threads_gif_id', 'threadsGifId'],
      ['threads_spoiler_media', 'threadsSpoilerMedia'],
      ['threads_text_spoilers', 'threadsTextSpoilers'],
      ['threads_ghost_post', 'threadsGhostPost'],
      // Location tag, share to the Instagram Story, reply approvals.
      ['threads_location_id', 'threadsLocationId'],
      ['threads_share_to_instagram', 'threadsShareToInstagram'],
      ['threads_share_to_instagram_dark_mode', 'threadsShareToInstagramDarkMode'],
      ['threads_enable_reply_approvals', 'threadsEnableReplyApprovals'],
      // "AI info" label, on text, image, video and carousel posts.
      ['threads_is_made_with_ai', 'threadsIsMadeWithAi'],
    ]) {
      this._appendField(form, field, this._pick(options, key, field));
    }
    // Geo-gating: the API reads comma-separated country codes ("US,CA").
    const countries = this._pick(options, 'threadsAllowlistedCountryCodes', 'threads_allowlisted_country_codes');
    this._appendField(form, 'threads_allowlisted_country_codes', Array.isArray(countries) ? countries.join(',') : countries);
  }

  /**
   * Add Google Business Profile parameters
   *
   * gbpLocationId is required for accounts with more than one location; the API
   * only auto-selects when exactly one location exists.
   *
   * gbpPostType switches the call from the default Local Post to a gallery
   * photo upload (MEDIA / PHOTO / GALLERY). Any other value, or omitting it,
   * keeps the Local Post behaviour.
   * @private
   */
  _addGoogleBusinessParams(form, options) {
    if (options.gbpLocationId) form.append('gbp_location_id', options.gbpLocationId);
    if (options.gbpPostType) form.append('gbp_post_type', String(options.gbpPostType).toUpperCase());
    if (options.gbpMediaCategory) form.append('gbp_media_category', String(options.gbpMediaCategory).toUpperCase());
    if (options.gbpTopicType) form.append('gbp_topic_type', String(options.gbpTopicType).toUpperCase());
    // One URL, or several (photos only, with gbpMultiMedia) as gbp_media_url[].
    if (Array.isArray(options.gbpMediaUrl)) this._appendRepeated(form, 'gbp_media_url[]', options.gbpMediaUrl);
    else if (options.gbpMediaUrl) form.append('gbp_media_url', options.gbpMediaUrl);
    if (options.gbpMediaFormat) form.append('gbp_media_format', String(options.gbpMediaFormat).toUpperCase());
    if (options.gbpCtaType) form.append('gbp_cta_type', String(options.gbpCtaType).toUpperCase());
    if (options.gbpCtaUrl) form.append('gbp_cta_url', options.gbpCtaUrl);
    if (options.gbpEventTitle) form.append('gbp_event_title', options.gbpEventTitle);
    if (options.gbpEventStartDate) form.append('gbp_event_start_date', options.gbpEventStartDate);
    if (options.gbpEventStartTime) form.append('gbp_event_start_time', options.gbpEventStartTime);
    if (options.gbpEventEndDate) form.append('gbp_event_end_date', options.gbpEventEndDate);
    if (options.gbpEventEndTime) form.append('gbp_event_end_time', options.gbpEventEndTime);
    if (options.gbpOfferCoupon) form.append('gbp_offer_coupon', options.gbpOfferCoupon);
    if (options.gbpOfferRedeemUrl) form.append('gbp_offer_redeem_url', options.gbpOfferRedeemUrl);
    if (options.gbpOfferTerms) form.append('gbp_offer_terms', options.gbpOfferTerms);
    this._appendField(form, 'gbp_language_code', this._pick(options, 'gbpLanguageCode', 'gbp_language_code'));
    this._appendField(form, 'gbp_coupon_code', this._pick(options, 'gbpCouponCode', 'gbp_coupon_code'));
    this._appendField(form, 'gbp_redeem_url', this._pick(options, 'gbpRedeemUrl', 'gbp_redeem_url'));
    this._appendField(form, 'gbp_terms', this._pick(options, 'gbpTerms', 'gbp_terms'));
    for (const [field, key] of [
      ['gbp_alert_type', 'gbpAlertType'],
      ['gbp_upload_to_gallery', 'gbpUploadToGallery'],
      ['gbp_multi_media', 'gbpMultiMedia'],
      ['gbp_recurrence', 'gbpRecurrence'],
      ['gbp_recurrence_days', 'gbpRecurrenceDays'],
      ['gbp_recurrence_day_of_month', 'gbpRecurrenceDayOfMonth'],
      ['gbp_recurrence_week_occurrence', 'gbpRecurrenceWeekOccurrence'],
      ['gbp_recurrence_end', 'gbpRecurrenceEnd'],
      ['gbp_scheduled_time', 'gbpScheduledTime'],
    ]) {
      this._appendField(form, field, this._pick(options, key, field));
    }
  }

  /**
   * Add Reddit-specific parameters
   * @private
   */
  _addRedditParams(form, options, isText = false) {
    if (options.redditSubreddit) form.append('subreddit', options.redditSubreddit);
    if (options.redditFlairId) form.append('flair_id', options.redditFlairId);
    if (isText && (options.redditLinkUrl || options.linkUrl)) {
      form.append('reddit_link_url', options.redditLinkUrl || options.linkUrl);
    }
    this._appendField(form, 'reddit_nsfw', this._pick(options, 'redditNsfw', 'reddit_nsfw'));
    this._appendField(form, 'reddit_spoiler', this._pick(options, 'redditSpoiler', 'reddit_spoiler'));
    this._appendField(form, 'reddit_resubmit', this._pick(options, 'redditResubmit', 'reddit_resubmit'));
    this._appendField(form, 'reddit_send_replies', this._pick(options, 'redditSendReplies', 'reddit_send_replies'));
    this._appendField(form, 'reddit_flair_text', this._pick(options, 'redditFlairText', 'reddit_flair_text'));
    this._appendField(form, 'reddit_title', this._pick(options, 'redditTitle', 'reddit_title'));
    this._appendField(form, 'reddit_gallery_captions', this._pick(options, 'redditGalleryCaptions', 'reddit_gallery_captions'));
    this._appendField(form, 'reddit_gallery_urls', this._pick(options, 'redditGalleryUrls', 'reddit_gallery_urls'));
  }

  /**
   * Add Bluesky-specific parameters
   * @private
   */
  _addBlueskyParams(form, options) {
    this._appendField(form, 'bluesky_alt_text', this._pick(options, 'blueskyAltText', 'bluesky_alt_text'));
    this._appendField(form, 'bluesky_langs', this._pick(options, 'blueskyLangs', 'bluesky_langs'));
    this._appendField(form, 'bluesky_labels', this._pick(options, 'blueskyLabels', 'bluesky_labels'));
    this._appendField(form, 'bluesky_gallery', this._pick(options, 'blueskyGallery', 'bluesky_gallery'));
    this._appendField(form, 'bluesky_threadgate', this._pick(options, 'blueskyThreadgate', 'bluesky_threadgate', 'blueskyReplySettings', 'bluesky_reply_settings'));
    this._appendField(form, 'bluesky_postgate', this._pick(options, 'blueskyPostgate', 'bluesky_postgate', 'blueskyQuoteSettings', 'bluesky_quote_settings'));
    this._appendField(form, 'bluesky_quote_uri', this._pick(options, 'blueskyQuoteUri', 'bluesky_quote_uri', 'blueskyQuoteId', 'bluesky_quote_id', 'blueskyQuoteUrl', 'bluesky_quote_url'));
    for (const [field, key] of [
      ['bluesky_tags', 'blueskyTags'],
      ['bluesky_created_at', 'blueskyCreatedAt'],
      ['bluesky_thread_overflow', 'blueskyThreadOverflow'],
      ['bluesky_gif_as_video', 'blueskyGifAsVideo'],
      ['bluesky_captions', 'blueskyCaptions'],
      ['bluesky_video_presentation', 'blueskyVideoPresentation'],
    ]) {
      this._appendField(form, field, this._pick(options, key, field));
    }
  }

  /**
   * Add Discord-specific parameters
   * @private
   */
  _addDiscordParams(form, options) {
    this._appendField(form, 'discord_thread_id', this._pick(options, 'discordThreadId', 'discord_thread_id'));
    this._appendField(form, 'discord_thread_name', this._pick(options, 'discordThreadName', 'discord_thread_name'));
    this._appendField(form, 'discord_applied_tags', this._pick(options, 'discordAppliedTags', 'discord_applied_tags'));
    this._appendField(form, 'discord_embeds', this._pick(options, 'discordEmbeds', 'discord_embeds'));
    this._appendField(form, 'discord_username', this._pick(options, 'discordUsername', 'discord_username'));
    this._appendField(form, 'discord_avatar_url', this._pick(options, 'discordAvatarUrl', 'discord_avatar_url'));
    this._appendField(form, 'discord_allowed_mentions', this._pick(options, 'discordAllowedMentions', 'discord_allowed_mentions'));
    this._appendField(form, 'discord_alt_text', this._pick(options, 'discordAltText', 'discord_alt_text'));
    this._appendField(form, 'discord_flags', this._pick(options, 'discordFlags', 'discord_flags'));
    this._appendField(form, 'discord_tts', this._pick(options, 'discordTts', 'discord_tts'));
    this._appendField(form, 'discord_poll', this._pick(options, 'discordPoll', 'discord_poll'));
    this._appendField(form, 'discord_max_file_mb', this._pick(options, 'discordMaxFileMb', 'discord_max_file_mb'));
  }

  /**
   * Add Telegram-specific parameters
   * @private
   */
  _addTelegramParams(form, options) {
    this._appendField(form, 'telegram_parse_mode', this._pick(options, 'telegramParseMode', 'telegram_parse_mode'));
    this._appendField(form, 'telegram_message_thread_id', this._pick(options, 'telegramMessageThreadId', 'telegram_message_thread_id'));
    this._appendField(form, 'telegram_disable_notification', this._pick(options, 'telegramDisableNotification', 'telegram_disable_notification'));
    this._appendField(form, 'telegram_protect_content', this._pick(options, 'telegramProtectContent', 'telegram_protect_content'));
    this._appendField(form, 'telegram_has_spoiler', this._pick(options, 'telegramHasSpoiler', 'telegram_has_spoiler'));
    this._appendField(form, 'telegram_link_preview', this._pick(options, 'telegramLinkPreview', 'telegram_link_preview'));
    this._appendField(form, 'telegram_reply_markup', this._pick(options, 'telegramReplyMarkup', 'telegram_reply_markup'));
    this._appendField(form, 'telegram_caption_overflow', this._pick(options, 'telegramCaptionOverflow', 'telegram_caption_overflow'));
    this._appendField(form, 'telegram_as_document', this._pick(options, 'telegramAsDocument', 'telegram_as_document'));
    this._appendField(form, 'telegram_media_urls', this._pick(options, 'telegramMediaUrls', 'telegram_media_urls'));
    // Bot API 10.4 options. JSON objects keep Telegram's own shape
    // (ReplyParameters, LinkPreviewOptions, MessageEntity, InputPollOption...).
    for (const [field, key] of [
      ['telegram_pin', 'telegramPin'],
      ['telegram_pin_notify', 'telegramPinNotify'],
      ['telegram_poll', 'telegramPoll'],
      ['telegram_location', 'telegramLocation'],
      ['telegram_venue', 'telegramVenue'],
      ['telegram_contact', 'telegramContact'],
      ['telegram_dice', 'telegramDice'],
      ['telegram_game_short_name', 'telegramGameShortName'],
      ['telegram_rich_message', 'telegramRichMessage'],
      ['telegram_reply_to_message_id', 'telegramReplyToMessageId'],
      ['telegram_reply_quote', 'telegramReplyQuote'],
      ['telegram_reply_parameters', 'telegramReplyParameters'],
      ['telegram_link_preview_options', 'telegramLinkPreviewOptions'],
      ['telegram_entities', 'telegramEntities'],
      ['telegram_caption_entities', 'telegramCaptionEntities'],
      ['telegram_show_caption_above_media', 'telegramShowCaptionAboveMedia'],
      ['telegram_first_comment_as_reply', 'telegramFirstCommentAsReply'],
      ['telegram_direct_messages_topic_id', 'telegramDirectMessagesTopicId'],
      ['telegram_suggested_post_parameters', 'telegramSuggestedPostParameters'],
      ['telegram_ephemeral_message_parameters', 'telegramEphemeralMessageParameters'],
      ['telegram_message_effect_id', 'telegramMessageEffectId'],
      ['telegram_send_by_url', 'telegramSendByUrl'],
      ['telegram_send_as', 'telegramSendAs'],
      ['telegram_paid_star_count', 'telegramPaidStarCount'],
      ['telegram_paid_payload', 'telegramPaidPayload'],
      ['telegram_start_timestamp', 'telegramStartTimestamp'],
      ['telegram_disable_content_type_detection', 'telegramDisableContentTypeDetection'],
      ['telegram_performer', 'telegramPerformer'],
      ['telegram_title_audio', 'telegramTitleAudio'],
      ['telegram_duration', 'telegramDuration'],
      ['telegram_length', 'telegramLength'],
      ['telegram_emoji', 'telegramEmoji'],
      ['telegram_allow_paid_broadcast', 'telegramAllowPaidBroadcast'],
      ['telegram_send_title', 'telegramSendTitle'],
    ]) {
      this._appendField(form, field, this._pick(options, key, field));
    }
    // Files (local path, stream or Buffer) or URLs / file_ids.
    for (const [field, key] of [
      ['telegram_cover', 'telegramCover'],
      ['telegram_thumbnail', 'telegramThumbnail'],
      ['telegram_live_photo_photo', 'telegramLivePhotoPhoto'],
    ]) {
      this._appendFileField(form, field, this._pick(options, key, field));
    }
  }

  /**
   * Add Mastodon-specific parameters
   * @private
   */
  _addMastodonParams(form, options) {
    this._appendField(form, 'mastodon_visibility', this._pick(options, 'mastodonVisibility', 'mastodon_visibility'));
    this._appendField(form, 'mastodon_sensitive', this._pick(options, 'mastodonSensitive', 'mastodon_sensitive'));
    this._appendField(form, 'mastodon_spoiler_text', this._pick(options, 'mastodonSpoilerText', 'mastodon_spoiler_text'));
    this._appendField(form, 'mastodon_language', this._pick(options, 'mastodonLanguage', 'mastodon_language'));
    this._appendField(form, 'mastodon_alt_text', this._pick(options, 'mastodonAltText', 'mastodon_alt_text'));
    this._appendField(form, 'mastodon_poll_options', this._pick(options, 'mastodonPollOptions', 'mastodon_poll_options'));
    this._appendField(form, 'mastodon_poll_expires_in', this._pick(options, 'mastodonPollExpiresIn', 'mastodon_poll_expires_in'));
    this._appendField(form, 'mastodon_poll_multiple', this._pick(options, 'mastodonPollMultiple', 'mastodon_poll_multiple'));
    this._appendField(form, 'mastodon_scheduled_at', this._pick(options, 'mastodonScheduledAt', 'mastodon_scheduled_at'));
  }

  /**
   * Add WordPress-specific parameters
   * @private
   */
  _addWordpressParams(form, options) {
    this._appendField(form, 'wordpress_status', this._pick(options, 'wordpressStatus', 'wordpress_status'));
    this._appendField(form, 'wordpress_date', this._pick(options, 'wordpressDate', 'wordpress_date'));
    this._appendField(form, 'wordpress_categories', this._pick(options, 'wordpressCategories', 'wordpress_categories'));
    this._appendField(form, 'wordpress_tags', this._pick(options, 'wordpressTags', 'wordpress_tags'));
    this._appendField(form, 'wordpress_excerpt', this._pick(options, 'wordpressExcerpt', 'wordpress_excerpt'));
    this._appendField(form, 'wordpress_slug', this._pick(options, 'wordpressSlug', 'wordpress_slug'));
    this._appendField(form, 'wordpress_alt_text', this._pick(options, 'wordpressAltText', 'wordpress_alt_text'));
    this._appendField(form, 'wordpress_media_caption', this._pick(options, 'wordpressMediaCaption', 'wordpress_media_caption'));
    this._appendField(form, 'wordpress_block_format', this._pick(options, 'wordpressBlockFormat', 'wordpress_block_format'));
  }

  /**
   * Add Lemmy-specific parameters
   * @private
   */
  _addLemmyParams(form, options) {
    this._appendField(form, 'lemmy_url', this._pick(options, 'lemmyUrl', 'lemmy_url'));
    this._appendField(form, 'lemmy_community', this._pick(options, 'lemmyCommunity', 'lemmy_community'));
    this._appendField(form, 'lemmy_nsfw', this._pick(options, 'lemmyNsfw', 'lemmy_nsfw'));
    this._appendField(form, 'lemmy_language_id', this._pick(options, 'lemmyLanguageId', 'lemmy_language_id'));
    this._appendField(form, 'lemmy_alt_text', this._pick(options, 'lemmyAltText', 'lemmy_alt_text'));
  }

  /**
   * Add Slack-specific parameters
   * @private
   */
  _addSlackParams(form, options) {
    this._appendField(form, 'slack_markdown', this._pick(options, 'slackMarkdown', 'slack_markdown'));
    this._appendField(form, 'slack_blocks', this._pick(options, 'slackBlocks', 'slack_blocks'));
    this._appendField(form, 'slack_mrkdwn', this._pick(options, 'slackMrkdwn', 'slack_mrkdwn'));
    this._appendField(form, 'slack_alt_text', this._pick(options, 'slackAltText', 'slack_alt_text'));
    this._appendField(form, 'slack_first_comment_mode', this._pick(options, 'slackFirstCommentMode', 'slack_first_comment_mode'));
  }

  /**
   * Add Nostr-specific parameters
   * @private
   */
  _addNostrParams(form, options) {
    this._appendField(form, 'nostr_kind', this._pick(options, 'nostrKind', 'nostr_kind'));
    this._appendField(form, 'nostr_long_form', this._pick(options, 'nostrLongForm', 'nostr_long_form'));
  }

  /**
   * Add Dev.to-specific parameters
   * @private
   */
  _addDevtoParams(form, options) {
    this._appendField(form, 'devto_tags', this._pick(options, 'devtoTags', 'devto_tags'));
    this._appendField(form, 'devto_canonical_url', this._pick(options, 'devtoCanonicalUrl', 'devto_canonical_url'));
    this._appendField(form, 'devto_description', this._pick(options, 'devtoDescription', 'devto_description'));
    this._appendField(form, 'devto_main_image', this._pick(options, 'devtoMainImage', 'devto_main_image'));
    this._appendField(form, 'devto_series', this._pick(options, 'devtoSeries', 'devto_series'));
    this._appendField(form, 'devto_published', this._pick(options, 'devtoPublished', 'devto_published'));
  }

  /**
   * Add Hashnode-specific parameters
   * @private
   */
  _addHashnodeParams(form, options) {
    this._appendField(form, 'hashnode_tags', this._pick(options, 'hashnodeTags', 'hashnode_tags'));
    this._appendField(form, 'hashnode_original_article_url', this._pick(options, 'hashnodeOriginalArticleUrl', 'hashnode_original_article_url'));
    this._appendField(form, 'hashnode_subtitle', this._pick(options, 'hashnodeSubtitle', 'hashnode_subtitle'));
    this._appendField(form, 'hashnode_cover_image_url', this._pick(options, 'hashnodeCoverImageUrl', 'hashnode_cover_image_url'));
    this._appendField(form, 'hashnode_draft', this._pick(options, 'hashnodeDraft', 'hashnode_draft'));
    this._appendField(form, 'hashnode_body', this._pick(options, 'hashnodeBody', 'hashnode_body', 'content'));
  }

  /**
   * Add Whop-specific parameters
   * @private
   */
  _addWhopParams(form, options) {
    this._appendField(form, 'whop_body', this._pick(options, 'whopBody', 'whop_body'));
    this._appendField(form, 'whop_pinned', this._pick(options, 'whopPinned', 'whop_pinned'));
    this._appendField(form, 'whop_is_mention', this._pick(options, 'whopIsMention', 'whop_is_mention'));
    this._appendField(form, 'whop_paywall_amount', this._pick(options, 'whopPaywallAmount', 'whop_paywall_amount'));
    this._appendField(form, 'whop_paywall_currency', this._pick(options, 'whopPaywallCurrency', 'whop_paywall_currency'));
    this._appendField(form, 'whop_attachment_ids', this._pick(options, 'whopAttachmentIds', 'whop_attachment_ids'));
  }

  /**
   * Add Listmonk-specific parameters
   * @private
   */
  _addListmonkParams(form, options) {
    this._appendField(form, 'listmonk_content_type', this._pick(options, 'listmonkContentType', 'listmonk_content_type'));
    this._appendField(form, 'listmonk_send_at', this._pick(options, 'listmonkSendAt', 'listmonk_send_at'));
    this._appendField(form, 'listmonk_lists', this._pick(options, 'listmonkLists', 'listmonk_lists'));
    this._appendField(form, 'listmonk_template_id', this._pick(options, 'listmonkTemplateId', 'listmonk_template_id'));
    this._appendField(form, 'listmonk_media_ids', this._pick(options, 'listmonkMediaIds', 'listmonk_media_ids'));
  }

  /**
   * Credential-channel and Bluesky helpers. Called from every upload verb so
   * unlisted fields are not dropped when those platforms are in `platforms`.
   * @private
   */
  _addCredentialPlatformParams(form, options) {
    const platforms = Array.isArray(options.platforms) ? options.platforms : [options.platforms];
    if (platforms.includes('bluesky')) this._addBlueskyParams(form, options);
    if (platforms.includes('discord')) this._addDiscordParams(form, options);
    if (platforms.includes('telegram')) this._addTelegramParams(form, options);
    if (platforms.includes('mastodon')) this._addMastodonParams(form, options);
    if (platforms.includes('wordpress')) this._addWordpressParams(form, options);
    if (platforms.includes('lemmy')) this._addLemmyParams(form, options);
    if (platforms.includes('slack')) this._addSlackParams(form, options);
    if (platforms.includes('nostr')) this._addNostrParams(form, options);
    if (platforms.includes('devto')) this._addDevtoParams(form, options);
    if (platforms.includes('hashnode')) this._addHashnodeParams(form, options);
    if (platforms.includes('whop')) this._addWhopParams(form, options);
    if (platforms.includes('listmonk')) this._addListmonkParams(form, options);
  }

  /**
   * Upload a video to social media platforms
   * 
   * @param {string} videoPathOrUrl - Path to video file or video URL
   * @param {Object} options - Upload options
   * @param {string} options.title - Video title/caption
   * @param {string} options.user - User identifier (profile name)
   * @param {string[]} options.platforms - Target platforms (tiktok, instagram, youtube, linkedin, facebook, pinterest, threads, bluesky, x, discord, telegram)
   * @param {string} [options.description] - Video description
   * @param {string} [options.firstComment] - First comment to post
   * @param {string} [options.scheduledDate] - ISO date for scheduling (e.g., "2024-12-25T10:00:00Z")
   * @param {string} [options.timezone] - Timezone for scheduled date (e.g., "Europe/Madrid")
   * @param {boolean} [options.addToQueue] - Add to posting queue instead of immediate post
   * @param {boolean} [options.asyncUpload=true] - Process upload asynchronously
   * 
   * TikTok options:
   * @param {string} [options.tiktokPrivacyLevel] - PUBLIC_TO_EVERYONE, MUTUAL_FOLLOW_FRIENDS, FOLLOWER_OF_CREATOR, SELF_ONLY. TikTok decides per account which of these are available (a private account has no PUBLIC_TO_EVERYONE); asking for another one fails with error_code tiktok_privacy_unavailable listing the allowed ones. Omit it to keep the account's own default.
   * @param {boolean} [options.tiktokDisableDuet] - Disable duet
   * @param {boolean} [options.tiktokDisableComment] - Disable comments
   * @param {boolean} [options.tiktokDisableStitch] - Disable stitch
   * @param {number} [options.tiktokCoverTimestamp] - Timestamp in ms for video cover
   * @param {boolean} [options.tiktokIsAigc] - AI-generated content flag
   * @param {string} [options.tiktokPostMode] - DIRECT_POST or MEDIA_UPLOAD. MEDIA_UPLOAD is the same draft as tiktokUploadToDraft
   * @param {boolean} [options.brandContentToggle] - Branded content toggle
   * @param {boolean} [options.brandOrganicToggle] - Brand organic toggle
   * @param {boolean} [options.tiktokIsAdsOnly] - Only show the video in ads
   * @param {string} [options.tiktokTtoInviteLink] - TikTok One invite link (requires branded content)
   *
   * TikTok music, location, cover and draft options. Available on connections that
   * declare the matching `capabilities` (music, location, cover_image, draft) on the
   * TikTok account returned by listUsers() / GET /api/uploadposts/users. If your
   * connection does not have it, the field is ignored, the post still publishes, and
   * the response includes a per-field `warnings` entry — reconnect the TikTok account
   * to enable it.
   * @param {string} [options.tiktokMusicId] - Commercial Music Library track id (see getTiktokTrendingMusic)
   * @param {number} [options.tiktokMusicVolume] - Music volume 0-100 (defaults to 50 when music is set)
   * @param {number} [options.tiktokMusicStart] - Music start offset in ms
   * @param {number} [options.tiktokMusicEnd] - Music end offset in ms
   * @param {number} [options.tiktokOriginalSoundVolume] - Original video audio volume 0-100 (defaults to 50 when music is set, so the original audio is not muted)
   * @param {string} [options.tiktokLocationId] - Location id (see getTiktokLocations)
   * @param {string} [options.tiktokLocationName] - Location name, required whenever tiktokLocationId is set
   * @param {string} [options.tiktokCoverImageUrl] - Custom cover image URL
   * @param {boolean} [options.tiktokIsAiGenerated] - AI-generated content disclosure
   * @param {boolean} [options.tiktokUploadToDraft] - Publish to drafts (same as postMode MEDIA_UPLOAD). When true TikTok ignores the rest of the post settings
   *
   * Instagram options:
   * @param {string} [options.instagramMediaType] - REELS or STORIES
   * @param {boolean} [options.instagramShareToFeed] - Share to feed
   * @param {string} [options.instagramCollaborators] - Comma-separated collaborator usernames
   * @param {string|Buffer|ReadableStream} [options.instagramCoverUrl] - Custom cover: URL string, file path, Buffer, or ReadableStream
   * @param {string} [options.instagramAudioName] - Audio track name
   * @param {string} [options.instagramUserTags] - Comma-separated user tags
   * @param {string} [options.instagramLocationId] - Location ID
   * @param {string} [options.instagramThumbOffset] - Thumbnail offset
   * @param {string} [options.instagramAudioId] - Music from Instagram's library on a Reel: the numeric `audio_id` from searchInstagramAudio(). Reels only; needs the current Instagram connection (`audio` capability)
   * @param {number} [options.instagramAudioVolume] - Volume of instagramAudioId, 1-100 (Instagram's default: 100)
   * @param {number} [options.instagramVideoVolume] - Volume of the video's own sound while instagramAudioId plays, 1-100 (Instagram's default: 100)
   * @param {string[]|Object} [options.instagramPoll] - Poll in the caption: 2-4 options of 1-25 characters (or {option_a..option_d}); the caption is the question. Feed posts, carousels and Reels; needs the newer Instagram connection
   * @param {boolean} [options.instagramPollExtended] - Keep the poll open longer than Instagram's default of 3 days (only with instagramPoll)
   * @param {boolean} [options.instagramCommentPrompt] - The caption becomes a prompt answered in the comments (not with instagramPoll); needs the newer Instagram connection
   * @param {boolean} [options.instagramPaidPartnership] - Instagram's "Paid partnership" label; needs the newer Instagram connection
   * @param {string[]|string} [options.instagramSponsorIds] - Up to 2 Instagram user ids of the brands (turns the label on); getInstagramBusinessDiscovery() returns an account's id
   * 
   * YouTube options:
   * @param {string|string[]} [options.youtubeTags] - Video tags
   * @param {string} [options.youtubeCategoryId] - Category ID (e.g., "22" for People & Blogs)
   * @param {string} [options.youtubePrivacyStatus] - public, unlisted, or private
   * @param {boolean} [options.youtubeEmbeddable] - Allow embedding
   * @param {string} [options.youtubeLicense] - youtube or creativeCommon
   * @param {boolean} [options.youtubePublicStatsViewable] - Show public stats
   * @param {string} [options.youtubeThumbnailUrl] - Custom thumbnail URL
   * @param {boolean} [options.youtubeSelfDeclaredMadeForKids] - Made for kids flag
   * @param {boolean} [options.youtubeContainsSyntheticMedia] - AI/synthetic content flag
   * @param {string} [options.youtubeDefaultLanguage] - Title/description language (BCP-47)
   * @param {string} [options.youtubeDefaultAudioLanguage] - Audio language (BCP-47)
   * @param {string} [options.youtubeAllowedCountries] - Comma-separated country codes
   * @param {string} [options.youtubeBlockedCountries] - Comma-separated country codes
   * @param {boolean} [options.youtubeHasPaidProductPlacement] - Paid placement flag
   * @param {string} [options.youtubeRecordingDate] - Recording date (ISO 8601)
   * 
   * LinkedIn options:
   * @param {string} [options.linkedinVisibility] - PUBLIC, CONNECTIONS, LOGGED_IN, CONTAINER
   * @param {string} [options.targetLinkedinPageId] - Page ID for organization posts
   * 
   * Facebook options:
   * @param {string} [options.facebookPageId] - Facebook Page ID
   * @param {string} [options.facebookVideoState] - PUBLISHED or DRAFT
   * @param {string} [options.facebookMediaType] - REELS, STORIES, or VIDEO
   * @param {string} [options.facebookLongReel] - Reel over 90 s: 'video' (default, published whole as a Page video with a warning) or 'trim' (cut to 90 s, stays a Reel)
   * @param {string} [options.thumbnailUrl] - Thumbnail URL for normal page videos (VIDEO type only)
   *
   * Pinterest options:
   * @param {string} [options.pinterestBoardId] - Board ID
   * @param {string} [options.pinterestLink] - Destination link
   * @param {string} [options.pinterestCoverImageUrl] - Cover image URL
   * @param {number} [options.pinterestCoverImageKeyFrameTime] - Key frame time in ms
   * 
   * X (Twitter) options:
   * @param {string} [options.xReplySettings] - everyone, following, mentionedUsers, subscribers, verified
   * @param {boolean} [options.xNullcast] - Promoted-only post
   * @param {string|string[]} [options.xTaggedUserIds] - User IDs to tag
   * @param {string} [options.xPlaceId] - Location place ID
   * @param {string} [options.xGeoPlaceId] - Geographic place ID
   * @param {boolean} [options.xForSuperFollowersOnly] - Exclusive for super followers
   * @param {string} [options.xCommunityId] - Community ID
   * @param {boolean} [options.xShareWithFollowers] - Share community post with followers
   * @param {boolean} [options.xLongTextAsPost] - Post long text as single post
   * @param {string} [options.xVideoTitle] - Title shown on the video card
   * @param {string} [options.xVideoDescription] - Description shown on the video card
   * @param {('visit_site'|'watch_now'|'app_install')} [options.xVideoCta] - Call to action on the video
   * @param {string} [options.xVideoCtaUrl] - https URL of visit_site / watch_now
   * @param {string} [options.xVideoCtaAppStoreId] - app_install: Apple App Store iPhone app id
   * @param {string} [options.xVideoCtaIpadAppStoreId] - app_install: Apple App Store iPad app id
   * @param {string} [options.xVideoCtaPlayStoreId] - app_install: Google Play app id
   * 
   * Threads options:
   * @param {boolean} [options.threadsLongTextAsPost] - Post long text as single post (vs thread)
   * @param {string} [options.threadsThreadMediaLayout] - Comma-separated list of how many media items per Threads post (e.g. "5,5")
   * @param {string} [options.threadsTopicTag] - Topic tag for the Threads post (1-50 chars, no periods or ampersands)
   * @param {boolean} [options.threadsIsMadeWithAi] - Add Threads' "AI info" label to the post (AI-generated content)
   * @param {boolean} [options.threadsSpoilerMedia] - Blur the images or videos of the post as a spoiler
   * @param {Object[]|string} [options.threadsTextSpoilers] - [{offset, length}] ranges of the first post's text hidden as spoilers (max 10)
   *
   * @returns {Promise<Object>} API response with request_id for async uploads
   */
  async upload(videoPathOrUrl, options) {
    const form = new FormData();

    // Handle video (file path or URL)
    if (typeof videoPathOrUrl === 'string' && (videoPathOrUrl.toLowerCase().startsWith('http://') || videoPathOrUrl.toLowerCase().startsWith('https://'))) {
      form.append('video', videoPathOrUrl);
    } else {
      if (!fs.existsSync(videoPathOrUrl)) {
        throw new Error(`Video file not found: ${videoPathOrUrl}`);
      }
      form.append('video', createReadStream(videoPathOrUrl));
    }

    options = await this._withFirstCommentFiles(options);
    this._addCommonParams(form, options);
    
    const platforms = Array.isArray(options.platforms) ? options.platforms : [options.platforms];
    if (platforms.includes('tiktok')) this._addTiktokParams(form, options, true);
    if (platforms.includes('instagram')) this._addInstagramParams(form, options, true);
    if (platforms.includes('youtube')) this._addYoutubeParams(form, options);
    if (platforms.includes('linkedin')) this._addLinkedinParams(form, options);
    if (platforms.includes('facebook')) this._addFacebookParams(form, options, true);
    if (platforms.includes('pinterest')) this._addPinterestParams(form, options, true);
    if (platforms.includes('x')) this._addXParams(form, options, false, true);
    if (platforms.includes('threads')) this._addThreadsParams(form, options);
    if (platforms.includes('reddit')) this._addRedditParams(form, options);
    if (platforms.includes('google_business')) this._addGoogleBusinessParams(form, options);
    this._addCredentialPlatformParams(form, options);

    // thumbnail_url is one generic API field, read by X, YouTube, LinkedIn and Facebook.
    // The Facebook and YouTube helpers already send it for their platform; send it once
    // here for the rest (X since 2.15.0) without duplicating the field.
    const cover = this._pick(options, 'thumbnailUrl', 'thumbnail_url');
    const coverAlreadySent = (platforms.includes('facebook') && cover)
      || (platforms.includes('youtube') && options.youtubeThumbnailUrl);
    if (cover && !coverAlreadySent) form.append('thumbnail_url', cover);

    return this._request('/upload', 'POST', form, true, this._idempotencyHeaders(options));
  }

  /**
   * Upload photos to social media platforms
   * 
   * @param {string[]} photosPathsOrUrls - Array of photo file paths or URLs
   * @param {Object} options - Upload options
   * @param {string} options.title - Post title/caption
   * @param {string} options.user - User identifier (profile name)
   * @param {string[]} options.platforms - Target platforms (tiktok, instagram, linkedin, facebook, x, threads, pinterest, reddit, bluesky, discord, telegram)
   * @param {string} [options.description] - Photo description
   * @param {string} [options.firstComment] - First comment to post
   * @param {string} [options.altText] - Alt text for accessibility
   * @param {string} [options.scheduledDate] - ISO date for scheduling
   * @param {string} [options.timezone] - Timezone for scheduled date
   * @param {boolean} [options.addToQueue] - Add to posting queue
   * @param {boolean} [options.asyncUpload=true] - Process upload asynchronously
   * 
   * TikTok options:
   * @param {boolean} [options.tiktokAutoAddMusic] - Auto add music
   * @param {boolean} [options.tiktokDisableComment] - Disable comments
   * @param {number} [options.tiktokPhotoCoverIndex] - Index of photo for cover (0-based). Sent as `photo_cover_index`
   * @param {string} [options.tiktokPrivacyLevel] - PUBLIC_TO_EVERYONE, MUTUAL_FOLLOW_FRIENDS, FOLLOWER_OF_CREATOR, SELF_ONLY. TikTok requires one on photo posts, so it defaults to PUBLIC_TO_EVERYONE; asking for one the account does not have fails with error_code tiktok_privacy_unavailable listing the allowed ones.
   * @param {boolean} [options.brandContentToggle] - Branded content toggle
   * @param {boolean} [options.brandOrganicToggle] - Brand organic toggle
   *
   * TikTok music, location, AI disclosure and draft on photo posts. TikTok's
   * photo contract takes the track id alone — no volume/trim, no custom cover
   * (those are video-only). `tiktokUploadToDraft` and `postMode: 'MEDIA_UPLOAD'`
   * are the same draft; both are passed through. Available on connections that
   * declare the matching `capabilities` (music, location, draft) on the TikTok
   * account returned by listUsers(); otherwise the field is ignored, the post
   * still publishes, and the response includes a per-field `warnings` entry.
   * @param {string} [options.tiktokMusicId] - Commercial Music Library track id (see getTiktokTrendingMusic)
   * @param {string} [options.tiktokLocationId] - Location id (see getTiktokLocations)
   * @param {string} [options.tiktokLocationName] - Location name, required whenever tiktokLocationId is set
   * @param {boolean} [options.tiktokIsAiGenerated] - AI-generated content disclosure
   * @param {string} [options.tiktokPostMode] - DIRECT_POST or MEDIA_UPLOAD. MEDIA_UPLOAD is the same draft as tiktokUploadToDraft
   * @param {boolean} [options.tiktokUploadToDraft] - Publish to drafts. Same draft as postMode MEDIA_UPLOAD
   * @param {string} [options.instagramAltText] - Alt text for photos (string or list, ≤1000 chars each)
   *
   * Instagram options:
   * @param {string} [options.instagramMediaType] - IMAGE or STORIES
   * @param {string} [options.instagramCollaborators] - Comma-separated collaborator usernames
   * @param {string} [options.instagramUserTags] - Comma-separated user tags (also on a video Story)
   * @param {string[]|Object} [options.instagramPoll] - Poll in the caption: 2-4 options of 1-25 characters (or {option_a..option_d}); the caption is the question. Feed posts, carousels and Reels; needs the newer Instagram connection
   * @param {boolean} [options.instagramPollExtended] - Keep the poll open longer than Instagram's default of 3 days (only with instagramPoll)
   * @param {boolean} [options.instagramCommentPrompt] - The caption becomes a prompt answered in the comments (not with instagramPoll); needs the newer Instagram connection
   * @param {boolean} [options.instagramPaidPartnership] - Instagram's "Paid partnership" label; needs the newer Instagram connection
   * @param {string[]|string} [options.instagramSponsorIds] - Up to 2 Instagram user ids of the brands (turns the label on); getInstagramBusinessDiscovery() returns an account's id
   * @param {string} [options.instagramLocationId] - Location ID
   *
   * Instagram, a single video in `photos` (published as a Reel):
   * @param {string} [options.instagramCoverUrl] - URL of a custom cover
   * @param {number|string} [options.instagramThumbOffset] - Thumbnail offset (ms)
   * @param {boolean} [options.instagramShareToFeed] - Also share the Reel to the feed
   * @param {string} [options.instagramAudioName] - Name of the audio track embedded in the video
   * 
   * LinkedIn options:
   * @param {string} [options.linkedinVisibility] - PUBLIC (only PUBLIC supported for photos)
   * @param {string} [options.targetLinkedinPageId] - Page ID for organization posts
   * 
   * Facebook options:
   * @param {string} [options.facebookPageId] - Facebook Page ID
   * 
   * Pinterest options:
   * @param {string} [options.pinterestBoardId] - Board ID
   * @param {string} [options.pinterestAltText] - Alt text
   * @param {string} [options.pinterestLink] - Destination link
   * 
   * X (Twitter) options:
   * @param {string} [options.xReplySettings] - Who can reply
   * @param {boolean} [options.xNullcast] - Promoted-only post
   * @param {string|string[]} [options.xTaggedUserIds] - User IDs to tag
   * @param {boolean} [options.xLongTextAsPost] - Post long text as single post
   *
   * Threads options:
   * @param {boolean} [options.threadsLongTextAsPost] - Post long text as single post
   * @param {string} [options.threadsThreadMediaLayout] - Comma-separated list of how many media items per Threads post (e.g. "5,5")
   * @param {string} [options.threadsTopicTag] - Topic tag for the Threads post (1-50 chars, no periods or ampersands)
   * @param {boolean} [options.threadsIsMadeWithAi] - Add Threads' "AI info" label to the post (AI-generated content)
   * @param {boolean} [options.threadsSpoilerMedia] - Blur the images or videos of the post as a spoiler
   * @param {Object[]|string} [options.threadsTextSpoilers] - [{offset, length}] ranges of the first post's text hidden as spoilers (max 10)
   *
   * Reddit options (currently unavailable: HTTP 503, error_code=reddit_unavailable):
   * @param {string} [options.redditSubreddit] - Subreddit name (without r/)
   * @param {string} [options.redditFlairId] - Flair template ID
   *
   * @returns {Promise<Object>} API response
   */
  async uploadPhotos(photosPathsOrUrls, options) {
    const form = new FormData();

    // Handle photos (file paths or URLs)
    for (const photoItem of photosPathsOrUrls) {
      if (typeof photoItem === 'string' && (photoItem.toLowerCase().startsWith('http://') || photoItem.toLowerCase().startsWith('https://'))) {
        form.append('photos[]', photoItem);
      } else {
        if (!fs.existsSync(photoItem)) {
          throw new Error(`Photo file not found: ${photoItem}`);
        }
        form.append('photos[]', createReadStream(photoItem));
      }
    }

    options = await this._withFirstCommentFiles(options);
    this._addCommonParams(form, options);
    
    const platforms = Array.isArray(options.platforms) ? options.platforms : [options.platforms];
    if (platforms.includes('tiktok')) this._addTiktokParams(form, options, false);
    if (platforms.includes('instagram')) this._addInstagramParams(form, options, false);
    if (platforms.includes('linkedin')) this._addLinkedinParams(form, options);
    if (platforms.includes('facebook')) this._addFacebookParams(form, options, false);
    if (platforms.includes('pinterest')) this._addPinterestParams(form, options, false);
    if (platforms.includes('x')) this._addXParams(form, options, false);
    if (platforms.includes('threads')) this._addThreadsParams(form, options);
    if (platforms.includes('reddit')) this._addRedditParams(form, options);
    if (platforms.includes('google_business')) this._addGoogleBusinessParams(form, options);
    this._addCredentialPlatformParams(form, options);

    return this._request('/upload_photos', 'POST', form, true, this._idempotencyHeaders(options));
  }

  /**
   * Upload text posts to social media platforms
   * 
   * @param {Object} options - Upload options
   * @param {string} options.title - Text content for the post
   * @param {string} options.user - User identifier (profile name)
   * @param {string[]} options.platforms - Target platforms (x, linkedin, facebook, threads, reddit, bluesky, discord, telegram)
   * @param {string} [options.firstComment] - First comment to post
   * @param {string} [options.scheduledDate] - ISO date for scheduling
   * @param {string} [options.timezone] - Timezone for scheduled date
   * @param {boolean} [options.addToQueue] - Add to posting queue
   * @param {boolean} [options.asyncUpload=true] - Process upload asynchronously
   * @param {string} [options.linkUrl] - Generic URL for link preview card (works for LinkedIn, Bluesky, Facebook). Platform-specific params take priority.
   *
   * LinkedIn options:
   * @param {string} [options.targetLinkedinPageId] - Page ID for organization posts
   * @param {string} [options.linkedinLinkUrl] - URL to attach as link preview on LinkedIn
   *
   * Bluesky options:
   * @param {string} [options.blueskyLinkUrl] - URL to attach as external embed link preview on Bluesky
   *
   * Facebook options:
   * @param {string} [options.facebookPageId] - Facebook Page ID
   * @param {string} [options.facebookLinkUrl] - URL to attach as link preview on Facebook
   * @param {string} [options.facebookPlaceId] - Page id of a place to tag on the post
   * @param {string|number} [options.facebookBackdatedTime] - Backdate the Page post: a past Unix time or ISO 8601 date
   * @param {('year'|'month'|'day'|'hour'|'minute')} [options.facebookBackdatedTimeGranularity] - How precisely facebookBackdatedTime is shown
   * 
   * X (Twitter) options:
   * @param {string} [options.xReplySettings] - Who can reply
   * @param {string} [options.xPostUrl] - URL to attach
   * @param {string} [options.xQuoteTweetId] - Tweet ID to quote
   * @param {string|string[]} [options.xPollOptions] - Poll options (2-4 options)
   * @param {number} [options.xPollDuration] - Poll duration in minutes (5-10080)
   * @param {string} [options.xPollReplySettings] - Who can reply to poll
   * @param {string} [options.xCardUri] - Card URI for Twitter Cards
   * @param {string} [options.xClipPostId] - Post a clip of the video of this post (exactly one video, longer than 2 minutes)
   * @param {number} [options.xClipStartSeconds] - Clip start (the clip is 5-60 s long and at most 30% of the video)
   * @param {number} [options.xClipEndSeconds] - Clip end
   * @param {boolean} [options.xLongTextAsPost] - Post long text as single post
   *
   * Threads options:
   * @param {boolean} [options.threadsLongTextAsPost] - Post long text as single post
   * @param {string} [options.threadsThreadMediaLayout] - Comma-separated list of how many media items per Threads post (e.g. "5,5")
   * @param {string} [options.threadsTopicTag] - Topic tag for the Threads post (1-50 chars, no periods or ampersands)
   * @param {boolean} [options.threadsIsMadeWithAi] - Add Threads' "AI info" label to the post (AI-generated content)
   * @param {string} [options.threadsGifId] - Attach a GIF: the id of a GIPHY GIF
   * @param {Object[]|string} [options.threadsTextSpoilers] - [{offset, length}] ranges of the first post's text hidden as spoilers (max 10)
   * @param {boolean} [options.threadsGhostPost] - Ghost post: a temporary text post of up to 500 characters (listThreadsGhostPosts shows when it expires; only text spoilers can go with it)
   *
   * Reddit options (currently unavailable: HTTP 503, error_code=reddit_unavailable):
   * @param {string} [options.redditSubreddit] - Subreddit name (without r/)
   * @param {string} [options.redditFlairId] - Flair template ID
   *
   * @returns {Promise<Object>} API response
   */
  async uploadText(options) {
    const form = new FormData();

    options = await this._withFirstCommentFiles(options);
    this._addCommonParams(form, options);

    // Generic link_url support
    if (options.linkUrl) form.append('link_url', options.linkUrl);

    const platforms = Array.isArray(options.platforms) ? options.platforms : [options.platforms];
    if (platforms.includes('linkedin')) this._addLinkedinParams(form, options, true);
    if (platforms.includes('facebook')) this._addFacebookParams(form, options, false, true);
    if (platforms.includes('x')) this._addXParams(form, options, true);
    if (platforms.includes('threads')) this._addThreadsParams(form, options);
    if (platforms.includes('reddit')) this._addRedditParams(form, options, true);
    if (platforms.includes('bluesky') && (options.blueskyLinkUrl || options.linkUrl)) {
      form.append('bluesky_link_url', options.blueskyLinkUrl || options.linkUrl);
    }
    if (platforms.includes('google_business')) this._addGoogleBusinessParams(form, options);
    this._addCredentialPlatformParams(form, options);

    return this._request('/upload_text', 'POST', form, true, this._idempotencyHeaders(options));
  }

  /**
   * Upload a document to LinkedIn (PDF, PPT, PPTX, DOC, DOCX)
   * 
   * @param {string} documentPathOrUrl - Path to document file or document URL
   * @param {Object} options - Upload options
   * @param {string} options.title - Post title/caption
   * @param {string} options.user - User identifier (profile name)
   * @param {string} [options.description] - Document description/commentary
   * @param {string} [options.linkedinVisibility] - PUBLIC, CONNECTIONS, LOGGED_IN, CONTAINER
   * @param {string} [options.targetLinkedinPageId] - Page ID for organization posts
   * @param {string} [options.scheduledDate] - ISO date for scheduling
   * @param {string} [options.timezone] - Timezone for scheduled date
   * @param {boolean} [options.addToQueue] - Add to posting queue
   * @param {boolean} [options.asyncUpload=true] - Process upload asynchronously
   * @param {string} [options.firstComment] - Comment posted under the document right after publishing
   * @param {string} [options.linkedinFirstComment] - Same, LinkedIn-specific name (used when firstComment is not set)
   * @param {string[]} [options.platforms] - `['linkedin']` (default), `['telegram']` or both: Telegram takes any
   *   file up to 50 MB, with the same `telegram*` options as the other uploads
   * 
   * @returns {Promise<Object>} API response
   */
  async uploadDocument(documentPathOrUrl, options) {
    const form = new FormData();

    // Handle document (file path or URL)
    if (typeof documentPathOrUrl === 'string' && (documentPathOrUrl.toLowerCase().startsWith('http://') || documentPathOrUrl.toLowerCase().startsWith('https://'))) {
      form.append('document', documentPathOrUrl);
    } else {
      if (!fs.existsSync(documentPathOrUrl)) {
        throw new Error(`Document file not found: ${documentPathOrUrl}`);
      }
      form.append('document', createReadStream(documentPathOrUrl));
    }

    // LinkedIn by default; `platforms: ['telegram']` (or both) sends the file to
    // Telegram too. Other platforms do not take documents.
    form.append('user', options.user);
    form.append('title', options.title);
    const requested = options.platforms === undefined ? [] : [].concat(options.platforms);
    const docPlatforms = requested.filter((p) => p === 'linkedin' || p === 'telegram');
    (docPlatforms.length ? docPlatforms : ['linkedin']).forEach((p) => form.append('platform[]', p));

    if (options.description) form.append('description', options.description);
    if (options.scheduledDate) form.append('scheduled_date', options.scheduledDate);
    if (options.timezone) form.append('timezone', options.timezone);
    if (options.addToQueue !== undefined) form.append('add_to_queue', String(options.addToQueue));
    if (options.maxPostsPerSlot !== undefined) form.append('max_posts_per_slot', String(options.maxPostsPerSlot));
    if (options.asyncUpload !== undefined) form.append('async_upload', String(options.asyncUpload));
    // First comment under the document post. This method does not go through
    // _addCommonParams, so without these two lines the option was dropped.
    if (options.firstComment) form.append('first_comment', options.firstComment);
    if (options.linkedinFirstComment) form.append('linkedin_first_comment', options.linkedinFirstComment);
    // AI auto-generation of native per-platform copy from the media (fills blank fields)

    this._addLinkedinParams(form, options);
    if (docPlatforms.includes('telegram')) {
      this._addTelegramParams(form, options);
      this._appendField(form, 'telegram_first_comment', this._pick(options, 'telegramFirstComment', 'telegram_first_comment'));
    }

    return this._request('/upload_document', 'POST', form, true, this._idempotencyHeaders(options));
  }

  // ==================== Status & History ====================

  /**
   * Get the status of an async upload
   * 
   * @param {string} requestId - The request_id from an async upload
   * @returns {Promise<Object>} Upload status
   */
  async getStatus(requestId) {
    return this._request('/uploadposts/status', 'GET', { request_id: requestId });
  }

  /**
   * Get the status of a scheduled or queued upload by job ID
   *
   * @param {string} jobId - The job_id from a scheduled or queued upload
   * @returns {Promise<Object>} Upload status
   */
  async getJobStatus(jobId) {
    return this._request('/uploadposts/status', 'GET', { job_id: jobId });
  }

  /**
   * Get upload history
   * 
   * @param {Object} [options] - Query options
   * @param {number} [options.page=1] - Page number
   * @param {number} [options.limit=20] - Items per page (20, 50, or 100)
   * @returns {Promise<Object>} Upload history
   */
  async getHistory(options = {}) {
    return this._request('/uploadposts/history', 'GET', {
      page: options.page || 1,
      limit: options.limit || 20
    });
  }

  /**
   * Get analytics for a profile
   *
   * @param {string} profileUsername - Profile username
   * @param {Object} options - Query options
   * @param {string[]} options.platforms - Required: the platforms to read (instagram, linkedin, facebook, x, youtube, tiktok, threads, pinterest, reddit); an array or a comma-separated string
   * @param {string} [options.pageId] - Facebook Page ID (required for Facebook analytics)
   * @param {string} [options.pageUrn] - LinkedIn organization/company page URN or numeric ID. LinkedIn analytics are only available for pages you administer; personal profiles are not supported (LinkedIn exposes no member-level analytics). Defaults to the first administered organization page.
   * @returns {Promise<Object>} Analytics data per platform
   */
  async getAnalytics(profileUsername, options = {}) {
    const profile = this._pathParam('profileUsername', profileUsername);
    const platforms = Array.isArray(options.platforms)
      ? options.platforms.filter((p) => p !== undefined && p !== null && String(p).trim() !== '').join(',')
      : String(options.platforms ?? '').trim();
    if (!platforms) {
      // The API answers 400 without it.
      throw new Error('Upload-Post: platforms is required (e.g. { platforms: [\'instagram\'] })');
    }
    const params = { platforms };
    if (options.pageId) params.page_id = options.pageId;
    if (options.pageUrn) params.page_urn = options.pageUrn;
    return this._request(`/analytics/${profile}`, 'GET', params);
  }

  /**
   * Get total impressions for a profile from daily snapshots
   *
   * @param {string} profileUsername - Profile username
   * @param {Object} [options] - Query options
   * @param {string} [options.period] - Period shortcut: last_day, last_week, last_month, last_3months, last_year
   * @param {string} [options.startDate] - Start date in YYYY-MM-DD format
   * @param {string} [options.endDate] - End date in YYYY-MM-DD format
   * @param {string} [options.date] - Single date in YYYY-MM-DD format
   * @param {string[]} [options.platforms] - Filter by platforms
   * @param {boolean} [options.breakdown] - Include per-platform and per-day breakdown
   * @param {string[]} [options.metrics] - Specific metrics to aggregate (e.g., ['likes', 'comments', 'shares'])
   * @returns {Promise<Object>} Total impressions data
   */
  async getTotalImpressions(profileUsername, options = {}) {
    const params = {};
    if (options.period) params.period = options.period;
    if (options.startDate) params.start_date = options.startDate;
    if (options.endDate) params.end_date = options.endDate;
    if (options.date) params.date = options.date;
    if (options.platforms && options.platforms.length > 0) {
      params.platform = options.platforms.join(',');
    }
    if (options.breakdown) params.breakdown = 'true';
    if (options.metrics && options.metrics.length > 0) {
      params.metrics = options.metrics.join(',');
    }
    return this._request(`/uploadposts/total-impressions/${this._pathParam('profileUsername', profileUsername)}`, 'GET', params);
  }

  /**
   * Get analytics for a specific post across all platforms it was published to
   *
   * `post_metrics` carries whatever the platform reports, so it is not the same
   * shape everywhere: on TikTok it also brings `retention` (the curve, second
   * by second), `impression_sources` (For You, search, profile...),
   * `audience_types` (followers vs non-followers), `new_followers`, `reach` and
   * the watch times (`average_time_watched`, `total_time_watched`,
   * `full_video_watched_rate`).
   *
   * TikTok drafts (`postMode: 'MEDIA_UPLOAD'` / `tiktokUploadToDraft`) have no
   * post until the creator publishes them from the TikTok app. Call this with
   * the upload's request_id afterwards: Upload-Post asks TikTok which post came
   * from the draft, then returns its metrics and fills in `platform_post_id`
   * and `post_url`. Until then `post_metrics_error` says the draft is not
   * published yet (that answer is reused for a while, from ~5 minutes on a new
   * upload to 6 hours on an old one); after 30 days without a post it stops
   * asking TikTok — use getPostAnalyticsByPlatformId() with the post id. TikTok
   * only gives the id of a **public**, moderated post, so a draft published as
   * private never gets per-post analytics. `original_publish_id` (TikTok only)
   * is the upload's TikTok `publish_id`; `post_url` stays empty when the
   * account's @username is not known.
   *
   * @param {string} requestId - The request_id from the upload
   * @returns {Promise<Object>} Post analytics with per-platform metrics
   */
  async getPostAnalytics(requestId) {
    return this._request(`/uploadposts/post-analytics/${this._pathParam('requestId', requestId)}`, 'GET');
  }

  /**
   * Get analytics for any post (including organic posts) using its native platform ID
   *
   * @param {string} platformPostId - The native post ID on the platform (e.g., Instagram media ID)
   * @param {string} platform - The platform to query (instagram, youtube, tiktok, facebook, linkedin, x, threads, pinterest, reddit)
   * @param {string} user - The profile_username that owns the social account
   * @returns {Promise<Object>} Post analytics with live per-post metrics from the platform API
   */
  async getPostAnalyticsByPlatformId(platformPostId, platform, user) {
    return this._request('/uploadposts/post-analytics', 'GET', {
      platform_post_id: platformPostId,
      platform,
      user,
    });
  }

  /**
   * Replay per-post metrics already fetched, instead of querying the
   * platforms live.
   *
   * Because it never calls the platform APIs it is not subject to the live
   * post-analytics rate limit (100 requests / 5 minutes), which makes it the
   * right method for paging through a profile's whole post history.
   *
   * @param {string} user - Profile username
   * @param {Object} [options] - Query options
   * @param {string} [options.platform] - Filter by platform (instagram, tiktok, youtube, facebook, linkedin, threads, pinterest, reddit)
   * @param {number} [options.limit=50] - Posts per page (max 200)
   * @param {string} [options.cursor] - Opaque cursor from a previous response's next_cursor
   * @param {string} [options.since] - Start date in YYYY-MM-DD format (defaults to 30 days ago)
   * @param {string} [options.until] - End date in YYYY-MM-DD format (defaults to today)
   * @returns {Promise<Object>} Cached post metrics with next_cursor and has_more
   */
  async getCachedPostAnalytics(user, options = {}) {
    const params = { user };
    if (options.platform) params.platform = options.platform;
    if (options.limit !== undefined) params.limit = options.limit;
    if (options.cursor) params.cursor = options.cursor;
    if (options.since) params.since = options.since;
    if (options.until) params.until = options.until;
    return this._request('/uploadposts/post-analytics/cached', 'GET', params);
  }

  /**
   * Get who the audience is: where they are, how old they are, when they are
   * online and what they tap on the profile.
   *
   * Where the post-analytics methods answer *how did my posts do*, this one
   * answers *who is following me*. It is one endpoint for every platform,
   * chosen with `platform` — a platform that cannot answer it comes back with
   * `platform_not_supported` and the list of the ones that can.
   *
   * The window is clamped server-side: at most 60 days, and `endDate` always
   * before today. A wider window is trimmed rather than rejected.
   *
   * Pass `benchmarkCategory` to also get the averages of that category next to
   * the account's own numbers; the accepted values come back in
   * `benchmark_categories` on every response, so a picker needs no extra call.
   *
   * @param {Object} options - Query options
   * @param {string} options.user - Profile username
   * @param {string} options.platform - Platform to ask (tiktok)
   * @param {string} [options.startDate] - Window start, ISO `YYYY-MM-DD`
   * @param {string} [options.endDate] - Window end, ISO `YYYY-MM-DD`
   * @param {string} [options.benchmarkCategory] - Category to compare the account
   *   against, e.g. `SOFTWARE_AND_APPS`
   * @returns {Promise<Object>} `range`, `audience` (countries, cities, ages, genders),
   *   `activity_by_hour`, `followers_daily`, `profile_actions`, `bio_description`,
   *   `benchmark_categories` and, with a category, `benchmark`
   */
  async getAudience(options = {}) {
    const params = { user: options.user, platform: options.platform };
    if (options.startDate) params.start_date = options.startDate;
    if (options.endDate) params.end_date = options.endDate;
    if (options.benchmarkCategory) params.benchmark_category = options.benchmarkCategory;
    return this._request('/uploadposts/audience', 'GET', params);
  }

  /**
   * Get what to write about: the hashtags or the searches a platform suggests
   * around a keyword.
   *
   * One endpoint for both questions, told apart by `type`:
   *
   *   type        answers
   *   hashtags    `{ hashtags: [{ name, view_count }] }`
   *   keywords    `{ keywords: [...] }`
   *
   * Chosen with `platform`, like every other question in the API — a platform
   * that cannot answer it comes back with `platform_not_supported` and the list
   * of the ones that can.
   *
   * @param {Object} options - Query options
   * @param {string} options.user - Profile username
   * @param {string} options.platform - Platform to ask (tiktok)
   * @param {('hashtags'|'keywords'|'trending')} options.type - Which suggestions you want
   *   (`trending`: the 20 searches trending on TikTok right now, no `q`; needs `trend_search`)
   * @param {string} [options.q] - Keyword to get suggestions around
   * @param {string} [options.countryCode] - ISO country code to bias the suggestions
   * @param {string} [options.language] - Language code to bias the suggestions
   * @param {boolean} [options.personalized] - `trending`/`keywords`: searches personalized for this TikTok account
   * @returns {Promise<Object>} `{ success, platform, type, hashtags }` or
   *   `{ success, platform, type, keywords }`
   */
  async getSuggestions(options = {}) {
    const params = { user: options.user, platform: options.platform, type: options.type };
    if (options.q) params.q = options.q;
    if (options.countryCode) params.country_code = options.countryCode;
    if (options.language) params.language = options.language;
    if (options.personalized !== undefined) params.personalized = String(options.personalized);
    return this._request('/uploadposts/suggestions', 'GET', params);
  }

  /**
   * Get available metrics configuration for all supported platforms
   *
   * @returns {Promise<Object>} Platform metrics config (primary fields, available metrics, labels)
   */
  async getPlatformMetrics() {
    return this._request('/uploadposts/platform-metrics', 'GET');
  }

  /**
   * Get detailed Reddit posts with full media information
   *
   * @param {string} profileUsername - Profile username
   * @returns {Promise<Object>} Detailed Reddit posts
   */
  async getRedditDetailedPosts(profileUsername) {
    return this._request('/uploadposts/reddit/detailed-posts/', 'GET', { profile_username: profileUsername });
  }

  /**
   * Get recent media from a connected social account.
   *
   * @param {string} platform - instagram, tiktok, youtube, linkedin, facebook, x, threads, pinterest, bluesky, reddit
   * @param {string} user - Profile username
   * @param {Object} [options]
   * @param {string} [options.pageUrn] - LinkedIn only. Numeric org ID, full URN, or "me" to force the personal profile.
   * @param {number} [options.limit=25] - Items per page, clamped to 1-100. Per-platform caps: TikTok 20, YouTube 50, everything else 100.
   * @param {string} [options.cursor] - Opaque cursor from a previous response's `pagination.next_cursor`.
   *   LinkedIn, Discord and Telegram do not support cursors: passing one there returns HTTP 400.
   * @returns {Promise<Object>} `{ success, media, pagination: { limit, next_cursor, has_more } }`
   */
  async getMedia(platform, user, options = {}) {
    const params = { platform, user };
    if (options.pageUrn) params.page_urn = options.pageUrn;
    if (options.limit !== undefined) params.limit = options.limit;
    if (options.cursor) params.cursor = options.cursor;
    return this._request('/uploadposts/media', 'GET', params);
  }

  // ==================== Scheduled Posts ====================

  /**
   * List scheduled posts
   * 
   * @returns {Promise<Object>} List of scheduled posts
   */
  async listScheduled() {
    return this._request('/uploadposts/schedule', 'GET');
  }

  /**
   * Cancel a scheduled post
   * 
   * @param {string} jobId - Scheduled job ID
   * @returns {Promise<Object>} Cancellation result
   */
  async cancelScheduled(jobId) {
    return this._request(`/uploadposts/schedule/${this._pathParam('jobId', jobId)}`, 'DELETE');
  }

  /**
   * Edit a scheduled post
   * 
   * @param {string} jobId - Scheduled job ID
   * @param {Object} options - Edit options
   * @param {string} [options.scheduledDate] - New scheduled date (ISO 8601)
   * @param {string} [options.timezone] - New timezone
   * @param {string} [options.title] - New title for every platform
   * @param {string} [options.caption] - New caption/description for every platform
   * @param {string} [options.description] - Alias of caption
   * @param {Object} [options.platformContent] - Per-platform text, e.g.
   *   { instagram: { caption: '...' }, tiktok: { caption: '...' }, youtube: { title: '...' } }.
   *   Only the platforms listed are touched.
   * @param {Object} [options.fields] - Any other editable upload option, keyed by the
   *   API form name (e.g. { privacyStatus: 'unlisted', tags: '["a","b"]', disable_comment: true,
   *   instagram_first_comment: '...' }). `null` removes an option. Unknown or internal keys
   *   are ignored by the API.
   * @param {string|null} [options.youtubePublishAt] - Native YouTube scheduling (RFC3339),
   *   sent as fields.youtube_publish_at; `null` removes it. Wins over the same key in `fields`.
   * @param {string} [options.coverImageBase64] - New cover image (Instagram / Facebook Reels),
   *   base64 or a data URL
   * @param {string} [options.coverFilename] - File name of the new cover (default cover.jpg)
   * @param {string} [options.coverContentType] - MIME type of the new cover (default image/jpeg)
   * @param {boolean} [options.removeCover] - Remove the custom cover
   * @returns {Promise<Object>} Edit result
   */
  async editScheduled(jobId, options = {}) {
    const job = this._pathParam('jobId', jobId);
    const body = {};
    if (options.scheduledDate) body.scheduled_date = options.scheduledDate;
    if (options.timezone) body.timezone = options.timezone;
    if (options.title !== undefined) body.title = options.title;
    if (options.caption !== undefined) body.caption = options.caption;
    else if (options.description !== undefined) body.description = options.description;
    if (options.platformContent) body.platform_content = options.platformContent;
    const fields = { ...(options.fields || {}) };
    if (options.youtubePublishAt !== undefined) fields.youtube_publish_at = options.youtubePublishAt;
    if (Object.keys(fields).length) body.fields = fields;
    if (options.removeCover === true) body.remove_cover = true;
    else if (options.coverImageBase64) {
      body.cover_image_base64 = options.coverImageBase64;
      if (options.coverFilename) body.cover_filename = options.coverFilename;
      if (options.coverContentType) body.cover_content_type = options.coverContentType;
    }
    return this._request(`/uploadposts/schedule/${job}`, 'PATCH', body);
  }

  // ==================== User Management ====================

  /**
   * List all users/profiles
   * 
   * @returns {Promise<Object>} List of users
   */
  async listUsers() {
    return this._request('/uploadposts/users', 'GET');
  }

  /**
   * Create a new user/profile. A username that already exists fails with 409
   * ("Username already in use"); the profile limit of the plan with 403
   * `PROFILE_LIMIT_REACHED`.
   *
   * @param {string} username - Profile name to create
   * @returns {Promise<Object>} `{ success, profile }`
   */
  async createUser(username) {
    return this._request('/uploadposts/users', 'POST', { username });
  }

  /**
   * Delete a user/profile
   * 
   * @param {string} username - Profile name to delete
   * @returns {Promise<Object>} Deletion result
   */
  async deleteUser(username) {
    return this._request('/uploadposts/users', 'DELETE', { username });
  }

  /**
   * Generate a JWT for platform integration
   * Used when integrating Upload-Post into your own platform
   * 
   * @param {string} username - Profile username
   * @param {Object} [options] - JWT options
   * @param {string} [options.redirectUrl] - URL to redirect after linking
   * @param {string} [options.logoImage] - Logo image URL for the linking page
   * @param {string} [options.redirectButtonText] - Text for redirect button
   * @param {string[]} [options.platforms] - Platforms to show for connection (e.g. `tiktok`, `instagram`, `youtube`, `linkedin`, `facebook`, `x`, `threads`, `pinterest`, `reddit`, `bluesky`, `google_business`, `telegram`, `whatsapp`; `whatsapp` connects a WhatsApp Business number for DMs)
   * @param {boolean} [options.showCalendar] - Whether to show the calendar view
   * @param {boolean} [options.readonlyCalendar] - Show only a read-only calendar (no editing, no account connection)
   * @param {string} [options.connectTitle] - Custom title for the connection page
   * @param {string} [options.connectDescription] - Custom description for the connection page
   * @param {('en'|'es'|'de'|'fr'|'pt'|'pl'|'tr')} [options.language] - Force the connection page language for this profile. When omitted, the page auto-detects the visitor's browser language and falls back to English.
   * @param {Object.<string, string>} [options.uiLabels] - Flat map of i18n dot-path keys to replacement strings, e.g. `{ 'connect.title': 'Link your accounts' }`. Max 100 entries; keys must match `^[a-zA-Z0-9_.]+$` and values are strings of up to 300 characters. Returned back in the `profile` object of validateJwt.
   * @param {('light'|'dark'|'auto'|null)} [options.connectTheme] - Force the connection page theme; `'auto'` (or `null`) follows the visitor's preference again.
   * @param {boolean} [options.clientApproval] - Not generally available yet (post approvals). `true` lets the end client approve or reject the pending posts of this profile from the connect page (`listClientPostApprovals`, `approveClientPostApproval`, `rejectClientPostApproval` with this JWT). Stored on the profile; generate again with `false` to turn it off.
   * @param {boolean} [options.preserveSettings] - `true` mints the link without changing the profile's saved settings (by default every setting not sent here is cleared). `platforms` then applies to this link only. Cannot be combined with the other options, which are stored on the profile (400 `preserve_settings_conflict`). The answer carries `settings_preserved: true`.
   * @returns {Promise<Object>} JWT and connection URL
   */
  async generateJwt(username, options = {}) {
    const body = { username };
    if (options.redirectUrl) body.redirect_url = options.redirectUrl;
    if (options.logoImage) body.logo_image = options.logoImage;
    if (options.redirectButtonText) body.redirect_button_text = options.redirectButtonText;
    if (options.platforms && options.platforms.length > 0) body.platforms = options.platforms;
    if (options.showCalendar !== undefined) body.show_calendar = options.showCalendar;
    if (options.readonlyCalendar !== undefined) body.readonly_calendar = options.readonlyCalendar;
    if (options.connectTitle) body.connect_title = options.connectTitle;
    if (options.connectDescription) body.connect_description = options.connectDescription;
    if (options.language) body.language = options.language;
    if (options.uiLabels) body.ui_labels = options.uiLabels;
    if (options.connectTheme !== undefined) body.connect_theme = options.connectTheme;
    if (options.clientApproval !== undefined) body.client_approval = options.clientApproval;
    if (options.preserveSettings !== undefined) body.preserve_settings = options.preserveSettings;
    return this._request('/uploadposts/users/generate-jwt', 'POST', body);
  }

  /**
   * Validate a JWT token (`GET`, the token goes in `Authorization: Bearer`).
   * While post approvals are on, `profile.client_approval` says whether the
   * end client may approve posts with this JWT.
   *
   * @param {string} jwt - JWT token to validate
   * @returns {Promise<Object>} Validation result
   */
  async validateJwt(jwt) {
    return this._request('/uploadposts/users/validate-jwt', 'GET', null, false, { Authorization: `Bearer ${jwt}` });
  }

  /**
   * Get user preferences (including calendar settings)
   *
   * @returns {Promise<Object>} User preferences
   */
  async getUserPreferences() {
    return this._request('/uploadposts/users/preferences', 'GET');
  }

  /**
   * Update user preferences (including calendar settings)
   *
   * @param {Object} options - Preferences options
   * @param {number} [options.weekStartDay] - Week start day (0=Sunday, 1=Monday)
   * @returns {Promise<Object>} Updated preferences
   */
  async updateUserPreferences(options = {}) {
    const body = {};
    if (options.weekStartDay !== undefined) body.week_start_day = options.weekStartDay;
    return this._request('/uploadposts/users/preferences', 'POST', body);
  }

  /**
   * Get notification configuration (including webhook settings)
   *
   * @returns {Promise<Object>} Notification config
   */
  async getNotificationConfig() {
    return this._request('/uploadposts/users/notifications', 'GET');
  }

  /**
   * Update notification configuration (including webhook settings)
   *
   * @param {Object} options - Notification config options
   * @param {string[]} [options.webhookEvents] - Webhook event types to subscribe to (upload_completed, social_account_connected, social_account_disconnected, social_account_reauth_required, dm_received, comment_received; phone numbers: sms_received, call_received, voicemail_received, phone_number_activated, phone_number_declined, phone_number_released, phone_number_port_out, phone_number_kyc_comment, phone_number_kyc_resubmitted). `dm_received`, `comment_received` and the phone number events are opt-in.
   * @param {string} [options.webhookUrl] - Webhook URL for notifications. Changing it resets the webhook's failure pause.
   * @param {Object.<string, boolean>} [options.channels] - Channels to turn on or off, e.g. `{ webhook: true, telegram: false }`
   * @param {string} [options.telegramChatId] - Telegram chat id for notifications
   * @param {string} [options.slackWebhookUrl] - Slack incoming webhook URL
   * @param {string} [options.whatsappToPhone] - WhatsApp number for notifications
   * @returns {Promise<Object>} `{ success, notifications }`
   */
  async updateNotificationConfig(options = {}) {
    const body = {};
    if (options.webhookEvents) body.webhook_events = options.webhookEvents;
    if (options.webhookUrl) body.webhook_url = options.webhookUrl;
    if (options.channels) body.channels = options.channels;
    if (options.telegramChatId) body.telegram_chat_id = options.telegramChatId;
    if (options.slackWebhookUrl) body.slack_webhook_url = options.slackWebhookUrl;
    if (options.whatsappToPhone) body.whatsapp_to_phone = options.whatsappToPhone;
    return this._request('/uploadposts/users/notifications', 'POST', body);
  }

  /**
   * Send a test notification through the configured channels
   *
   * @returns {Promise<Object>} Test result
   */
  async testNotifications() {
    return this._request('/uploadposts/users/notifications/test', 'POST', {});
  }

  /**
   * Remove the account webhook (URL and events) and turn the webhook channel
   * off. Telegram, Slack and WhatsApp are left as they are.
   *
   * @returns {Promise<Object>} `{ success, notifications }`
   */
  async deleteNotificationWebhook() {
    return this._request('/uploadposts/users/notifications', 'DELETE');
  }

  /**
   * Rotate the secret that signs every webhook delivery (`X-Upload-Post-Signature`).
   * The old secret stops working at once: update your verifier with the new one.
   *
   * @returns {Promise<Object>} `{ success, webhook_secret }`
   */
  async rotateWebhookSecret() {
    return this._request('/uploadposts/users/webhook-secret', 'POST', {});
  }

  /**
   * Get the webhook of one profile (sent alongside the account webhook)
   *
   * @param {string} profileUsername - Profile username
   * @returns {Promise<Object>} `{ success, profile_username, webhook_url, webhook_events }`
   */
  async getProfileWebhook(profileUsername) {
    return this._request('/uploadposts/users/profile-webhook', 'GET', { profile_username: profileUsername });
  }

  /**
   * Set (or replace) the webhook of one profile. Its deliveries are signed with
   * the account's webhook secret and paused on their own after repeated failures.
   *
   * @param {Object} options
   * @param {string} options.profileUsername - Profile username
   * @param {string} options.webhookUrl - Public https URL
   * @param {Object.<string, boolean>|null} [options.webhookEvents] - Event -> on/off
   *   (`upload_completed`, `social_account_connected`, `social_account_disconnected`,
   *   `social_account_reauth_required`, `dm_received`, `comment_received`). `null`
   *   clears the per-profile selection; omit it to keep the current one.
   * @returns {Promise<Object>} The profile webhook
   */
  async setProfileWebhook(options) {
    const body = { profile_username: options.profileUsername, webhook_url: options.webhookUrl };
    if (options.webhookEvents !== undefined) body.webhook_events = options.webhookEvents;
    return this._request('/uploadposts/users/profile-webhook', 'POST', body);
  }

  /**
   * Remove the webhook of one profile
   *
   * @param {string} profileUsername - Profile username
   * @returns {Promise<Object>} `{ success, message, profile_username }`
   */
  async deleteProfileWebhook(profileUsername) {
    return this._request('/uploadposts/users/profile-webhook', 'DELETE', { profile_username: profileUsername });
  }

  // ==================== Webhook deliveries ====================

  /**
   * List the webhook deliveries of the account (account and per-profile
   * webhooks), newest first. Deliveries are kept for 7 days.
   *
   * Webhooks are delivered at least once: a timeout, connection error, 5xx, 408
   * or 429 is retried up to 6 attempts over about 8.5 hours, with the same
   * `X-Upload-Post-Delivery` id (deduplicate on it). Other 4xx answers are final.
   *
   * @param {Object} [options] - Filters
   * @param {string} [options.event] - e.g. `upload_completed`, `dm_received`
   * @param {('pending'|'delivered'|'failed'|'cancelled')} [options.status]
   * @param {string} [options.requestId] - Deliveries of one upload
   * @param {string} [options.jobId] - Deliveries of one scheduled/async job
   * @param {string} [options.profileUsername] - Deliveries of that profile's webhook
   * @param {number} [options.limit] - Page size, 1-100 (default 20)
   * @param {number} [options.page] - Page number, 1-50 (narrow with filters for older rows)
   * @param {boolean} [options.includePayload] - Include each delivery's `payload`
   *   (left out by default; getWebhookDelivery() always includes it)
   * @returns {Promise<Object>} `{ success, page, limit, total, has_more, retention_days, deliveries }`
   */
  async listWebhookDeliveries(options = {}) {
    const params = {};
    if (options.event) params.event = options.event;
    if (options.status) params.status = options.status;
    if (options.requestId) params.request_id = options.requestId;
    if (options.jobId) params.job_id = options.jobId;
    if (options.profileUsername) params.profile_username = options.profileUsername;
    if (options.limit !== undefined) params.limit = options.limit;
    if (options.page !== undefined) params.page = options.page;
    if (options.includePayload !== undefined) params.include_payload = String(Boolean(options.includePayload));
    return this._request('/uploadposts/webhooks/deliveries', 'GET', params);
  }

  /**
   * Get one webhook delivery, always with its `payload` (the exact body sent).
   * 404 when it does not exist, is older than 7 days or belongs to another account.
   *
   * @param {string} deliveryId - The `delivery_id` (= `X-Upload-Post-Delivery` header)
   * @returns {Promise<Object>} `{ success, delivery }`
   */
  async getWebhookDelivery(deliveryId) {
    return this._request(`/uploadposts/webhooks/deliveries/${this._pathParam('deliveryId', deliveryId)}`, 'GET');
  }

  /**
   * Send a logged delivery again, right away, with the same body. It is a new
   * delivery: own `delivery_id`, the original in `X-Upload-Post-Redelivery-Of`,
   * sent to the webhook URL configured now, and retried like any other.
   *
   * Errors: 404 (unknown, older than 7 days or another account's), 409 with
   * `error.reason` `webhook_removed` / `event_unsubscribed` / `blocked_url`, 503
   * `delivery_log_disabled`.
   *
   * @param {string} deliveryId - The delivery to send again
   * @returns {Promise<Object>} `{ success, delivery }` (the new delivery, with `redelivery_of`)
   */
  async redeliverWebhook(deliveryId) {
    return this._request(`/uploadposts/webhooks/deliveries/${this._pathParam('deliveryId', deliveryId)}/redeliver`, 'POST', {});
  }

  // ==================== Teams ====================

  /**
   * List the members of your team (account owner only; a member acting with
   * `actAsUser` gets 403). When seat limits are enforced each member carries
   * `suspended` / `suspended_reason` (`owner_plan_limit`) and the response adds
   * `plan` and `seat_limit`: after a downgrade the last invited members are
   * suspended, not removed, until you upgrade or remove someone. With team
   * roles on, each member also has `role` (admin, editor, contributor, viewer)
   * and `profiles` (`null` = every profile). Inviting members and changing
   * roles is done by the owner in the dashboard, not with the API key.
   *
   * @returns {Promise<Object>} `{ success, team_members, plan?, seat_limit? }`
   */
  async listTeamMembers() {
    return this._request('/uploadposts/teams/members', 'GET');
  }

  /**
   * List the accounts shared with you as a team member. Each one may carry
   * `suspended` / `suspended_reason`: a suspended seat cannot act on that
   * account (403 `TEAM_SEAT_SUSPENDED`) until its owner upgrades or frees a seat.
   * With team roles on, each account also has your `role` and `profiles` there.
   *
   * @returns {Promise<Object>} `{ success, accounts: [{ owner_email, owner_name, status, suspended?, suspended_reason?, role?, profiles? }] }`
   */
  async listSharedAccounts() {
    return this._request('/uploadposts/teams/shared-with-me', 'GET');
  }

  // ==================== Comments ====================

  /**
   * Get comments on a post, or the replies hanging from one of them
   *
   * Pass `commentId` to read the replies to that comment instead of the
   * post's top-level comments. It is the same question — *what was said
   * here* — so it is the same endpoint with one more parameter, not a
   * separate method per platform.
   *
   * On TikTok this needs the `comments` capability on the connection (see
   * `capabilities` on the TikTok account returned by listUsers()). TikTok grants
   * it at connect time, so an account connected earlier has to be reconnected.
   *
   * Replies (`commentId`) can be read on TikTok, Threads, YouTube, Instagram,
   * Facebook and LinkedIn (company Pages only). X, Bluesky and Reddit answer
   * `400 platform_not_supported`. Notes per platform:
   * - Instagram: `commentId` is the numeric comment id.
   * - Facebook: `postId` is still required (its `{pageId}_` prefix picks the
   *   Page); `commentId` is `{post}_{comment}`.
   * - LinkedIn: pass the full `comment_urn` (`urn:li:comment:(urn:li:activity:N,N)`)
   *   for a single call; a bare numeric id is looked up in the post's first 250
   *   comments, otherwise `404 linkedin_comment_not_found`. `after` is a numeric
   *   offset. Errors: `403 linkedin_personal_not_supported` (personal profile post),
   *   `403 linkedin_page_access_denied` (no longer a Page admin: reconnect).
   * - A malformed `commentId` gives `400 invalid_comment_id`; an unknown one on
   *   Instagram/Facebook gives `404 comment_not_found`. A comment with no replies
   *   is a 200 with an empty list.
   *
   * @param {Object} options - Query options
   * @param {string} options.user - Profile username
   * @param {string} [options.platform='instagram'] - Platform (instagram, facebook, youtube, linkedin, tiktok, threads, x, bluesky, reddit)
   * @param {string} [options.postId] - Native post/media ID (provide postId or postUrl).
   *   Required on TikTok, which has no post URL lookup.
   * @param {string} [options.postUrl] - Full post URL (provide postId or postUrl)
   * @param {string} [options.commentId] - Read the replies to this comment instead
   *   of the post's top-level comments
   * @param {number} [options.limit] - Max number of comments to return
   * @param {string} [options.after] - Pagination cursor for the next page
   *   (`pagination.next_cursor`; a numeric offset on LinkedIn replies)
   * @returns {Promise<Object>} `{ success, comments, pagination? }`
   */
  async getPostComments(options = {}) {
    // Backwards compatibility: getPostComments(user, { postId, postUrl })
    if (typeof options === 'string') {
      options = { user: options, ...(arguments[1] || {}) };
    }
    const params = { platform: options.platform || 'instagram', user: options.user };
    if (options.postId) params.post_id = options.postId;
    if (options.postUrl) params.post_url = options.postUrl;
    if (options.commentId) params.comment_id = options.commentId;
    if (options.limit !== undefined) params.limit = options.limit;
    if (options.after) params.after = options.after;
    return this._request('/uploadposts/comments', 'GET', params);
  }

  /**
   * Send a private reply (DM) to the author of an Instagram comment
   *
   * @param {Object} options - Reply options
   * @param {string} options.user - Profile username
   * @param {string} options.commentId - Comment ID from getPostComments
   * @param {string} options.message - Reply message text
   * @param {Array<{title: string, url: string}>} [options.buttons] - Optional web_url
   *   buttons (max 3) rendered in the Instagram DM. Each item is `{ title, url }`.
   * @returns {Promise<Object>} Reply result
   */
  async replyToComment(options) {
    const body = {
      platform: 'instagram',
      user: options.user,
      comment_id: options.commentId,
      message: options.message
    };
    if (options.buttons) body.buttons = options.buttons;
    return this._request('/uploadposts/comments/reply', 'POST', body);
  }

  /**
   * Post a public reply to an Instagram comment (visible under the original comment)
   *
   * @param {Object} options - Reply options
   * @param {string} options.user - Profile username
   * @param {string} options.commentId - Comment ID from getPostComments
   * @param {string} options.message - Reply message text
   * @returns {Promise<Object>} Reply result with the new comment ID
   */
  async publicReplyToComment(options) {
    return this._request('/uploadposts/comments/public-reply', 'POST', {
      platform: 'instagram',
      user: options.user,
      comment_id: options.commentId,
      message: options.message
    });
  }

  /**
   * Create a comment on a post, or reply to an existing comment
   *
   * One of postId, postUrl, or commentId is required. Pass commentId to reply
   * to an existing comment; pass postId/postUrl to comment on the post itself
   * (Instagram: a top-level comment on your own post, `postId` = the numeric
   * media id, or `postUrl`).
   *
   * On TikTok this needs the `comments` capability on the connection (see
   * `capabilities` on the TikTok account returned by listUsers()). TikTok grants
   * it at connect time, so an account connected earlier has to be reconnected.
   *
   * @param {Object} options - Comment options
   * @param {string} options.user - Profile username
   * @param {string} options.platform - Platform (instagram, facebook, youtube, linkedin, tiktok)
   * @param {string} options.message - Comment text
   * @param {string} [options.postId] - Native post/media ID to comment on
   * @param {string} [options.postUrl] - Full post URL to comment on
   * @param {string} [options.commentId] - Existing comment ID to reply to
   * @param {string} [options.imageUrl] - TikTok: public URL of an image to post as (or with) the comment
   * @returns {Promise<Object>} Created comment result
   */
  async createComment(options) {
    const body = {
      platform: options.platform,
      user: options.user,
      message: options.message
    };
    if (options.commentId) body.comment_id = options.commentId;
    if (options.postId) body.post_id = options.postId;
    if (options.postUrl) body.post_url = options.postUrl;
    const imageUrl = this._pick(options, 'imageUrl', 'image_url');
    if (imageUrl) body.image_url = imageUrl;
    return this._request('/uploadposts/comments/create', 'POST', body);
  }

  /**
   * Delete a comment on a post
   *
   * On TikTok this needs the `comments` capability on the connection (see
   * `capabilities` on the TikTok account returned by listUsers()). TikTok grants
   * it at connect time, so an account connected earlier has to be reconnected.
   *
   * @param {Object} options - Delete options
   * @param {string} options.user - Profile username
   * @param {string} options.platform - Platform (instagram, facebook, youtube, linkedin, tiktok,
   *   threads: a reply of the account, by its numeric Threads media id)
   * @param {string} options.commentId - Comment ID to delete
   * @param {string} [options.postId] - Post identifier (the post URN for LinkedIn).
   *   Recommended on Facebook: the post as `{pageId}_{postId}`, as the comment
   *   listing returns it, so the API finds the comment's Page.
   * @returns {Promise<Object>} Deletion result
   */
  async deleteComment(options) {
    const body = {
      platform: options.platform,
      user: options.user,
      comment_id: options.commentId
    };
    if (options.postId) body.post_id = options.postId;
    return this._request('/uploadposts/comments/delete', 'DELETE', body);
  }

  /**
   * Moderate a comment: hide, like or pin it — and undo any of the three
   *
   * One method for every platform, because it is one question: *do this to
   * that comment*. Each action carries its own inverse:
   *
   *   action              post_id
   *   hide / unhide       required
   *   like / unlike       not sent (the platform likes the comment on its own)
   *   pin / unpin         required
   *
   * On TikTok this needs the `comments` capability on the connection (see
   * `capabilities` on the TikTok account returned by listUsers()). TikTok grants
   * it at connect time, so an account connected earlier has to be reconnected.
   *
   * @param {Object} options - Action options
   * @param {string} options.user - Profile username
   * @param {string} options.platform - Platform (tiktok, facebook, instagram, youtube, threads, bluesky, x)
   * @param {string} options.commentId - Comment to act on
   * @param {('hide'|'unhide'|'like'|'unlike'|'pin'|'unpin'|'approve'|'ignore')} options.action - What to do.
   *   Threads: `hide`/`unhide`, and `approve`/`ignore` for a pending reply of a post
   *   published with `threadsEnableReplyApprovals` (see listThreadsPendingReplies()).
   * @param {string} [options.postId] - Native post ID. Required for hide/unhide and
   *   pin/unpin; never sent for like/unlike. Facebook: the post as
   *   `{pageId}_{postId}`, as the comment listing returns it, so the API finds
   *   the comment's Page.
   *
   * X (`platform: 'x'`, `commentId` = the reply's post id): `like`/`unlike` and
   * `hide`/`unhide` of a reply in the account's own conversations. Each call counts
   * toward the daily X write limit; hiding needs the X permission
   * tweet.moderate.write: the X account must have been connected or reconnected
   * on or after 2026-11-25, otherwise the API answers `403` `x_reconnect_required`.
   * @returns {Promise<Object>} `{ success, platform, action, comment_id, result }`
   */
  async commentAction(options) {
    const body = {
      platform: options.platform,
      user: options.user,
      comment_id: options.commentId,
      action: options.action
    };
    // Liking takes the comment alone; hiding and pinning need the post too.
    const likes = options.action === 'like' || options.action === 'unlike';
    if (!likes && options.postId) body.post_id = options.postId;
    return this._request('/uploadposts/comments/action', 'POST', body);
  }

  // ==================== AutoDM ====================

  /**
   * Start a per-post monitor: answers every new comment on one post, with a
   * private DM on Instagram or a public reply on TikTok, YouTube, Facebook,
   * Threads and Bluesky. Monitors stop after 15 days and a profile can create 2
   * per day. For the whole Instagram account use createAutodmRule() instead.
   *
   * @param {Object} options
   * @param {string} options.profileUsername - Profile username
   * @param {string} options.replyMessage - DM text (Instagram) or public reply
   * @param {('instagram'|'tiktok'|'youtube'|'facebook'|'threads'|'bluesky')} [options.platform='instagram']
   * @param {string} [options.postUrl] - Post URL (required on Instagram)
   * @param {string} [options.postId] - Post id on the other platforms (or postUrl)
   * @param {string[]} [options.replyMessages] - Public replies only: up to 5 alternative texts, rotated
   * @param {Array<{title: string, url: string}>} [options.buttons] - Instagram only: up to 3 link buttons
   * @param {number} [options.monitoringInterval] - Minutes between checks (min and default 15)
   * @param {string|string[]} [options.triggerKeywords] - Only answer comments containing one of these
   * @returns {Promise<Object>} Monitor result with `monitor_id`
   */
  async startAutodm(options) {
    const body = {
      profile_username: options.profileUsername,
      reply_message: options.replyMessage,
    };
    if (options.platform) body.platform = options.platform;
    if (options.postUrl) body.post_url = options.postUrl;
    if (options.postId) body.post_id = options.postId;
    if (options.replyMessages) body.reply_messages = options.replyMessages;
    if (options.buttons) body.buttons = options.buttons;
    if (options.monitoringInterval !== undefined) body.monitoring_interval = options.monitoringInterval;
    if (options.triggerKeywords !== undefined) body.trigger_keywords = options.triggerKeywords;
    return this._request('/uploadposts/autodms/start', 'POST', body);
  }

  /** @private */
  _autodmMonitorAction(action, monitorId) {
    return this._request(`/uploadposts/autodms/${action}`, 'POST', { monitor_id: monitorId });
  }

  /**
   * Stop a per-post monitor (it stays listed with `include_inactive`)
   * @param {string} monitorId - The monitor id
   * @returns {Promise<Object>}
   */
  async stopAutodm(monitorId) {
    return this._autodmMonitorAction('stop', monitorId);
  }

  /**
   * Pause a per-post monitor
   * @param {string} monitorId - The monitor id
   * @returns {Promise<Object>}
   */
  async pauseAutodm(monitorId) {
    return this._autodmMonitorAction('pause', monitorId);
  }

  /**
   * Resume a paused per-post monitor
   * @param {string} monitorId - The monitor id
   * @returns {Promise<Object>}
   */
  async resumeAutodm(monitorId) {
    return this._autodmMonitorAction('resume', monitorId);
  }

  /**
   * Delete a per-post monitor
   * @param {string} monitorId - The monitor id
   * @returns {Promise<Object>}
   */
  async deleteAutodm(monitorId) {
    return this._autodmMonitorAction('delete', monitorId);
  }

  /**
   * List per-post monitors and their stats
   * @param {Object} [options]
   * @param {boolean} [options.includeInactive=false] - Also return stopped/expired monitors
   * @returns {Promise<Object>}
   */
  async getAutodmStatus(options = {}) {
    const params = {};
    if (options.includeInactive !== undefined) params.include_inactive = String(Boolean(options.includeInactive));
    return this._request('/uploadposts/autodms/status', 'GET', params);
  }

  /**
   * Get the log of one per-post monitor
   * @param {string} monitorId - The monitor id
   * @returns {Promise<Object>}
   */
  async getAutodmLogs(monitorId) {
    return this._request('/uploadposts/autodms/logs', 'GET', { monitor_id: monitorId });
  }

  /**
   * Create an account-wide AutoDM rule on Instagram (or a Facebook Page with
   * `platform: 'facebook'`, or TikTok, YouTube, Threads, Bluesky): on Instagram it answers comments on
   * every post and reel (present and future), story replies, story mentions
   * and keyword DMs, with no expiry. Up to 10 rules per Instagram account; they
   * do not count towards the 2 monitors/day. Rules work only from Meta's
   * webhooks: creating one subscribes the account, and if Meta refuses the
   * rule is not created (`502 webhook_subscription_failed`: reconnect Instagram).
   *
   * Other errors (see `error.code`): `400` invalid fields / `reconnect_required`,
   * `409` `duplicate_rule` / `rule_limit_reached` / `rule_creation_in_progress`
   * (retry in a few seconds), `503` `account_rules_disabled`.
   *
   * @param {Object} options
   * @param {string} options.profileUsername - Profile with the Instagram account
   * @param {string} options.replyMessage - DM text (max 1,000 characters; 640 with buttons)
   * @param {Array<('comment'|'story_reply'|'story_mention'|'dm_keyword')>|string} [options.triggers] - Default `['comment']`
   * @param {string|string[]} [options.triggerKeywords] - Up to 20, case- and accent-insensitive.
   *   Required for `dm_keyword`; not applied to `story_mention`. Omit (or `[]`) for no filter.
   * @param {Array<{title: string, url: string}>} [options.buttons] - Up to 3 link buttons
   * @param {number} [options.perUserCooldownHours] - Whole number 0-720 (default 24): one DM per person
   *   per rule in this window. Story/DM triggers never go below 24 (`message_cooldown_hours`).
   * @param {('instagram'|'facebook'|'tiktok'|'youtube'|'threads'|'bluesky')} [options.platform='instagram'] -
   *   `facebook` watches every post of the profile's Facebook Page and answers each new top-level
   *   comment (only the `comment` trigger); `tiktok`, `youtube`, `threads`, `bluesky`: see below
   * @param {('private_reply'|'public_reply'|'both')} [options.replyMode] - Facebook only: one private
   *   Messenger message per comment (default), a public reply, or both
   * @param {string} [options.publicReplyMessage] - Facebook `both`: the public reply under the comment
   * @param {string} [options.pageId] - Facebook only: numeric Page id (from getFacebookPages), needed
   *   when the connection manages several Pages (`messenger_page_unresolved` otherwise)
   *
   * TikTok (Business connection with comment access), YouTube, Threads and Bluesky
   * (`platform: 'tiktok' | 'youtube' | 'threads' | 'bluesky'`) have no comment
   * webhooks: the rule polls the account every `monitoringInterval` minutes and
   * answers each new comment with a PUBLIC reply under it (`comment` trigger and
   * `public_reply` only, no buttons). TikTok, Threads and Bluesky watch the
   * account's posts of the last 7 days (newest 10; posts older than 48 h at most
   * hourly); YouTube reads the newest 50 comment threads of the channel. Only
   * comments written after the rule was created (or resumed) and less than 7 days
   * old are answered. Reply max length: TikTok 150, YouTube 1,000, Threads 500,
   * Bluesky 300. Errors: `400 reconnect_required`, `threads_read_replies_required`.
   * The returned rule carries a `polling` block.
   *
   * @param {string[]} [options.replyMessages] - TikTok/YouTube/Threads/Bluesky: extra public
   *   reply texts, rotated with `replyMessage` (up to 5 texts in total)
   * @param {number} [options.monitoringInterval] - TikTok/YouTube/Threads/Bluesky: minutes between
   *   two reads of the account, 15-1440 (default and minimum 15, YouTube 30; lower values are raised)
   * @returns {Promise<Object>} `{ success, rule }` with `status`, `stats`, `pending` and `webhook` (or `polling`)
   */
  async createAutodmRule(options) {
    const body = {
      profile_username: options.profileUsername,
      reply_message: options.replyMessage,
    };
    if (options.platform) body.platform = options.platform;
    if (options.triggers !== undefined) body.triggers = options.triggers;
    if (options.triggerKeywords !== undefined) body.trigger_keywords = options.triggerKeywords;
    if (options.buttons) body.buttons = options.buttons;
    if (options.perUserCooldownHours !== undefined) body.per_user_cooldown_hours = options.perUserCooldownHours;
    if (options.replyMode) body.reply_mode = options.replyMode;
    if (options.publicReplyMessage !== undefined) body.public_reply_message = options.publicReplyMessage;
    if (options.pageId !== undefined && options.pageId !== null) body.page_id = String(options.pageId);
    if (options.replyMessages !== undefined) body.reply_messages = options.replyMessages;
    if (options.monitoringInterval !== undefined) body.monitoring_interval = options.monitoringInterval;
    return this._request('/uploadposts/autodms/rules', 'POST', body);
  }

  /**
   * List account-wide AutoDM rules. Each rule has `status` (`active`, `paused`,
   * `reconnect_required`, `stopped` with `stop_reason`, `disabled`), `stats`,
   * `pending` and `webhook` (`subscribed`, `receiving_events`, `last_event_at`,
   * `last_event_age_hours`, `hint`, `error`): if no events arrive for an
   * account, it shows here instead of failing silently.
   *
   * @param {Object} [options]
   * @param {string} [options.profileUsername] - Only this profile's rules
   * @returns {Promise<Object>} `{ success, enabled, rules, total }`
   */
  async listAutodmRules(options = {}) {
    const params = {};
    if (options.profileUsername) params.profile_username = options.profileUsername;
    return this._request('/uploadposts/autodms/rules', 'GET', params);
  }

  /** @private */
  _autodmRuleAction(action, ruleId) {
    return this._request(`/uploadposts/autodms/rules/${action}`, 'POST', { rule_id: ruleId });
  }

  /**
   * Pause an account-wide rule (it answers nothing until resumed)
   * @param {string} ruleId - The `rule_id`
   * @returns {Promise<Object>}
   */
  async pauseAutodmRule(ruleId) {
    return this._autodmRuleAction('pause', ruleId);
  }

  /**
   * Resume an account-wide rule. A `stopped` rule comes back only once its
   * Instagram account is connected to its profile again (else `409 rule_stopped`).
   * @param {string} ruleId - The `rule_id`
   * @returns {Promise<Object>}
   */
  async resumeAutodmRule(ruleId) {
    return this._autodmRuleAction('resume', ruleId);
  }

  /**
   * Delete an account-wide rule and its queued events
   * @param {string} ruleId - The `rule_id`
   * @returns {Promise<Object>}
   */
  async deleteAutodmRule(ruleId) {
    return this._autodmRuleAction('delete', ruleId);
  }

  // ==================== Direct messages ====================

  /** camelCase option -> API field, for sendDm / getDmConversations. @private */
  _dmBody(options, map) {
    const out = {};
    for (const [key, value] of Object.entries(options || {})) {
      if (value === undefined) continue;
      // Known camelCase names are mapped; anything else (snake_case or a field
      // added to the API later) is sent as given, so nothing is dropped silently.
      out[map[key] || key] = value;
    }
    return out;
  }

  /**
   * Send a direct message, or a DM action, on Instagram, WhatsApp, Facebook
   * Messenger or Bluesky. One endpoint for every platform, chosen with `platform`.
   *
   * Bluesky needs an app password created with "Allow access to your direct
   * messages" (else `403 bluesky_dm_scope_missing`: reconnect). There
   * `recipientId` is a handle, `@handle`, DID or profile link, or pass
   * `conversationId` (also for groups); `message` is at most 1,000 characters
   * with up to 10 `@mentions`; `attachments` can only share a post
   * (`{ type: 'post', url }`); `senderAction` is `mark_seen`/`mark_read`, `react`,
   * `unreact` (one emoji in `reaction`), `delete`, `accept`, `mute`, `unmute` or
   * `leave`. Buttons, quick replies, templates and typing are rejected with 400.
   * A `504 bluesky_send_unconfirmed` (`retryable: false`) means the DM may have
   * gone out: check the conversation before sending it again.
   *
   * `recipientId` is always sent as a string (Instagram ids are larger than
   * 2^53): a safe-integer number is converted, a bigger one throws. Every send
   * attempt counts towards the daily DM limit (shared with AutoDM replies and
   * private replies to comments), which resets at 00:00 UTC.
   *
   * Instagram takes `message`, `attachments` or both: one file or up to 10,
   * `{ type: 'image'|'video'|'audio'|'file', url (public https) }`. Images are JPEG
   * or PNG up to 8 MB; video, audio and `file` (PDF only) up to 25 MB. Several images
   * go in one message; text always goes first, as its own message, so after a failed
   * call check the conversation before sending it again.
   *
   * Telegram (`platform: 'telegram'`) sends from your own connected bot to a
   * person who started it (`recipientId` = their user id): text, media, buttons
   * (`reply_markup`) and sender actions. Reading Telegram conversations needs
   * update receiving, which is not available yet.
   *
   * WhatsApp (`platform: 'whatsapp'`, open to every account; it sends DMs
   * only, never posts) writes from the WhatsApp Business number connected to
   * the profile. `recipientId` is the phone number in international format.
   * Free text (`message`, up to 4,096 characters), media and interactive
   * messages only go inside the 24-hour customer-service window opened by the
   * person's last message; outside it Meta refuses with `meta_error_code`
   * 131047 and you have to send an approved `template` (see
   * `listDmTemplates`). WhatsApp fields:
   * - `attachments`: one object or up to 10, `{ type: 'image'|'video'|'audio'|'document'|'sticker',
   *   url (https) | media_id (from `uploadDmMedia`), caption?, filename? }`; a
   *   single image/video/document takes `message` as its caption.
   * - `template`: `{ name, language: 'en_US', components: [...] }` (Meta format).
   * - `replyTo`: wamid of the message you answer.
   * - `location`: `{ latitude, longitude, name?, address? }`; `contacts`: 1-10
   *   contacts (`{ name: { formatted_name }, phones: [{ phone }] }`).
   * - Interactive (`message` is the body, max 1,024, no attachments):
   *   `buttons` (up to 3 reply buttons, `{ title (<= 20), id? }` or strings),
   *   `list` (`{ button, sections: [{ title?, rows: [{ id?, title, description? }] }] }`,
   *   10 rows max), `ctaUrl` (`{ display_text, url }`), `header`/`footer` (text, <= 60).
   * - More interactive messages (`message` is the body): `flow` (a WhatsApp Flow,
   *   `{ flow_id | flow_name, cta (<= 30), flow_token?, mode?: 'published'|'draft',
   *   flow_action?: 'navigate'|'data_exchange', screen?, data? }`), `locationRequest: true`
   *   (ask the person to share their location; the reply comes as a location
   *   message), `carousel` (media cards `{ media_url (https), media_type: 'image'|'video',
   *   body? (<= 160), cta_url: { display_text, url } | buttons }`, all cards with the
   *   same kind and number of buttons) and `callButton` (`{ display_text (<= 20),
   *   ttl_minutes? (1-43200), payload? (<= 512) }`, needs the Calling API on the number).
   * - `reaction` (emoji, with `messageId`, or `{ message_id, emoji }`; `''` removes it)
   *   and `senderAction: 'mark_read'|'typing_on'` (on the inbound `messageId`;
   *   `typing: true` with `mark_read` also shows typing) are not messages and do
   *   not count against the daily DM allowance.
   * - Errors: 400 `whatsapp_invalid_request`, 401 `whatsapp_reauth_required`
   *   (reconnect the number); `meta_error_code` 131047 (outside the window: use
   *   a template), 131026 (undeliverable), 131030 (recipient not allowed on a
   *   test number).
   *
   * Facebook Messenger (`platform: 'facebook'`) writes from the profile's
   * connected Facebook Page (`pageId`: another connected Page). `recipientId`
   * is the person's PSID (`sender.id` of the `dm_received` webhook). Only inside
   * Meta's 24-hour window after the person's last message (400
   * `dm_window_blocked` outside it). Messenger fields:
   * - `message`: up to 2,000 characters.
   * - `attachments`: `{ type: 'image'|'video'|'audio'|'file', url (https) |
   *   attachment_id (from `uploadDmMedia({ platform: 'facebook' })`) }`.
   * - `buttons`: up to 3, `{ title, url }` or `{ title, payload }` (needs `message`,
   *   up to 640 characters); `quickReplies`: up to 13, strings or `{ title, payload }`.
   * - `replyTo`: id of the message to quote; `senderAction`: `typing_on`,
   *   `typing_off` or `mark_seen`.
   * - Facebook accounts connected before Messenger was available must reconnect
   *   Facebook once: 403 `messenger_reconnect_required`, with the link in
   *   `err.response.reconnect_url`.
   *
   * Known options are camelCase and mapped to the API names; any other key is
   * sent as given.
   *
   * @param {Object} options
   * @param {('instagram'|'whatsapp'|'facebook'|'bluesky'|'telegram')} options.platform - `facebook` = Messenger
   * @param {string} options.user - Profile username
   * @param {string} [options.recipientId] - Platform id of the person (WhatsApp: phone number; Messenger: PSID; Bluesky: handle/DID)
   * @param {string} [options.conversationId] - Bluesky: send into this conversation
   * @param {string} [options.message] - Text (optional with attachments, templates or senderAction)
   * @param {Object|Object[]} [options.attachments] - Media/attachments (Instagram: `{ type, url }`; WhatsApp: `{ type, url | media_id, caption?, filename? }`; Messenger: `{ type, url | attachment_id }`; Bluesky: a shared post)
   * @param {Array<Object|string>} [options.buttons] - Instagram link buttons `{ title, url }`; WhatsApp reply buttons `{ title, id? }`; Messenger `{ title, url }` or `{ title, payload }` (max 3)
   * @param {Array<Object|string>} [options.quickReplies] - Instagram quick replies; Messenger: up to 13, strings or `{ title, payload }`
   * @param {string} [options.pageId] - Messenger: send from this connected Page instead of the profile's
   * @param {Object|Object[]} [options.genericTemplate] - Instagram generic template
   * @param {string} [options.senderAction] - e.g. `typing_on`, `mark_seen`, `react`; WhatsApp: `mark_read`, `typing_on`; Messenger: `typing_on`, `typing_off`, `mark_seen`
   * @param {string|Object} [options.reaction] - Emoji for `react`; WhatsApp: emoji (with `messageId`) or `{ message_id, emoji }`
   * @param {string} [options.messageId] - Message to react to / mark read / delete (WhatsApp: the inbound wamid)
   * @param {string} [options.replyTo] - Message to reply to (WhatsApp: wamid; Messenger: message id)
   * @param {Object} [options.template] - WhatsApp approved template `{ name, language, components }` (works outside the 24 h window)
   * @param {Object} [options.location] - WhatsApp location `{ latitude, longitude, name?, address? }`
   * @param {Object[]} [options.contacts] - WhatsApp contacts (1-10)
   * @param {Object} [options.list] - WhatsApp interactive list `{ button, sections }`
   * @param {Object} [options.ctaUrl] - WhatsApp CTA URL button `{ display_text, url }`
   * @param {Object|string} [options.header] - WhatsApp interactive header (text, max 60)
   * @param {string} [options.footer] - WhatsApp interactive footer (max 60)
   * @param {boolean} [options.typing] - WhatsApp: with `senderAction: 'mark_read'`, also show typing
   * @param {Object} [options.flow] - WhatsApp Flow `{ flow_id | flow_name, cta, flow_token?, mode?, flow_action?, screen?, data? }`
   * @param {boolean} [options.locationRequest] - WhatsApp: ask the person to share their location
   * @param {Object[]} [options.carousel] - WhatsApp media carousel cards
   * @param {Object} [options.callButton] - WhatsApp call button `{ display_text, ttl_minutes?, payload? }`
   * @returns {Promise<Object>} Send result (Bluesky: `conversation_id`, `message_id`)
   */
  async sendDm(options) {
    // Ids go as strings: Instagram ids are larger than 2^53, so a JS number has
    // already lost digits. A safe integer is converted; a bigger one is refused.
    const recipient = options && options.recipientId !== undefined ? options.recipientId : options && options.recipient_id;
    if (typeof recipient === 'number' || typeof recipient === 'bigint') {
      if (typeof recipient === 'number' && !Number.isSafeInteger(recipient)) {
        throw new Error('recipientId must be a string: this number is larger than 2^53 and has lost digits. Pass the id as a string.');
      }
      const key = options.recipientId !== undefined ? 'recipientId' : 'recipient_id';
      options = { ...options, [key]: String(recipient) };
    }
    const body = this._dmBody(options, {
      recipientId: 'recipient_id',
      conversationId: 'conversation_id',
      quickReplies: 'quick_replies',
      genericTemplate: 'generic_template',
      senderAction: 'sender_action',
      messageId: 'message_id',
      replyTo: 'reply_to',
      pageId: 'page_id',
      facebookPageId: 'facebook_page_id',
      ctaUrl: 'cta_url',
      locationRequest: 'location_request',
      callButton: 'call_button',
    });
    return this._request('/uploadposts/dms/send', 'POST', body);
  }

  /**
   * List DM conversations with their latest messages, on Instagram,
   * WhatsApp, Facebook Messenger or Bluesky. Each message has `from`/`to`/`message`/
   * `direction`; Bluesky adds `reactions`, `reply_to`, `status`
   * (`request`/`accepted`), `unread_count`, `muted`, `kind` (`direct`/`group`).
   * On Bluesky at most 25 conversations come per page; ones past the time
   * budget carry only their last message and `messages_truncated: true`.
   * WhatsApp: the stored inbox of the connected number (`participantId` = a
   * phone number); inbound media carry a `media_id` to fetch with
   * `downloadDmMedia({ platform: 'whatsapp', user, mediaId })`.
   * Messenger (`platform: 'facebook'`): the conversations of the profile's
   * Facebook Page (`pageId`: another connected Page), with the customer's name
   * and picture; a Facebook account connected before Messenger was available
   * gets 403 `messenger_reconnect_required` (with `reconnect_url`) until it
   * reconnects Facebook once.
   *
   * @param {Object} options
   * @param {('instagram'|'whatsapp'|'facebook'|'bluesky'|'telegram')} options.platform - `facebook` = Messenger
   * @param {string} options.user - Profile username
   * @param {number} [options.limit] - Conversations per page (Bluesky max 25)
   * @param {string} [options.cursor] - `pagination.next_cursor` of the previous page
   * @param {string|number} [options.since] - Unix seconds/ms or ISO 8601
   * @param {string} [options.participantId] - Only the 1:1 conversation with this person (Bluesky: handle/DID)
   * @param {number} [options.messagesLimit] - Messages per conversation, 1-25 (default 10)
   * @param {string} [options.conversationId] - Bluesky: one conversation (direct or group)
   * @param {string} [options.messagesCursor] - Bluesky: older messages of `conversationId`
   * @param {('request'|'accepted')} [options.status] - Bluesky: requests or accepted chats
   * @param {'unread'} [options.readState] - Bluesky: only unread conversations
   * @param {string} [options.pageId] - Messenger: read this connected Page instead of the profile's
   * @returns {Promise<Object>} `{ success, conversations, pagination, ... }`
   */
  async getDmConversations(options) {
    const params = this._dmBody(options, {
      participantId: 'participant_id',
      messagesLimit: 'messages_limit',
      conversationId: 'conversation_id',
      messagesCursor: 'messages_cursor',
      readState: 'read_state',
      pageId: 'page_id',
      facebookPageId: 'facebook_page_id',
    });
    return this._request('/uploadposts/dms/conversations', 'GET', params);
  }

  /**
   * Add the multipart `file` part of a DM upload. A local path keeps its name
   * (its type comes from the extension); a Buffer or stream should come with
   * `filename` (with extension) or `contentType`, or the API gets
   * `application/octet-stream` and WhatsApp takes it as a document.
   * @private
   */
  _appendDmFile(form, file, filename, contentType) {
    const opts = {};
    if (filename) opts.filename = filename;
    if (contentType) opts.contentType = contentType;
    if (typeof file === 'string') {
      if (/^https?:\/\//i.test(file)) {
        throw new Error('Upload-Post: file must be a local path, a Buffer or a stream (a URL can go straight in sendDm attachments)');
      }
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
        throw new Error(`Upload-Post: file not found: ${file}`);
      }
      form.append('file', createReadStream(file), opts);
    } else if (Buffer.isBuffer(file)) {
      form.append('file', file, { filename: 'file', ...opts });
    } else if (file && typeof file.pipe === 'function') {
      form.append('file', file, opts);
    } else {
      throw new Error('Upload-Post: file is required (a local path, a Buffer or a stream)');
    }
  }

  /**
   * Options -> query string for the DM endpoints that read `user`/`platform`
   * from the URL (DELETE included). camelCase keys become snake_case; every
   * key is sent. @private
   */
  _dmQuery(options) {
    const query = {};
    for (const [key, value] of Object.entries(options || {})) {
      if (value === undefined || value === null) continue;
      const name = this._apiKey(key);
      if (Array.isArray(value)) query[name] = value.join(',');
      else if (typeof value === 'object') query[name] = JSON.stringify(value);
      else query[name] = typeof value === 'boolean' ? String(value) : value;
    }
    return query;
  }

  /**
   * Upload a file to send it in a WhatsApp or Messenger DM (`POST /dms/media`, multipart).
   * Returns `{ success, platform, type, media_id, mime_type, filename, size }`:
   * send it with `sendDm({ platform: 'whatsapp', ..., attachments: { type, media_id } })`.
   * Messenger (`platform: 'facebook'`, up to 25 MB; `type` image, video, audio
   * or file) stores a reusable attachment of the Page and returns
   * `attachment_id`: send it as `attachments: { type, attachment_id }`.
   * A file that is already at a public https URL does not need this: put the
   * `url` in the attachment instead.
   *
   * WhatsApp limits: image 5 MB (JPEG/PNG), video 16 MB (MP4/3GPP), audio
   * 16 MB, document 100 MB, sticker 500 KB (WebP). Without `type` it is
   * worked out from the file type (anything else goes as a document).
   *
   * @param {Object} options
   * @param {string} options.user - Profile username
   * @param {string|Buffer|import('stream').Readable} options.file - Local path, Buffer or stream
   * @param {('whatsapp'|'facebook')} [options.platform] - Default `whatsapp`; `facebook` = Messenger
   * @param {('image'|'video'|'audio'|'document'|'sticker'|'file')} [options.type] - Force the media type (Messenger: image, video, audio, file)
   * @param {string} [options.pageId] - Messenger: a connected Page other than the profile's
   * @param {string} [options.filename] - Name of the part (Buffer/stream: give it an extension)
   * @param {string} [options.contentType] - MIME type of the part (e.g. `image/jpeg`)
   * @returns {Promise<Object>} `{ success, platform, type, media_id, mime_type, filename, size }` (Messenger: `attachment_id`, `page_id`)
   */
  async uploadDmMedia(options = {}) {
    const { file, filename, contentType, ...rest } = options || {};
    const form = new FormData();
    for (const [key, value] of Object.entries(rest)) {
      if (value !== undefined) this._appendField(form, this._apiKey(key), value);
    }
    this._appendDmFile(form, file, filename, contentType);
    return this._request('/uploadposts/dms/media', 'POST', form, true);
  }

  /**
   * List the WhatsApp message templates of the connected number (its WhatsApp
   * Business Account). Only `APPROVED` templates can be sent; a template is the
   * only way to write to someone outside the 24-hour customer-service window.
   *
   * @param {Object} options
   * @param {string} options.user - Profile username
   * @param {('whatsapp')} [options.platform] - Default `whatsapp`
   * @param {number} [options.limit] - 1-200 (default 100)
   * @param {string} [options.status] - `APPROVED`, `PENDING`, `REJECTED`...
   * @param {string} [options.name] - Only the template with this name
   * @returns {Promise<Object>} `{ success, templates: [{ id, name, status, category, language, components, quality_score, rejected_reason }] }`
   */
  async listDmTemplates(options = {}) {
    return this._request('/uploadposts/dms/templates', 'GET', this._dmQuery(options));
  }

  /**
   * Create a WhatsApp message template and send it to Meta for review (it
   * comes back `PENDING` and turns `APPROVED` or `REJECTED`). Give Meta's
   * `components`, or the shorthand: `body` (text with `{{1}}` variables),
   * `examples` (sample values for them), `header` (text), `footer` and
   * `buttons` (`[{ text, url? | phone_number? }]`, neither = quick reply).
   * Every option is sent in the JSON body.
   *
   * @param {Object} options
   * @param {string} options.user - Profile username
   * @param {string} options.name - Lowercase letters, digits and `_`
   * @param {('whatsapp')} [options.platform] - Default `whatsapp`
   * @param {('MARKETING'|'UTILITY'|'AUTHENTICATION')} [options.category] - Default `UTILITY`
   * @param {string} [options.language] - Default `en_US`
   * @param {Object[]} [options.components] - Meta template components
   * @param {string} [options.body] - Shorthand body text
   * @param {string[]} [options.examples] - Sample values for the body variables
   * @param {string} [options.header] - Shorthand text header
   * @param {string} [options.footer] - Shorthand footer
   * @param {Object[]} [options.buttons] - Shorthand buttons
   * @returns {Promise<Object>} `{ success, template: { id, status, category } }`
   */
  async createDmTemplate(options = {}) {
    return this._call('POST', '/uploadposts/dms/templates', options);
  }

  /**
   * Delete a WhatsApp message template (every language of that name).
   *
   * @param {Object} options
   * @param {string} options.user - Profile username
   * @param {string} options.name - Template name
   * @param {('whatsapp')} [options.platform] - Default `whatsapp`
   * @returns {Promise<Object>} `{ success }`
   */
  async deleteDmTemplate(options = {}) {
    return this._request('/uploadposts/dms/templates', 'DELETE', null, false, {}, { params: this._dmQuery(options) });
  }

  /**
   * The WhatsApp Business profile of the connected number.
   *
   * @param {Object} options
   * @param {string} options.user - Profile username
   * @returns {Promise<Object>} `{ success, profile: { about, address, description, email, profile_picture_url, websites, vertical }, phone_number, verified_name }`
   */
  async getWhatsappBusinessProfile(options = {}) {
    return this._request('/uploadposts/dms/whatsapp/profile', 'GET', this._dmQuery(options));
  }

  /**
   * Update the WhatsApp Business profile of the connected number. Only the
   * fields sent change. With `file` (profile photo, JPEG/PNG up to 5 MB) the
   * request goes as multipart and `websites` as a comma-separated list.
   *
   * @param {Object} options
   * @param {string} options.user - Profile username
   * @param {string} [options.about] - Up to 139 characters
   * @param {string} [options.address] - Up to 256
   * @param {string} [options.description] - Up to 512
   * @param {string} [options.email] - Up to 128
   * @param {string[]} [options.websites] - Up to 2 http(s) URLs
   * @param {string} [options.vertical] - `RETAIL`, `RESTAURANT`, `PROF_SERVICES`, `OTHER`...
   * @param {string|Buffer|import('stream').Readable} [options.file] - Profile photo
   * @param {string} [options.filename] - Photo part name (Buffer/stream: with extension)
   * @param {string} [options.contentType] - Photo MIME type (`image/jpeg`, `image/png`)
   * @returns {Promise<Object>} `{ success, profile }`
   */
  async updateWhatsappBusinessProfile(options = {}) {
    const { file, filename, contentType, ...rest } = options || {};
    if (file === undefined || file === null) {
      return this._call('POST', '/uploadposts/dms/whatsapp/profile', rest);
    }
    const form = new FormData();
    for (const [key, value] of Object.entries(rest)) {
      if (value === undefined) continue;
      const name = this._apiKey(key);
      if (name === 'websites' && Array.isArray(value)) form.append(name, value.join(','));
      else this._appendField(form, name, value);
    }
    this._appendDmFile(form, file, filename, contentType);
    return this._request('/uploadposts/dms/whatsapp/profile', 'POST', form, true);
  }

  /**
   * The QR codes / wa.me short links of the connected WhatsApp number. Each
   * opens a chat with the number and a prefilled message.
   *
   * @param {Object} options
   * @param {string} options.user - Profile username
   * @returns {Promise<Object>} `{ success, qr_codes: [{ code, prefilled_message, deep_link_url, qr_image_url }] }`
   */
  async listWhatsappQrCodes(options = {}) {
    return this._request('/uploadposts/dms/whatsapp/qr', 'GET', this._dmQuery(options));
  }

  /**
   * Create a WhatsApp QR code / short link, or change the prefilled message
   * of an existing one (`code`).
   *
   * @param {Object} options
   * @param {string} options.user - Profile username
   * @param {string} options.prefilledMessage - Up to 140 characters
   * @param {string} [options.code] - Existing code to edit
   * @returns {Promise<Object>} `{ success, qr_code: { code, prefilled_message, deep_link_url, qr_image_url } }`
   */
  async createWhatsappQrCode(options = {}) {
    return this._call('POST', '/uploadposts/dms/whatsapp/qr', options);
  }

  /**
   * Delete a WhatsApp QR code / short link.
   *
   * @param {Object} options
   * @param {string} options.user - Profile username
   * @param {string} options.code - The `code` to delete
   * @returns {Promise<Object>} `{ success }`
   */
  async deleteWhatsappQrCode(options = {}) {
    return this._request('/uploadposts/dms/whatsapp/qr', 'DELETE', null, false, {}, { params: this._dmQuery(options) });
  }

  // ==================== Post Management ====================

  /**
   * Retry a failed post
   *
   * Provide the request_id (from an async upload) or the job_id (from a
   * scheduled/queued upload).
   *
   * @param {Object} options - Retry options
   * @param {string} [options.requestId] - The request_id of the post to retry
   * @param {string} [options.jobId] - The job_id of the post to retry
   * @returns {Promise<Object>} Retry result
   */
  async retryPost(options = {}) {
    const body = {};
    if (options.requestId) body.request_id = options.requestId;
    if (options.jobId) body.job_id = options.jobId;
    return this._request('/uploadposts/posts/retry', 'POST', body);
  }

  /**
   * Unpublish (delete) a post from the platform
   *
   * Not available for Instagram (Meta only allows it through Facebook Login and
   * Upload-Post connects Instagram with Instagram Login: delete it in the app),
   * TikTok (no delete API) or Reddit; those answer 400 with the reason.
   *
   * Threads: `postId` is the numeric Threads media id Upload-Post returned. Threads
   * allows 100 deletes per account and 24 h (`429 threads_rate_limited`); a
   * connection made before the delete permission answers `403
   * threads_reconnect_required` (reconnect Threads).
   *
   * @param {Object} options - Unpublish options
   * @param {string} options.user - Profile username
   * @param {string} options.platform - Platform (facebook, youtube, x, linkedin, threads, pinterest, bluesky, google_business, telegram)
   * @param {string} options.postId - Native post ID to unpublish
   * @param {boolean} [options.deleteAllMessages] - Telegram: delete every message of the
   *   post (album, caption rest, first comment), not only `postId`
   * @returns {Promise<Object>} Unpublish result
   */
  async unpublishPost(options) {
    // Extra options (e.g. Telegram `deleteAllMessages`) go through as API fields.
    const { platform, user, postId, ...rest } = options;
    const body = { platform, user, post_id: postId };
    for (const [key, value] of Object.entries(rest)) {
      if (value !== undefined) body[this._apiKey(key)] = value;
    }
    return this._request('/uploadposts/posts/unpublish', 'POST', body);
  }

  // ==================== Resource endpoints ====================
  //
  // Post actions, best times, the queue, and the Telegram, Bluesky and Google
  // Business management endpoints all go through _call(): every option is sent
  // to the API, nothing is dropped. Top-level camelCase keys become the API's
  // snake_case (`locationId` -> `location_id`; snake_case keys are sent as
  // given) and nested objects are sent untouched, so Telegram / Google objects
  // keep their own shape. Path parameters (`draftId`, `nsid`...) are taken out
  // of the options. A file field (`file`, `photo`, `sticker`, `avatar`,
  // `telegramMedia`...) given as a local path, stream or Buffer turns the
  // request into multipart/form-data; URLs and Telegram file_ids stay strings.

  /** @private */
  _apiKey(key) {
    if (!/[A-Z]/.test(key) || UploadPost.KEEP_CAMEL_KEYS.has(key)) return key;
    return key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
  }

  /** @private */
  _isUploadValue(value) {
    if (Buffer.isBuffer(value)) return true;
    if (value && typeof value === 'object' && typeof value.pipe === 'function') return true;
    if (typeof value !== 'string' || !value) return false;
    const lower = value.toLowerCase();
    if (lower.startsWith('http://') || lower.startsWith('https://')) return false;
    try {
      return fs.statSync(value).isFile();
    } catch {
      return false;
    }
  }

  /** @private */
  async _call(method, path, options = {}, defaults = {}) {
    const params = {};
    for (const [key, value] of Object.entries({ ...defaults, ...(options || {}) })) {
      if (value === undefined) continue;
      params[this._apiKey(key)] = value;
    }
    const endpoint = path.replace(/\{(\w+)\}/g, (_, name) => {
      const value = params[name];
      delete params[name];
      if (value === undefined || value === null || value === '') {
        throw new Error(`Upload-Post: ${name} is required`);
      }
      return encodeURIComponent(String(value));
    });

    if (method === 'GET') {
      const query = {};
      for (const [key, value] of Object.entries(params)) {
        if (value === null) continue;
        if (Array.isArray(value)) query[key] = value.join(',');
        else if (typeof value === 'object') query[key] = JSON.stringify(value);
        else if (typeof value === 'boolean') query[key] = String(value);
        else query[key] = value;
      }
      return this._request(endpoint, 'GET', Object.keys(query).length ? query : null);
    }

    const fileKeys = Object.keys(params).filter(
      (key) => UploadPost.FILE_FIELDS.has(key) && this._isUploadValue(params[key])
    );
    if (fileKeys.length) {
      const form = new FormData();
      for (const [key, value] of Object.entries(params)) {
        if (fileKeys.includes(key)) {
          if (typeof value === 'string') form.append(key, createReadStream(value));
          else if (Buffer.isBuffer(value)) form.append(key, value, { filename: key });
          else form.append(key, value);
        } else {
          this._appendField(form, key, value);
        }
      }
      return this._request(endpoint, method, form, true);
    }
    return this._request(endpoint, method, params);
  }

  /**
   * Run one operation of the OpenAPI spec. Behind every generated method (see
   * UploadPost.OPENAPI_OPERATIONS): option keys are camelCase or the API's own
   * names, path parameters go in the URL, query parameters in the query string
   * and the rest in the JSON body (a list goes comma-separated in the query, or
   * JSON-encoded where the API reads JSON: meta.qj). A file field given as a local
   * path, stream or Buffer turns the body into multipart/form-data.
   * @private
   */
  async _op(name, options = {}) {
    const [method, route, meta = {}] = UploadPost.OPENAPI_OPERATIONS[name];
    const opts = { ...(options || {}) };
    const headers = {};
    if (meta.bearer) {
      const { token } = opts;
      delete opts.token;
      if (!token) throw new Error('Upload-Post: token (the profile JWT) is required');
      headers.Authorization = `Bearer ${token}`;
    }
    const known = new Set([...(meta.q || []), ...(meta.b || []), ...(route.match(/\{(\w+)\}/g) || []).map((p) => p.slice(1, -1))]);
    const params = {};
    for (const [key, value] of Object.entries(opts)) {
      if (value === undefined) continue;
      const apiKey = this._apiKey(key);
      // meta.k: the API's own body names are camelCase (LinkedIn's), so an option
      // that is not listed goes with the name it was given.
      params[known.has(key) || (meta.k && !known.has(apiKey)) ? key : apiKey] = value;
    }
    const endpoint = route.replace(/\{(\w+)\}/g, (_, pathName) => {
      const value = params[pathName];
      delete params[pathName];
      if (value === undefined || value === null || value === '') {
        throw new Error(`Upload-Post: ${pathName} is required`);
      }
      return encodeURIComponent(String(value));
    });

    const query = {};
    const body = {};
    for (const [key, value] of Object.entries(params)) {
      const inQuery = method === 'GET' || (meta.q || []).includes(key) || (method === 'DELETE' && !meta.b);
      if (!inQuery) {
        body[key] = value;
      } else if (value !== null) {
        if (Array.isArray(value)) query[key] = (meta.qj || []).includes(key) ? JSON.stringify(value) : value.join(',');
        else if (typeof value === 'object') query[key] = JSON.stringify(value);
        else if (typeof value === 'boolean') query[key] = String(value);
        else query[key] = value;
      }
    }
    const config = {};
    if (meta.raw) config.responseType = meta.raw === 'text' ? 'text' : 'arraybuffer';
    // JSON or a file (a task's status, then its file): told apart by the Content-Type.
    if (meta.raw === 'mixed') config.decode = true;
    if (method === 'GET') {
      return this._request(endpoint, method, Object.keys(query).length ? query : null, false, headers, config);
    }
    if (method === 'DELETE' && !meta.b && !Object.keys(body).length) {
      // Query parameters of a DELETE go in the query string (not in a JSON body).
      if (Object.keys(query).length) config.params = query;
      return this._request(endpoint, method, null, false, headers, config);
    }
    if (Object.keys(query).length) config.params = query;

    const fileFields = new Set(meta.f || []);
    const isFile = (key, value) => (fileFields.has(key) || UploadPost.FILE_FIELDS.has(key))
      && (Array.isArray(value) ? value.length > 0 && value.every((v) => this._isUploadValue(v)) : this._isUploadValue(value));
    const fileKeys = Object.keys(body).filter((key) => isFile(key, body[key]));
    if (fileKeys.length || meta.mp) {
      const form = new FormData();
      const appendFile = (key, value) => {
        if (typeof value === 'string') form.append(key, createReadStream(value));
        else if (Buffer.isBuffer(value)) form.append(key, value, { filename: key.replace(/\[\]$/, '') });
        else form.append(key, value);
      };
      for (const [key, value] of Object.entries(body)) {
        if (!fileKeys.includes(key)) this._appendField(form, key, value);
        else if (Array.isArray(value)) value.forEach((v) => appendFile(key, v));
        else appendFile(key, value);
      }
      return this._request(endpoint, method, form, true, headers, config);
    }
    return this._request(endpoint, method, body, false, headers, config);
  }

  /**
   * Use your own Google OAuth client for a profile's YouTube.
   *
   * @deprecated Legacy: the API no longer documents this endpoint (profiles
   * already set up keep working). Kept so code that calls it does not break.
   *
   * `POST /api/uploadposts/users/youtube/credentials`
   * @param {Object} options - `profileUsername`, `clientId`, `clientSecret`
   * @returns {Promise<Object>}
   */
  async setYoutubeOauthClient(options = {}) {
    return this._call('POST', '/uploadposts/users/youtube/credentials', options);
  }

  // ---- Posts: edit, repost, actions ----
  /**
   * Edit a published post (Facebook, LinkedIn, X, Google Business, Telegram: text, buttons, pin/unpin, stop a poll, live location, replace the media).
   * YouTube: `title`, `description`, `tags`, `privacyStatus`, `categoryId`, `publishAt`,
   * `hasPaidProductPlacement`, `defaultLanguage`, `embeddable`, `publicStatsViewable`,
   * `selfDeclaredMadeForKids`, `containsSyntheticMedia`, `license`, `recordingDate`,
   * `localizations`, `localizationsRemove`, `brandPartner` (the YouTube camelCase names are sent as they are).
   * @see https://docs.upload-post.com/api/edit-post
   * @param {Object} options - `user`, `platform`, `postId` and any other API field
   * @returns {Promise<Object>}
   */
  async editPost(options = {}) {
    return this._call('POST', '/uploadposts/posts/edit', options);
  }

  /**
   * Repost / reshare a post (LinkedIn, X, Threads; Telegram forward or copy with `mode`, `post_ids`, `all_messages`).
   * @see https://docs.upload-post.com/api/repost
   * @param {Object} options - `user`, `platform` and any other API field (optional: `postId`)
   * @returns {Promise<Object>}
   */
  async repostPost(options = {}) {
    return this._call('POST', '/uploadposts/posts/repost', options);
  }

  /**
   * Act on a published post: Telegram reactions and forward/copy; Bluesky bookmark/unbookmark, pin/unpin, reply and quote settings, detach/reattach quotes.
   * X: `unrepost`, `bookmark` (alias `save`, optional `folderId`), `unbookmark`. Each
   * counts toward the daily X write limit; bookmarks need the X bookmark permission:
   * the X account must have been connected or reconnected on or after 2026-11-25,
   * otherwise the API answers `403` `x_reconnect_required`.
   * @see https://docs.upload-post.com/api/bluesky-post-actions
   * @param {Object} options - `user`, `platform`, `action` and any other API field
   * @returns {Promise<Object>}
   */
  async postAction(options = {}) {
    return this._call('POST', '/uploadposts/posts/action', options);
  }

  /**
   * Save a post: a Pinterest Pin to a board, or a Bluesky bookmark (`platform: "bluesky"`).
   * @see https://docs.upload-post.com/api/save-pin
   * @param {Object} options - `user`, `postId` and any other API field
   * @returns {Promise<Object>}
   */
  async savePost(options = {}) {
    return this._call('POST', '/uploadposts/posts/save', options);
  }

  // ---- Best time to post and queue ----
  /**
   * Best hours to publish for a connected account, with `source` and `confidence` (`timezone`, `top`, `refresh`, `page_urn`, `facebook_page_id`).
   * @see https://docs.upload-post.com/api/best-times
   * @param {Object} options - `profileUsername`, `platform` and any other API field
   * @returns {Promise<Object>}
   */
  async getBestTimes(options = {}) {
    return this._call('GET', '/uploadposts/best-times', options);
  }

  /**
   * Queue settings, including `slots_mode`, `auto_slots` and `effective_slots`.
   * `configured` is `false` while the queue of the profile was never saved
   * (`queue_settings` then shows the defaults).
   * @see https://docs.upload-post.com/api/queue-system
   * @param {Object} options - `profileUsername` and any other API field
   * @returns {Promise<Object>}
   */
  async getQueueSettings(options = {}) {
    return this._call('GET', '/uploadposts/queue/settings', options);
  }

  /**
   * Update the queue. `slots: "auto"` (or `slots_mode: "auto"`) fills the best hours automatically (`auto_slots_count`, `auto_platforms`, `refresh`); a `slots` array switches back to fixed slots.
   * @see https://docs.upload-post.com/api/queue-system
   * @param {Object} options - `profileUsername` and any other API field
   * @returns {Promise<Object>}
   */
  async updateQueueSettings(options = {}) {
    return this._call('POST', '/uploadposts/queue/settings', options);
  }

  /**
   * Upcoming queue slots and what is scheduled in each (`count`, max 50).
   * @see https://docs.upload-post.com/api/queue-system
   * @param {Object} options - `profileUsername` and any other API field
   * @returns {Promise<Object>}
   */
  async getQueuePreview(options = {}) {
    return this._call('GET', '/uploadposts/queue/preview', options);
  }

  /**
   * Next free queue slot.
   * @see https://docs.upload-post.com/api/queue-system
   * @param {Object} options - `profileUsername` and any other API field
   * @returns {Promise<Object>}
   */
  async getNextQueueSlot(options = {}) {
    return this._call('GET', '/uploadposts/queue/next-slot', options);
  }

  /**
   * Mark a queue slot (ISO 8601, UTC) as full.
   * @see https://docs.upload-post.com/api/queue-system
   * @param {Object} options - `profileUsername`, `slotDatetime` and any other API field
   * @returns {Promise<Object>}
   */
  async markQueueSlotFull(options = {}) {
    return this._call('POST', '/uploadposts/queue/slot-full', options);
  }

  /**
   * Unmark a queue slot marked as full.
   * @see https://docs.upload-post.com/api/queue-system
   * @param {Object} options - `profileUsername`, `slotDatetime` and any other API field
   * @returns {Promise<Object>}
   */
  async unmarkQueueSlotFull(options = {}) {
    return this._call('DELETE', '/uploadposts/queue/slot-full', options);
  }

  // ---- Telegram: chat, members and invite links ----
  /**
   * Chat details, subscribers/members and administrators (`include_administrators`, `return_bots`).
   * @see https://docs.upload-post.com/api/telegram-chat-insights
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramChatInfo(options = {}) {
    return this._call('GET', '/uploadposts/telegram/chat-info', options);
  }

  /**
   * Change the chat title, description, photo (file or `photo_url`), permissions, slow mode, sticker set...
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async updateTelegramChatInfo(options = {}) {
    return this._call('PATCH', '/uploadposts/telegram/chat-info', options);
  }

  /**
   * Boosts of the chat (with `user_id`: that user's boosts).
   * @see https://docs.upload-post.com/api/telegram-chat-insights
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramBoosts(options = {}) {
    return this._call('GET', '/uploadposts/telegram/boosts', options);
  }

  /**
   * Read one member (`user_id`) or list the administrators.
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramMember(options = {}) {
    return this._call('GET', '/uploadposts/telegram/members', options);
  }

  /**
   * Ban, unban, restrict, promote or give a custom title to a member (`action`).
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async moderateTelegramMember(options = {}) {
    return this._call('POST', '/uploadposts/telegram/members', options);
  }

  /**
   * Create an invite link (name, expiry, member limit, join requests, subscription).
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async createTelegramInviteLink(options = {}) {
    return this._call('POST', '/uploadposts/telegram/invite-links', options);
  }

  /**
   * Edit an invite link.
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async editTelegramInviteLink(options = {}) {
    return this._call('PATCH', '/uploadposts/telegram/invite-links', options);
  }

  /**
   * Revoke an invite link.
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async revokeTelegramInviteLink(options = {}) {
    return this._call('DELETE', '/uploadposts/telegram/invite-links', options);
  }

  /**
   * Generate a new primary invite link (the previous one stops working).
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async createTelegramPrimaryInviteLink(options = {}) {
    return this._call('POST', '/uploadposts/telegram/invite-links/primary', options);
  }

  /**
   * Approve or decline a request to join the chat.
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async answerTelegramJoinRequest(options = {}) {
    return this._call('POST', '/uploadposts/telegram/join-requests', options);
  }

  /**
   * Custom emoji that can be used as forum topic icons.
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramTopicIcons(options = {}) {
    return this._call('GET', '/uploadposts/telegram/topics/icons', options);
  }

  /**
   * Create a forum topic.
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async createTelegramTopic(options = {}) {
    return this._call('POST', '/uploadposts/telegram/topics', options);
  }

  /**
   * Edit, close, reopen, hide, unhide or unpin a forum topic.
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async editTelegramTopic(options = {}) {
    return this._call('PATCH', '/uploadposts/telegram/topics', options);
  }

  /**
   * Delete a forum topic.
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async deleteTelegramTopic(options = {}) {
    return this._call('DELETE', '/uploadposts/telegram/topics', options);
  }

  /**
   * Unpin every message of the chat (or of a topic).
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async unpinAllTelegramMessages(options = {}) {
    return this._call('POST', '/uploadposts/telegram/unpin-all', options);
  }

  /**
   * Make the bot leave the connected chat.
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async leaveTelegramChat(options = {}) {
    return this._call('POST', '/uploadposts/telegram/leave', options);
  }

  /**
   * Approve or decline a suggested post in a channel direct messages chat.
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async answerTelegramSuggestedPost(options = {}) {
    return this._call('POST', '/uploadposts/telegram/suggested-posts', options);
  }

  /**
   * Last messages of a user's personal channel.
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user`, `userId` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramUserPersonalChatMessages(options = {}) {
    return this._call('GET', '/uploadposts/telegram/users/{user_id}/personal-chat-messages', options);
  }

  /**
   * Profile audios of a Telegram user.
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user`, `userId` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramUserProfileAudios(options = {}) {
    return this._call('GET', '/uploadposts/telegram/users/{user_id}/profile-audios', options);
  }

  /**
   * Backdrops available for the Telegram share screen theme.
   * @see https://docs.upload-post.com/api/telegram-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramShareThemeBackdrops(options = {}) {
    return this._call('GET', '/uploadposts/telegram/share-theme-backdrops', options);
  }

  /**
   * Whether update receiving is on for the bot.
   * @see https://docs.upload-post.com/api/telegram-inbox
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramUpdatesStatus(options = {}) {
    return this._call('GET', '/uploadposts/telegram/updates', options);
  }

  // ---- Telegram: bot profile, commands and stickers ----
  /**
   * Bot name, descriptions, photo, menu button and default administrator rights.
   * @see https://docs.upload-post.com/api/telegram-bot-profile
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramBotProfile(options = {}) {
    return this._call('GET', '/uploadposts/telegram/bot-profile', options);
  }

  /**
   * Change the bot profile (`photo`/`animation` as file or URL, `menu_button`, `default_administrator_rights`...).
   * @see https://docs.upload-post.com/api/telegram-bot-profile
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async updateTelegramBotProfile(options = {}) {
    return this._call('PATCH', '/uploadposts/telegram/bot-profile', options);
  }

  /**
   * Bot commands for a scope and language.
   * @see https://docs.upload-post.com/api/telegram-bot-profile
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramBotCommands(options = {}) {
    return this._call('GET', '/uploadposts/telegram/bot-commands', options);
  }

  /**
   * Set the bot commands (`commands`, `scope`, `language_code`).
   * @see https://docs.upload-post.com/api/telegram-bot-profile
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async setTelegramBotCommands(options = {}) {
    return this._call('POST', '/uploadposts/telegram/bot-commands', options);
  }

  /**
   * Delete the bot commands of a scope and language.
   * @see https://docs.upload-post.com/api/telegram-bot-profile
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async deleteTelegramBotCommands(options = {}) {
    return this._call('DELETE', '/uploadposts/telegram/bot-commands', options);
  }

  /**
   * Read a sticker set (`name`) or custom emoji stickers.
   * @see https://docs.upload-post.com/api/telegram-stickers
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramStickerSet(options = {}) {
    return this._call('GET', '/uploadposts/telegram/sticker-sets', options);
  }

  /**
   * Create a sticker set.
   * @see https://docs.upload-post.com/api/telegram-stickers
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async createTelegramStickerSet(options = {}) {
    return this._call('POST', '/uploadposts/telegram/sticker-sets', options);
  }

  /**
   * Edit a sticker set (add, replace, reorder stickers, title, thumbnail, emoji, keywords...).
   * @see https://docs.upload-post.com/api/telegram-stickers
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async editTelegramStickerSet(options = {}) {
    return this._call('PATCH', '/uploadposts/telegram/sticker-sets', options);
  }

  /**
   * Delete a sticker set, or a sticker from it.
   * @see https://docs.upload-post.com/api/telegram-stickers
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async deleteTelegramStickerSet(options = {}) {
    return this._call('DELETE', '/uploadposts/telegram/sticker-sets', options);
  }

  /**
   * Upload a sticker file (`sticker` file or `sticker_url`, `sticker_format`, `owner_user_id`); returns its `file_id`.
   * @see https://docs.upload-post.com/api/telegram-stickers
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async uploadTelegramStickerFile(options = {}) {
    return this._call('POST', '/uploadposts/telegram/sticker-sets/upload', options);
  }

  // ---- Telegram: Stars, invoices and gifts ----
  /**
   * The bot's Telegram Stars balance.
   * @see https://docs.upload-post.com/api/telegram-chat-insights
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramStars(options = {}) {
    return this._call('GET', '/uploadposts/telegram/stars', options);
  }

  /**
   * The bot's Telegram Stars transactions (`offset`, `limit`).
   * @see https://docs.upload-post.com/api/telegram-chat-insights
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramStarTransactions(options = {}) {
    return this._call('GET', '/uploadposts/telegram/stars/transactions', options);
  }

  /**
   * Send an invoice to the connected chat or to `chat_id` (payments go to your bot).
   * @see https://docs.upload-post.com/api/telegram-payments
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async sendTelegramInvoice(options = {}) {
    return this._call('POST', '/uploadposts/telegram/invoices', options);
  }

  /**
   * Create an invoice link.
   * @see https://docs.upload-post.com/api/telegram-payments
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async createTelegramInvoiceLink(options = {}) {
    return this._call('POST', '/uploadposts/telegram/invoice-links', options);
  }

  /**
   * Refund a Telegram Stars payment (`user_id`, `telegram_payment_charge_id`).
   * @see https://docs.upload-post.com/api/telegram-payments
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async refundTelegramStarPayment(options = {}) {
    return this._call('POST', '/uploadposts/telegram/stars/refund', options);
  }

  /**
   * Cancel or re-enable a user's Stars subscription.
   * @see https://docs.upload-post.com/api/telegram-payments
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async editTelegramStarSubscription(options = {}) {
    return this._call('POST', '/uploadposts/telegram/stars/subscription', options);
  }

  /**
   * Gifts the bot can send.
   * @see https://docs.upload-post.com/api/telegram-payments
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramAvailableGifts(options = {}) {
    return this._call('GET', '/uploadposts/telegram/gifts', options);
  }

  /**
   * Gifts owned by a user or a chat.
   * @see https://docs.upload-post.com/api/telegram-payments
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramOwnedGifts(options = {}) {
    return this._call('GET', '/uploadposts/telegram/gifts/owned', options);
  }

  /**
   * A unique gift by name.
   * @see https://docs.upload-post.com/api/telegram-payments
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramUniqueGift(options = {}) {
    return this._call('GET', '/uploadposts/telegram/gifts/unique', options);
  }

  /**
   * Payment queries that were not answered in time.
   * @see https://docs.upload-post.com/api/telegram-payments
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getTelegramUnansweredPayments(options = {}) {
    return this._call('GET', '/uploadposts/telegram/payments/unanswered', options);
  }

  // ---- Bluesky: reads ----
  /**
   * Who liked, reposted or quoted a post (`type`: likes, reposts, quotes; `limit`, `cursor`).
   * @see https://docs.upload-post.com/api/bluesky-reads
   * @param {Object} options - `postId` and any other API field
   * @returns {Promise<Object>}
   */
  async getPostEngagement(options = {}) {
    return this._call('GET', '/uploadposts/post-engagement', options, { platform: 'bluesky' });
  }

  /**
   * One or several Bluesky profiles (`actor`: handles or DIDs, comma separated, up to 25; without it, the connected account).
   * @see https://docs.upload-post.com/api/bluesky-reads
   * @param {Object} options - Any API field
   * @returns {Promise<Object>}
   */
  async getBlueskyProfiles(options = {}) {
    return this._call('GET', '/uploadposts/bluesky/profile', options);
  }

  /**
   * Search Bluesky posts (`sort`, `since`, `until`, `author`, `lang`, `tag`, `limit`, `cursor`...).
   * @see https://docs.upload-post.com/api/bluesky-reads
   * @param {Object} options - `user`, `q` and any other API field
   * @returns {Promise<Object>}
   */
  async searchBlueskyPosts(options = {}) {
    return this._call('GET', '/uploadposts/bluesky/search/posts', options);
  }

  /**
   * Search Bluesky accounts.
   * @see https://docs.upload-post.com/api/bluesky-reads
   * @param {Object} options - `q` and any other API field
   * @returns {Promise<Object>}
   */
  async searchBlueskyActors(options = {}) {
    return this._call('GET', '/uploadposts/bluesky/search/actors', options);
  }

  /**
   * Followers of an account (`actor`, or the connected one with `user`; `known=true` for followers you follow).
   * @see https://docs.upload-post.com/api/bluesky-reads
   * @param {Object} options - Any API field
   * @returns {Promise<Object>}
   */
  async getBlueskyFollowers(options = {}) {
    return this._call('GET', '/uploadposts/bluesky/followers', options);
  }

  /**
   * Accounts an account follows.
   * @see https://docs.upload-post.com/api/bluesky-reads
   * @param {Object} options - Any API field
   * @returns {Promise<Object>}
   */
  async getBlueskyFollows(options = {}) {
    return this._call('GET', '/uploadposts/bluesky/follows', options);
  }

  /**
   * Read-only gateway to an allow-listed public Bluesky XRPC method (e.g. `app.bsky.feed.getAuthorFeed`); returns Bluesky's answer untouched.
   * @see https://docs.upload-post.com/api/bluesky-reads
   * @param {Object} options - `nsid` and any other API field
   * @returns {Promise<Object>}
   */
  async blueskyXrpc(options = {}) {
    return this._call('GET', '/uploadposts/bluesky/xrpc/{nsid}', options);
  }

  /**
   * Moderation labels on the account and its posts.
   * @see https://docs.upload-post.com/api/bluesky-reads
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getBlueskyLabels(options = {}) {
    return this._call('GET', '/uploadposts/bluesky/labels', options);
  }

  // ---- Bluesky: notifications ----
  /**
   * List notifications (`reasons`, `priority`, `limit`, `cursor`).
   * @see https://docs.upload-post.com/api/bluesky-notifications
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getBlueskyNotifications(options = {}) {
    return this._call('GET', '/uploadposts/bluesky/notifications', options);
  }

  /**
   * Unread notification count.
   * @see https://docs.upload-post.com/api/bluesky-notifications
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getBlueskyUnreadCount(options = {}) {
    return this._call('GET', '/uploadposts/bluesky/notifications/unread-count', options);
  }

  /**
   * Mark notifications as seen (up to `seen_at`).
   * @see https://docs.upload-post.com/api/bluesky-notifications
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async markBlueskyNotificationsSeen(options = {}) {
    return this._call('POST', '/uploadposts/bluesky/notifications/seen', options);
  }

  /**
   * Notification preferences.
   * @see https://docs.upload-post.com/api/bluesky-notifications
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getBlueskyNotificationPreferences(options = {}) {
    return this._call('GET', '/uploadposts/bluesky/notification-preferences', options);
  }

  /**
   * Update notification preferences.
   * @see https://docs.upload-post.com/api/bluesky-notifications
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async updateBlueskyNotificationPreferences(options = {}) {
    return this._call('POST', '/uploadposts/bluesky/notification-preferences', options);
  }

  /**
   * Accounts whose activity you are subscribed to.
   * @see https://docs.upload-post.com/api/bluesky-notifications
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getBlueskyActivitySubscriptions(options = {}) {
    return this._call('GET', '/uploadposts/bluesky/activity-subscriptions', options);
  }

  /**
   * Subscribe to (or stop) an account's posts and replies.
   * @see https://docs.upload-post.com/api/bluesky-notifications
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async setBlueskyActivitySubscription(options = {}) {
    return this._call('POST', '/uploadposts/bluesky/activity-subscriptions', options);
  }

  // ---- Bluesky: profile, settings and drafts ----
  /**
   * The connected account's profile record.
   * @see https://docs.upload-post.com/api/bluesky-profile
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getBlueskyOwnProfile(options = {}) {
    return this._call('GET', '/uploadposts/bluesky/profile/self', options);
  }

  /**
   * Update the profile (display name, description, `avatar`/`banner` files, links, pinned post...). Fields not sent stay as they are.
   * @see https://docs.upload-post.com/api/bluesky-profile
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async updateBlueskyProfile(options = {}) {
    return this._call('POST', '/uploadposts/bluesky/profile/self', options);
  }

  /**
   * Read the live status.
   * @see https://docs.upload-post.com/api/bluesky-profile
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getBlueskyStatus(options = {}) {
    return this._call('GET', '/uploadposts/bluesky/status', options);
  }

  /**
   * Set the live status.
   * @see https://docs.upload-post.com/api/bluesky-profile
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async setBlueskyStatus(options = {}) {
    return this._call('POST', '/uploadposts/bluesky/status', options);
  }

  /**
   * Clear the live status.
   * @see https://docs.upload-post.com/api/bluesky-profile
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async clearBlueskyStatus(options = {}) {
    return this._call('DELETE', '/uploadposts/bluesky/status', options);
  }

  /**
   * Chat and discovery settings.
   * @see https://docs.upload-post.com/api/bluesky-profile
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getBlueskySettings(options = {}) {
    return this._call('GET', '/uploadposts/bluesky/settings', options);
  }

  /**
   * Change chat and discovery settings.
   * @see https://docs.upload-post.com/api/bluesky-profile
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async updateBlueskySettings(options = {}) {
    return this._call('POST', '/uploadposts/bluesky/settings', options);
  }

  /**
   * App preferences (content filters, feeds, muted words...).
   * @see https://docs.upload-post.com/api/bluesky-profile
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getBlueskyPreferences(options = {}) {
    return this._call('GET', '/uploadposts/bluesky/preferences', options);
  }

  /**
   * Replace some app preferences.
   * @see https://docs.upload-post.com/api/bluesky-profile
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async updateBlueskyPreferences(options = {}) {
    return this._call('PUT', '/uploadposts/bluesky/preferences', options);
  }

  /**
   * List drafts.
   * @see https://docs.upload-post.com/api/bluesky-drafts
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listBlueskyDrafts(options = {}) {
    return this._call('GET', '/uploadposts/bluesky/drafts', options);
  }

  /**
   * Create a draft.
   * @see https://docs.upload-post.com/api/bluesky-drafts
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async createBlueskyDraft(options = {}) {
    return this._call('POST', '/uploadposts/bluesky/drafts', options);
  }

  /**
   * Replace a draft.
   * @see https://docs.upload-post.com/api/bluesky-drafts
   * @param {Object} options - `user`, `draftId` and any other API field
   * @returns {Promise<Object>}
   */
  async updateBlueskyDraft(options = {}) {
    return this._call('PATCH', '/uploadposts/bluesky/drafts/{draft_id}', options);
  }

  /**
   * Delete a draft.
   * @see https://docs.upload-post.com/api/bluesky-drafts
   * @param {Object} options - `user`, `draftId` and any other API field
   * @returns {Promise<Object>}
   */
  async deleteBlueskyDraft(options = {}) {
    return this._call('DELETE', '/uploadposts/bluesky/drafts/{draft_id}', options);
  }

  // ---- Bluesky: chat ----
  /**
   * Chat status of the account.
   * @see https://docs.upload-post.com/api/bluesky-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getBlueskyChatStatus(options = {}) {
    return this._call('GET', '/uploadposts/dms/bluesky/status', options);
  }

  /**
   * DM notification settings.
   * @see https://docs.upload-post.com/api/bluesky-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getBlueskyChatPreferences(options = {}) {
    return this._call('GET', '/uploadposts/dms/bluesky/preferences', options);
  }

  /**
   * Change DM notification settings.
   * @see https://docs.upload-post.com/api/bluesky-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async updateBlueskyChatPreferences(options = {}) {
    return this._call('POST', '/uploadposts/dms/bluesky/preferences', options);
  }

  /**
   * Export the account's chat history.
   * @see https://docs.upload-post.com/api/bluesky-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async exportBlueskyChat(options = {}) {
    return this._call('GET', '/uploadposts/dms/bluesky/export', options);
  }

  // ---- Google Business: posts and reviews ----
  /**
   * List the location's posts (`location_id`, `page_size`, `page_token`). Edit them with editPost and delete them with unpublishPost.
   * @see https://docs.upload-post.com/api/google-business-posts
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listGoogleBusinessPosts(options = {}) {
    return this._call('GET', '/uploadposts/google-business/posts', options);
  }

  /**
   * Read one post (`post_id` or `post_name`).
   * @see https://docs.upload-post.com/api/google-business-posts
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessPost(options = {}) {
    return this._call('GET', '/uploadposts/google-business/posts/get', options);
  }

  /**
   * List reviews (`location_id`, `page_size`, `page_token`, `order_by`).
   * @see https://docs.upload-post.com/api/google-business-reviews
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listGoogleBusinessReviews(options = {}) {
    return this._call('GET', '/uploadposts/google-business/reviews', options);
  }

  /**
   * Read one review (`review_name`, or `review_id` + `location_id`).
   * @see https://docs.upload-post.com/api/google-business-reviews
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessReview(options = {}) {
    return this._call('GET', '/uploadposts/google-business/reviews/get', options);
  }

  /**
   * Reviews of several locations at once (`location_ids`).
   * @see https://docs.upload-post.com/api/google-business-reviews
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async batchGetGoogleBusinessReviews(options = {}) {
    return this._call('GET', '/uploadposts/google-business/reviews/batch', options);
  }

  /**
   * Reply to a review, or replace the reply (`review_name`, or `review_id` + `location_id`).
   * @see https://docs.upload-post.com/api/google-business-reviews
   * @param {Object} options - `user`, `comment` and any other API field
   * @returns {Promise<Object>}
   */
  async replyToGoogleBusinessReview(options = {}) {
    return this._call('PUT', '/uploadposts/google-business/reviews/reply', options);
  }

  /**
   * Delete the reply to a review.
   * @see https://docs.upload-post.com/api/google-business-reviews
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async deleteGoogleBusinessReviewReply(options = {}) {
    return this._call('DELETE', '/uploadposts/google-business/reviews/reply', options);
  }

  // ---- Google Business: gallery and performance ----
  /**
   * List the location's gallery.
   * @see https://docs.upload-post.com/api/google-business-media
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listGoogleBusinessMedia(options = {}) {
    return this._call('GET', '/uploadposts/google-business/media', options);
  }

  /**
   * Read one gallery item.
   * @see https://docs.upload-post.com/api/google-business-media
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessMedia(options = {}) {
    return this._call('GET', '/uploadposts/google-business/media/get', options);
  }

  /**
   * Upload a photo or video to the gallery: `file` (local path, stream or Buffer) or `source_url`, plus `category`, `description`, `media_format`.
   * @see https://docs.upload-post.com/api/google-business-media
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async uploadGoogleBusinessMedia(options = {}) {
    return this._call('POST', '/uploadposts/google-business/media', options);
  }

  /**
   * Change a gallery item's category.
   * @see https://docs.upload-post.com/api/google-business-media
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async updateGoogleBusinessMedia(options = {}) {
    return this._call('PATCH', '/uploadposts/google-business/media', options);
  }

  /**
   * Delete a gallery item.
   * @see https://docs.upload-post.com/api/google-business-media
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async deleteGoogleBusinessMedia(options = {}) {
    return this._call('DELETE', '/uploadposts/google-business/media', options);
  }

  /**
   * Photos uploaded by customers.
   * @see https://docs.upload-post.com/api/google-business-media
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listGoogleBusinessCustomerMedia(options = {}) {
    return this._call('GET', '/uploadposts/google-business/media/customers', options);
  }

  /**
   * One customer photo.
   * @see https://docs.upload-post.com/api/google-business-media
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessCustomerMedia(options = {}) {
    return this._call('GET', '/uploadposts/google-business/media/customers/get', options);
  }

  /**
   * Daily metrics for any date range (impressions, calls, website clicks, directions...: `metrics`, `start_date`, `end_date`).
   * @see https://docs.upload-post.com/api/google-business-performance
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessPerformance(options = {}) {
    return this._call('GET', '/uploadposts/google-business/performance', options);
  }

  /**
   * Monthly search keywords that showed the location (`start_month`, `end_month`).
   * @see https://docs.upload-post.com/api/google-business-performance
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessSearchKeywords(options = {}) {
    return this._call('GET', '/uploadposts/google-business/performance/keywords', options);
  }

  // ---- Google Business: location info ----
  /**
   * Read the location's info (name, address, hours, phones, categories, service area, open status...).
   * @see https://docs.upload-post.com/api/google-business-info
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessLocationInfo(options = {}) {
    return this._call('GET', '/uploadposts/google-business/location-info', options);
  }

  /**
   * Edit the location's info. `edit_mode: "legacy"` (default) or `"strict"` (`dry_run`, `confirm`, `include_edit_status`); `validate_only` in both.
   * @see https://docs.upload-post.com/api/google-business-info
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async updateGoogleBusinessLocationInfo(options = {}) {
    return this._call('PATCH', '/uploadposts/google-business/location-info', options);
  }

  /**
   * Changes Google suggested for the location (`diff_fields`).
   * @see https://docs.upload-post.com/api/google-business-info
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessGoogleUpdates(options = {}) {
    return this._call('GET', '/uploadposts/google-business/location-info/google-updated', options);
  }

  /**
   * Accept or reject Google's suggested changes, field by field.
   * @see https://docs.upload-post.com/api/google-business-info
   * @param {Object} options - `user`, `decision`, `fields` and any other API field
   * @returns {Promise<Object>}
   */
  async answerGoogleBusinessGoogleUpdates(options = {}) {
    return this._call('POST', '/uploadposts/google-business/location-info/google-updates', options);
  }

  /**
   * Edit status of each field (experimental).
   * @see https://docs.upload-post.com/api/google-business-info
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessLocationInfoExtended(options = {}) {
    return this._call('GET', '/uploadposts/google-business/location-info/extended', options);
  }

  /**
   * List locations with filters (`account`, `filter`, `order_by`, `read_mask`, `page_size`, `page_token`).
   * @see https://docs.upload-post.com/api/google-business-info
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listGoogleBusinessLocations(options = {}) {
    return this._call('GET', '/uploadposts/google-business/locations/list', options);
  }

  /**
   * Locations available to a profile and the one pinned for its uploads.
   * @see https://docs.upload-post.com/api/google-business-location
   * @param {Object} options - `profileUsername` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessPinnedLocation(options = {}) {
    return this._call('GET', '/uploadposts/users/google-business-location', options);
  }

  /**
   * Pin the location a profile publishes to (instead of passing gbpLocationId on every upload).
   * @see https://docs.upload-post.com/api/google-business-location
   * @param {Object} options - `profileUsername`, `gbpLocationId` and any other API field
   * @returns {Promise<Object>}
   */
  async pinGoogleBusinessLocation(options = {}) {
    return this._call('POST', '/uploadposts/users/google-business-location', options);
  }

  /**
   * Clear the pinned location.
   * @see https://docs.upload-post.com/api/google-business-location
   * @param {Object} options - `profileUsername` and any other API field
   * @returns {Promise<Object>}
   */
  async clearGoogleBusinessLocationPin(options = {}) {
    return this._call('DELETE', '/uploadposts/users/google-business-location', options);
  }

  // ---- Google Business: catalogs, attributes, Place Actions, menus, services and lodging ----
  /**
   * Search categories (`region_code`, `language_code`, `query`).
   * @see https://docs.upload-post.com/api/google-business-catalogs
   * @param {Object} options - Any API field
   * @returns {Promise<Object>}
   */
  async searchGoogleBusinessCategories(options = {}) {
    return this._call('GET', '/uploadposts/google-business/categories', options);
  }

  /**
   * Category details: service types and more-hours types (`names`).
   * @see https://docs.upload-post.com/api/google-business-catalogs
   * @param {Object} options - Any API field
   * @returns {Promise<Object>}
   */
  async batchGetGoogleBusinessCategories(options = {}) {
    return this._call('GET', '/uploadposts/google-business/categories/batch', options);
  }

  /**
   * Search chains (`name`).
   * @see https://docs.upload-post.com/api/google-business-catalogs
   * @param {Object} options - Any API field
   * @returns {Promise<Object>}
   */
  async searchGoogleBusinessChains(options = {}) {
    return this._call('GET', '/uploadposts/google-business/chains', options);
  }

  /**
   * One chain (`chain`).
   * @see https://docs.upload-post.com/api/google-business-catalogs
   * @param {Object} options - Any API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessChain(options = {}) {
    return this._call('GET', '/uploadposts/google-business/chains/get', options);
  }

  /**
   * Is the business already on Google? Search Google's listings.
   * @see https://docs.upload-post.com/api/google-business-catalogs
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async searchGoogleBusinessGoogleLocations(options = {}) {
    return this._call('POST', '/uploadposts/google-business/google-locations/search', options);
  }

  /**
   * Locations Google recommends for the account.
   * @see https://docs.upload-post.com/api/google-business-catalogs
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessRecommendedLocations(options = {}) {
    return this._call('GET', '/uploadposts/google-business/google-locations/recommended', options);
  }

  /**
   * Report a wrong listing to Google.
   * @see https://docs.upload-post.com/api/google-business-catalogs
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async reportGoogleBusinessGoogleLocation(options = {}) {
    return this._call('POST', '/uploadposts/google-business/google-locations/report', options);
  }

  /**
   * Attributes the location can use.
   * @see https://docs.upload-post.com/api/google-business-attributes
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessAvailableAttributes(options = {}) {
    return this._call('GET', '/uploadposts/google-business/attributes/available', options);
  }

  /**
   * Current attributes of the location.
   * @see https://docs.upload-post.com/api/google-business-attributes
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessAttributes(options = {}) {
    return this._call('GET', '/uploadposts/google-business/attributes', options);
  }

  /**
   * Update attributes.
   * @see https://docs.upload-post.com/api/google-business-attributes
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async updateGoogleBusinessAttributes(options = {}) {
    return this._call('PATCH', '/uploadposts/google-business/attributes', options);
  }

  /**
   * Attributes as Google shows them.
   * @see https://docs.upload-post.com/api/google-business-attributes
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessAttributesGoogleUpdated(options = {}) {
    return this._call('GET', '/uploadposts/google-business/attributes/google-updated', options);
  }

  /**
   * Attributes with their edit status (experimental).
   * @see https://docs.upload-post.com/api/google-business-attributes
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessAttributesExtended(options = {}) {
    return this._call('GET', '/uploadposts/google-business/attributes/extended', options);
  }

  /**
   * Place Action types (booking, ordering, shopping links...) the location can use.
   * @see https://docs.upload-post.com/api/google-business-place-actions
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessPlaceActionTypes(options = {}) {
    return this._call('GET', '/uploadposts/google-business/place-actions/types', options);
  }

  /**
   * List Place Action links.
   * @see https://docs.upload-post.com/api/google-business-place-actions
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listGoogleBusinessPlaceActions(options = {}) {
    return this._call('GET', '/uploadposts/google-business/place-actions', options);
  }

  /**
   * Read one Place Action link (`link`).
   * @see https://docs.upload-post.com/api/google-business-place-actions
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessPlaceAction(options = {}) {
    return this._call('GET', '/uploadposts/google-business/place-actions/get', options);
  }

  /**
   * Create a Place Action link.
   * @see https://docs.upload-post.com/api/google-business-place-actions
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async createGoogleBusinessPlaceAction(options = {}) {
    return this._call('POST', '/uploadposts/google-business/place-actions', options);
  }

  /**
   * Edit or switch off a Place Action link.
   * @see https://docs.upload-post.com/api/google-business-place-actions
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async updateGoogleBusinessPlaceAction(options = {}) {
    return this._call('PATCH', '/uploadposts/google-business/place-actions', options);
  }

  /**
   * Delete a Place Action link.
   * @see https://docs.upload-post.com/api/google-business-place-actions
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async deleteGoogleBusinessPlaceAction(options = {}) {
    return this._call('DELETE', '/uploadposts/google-business/place-actions', options);
  }

  /**
   * Food menus of the location.
   * @see https://docs.upload-post.com/api/google-business-menus-services
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessFoodMenus(options = {}) {
    return this._call('GET', '/uploadposts/google-business/food-menus', options);
  }

  /**
   * Replace the food menus.
   * @see https://docs.upload-post.com/api/google-business-menus-services
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async updateGoogleBusinessFoodMenus(options = {}) {
    return this._call('PUT', '/uploadposts/google-business/food-menus', options);
  }

  /**
   * Services of the location.
   * @see https://docs.upload-post.com/api/google-business-menus-services
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessServices(options = {}) {
    return this._call('GET', '/uploadposts/google-business/services', options);
  }

  /**
   * Replace the services.
   * @see https://docs.upload-post.com/api/google-business-menus-services
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async updateGoogleBusinessServices(options = {}) {
    return this._call('PUT', '/uploadposts/google-business/services', options);
  }

  /**
   * Lodging data of a hotel (`read_mask`).
   * @see https://docs.upload-post.com/api/google-business-lodging
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessLodging(options = {}) {
    return this._call('GET', '/uploadposts/google-business/lodging', options);
  }

  /**
   * Update lodging data.
   * @see https://docs.upload-post.com/api/google-business-lodging
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async updateGoogleBusinessLodging(options = {}) {
    return this._call('PATCH', '/uploadposts/google-business/lodging', options);
  }

  /**
   * Lodging data as Google shows it.
   * @see https://docs.upload-post.com/api/google-business-lodging
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessLodgingGoogleUpdated(options = {}) {
    return this._call('GET', '/uploadposts/google-business/lodging/google-updated', options);
  }

  // ---- Google Business: accounts and verification (reads) ----
  /**
   * Google Business accounts and location groups (`type`).
   * @see https://docs.upload-post.com/api/google-business-accounts
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listGoogleBusinessAccounts(options = {}) {
    return this._call('GET', '/uploadposts/google-business/accounts', options);
  }

  /**
   * Read one account (`account`).
   * @see https://docs.upload-post.com/api/google-business-accounts
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessAccount(options = {}) {
    return this._call('GET', '/uploadposts/google-business/accounts/get', options);
  }

  /**
   * Create a location group or user group (`type`, `account_name`, `confirm`).
   * @see https://docs.upload-post.com/api/google-business-accounts
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async createGoogleBusinessAccount(options = {}) {
    return this._call('POST', '/uploadposts/google-business/accounts', options);
  }

  /**
   * Admins of an account or a location (`scope`, `location_id`).
   * @see https://docs.upload-post.com/api/google-business-accounts
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listGoogleBusinessAdmins(options = {}) {
    return this._call('GET', '/uploadposts/google-business/admins', options);
  }

  /**
   * Pending invitations of an account.
   * @see https://docs.upload-post.com/api/google-business-accounts
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listGoogleBusinessInvitations(options = {}) {
    return this._call('GET', '/uploadposts/google-business/invitations', options);
  }

  /**
   * Whether the location is verified and in good standing.
   * @see https://docs.upload-post.com/api/google-business-verification
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessVerificationState(options = {}) {
    return this._call('GET', '/uploadposts/google-business/verification/state', options);
  }

  /**
   * Verification methods available for the location.
   * @see https://docs.upload-post.com/api/google-business-verification
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessVerificationOptions(options = {}) {
    return this._call('POST', '/uploadposts/google-business/verification/options', options);
  }

  /**
   * Past verifications of the location.
   * @see https://docs.upload-post.com/api/google-business-verification
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listGoogleBusinessVerifications(options = {}) {
    return this._call('GET', '/uploadposts/google-business/verifications', options);
  }

  // ---- YouTube: videos, thumbnail and quota ----
  /**
   * Full details of videos: status, processing, statistics, translations, paid placement... (`ids`, `chart` or `my_rating`; `parts`, `include_owner_details`).
   * @see https://docs.upload-post.com/api/youtube-videos
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getYoutubeVideos(options = {}) {
    return this._call('GET', '/uploadposts/youtube/videos', options);
  }

  /**
   * Your account's daily allowance for the YouTube management endpoints and what is left.
   * @see https://docs.upload-post.com/api/youtube-videos
   * @param {Object} options - Any API field
   * @returns {Promise<Object>}
   */
  async getYoutubeQuota(options = {}) {
    return this._call('GET', '/uploadposts/youtube/quota', options);
  }

  /**
   * Set a video's thumbnail: `thumbnail` (local file, stream or Buffer) or `thumbnail_url`.
   * @see https://docs.upload-post.com/api/youtube-thumbnail
   * @param {Object} options - `user`, `videoId` and any other API field
   * @returns {Promise<Object>}
   */
  async setYoutubeThumbnail(options = {}) {
    return this._call('POST', '/uploadposts/youtube/thumbnail', options);
  }

  // ---- YouTube: playlists ----
  /**
   * List the channel's playlists (or `ids`).
   * @see https://docs.upload-post.com/api/youtube-playlists
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listYoutubePlaylists(options = {}) {
    return this._call('GET', '/uploadposts/youtube/playlists', options);
  }

  /**
   * Create a playlist (`title`, `description`, `privacy_status`, `default_language`, `localizations`...).
   * @see https://docs.upload-post.com/api/youtube-playlists
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async createYoutubePlaylist(options = {}) {
    return this._call('POST', '/uploadposts/youtube/playlists', options);
  }

  /**
   * Edit a playlist (only what you send changes).
   * @see https://docs.upload-post.com/api/youtube-playlists
   * @param {Object} options - `user`, `playlistId` and any other API field
   * @returns {Promise<Object>}
   */
  async updateYoutubePlaylist(options = {}) {
    return this._call('PATCH', '/uploadposts/youtube/playlists/{playlist_id}', options);
  }

  /**
   * Delete a playlist (needs `confirm: true`; the videos stay).
   * @see https://docs.upload-post.com/api/youtube-playlists
   * @param {Object} options - `user`, `playlistId` and any other API field
   * @returns {Promise<Object>}
   */
  async deleteYoutubePlaylist(options = {}) {
    return this._call('DELETE', '/uploadposts/youtube/playlists/{playlist_id}', options);
  }

  /**
   * Videos of a playlist.
   * @see https://docs.upload-post.com/api/youtube-playlists
   * @param {Object} options - `user`, `playlistId` and any other API field
   * @returns {Promise<Object>}
   */
  async listYoutubePlaylistItems(options = {}) {
    return this._call('GET', '/uploadposts/youtube/playlists/{playlist_id}/items', options);
  }

  /**
   * Add a video to a playlist (`video_id`, `position`, `note`).
   * @see https://docs.upload-post.com/api/youtube-playlists
   * @param {Object} options - `user`, `playlistId` and any other API field
   * @returns {Promise<Object>}
   */
  async addYoutubePlaylistItem(options = {}) {
    return this._call('POST', '/uploadposts/youtube/playlists/{playlist_id}/items', options);
  }

  /**
   * Reorder a playlist video or change its note.
   * @see https://docs.upload-post.com/api/youtube-playlists
   * @param {Object} options - `user`, `playlistId`, `itemId` and any other API field
   * @returns {Promise<Object>}
   */
  async updateYoutubePlaylistItem(options = {}) {
    return this._call('PATCH', '/uploadposts/youtube/playlists/{playlist_id}/items/{item_id}', options);
  }

  /**
   * Remove a video from a playlist (needs `confirm: true`).
   * @see https://docs.upload-post.com/api/youtube-playlists
   * @param {Object} options - `user`, `playlistId`, `itemId` and any other API field
   * @returns {Promise<Object>}
   */
  async deleteYoutubePlaylistItem(options = {}) {
    return this._call('DELETE', '/uploadposts/youtube/playlists/{playlist_id}/items/{item_id}', options);
  }

  /**
   * The playlist's custom image.
   * @see https://docs.upload-post.com/api/youtube-playlists
   * @param {Object} options - `user`, `playlistId` and any other API field
   * @returns {Promise<Object>}
   */
  async getYoutubePlaylistImage(options = {}) {
    return this._call('GET', '/uploadposts/youtube/playlists/{playlist_id}/image', options);
  }

  /**
   * Add the playlist image: `image` (local file, stream or Buffer) or `image_url`.
   * @see https://docs.upload-post.com/api/youtube-playlists
   * @param {Object} options - `user`, `playlistId` and any other API field
   * @returns {Promise<Object>}
   */
  async setYoutubePlaylistImage(options = {}) {
    return this._call('POST', '/uploadposts/youtube/playlists/{playlist_id}/image', options);
  }

  /**
   * Replace the playlist image (same fields, needs `confirm: true`).
   * @see https://docs.upload-post.com/api/youtube-playlists
   * @param {Object} options - `user`, `playlistId` and any other API field
   * @returns {Promise<Object>}
   */
  async replaceYoutubePlaylistImage(options = {}) {
    return this._call('PUT', '/uploadposts/youtube/playlists/{playlist_id}/image', options);
  }

  /**
   * Remove the playlist image (needs `confirm: true`).
   * @see https://docs.upload-post.com/api/youtube-playlists
   * @param {Object} options - `user`, `playlistId` and any other API field
   * @returns {Promise<Object>}
   */
  async deleteYoutubePlaylistImage(options = {}) {
    return this._call('DELETE', '/uploadposts/youtube/playlists/{playlist_id}/image', options);
  }

  // ---- YouTube: captions ----
  /**
   * Caption tracks of a video.
   * @see https://docs.upload-post.com/api/youtube-captions
   * @param {Object} options - `user`, `videoId` and any other API field
   * @returns {Promise<Object>}
   */
  async listYoutubeCaptions(options = {}) {
    return this._call('GET', '/uploadposts/youtube/captions', options);
  }

  /**
   * Add a caption track: `file` (local file, stream or Buffer) or `file_url`, plus `language`, `name`, `is_draft`.
   * @see https://docs.upload-post.com/api/youtube-captions
   * @param {Object} options - `user`, `videoId` and any other API field
   * @returns {Promise<Object>}
   */
  async uploadYoutubeCaption(options = {}) {
    return this._call('POST', '/uploadposts/youtube/captions', options);
  }

  /**
   * Replace a track's file and/or publish a draft (`is_draft: false`).
   * @see https://docs.upload-post.com/api/youtube-captions
   * @param {Object} options - `user`, `captionId` and any other API field
   * @returns {Promise<Object>}
   */
  async updateYoutubeCaption(options = {}) {
    return this._call('PUT', '/uploadposts/youtube/captions/{caption_id}', options);
  }

  /**
   * Download a track (`tfmt`: srt, vtt, sbv, scc, ttml; `tlang` to translate). Returns the file's text.
   * @see https://docs.upload-post.com/api/youtube-captions
   * @param {Object} options - `user`, `captionId` and any other API field
   * @returns {Promise<Object>}
   */
  async downloadYoutubeCaption(options = {}) {
    return this._call('GET', '/uploadposts/youtube/captions/{caption_id}/download', options);
  }

  /**
   * Delete a track (needs `confirm: true`).
   * @see https://docs.upload-post.com/api/youtube-captions
   * @param {Object} options - `user`, `captionId` and any other API field
   * @returns {Promise<Object>}
   */
  async deleteYoutubeCaption(options = {}) {
    return this._call('DELETE', '/uploadposts/youtube/captions/{caption_id}', options);
  }

  // ---- YouTube: comments inbox ----
  /**
   * Comment threads of a video (`video_id`), of the whole channel (`scope: "channel"`) or by `ids`; `moderation_status`, `order`, `search_terms`...
   * @see https://docs.upload-post.com/api/youtube-comments
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listYoutubeComments(options = {}) {
    return this._call('GET', '/uploadposts/youtube/comments', options);
  }

  /**
   * Replies to a comment (`parent_id`) or comments by `ids`.
   * @see https://docs.upload-post.com/api/youtube-comments
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listYoutubeCommentReplies(options = {}) {
    return this._call('GET', '/uploadposts/youtube/comments/replies', options);
  }

  /**
   * Reply to a comment (`parent_id`) or comment on a video (`video_id`); `idempotency_key` optional.
   * @see https://docs.upload-post.com/api/youtube-comments
   * @param {Object} options - `user`, `text` and any other API field
   * @returns {Promise<Object>}
   */
  async createYoutubeComment(options = {}) {
    return this._call('POST', '/uploadposts/youtube/comments', options);
  }

  /**
   * Edit your own comment (`text`).
   * @see https://docs.upload-post.com/api/youtube-comments
   * @param {Object} options - `user`, `commentId` and any other API field
   * @returns {Promise<Object>}
   */
  async updateYoutubeComment(options = {}) {
    return this._call('PATCH', '/uploadposts/youtube/comments/{comment_id}', options);
  }

  /**
   * Delete your own comment (needs `confirm: true`).
   * @see https://docs.upload-post.com/api/youtube-comments
   * @param {Object} options - `user`, `commentId` and any other API field
   * @returns {Promise<Object>}
   */
  async deleteYoutubeComment(options = {}) {
    return this._call('DELETE', '/uploadposts/youtube/comments/{comment_id}', options);
  }

  /**
   * Approve, hold or reject comments of your channel (`rejected` needs `confirm: true`; `ban_author`).
   * @see https://docs.upload-post.com/api/youtube-comments
   * @param {Object} options - `user`, `commentIds`, `status` and any other API field
   * @returns {Promise<Object>}
   */
  async moderateYoutubeComments(options = {}) {
    return this._call('POST', '/uploadposts/youtube/comments/moderate', options);
  }

  // ---- YouTube: search and catalogs ----
  /**
   * Search videos, channels and playlists (`q`, `for_mine`, `channel_id`, `type`, `order`...).
   * @see https://docs.upload-post.com/api/youtube-search-catalogs
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async searchYoutube(options = {}) {
    return this._call('GET', '/uploadposts/youtube/search', options);
  }

  /**
   * Video categories of a region (`region`, `hl`, `assignable_only`).
   * @see https://docs.upload-post.com/api/youtube-search-catalogs
   * @param {Object} options - Any API field
   * @returns {Promise<Object>}
   */
  async getYoutubeCategories(options = {}) {
    return this._call('GET', '/uploadposts/youtube/categories', options);
  }

  /**
   * Languages YouTube supports (`hl`).
   * @see https://docs.upload-post.com/api/youtube-search-catalogs
   * @param {Object} options - Any API field
   * @returns {Promise<Object>}
   */
  async getYoutubeLanguages(options = {}) {
    return this._call('GET', '/uploadposts/youtube/languages', options);
  }

  /**
   * Regions (countries) YouTube supports (`hl`).
   * @see https://docs.upload-post.com/api/youtube-search-catalogs
   * @param {Object} options - Any API field
   * @returns {Promise<Object>}
   */
  async getYoutubeRegions(options = {}) {
    return this._call('GET', '/uploadposts/youtube/regions', options);
  }

  /**
   * Reasons for an abuse report (`hl`).
   * @see https://docs.upload-post.com/api/youtube-search-catalogs
   * @param {Object} options - Any API field
   * @returns {Promise<Object>}
   */
  async getYoutubeAbuseReasons(options = {}) {
    return this._call('GET', '/uploadposts/youtube/abuse-reasons', options);
  }

  // ---- YouTube: subscriptions, ratings, reports and activity ----
  /**
   * Channels the connected channel subscribes to (or its subscribers).
   * @see https://docs.upload-post.com/api/youtube-channel-actions
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listYoutubeSubscriptions(options = {}) {
    return this._call('GET', '/uploadposts/youtube/subscriptions', options);
  }

  /**
   * Subscribe the connected channel to a channel (`channel_id`).
   * @see https://docs.upload-post.com/api/youtube-channel-actions
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async subscribeYoutubeChannel(options = {}) {
    return this._call('POST', '/uploadposts/youtube/subscriptions', options);
  }

  /**
   * Unsubscribe.
   * @see https://docs.upload-post.com/api/youtube-channel-actions
   * @param {Object} options - `user`, `subscriptionId` and any other API field
   * @returns {Promise<Object>}
   */
  async unsubscribeYoutubeChannel(options = {}) {
    return this._call('DELETE', '/uploadposts/youtube/subscriptions/{subscription_id}', options);
  }

  /**
   * Like, dislike or remove the rating of a video (`rating`: like, dislike, none).
   * @see https://docs.upload-post.com/api/youtube-channel-actions
   * @param {Object} options - `user`, `videoId` and any other API field
   * @returns {Promise<Object>}
   */
  async rateYoutubeVideo(options = {}) {
    return this._call('POST', '/uploadposts/youtube/videos/{video_id}/rate', options);
  }

  /**
   * The channel's rating of up to 50 videos.
   * @see https://docs.upload-post.com/api/youtube-channel-actions
   * @param {Object} options - `user`, `ids` and any other API field
   * @returns {Promise<Object>}
   */
  async getYoutubeRating(options = {}) {
    return this._call('GET', '/uploadposts/youtube/videos/rating', options);
  }

  /**
   * Report a video (needs `confirm: true`; it cannot be withdrawn).
   * @see https://docs.upload-post.com/api/youtube-channel-actions
   * @param {Object} options - `user`, `videoId`, `reasonId` and any other API field
   * @returns {Promise<Object>}
   */
  async reportYoutubeVideoAbuse(options = {}) {
    return this._call('POST', '/uploadposts/youtube/videos/{video_id}/report-abuse', options);
  }

  /**
   * Activity of the channel (uploads, likes, playlist additions...).
   * @see https://docs.upload-post.com/api/youtube-channel-actions
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getYoutubeActivities(options = {}) {
    return this._call('GET', '/uploadposts/youtube/activities', options);
  }

  // ---- YouTube: channel settings ----
  /**
   * Read the connected channel (settings, branding, translations, statistics).
   * @see https://docs.upload-post.com/api/youtube-channel
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getYoutubeChannel(options = {}) {
    return this._call('GET', '/uploadposts/youtube/channel', options);
  }

  /**
   * Change the channel settings or translations (only what you send changes).
   * @see https://docs.upload-post.com/api/youtube-channel
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async updateYoutubeChannel(options = {}) {
    return this._call('PATCH', '/uploadposts/youtube/channel', options);
  }

  /**
   * Public data of any channel (`for_handle`, `channel_id`...).
   * @see https://docs.upload-post.com/api/youtube-channel
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async lookupYoutubeChannel(options = {}) {
    return this._call('GET', '/uploadposts/youtube/channel/lookup', options);
  }

  /**
   * Upload and apply the banner: `image` (local file, stream or Buffer) or `image_url`.
   * @see https://docs.upload-post.com/api/youtube-channel
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async setYoutubeChannelBanner(options = {}) {
    return this._call('POST', '/uploadposts/youtube/channel/banner', options);
  }

  /**
   * Sections of the channel page.
   * @see https://docs.upload-post.com/api/youtube-channel
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listYoutubeChannelSections(options = {}) {
    return this._call('GET', '/uploadposts/youtube/channel/sections', options);
  }

  /**
   * Create a section.
   * @see https://docs.upload-post.com/api/youtube-channel
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async createYoutubeChannelSection(options = {}) {
    return this._call('POST', '/uploadposts/youtube/channel/sections', options);
  }

  /**
   * Edit or move a section.
   * @see https://docs.upload-post.com/api/youtube-channel
   * @param {Object} options - `user`, `sectionId` and any other API field
   * @returns {Promise<Object>}
   */
  async updateYoutubeChannelSection(options = {}) {
    return this._call('PATCH', '/uploadposts/youtube/channel/sections/{section_id}', options);
  }

  /**
   * Delete a section (needs `confirm: true`).
   * @see https://docs.upload-post.com/api/youtube-channel
   * @param {Object} options - `user`, `sectionId` and any other API field
   * @returns {Promise<Object>}
   */
  async deleteYoutubeChannelSection(options = {}) {
    return this._call('DELETE', '/uploadposts/youtube/channel/sections/{section_id}', options);
  }

  /**
   * Set the watermark: `image` (local file, stream or Buffer) or `image_url`, `timing_type`, `offset_ms`, `duration_ms` (needs `confirm: true`).
   * @see https://docs.upload-post.com/api/youtube-channel
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async setYoutubeWatermark(options = {}) {
    return this._call('POST', '/uploadposts/youtube/channel/watermark', options);
  }

  /**
   * Remove the watermark (needs `confirm: true`).
   * @see https://docs.upload-post.com/api/youtube-channel
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async removeYoutubeWatermark(options = {}) {
    return this._call('DELETE', '/uploadposts/youtube/channel/watermark', options);
  }

  // ---- YouTube: live broadcasts and streams ----
  /**
   * List live broadcasts (`status`, `ids`...).
   * @see https://docs.upload-post.com/api/youtube-live
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listYoutubeBroadcasts(options = {}) {
    return this._call('GET', '/uploadposts/youtube/live/broadcasts', options);
  }

  /**
   * Create a broadcast (`title`, `scheduled_start_time`, `privacy_status`...).
   * @see https://docs.upload-post.com/api/youtube-live
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async createYoutubeBroadcast(options = {}) {
    return this._call('POST', '/uploadposts/youtube/live/broadcasts', options);
  }

  /**
   * One broadcast.
   * @see https://docs.upload-post.com/api/youtube-live
   * @param {Object} options - `user`, `broadcastId` and any other API field
   * @returns {Promise<Object>}
   */
  async getYoutubeBroadcast(options = {}) {
    return this._call('GET', '/uploadposts/youtube/live/broadcasts/{broadcast_id}', options);
  }

  /**
   * Edit a broadcast.
   * @see https://docs.upload-post.com/api/youtube-live
   * @param {Object} options - `user`, `broadcastId` and any other API field
   * @returns {Promise<Object>}
   */
  async updateYoutubeBroadcast(options = {}) {
    return this._call('PATCH', '/uploadposts/youtube/live/broadcasts/{broadcast_id}', options);
  }

  /**
   * Delete a broadcast (needs `confirm: true`).
   * @see https://docs.upload-post.com/api/youtube-live
   * @param {Object} options - `user`, `broadcastId` and any other API field
   * @returns {Promise<Object>}
   */
  async deleteYoutubeBroadcast(options = {}) {
    return this._call('DELETE', '/uploadposts/youtube/live/broadcasts/{broadcast_id}', options);
  }

  /**
   * Bind a stream to the broadcast (`stream_id`), or unbind it.
   * @see https://docs.upload-post.com/api/youtube-live
   * @param {Object} options - `user`, `broadcastId` and any other API field
   * @returns {Promise<Object>}
   */
  async bindYoutubeBroadcast(options = {}) {
    return this._call('POST', '/uploadposts/youtube/live/broadcasts/{broadcast_id}/bind', options);
  }

  /**
   * Go `testing`, `live` or `complete` (`live` and `complete` need `confirm: true`).
   * @see https://docs.upload-post.com/api/youtube-live
   * @param {Object} options - `user`, `broadcastId`, `status` and any other API field
   * @returns {Promise<Object>}
   */
  async transitionYoutubeBroadcast(options = {}) {
    return this._call('POST', '/uploadposts/youtube/live/broadcasts/{broadcast_id}/transition', options);
  }

  /**
   * Insert an ad break.
   * @see https://docs.upload-post.com/api/youtube-live
   * @param {Object} options - `user`, `broadcastId` and any other API field
   * @returns {Promise<Object>}
   */
  async insertYoutubeCuepoint(options = {}) {
    return this._call('POST', '/uploadposts/youtube/live/broadcasts/{broadcast_id}/cuepoint', options);
  }

  /**
   * List streams.
   * @see https://docs.upload-post.com/api/youtube-live
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listYoutubeStreams(options = {}) {
    return this._call('GET', '/uploadposts/youtube/live/streams', options);
  }

  /**
   * Create a stream (its key is a secret).
   * @see https://docs.upload-post.com/api/youtube-live
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async createYoutubeStream(options = {}) {
    return this._call('POST', '/uploadposts/youtube/live/streams', options);
  }

  /**
   * One stream.
   * @see https://docs.upload-post.com/api/youtube-live
   * @param {Object} options - `user`, `streamId` and any other API field
   * @returns {Promise<Object>}
   */
  async getYoutubeStream(options = {}) {
    return this._call('GET', '/uploadposts/youtube/live/streams/{stream_id}', options);
  }

  /**
   * Edit a stream.
   * @see https://docs.upload-post.com/api/youtube-live
   * @param {Object} options - `user`, `streamId` and any other API field
   * @returns {Promise<Object>}
   */
  async updateYoutubeStream(options = {}) {
    return this._call('PATCH', '/uploadposts/youtube/live/streams/{stream_id}', options);
  }

  /**
   * Delete a stream (needs `confirm: true`; encoders using its key stop).
   * @see https://docs.upload-post.com/api/youtube-live
   * @param {Object} options - `user`, `streamId` and any other API field
   * @returns {Promise<Object>}
   */
  async deleteYoutubeStream(options = {}) {
    return this._call('DELETE', '/uploadposts/youtube/live/streams/{stream_id}', options);
  }

  // ---- YouTube: live chat, polls and moderation ----
  /**
   * Read the live chat (`broadcast_id` or `live_chat_id`, `page_token`).
   * @see https://docs.upload-post.com/api/youtube-live-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async getYoutubeLiveChat(options = {}) {
    return this._call('GET', '/uploadposts/youtube/live/chat', options);
  }

  /**
   * Post a message or a poll in the live chat (`idempotency_key` optional).
   * @see https://docs.upload-post.com/api/youtube-live-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async sendYoutubeLiveChatMessage(options = {}) {
    return this._call('POST', '/uploadposts/youtube/live/chat', options);
  }

  /**
   * Close a poll.
   * @see https://docs.upload-post.com/api/youtube-live-chat
   * @param {Object} options - `user`, `messageId` and any other API field
   * @returns {Promise<Object>}
   */
  async closeYoutubeLiveChatPoll(options = {}) {
    return this._call('POST', '/uploadposts/youtube/live/chat/polls/{message_id}/close', options);
  }

  /**
   * Delete a chat message (needs `confirm: true`).
   * @see https://docs.upload-post.com/api/youtube-live-chat
   * @param {Object} options - `user`, `messageId` and any other API field
   * @returns {Promise<Object>}
   */
  async deleteYoutubeLiveChatMessage(options = {}) {
    return this._call('DELETE', '/uploadposts/youtube/live/chat/messages/{message_id}', options);
  }

  /**
   * Moderators of the live chat.
   * @see https://docs.upload-post.com/api/youtube-live-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listYoutubeLiveModerators(options = {}) {
    return this._call('GET', '/uploadposts/youtube/live/moderators', options);
  }

  /**
   * Add a moderator (`channel_id`).
   * @see https://docs.upload-post.com/api/youtube-live-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async addYoutubeLiveModerator(options = {}) {
    return this._call('POST', '/uploadposts/youtube/live/moderators', options);
  }

  /**
   * Remove a moderator (the `id` from the list; needs `confirm: true`).
   * @see https://docs.upload-post.com/api/youtube-live-chat
   * @param {Object} options - `user`, `moderatorId` and any other API field
   * @returns {Promise<Object>}
   */
  async removeYoutubeLiveModerator(options = {}) {
    return this._call('DELETE', '/uploadposts/youtube/live/moderators/{moderator_id}', options);
  }

  /**
   * Ban a user from the chat (`permanent` or `temporary` with `ban_duration_seconds`; needs `confirm: true`).
   * @see https://docs.upload-post.com/api/youtube-live-chat
   * @param {Object} options - `user`, `channelId`, `type` and any other API field
   * @returns {Promise<Object>}
   */
  async banYoutubeLiveChatUser(options = {}) {
    return this._call('POST', '/uploadposts/youtube/live/bans', options);
  }

  /**
   * Lift a ban.
   * @see https://docs.upload-post.com/api/youtube-live-chat
   * @param {Object} options - `user`, `banId` and any other API field
   * @returns {Promise<Object>}
   */
  async unbanYoutubeLiveChatUser(options = {}) {
    return this._call('DELETE', '/uploadposts/youtube/live/bans/{ban_id}', options);
  }

  /**
   * Super Chats and Super Stickers received.
   * @see https://docs.upload-post.com/api/youtube-live-chat
   * @param {Object} options - `user` and any other API field
   * @returns {Promise<Object>}
   */
  async listYoutubeSuperChats(options = {}) {
    return this._call('GET', '/uploadposts/youtube/live/super-chats', options);
  }

  // ==================== Helper Endpoints ====================

  /**
   * Get Facebook pages for a profile
   * 
   * @param {string} [profile] - Profile username
   * @returns {Promise<Object>} List of Facebook pages
   */
  async getFacebookPages(profile) {
    const params = profile ? { profile } : {};
    return this._request('/uploadposts/facebook/pages', 'GET', params);
  }

  /**
   * Get LinkedIn pages for a profile
   * 
   * @param {string} [profile] - Profile username
   * @returns {Promise<Object>} List of LinkedIn pages
   */
  async getLinkedinPages(profile) {
    const params = profile ? { profile } : {};
    return this._request('/uploadposts/linkedin/pages', 'GET', params);
  }

  /**
   * Resolve a LinkedIn company Page to its URN and exact name, to mention it in
   * a post as `@[Exact Name](urn:li:organization:ID)`. LinkedIn only links the
   * mention when the name matches exactly, capitals included; otherwise it is
   * published as plain text. Uses the profile's LinkedIn connection.
   *
   * People cannot be resolved (LinkedIn member ids are app-scoped): a `/in/` URL
   * or `urn:li:person` gives `400 linkedin_person_not_resolvable`. Other errors
   * (`error.code`): `400 invalid_parameter`, `401 linkedin_reauth_required`,
   * `403 linkedin_permission_missing` (reconnect LinkedIn), `404
   * organization_not_found`, `429 rate_limited` / `linkedin_rate_limited`, `502
   * linkedin_unavailable`. Cached answers do not call LinkedIn (`cached: true`).
   *
   * @param {Object} options
   * @param {string} options.user - Profile username with LinkedIn connected
   * @param {string} options.url - Page URL (`linkedin.com/company|showcase|school/<vanity>`),
   *   vanity name (with or without `@`), numeric id or `urn:li:organization:ID`
   * @returns {Promise<Object>} `{ success, urn, id, name, vanity_name, mention, cached }`
   */
  async resolveLinkedinOrganization(options) {
    return this._request('/uploadposts/linkedin/resolve-organization', 'GET', {
      user: options.user,
      url: options.url,
    });
  }

  /**
   * Get Pinterest boards for a profile
   *
   * The profile is sent as `user` (the name every other endpoint uses) and as
   * `profile`, its older name, so older API versions read it too. With several
   * Pinterest accounts and no profile, the API returns the first one's boards
   * and a `warning`: pass the profile to choose.
   *
   * @param {string|{user?: string, profile?: string}} [profile] - Profile username, or `{ user }`
   * @returns {Promise<Object>} `{ success, boards, pinterest_account_used, warning? }`
   */
  async getPinterestBoards(profile) {
    const name = profile && typeof profile === 'object' ? (profile.user || profile.profile) : profile;
    const params = name ? { user: name, profile: name } : {};
    return this._request('/uploadposts/pinterest/boards', 'GET', params);
  }

  /**
   * Catalogue filters shared by the trending and search endpoints, so both
   * address the same cached chart slice.
   * @private
   */
  _tiktokMusicParams(profile, options = {}) {
    const params = { profile };
    if (options.genre) params.genre = options.genre;
    if (options.countryCode) params.country_code = options.countryCode;
    if (options.dateRange) params.date_range = options.dateRange;
    return params;
  }

  /**
   * Get trending tracks from the TikTok Commercial Music Library.
   *
   * Available on connections that declare the `music` capability (see
   * `capabilities` on the TikTok account returned by listUsers() /
   * GET /api/uploadposts/users). The returned `id` is what you pass as
   * `tiktokMusicId` on an upload — not `commercial_music_id`, which TikTok
   * rejects on public posts.
   *
   * @param {string} profile - Profile username
   * @param {Object} [options] - Query options
   * @param {string} [options.genre] - Genre filter (e.g. ALL, POP). Defaults to ALL upstream.
   * @param {string} [options.countryCode] - ISO country code. Defaults to US upstream.
   * @param {('1DAY'|'7DAY'|'30DAY'|'90DAY')} [options.dateRange] - Trending window. Defaults to 7DAY upstream.
   * @returns {Promise<Object>} Trending tracks
   */
  async getTiktokTrendingMusic(profile, options = {}) {
    return this._request('/uploadposts/tiktok/music/trending', 'GET',
      this._tiktokMusicParams(profile, options));
  }

  /**
   * Search the TikTok Commercial Music Library by song title or artist.
   *
   * TikTok itself has no music search endpoint — its only catalogue read is the
   * trending chart for a genre/country/period. Upload-Post caches those charts
   * and matches your text against them, so this searches the trending charts,
   * not TikTok's whole catalogue. Matching is case- and accent-insensitive and
   * every word must match.
   *
   * Returns the same track objects as getTiktokTrendingMusic(), so the `id` is
   * again what you pass as `tiktokMusicId` on an upload.
   *
   * @param {string} profile - Profile username
   * @param {Object} [options] - Query options
   * @param {string} [options.q] - Text matched against titles and artists (max 80 chars). Omit for the chart in trending order.
   * @param {string} [options.genre] - Genre filter (e.g. ALL, POP). Defaults to ALL upstream.
   * @param {string} [options.countryCode] - ISO country code choosing which chart is searched. Defaults to US upstream.
   * @param {('1DAY'|'7DAY'|'30DAY'|'90DAY')} [options.dateRange] - Chart window. Defaults to 7DAY upstream.
   * @param {number} [options.limit] - Maximum tracks to return (capped at 100 upstream).
   * @returns {Promise<Object>} Matching tracks plus a `catalog` block describing the corpus searched
   */
  async searchTiktokMusic(profile, options = {}) {
    const params = this._tiktokMusicParams(profile, options);
    if (options.q) params.q = options.q;
    if (options.limit !== undefined && options.limit !== null) params.limit = options.limit;
    return this._request('/uploadposts/tiktok/music/search', 'GET', params);
  }

  /**
   * Search TikTok locations (places) to tag on a post.
   *
   * Available on connections that declare the `location` capability (see
   * `capabilities` on the TikTok account returned by listUsers() /
   * GET /api/uploadposts/users). Pass the returned `location_id` as
   * `tiktokLocationId` and `location_name` as `tiktokLocationName` on an upload;
   * TikTok requires both together.
   *
   * @param {string} profile - Profile username
   * @param {string} query - Search query (max 100 characters)
   * @returns {Promise<Object>} Matching locations (up to 20)
   */
  async getTiktokLocations(profile, query) {
    return this._request('/uploadposts/tiktok/locations', 'GET', { profile, q: query });
  }

  /**
   * Search Instagram's music for Reels: licensed tracks or original sounds from
   * Reels. Without `q` it returns what is trending; with `audioId` it returns
   * that one audio's details. Answers are cached for 10 minutes.
   *
   * Pass the `audio_id` of a result as `instagramAudioId` on upload() (Reels
   * only), with `instagramAudioVolume` / `instagramVideoVolume` (1-100).
   * Needs the current Instagram connection: the Instagram account returned by
   * getUsers() lists `audio` in `capabilities`. An account connected before it
   * answers 400 `instagram_reconnect_required` with `connect_url`: open it to
   * reconnect that profile's Instagram once (white label: a new connection link
   * for the profile from generateJwt()). Same Instagram account; posts,
   * schedules and settings stay as they are.
   *
   * @param {string} profile - Profile username
   * @param {Object} [options] - Query options
   * @param {('music'|'original_sound')} [options.audioType='music'] - Licensed music or original sounds
   * @param {string} [options.q] - Song, artist or keywords (max 100 chars). Omit for trending audio.
   * @param {string} [options.audioId] - Numeric audio id: return that audio's details instead of a search
   * @returns {Promise<Object>} `audio` list (`audio_id`, `title`, `display_artist`, `duration_in_ms`, ...), `trending`, `cached`
   */
  async searchInstagramAudio(profile, options = {}) {
    const params = { profile };
    const audioType = this._pick(options, 'audioType', 'audio_type');
    if (audioType) params.audio_type = audioType;
    if (options.q) params.q = options.q;
    const audioId = this._pick(options, 'audioId', 'audio_id');
    if (audioId !== undefined && audioId !== null && audioId !== '') params.audio_id = String(audioId);
    return this._request('/uploadposts/instagram/audio', 'GET', params);
  }

  /**
   * Public data of another Instagram professional (Business or Creator) account
   * by username: followers, media count, bio and recent public posts. Cached 15
   * minutes. `account.id` is the Instagram user id to send in
   * `instagramSponsorIds`.
   *
   * Needs the newer Instagram connection (`business_discovery` in the Instagram
   * account's `capabilities`); an older connection answers 400
   * `instagram_reconnect_required` with `connect_url`: reconnect Instagram once.
   *
   * @param {string} profile - Profile username
   * @param {string} username - Username of the other professional account
   * @param {Object} [options]
   * @param {number} [options.mediaLimit] - Recent posts to include, 0-50 (default 12)
   * @param {string} [options.after] - `next_cursor` of the previous page
   * @returns {Promise<Object>} `account`, `items`, `next_cursor`, `cached`
   */
  async getInstagramBusinessDiscovery(profile, username, options = {}) {
    const params = { profile, username };
    const mediaLimit = this._pick(options, 'mediaLimit', 'media_limit');
    if (mediaLimit !== undefined && mediaLimit !== null && mediaLimit !== '') params.media_limit = mediaLimit;
    if (options.after) params.after = options.after;
    return this._request('/uploadposts/instagram/business-discovery', 'GET', params);
  }

  /**
   * Pending Instagram collaboration invites: posts, Reels and carousels other
   * accounts invited this account to co-author. Needs the newer Instagram
   * connection (`collab_invites` capability; otherwise 400
   * `instagram_reconnect_required` with `connect_url`).
   *
   * @param {string} profile - Profile username
   * @param {Object} [options]
   * @param {number} [options.limit] - Page size, 1-50
   * @param {string} [options.after] - `next_cursor` of the previous page
   * @returns {Promise<Object>} `items`, `next_cursor`, `cached`
   */
  async listInstagramCollaborationInvites(profile, options = {}) {
    return this._request('/uploadposts/instagram/collaboration-invites', 'GET', this._igPage({ profile }, options));
  }

  /**
   * Accept or decline an Instagram collaboration invite. Instagram allows 50
   * answers per account and day. A 502 `instagram_write_outcome_unknown` means
   * the answer may or may not have been applied: list the invites before
   * retrying. Needs the newer Instagram connection.
   *
   * @param {string} profile - Profile username
   * @param {string} mediaId - Media id of the invite
   * @param {boolean} accept - true to accept, false to decline
   * @returns {Promise<Object>} `media_id`, `accepted`
   */
  async answerInstagramCollaborationInvite(profile, mediaId, accept) {
    return this._request('/uploadposts/instagram/collaboration-invites', 'POST',
      { profile, media_id: String(mediaId), accept: Boolean(accept) }, false, {}, { params: { profile } });
  }

  /**
   * Posts of other accounts this account co-authors (accepted collaborations),
   * with their counters. Needs the newer Instagram connection.
   *
   * @param {string} profile - Profile username
   * @param {Object} [options]
   * @param {string} [options.mediaId] - Return only this post
   * @param {number} [options.limit] - Page size, 1-50
   * @param {string} [options.after] - `next_cursor` of the previous page
   * @returns {Promise<Object>} `items`, `next_cursor`, `cached`
   */
  async listInstagramCollaborativeMedia(profile, options = {}) {
    const params = this._igPage({ profile }, options);
    const mediaId = this._pick(options, 'mediaId', 'media_id');
    if (mediaId) params.media_id = String(mediaId);
    return this._request('/uploadposts/instagram/collaborative-media', 'GET', params);
  }

  /**
   * Results of the poll of an Instagram post published with `instagramPoll`:
   * options and share of votes. `poll` is null when the post has none. Needs
   * the newer Instagram connection.
   *
   * @param {string} profile - Profile username
   * @param {string} mediaId - Numeric Instagram media id
   * @returns {Promise<Object>} `media_id`, `poll`, `cached`
   */
  async getInstagramPollResults(profile, mediaId) {
    return this._request(`/uploadposts/instagram/media/${encodeURIComponent(mediaId)}/poll`, 'GET', { profile });
  }

  /**
   * Comments answering the prompt of an Instagram post published with
   * `instagramCommentPrompt`. Needs the newer Instagram connection.
   *
   * @param {string} profile - Profile username
   * @param {string} mediaId - Numeric Instagram media id
   * @param {Object} [options]
   * @param {number} [options.limit] - Page size, 1-50
   * @param {string} [options.after] - `next_cursor` of the previous page
   * @returns {Promise<Object>} `media_id`, `items`, `next_cursor`, `cached`
   */
  async listInstagramPromptResponses(profile, mediaId, options = {}) {
    return this._request(`/uploadposts/instagram/media/${encodeURIComponent(mediaId)}/prompt-responses`, 'GET',
      this._igPage({ profile }, options));
  }

  /**
   * Instagram's copyright check of a video or Reel published through the API:
   * `status`, `matches_found` and, if any, `copyright_matches` (owner, policy,
   * matched segments). Videos and Reels only: a photo or carousel answers 400
   * `instagram_copyright_video_only`. Cached 5 minutes. Needs the newer
   * Instagram connection.
   *
   * @param {string} profile - Profile username
   * @param {string} mediaId - Numeric Instagram media id of the video or Reel
   * @returns {Promise<Object>} `media_id`, `status`, `matches_found`, `copyright_matches`, `cached`
   */
  async getInstagramCopyrightCheck(profile, mediaId) {
    return this._request(`/uploadposts/instagram/media/${encodeURIComponent(mediaId)}/copyright`, 'GET', { profile });
  }

  /** `limit` / `after` of the paginated Instagram reads. @private */
  _igPage(params, options = {}) {
    if (options.limit !== undefined && options.limit !== null && options.limit !== '') params.limit = options.limit;
    if (options.after) params.after = options.after;
    return params;
  }

  /**
   * Get what the connected TikTok account is allowed to publish.
   *
   * The point of this call is `privacy_level_options`: TikTok narrows the four
   * privacy values per account (a private account has no `PUBLIC_TO_EVERYONE`),
   * and sending one the account does not have fails the upload with
   * `error_code: "tiktok_privacy_unavailable"`. Ask here to offer only the
   * values that will work, instead of the full enum.
   *
   * @param {string} profile - Profile username
   * @returns {Promise<Object>} privacy_level_options, max_video_post_duration_sec
   *   and the account's comment/duet/stitch switches
   */
  async getTiktokPublishingSettings(profile) {
    return this._request('/uploadposts/tiktok/settings', 'GET', { profile });
  }

  // ---- TikTok Ads: any TikTok Marketing API endpoint ----

  /**
   * Call any operation of TikTok's Marketing API (v1.3) with the connected ad
   * account. `endpoint` is TikTok's path without `/open_api/v1.3/` (for example
   * `campaign/get` or `/report/integrated/get/`); the parameter names, nesting
   * and enums are TikTok's, unchanged. Upload-Post fills in the ad account
   * (`advertiserId`, or the account linked to `profileUsername`, or the default
   * one), checks the operation and its required parameters before calling
   * TikTok, and answers `{ success, data, request_id, warnings? }` with TikTok's
   * `data` as is. List the operations with `listTiktokAdsOperations()`.
   *
   * Campaigns, ad groups and ads created here are **created paused** unless you
   * send a status. Deletes and irreversible changes need `confirm: true`.
   * Operations that move or commit money also need `confirm: true` and may not
   * be available for your account (`tiktok_ads_spend_ops_disabled`). Writes are
   * sent once and never retried; send `idempotencyKey` to make a retry safe.
   * Operations your ad account has not authorized answer
   * `tiktok_ads_permission_denied`: reconnect it (see `getTiktokAdsCapabilities`).
   *
   * @param {'GET'|'POST'} method - HTTP method of the TikTok operation
   * @param {string} endpoint - TikTok path, e.g. `campaign/get`
   * @param {Object} [options]
   * @param {Object} [options.params] - Query parameters (GET). Objects and arrays are sent JSON-encoded, as TikTok expects.
   * @param {Object} [options.body] - JSON body (POST), TikTok's fields as is
   * @param {Object<string, string|Buffer|import('stream').Readable>} [options.files] - Files for upload operations (POST multipart): field name -> local path, Buffer or stream
   * @param {string} [options.advertiserId] - Connected ad account to use (sent as `X-Ads-Account-Id`)
   * @param {string} [options.profileUsername] - Use only the ad account linked to this profile
   * @param {boolean} [options.confirm] - Required for deletes, irreversible changes and money operations
   * @param {string} [options.idempotencyKey] - Writes: the same key within 10 minutes answers 409 `duplicate_request` instead of acting twice
   * @returns {Promise<Object|Buffer|string>} `{ success, data, request_id, warnings? }`; a GET
   *   download operation that answers a file gives the file (a Buffer; a string for a text file)
   */
  async tiktokAdsApi(method, endpoint, options = {}) {
    const verb = String(method || '').toUpperCase();
    if (verb !== 'GET' && verb !== 'POST') {
      throw new Error("Upload-Post: method must be 'GET' or 'POST'");
    }
    const path = this._tiktokAdsEndpoint(endpoint);
    const { params, body, files, advertiserId, profileUsername, confirm, idempotencyKey } = options;
    const headers = advertiserId ? { 'X-Ads-Account-Id': String(advertiserId) } : {};
    const url = `/uploadposts/ads/tiktok/api/${path}`;
    const own = {};
    if (profileUsername) own.profile_username = profileUsername;

    if (verb === 'GET') {
      if (body || files) throw new Error('Upload-Post: a GET operation takes params, not body or files');
      const query = { ...own };
      for (const [key, value] of Object.entries(params || {})) {
        if (value === undefined) continue;
        query[key] = value !== null && typeof value === 'object' ? JSON.stringify(value) : value;
      }
      if (confirm !== undefined) query.confirm = confirm;
      // TikTok's JSON, or the file of a download operation.
      return this._request(url, 'GET', query, false, headers, { responseType: 'arraybuffer', decode: true });
    }

    const fields = { ...(body || {}), ...own };
    if (confirm !== undefined) fields.confirm = confirm;
    if (idempotencyKey) fields.idempotency_key = String(idempotencyKey);
    const requestConfig = params ? { params } : {};
    if (!files || !Object.keys(files).length) {
      return this._request(url, 'POST', fields, false, headers, requestConfig);
    }
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined || value === null) continue;
      form.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
    }
    for (const [key, value] of Object.entries(files)) {
      form.append(key, typeof value === 'string' ? createReadStream(value) : value);
    }
    return this._request(url, 'POST', form, true, headers, requestConfig);
  }

  /**
   * TikTok path of a gateway call, without the host or `/open_api/v1.3/`.
   * @private
   */
  _tiktokAdsEndpoint(endpoint) {
    const path = String(endpoint || '').trim()
      .replace(/^https?:\/\/[^/]+/i, '')
      .replace(/^\/+/, '')
      .replace(/^open_api\/v1\.3\//, '')
      .replace(/\/+$/, '');
    if (!path || path.split('/').some((part) => !part || part === '.' || part === '..')) {
      throw new Error('Upload-Post: endpoint is required (TikTok path such as campaign/get)');
    }
    return `${path.split('/').map(encodeURIComponent).join('/')}/`;
  }

  /**
   * List the TikTok Marketing API operations `tiktokAdsApi()` accepts: method,
   * endpoint, area, permission group, flags (created paused, needs confirm,
   * money operation, deprecated), required parameters and a link to TikTok's
   * documentation. No TikTok call.
   *
   * @param {Object} [options]
   * @param {string} [options.area] - Only this area (e.g. `reporting`, `audiences`, `creative`)
   * @param {string} [options.q] - Text search in the endpoint and title
   * @returns {Promise<Object>} `{ success, spec_version, generated_at, operations }`
   */
  async listTiktokAdsOperations(options = {}) {
    const query = {};
    if (options.area) query.area = options.area;
    if (options.q) query.q = options.q;
    return this._request('/uploadposts/ads/tiktok/api', 'GET', query);
  }

  /**
   * What the connected TikTok ad account has authorized, per area. An area with
   * `granted: false` is listed in `reconnect_required_for`: reconnect the ad
   * account (`startTiktokAdsConnection`) to enable it. `granted: null` means
   * Upload-Post cannot tell; just try the call. `spend_ops_enabled` says whether
   * operations that move or commit money are available.
   *
   * @param {Object} [options]
   * @param {string} [options.advertiserId] - Connected ad account (sent as `X-Ads-Account-Id`)
   * @param {string} [options.profileUsername] - Use only the ad account linked to this profile
   * @returns {Promise<Object>} `{ success, advertiser_id, scope_known, areas, reconnect_required_for, spend_ops_enabled }`
   */
  async getTiktokAdsCapabilities(options = {}) {
    const headers = options.advertiserId ? { 'X-Ads-Account-Id': String(options.advertiserId) } : {};
    const query = options.profileUsername ? { profile_username: options.profileUsername } : {};
    return this._request('/uploadposts/ads/tiktok/capabilities', 'GET', query, false, headers);
  }

  /**
   * Get Google Business Profile locations for a connected account
   *
   * @param {string} [profile] - Profile username
   * @returns {Promise<Object>} List of Google Business locations
   */
  async getGoogleBusinessLocations(profile) {
    const params = profile ? { profile } : {};
    return this._request('/uploadposts/google-business/locations', 'GET', params);
  }

  /**
   * Select a specific Google Business Profile location for a profile
   *
   * @param {string} locationId - The location ID to select (e.g. "accounts/123/locations/456")
   * @param {string} [profile] - Profile username
   * @returns {Promise<Object>} Selection result with google_business_id and display_name
   */
  async selectGoogleBusinessLocation(locationId, profile) {
    // The API now pins a location per profile; with both arguments this pins it.
    if (locationId && profile) {
      return this.pinGoogleBusinessLocation({ profileUsername: profile, gbpLocationId: locationId });
    }
    throw new Error(
      'selectGoogleBusinessLocation is not supported: the API has no persistent location selection. ' +
      'Pass gbpLocationId on the upload, or pin one with pinGoogleBusinessLocation({ profileUsername, gbpLocationId }).'
    );
  }

  // ==================== Generated from the OpenAPI spec ====================
  //
  // One method per API operation that has no hand-written method above. Written
  // by codegen/generate.py from codegen/openapi.json: do not edit by hand, edit the
  // spec (or codegen/sdk-map.json) and run `python3 codegen/generate.py`.
  // <openapi:methods>
  // ---- Telegram ----
  /**
   * Send a gift from the bot's Stars.
   *
   * **Not generally available yet.** Off by default: answers `503` with `telegram_stars_spend_disabled` until the feature is available.
   *
   * sendGift. Spends the bot's Stars. Requires confirm=true and max_star_count (checked against the current price).
   *
   * `POST /api/uploadposts/telegram/gifts`
   * @param {SendTelegramGiftOptions} options
   * @returns {Promise<Object>}
   */
  async sendTelegramGift(options = {}) {
    return this._op('sendTelegramGift', options);
  }

  /**
   * Gift Telegram Premium from the bot's Stars.
   *
   * **Not generally available yet.** Off by default: answers `503` with `telegram_stars_spend_disabled` until the feature is available.
   *
   * Spends the bot's Stars.
   *
   * `POST /api/uploadposts/telegram/gifts/premium`
   * @param {GiftTelegramPremiumOptions} options
   * @returns {Promise<Object>}
   */
  async giftTelegramPremium(options = {}) {
    return this._op('giftTelegramPremium', options);
  }

  /**
   * Automatic pre-checkout rules.
   *
   * **The automatic answers need the bot's updates turned on (POST /api/uploadposts/telegram/updates).**
   *
   * `GET /api/uploadposts/telegram/payments/settings`
   * @param {GetTelegramPaymentSettingsOptions} options
   * @returns {Promise<Object>}
   */
  async getTelegramPaymentSettings(options = {}) {
    return this._op('getTelegramPaymentSettings', options);
  }

  /**
   * Set automatic pre-checkout rules.
   *
   * **The automatic answers need the bot's updates turned on (POST /api/uploadposts/telegram/updates).**
   *
   * `PUT /api/uploadposts/telegram/payments/settings`
   * @param {UpdateTelegramPaymentSettingsOptions} options
   * @returns {Promise<Object>}
   */
  async updateTelegramPaymentSettings(options = {}) {
    return this._op('updateTelegramPaymentSettings', options);
  }

  /**
   * Turn Telegram updates on or off.
   *
   * **Not generally available yet.** Off by default: answers `503` with `telegram_updates_unavailable` until the feature is available.
   *
   * Opt-in per bot. A webhook that is not Upload-Post's is never replaced without replace_existing_webhook=true (409 telegram_webhook_in_use otherwise). With no webhook, the answer warns that a getUpdates integration stops receiving.
   *
   * `POST /api/uploadposts/telegram/updates`
   * @param {SetTelegramUpdatesOptions} options
   * @returns {Promise<Object>}
   */
  async setTelegramUpdates(options = {}) {
    return this._op('setTelegramUpdates', options);
  }

  /**
   * Answer a Telegram query.
   *
   * Answer a callback_query, inline_query, join request, guest/widget query, shipping or pre-checkout query received as a telegram_update event. 410 telegram_query_expired when Telegram's time is up.
   *
   * `POST /api/uploadposts/telegram/answer`
   * @param {AnswerTelegramQueryOptions} options
   * @returns {Promise<Object>}
   */
  async answerTelegramQuery(options = {}) {
    return this._op('answerTelegramQuery', options);
  }

  /**
   * Telegram Business connections.
   *
   * **Not generally available yet.** Off by default: answers `503` with `telegram_business_unavailable` until the feature is available.
   *
   * Connections of the bot with Telegram Business accounts (rights, enabled).
   *
   * `GET /api/uploadposts/telegram/business-connections`
   * @param {GetTelegramBusinessConnectionsOptions} options
   * @returns {Promise<Object>}
   */
  async getTelegramBusinessConnections(options = {}) {
    return this._op('getTelegramBusinessConnections', options);
  }

  /**
   * Telegram Business account.
   *
   * **Not generally available yet.** Off by default: answers `503` with `telegram_business_unavailable` until the feature is available.
   *
   * The connected account.
   *
   * `GET /api/uploadposts/telegram/business-profile`
   * @param {GetTelegramBusinessProfileOptions} options
   * @returns {Promise<Object>}
   */
  async getTelegramBusinessProfile(options = {}) {
    return this._op('getTelegramBusinessProfile', options);
  }

  /**
   * Update the Telegram Business profile.
   *
   * **Not generally available yet.** Off by default: answers `503` with `telegram_business_unavailable` until the feature is available.
   *
   * first_name/last_name, username, bio, photo (multipart or media_url, is_public), remove_photo, gift_settings.
   *
   * `PATCH /api/uploadposts/telegram/business-profile`
   * @param {UpdateTelegramBusinessProfileOptions} options
   * @returns {Promise<Object>}
   */
  async updateTelegramBusinessProfile(options = {}) {
    return this._op('updateTelegramBusinessProfile', options);
  }

  /**
   * Post a Telegram story.
   *
   * **Not generally available yet.** Off by default: answers `503` with `telegram_business_unavailable` until the feature is available.
   *
   * postStory on behalf of the Business account. Photos 1080x1920 up to 10 MB; videos 720x1280 H.265 up to 30 MB, 60 s.
   *
   * `POST /api/uploadposts/telegram/business-stories`
   * @param {PostTelegramStoryOptions} options
   * @returns {Promise<Object>}
   */
  async postTelegramStory(options = {}) {
    return this._op('postTelegramStory', options);
  }

  /**
   * Edit a Telegram story.
   *
   * **Not generally available yet.** Off by default: answers `503` with `telegram_business_unavailable` until the feature is available.
   *
   * editStory.
   *
   * `PATCH /api/uploadposts/telegram/business-stories`
   * @param {EditTelegramStoryOptions} options
   * @returns {Promise<Object>}
   */
  async editTelegramStory(options = {}) {
    return this._op('editTelegramStory', options);
  }

  /**
   * Delete a Telegram story.
   *
   * **Not generally available yet.** Off by default: answers `503` with `telegram_business_unavailable` until the feature is available.
   *
   * deleteStory.
   *
   * `DELETE /api/uploadposts/telegram/business-stories`
   * @param {DeleteTelegramStoryOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTelegramStory(options = {}) {
    return this._op('deleteTelegramStory', options);
  }

  /**
   * Repost a Telegram story.
   *
   * **Not generally available yet.** Off by default: answers `503` with `telegram_business_unavailable` until the feature is available.
   *
   * repostStory from another Business account of the same bot.
   *
   * `POST /api/uploadposts/telegram/business-stories/repost`
   * @param {RepostTelegramStoryOptions} options
   * @returns {Promise<Object>}
   */
  async repostTelegramStory(options = {}) {
    return this._op('repostTelegramStory', options);
  }

  /**
   * Telegram Business gifts.
   *
   * **Not generally available yet.** Off by default: answers `503` with `telegram_business_unavailable` until the feature is available.
   *
   * getBusinessAccountGifts with Telegram's filters.
   *
   * `GET /api/uploadposts/telegram/business-gifts`
   * @param {GetTelegramBusinessGiftsOptions} options
   * @returns {Promise<Object>}
   */
  async getTelegramBusinessGifts(options = {}) {
    return this._op('getTelegramBusinessGifts', options);
  }

  /**
   * Convert, upgrade, transfer or delete a gift.
   *
   * **Not generally available yet.** Off by default: answers `503` with `telegram_business_unavailable` until the feature is available.
   *
   * Irreversible: requires confirm=true and an idempotency_key (a repeat with the same key returns the first answer).
   *
   * `POST /api/uploadposts/telegram/business-gifts`
   * @param {ManageTelegramBusinessGiftOptions} options
   * @returns {Promise<Object>}
   */
  async manageTelegramBusinessGift(options = {}) {
    return this._op('manageTelegramBusinessGift', options);
  }

  /**
   * Telegram Business Stars balance.
   *
   * **Not generally available yet.** Off by default: answers `503` with `telegram_business_unavailable` until the feature is available.
   *
   * getBusinessAccountStarBalance.
   *
   * `GET /api/uploadposts/telegram/business-stars`
   * @param {GetTelegramBusinessStarsOptions} options
   * @returns {Promise<Object>}
   */
  async getTelegramBusinessStars(options = {}) {
    return this._op('getTelegramBusinessStars', options);
  }

  /**
   * Move Stars to the bot.
   *
   * **Not generally available yet.** Off by default: answers `503` with `telegram_business_unavailable` until the feature is available.
   *
   * transferBusinessAccountStars (1-10000). Requires confirm=true and an idempotency_key.
   *
   * `POST /api/uploadposts/telegram/business-stars/transfer`
   * @param {TransferTelegramBusinessStarsOptions} options
   * @returns {Promise<Object>}
   */
  async transferTelegramBusinessStars(options = {}) {
    return this._op('transferTelegramBusinessStars', options);
  }

  // ---- Content Upload ----
  /**
   * AI titles and captions for a short video.
   *
   * Watches the video and writes a title/description (YouTube) and captions (Instagram, TikTok, Facebook). Counts against the monthly AI Shorts quota (a failed analysis is not counted).
   *
   * `POST /api/uploadposts/analyze-shorts`
   * @param {AnalyzeShortsOptions} options
   * @returns {Promise<Object>}
   */
  async analyzeShorts(options = {}) {
    return this._op('analyzeShorts', options);
  }

  /**
   * Translate or rewrite captions with AI.
   *
   * Rewrites texts with the same shape analyze-shorts returns into another language. Uses the AI Shorts quota.
   *
   * `POST /api/uploadposts/rewrite-captions`
   * @param {RewriteCaptionsOptions} options
   * @returns {Promise<Object>}
   */
  async rewriteCaptions(options = {}) {
    return this._op('rewriteCaptions', options);
  }

  /**
   * Get a signed URL to upload a file.
   *
   * For clients that cannot send large files in a multipart request (AI agents, the MCP server): create the upload, PUT the bytes to upload_url with the returned headers, call /complete, then pass media_url to the upload endpoints. Files expire after staging_ttl_hours. Per-file size, files in progress and monthly files/bytes depend on the plan.
   *
   * `POST /api/uploadposts/media-uploads`
   * @param {CreateMediaUploadOptions} options
   * @returns {Promise<Object>}
   */
  async createMediaUpload(options = {}) {
    return this._op('createMediaUpload', options);
  }

  /**
   * Confirm a signed upload.
   *
   * Checks the uploaded object (size, type) and returns media_url.
   *
   * `POST /api/uploadposts/media-uploads/{upload_id}/complete`
   * @param {CompleteMediaUploadOptions} options
   * @returns {Promise<Object>}
   */
  async completeMediaUpload(options = {}) {
    return this._op('completeMediaUpload', options);
  }

  /**
   * Get a signed upload.
   *
   * `GET /api/uploadposts/media-uploads/{upload_id}`
   * @param {GetMediaUploadOptions} options
   * @returns {Promise<Object>}
   */
  async getMediaUpload(options = {}) {
    return this._op('getMediaUpload', options);
  }

  /**
   * Delete a signed upload.
   *
   * `DELETE /api/uploadposts/media-uploads/{upload_id}`
   * @param {DeleteMediaUploadOptions} options
   * @returns {Promise<Object>}
   */
  async deleteMediaUpload(options = {}) {
    return this._op('deleteMediaUpload', options);
  }

  // ---- Upload Management ----
  /**
   * Get a scheduled post.
   *
   * The options a scheduled post was scheduled with (limited to what PATCH can change), signed media URLs and whether it can still be edited.
   *
   * `GET /api/uploadposts/schedule/{job_id}`
   * @param {GetScheduledPostOptions} options
   * @returns {Promise<Object>}
   */
  async getScheduledPost(options = {}) {
    return this._op('getScheduledPost', options);
  }

  /**
   * Get a scheduled post's thumbnail.
   *
   * Signed URL of a small JPEG of the post's video or first image. A post without one gets it built once and kept. Call it only for posts you display; the list already carries most thumbnails.
   *
   * `GET /api/uploadposts/schedule/{job_id}/thumbnail`
   * @param {GetScheduledPostThumbnailOptions} options
   * @returns {Promise<Object>}
   */
  async getScheduledPostThumbnail(options = {}) {
    return this._op('getScheduledPostThumbnail', options);
  }

  /**
   * Preview URLs of a scheduled post.
   *
   * Signed, short-lived URLs of the media, cover and thumbnail of one scheduled job (the listing only says has_preview).
   *
   * `GET /api/uploadposts/schedule/{job_id}/preview`
   * @param {GetScheduledPostPreviewOptions} options
   * @returns {Promise<Object>}
   */
  async getScheduledPostPreview(options = {}) {
    return this._op('getScheduledPostPreview', options);
  }

  // ---- Platform Integration ----
  /**
   * Create a Pinterest board.
   *
   * Without a profile the first profile of the account with a Pinterest account is used.
   *
   * `POST /api/uploadposts/pinterest/boards`
   * @param {CreatePinterestBoardOptions} options
   * @returns {Promise<Object>}
   */
  async createPinterestBoard(options = {}) {
    return this._op('createPinterestBoard', options);
  }

  /**
   * Run a YouTube Analytics channel report.
   *
   * **Not generally available yet.** Answers 503 youtube_analytics_disabled until it is enabled. reports.query for the profile's channel with any dimensions, metrics, filters and sort of YouTube's channel reports. Validated against the official report tables before it reaches YouTube (invalid combinations: 400 youtube_analytics_unsupported_query with hints, nothing spent). Revenue and ad metrics are not available. Answers are cached (12 h; 7 days for ranges that ended more than 5 days ago). Each uncached call counts 1 request of the account's daily Analytics allowance. Data has a 48-72 h delay.
   *
   * `GET /api/uploadposts/youtube/analytics/query`
   * @param {QueryYoutubeAnalyticsOptions} options
   * @returns {Promise<Object>}
   */
  async queryYoutubeAnalytics(options = {}) {
    return this._op('queryYoutubeAnalytics', options);
  }

  /**
   * YouTube Analytics report catalog.
   *
   * **Not generally available yet.** Answers 503 youtube_analytics_disabled until it is enabled. The 47 YouTube channel reports with their dimensions, metrics, filters, sort options and row limits. Does not call YouTube.
   *
   * `GET /api/uploadposts/youtube/analytics/reports`
   * @param {ListYoutubeAnalyticsReportsOptions} options
   * @returns {Promise<Object>}
   */
  async listYoutubeAnalyticsReports(options = {}) {
    return this._op('listYoutubeAnalyticsReports', options);
  }

  /**
   * List YouTube Analytics groups.
   *
   * **Not generally available yet.** Answers 503 youtube_analytics_disabled until it is enabled. groups.list of the channel (mine=true, or ids). Cached 30 minutes; 1 request of the Analytics allowance per uncached call.
   *
   * `GET /api/uploadposts/youtube/analytics/groups`
   * @param {ListYoutubeAnalyticsGroupsOptions} options
   * @returns {Promise<Object>}
   */
  async listYoutubeAnalyticsGroups(options = {}) {
    return this._op('listYoutubeAnalyticsGroups', options);
  }

  /**
   * List the items of a YouTube Analytics group.
   *
   * **Not generally available yet.** Answers 503 youtube_analytics_disabled until it is enabled. groupItems.list. Cached 30 minutes.
   *
   * `GET /api/uploadposts/youtube/analytics/groups/{group_id}/items`
   * @param {ListYoutubeAnalyticsGroupItemsOptions} options
   * @returns {Promise<Object>}
   */
  async listYoutubeAnalyticsGroupItems(options = {}) {
    return this._op('listYoutubeAnalyticsGroupItems', options);
  }

  /**
   * Daily allowance of YouTube Analytics and bulk reports.
   *
   * **Not generally available yet.** Off by default: answers `503` with `youtube_feature_disabled` until the feature is available.
   *
   * The caller's own usage today of the Analytics and bulk reports allowances. While Analytics and bulk reports are not generally available yet, each service shows enabled: false.
   *
   * `GET /api/uploadposts/youtube/analytics/usage`
   * @param {GetYoutubeAnalyticsUsageOptions} [options]
   * @returns {Promise<Object>}
   */
  async getYoutubeAnalyticsUsage(options = {}) {
    return this._op('getYoutubeAnalyticsUsage', options);
  }

  /**
   * List YouTube bulk report types.
   *
   * **Not generally available yet.** Answers 503 youtube_reporting_disabled until it is enabled. reportTypes.list for the channel (one page, cached 24 h). can_create_job marks the channel/playlist types that can be scheduled.
   *
   * `GET /api/uploadposts/youtube/reporting/report-types`
   * @param {ListYoutubeReportTypesOptions} options
   * @returns {Promise<Object>}
   */
  async listYoutubeReportTypes(options = {}) {
    return this._op('listYoutubeReportTypes', options);
  }

  /**
   * List YouTube reporting jobs.
   *
   * **Not generally available yet.** Answers 503 youtube_reporting_disabled until it is enabled. jobs.list of the channel (one page). used_by_upload_post marks the job behind Upload-Post's thumbnail impressions.
   *
   * `GET /api/uploadposts/youtube/reporting/jobs`
   * @param {ListYoutubeReportingJobsOptions} options
   * @returns {Promise<Object>}
   */
  async listYoutubeReportingJobs(options = {}) {
    return this._op('listYoutubeReportingJobs', options);
  }

  /**
   * Create a YouTube reporting job.
   *
   * **Not generally available yet.** Answers 503 youtube_reporting_disabled until it is enabled. jobs.create: YouTube then generates one CSV per day (first ones within ~48 h, covering the previous 30 days). One job per report type and up to 20 per channel.
   *
   * `POST /api/uploadposts/youtube/reporting/jobs`
   * @param {CreateYoutubeReportingJobOptions} options
   * @returns {Promise<Object>}
   */
  async createYoutubeReportingJob(options = {}) {
    return this._op('createYoutubeReportingJob', options);
  }

  /**
   * Get a YouTube reporting job.
   *
   * **Not generally available yet.** Answers 503 youtube_reporting_disabled until it is enabled. jobs.get.
   *
   * `GET /api/uploadposts/youtube/reporting/jobs/{job_id}`
   * @param {GetYoutubeReportingJobOptions} options
   * @returns {Promise<Object>}
   */
  async getYoutubeReportingJob(options = {}) {
    return this._op('getYoutubeReportingJob', options);
  }

  /**
   * Delete a YouTube reporting job.
   *
   * **Not generally available yet.** Answers 503 youtube_reporting_disabled until it is enabled. jobs.delete: stops the daily reports. Requires confirm: true. A channel_reach_basic_a1 job (used by Upload-Post for thumbnail impressions) cannot be deleted (409 youtube_reporting_job_in_use). 502 youtube_write_outcome_unknown: list the jobs to check.
   *
   * `DELETE /api/uploadposts/youtube/reporting/jobs/{job_id}`
   * @param {DeleteYoutubeReportingJobOptions} options
   * @returns {Promise<Object>}
   */
  async deleteYoutubeReportingJob(options = {}) {
    return this._op('deleteYoutubeReportingJob', options);
  }

  /**
   * List the reports of a YouTube reporting job.
   *
   * **Not generally available yet.** Answers 503 youtube_reporting_disabled until it is enabled. jobs.reports.list (one page). Each item has download_path.
   *
   * `GET /api/uploadposts/youtube/reporting/jobs/{job_id}/reports`
   * @param {ListYoutubeReportsOptions} options
   * @returns {Promise<Object>}
   */
  async listYoutubeReports(options = {}) {
    return this._op('listYoutubeReports', options);
  }

  /**
   * Get a YouTube report.
   *
   * **Not generally available yet.** Answers 503 youtube_reporting_disabled until it is enabled. jobs.reports.get (metadata).
   *
   * `GET /api/uploadposts/youtube/reporting/jobs/{job_id}/reports/{report_id}`
   * @param {GetYoutubeReportOptions} options
   * @returns {Promise<Object>}
   */
  async getYoutubeReport(options = {}) {
    return this._op('getYoutubeReport', options);
  }

  /**
   * Download a YouTube report (CSV).
   *
   * **Not generally available yet.** Answers 503 youtube_reporting_disabled until it is enabled. The report's CSV file, streamed. Up to 100 MB; up to 2 downloads at a time per account. Counts 2 requests of the bulk reports allowance.
   *
   * `GET /api/uploadposts/youtube/reporting/jobs/{job_id}/reports/{report_id}/download`
   * @param {DownloadYoutubeReportOptions} options
   * @returns {Promise<string>} The file
   */
  async downloadYoutubeReport(options = {}) {
    return this._op('downloadYoutubeReport', options);
  }

  /**
   * YouTube new video notifications status.
   *
   * **Not generally available yet.** Answers 503 youtube_feature_disabled until it is enabled. State of the push subscription of the profile's channel (null when off). No YouTube quota.
   *
   * `GET /api/uploadposts/youtube/push`
   * @param {GetYoutubePushOptions} options
   * @returns {Promise<Object>}
   */
  async getYoutubePush(options = {}) {
    return this._op('getYoutubePush', options);
  }

  /**
   * Turn on YouTube new video notifications.
   *
   * **Not generally available yet.** Answers 503 youtube_feature_disabled until it is enabled. Requires a webhook listing youtube_video_published and/or youtube_video_updated. No YouTube quota.
   *
   * `POST /api/uploadposts/youtube/push`
   * @param {EnableYoutubePushOptions} options
   * @returns {Promise<Object>}
   */
  async enableYoutubePush(options = {}) {
    return this._op('enableYoutubePush', options);
  }

  /**
   * Turn off YouTube new video notifications.
   *
   * **Not generally available yet.** Answers 503 youtube_feature_disabled until it is enabled. No YouTube quota.
   *
   * `DELETE /api/uploadposts/youtube/push`
   * @param {DisableYoutubePushOptions} options
   * @returns {Promise<Object>}
   */
  async disableYoutubePush(options = {}) {
    return this._op('disableYoutubePush', options);
  }

  /**
   * Instagram publishing quota.
   *
   * Instagram content publishing usage of the connected account (Instagram allows a limited number of posts per 24 h). Cached; refresh=true skips the cache.
   *
   * `GET /api/uploadposts/instagram/publishing_limit`
   * @param {GetInstagramPublishingLimitOptions} options
   * @returns {Promise<Object>}
   */
  async getInstagramPublishingLimit(options = {}) {
    return this._op('getInstagramPublishingLimit', options);
  }

  /**
   * Threads publishing quota.
   *
   * Send user or profile (one is required: 400 without both).
   *
   * `GET /api/uploadposts/threads/publishing_limit`
   * @param {GetThreadsPublishingLimitOptions} [options]
   * @returns {Promise<Object>}
   */
  async getThreadsPublishingLimit(options = {}) {
    return this._op('getThreadsPublishingLimit', options);
  }

  /**
   * List the sections of a Pinterest board.
   *
   * `GET /api/uploadposts/pinterest/boards/{board_id}/sections`
   * @param {ListPinterestBoardSectionsOptions} options
   * @returns {Promise<Object>}
   */
  async listPinterestBoardSections(options = {}) {
    return this._op('listPinterestBoardSections', options);
  }

  /**
   * Create a section in a Pinterest board.
   *
   * Without a profile the first profile of the account with a Pinterest account is used.
   *
   * `POST /api/uploadposts/pinterest/boards/{board_id}/sections`
   * @param {CreatePinterestBoardSectionOptions} options
   * @returns {Promise<Object>}
   */
  async createPinterestBoardSection(options = {}) {
    return this._op('createPinterestBoardSection', options);
  }

  /**
   * Read a Facebook Page's public info.
   *
   * `GET /api/uploadposts/facebook/page-info`
   * @param {GetFacebookPageInfoOptions} options
   * @returns {Promise<Object>}
   */
  async getFacebookPageInfo(options = {}) {
    return this._op('getFacebookPageInfo', options);
  }

  /**
   * Update a Facebook Page's public info.
   *
   * Only the fields sent change. validate_only: true checks without writing. Needs Meta's pages_manage_metadata permission (pending App Review: 403 facebook_permission_missing until then). POST is accepted as an alias.
   *
   * `PATCH /api/uploadposts/facebook/page-info`
   * @param {UpdateFacebookPageInfoOptions} options
   * @returns {Promise<Object>}
   */
  async updateFacebookPageInfo(options = {}) {
    return this._op('updateFacebookPageInfo', options);
  }

  /**
   * Read Facebook Page, post or video Insights on demand.
   *
   * GET /{object-id}/insights with the Page token (`read_insights`, `pages_read_engagement`). Without `object_id` it reads the Page; with a Page post id (`PAGEID_POSTID`) or a video id of the Page it reads that object. Only metrics Meta's Insights reference lists as live are accepted (e.g. `page_daily_follows_unique`, `page_daily_unfollows_unique`, `page_actions_post_reactions_*`, `post_reactions_by_type_total`, `post_clicks_by_type`, `post_video_retention_graph`, `post_video_view_time`, `monetization_approximate_earnings`); anything else is 400 `invalid_metric` with `allowed_metrics`. Graph's `data` is returned as is. Cached briefly per account.
   *
   * `GET /api/uploadposts/facebook/insights`
   * @param {GetFacebookInsightsOptions} options
   * @returns {Promise<Object>}
   */
  async getFacebookInsights(options = {}) {
    return this._op('getFacebookInsights', options);
  }

  /**
   * List the captions of a Facebook Page video.
   *
   * GET /{video-id}/captions with the Page token.
   *
   * `GET /api/uploadposts/facebook/videos/{video_id}/captions`
   * @param {ListFacebookVideoCaptionsOptions} options
   * @returns {Promise<Object>}
   */
  async listFacebookVideoCaptions(options = {}) {
    return this._op('listFacebookVideoCaptions', options);
  }

  /**
   * Upload, set default or delete captions of a Facebook Page video.
   *
   * POST /{video-id}/captions with the Page token. Upload an SRT (`captions_file`, UTF-8, max 200 KB) for one `locale` (sent to Meta as `captions.<locale>.srt`), set `default_locale` (a locale or `none`) and/or delete locales (`delete_locales` + `confirm=true`). The video must belong to the profile's Page (403 `facebook_video_not_owned`). Meta refuses a locale the video already has (delete it first).
   *
   * `POST /api/uploadposts/facebook/videos/{video_id}/captions`
   * @param {UpdateFacebookVideoCaptionsOptions} options
   * @returns {Promise<Object>}
   */
  async updateFacebookVideoCaptions(options = {}) {
    return this._op('updateFacebookVideoCaptions', options);
  }

  /**
   * List a Facebook Page's reviews and recommendations.
   *
   * GET /{page-id}/ratings with the Page token (`pages_read_user_content`): created_time, recommendation_type, review_text, rating, has_rating, has_review, reviewer. The first page adds `summary` (overall_star_rating, rating_count). Read-only: the API cannot create, edit or delete reviews. Meta documents that recommendations may be unavailable from Graph v22.0: then 410 `facebook_endpoint_deprecated`.
   *
   * `GET /api/uploadposts/facebook/ratings`
   * @param {ListFacebookPageRatingsOptions} options
   * @returns {Promise<Object>}
   */
  async listFacebookPageRatings(options = {}) {
    return this._op('listFacebookPageRatings', options);
  }

  /**
   * List posts that tag a Facebook Page.
   *
   * GET /{page-id}/tagged with the Page token (`pages_read_user_content`): id, message, created_time, permalink_url, full_picture, from, tagged_time.
   *
   * `GET /api/uploadposts/facebook/tagged`
   * @param {ListFacebookPageTaggedPostsOptions} options
   * @returns {Promise<Object>}
   */
  async listFacebookPageTaggedPosts(options = {}) {
    return this._op('listFacebookPageTaggedPosts', options);
  }

  /**
   * Subreddits the Reddit account belongs to.
   *
   * `GET /api/uploadposts/reddit/subreddits`
   * @param {ListRedditSubredditsOptions} options
   * @returns {Promise<Object>}
   */
  async listRedditSubreddits(options = {}) {
    return this._op('listRedditSubreddits', options);
  }

  /**
   * Post types a subreddit allows.
   *
   * `GET /api/uploadposts/reddit/post-types`
   * @param {GetRedditPostTypesOptions} options
   * @returns {Promise<Object>}
   */
  async getRedditPostTypes(options = {}) {
    return this._op('getRedditPostTypes', options);
  }

  /**
   * Post flairs of a subreddit.
   *
   * Pass the id as reddit_flair_id when publishing; editable flairs take reddit_flair_text.
   *
   * `GET /api/uploadposts/reddit/flairs`
   * @param {ListRedditFlairsOptions} options
   * @returns {Promise<Object>}
   */
  async listRedditFlairs(options = {}) {
    return this._op('listRedditFlairs', options);
  }

  /**
   * Search Threads locations to tag.
   *
   * GET /location_search (`threads_location_tagging`): id, name, address, city, country, latitude, longitude, postal_code. Send `q`, or `latitude` + `longitude` (or all three). Not paginated. Tag a post with the id in `threads_location_id`.
   *
   * `GET /api/uploadposts/threads/locations`
   * @param {SearchThreadsLocationsOptions} options
   * @returns {Promise<Object>}
   */
  async searchThreadsLocations(options = {}) {
    return this._op('searchThreadsLocations', options);
  }

  /**
   * Get a Threads location.
   *
   * GET /{location-id} (`threads_location_tagging`).
   *
   * `GET /api/uploadposts/threads/locations/{location_id}`
   * @param {GetThreadsLocationOptions} options
   * @returns {Promise<Object>}
   */
  async getThreadsLocation(options = {}) {
    return this._op('getThreadsLocation', options);
  }

  /**
   * List posts that mention the Threads account.
   *
   * GET /{threads-user-id}/mentions (`threads_manage_mentions`): public posts by other profiles that tag the connected account (posts of private profiles are not returned).
   *
   * `GET /api/uploadposts/threads/mentions`
   * @param {ListThreadsMentionsOptions} options
   * @returns {Promise<Object>}
   */
  async listThreadsMentions(options = {}) {
    return this._op('listThreadsMentions', options);
  }

  /**
   * Search public Threads posts by keyword or topic tag.
   *
   * GET /keyword_search (`threads_keyword_search`). Threads counts every query that returns results against 2,200 per user and rolling 24 h (all apps together); answers are cached briefly. Sensitive keywords return an empty list.
   *
   * `GET /api/uploadposts/threads/search`
   * @param {SearchThreadsPostsOptions} options
   * @returns {Promise<Object>}
   */
  async searchThreadsPosts(options = {}) {
    return this._op('searchThreadsPosts', options);
  }

  /**
   * Recently searched Threads keywords.
   *
   * GET /me?fields=recently_searched_keywords (`threads_keyword_search`): `items` of {query, timestamp}.
   *
   * `GET /api/uploadposts/threads/search/recent`
   * @param {ListThreadsRecentSearchesOptions} options
   * @returns {Promise<Object>}
   */
  async listThreadsRecentSearches(options = {}) {
    return this._op('listThreadsRecentSearches', options);
  }

  /**
   * Look up a public Threads profile.
   *
   * GET /profile_lookup (`threads_profile_discovery`): username, name, profile_picture_url, biography, follower_count, is_verified and the likes/quotes/replies/reposts/views of the last 7 days. Only public profiles with at least 100 followers; 1,000 lookups per user and rolling 24 h.
   *
   * `GET /api/uploadposts/threads/profiles/{username}`
   * @param {LookupThreadsProfileOptions} options
   * @returns {Promise<Object>}
   */
  async lookupThreadsProfile(options = {}) {
    return this._op('lookupThreadsProfile', options);
  }

  /**
   * List a public Threads profile's posts.
   *
   * GET /profile_posts (`threads_profile_discovery`), same limits as the profile lookup.
   *
   * `GET /api/uploadposts/threads/profiles/{username}/posts`
   * @param {ListThreadsProfilePostsOptions} options
   * @returns {Promise<Object>}
   */
  async listThreadsProfilePosts(options = {}) {
    return this._op('listThreadsProfilePosts', options);
  }

  /**
   * List the account's Threads ghost posts.
   *
   * GET /{threads-user-id}/ghost_posts (`threads_basic`): ghost_post_status (ACTIVE / ARCHIVED) and ghost_post_expiration_timestamp. Create one with `threads_ghost_post=true` on /upload_text (text only; archived after 24 h).
   *
   * `GET /api/uploadposts/threads/ghost-posts`
   * @param {ListThreadsGhostPostsOptions} options
   * @returns {Promise<Object>}
   */
  async listThreadsGhostPosts(options = {}) {
    return this._op('listThreadsGhostPosts', options);
  }

  /**
   * Whether the Threads account can geo-gate posts.
   *
   * GET /me?fields=is_eligible_for_geo_gating (`threads_basic`). Only eligible accounts can send `threads_allowlisted_country_codes`.
   *
   * `GET /api/uploadposts/threads/geo-gating`
   * @param {GetThreadsGeoGatingEligibilityOptions} options
   * @returns {Promise<Object>}
   */
  async getThreadsGeoGatingEligibility(options = {}) {
    return this._op('getThreadsGeoGatingEligibility', options);
  }

  /**
   * List pending replies of a Threads post.
   *
   * GET /{threads-media-id}/pending_replies (`threads_read_replies`) of a post created with `threads_enable_reply_approvals=true`. Approve or ignore each with POST /uploadposts/comments/action (`approve` / `ignore`). Not cached.
   *
   * `GET /api/uploadposts/threads/pending-replies`
   * @param {ListThreadsPendingRepliesOptions} options
   * @returns {Promise<Object>}
   */
  async listThreadsPendingReplies(options = {}) {
    return this._op('listThreadsPendingReplies', options);
  }

  /**
   * Instagram stories live now.
   *
   * The account's stories of the last 24 hours (not live videos or reshared stories). Cached 2 minutes.
   *
   * `GET /api/uploadposts/instagram/stories`
   * @param {ListInstagramStoriesOptions} options
   * @returns {Promise<Object>}
   */
  async listInstagramStories(options = {}) {
    return this._op('listInstagramStories', options);
  }

  /**
   * Instagram posts where the account is tagged.
   *
   * Public media in which other accounts tagged this one. Cached 5 minutes.
   *
   * `GET /api/uploadposts/instagram/tagged`
   * @param {ListInstagramTaggedMediaOptions} options
   * @returns {Promise<Object>}
   */
  async listInstagramTaggedMedia(options = {}) {
    return this._op('listInstagramTaggedMedia', options);
  }

  // ---- User Management ----
  /**
   * Get a specific user profile.
   *
   * Retrieve information for a single user profile by username.
   *
   * `GET /api/uploadposts/users/{username}`
   * @param {GetUserProfileOptions} options
   * @returns {Promise<Object>}
   */
  async getUserProfile(options = {}) {
    return this._op('getUserProfile', options);
  }

  /**
   * Rename a user profile.
   *
   * Set the profile's display_name, the label shown in the dashboard. The username does not change: it stays the `user` value of every API call, so history, scheduled posts, analytics and existing integrations keep working. An empty string or null removes the display name. display_name is the only editable field; any other field returns 400 FIELD_NOT_EDITABLE.
   *
   * `PATCH /api/uploadposts/users/{username}`
   * @param {RenameUserProfileOptions} options
   * @returns {Promise<Object>}
   */
  async renameUserProfile(options = {}) {
    return this._op('renameUserProfile', options);
  }

  /**
   * Disconnect a social account from a profile.
   *
   * Unlink one social platform from a user profile. Other platforms connected to the same profile are not touched. The stored credentials are deleted only if no other profile of your account still uses that social account. Fires the `social_account_disconnected` webhook with `reason: "manual_disconnect"`. Disconnecting a platform that is already disconnected returns 200.
   *
   * `DELETE /api/uploadposts/users/social`
   * @param {DisconnectSocialAccountOptions} options
   * @returns {Promise<Object>}
   */
  async disconnectSocialAccount(options = {}) {
    return this._op('disconnectSocialAccount', options);
  }

  /**
   * Connect Discord with credentials.
   *
   * Discord channel incoming webhook (no OAuth). No OAuth and no browser redirect: Upload-Post validates the credentials, encrypts the secret and links the account to the profile. Also accepted with the profile JWT of the white-label connect page.
   *
   * `POST /api/uploadposts/users/discord/credentials`
   * @param {ConnectDiscordCredentialsOptions} options
   * @returns {Promise<Object>}
   */
  async connectDiscordCredentials(options = {}) {
    return this._op('connectDiscordCredentials', options);
  }

  /**
   * Connect Telegram with credentials.
   *
   * Telegram bot token + target chat. Upload-Post validates both (getMe, getChat) and stores the token encrypted. No OAuth and no browser redirect: Upload-Post validates the credentials, encrypts the secret and links the account to the profile. Also accepted with the profile JWT of the white-label connect page.
   *
   * `POST /api/uploadposts/users/telegram/credentials`
   * @param {ConnectTelegramCredentialsOptions} options
   * @returns {Promise<Object>}
   */
  async connectTelegramCredentials(options = {}) {
    return this._op('connectTelegramCredentials', options);
  }

  /**
   * Connect Slack with credentials.
   *
   * Slack channel Incoming Webhook URL (text only). No OAuth and no browser redirect: Upload-Post validates the credentials, encrypts the secret and links the account to the profile. Also accepted with the profile JWT of the white-label connect page.
   *
   * `POST /api/uploadposts/users/slack/credentials`
   * @param {ConnectSlackCredentialsOptions} options
   * @returns {Promise<Object>}
   */
  async connectSlackCredentials(options = {}) {
    return this._op('connectSlackCredentials', options);
  }

  /**
   * Connect Mastodon with credentials.
   *
   * Mastodon instance access token. No OAuth and no browser redirect: Upload-Post validates the credentials, encrypts the secret and links the account to the profile. Also accepted with the profile JWT of the white-label connect page.
   *
   * `POST /api/uploadposts/users/mastodon/credentials`
   * @param {ConnectMastodonCredentialsOptions} options
   * @returns {Promise<Object>}
   */
  async connectMastodonCredentials(options = {}) {
    return this._op('connectMastodonCredentials', options);
  }

  /**
   * Connect Nostr with credentials.
   *
   * Nostr private key (nsec or hex) and optional relays. No OAuth and no browser redirect: Upload-Post validates the credentials, encrypts the secret and links the account to the profile. Also accepted with the profile JWT of the white-label connect page.
   *
   * `POST /api/uploadposts/users/nostr/credentials`
   * @param {ConnectNostrCredentialsOptions} options
   * @returns {Promise<Object>}
   */
  async connectNostrCredentials(options = {}) {
    return this._op('connectNostrCredentials', options);
  }

  /**
   * Connect Lemmy with credentials.
   *
   * Lemmy instance, login and target community. No OAuth and no browser redirect: Upload-Post validates the credentials, encrypts the secret and links the account to the profile. Also accepted with the profile JWT of the white-label connect page.
   *
   * `POST /api/uploadposts/users/lemmy/credentials`
   * @param {ConnectLemmyCredentialsOptions} options
   * @returns {Promise<Object>}
   */
  async connectLemmyCredentials(options = {}) {
    return this._op('connectLemmyCredentials', options);
  }

  /**
   * Connect Dev.to with credentials.
   *
   * Dev.to API key. No OAuth and no browser redirect: Upload-Post validates the credentials, encrypts the secret and links the account to the profile. Also accepted with the profile JWT of the white-label connect page.
   *
   * `POST /api/uploadposts/users/devto/credentials`
   * @param {ConnectDevtoCredentialsOptions} options
   * @returns {Promise<Object>}
   */
  async connectDevtoCredentials(options = {}) {
    return this._op('connectDevtoCredentials', options);
  }

  /**
   * Connect Hashnode with credentials.
   *
   * Hashnode Personal Access Token and publication id. No OAuth and no browser redirect: Upload-Post validates the credentials, encrypts the secret and links the account to the profile. Also accepted with the profile JWT of the white-label connect page.
   *
   * `POST /api/uploadposts/users/hashnode/credentials`
   * @param {ConnectHashnodeCredentialsOptions} options
   * @returns {Promise<Object>}
   */
  async connectHashnodeCredentials(options = {}) {
    return this._op('connectHashnodeCredentials', options);
  }

  /**
   * Connect WordPress with credentials.
   *
   * Self-hosted WordPress site, username and Application Password. No OAuth and no browser redirect: Upload-Post validates the credentials, encrypts the secret and links the account to the profile. Also accepted with the profile JWT of the white-label connect page.
   *
   * `POST /api/uploadposts/users/wordpress/credentials`
   * @param {ConnectWordpressCredentialsOptions} options
   * @returns {Promise<Object>}
   */
  async connectWordpressCredentials(options = {}) {
    return this._op('connectWordpressCredentials', options);
  }

  /**
   * Connect Whop with credentials.
   *
   * Whop API key (forum:post:create) and experience id. No OAuth and no browser redirect: Upload-Post validates the credentials, encrypts the secret and links the account to the profile. Also accepted with the profile JWT of the white-label connect page.
   *
   * `POST /api/uploadposts/users/whop/credentials`
   * @param {ConnectWhopCredentialsOptions} options
   * @returns {Promise<Object>}
   */
  async connectWhopCredentials(options = {}) {
    return this._op('connectWhopCredentials', options);
  }

  /**
   * Connect Listmonk with credentials.
   *
   * Listmonk instance, login and list id (each post sends a campaign). No OAuth and no browser redirect: Upload-Post validates the credentials, encrypts the secret and links the account to the profile. Also accepted with the profile JWT of the white-label connect page.
   *
   * `POST /api/uploadposts/users/listmonk/credentials`
   * @param {ConnectListmonkCredentialsOptions} options
   * @returns {Promise<Object>}
   */
  async connectListmonkCredentials(options = {}) {
    return this._op('connectListmonkCredentials', options);
  }

  /**
   * List the Facebook Pages a profile can publish to.
   *
   * Every Facebook Page of the profile's connected account and the one selected for publishing.
   *
   * `GET /api/uploadposts/users/facebook-page`
   * @param {ListFacebookPageChoicesOptions} options
   * @returns {Promise<Object>}
   */
  async listFacebookPageChoices(options = {}) {
    return this._op('listFacebookPageChoices', options);
  }

  /**
   * Select the Facebook Page used when publishing.
   *
   * `POST /api/uploadposts/users/facebook-page`
   * @param {SetFacebookPageOptions} options
   * @returns {Promise<Object>}
   */
  async setFacebookPage(options = {}) {
    return this._op('setFacebookPage', options);
  }

  /**
   * Clear the selected Facebook Page.
   *
   * Back to the default (the first one of the account).
   *
   * `DELETE /api/uploadposts/users/facebook-page`
   * @param {ClearFacebookPageOptions} options
   * @returns {Promise<Object>}
   */
  async clearFacebookPage(options = {}) {
    return this._op('clearFacebookPage', options);
  }

  /**
   * List the LinkedIn Pages a profile can publish to.
   *
   * Every LinkedIn Page of the profile's connected account and the one selected for publishing.
   *
   * `GET /api/uploadposts/users/linkedin-page`
   * @param {ListLinkedinPageChoicesOptions} options
   * @returns {Promise<Object>}
   */
  async listLinkedinPageChoices(options = {}) {
    return this._op('listLinkedinPageChoices', options);
  }

  /**
   * Select the LinkedIn Page used when publishing.
   *
   * `POST /api/uploadposts/users/linkedin-page`
   * @param {SetLinkedinPageOptions} options
   * @returns {Promise<Object>}
   */
  async setLinkedinPage(options = {}) {
    return this._op('setLinkedinPage', options);
  }

  /**
   * Clear the selected LinkedIn Page.
   *
   * Back to the default (the first one of the account).
   *
   * `DELETE /api/uploadposts/users/linkedin-page`
   * @param {ClearLinkedinPageOptions} options
   * @returns {Promise<Object>}
   */
  async clearLinkedinPage(options = {}) {
    return this._op('clearLinkedinPage', options);
  }

  /**
   * Connect Bluesky with an app password.
   *
   * Logs in to Bluesky with the handle and an app password, stores the password encrypted and links the account to the profile. Also accepted with the profile JWT of the connect page.
   *
   * `POST /api/uploadposts/users/bluesky/credentials`
   * @param {ConnectBlueskyCredentialsOptions} options
   * @returns {Promise<Object>}
   */
  async connectBlueskyCredentials(options = {}) {
    return this._op('connectBlueskyCredentials', options);
  }

  // ---- Authentication ----
  /**
   * Get current user.
   *
   * Verify the validity of your API key and retrieve basic account information including email and subscription plan.
   *
   * `GET /api/uploadposts/me`
   * @param {GetCurrentUserOptions} [options]
   * @returns {Promise<Object>}
   */
  async getCurrentUser(options = {}) {
    return this._op('getCurrentUser', options);
  }

  /**
   * Connect API: start connecting a social account.
   *
   * Build your own connect page: returns the platform's authorize_url for a profile. Send the user there; Upload-Post finishes the OAuth and sends them back to redirect_url. Authenticate with the API key (then `profile` is required) or with the profile JWT of POST /uploadposts/users/generate-jwt (profile taken from the token). The state is single-use: a retry needs a new start.
   *
   * `POST /api/uploadposts/oauth/{platform}/start`
   * @param {StartOauthConnectionOptions} options
   * @returns {Promise<Object>}
   */
  async startOauthConnection(options = {}) {
    return this._op('startOauthConnection', options);
  }

  // ---- FFmpeg Editor ----
  /**
   * Create FFmpeg job.
   *
   * Submit a media processing job using an FFmpeg command template. Supports single or multiple input files via multipart upload or JSON with URLs. Jobs are asynchronous — poll the status endpoint until finished.
   *
   * `POST /api/uploadposts/ffmpeg/jobs/upload`
   * @param {CreateFfmpegJobOptions} options
   * @returns {Promise<Object>}
   */
  async createFfmpegJob(options = {}) {
    return this._op('createFfmpegJob', options);
  }

  /**
   * Get FFmpeg job status.
   *
   * Poll the status of an FFmpeg processing job. Statuses: PENDING, PROCESSING, FINISHED, ERROR.
   *
   * `GET /api/uploadposts/ffmpeg/jobs/{job_id}`
   * @param {GetFfmpegJobStatusOptions} options
   * @returns {Promise<Object>}
   */
  async getFfmpegJobStatus(options = {}) {
    return this._op('getFfmpegJobStatus', options);
  }

  /**
   * Download FFmpeg result.
   *
   * Download the processed file when job status is FINISHED. Returns binary media with appropriate Content-Type and Content-Disposition headers.
   *
   * `GET /api/uploadposts/ffmpeg/jobs/{job_id}/download`
   * @param {DownloadFfmpegResultOptions} options
   * @returns {Promise<Buffer>} The file
   */
  async downloadFfmpegResult(options = {}) {
    return this._op('downloadFfmpegResult', options);
  }

  /**
   * Get FFmpeg consumption.
   *
   * Check your current FFmpeg usage, remaining quota, and processing history for the current month.
   *
   * `GET /api/uploadposts/ffmpeg/consumption`
   * @param {GetFfmpegConsumptionOptions} [options]
   * @returns {Promise<Object>}
   */
  async getFfmpegConsumption(options = {}) {
    return this._op('getFfmpegConsumption', options);
  }

  // ---- Webhooks ----
  /**
   * List webhook subscriptions.
   *
   * **Not generally available yet.** While webhook subscriptions are switched off for your account every route of this group answers `503` with `reason: webhook_subscriptions_disabled`.
   *
   * Newest first, active and disabled. An n8n trigger checks whether its subscription exists with `?url=<its url>&status=active`.
   *
   * `GET /api/uploadposts/webhooks/subscriptions`
   * @param {ListWebhookSubscriptionsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listWebhookSubscriptions(options = {}) {
    return this._op('listWebhookSubscriptions', options);
  }

  /**
   * Create a webhook subscription.
   *
   * **Not generally available yet.** While webhook subscriptions are switched off for your account every route of this group answers `503` with `reason: webhook_subscriptions_disabled`.
   *
   * Adds a destination that receives the listed events, besides the account webhook. Idempotent: the same url + events + profile_username returns the existing subscription (200, `created: false`) and reactivates it if it was disabled (`reactivated: true`); `name` and `source` are updated when sent. At most 10 active subscriptions per account. Team members (X-Act-As-User) cannot create them.
   *
   * `POST /api/uploadposts/webhooks/subscriptions`
   * @param {CreateWebhookSubscriptionOptions} options
   * @returns {Promise<Object>}
   */
  async createWebhookSubscription(options = {}) {
    return this._op('createWebhookSubscription', options);
  }

  /**
   * Get a webhook subscription.
   *
   * **Not generally available yet.** While webhook subscriptions are switched off for your account every route of this group answers `503` with `reason: webhook_subscriptions_disabled`.
   *
   * `GET /api/uploadposts/webhooks/subscriptions/{subscription_id}`
   * @param {GetWebhookSubscriptionOptions} options
   * @returns {Promise<Object>}
   */
  async getWebhookSubscription(options = {}) {
    return this._op('getWebhookSubscription', options);
  }

  /**
   * Delete a webhook subscription.
   *
   * **Not generally available yet.** While webhook subscriptions are switched off for your account every route of this group answers `503` with `reason: webhook_subscriptions_disabled`.
   *
   * Stops sending to it right away. A second DELETE answers 404 (an integration can treat 404 as already deleted).
   *
   * `DELETE /api/uploadposts/webhooks/subscriptions/{subscription_id}`
   * @param {DeleteWebhookSubscriptionOptions} options
   * @returns {Promise<Object>}
   */
  async deleteWebhookSubscription(options = {}) {
    return this._op('deleteWebhookSubscription', options);
  }

  /**
   * Send a test event to a subscription.
   *
   * **Not generally available yet.** While webhook subscriptions are switched off for your account every route of this group answers `503` with `reason: webhook_subscriptions_disabled`.
   *
   * Sends one signed sample now, with the keys of the real event and `test: true`. Logged as a test delivery: never retried and never counted towards disabling the subscription. `ok` tells whether the destination answered 2xx. For the post approval events the sample has the shape of the real event ({event, user_email, profile_username, approval: {...}, created_at}).
   *
   * `POST /api/uploadposts/webhooks/subscriptions/{subscription_id}/test`
   * @param {TestWebhookSubscriptionOptions} options
   * @returns {Promise<Object>}
   */
  async testWebhookSubscription(options = {}) {
    return this._op('testWebhookSubscription', options);
  }

  // ---- Instagram Interactions ----
  /**
   * Delete a comment (POST alias).
   *
   * POST alias of DELETE /uploadposts/comments/delete, for clients that cannot send a body with DELETE. Same body and behavior.
   *
   * `POST /api/uploadposts/comments/delete`
   * @param {DeleteCommentPostOptions} options
   * @returns {Promise<Object>}
   */
  async deleteCommentPost(options = {}) {
    return this._op('deleteCommentPost', options);
  }

  /**
   * Delete the Bluesky chat account.
   *
   * **Not generally available yet.** Answers `403` `bluesky_chat_delete_disabled`.
   *
   * Deletes every conversation and message of the account's Bluesky chat account (not the Bluesky account). Needs confirm: true and confirm_handle; not enabled yet (403 bluesky_chat_delete_disabled). Account owner only; every attempt is recorded.
   *
   * `POST /api/uploadposts/dms/bluesky/account/delete`
   * @param {DeleteBlueskyChatAccountOptions} options
   * @returns {Promise<Object>}
   */
  async deleteBlueskyChatAccount(options = {}) {
    return this._op('deleteBlueskyChatAccount', options);
  }

  /**
   * Bluesky groups shared with someone.
   *
   * **Not generally available yet.** Group chats answer `403` `bluesky_dm_experimental_disabled` until they are turned on.
   *
   * Experimental on Bluesky: answers carry experimental: true; 403 bluesky_dm_experimental_disabled while not enabled.
   *
   * `GET /api/uploadposts/dms/bluesky/groups`
   * @param {ListBlueskyMutualGroupsOptions} options
   * @returns {Promise<Object>}
   */
  async listBlueskyMutualGroups(options = {}) {
    return this._op('listBlueskyMutualGroups', options);
  }

  /**
   * Create a Bluesky group chat.
   *
   * **Not generally available yet.** Group chats answer `403` `bluesky_dm_experimental_disabled` until they are turned on.
   *
   * Members get a request to accept. Every invited member counts as one DM (all or nothing); at most 10 members by handle per request. Idempotent for 10 minutes per idempotency_key (or name + members). Experimental on Bluesky: answers carry experimental: true; 403 bluesky_dm_experimental_disabled while not enabled.
   *
   * `POST /api/uploadposts/dms/bluesky/groups`
   * @param {CreateBlueskyGroupOptions} options
   * @returns {Promise<Object>}
   */
  async createBlueskyGroup(options = {}) {
    return this._op('createBlueskyGroup', options);
  }

  /**
   * Rename, lock or unlock a Bluesky group.
   *
   * **Not generally available yet.** Group chats answer `403` `bluesky_dm_experimental_disabled` until they are turned on.
   *
   * Owner only. Experimental on Bluesky: answers carry experimental: true; 403 bluesky_dm_experimental_disabled while not enabled.
   *
   * `PATCH /api/uploadposts/dms/bluesky/groups/{conversation_id}`
   * @param {EditBlueskyGroupOptions} options
   * @returns {Promise<Object>}
   */
  async editBlueskyGroup(options = {}) {
    return this._op('editBlueskyGroup', options);
  }

  /**
   * Bluesky group members.
   *
   * **Not generally available yet.** Group chats answer `403` `bluesky_dm_experimental_disabled` until they are turned on.
   *
   * Experimental on Bluesky: answers carry experimental: true; 403 bluesky_dm_experimental_disabled while not enabled.
   *
   * `GET /api/uploadposts/dms/bluesky/groups/{conversation_id}/members`
   * @param {ListBlueskyGroupMembersOptions} options
   * @returns {Promise<Object>}
   */
  async listBlueskyGroupMembers(options = {}) {
    return this._op('listBlueskyGroupMembers', options);
  }

  /**
   * Add members to a Bluesky group.
   *
   * **Not generally available yet.** Group chats answer `403` `bluesky_dm_experimental_disabled` until they are turned on.
   *
   * Owner only. One DM of quota per added member. Experimental on Bluesky: answers carry experimental: true; 403 bluesky_dm_experimental_disabled while not enabled.
   *
   * `POST /api/uploadposts/dms/bluesky/groups/{conversation_id}/members`
   * @param {AddBlueskyGroupMembersOptions} options
   * @returns {Promise<Object>}
   */
  async addBlueskyGroupMembers(options = {}) {
    return this._op('addBlueskyGroupMembers', options);
  }

  /**
   * Remove members from a Bluesky group.
   *
   * **Not generally available yet.** Group chats answer `403` `bluesky_dm_experimental_disabled` until they are turned on.
   *
   * Owner only. Experimental on Bluesky: answers carry experimental: true; 403 bluesky_dm_experimental_disabled while not enabled.
   *
   * `DELETE /api/uploadposts/dms/bluesky/groups/{conversation_id}/members`
   * @param {RemoveBlueskyGroupMembersOptions} options
   * @returns {Promise<Object>}
   */
  async removeBlueskyGroupMembers(options = {}) {
    return this._op('removeBlueskyGroupMembers', options);
  }

  /**
   * Manage a Bluesky group join link.
   *
   * **Not generally available yet.** Group chats answer `403` `bluesky_dm_experimental_disabled` until they are turned on.
   *
   * action: create, edit, enable or disable. Experimental on Bluesky: answers carry experimental: true; 403 bluesky_dm_experimental_disabled while not enabled.
   *
   * `POST /api/uploadposts/dms/bluesky/groups/{conversation_id}/join-link`
   * @param {ManageBlueskyJoinLinkOptions} options
   * @returns {Promise<Object>}
   */
  async manageBlueskyJoinLink(options = {}) {
    return this._op('manageBlueskyJoinLink', options);
  }

  /**
   * Pending requests to join a Bluesky group.
   *
   * **Not generally available yet.** Group chats answer `403` `bluesky_dm_experimental_disabled` until they are turned on.
   *
   * Owner only. Experimental on Bluesky: answers carry experimental: true; 403 bluesky_dm_experimental_disabled while not enabled.
   *
   * `GET /api/uploadposts/dms/bluesky/groups/{conversation_id}/join-requests`
   * @param {ListBlueskyJoinRequestsOptions} options
   * @returns {Promise<Object>}
   */
  async listBlueskyJoinRequests(options = {}) {
    return this._op('listBlueskyJoinRequests', options);
  }

  /**
   * Answer or withdraw a Bluesky join request.
   *
   * **Not generally available yet.** Group chats answer `403` `bluesky_dm_experimental_disabled` until they are turned on.
   *
   * action: approve / reject (with member), mark_read, or withdraw (your own request). Experimental on Bluesky: answers carry experimental: true; 403 bluesky_dm_experimental_disabled while not enabled.
   *
   * `POST /api/uploadposts/dms/bluesky/groups/{conversation_id}/join-requests`
   * @param {AnswerBlueskyJoinRequestOptions} options
   * @returns {Promise<Object>}
   */
  async answerBlueskyJoinRequest(options = {}) {
    return this._op('answerBlueskyJoinRequest', options);
  }

  /**
   * Preview Bluesky join links.
   *
   * **Not generally available yet.** Group chats answer `403` `bluesky_dm_experimental_disabled` until they are turned on.
   *
   * Up to 50 codes; status active, disabled or invalid. Experimental on Bluesky: answers carry experimental: true; 403 bluesky_dm_experimental_disabled while not enabled.
   *
   * `GET /api/uploadposts/dms/bluesky/join-links`
   * @param {PreviewBlueskyJoinLinksOptions} options
   * @returns {Promise<Object>}
   */
  async previewBlueskyJoinLinks(options = {}) {
    return this._op('previewBlueskyJoinLinks', options);
  }

  /**
   * Ask to join a Bluesky group.
   *
   * **Not generally available yet.** Group chats answer `403` `bluesky_dm_experimental_disabled` until they are turned on.
   *
   * status is joined or pending. Experimental on Bluesky: answers carry experimental: true; 403 bluesky_dm_experimental_disabled while not enabled.
   *
   * `POST /api/uploadposts/dms/bluesky/join-links`
   * @param {JoinBlueskyGroupOptions} options
   * @returns {Promise<Object>}
   */
  async joinBlueskyGroup(options = {}) {
    return this._op('joinBlueskyGroup', options);
  }

  /**
   * Download a DM attachment.
   *
   * Returns the file of an attachment received in a DM (the media_id in dm_received). Telegram: bots download up to 20 MB.
   *
   * `GET /api/uploadposts/dms/media`
   * @param {DownloadDmMediaOptions} options
   * @returns {Promise<Buffer>} The file
   */
  async downloadDmMedia(options = {}) {
    return this._op('downloadDmMedia', options);
  }

  /**
   * Edit a WhatsApp template.
   *
   * Changes category, components (they replace all of them) or message_send_ttl_seconds (UTILITY 30-43200, AUTHENTICATION 30-900, -1 = 30 days) of an APPROVED, REJECTED or PAUSED template. Meta allows 10 edits per 30 days and 1 per 24 hours for approved ones.
   *
   * `PATCH /api/uploadposts/dms/templates`
   * @param {EditWhatsappTemplateOptions} options
   * @returns {Promise<Object>}
   */
  async editWhatsappTemplate(options = {}) {
    return this._op('editWhatsappTemplate', options);
  }

  /**
   * List blocked WhatsApp users.
   *
   * Users blocked on the number (wa_id or user_id), paged with after/before.
   *
   * `GET /api/uploadposts/dms/whatsapp/blocked`
   * @param {ListWhatsappBlockedUsersOptions} options
   * @returns {Promise<Object>}
   */
  async listWhatsappBlockedUsers(options = {}) {
    return this._op('listWhatsappBlockedUsers', options);
  }

  /**
   * Block WhatsApp users.
   *
   * Blocks up to 1,000 users that messaged the number in the last 24 hours. A blocked user cannot write to the number and the number cannot write to them. Per-user failures come in failed[].
   *
   * `POST /api/uploadposts/dms/whatsapp/blocked`
   * @param {BlockWhatsappUsersOptions} options
   * @returns {Promise<Object>}
   */
  async blockWhatsappUsers(options = {}) {
    return this._op('blockWhatsappUsers', options);
  }

  /**
   * Unblock WhatsApp users.
   *
   * Unblocks up to 1,000 users.
   *
   * `DELETE /api/uploadposts/dms/whatsapp/blocked`
   * @param {UnblockWhatsappUsersOptions} options
   * @returns {Promise<Object>}
   */
  async unblockWhatsappUsers(options = {}) {
    return this._op('unblockWhatsappUsers', options);
  }

  /**
   * WhatsApp commands and ice breakers.
   *
   * The /commands and ice breakers (prompts) shown to users when they open the chat.
   *
   * `GET /api/uploadposts/dms/whatsapp/automation`
   * @param {GetWhatsappAutomationOptions} options
   * @returns {Promise<Object>}
   */
  async getWhatsappAutomation(options = {}) {
    return this._op('getWhatsappAutomation', options);
  }

  /**
   * Set WhatsApp commands and ice breakers.
   *
   * Replaces the commands (up to 30, name up to 32 characters, hint up to 256) and/or ice breakers (up to 4). An empty list clears them. A command arrives as a normal text message.
   *
   * `POST /api/uploadposts/dms/whatsapp/automation`
   * @param {SetWhatsappAutomationOptions} options
   * @returns {Promise<Object>}
   */
  async setWhatsappAutomation(options = {}) {
    return this._op('setWhatsappAutomation', options);
  }

  /**
   * WhatsApp number status.
   *
   * Quality rating, throughput, display name and its review status (name_status, new_display_name, new_name_status), messaging limit, verification status.
   *
   * `GET /api/uploadposts/dms/whatsapp/number`
   * @param {GetWhatsappNumberOptions} options
   * @returns {Promise<Object>}
   */
  async getWhatsappNumber(options = {}) {
    return this._op('getWhatsappNumber', options);
  }

  /**
   * Change WhatsApp display name or PIN.
   *
   * action=request_display_name (display_name; Meta reviews it), apply_display_name (once approved: registers the number again with its PIN) or change_pin (pin, 6 digits, confirm=true; two-step verification cannot be turned off by API).
   *
   * `POST /api/uploadposts/dms/whatsapp/number`
   * @param {UpdateWhatsappNumberOptions} options
   * @returns {Promise<Object>}
   */
  async updateWhatsappNumber(options = {}) {
    return this._op('updateWhatsappNumber', options);
  }

  /**
   * WhatsApp analytics.
   *
   * type=messaging (sent/delivered per period, granularity HALF_HOUR|DAY|MONTH), pricing (volume and cost per category, granularity HALF_HOUR|DAILY|MONTHLY, dimensions, metric_types COST|VOLUME) or templates (template_ids up to 10, daily, last 90 days; needs template insights enabled). Read live from Meta for the profile's WhatsApp Business Account.
   *
   * `GET /api/uploadposts/dms/whatsapp/analytics`
   * @param {GetWhatsappAnalyticsOptions} options
   * @returns {Promise<Object>}
   */
  async getWhatsappAnalytics(options = {}) {
    return this._op('getWhatsappAnalytics', options);
  }

  /**
   * Enable WhatsApp template analytics.
   *
   * action=enable_template_insights with confirm=true. Meta does not let it be turned off again.
   *
   * `POST /api/uploadposts/dms/whatsapp/analytics`
   * @param {EnableWhatsappTemplateInsightsOptions} options
   * @returns {Promise<Object>}
   */
  async enableWhatsappTemplateInsights(options = {}) {
    return this._op('enableWhatsappTemplateInsights', options);
  }

  /**
   * WhatsApp template library.
   *
   * Meta's pre-written utility templates. Create one with POST /uploadposts/dms/templates and library_template_name.
   *
   * `GET /api/uploadposts/dms/whatsapp/templates/library`
   * @param {ListWhatsappTemplateLibraryOptions} options
   * @returns {Promise<Object>}
   */
  async listWhatsappTemplateLibrary(options = {}) {
    return this._op('listWhatsappTemplateLibrary', options);
  }

  /**
   * Read the Instagram ice breakers and persistent menu.
   *
   * Ice breakers and the persistent menu of the Instagram inbox (Meta's `messenger_profile` on graph.instagram.com, permission instagram_business_manage_messages). Instagram Login connections only. Read straight from Instagram (no cache).
   *
   * `GET /api/uploadposts/dms/instagram/profile`
   * @param {GetInstagramMessagingProfileOptions} options
   * @returns {Promise<Object>}
   */
  async getInstagramMessagingProfile(options = {}) {
    return this._op('getInstagramMessagingProfile', options);
  }

  /**
   * Set the Instagram ice breakers and/or persistent menu.
   *
   * Ice breakers and the persistent menu of the Instagram inbox (Meta's `messenger_profile` on graph.instagram.com, permission instagram_business_manage_messages). Instagram Login connections only. Each field sent replaces what Instagram had for it; validated before calling Instagram.
   *
   * `POST /api/uploadposts/dms/instagram/profile`
   * @param {SetInstagramMessagingProfileOptions} options
   * @returns {Promise<Object>}
   */
  async setInstagramMessagingProfile(options = {}) {
    return this._op('setInstagramMessagingProfile', options);
  }

  /**
   * Remove the Instagram ice breakers and/or persistent menu.
   *
   * Ice breakers and the persistent menu of the Instagram inbox (Meta's `messenger_profile` on graph.instagram.com, permission instagram_business_manage_messages). Instagram Login connections only. Needs `confirm: true`.
   *
   * `DELETE /api/uploadposts/dms/instagram/profile`
   * @param {DeleteInstagramMessagingProfileOptions} options
   * @returns {Promise<Object>}
   */
  async deleteInstagramMessagingProfile(options = {}) {
    return this._op('deleteInstagramMessagingProfile', options);
  }

  // ---- Bluesky ----
  /**
   * Follow, block or mute (one target per call).
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * follow/unfollow (daily limit), block/unblock, mute/unmute (only_reposts, only_quoteposts), mute_list/unmute_list, block_list/unblock_list (moderation lists), mute_thread/unmute_thread.
   *
   * `POST /api/uploadposts/bluesky/graph`
   * @param {BlueskyGraphActionOptions} options
   * @returns {Promise<Object>}
   */
  async blueskyGraphAction(options = {}) {
    return this._op('blueskyGraphAction', options);
  }

  /**
   * The account's lists.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * getLists for the account.
   *
   * `GET /api/uploadposts/bluesky/lists`
   * @param {ListBlueskyListsOptions} options
   * @returns {Promise<Object>}
   */
  async listBlueskyLists(options = {}) {
    return this._op('listBlueskyLists', options);
  }

  /**
   * Create a list.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * Curated, moderation or reference list.
   *
   * `POST /api/uploadposts/bluesky/lists`
   * @param {CreateBlueskyListOptions} options
   * @returns {Promise<Object>}
   */
  async createBlueskyList(options = {}) {
    return this._op('createBlueskyList', options);
  }

  /**
   * A list and its members.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * getList.
   *
   * `GET /api/uploadposts/bluesky/lists/{list_id}`
   * @param {GetBlueskyListOptions} options
   * @returns {Promise<Object>}
   */
  async getBlueskyList(options = {}) {
    return this._op('getBlueskyList', options);
  }

  /**
   * Update a list.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * Merges the fields sent.
   *
   * `PATCH /api/uploadposts/bluesky/lists/{list_id}`
   * @param {UpdateBlueskyListOptions} options
   * @returns {Promise<Object>}
   */
  async updateBlueskyList(options = {}) {
    return this._op('updateBlueskyList', options);
  }

  /**
   * Delete a list and its members.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * Needs confirm=true.
   *
   * `DELETE /api/uploadposts/bluesky/lists/{list_id}`
   * @param {DeleteBlueskyListOptions} options
   * @returns {Promise<Object>}
   */
  async deleteBlueskyList(options = {}) {
    return this._op('deleteBlueskyList', options);
  }

  /**
   * List members.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * getList items.
   *
   * `GET /api/uploadposts/bluesky/lists/{list_id}/members`
   * @param {ListBlueskyListMembersOptions} options
   * @returns {Promise<Object>}
   */
  async listBlueskyListMembers(options = {}) {
    return this._op('listBlueskyListMembers', options);
  }

  /**
   * Add a member.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * One account per call.
   *
   * `POST /api/uploadposts/bluesky/lists/{list_id}/members`
   * @param {AddBlueskyListMemberOptions} options
   * @returns {Promise<Object>}
   */
  async addBlueskyListMember(options = {}) {
    return this._op('addBlueskyListMember', options);
  }

  /**
   * Remove a member.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * One account per call.
   *
   * `DELETE /api/uploadposts/bluesky/lists/{list_id}/members`
   * @param {RemoveBlueskyListMemberOptions} options
   * @returns {Promise<Object>}
   */
  async removeBlueskyListMember(options = {}) {
    return this._op('removeBlueskyListMember', options);
  }

  /**
   * Ask not to appear in a reference list.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * referencelistoptout.
   *
   * `POST /api/uploadposts/bluesky/lists/opt-out`
   * @param {OptOutBlueskyListOptions} options
   * @returns {Promise<Object>}
   */
  async optOutBlueskyList(options = {}) {
    return this._op('optOutBlueskyList', options);
  }

  /**
   * Withdraw the opt-out.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * `DELETE /api/uploadposts/bluesky/lists/opt-out`
   * @param {RemoveOptOutBlueskyListOptions} options
   * @returns {Promise<Object>}
   */
  async removeOptOutBlueskyList(options = {}) {
    return this._op('removeOptOutBlueskyList', options);
  }

  /**
   * The account's starter packs.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * `GET /api/uploadposts/bluesky/starter-packs`
   * @param {ListBlueskyStarterPacksOptions} options
   * @returns {Promise<Object>}
   */
  async listBlueskyStarterPacks(options = {}) {
    return this._op('listBlueskyStarterPacks', options);
  }

  /**
   * Create a starter pack.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * `POST /api/uploadposts/bluesky/starter-packs`
   * @param {CreateBlueskyStarterPackOptions} options
   * @returns {Promise<Object>}
   */
  async createBlueskyStarterPack(options = {}) {
    return this._op('createBlueskyStarterPack', options);
  }

  /**
   * A starter pack.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * `GET /api/uploadposts/bluesky/starter-packs/{pack_id}`
   * @param {GetBlueskyStarterPackOptions} options
   * @returns {Promise<Object>}
   */
  async getBlueskyStarterPack(options = {}) {
    return this._op('getBlueskyStarterPack', options);
  }

  /**
   * Update a starter pack.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * name, description, feeds.
   *
   * `PATCH /api/uploadposts/bluesky/starter-packs/{pack_id}`
   * @param {UpdateBlueskyStarterPackOptions} options
   * @returns {Promise<Object>}
   */
  async updateBlueskyStarterPack(options = {}) {
    return this._op('updateBlueskyStarterPack', options);
  }

  /**
   * Delete a starter pack.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * Needs confirm=true; delete_list=true also deletes its list.
   *
   * `DELETE /api/uploadposts/bluesky/starter-packs/{pack_id}`
   * @param {DeleteBlueskyStarterPackOptions} options
   * @returns {Promise<Object>}
   */
  async deleteBlueskyStarterPack(options = {}) {
    return this._op('deleteBlueskyStarterPack', options);
  }

  /**
   * Feeds declared by the account.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * `GET /api/uploadposts/bluesky/feeds`
   * @param {ListBlueskyFeedsOptions} options
   * @returns {Promise<Object>}
   */
  async listBlueskyFeeds(options = {}) {
    return this._op('listBlueskyFeeds', options);
  }

  /**
   * Declare a custom feed.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * Points to a feed generator service run by someone else.
   *
   * `POST /api/uploadposts/bluesky/feeds`
   * @param {CreateBlueskyFeedOptions} options
   * @returns {Promise<Object>}
   */
  async createBlueskyFeed(options = {}) {
    return this._op('createBlueskyFeed', options);
  }

  /**
   * Update a feed declaration.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * `PATCH /api/uploadposts/bluesky/feeds/{rkey}`
   * @param {UpdateBlueskyFeedOptions} options
   * @returns {Promise<Object>}
   */
  async updateBlueskyFeed(options = {}) {
    return this._op('updateBlueskyFeed', options);
  }

  /**
   * Delete a feed declaration.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * Needs confirm=true.
   *
   * `DELETE /api/uploadposts/bluesky/feeds/{rkey}`
   * @param {DeleteBlueskyFeedOptions} options
   * @returns {Promise<Object>}
   */
  async deleteBlueskyFeed(options = {}) {
    return this._op('deleteBlueskyFeed', options);
  }

  /**
   * Report a post or account to Bluesky moderation.
   *
   * **Not generally available yet.** Answers `503` `bluesky_feature_disabled` until it is turned on.
   *
   * Needs confirm=true. Up to 20 reports per account per UTC day.
   *
   * `POST /api/uploadposts/bluesky/report`
   * @param {ReportOnBlueskyOptions} options
   * @returns {Promise<Object>}
   */
  async reportOnBluesky(options = {}) {
    return this._op('reportOnBluesky', options);
  }

  // ---- Teams and Approvals ----
  /**
   * List posts awaiting approval.
   *
   * **Not generally available yet.** While post approvals are switched off every route of this group answers `503` with `error_code: post_approvals_disabled`.
   *
   * Open items by default (pending_approval and draft). Editors and Contributors only see their own; members limited to some profiles only see those. Page with `before` = the previous `next_before`.
   *
   * `GET /api/uploadposts/approvals`
   * @param {ListPostApprovalsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listPostApprovals(options = {}) {
    return this._op('listPostApprovals', options);
  }

  /**
   * Get a post awaiting approval.
   *
   * **Not generally available yet.** While post approvals are switched off every route of this group answers `503` with `error_code: post_approvals_disabled`.
   *
   * The author or a reviewer (owner or Admin). Adds fields, preview_url, thumbnail_url and destinations_effective.
   *
   * `GET /api/uploadposts/approvals/{approval_id}`
   * @param {GetPostApprovalOptions} options
   * @returns {Promise<Object>}
   */
  async getPostApproval(options = {}) {
    return this._op('getPostApproval', options);
  }

  /**
   * Edit a post awaiting approval.
   *
   * **Not generally available yet.** While post approvals are switched off every route of this group answers `503` with `error_code: post_approvals_disabled`.
   *
   * The author or a reviewer, while it is open. Same body and validations as `PATCH /uploadposts/schedule/{job_id}`. Every edit raises `version` by one.
   *
   * `PATCH /api/uploadposts/approvals/{approval_id}`
   * @param {EditPostApprovalOptions} options
   * @returns {Promise<Object>}
   */
  async editPostApproval(options = {}) {
    return this._op('editPostApproval', options);
  }

  /**
   * Withdraw or discard a post awaiting approval.
   *
   * **Not generally available yet.** While post approvals are switched off every route of this group answers `503` with `error_code: post_approvals_disabled`.
   *
   * The author withdraws it or a reviewer discards it: status withdrawn; its media is deleted.
   *
   * `DELETE /api/uploadposts/approvals/{approval_id}`
   * @param {WithdrawPostApprovalOptions} options
   * @returns {Promise<Object>}
   */
  async withdrawPostApproval(options = {}) {
    return this._op('withdrawPostApproval', options);
  }

  /**
   * Approve a post.
   *
   * **Not generally available yet.** While post approvals are switched off every route of this group answers `503` with `error_code: post_approvals_disabled`.
   *
   * Reviewer only (owner or Admin). `version` is required: the `item.version` you reviewed. Date used: the one in the body; else now (immediate posts or `publish_now`); else the next free queue slot (posts sent with add_to_queue); else the post's own date if it is more than 60 s away. Monthly credits are reserved now; if creating the job fails the item reopens and the credits come back (500 approval_failed).
   *
   * `POST /api/uploadposts/approvals/{approval_id}/approve`
   * @param {ApprovePostApprovalOptions} options
   * @returns {Promise<Object>}
   */
  async approvePostApproval(options = {}) {
    return this._op('approvePostApproval', options);
  }

  /**
   * Reject a post.
   *
   * **Not generally available yet.** While post approvals are switched off every route of this group answers `503` with `error_code: post_approvals_disabled`.
   *
   * Reviewer only. `comment` is required (max 2000 characters) and is shown to the author.
   *
   * `POST /api/uploadposts/approvals/{approval_id}/reject`
   * @param {RejectPostApprovalOptions} options
   * @returns {Promise<Object>}
   */
  async rejectPostApproval(options = {}) {
    return this._op('rejectPostApproval', options);
  }

  /**
   * End client: list posts to approve.
   *
   * **Not generally available yet.** While post approvals are switched off every route of this group answers `503` with `error_code: post_approvals_disabled`.
   *
   * Called with the **profile JWT** of the white-label connect page (`Authorization: Bearer <access_url token>`), generated with `client_approval: true` (`POST /uploadposts/users/generate-jwt`). Only the `pending_approval` posts of that profile; the end client cannot change the date. The account owner turns it off by generating the JWT again with `client_approval: false`. Items come without author or internal ids.
   *
   * `GET /api/uploadposts/approvals/client`
   * Authenticated with the profile JWT (`token`), not the API key.
   * @param {ListClientPostApprovalsOptions} options
   * @returns {Promise<Object>}
   */
  async listClientPostApprovals(options = {}) {
    return this._op('listClientPostApprovals', options);
  }

  /**
   * End client: approve a post.
   *
   * **Not generally available yet.** While post approvals are switched off every route of this group answers `503` with `error_code: post_approvals_disabled`.
   *
   * Called with the **profile JWT** of the white-label connect page (`Authorization: Bearer <access_url token>`), generated with `client_approval: true` (`POST /uploadposts/users/generate-jwt`). Only the `pending_approval` posts of that profile; the end client cannot change the date. The account owner turns it off by generating the JWT again with `client_approval: false`. `version` is required, as for reviewers. Recorded as decided_by `client:<profile>`, decided_by_role `client`.
   *
   * `POST /api/uploadposts/approvals/client/{approval_id}/approve`
   * Authenticated with the profile JWT (`token`), not the API key.
   * @param {ApproveClientPostApprovalOptions} options
   * @returns {Promise<Object>}
   */
  async approveClientPostApproval(options = {}) {
    return this._op('approveClientPostApproval', options);
  }

  /**
   * End client: reject a post.
   *
   * **Not generally available yet.** While post approvals are switched off every route of this group answers `503` with `error_code: post_approvals_disabled`.
   *
   * Called with the **profile JWT** of the white-label connect page (`Authorization: Bearer <access_url token>`), generated with `client_approval: true` (`POST /uploadposts/users/generate-jwt`). Only the `pending_approval` posts of that profile; the end client cannot change the date. The account owner turns it off by generating the JWT again with `client_approval: false`. `comment` is required.
   *
   * `POST /api/uploadposts/approvals/client/{approval_id}/reject`
   * Authenticated with the profile JWT (`token`), not the API key.
   * @param {RejectClientPostApprovalOptions} options
   * @returns {Promise<Object>}
   */
  async rejectClientPostApproval(options = {}) {
    return this._op('rejectClientPostApproval', options);
  }

  /**
   * Team roles and your role.
   *
   * The role matrix and the caller's role. `enabled: false` while team roles are not available: then every member is treated as Admin with every profile. Roles and profile lists are changed by the account owner from the dashboard.
   *
   * `GET /api/uploadposts/teams/roles`
   * @param {GetTeamRolesOptions} [options]
   * @returns {Promise<Object>}
   */
  async getTeamRoles(options = {}) {
    return this._op('getTeamRoles', options);
  }

  /**
   * Team activity log.
   *
   * What team members did on the account (posts created, published, edited or cancelled, approvals and decisions, access changes), newest first. Owner and Admin members only. Rows are kept `retention_days` days.
   *
   * `GET /api/uploadposts/teams/audit`
   * @param {ListTeamAuditOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTeamAudit(options = {}) {
    return this._op('listTeamAudit', options);
  }

  // ---- Feedback ----
  /**
   * Send feedback to the Upload-Post team.
   *
   * For AI agents and developers. Never include credentials or personal data (they are redacted anyway). A repeated report returns duplicate: true.
   *
   * `POST /api/uploadposts/feedback`
   * @param {SendFeedbackOptions} options
   * @returns {Promise<Object>}
   */
  async sendFeedback(options = {}) {
    return this._op('sendFeedback', options);
  }

  // ---- Google Business ----
  /**
   * Rename a Google Business account.
   *
   * **Not generally available yet.** Off by default: answers `403` with `ownership_changes_disabled` until the feature is available.
   *
   * Renames a business account (only the name). With `validate_only: true` Google checks the request without changing anything (no `confirm` needed); that mode works today. A real rename is not generally available yet: 403 `ownership_changes_disabled`. `account` must be the account connected to the profile or the owner of one of its saved locations (404 `account_not_found` otherwise).
   *
   * `PATCH /api/uploadposts/google-business/accounts`
   * @param {UpdateGoogleBusinessAccountOptions} options
   * @returns {Promise<Object>}
   */
  async updateGoogleBusinessAccount(options = {}) {
    return this._op('updateGoogleBusinessAccount', options);
  }

  /**
   * Invite an admin.
   *
   * **Not generally available yet.** The API answers HTTP 503 until it is switched on.
   *
   * Google emails the invitation; the person gets access once they accept. Not generally available yet: answers 403 `ownership_changes_disabled` (do it in Google Business Profile). When enabled, only the owner of the Upload-Post account can do it (a team member gets 403 `owner_only`). Needs `"confirm": true`. Every change is audited. On 502 `google_result_unknown`, check with the matching GET before resending.
   *
   * `POST /api/uploadposts/google-business/admins`
   * @param {CreateGoogleBusinessAdminOptions} options
   * @returns {Promise<Object>}
   */
  async createGoogleBusinessAdmin(options = {}) {
    return this._op('createGoogleBusinessAdmin', options);
  }

  /**
   * Change an admin's role.
   *
   * **Not generally available yet.** The API answers HTTP 503 until it is switched on.
   *
   * Changes the role of an admin (`admin_name` from GET /admins). If the role is already that one, the answer has `unchanged: true` and nothing is sent. Refused with 409 `last_owner` if it would demote the last owner and 409 `connected_identity` if it would demote the Google account connected to Upload-Post. Not generally available yet: answers 403 `ownership_changes_disabled` (do it in Google Business Profile). When enabled, only the owner of the Upload-Post account can do it (a team member gets 403 `owner_only`). Needs `"confirm": true`. Every change is audited. On 502 `google_result_unknown`, check with the matching GET before resending.
   *
   * `PATCH /api/uploadposts/google-business/admins`
   * @param {UpdateGoogleBusinessAdminOptions} options
   * @returns {Promise<Object>}
   */
  async updateGoogleBusinessAdmin(options = {}) {
    return this._op('updateGoogleBusinessAdmin', options);
  }

  /**
   * Remove an admin.
   *
   * **Not generally available yet.** The API answers HTTP 503 until it is switched on.
   *
   * Removes an admin at once (they would have to be invited again). Refused with 409 `last_owner` / `connected_identity` like the role change. JSON body. Not generally available yet: answers 403 `ownership_changes_disabled` (do it in Google Business Profile). When enabled, only the owner of the Upload-Post account can do it (a team member gets 403 `owner_only`). Needs `"confirm": true`. Every change is audited. On 502 `google_result_unknown`, check with the matching GET before resending.
   *
   * `DELETE /api/uploadposts/google-business/admins`
   * @param {DeleteGoogleBusinessAdminOptions} options
   * @returns {Promise<Object>}
   */
  async deleteGoogleBusinessAdmin(options = {}) {
    return this._op('deleteGoogleBusinessAdmin', options);
  }

  /**
   * Accept an invitation.
   *
   * **Not generally available yet.** The API answers HTTP 503 until it is switched on.
   *
   * Accepts a pending invitation (404 `invitation_not_found` otherwise). Not generally available yet: answers 403 `ownership_changes_disabled` (do it in Google Business Profile). When enabled, only the owner of the Upload-Post account can do it (a team member gets 403 `owner_only`). Needs `"confirm": true`. Every change is audited. On 502 `google_result_unknown`, check with the matching GET before resending.
   *
   * `POST /api/uploadposts/google-business/invitations/accept`
   * @param {AcceptGoogleBusinessInvitationOptions} options
   * @returns {Promise<Object>}
   */
  async acceptGoogleBusinessInvitation(options = {}) {
    return this._op('acceptGoogleBusinessInvitation', options);
  }

  /**
   * Decline an invitation.
   *
   * **Not generally available yet.** The API answers HTTP 503 until it is switched on.
   *
   * Declines a pending invitation (404 `invitation_not_found` otherwise). Not generally available yet: answers 403 `ownership_changes_disabled` (do it in Google Business Profile). When enabled, only the owner of the Upload-Post account can do it (a team member gets 403 `owner_only`). Needs `"confirm": true`. Every change is audited. On 502 `google_result_unknown`, check with the matching GET before resending.
   *
   * `POST /api/uploadposts/google-business/invitations/decline`
   * @param {DeclineGoogleBusinessInvitationOptions} options
   * @returns {Promise<Object>}
   */
  async declineGoogleBusinessInvitation(options = {}) {
    return this._op('declineGoogleBusinessInvitation', options);
  }

  /**
   * Transfer a location to another account.
   *
   * **Not generally available yet.** The API answers HTTP 503 until it is switched on.
   *
   * Moves a location to another Google account. Google only allows it when the connected user owns the location and manages the destination account. Not generally available yet: answers 403 `ownership_changes_disabled` (do it in Google Business Profile). When enabled, only the owner of the Upload-Post account can do it (a team member gets 403 `owner_only`). Needs `"confirm": true`. Every change is audited. On 502 `google_result_unknown`, check with the matching GET before resending.
   *
   * `POST /api/uploadposts/google-business/locations/transfer`
   * @param {TransferGoogleBusinessLocationOptions} options
   * @returns {Promise<Object>}
   */
  async transferGoogleBusinessLocation(options = {}) {
    return this._op('transferGoogleBusinessLocation', options);
  }

  /**
   * Create a location.
   *
   * **Not generally available yet.** Answers 503 `gbp_feature_disabled` before anything else is checked. Send `location` (a Google Location object) or the friendly fields of location info, plus `language_code`. `title`, `primary_category` and `language_code` are required. Needs `confirm: true` (not with `dry_run`). `request_id` comes back in every answer: on 502 `google_result_unknown` repeat with the same `request_id` and Google never creates it twice. Search first with google-locations/search. Daily creation limits: 429 `daily_limit_reached` / `google_daily_quota_exhausted`.
   *
   * `POST /api/uploadposts/google-business/locations/create`
   * @param {CreateGoogleBusinessLocationOptions} options
   * @returns {Promise<Object>}
   */
  async createGoogleBusinessLocation(options = {}) {
    return this._op('createGoogleBusinessLocation', options);
  }

  /**
   * Delete a location.
   *
   * **Not generally available yet.** Answers 503 `gbp_feature_disabled` before anything else is checked. Irreversible. Needs `confirm: true`. If Google does not allow deleting it through the API: 409 `location_cannot_be_deleted` (delete it from business.google.com).
   *
   * `DELETE /api/uploadposts/google-business/locations/delete`
   * @param {DeleteGoogleBusinessLocationOptions} options
   * @returns {Promise<Object>}
   */
  async deleteGoogleBusinessLocation(options = {}) {
    return this._op('deleteGoogleBusinessLocation', options);
  }

  /**
   * Get real-time notification settings.
   *
   * **Not generally available yet.** Answers 503 `gbp_notifications_unavailable` and no Google Business event is sent to webhooks. Google keeps one notification setting per Google account; when another tool owns it, `other_tool_configured` is `true`.
   *
   * `GET /api/uploadposts/google-business/notifications`
   * @param {GetGoogleBusinessNotificationSettingsOptions} options
   * @returns {Promise<Object>}
   */
  async getGoogleBusinessNotificationSettings(options = {}) {
    return this._op('getGoogleBusinessNotificationSettings', options);
  }

  /**
   * Turn real-time notifications on or off.
   *
   * **Not generally available yet.** Answers 503 `gbp_notifications_unavailable` and no Google Business event is sent to webhooks. Turns notifications on or off for the Google account; webhooks must also list the events (`review_received`, `review_updated`, `customer_media_received`, `listing_google_update`, `listing_duplicate`, `listing_control_changed`) in `webhook_events`. Needs `confirm: true`. If Google does not confirm the change (`outcome_unknown: true`), read the setting before retrying.
   *
   * `PUT /api/uploadposts/google-business/notifications`
   * @param {UpdateGoogleBusinessNotificationSettingsOptions} options
   * @returns {Promise<Object>}
   */
  async updateGoogleBusinessNotificationSettings(options = {}) {
    return this._op('updateGoogleBusinessNotificationSettings', options);
  }

  /**
   * Start a verification.
   *
   * **Not generally available yet.** Answers 503 `gbp_feature_disabled`. Google contacts the business (postcard, SMS, call or email), so `confirm: true` is required. 3 verifications a day per location (429 `daily_limit_reached`, `scope: location`). `AUTO` verifications are `COMPLETED` at once; the others wait for the code. On 502 `google_result_unknown`, check the list before trying again.
   *
   * `POST /api/uploadposts/google-business/verification/start`
   * @param {StartGoogleBusinessVerificationOptions} options
   * @returns {Promise<Object>}
   */
  async startGoogleBusinessVerification(options = {}) {
    return this._op('startGoogleBusinessVerification', options);
  }

  /**
   * Enter the verification code.
   *
   * **Not generally available yet.** Answers 503 `gbp_feature_disabled`. Sends the code Google sent. 10 attempts a day per account and location (429 `daily_limit_reached`); only codes Google actually checked count. `state: COMPLETED` when Google accepts it.
   *
   * `POST /api/uploadposts/google-business/verification/complete`
   * @param {CompleteGoogleBusinessVerificationOptions} options
   * @returns {Promise<Object>}
   */
  async completeGoogleBusinessVerification(options = {}) {
    return this._op('completeGoogleBusinessVerification', options);
  }

  /**
   * Get an instant verification token.
   *
   * **Not generally available yet.** Answers 503 `gbp_feature_disabled`. Asks Google for an instant verification token. When Google reserves it to its vetted partners, 403 `partner_only`: use verification/start instead.
   *
   * `POST /api/uploadposts/google-business/verification/token`
   * @param {GenerateGoogleBusinessVerificationTokenOptions} options
   * @returns {Promise<Object>}
   */
  async generateGoogleBusinessVerificationToken(options = {}) {
    return this._op('generateGoogleBusinessVerificationToken', options);
  }

  // ---- ChatGPT Ads ----
  /**
   * Connect a ChatGPT Ads account.
   *
   * Stores an OpenAI Ads API key after validating it live against OpenAI. Each key is scoped to one ad account. The key is encrypted at rest and never returned. Posting the same account again replaces the stored key (key rotation). The first account connected becomes the default. Spend runs on your own OpenAI billing.
   *
   * `POST /api/uploadposts/ads/chatgpt/connect`
   * @param {ConnectChatgptAdsAccountOptions} options
   * @returns {Promise<Object>}
   */
  async connectChatgptAdsAccount(options = {}) {
    return this._op('connectChatgptAdsAccount', options);
  }

  /**
   * List connected ChatGPT Ads accounts.
   *
   * Connected ad accounts (never the credentials), default first, each with the `profiles` it is linked to.
   *
   * `GET /api/uploadposts/ads/chatgpt/accounts`
   * @param {ListChatgptAdsAccountsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listChatgptAdsAccounts(options = {}) {
    return this._op('listChatgptAdsAccounts', options);
  }

  /**
   * Disconnect a ChatGPT Ads account.
   *
   * Without `profile_username`: forgets the stored key and unlinks every profile (if it was the default, another connected account becomes the default). With `profile_username`: only unlinks that profile and keeps the key for the others. Campaigns keep running in Ads Manager either way.
   *
   * `DELETE /api/uploadposts/ads/chatgpt/accounts/{ad_account_id}`
   * @param {DisconnectChatgptAdsAccountOptions} options
   * @returns {Promise<Object>}
   */
  async disconnectChatgptAdsAccount(options = {}) {
    return this._op('disconnectChatgptAdsAccount', options);
  }

  /**
   * Get live ad account metadata.
   *
   * The selected ad account's metadata, read live from OpenAI. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `GET /api/uploadposts/ads/chatgpt/account`
   * @param {GetChatgptAdsAccountOptions} [options]
   * @returns {Promise<Object>}
   */
  async getChatgptAdsAccount(options = {}) {
    return this._op('getChatgptAdsAccount', options);
  }

  /**
   * List campaigns.
   *
   * Campaigns of the ad account. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `GET /api/uploadposts/ads/chatgpt/campaigns`
   * @param {ListChatgptAdsCampaignsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listChatgptAdsCampaigns(options = {}) {
    return this._op('listChatgptAdsCampaigns', options);
  }

  /**
   * Create a campaign.
   *
   * Creates a campaign (budget, schedule, location and audience targeting). One of `budget` / `budget_micros` is required. Created `paused` unless `status: active` is sent. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/campaigns`
   * @param {CreateChatgptAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async createChatgptAdsCampaign(options = {}) {
    return this._op('createChatgptAdsCampaign', options);
  }

  /**
   * Get a campaign.
   *
   * One campaign. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `GET /api/uploadposts/ads/chatgpt/campaigns/{campaign_id}`
   * @param {GetChatgptAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async getChatgptAdsCampaign(options = {}) {
    return this._op('getChatgptAdsCampaign', options);
  }

  /**
   * Update a campaign.
   *
   * Updates a campaign. Every field is optional; at least one is required (400 `No updatable fields supplied`). Archiving is irreversible. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/campaigns/{campaign_id}`
   * @param {UpdateChatgptAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async updateChatgptAdsCampaign(options = {}) {
    return this._op('updateChatgptAdsCampaign', options);
  }

  /**
   * Activate a campaign.
   *
   * Sets the campaign `active`. An ad only serves when its campaign, ad group and ad are all active and the ad passed OpenAI's review. No body: choose the ad account with the query parameter or the header. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/campaigns/{campaign_id}/activate`
   * @param {ActivateChatgptAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async activateChatgptAdsCampaign(options = {}) {
    return this._op('activateChatgptAdsCampaign', options);
  }

  /**
   * Pause a campaign.
   *
   * Sets the campaign `paused`. No body: choose the ad account with the query parameter or the header. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/campaigns/{campaign_id}/pause`
   * @param {PauseChatgptAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async pauseChatgptAdsCampaign(options = {}) {
    return this._op('pauseChatgptAdsCampaign', options);
  }

  /**
   * Archive a campaign.
   *
   * Archives the campaign. Irreversible. No body: choose the ad account with the query parameter or the header. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/campaigns/{campaign_id}/archive`
   * @param {ArchiveChatgptAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async archiveChatgptAdsCampaign(options = {}) {
    return this._op('archiveChatgptAdsCampaign', options);
  }

  /**
   * Get campaign insights.
   *
   * Performance of one campaign; rows per `aggregation_level` inside it. Repeatable parameters accept `key` or `key[]` and are forwarded to OpenAI. Page forward with `after=<last_id>`. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `GET /api/uploadposts/ads/chatgpt/campaigns/{campaign_id}/insights`
   * @param {GetChatgptAdsCampaignInsightsOptions} options
   * @returns {Promise<Object>}
   */
  async getChatgptAdsCampaignInsights(options = {}) {
    return this._op('getChatgptAdsCampaignInsights', options);
  }

  /**
   * List ad groups.
   *
   * Ad groups of a campaign. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `GET /api/uploadposts/ads/chatgpt/adgroups`
   * @param {ListChatgptAdsAdGroupsOptions} options
   * @returns {Promise<Object>}
   */
  async listChatgptAdsAdGroups(options = {}) {
    return this._op('listChatgptAdsAdGroups', options);
  }

  /**
   * Create an ad group.
   *
   * Creates an ad group (the bid) under a campaign. One of `max_bid` / `max_bid_micros` is required unless `bidding_config` is sent. Created `paused` unless `status: active` is sent. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/adgroups`
   * @param {CreateChatgptAdsAdGroupOptions} options
   * @returns {Promise<Object>}
   */
  async createChatgptAdsAdGroup(options = {}) {
    return this._op('createChatgptAdsAdGroup', options);
  }

  /**
   * Get an ad group.
   *
   * One ad group. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `GET /api/uploadposts/ads/chatgpt/adgroups/{ad_group_id}`
   * @param {GetChatgptAdsAdGroupOptions} options
   * @returns {Promise<Object>}
   */
  async getChatgptAdsAdGroup(options = {}) {
    return this._op('getChatgptAdsAdGroup', options);
  }

  /**
   * Update an ad group.
   *
   * Updates an ad group. Every field is optional; at least one is required (400 `No updatable fields supplied`). Archiving is irreversible. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/adgroups/{ad_group_id}`
   * @param {UpdateChatgptAdsAdGroupOptions} options
   * @returns {Promise<Object>}
   */
  async updateChatgptAdsAdGroup(options = {}) {
    return this._op('updateChatgptAdsAdGroup', options);
  }

  /**
   * Activate an ad group.
   *
   * Sets the ad group `active`. An ad only serves when its campaign, ad group and ad are all active and the ad passed OpenAI's review. No body: choose the ad account with the query parameter or the header. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/adgroups/{ad_group_id}/activate`
   * @param {ActivateChatgptAdsAdGroupOptions} options
   * @returns {Promise<Object>}
   */
  async activateChatgptAdsAdGroup(options = {}) {
    return this._op('activateChatgptAdsAdGroup', options);
  }

  /**
   * Pause an ad group.
   *
   * Sets the ad group `paused`. No body: choose the ad account with the query parameter or the header. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/adgroups/{ad_group_id}/pause`
   * @param {PauseChatgptAdsAdGroupOptions} options
   * @returns {Promise<Object>}
   */
  async pauseChatgptAdsAdGroup(options = {}) {
    return this._op('pauseChatgptAdsAdGroup', options);
  }

  /**
   * Archive an ad group.
   *
   * Archives the ad group. Irreversible. No body: choose the ad account with the query parameter or the header. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/adgroups/{ad_group_id}/archive`
   * @param {ArchiveChatgptAdsAdGroupOptions} options
   * @returns {Promise<Object>}
   */
  async archiveChatgptAdsAdGroup(options = {}) {
    return this._op('archiveChatgptAdsAdGroup', options);
  }

  /**
   * Get ad group insights.
   *
   * Performance of one ad group; rows per `aggregation_level` inside it. Repeatable parameters accept `key` or `key[]` and are forwarded to OpenAI. Page forward with `after=<last_id>`. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `GET /api/uploadposts/ads/chatgpt/adgroups/{ad_group_id}/insights`
   * @param {GetChatgptAdsAdGroupInsightsOptions} options
   * @returns {Promise<Object>}
   */
  async getChatgptAdsAdGroupInsights(options = {}) {
    return this._op('getChatgptAdsAdGroupInsights', options);
  }

  /**
   * List ads.
   *
   * Ads of an ad group. `review_status` is `in_review`, `approved` or `rejected`. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `GET /api/uploadposts/ads/chatgpt/ads`
   * @param {ListChatgptAdsAdsOptions} options
   * @returns {Promise<Object>}
   */
  async listChatgptAdsAds(options = {}) {
    return this._op('listChatgptAdsAds', options);
  }

  /**
   * Create an ad.
   *
   * Creates an ad (the creative) under an ad group: send `title`, `body`, `target_url` and `file_id` at the top level, or a full `creative` object (needed for `product_ad_template`). It starts serving after OpenAI's review (`review_status: approved`). Created `paused` unless `status: active` is sent. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/ads`
   * @param {CreateChatgptAdsAdOptions} options
   * @returns {Promise<Object>}
   */
  async createChatgptAdsAd(options = {}) {
    return this._op('createChatgptAdsAd', options);
  }

  /**
   * Get an ad.
   *
   * One ad. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `GET /api/uploadposts/ads/chatgpt/ads/{ad_id}`
   * @param {GetChatgptAdsAdOptions} options
   * @returns {Promise<Object>}
   */
  async getChatgptAdsAd(options = {}) {
    return this._op('getChatgptAdsAd', options);
  }

  /**
   * Update an ad.
   *
   * Updates an ad. Only `name`, `status` and `creative` are read; an edited ad goes back into review. Every field is optional; at least one is required (400 `No updatable fields supplied`). Archiving is irreversible. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/ads/{ad_id}`
   * @param {UpdateChatgptAdsAdOptions} options
   * @returns {Promise<Object>}
   */
  async updateChatgptAdsAd(options = {}) {
    return this._op('updateChatgptAdsAd', options);
  }

  /**
   * Activate an ad.
   *
   * Sets the ad `active`. An ad only serves when its campaign, ad group and ad are all active and the ad passed OpenAI's review. No body: choose the ad account with the query parameter or the header. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/ads/{ad_id}/activate`
   * @param {ActivateChatgptAdsAdOptions} options
   * @returns {Promise<Object>}
   */
  async activateChatgptAdsAd(options = {}) {
    return this._op('activateChatgptAdsAd', options);
  }

  /**
   * Pause an ad.
   *
   * Sets the ad `paused`. No body: choose the ad account with the query parameter or the header. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/ads/{ad_id}/pause`
   * @param {PauseChatgptAdsAdOptions} options
   * @returns {Promise<Object>}
   */
  async pauseChatgptAdsAd(options = {}) {
    return this._op('pauseChatgptAdsAd', options);
  }

  /**
   * Archive an ad.
   *
   * Archives the ad. Irreversible. No body: choose the ad account with the query parameter or the header. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/ads/{ad_id}/archive`
   * @param {ArchiveChatgptAdsAdOptions} options
   * @returns {Promise<Object>}
   */
  async archiveChatgptAdsAd(options = {}) {
    return this._op('archiveChatgptAdsAd', options);
  }

  /**
   * Get ad insights.
   *
   * Performance of one ad; rows per `aggregation_level` inside it. Repeatable parameters accept `key` or `key[]` and are forwarded to OpenAI. Page forward with `after=<last_id>`. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `GET /api/uploadposts/ads/chatgpt/ads/{ad_id}/insights`
   * @param {GetChatgptAdsAdInsightsOptions} options
   * @returns {Promise<Object>}
   */
  async getChatgptAdsAdInsights(options = {}) {
    return this._op('getChatgptAdsAdInsights', options);
  }

  /**
   * Preview an ad.
   *
   * A temporary iframe preview of the ad (expires in 24 h). No body. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/ads/{ad_id}/preview`
   * @param {PreviewChatgptAdsAdOptions} options
   * @returns {Promise<Object>}
   */
  async previewChatgptAdsAd(options = {}) {
    return this._op('previewChatgptAdsAd', options);
  }

  /**
   * Upload a creative image.
   *
   * Uploads the image an ad uses; reuse the returned `file_id`. JSON with `image_url` (OpenAI fetches it) or multipart with a binary `file` (up to 10 MB). A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/creatives`
   * @param {UploadChatgptAdsCreativeOptions} [options]
   * @returns {Promise<Object>}
   */
  async uploadChatgptAdsCreative(options = {}) {
    return this._op('uploadChatgptAdsCreative', options);
  }

  /**
   * Get ad account insights.
   *
   * Performance of the whole ad account; rows per `aggregation_level`. Repeatable parameters accept `key` or `key[]` and are forwarded to OpenAI. Page forward with `after=<last_id>`. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `GET /api/uploadposts/ads/chatgpt/insights`
   * @param {GetChatgptAdsAccountInsightsOptions} [options]
   * @returns {Promise<Object>}
   */
  async getChatgptAdsAccountInsights(options = {}) {
    return this._op('getChatgptAdsAccountInsights', options);
  }

  /**
   * Launch an ad in one call.
   *
   * Creates the campaign, ad group and ad, and uploads the creative from `image_url` (or reuses `file_id`), in one request. Every payload is validated before the first write; everything is created paused and only activated (`status: active`) once all three exist. If a later step fails, the error carries `details.created` with the ids already created so you can finish or archive them. A 401 can also mean OpenAI rejected the stored key (revoked): reconnect the account with POST /connect.
   *
   * `POST /api/uploadposts/ads/chatgpt/promote`
   * @param {PromoteChatgptAdsOptions} options
   * @returns {Promise<Object>}
   */
  async promoteChatgptAds(options = {}) {
    return this._op('promoteChatgptAds', options);
  }

  // ---- X ----
  /**
   * Mentions of the whole X account.
   *
   * Posts that @mention the X account of the profile (not only replies to one post), newest first, with the author's `verified`, `verified_type` (blue, business, government, none) and `followers_count`. `verified: true` includes any paid X Premium account: use `verified_type` to tell organisations and governments apart.
   *
   * `GET /api/uploadposts/x/mentions`
   * @param {GetXMentionsOptions} options
   * @returns {Promise<Object>}
   */
  async getXMentions(options = {}) {
    return this._op('getXMentions', options);
  }

  /**
   * Read X data (search, counts, likers, reposters, quotes, bookmarks, followers, lists, trends, analytics).
   *
   * One read-only X API call per request, with the fields fixed by Upload-Post. `data`, `includes` and `meta` are X's own objects. Answers are cached for a few minutes per account (trends 15 min, analytics 1 h): repeating the call within that time costs nothing (`cached: true`). Pagination: pass `pagination.next_cursor` back as `cursor`. Kinds that need an X permission (liking_users, reposts_of_me, bookmarks, followers, following and the list kinds) need an X account connected or reconnected on or after 2026-11-25; otherwise the API answers `403` `x_reconnect_required`.
   *
   * `GET /api/uploadposts/x/read/{kind}`
   * @param {ReadXOptions} options
   * @returns {Promise<Object>}
   */
  async readX(options = {}) {
    return this._op('readX', options);
  }

  /**
   * Create, edit, delete X lists and add or remove members.
   *
   * Needs the X permission list.write: the X account must have been connected or reconnected on or after 2026-11-25, otherwise the API answers `403` `x_reconnect_required`. Each call counts toward the daily X write limit shared with replies, edits, reposts and likes. X price: list create $0.010, list manage $0.005. X rate limit: 300 per 15 min per account. Read lists with `GET /uploadposts/x/read/owned_lists` and `list_members`.
   *
   * `POST /api/uploadposts/x/lists`
   * @param {ManageXListsOptions} options
   * @returns {Promise<Object>}
   */
  async manageXLists(options = {}) {
    return this._op('manageXLists', options);
  }

  // ---- Pinterest ----
  /**
   * Read Pinterest API v5 (boards, board sections, Pins).
   *
   * Calls Pinterest API v5 with the connection of profile `user`: `{endpoint}` is the path of Pinterest's own reference (developers.pinterest.com/docs/api/v5) without the leading slash, with the same query parameters and JSON body. Boards, board sections and Pins: the operations below. Every parameter and body field is checked against Pinterest's description before calling Pinterest (`invalid_parameter` / `invalid_body`). `data` is Pinterest's answer as is.
   *
   * `GET /api/uploadposts/pinterest/api/{endpoint}`
   * @param {ReadPinterestApiOptions} options
   * @returns {Promise<Object>}
   */
  async readPinterestApi(options = {}) {
    return this._op('readPinterestApi', options);
  }

  /**
   * Pinterest API v5 POST (create a board or a board section).
   *
   * Calls Pinterest API v5 with the connection of profile `user`: `{endpoint}` is the path of Pinterest's own reference (developers.pinterest.com/docs/api/v5) without the leading slash, with the same query parameters and JSON body. Boards, board sections and Pins: the operations below. Every parameter and body field is checked against Pinterest's description before calling Pinterest (`invalid_parameter` / `invalid_body`). `data` is Pinterest's answer as is.
   *
   * `POST /api/uploadposts/pinterest/api/{endpoint}`
   * @param {PostPinterestApiOptions} options
   * @returns {Promise<Object>}
   */
  async postPinterestApi(options = {}) {
    return this._op('postPinterestApi', options);
  }

  /**
   * Pinterest API v5 PATCH (update a board or a board section).
   *
   * Calls Pinterest API v5 with the connection of profile `user`: `{endpoint}` is the path of Pinterest's own reference (developers.pinterest.com/docs/api/v5) without the leading slash, with the same query parameters and JSON body. Boards, board sections and Pins: the operations below. Every parameter and body field is checked against Pinterest's description before calling Pinterest (`invalid_parameter` / `invalid_body`). `data` is Pinterest's answer as is.
   *
   * `PATCH /api/uploadposts/pinterest/api/{endpoint}`
   * @param {PatchPinterestApiOptions} options
   * @returns {Promise<Object>}
   */
  async patchPinterestApi(options = {}) {
    return this._op('patchPinterestApi', options);
  }

  /**
   * Pinterest API v5 DELETE (delete a board or a board section).
   *
   * Calls Pinterest API v5 with the connection of profile `user`: `{endpoint}` is the path of Pinterest's own reference (developers.pinterest.com/docs/api/v5) without the leading slash, with the same query parameters and JSON body. Boards, board sections and Pins: the operations below. Every parameter and body field is checked against Pinterest's description before calling Pinterest (`invalid_parameter` / `invalid_body`). `data` is Pinterest's answer as is.
   *
   * `DELETE /api/uploadposts/pinterest/api/{endpoint}`
   * @param {DeletePinterestApiOptions} options
   * @returns {Promise<Object>}
   */
  async deletePinterestApi(options = {}) {
    return this._op('deletePinterestApi', options);
  }

  // ---- TikTok Ads ----
  /**
   * Start connecting a TikTok ad account.
   *
   * Returns `authorize_url`, TikTok's advertiser authorization page for our TikTok for Business app. The advertiser approves it (TikTok sends a verification code to the ad account's email) and is sent back to the Upload-Post dashboard, which finishes the connection. This authorization is separate from the TikTok connection used to publish. Spend always runs on the advertiser's own TikTok ad account: Upload-Post never charges it.
   *
   * `POST /api/uploadposts/ads/tiktok/connect`
   * @param {StartTiktokAdsConnectionOptions} [options]
   * @returns {Promise<Object>}
   */
  async startTiktokAdsConnection(options = {}) {
    return this._op('startTiktokAdsConnection', options);
  }

  /**
   * List the ad accounts an authorization reaches.
   *
   * After the authorization, lists every ad account it reaches (name, currency, time zone, status) and whether it is already connected.
   *
   * `GET /api/uploadposts/ads/tiktok/grants/{grant_id}/advertisers`
   * @param {ListTiktokAdsGrantAdvertisersOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsGrantAdvertisers(options = {}) {
    return this._op('listTiktokAdsGrantAdvertisers', options);
  }

  /**
   * List connected TikTok ad accounts.
   *
   * Connected ad accounts with the profiles linked to each. No secret is ever returned. Reads Upload-Post only (no TikTok call).
   *
   * `GET /api/uploadposts/ads/tiktok/accounts`
   * @param {ListTiktokAdsAccountsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsAccounts(options = {}) {
    return this._op('listTiktokAdsAccounts', options);
  }

  /**
   * Connect an ad account of an authorization.
   *
   * Connects one ad account reached by `grant_id` (checked live with TikTok). The first account connected becomes the default.
   *
   * `POST /api/uploadposts/ads/tiktok/accounts`
   * @param {ConnectTiktokAdsAccountOptions} options
   * @returns {Promise<Object>}
   */
  async connectTiktokAdsAccount(options = {}) {
    return this._op('connectTiktokAdsAccount', options);
  }

  /**
   * Disconnect a TikTok ad account.
   *
   * Without `profile_username`: forgets the account, unlinks every profile and revokes the TikTok authorization once no other connected account uses it. With `profile_username`: only unlinks that profile. Campaigns keep running in TikTok Ads Manager either way.
   *
   * `DELETE /api/uploadposts/ads/tiktok/accounts/{advertiser_id}`
   * @param {DisconnectTiktokAdsAccountOptions} options
   * @returns {Promise<Object>}
   */
  async disconnectTiktokAdsAccount(options = {}) {
    return this._op('disconnectTiktokAdsAccount', options);
  }

  /**
   * Get the TikTok ad account.
   *
   * Live details of the resolved ad account (name, currency, time zone, status, balance, country).
   *
   * `GET /api/uploadposts/ads/tiktok/account`
   * @param {GetTiktokAdsAccountOptions} [options]
   * @returns {Promise<Object>}
   */
  async getTiktokAdsAccount(options = {}) {
    return this._op('getTiktokAdsAccount', options);
  }

  /**
   * Update the TikTok ad account or ad account budgets.
   *
   * Updates the details of the ad account (name, company, contacts, promotion link, license, address, tax ids) with `/advertiser/update/` (the ad account is added by Upload-Post). With `advertiser_budgets` (and the required `bc_id`) it changes the budget of ad accounts of that Business Center instead (TikTok's budget mode, sent with `bc_id` only): that needs `confirm: true`, is refused for ad accounts whose budget is locked in Upload-Post (`403 tiktok_ads_budget_locked`) and answers `budgets` (TikTok's per-account `list`). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post.
   *
   * `PATCH /api/uploadposts/ads/tiktok/account`
   * @param {UpdateTiktokAdsAccountOptions} [options]
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsAccount(options = {}) {
    return this._op('updateTiktokAdsAccount', options);
  }

  /**
   * Promote an existing TikTok post (Spark Ads).
   *
   * Creates a campaign, an ad group and a Spark Ad from an organic post in one call. The post is identified by `identity_id` + `post_id` for a post of a TikTok account linked to the ad account (GET /uploadposts/ads/tiktok/identities and GET /uploadposts/ads/tiktok/spark/posts?identity_id=, no code needed), or by `post_auth_code` (generated by the post owner in the TikTok app: post → Ad settings → Ad authorization, valid 7-365 days). The campaign is created paused and only switched on at the end when `status` is `active`, so a half-built boost never spends; with `pause_all_levels` the ad group and the ad are created paused too.
   *
   * `POST /api/uploadposts/ads/tiktok/boost`
   * @param {BoostTiktokPostOptions} options
   * @returns {Promise<Object>}
   */
  async boostTiktokPost(options = {}) {
    return this._op('boostTiktokPost', options);
  }

  /**
   * List posts available for Spark Ads.
   *
   * Without `identity_id`: posts whose Spark Ads authorization code was applied to the ad account (TikTok /tt_video/list/, paged with `page`). With `identity_id`: posts of a TikTok account linked to the ad account (TikTok /identity/video/get/, 20 per page; pass the returned `cursor` while `has_more` is true). Use their `item_id` as `post_id` with `identity_id` in POST /uploadposts/ads/tiktok/ads or /boost.
   *
   * `GET /api/uploadposts/ads/tiktok/spark/posts`
   * @param {ListTiktokSparkPostsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokSparkPosts(options = {}) {
    return this._op('listTiktokSparkPosts', options);
  }

  /**
   * Pause a TikTok campaign.
   *
   * Sets the campaign to DISABLE in TikTok. A boost created with the default `status: paused` only has its campaign paused, so resuming the campaign starts delivery; one created with `pause_all_levels: true` also has its ad group and ad paused: resume the three to deliver.
   *
   * `POST /api/uploadposts/ads/tiktok/campaigns/{campaign_id}/pause`
   * @param {PauseTiktokCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async pauseTiktokCampaign(options = {}) {
    return this._op('pauseTiktokCampaign', options);
  }

  /**
   * Resume a TikTok campaign.
   *
   * Sets the campaign to ENABLE in TikTok. A boost created with the default `status: paused` only has its campaign paused, so resuming the campaign starts delivery; one created with `pause_all_levels: true` also has its ad group and ad paused: resume the three to deliver.
   *
   * `POST /api/uploadposts/ads/tiktok/campaigns/{campaign_id}/resume`
   * @param {ResumeTiktokCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async resumeTiktokCampaign(options = {}) {
    return this._op('resumeTiktokCampaign', options);
  }

  /**
   * Delete a TikTok campaign.
   *
   * Sets the campaign to DELETE in TikTok. Cannot be undone: send `{"confirm": true}` (`code`: `confirmation_required` otherwise).
   *
   * `POST /api/uploadposts/ads/tiktok/campaigns/{campaign_id}/delete`
   * @param {DeleteTiktokCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokCampaign(options = {}) {
    return this._op('deleteTiktokCampaign', options);
  }

  /**
   * Pause a TikTok ad group.
   *
   * Sets the ad group to DISABLE in TikTok. A boost created with the default `status: paused` only has its campaign paused, so resuming the campaign starts delivery; one created with `pause_all_levels: true` also has its ad group and ad paused: resume the three to deliver.
   *
   * `POST /api/uploadposts/ads/tiktok/adgroups/{adgroup_id}/pause`
   * @param {PauseTiktokAdgroupOptions} options
   * @returns {Promise<Object>}
   */
  async pauseTiktokAdgroup(options = {}) {
    return this._op('pauseTiktokAdgroup', options);
  }

  /**
   * Resume a TikTok ad group.
   *
   * Sets the ad group to ENABLE in TikTok. A boost created with the default `status: paused` only has its campaign paused, so resuming the campaign starts delivery; one created with `pause_all_levels: true` also has its ad group and ad paused: resume the three to deliver.
   *
   * `POST /api/uploadposts/ads/tiktok/adgroups/{adgroup_id}/resume`
   * @param {ResumeTiktokAdgroupOptions} options
   * @returns {Promise<Object>}
   */
  async resumeTiktokAdgroup(options = {}) {
    return this._op('resumeTiktokAdgroup', options);
  }

  /**
   * Delete a TikTok ad group.
   *
   * Sets the ad group to DELETE in TikTok. Cannot be undone: send `{"confirm": true}` (`code`: `confirmation_required` otherwise).
   *
   * `POST /api/uploadposts/ads/tiktok/adgroups/{adgroup_id}/delete`
   * @param {DeleteTiktokAdgroupOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdgroup(options = {}) {
    return this._op('deleteTiktokAdgroup', options);
  }

  /**
   * Pause a TikTok ad.
   *
   * Sets the ad to DISABLE in TikTok. A boost created with the default `status: paused` only has its campaign paused, so resuming the campaign starts delivery; one created with `pause_all_levels: true` also has its ad group and ad paused: resume the three to deliver.
   *
   * `POST /api/uploadposts/ads/tiktok/ads/{ad_id}/pause`
   * @param {PauseTiktokAdOptions} options
   * @returns {Promise<Object>}
   */
  async pauseTiktokAd(options = {}) {
    return this._op('pauseTiktokAd', options);
  }

  /**
   * Resume a TikTok ad.
   *
   * Sets the ad to ENABLE in TikTok. A boost created with the default `status: paused` only has its campaign paused, so resuming the campaign starts delivery; one created with `pause_all_levels: true` also has its ad group and ad paused: resume the three to deliver.
   *
   * `POST /api/uploadposts/ads/tiktok/ads/{ad_id}/resume`
   * @param {ResumeTiktokAdOptions} options
   * @returns {Promise<Object>}
   */
  async resumeTiktokAd(options = {}) {
    return this._op('resumeTiktokAd', options);
  }

  /**
   * Delete a TikTok ad.
   *
   * Sets the ad to DELETE in TikTok. Cannot be undone: send `{"confirm": true}` (`code`: `confirmation_required` otherwise).
   *
   * `POST /api/uploadposts/ads/tiktok/ads/{ad_id}/delete`
   * @param {DeleteTiktokAdOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAd(options = {}) {
    return this._op('deleteTiktokAd', options);
  }

  /**
   * List countries for a goal.
   *
   * Countries TikTok can deliver the goal to, with their TikTok `location_id` (cached 7 days).
   *
   * `GET /api/uploadposts/ads/tiktok/locations`
   * @param {ListTiktokAdsLocationsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsLocations(options = {}) {
    return this._op('listTiktokAdsLocations', options);
  }

  /**
   * List interest categories.
   *
   * TikTok interest categories for `targeting.interest_category_ids` (cached 7 days).
   *
   * `GET /api/uploadposts/ads/tiktok/interests`
   * @param {ListTiktokAdsInterestsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsInterests(options = {}) {
    return this._op('listTiktokAdsInterests', options);
  }

  /**
   * List TikTok campaigns.
   *
   * The ad account's campaigns as TikTok returns them (all fields), including the ones created outside Upload-Post. Read live from TikTok (not cached).
   *
   * `GET /api/uploadposts/ads/tiktok/campaigns`
   * @param {ListTiktokCampaignsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokCampaigns(options = {}) {
    return this._op('listTiktokCampaigns', options);
  }

  /**
   * Create a TikTok campaign.
   *
   * Creates a campaign, paused unless `status` is `active`. Without `budget` the budget lives in the ad groups.
   *
   * `POST /api/uploadposts/ads/tiktok/campaigns`
   * @param {CreateTiktokCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokCampaign(options = {}) {
    return this._op('createTiktokCampaign', options);
  }

  /**
   * List TikTok ad groups.
   *
   * The ad account's ad groups as TikTok returns them (all fields), including the ones created outside Upload-Post. Read live from TikTok (not cached).
   *
   * `GET /api/uploadposts/ads/tiktok/adgroups`
   * @param {ListTiktokAdgroupsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdgroups(options = {}) {
    return this._op('listTiktokAdgroups', options);
  }

  /**
   * Create a TikTok ad group.
   *
   * Budget, schedule and targeting (countries, age, gender, interests, languages, audiences) under a campaign, on the TikTok placement. `goal` must match the campaign's.
   *
   * `POST /api/uploadposts/ads/tiktok/adgroups`
   * @param {CreateTiktokAdgroupOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdgroup(options = {}) {
    return this._op('createTiktokAdgroup', options);
  }

  /**
   * List TikTok ads.
   *
   * The ad account's ads as TikTok returns them (all fields), including the ones created outside Upload-Post. Read live from TikTok (not cached).
   *
   * `GET /api/uploadposts/ads/tiktok/ads`
   * @param {ListTiktokAdsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAds(options = {}) {
    return this._op('listTiktokAds', options);
  }

  /**
   * Create a TikTok ad.
   *
   * Creates a Spark Ad in an ad group: an existing post (`post_auth_code`, or `identity_id` + `post_id` for a post of a TikTok account linked to the ad account, from GET /uploadposts/ads/tiktok/spark/posts?identity_id=) or a new video pushed as a TikTok account identity (`identity_id` from GET /identities, `video_id` and cover `image_id` from POST /creatives, `ad_text`). TikTok no longer accepts custom (non-Spark) identities on the TikTok placement. Paused unless `status` is `active`.
   *
   * `POST /api/uploadposts/ads/tiktok/ads`
   * @param {CreateTiktokAdOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAd(options = {}) {
    return this._op('createTiktokAd', options);
  }

  /**
   * Report TikTok ads metrics.
   *
   * Spend, impressions, clicks, CTR, CPC, CPM, reach, frequency, video views, follows, likes, comments, shares and conversions from TikTok's reporting (synchronous report). `breakdown` adds daily rows or splits by age, gender, country or platform (audience report: spend, impressions, clicks, ctr, cpc, cpm, conversion). Spend is in the ad account currency. Cached for a few minutes.
   *
   * `GET /api/uploadposts/ads/tiktok/insights`
   * @param {GetTiktokAdsInsightsOptions} [options]
   * @returns {Promise<Object>}
   */
  async getTiktokAdsInsights(options = {}) {
    return this._op('getTiktokAdsInsights', options);
  }

  /**
   * Report one TikTok campaign.
   *
   * Spend, impressions, clicks, CTR, CPC, CPM, reach, frequency, video views, follows, likes, comments, shares and conversions from TikTok's reporting (synchronous report). `breakdown` adds daily rows or splits by age, gender, country or platform (audience report: spend, impressions, clicks, ctr, cpc, cpm, conversion). Spend is in the ad account currency. Cached for a few minutes.
   *
   * `GET /api/uploadposts/ads/tiktok/campaigns/{campaign_id}/insights`
   * @param {GetTiktokCampaignInsightsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokCampaignInsights(options = {}) {
    return this._op('getTiktokCampaignInsights', options);
  }

  /**
   * Report one TikTok ad group.
   *
   * Spend, impressions, clicks, CTR, CPC, CPM, reach, frequency, video views, follows, likes, comments, shares and conversions from TikTok's reporting (synchronous report). `breakdown` adds daily rows or splits by age, gender, country or platform (audience report: spend, impressions, clicks, ctr, cpc, cpm, conversion). Spend is in the ad account currency. Cached for a few minutes.
   *
   * `GET /api/uploadposts/ads/tiktok/adgroups/{adgroup_id}/insights`
   * @param {GetTiktokAdgroupInsightsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdgroupInsights(options = {}) {
    return this._op('getTiktokAdgroupInsights', options);
  }

  /**
   * Report one TikTok ad.
   *
   * Spend, impressions, clicks, CTR, CPC, CPM, reach, frequency, video views, follows, likes, comments, shares and conversions from TikTok's reporting (synchronous report). `breakdown` adds daily rows or splits by age, gender, country or platform (audience report: spend, impressions, clicks, ctr, cpc, cpm, conversion). Spend is in the ad account currency. Cached for a few minutes.
   *
   * `GET /api/uploadposts/ads/tiktok/ads/{ad_id}/insights`
   * @param {GetTiktokAdInsightsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdInsights(options = {}) {
    return this._op('getTiktokAdInsights', options);
  }

  /**
   * List or search library videos.
   *
   * Videos of the ad account's creative library. With `video_ids` (JSON list, up to 60) it reads those videos (TikTok's `/file/video/ad/info/`); without it, it searches the library (`/file/video/ad/search/`: `filtering`, `sort_field`, `page`, `page_size`). Maps to TikTok's `/file/video/ad/info/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740050161973250)), `/file/video/ad/search/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740050472224769)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/creatives/videos`
   * @param {ListTiktokAdsVideosOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsVideos(options = {}) {
    return this._op('listTiktokAdsVideos', options);
  }

  /**
   * Upload a video to the ad account.
   *
   * Adds a video to the ad account's asset library: by URL (`video_url`, TikTok downloads it), by `file_id`, or as a multipart `video_file`. It returns `video_id` for POST /uploadposts/ads/tiktok/ads.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/videos`
   * @param {UploadTiktokVideoCreativeOptions} [options]
   * @returns {Promise<Object>}
   */
  async uploadTiktokVideoCreative(options = {}) {
    return this._op('uploadTiktokVideoCreative', options);
  }

  /**
   * List or search library images.
   *
   * Images of the ad account's creative library. With `image_ids` (JSON list, up to 100) it reads those images (TikTok's `/file/image/ad/info/`); without it, it searches the library (`/file/image/ad/search/`: `filtering`, `page`, `page_size`). Maps to TikTok's `/file/image/ad/info/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740051721711618)), `/file/image/ad/search/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740052016789506)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/creatives/images`
   * @param {ListTiktokAdsImagesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsImages(options = {}) {
    return this._op('listTiktokAdsImages', options);
  }

  /**
   * Upload an image to the ad account.
   *
   * Adds an image to the ad account's asset library: by URL (`image_url`, TikTok downloads it), by `file_id`, or as a multipart `image_file`. It returns `image_id` for POST /uploadposts/ads/tiktok/ads.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/images`
   * @param {UploadTiktokImageCreativeOptions} [options]
   * @returns {Promise<Object>}
   */
  async uploadTiktokImageCreative(options = {}) {
    return this._op('uploadTiktokImageCreative', options);
  }

  /**
   * List TikTok identities of the ad account.
   *
   * TikTok accounts the ad account can run Spark Ads as (`can_push_video`, `can_pull_video`).
   *
   * `GET /api/uploadposts/ads/tiktok/identities`
   * @param {ListTiktokAdsIdentitiesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsIdentities(options = {}) {
    return this._op('listTiktokAdsIdentities', options);
  }

  /**
   * Create a TikTok custom identity.
   *
   * Creates a custom identity (`CUSTOMIZED_USER`: display name and avatar) for non-Spark ads (`/identity/create/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740654203526146
   *
   * `POST /api/uploadposts/ads/tiktok/identities`
   * @param {CreateTiktokAdsIdentityOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsIdentity(options = {}) {
    return this._op('createTiktokAdsIdentity', options);
  }

  /**
   * List the pixels of the ad account.
   *
   * The ad account's TikTok pixels, newest first, with TikTok's own install script (`script`), `activity_status` (`active` is true when it is ACTIVE) and the events it counts. Use a `pixel_id` as `pixel_id` when you create an ad.
   *
   * `GET /api/uploadposts/ads/tiktok/pixels`
   * @param {ListTiktokAdsPixelsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsPixels(options = {}) {
    return this._op('listTiktokAdsPixels', options);
  }

  /**
   * Create a pixel in the ad account.
   *
   * Creates a TikTok pixel. Its base code (`script` in the list) still has to be installed on the site. Repeating the same `idempotency_key` does not create it twice.
   *
   * `POST /api/uploadposts/ads/tiktok/pixels`
   * @param {CreateTiktokAdsPixelOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsPixel(options = {}) {
    return this._op('createTiktokAdsPixel', options);
  }

  /**
   * List custom and lookalike audiences.
   *
   * Audiences of the ad account (owned and shared).
   *
   * `GET /api/uploadposts/ads/tiktok/audiences`
   * @param {ListTiktokAdsAudiencesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsAudiences(options = {}) {
    return this._op('listTiktokAdsAudiences', options);
  }

  /**
   * Create a custom audience from emails or phones.
   *
   * Normalises (emails lowercased; phones in E.164, e.g. +34600112233) and SHA-256 hashes every identifier inside Upload-Post before sending the file to TikTok; values already hashed (64 hex characters) pass through. Raw identifiers are never stored or logged. TikTok needs 30-60 minutes to process the audience and at least 1,000 matched people to target it.
   *
   * `POST /api/uploadposts/ads/tiktok/audiences/customer-file`
   * @param {CreateTiktokCustomerFileAudienceOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokCustomerFileAudience(options = {}) {
    return this._op('createTiktokCustomerFileAudience', options);
  }

  /**
   * Create a lookalike audience.
   *
   * Builds a lookalike from an existing audience (not a lookalike, at least 100 people) for the given countries.
   *
   * `POST /api/uploadposts/ads/tiktok/audiences/lookalike`
   * @param {CreateTiktokLookalikeAudienceOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokLookalikeAudience(options = {}) {
    return this._op('createTiktokLookalikeAudience', options);
  }

  /**
   * Edit a TikTok campaign.
   *
   * Renames the campaign or changes its budget (`/campaign/update/`). Only the fields sent change; the status is changed with `/pause`, `/resume` or `/delete`. A budget can only be changed on a campaign that already has a daily or lifetime budget; on a no-limit campaign it answers `400` `campaign_without_budget` (change its ad groups instead).
   *
   * `PATCH /api/uploadposts/ads/tiktok/campaigns/{campaign_id}`
   * @param {UpdateTiktokCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokCampaign(options = {}) {
    return this._op('updateTiktokCampaign', options);
  }

  /**
   * Edit a TikTok ad group.
   *
   * Renames the ad group or changes its budget (`/adgroup/update/`). Only the fields sent change. TikTok requires a new budget of at least 105% of what the ad group already spent.
   *
   * `PATCH /api/uploadposts/ads/tiktok/adgroups/{adgroup_id}`
   * @param {UpdateTiktokAdGroupOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdGroup(options = {}) {
    return this._op('updateTiktokAdGroup', options);
  }

  /**
   * Edit a TikTok ad.
   *
   * Renames the ad or changes its text (`/ad/update/` in incremental mode: every other field of the creative stays). Editing the text sends the ad to TikTok's review again. The text of an ad that promotes an existing TikTok post is the post's caption: sending `ad_text` for it answers 400 `tiktok_ads_spark_text_fixed`.
   *
   * `PATCH /api/uploadposts/ads/tiktok/ads/{ad_id}`
   * @param {UpdateTiktokAdOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAd(options = {}) {
    return this._op('updateTiktokAd', options);
  }

  /**
   * Delete a TikTok custom audience.
   *
   * Deletes a custom or lookalike audience of the ad account (`/dmp/custom_audience/delete/`). Cannot be undone: send `{"confirm": true}`.
   *
   * `POST /api/uploadposts/ads/tiktok/audiences/{audience_id}/delete`
   * @param {DeleteTiktokAudienceOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAudience(options = {}) {
    return this._op('deleteTiktokAudience', options);
  }

  /**
   * Estimate the audience size of a TikTok targeting.
   *
   * Estimated audience size of an ad group targeting (`/ad/audience_size/estimate/`). Changes nothing. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740302379236353
   *
   * `POST /api/uploadposts/ads/tiktok/adgroups/audience-estimate`
   * @param {EstimateTiktokAdsAudienceSizeOptions} options
   * @returns {Promise<Object>}
   */
  async estimateTiktokAdsAudienceSize(options = {}) {
    return this._op('estimateTiktokAdsAudienceSize', options);
  }

  /**
   * Update the budgets of several TikTok ad groups.
   *
   * Updates the budget (and scheduled budget) of several ad groups at once (`/adgroup/budget/update/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739591133130817
   *
   * `POST /api/uploadposts/ads/tiktok/adgroups/budgets`
   * @param {UpdateTiktokAdsAdgroupBudgetsOptions} [options]
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsAdgroupBudgets(options = {}) {
    return this._op('updateTiktokAdsAdgroupBudgets', options);
  }

  /**
   * TikTok ad group quota.
   *
   * Total and used ad group quota of the ad account (`/adgroup/quota/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1768463039162369
   *
   * `GET /api/uploadposts/ads/tiktok/adgroups/quota`
   * @param {GetTiktokAdsAdgroupQuotaOptions} [options]
   * @returns {Promise<Object>}
   */
  async getTiktokAdsAdgroupQuota(options = {}) {
    return this._op('getTiktokAdsAdgroupQuota', options);
  }

  /**
   * List apps.
   *
   * Mobile apps of the ad account. Maps to TikTok's `/app/list/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740859313270786)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/apps`
   * @param {ListTiktokAdsAppsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsApps(options = {}) {
    return this._op('listTiktokAdsApps', options);
  }

  /**
   * Create an app.
   *
   * Registers a mobile app (App Store / Google Play `download_url`) for app events and App Promotion. Maps to TikTok's `/app/create/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740859280958466)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/apps`
   * @param {CreateTiktokAdsAppOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsApp(options = {}) {
    return this._op('createTiktokAdsApp', options);
  }

  /**
   * Get an app.
   *
   * Details of a mobile app. Maps to TikTok's `/app/info/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740859272887297)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/apps/{app_id}`
   * @param {GetTiktokAdsAppOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsApp(options = {}) {
    return this._op('getTiktokAdsApp', options);
  }

  /**
   * Update an app.
   *
   * Changes a mobile app (download URL, measurement partner, tracking URLs, retargeting). Maps to TikTok's `/app/update/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740859300069378)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `PATCH /api/uploadposts/ads/tiktok/apps/{app_id}`
   * @param {UpdateTiktokAdsAppOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsApp(options = {}) {
    return this._op('updateTiktokAdsApp', options);
  }

  /**
   * Optimization events of an app.
   *
   * Conversion events an app can optimize for (TikTok's `/app/optimization_event/`, [reference](https://business-api.tiktok.com/portal/docs?id=1740859338750977)), or its retargeting events with `retargeting=true` (`/app/optimization_event/retargeting/`).
   *
   * `GET /api/uploadposts/ads/tiktok/apps/{app_id}/optimization-events`
   * @param {ListTiktokAdsAppOptimizationEventsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsAppOptimizationEvents(options = {}) {
    return this._op('listTiktokAdsAppOptimizationEvents', options);
  }

  /**
   * Attribution sources of an app.
   *
   * Attribution and data sources available for an app. Maps to TikTok's `/tool/available/attribution_source/` ([reference](https://business-api.tiktok.com/portal/docs?id=1870952425111618)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/attribution/sources`
   * @param {GetTiktokAdsAttributionSourcesOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsAttributionSources(options = {}) {
    return this._op('getTiktokAdsAttributionSources', options);
  }

  /**
   * Attribution windows.
   *
   * Valid attribution windows and event counts for the given campaign settings. Maps to TikTok's `/tool/attribution_window/` ([reference](https://business-api.tiktok.com/portal/docs?id=1883468133339138)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/attribution/windows`
   * @param {GetTiktokAdsAttributionWindowsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsAttributionWindows(options = {}) {
    return this._op('getTiktokAdsAttributionWindows', options);
  }

  /**
   * List TikTok campaign labels.
   *
   * Campaign labels of the ad account (`/campaign_label/get/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1851286489283585
   *
   * `GET /api/uploadposts/ads/tiktok/campaign-labels`
   * @param {ListTiktokAdsCampaignLabelsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsCampaignLabels(options = {}) {
    return this._op('listTiktokAdsCampaignLabels', options);
  }

  /**
   * Status of a TikTok campaign copy task.
   *
   * Status and result of a campaign copy task (`/campaign/copy/task/check/`): `task.task_status` `RUNNING`, `SUCCESS` or `FAILURE`; `task.task_result.campaign_id` is the new campaign. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1788434463507458
   *
   * `GET /api/uploadposts/ads/tiktok/campaigns/copy-tasks/{task_id}`
   * @param {GetTiktokAdsCampaignCopyTaskOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCampaignCopyTask(options = {}) {
    return this._op('getTiktokAdsCampaignCopyTask', options);
  }

  /**
   * TikTok campaign, ad group, ad and split-test quotas.
   *
   * Quotas of the ad account (`/campaign/quota/info/`; the deprecated `/campaign/quota/get/` is reachable through the gateway). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1752256376677378
   *
   * `GET /api/uploadposts/ads/tiktok/campaigns/quota`
   * @param {GetTiktokAdsCampaignQuotaOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCampaignQuota(options = {}) {
    return this._op('getTiktokAdsCampaignQuota', options);
  }

  /**
   * Copy a TikTok campaign.
   *
   * Starts an asynchronous copy of the campaign (`/campaign/copy/task/create/`); poll `GET /uploadposts/ads/tiktok/campaigns/copy-tasks/{task_id}`. The new campaign is created paused (`operation_status: DISABLE`) unless you send `operation_status`. TikTok's `request_id` (a 64-bit integer string) is generated when you do not send it (derived from `idempotency_key` when given, so a retry reuses it). If some ad groups cannot be copied, TikTok creates no task: `400` with TikTok's `adgroup_error_list` in `details`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1788434394151938
   *
   * `POST /api/uploadposts/ads/tiktok/campaigns/{campaign_id}/copy`
   * @param {CopyTiktokAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async copyTiktokAdsCampaign(options = {}) {
    return this._op('copyTiktokAdsCampaign', options);
  }

  /**
   * Create a TikTok Ads change log task.
   *
   * Starts an export of the change history (who changed what and when) of the ad account. Poll `GET /change-log/tasks/{task_id}`, then download it.
   *
   * `POST /api/uploadposts/ads/tiktok/change-log/tasks`
   * @param {CreateTiktokAdsChangeLogTaskOptions} [options]
   * @returns {Promise<Object>}
   */
  async createTiktokAdsChangeLogTask(options = {}) {
    return this._op('createTiktokAdsChangeLogTask', options);
  }

  /**
   * Status of a TikTok Ads change log task.
   *
   * `task.status`: `PROCESSING`, `SUCCESS` or `FAILED`.
   *
   * `GET /api/uploadposts/ads/tiktok/change-log/tasks/{task_id}`
   * @param {GetTiktokAdsChangeLogTaskOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsChangeLogTask(options = {}) {
    return this._op('getTiktokAdsChangeLogTask', options);
  }

  /**
   * Download a TikTok Ads change log.
   *
   * A finished task answers the CSV file (`Content-Disposition: attachment`). With `format=json`, a task not finished yet, or a `changelog` Upload-Post cannot read: JSON with TikTok's `changelog` text, plus `csv` and `file_name` when readable.
   *
   * `GET /api/uploadposts/ads/tiktok/change-log/tasks/{task_id}/download`
   * @param {DownloadTiktokAdsChangeLogTaskOptions} options
   * @returns {Promise<Object|Buffer|string>} The JSON answer, or the file (a Buffer; a string for a text file)
   */
  async downloadTiktokAdsChangeLogTask(options = {}) {
    return this._op('downloadTiktokAdsChangeLogTask', options);
  }

  /**
   * List CRM event sets.
   *
   * CRM event sets of the ad account (lead events from a CRM). Maps to TikTok's `/crm/list/` ([reference](https://business-api.tiktok.com/portal/docs?id=1780896521680898)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/crm-event-sets`
   * @param {ListTiktokAdsCrmEventSetsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsCrmEventSets(options = {}) {
    return this._op('listTiktokAdsCrmEventSets', options);
  }

  /**
   * Create a CRM event set.
   *
   * Creates a CRM event set to report lead events from a CRM. Maps to TikTok's `/crm/create/` ([reference](https://business-api.tiktok.com/portal/docs?id=1861366342223874)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/crm-event-sets`
   * @param {CreateTiktokAdsCrmEventSetOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsCrmEventSet(options = {}) {
    return this._op('createTiktokAdsCrmEventSet', options);
  }

  /**
   * List custom conversions.
   *
   * Custom conversions of an event source (pixel). Maps to TikTok's `/custom_conversion/list/` ([reference](https://business-api.tiktok.com/portal/docs?id=1842225174460673)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/custom-conversions`
   * @param {ListTiktokAdsCustomConversionsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsCustomConversions(options = {}) {
    return this._op('listTiktokAdsCustomConversions', options);
  }

  /**
   * Create a custom conversion.
   *
   * Creates a custom conversion (an event of an event source filtered by `rules`). Maps to TikTok's `/custom_conversion/create/` ([reference](https://business-api.tiktok.com/portal/docs?id=1842225226006530)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/custom-conversions`
   * @param {CreateTiktokAdsCustomConversionOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsCustomConversion(options = {}) {
    return this._op('createTiktokAdsCustomConversion', options);
  }

  /**
   * Get a custom conversion.
   *
   * Details of a custom conversion. Maps to TikTok's `/custom_conversion/get/` ([reference](https://business-api.tiktok.com/portal/docs?id=1842225206555074)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/custom-conversions/{custom_conversion_id}`
   * @param {GetTiktokAdsCustomConversionOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCustomConversion(options = {}) {
    return this._op('getTiktokAdsCustomConversion', options);
  }

  /**
   * Update a custom conversion.
   *
   * Renames a custom conversion or changes its description. Maps to TikTok's `/custom_conversion/update/` ([reference](https://business-api.tiktok.com/portal/docs?id=1842225247176705)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `PATCH /api/uploadposts/ads/tiktok/custom-conversions/{custom_conversion_id}`
   * @param {UpdateTiktokAdsCustomConversionOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsCustomConversion(options = {}) {
    return this._op('updateTiktokAdsCustomConversion', options);
  }

  /**
   * Delete a custom conversion.
   *
   * Deletes a custom conversion. Needs `confirm: true`. Maps to TikTok's `/custom_conversion/delete/` ([reference](https://business-api.tiktok.com/portal/docs?id=1842225270315074)): parameters keep TikTok's names and types; the ad account is added by Upload-Post. Deletions cannot be undone.
   *
   * `POST /api/uploadposts/ads/tiktok/custom-conversions/{custom_conversion_id}/delete`
   * @param {DeleteTiktokAdsCustomConversionOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsCustomConversion(options = {}) {
    return this._op('deleteTiktokAdsCustomConversion', options);
  }

  /**
   * TikTok Ads diagnoses of ad groups.
   *
   * TikTok's suggestions per ad group (bid and budget, creative, event tracking...). `diagnoses`: TikTok's `results`.
   *
   * `GET /api/uploadposts/ads/tiktok/diagnoses`
   * @param {GetTiktokAdsDiagnosesOptions} [options]
   * @returns {Promise<Object>}
   */
  async getTiktokAdsDiagnoses(options = {}) {
    return this._op('getTiktokAdsDiagnoses', options);
  }

  /**
   * TikTok Ads Search Ads campaign health.
   *
   * Search Ads health diagnosis (bid and budget, keyword relevance, search volume) of an ad group or ads.
   *
   * `GET /api/uploadposts/ads/tiktok/diagnoses/search-health`
   * @param {GetTiktokAdsSearchHealthOptions} [options]
   * @returns {Promise<Object>}
   */
  async getTiktokAdsSearchHealth(options = {}) {
    return this._op('getTiktokAdsSearchHealth', options);
  }

  /**
   * Report events (Events API 2.0).
   *
   * Reports web, app, offline or CRM conversion events to TikTok (TikTok's `/event/track/`, [reference](https://business-api.tiktok.com/portal/docs?id=1771101303285761)). Customer identifiers sent in clear are hashed with SHA-256 by Upload-Post before they leave; event payloads are never logged or stored. Reporting App events through Events API 2.0 is an allowlist feature of TikTok. Events API 1.0 (`pixel/track`, `pixel/batch`, `app/track`, `app/batch`, `offline/track`, `offline/batch`) is available through `POST /uploadposts/ads/tiktok/api/{endpoint}` with the same hashing.
   *
   * `POST /api/uploadposts/ads/tiktok/events`
   * @param {ReportTiktokAdsEventsOptions} options
   * @returns {Promise<Object>}
   */
  async reportTiktokAdsEvents(options = {}) {
    return this._op('reportTiktokAdsEvents', options);
  }

  /**
   * Music authorization of a TikTok post.
   *
   * Whether the music of a TikTok post can be used in ads in some locations and dates (`/identity/music/authorization/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740218495869954
   *
   * `GET /api/uploadposts/ads/tiktok/identities/music-authorization`
   * @param {GetTiktokAdsMusicAuthorizationOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsMusicAuthorization(options = {}) {
    return this._op('getTiktokAdsMusicAuthorization', options);
  }

  /**
   * Get a TikTok identity.
   *
   * Details of an identity (`/identity/info/`; `identity_type` required). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740218453385217
   *
   * `GET /api/uploadposts/ads/tiktok/identities/{identity_id}`
   * @param {GetTiktokAdsIdentityOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsIdentity(options = {}) {
    return this._op('getTiktokAdsIdentity', options);
  }

  /**
   * Delete a TikTok custom identity.
   *
   * Deletes a custom identity (`/identity/delete/`). Cannot be undone: send `confirm: true`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1759155939236865
   *
   * `POST /api/uploadposts/ads/tiktok/identities/{identity_id}/delete`
   * @param {DeleteTiktokAdsIdentityOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsIdentity(options = {}) {
    return this._op('deleteTiktokAdsIdentity', options);
  }

  /**
   * LIVE videos of a TikTok identity.
   *
   * LIVE videos of an identity, for LIVE ads (`/identity/live/get/`; page with `cursor`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1785238052792321
   *
   * `GET /api/uploadposts/ads/tiktok/identities/{identity_id}/lives`
   * @param {ListTiktokAdsIdentityLivesOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsIdentityLives(options = {}) {
    return this._op('listTiktokAdsIdentityLives', options);
  }

  /**
   * List message event sets (click to message).
   *
   * Message event sets of a messaging app account, for click-to-message ads. Maps to TikTok's `/ctm/message_event_set/get/` ([reference](https://business-api.tiktok.com/portal/docs?id=1816979158055937)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/message-event-sets`
   * @param {ListTiktokAdsMessageEventSetsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsMessageEventSets(options = {}) {
    return this._op('listTiktokAdsMessageEventSets', options);
  }

  /**
   * History of TikTok MMM data requests.
   *
   * `requests`: TikTok's `historical_requests`, each JSON string decoded (and its `Message`), field names unchanged.
   *
   * `GET /api/uploadposts/ads/tiktok/mmm/requests`
   * @param {ListTiktokAdsMmmRequestsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsMmmRequests(options = {}) {
    return this._op('listTiktokAdsMmmRequests', options);
  }

  /**
   * Request TikTok Media Mix Modeling data.
   *
   * Asks TikTok for MMM data of the ad account (processing can take up to 24 hours). `advertiser_ids` defaults to the chosen ad account and may only list ad accounts reachable with the same connection.
   *
   * `POST /api/uploadposts/ads/tiktok/mmm/requests`
   * @param {CreateTiktokAdsMmmRequestOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsMmmRequest(options = {}) {
    return this._op('createTiktokAdsMmmRequest', options);
  }

  /**
   * Status of a TikTok MMM data request.
   *
   * `request.status`: `request received`, `in progress`, `completed - ready for download` or `failed` (with `message`).
   *
   * `GET /api/uploadposts/ads/tiktok/mmm/requests/{mmm_request_id}`
   * @param {GetTiktokAdsMmmRequestOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsMmmRequest(options = {}) {
    return this._op('getTiktokAdsMmmRequest', options);
  }

  /**
   * Download TikTok MMM data.
   *
   * TikTok's `download_url` of the compressed CSV (valid for seven days; call again for a new one). With `stream=true` the file itself, only when TikTok serves it from its own hosts.
   *
   * `GET /api/uploadposts/ads/tiktok/mmm/requests/{mmm_request_id}/download`
   * @param {DownloadTiktokAdsMmmRequestOptions} options
   * @returns {Promise<Object|Buffer|string>} The JSON answer, or the file (a Buffer; a string for a text file)
   */
  async downloadTiktokAdsMmmRequest(options = {}) {
    return this._op('downloadTiktokAdsMmmRequest', options);
  }

  /**
   * List TikTok Search Ads negative keywords.
   *
   * Negative keywords of a campaign or ad group (`/search_ad/negative_keyword/get/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1775104887052289
   *
   * `GET /api/uploadposts/ads/tiktok/negative-keywords`
   * @param {ListTiktokAdsNegativeKeywordsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsNegativeKeywords(options = {}) {
    return this._op('listTiktokAdsNegativeKeywords', options);
  }

  /**
   * Add TikTok Search Ads negative keywords.
   *
   * Adds negative keywords to campaigns or ad groups (`/search_ad/negative_keyword/add/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1775104895291393
   *
   * `POST /api/uploadposts/ads/tiktok/negative-keywords`
   * @param {AddTiktokAdsNegativeKeywordsOptions} options
   * @returns {Promise<Object>}
   */
  async addTiktokAdsNegativeKeywords(options = {}) {
    return this._op('addTiktokAdsNegativeKeywords', options);
  }

  /**
   * Update a TikTok Search Ads negative keyword.
   *
   * Replaces a negative keyword (`/search_ad/negative_keyword/update/`); `result.new_keyword_id` is the new id. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1775104902283266
   *
   * `PATCH /api/uploadposts/ads/tiktok/negative-keywords`
   * @param {UpdateTiktokAdsNegativeKeywordOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsNegativeKeyword(options = {}) {
    return this._op('updateTiktokAdsNegativeKeyword', options);
  }

  /**
   * Delete TikTok Search Ads negative keywords.
   *
   * Deletes negative keywords of a campaign or ad group (`/search_ad/negative_keyword/delete/`). Cannot be undone: send `confirm: true`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1775104910010369
   *
   * `POST /api/uploadposts/ads/tiktok/negative-keywords/delete`
   * @param {DeleteTiktokAdsNegativeKeywordsOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsNegativeKeywords(options = {}) {
    return this._op('deleteTiktokAdsNegativeKeywords', options);
  }

  /**
   * Download TikTok Search Ads negative keywords.
   *
   * The negative keywords of a campaign or ad group as an xlsx file (`/search_ad/negative_keyword/download/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1775104916876290
   *
   * `GET /api/uploadposts/ads/tiktok/negative-keywords/download`
   * @param {DownloadTiktokAdsNegativeKeywordsOptions} options
   * @returns {Promise<Buffer>} The file
   */
  async downloadTiktokAdsNegativeKeywords(options = {}) {
    return this._op('downloadTiktokAdsNegativeKeywords', options);
  }

  /**
   * List offline event sets.
   *
   * Offline event sets of the ad account (in-store conversions). Maps to TikTok's `/offline/get/` ([reference](https://business-api.tiktok.com/portal/docs?id=1765596808589313)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/offline-event-sets`
   * @param {ListTiktokAdsOfflineEventSetsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsOfflineEventSets(options = {}) {
    return this._op('listTiktokAdsOfflineEventSets', options);
  }

  /**
   * Create an offline event set.
   *
   * Creates an offline event set to report in-store conversions. Maps to TikTok's `/offline/create/` ([reference](https://business-api.tiktok.com/portal/docs?id=1758427576470529)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/offline-event-sets`
   * @param {CreateTiktokAdsOfflineEventSetOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsOfflineEventSet(options = {}) {
    return this._op('createTiktokAdsOfflineEventSet', options);
  }

  /**
   * Update an offline event set.
   *
   * Renames an offline event set or changes `auto_tracking`. Maps to TikTok's `/offline/update/` ([reference](https://business-api.tiktok.com/portal/docs?id=1765596741157889)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `PATCH /api/uploadposts/ads/tiktok/offline-event-sets/{event_set_id}`
   * @param {UpdateTiktokAdsOfflineEventSetOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsOfflineEventSet(options = {}) {
    return this._op('updateTiktokAdsOfflineEventSet', options);
  }

  /**
   * Delete an offline event set.
   *
   * Deletes an offline event set. Needs `confirm: true`. Maps to TikTok's `/offline/delete/` ([reference](https://business-api.tiktok.com/portal/docs?id=1765596790860802)): parameters keep TikTok's names and types; the ad account is added by Upload-Post. Deletions cannot be undone.
   *
   * `POST /api/uploadposts/ads/tiktok/offline-event-sets/{event_set_id}/delete`
   * @param {DeleteTiktokAdsOfflineEventSetOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsOfflineEventSet(options = {}) {
    return this._op('deleteTiktokAdsOfflineEventSet', options);
  }

  /**
   * Instant Page events.
   *
   * Optimization events available for Instant Pages by objective and optimization goal. Maps to TikTok's `/pixel/instant_page/event/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740898639412226)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/pixels/instant-page-events`
   * @param {ListTiktokAdsInstantPageEventsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsInstantPageEvents(options = {}) {
    return this._op('listTiktokAdsInstantPageEvents', options);
  }

  /**
   * Update a pixel.
   *
   * Renames a pixel and changes its matching settings (advanced matching, first-party cookies, expanded data sharing). Maps to TikTok's `/pixel/update/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740858799524865)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `PATCH /api/uploadposts/ads/tiktok/pixels/{pixel_id}`
   * @param {UpdateTiktokAdsPixelOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsPixel(options = {}) {
    return this._op('updateTiktokAdsPixel', options);
  }

  /**
   * Create pixel events.
   *
   * Creates conversion events (`pixel_events`) on the pixel. Maps to TikTok's `/pixel/event/create/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740858807646209)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/pixels/{pixel_id}/events`
   * @param {CreateTiktokAdsPixelEventsOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsPixelEvents(options = {}) {
    return this._op('createTiktokAdsPixelEvents', options);
  }

  /**
   * Update a pixel event.
   *
   * Updates one event of the pixel (`event_id` and `event_name` in the body; TikTok identifies the event by `event_id`). Maps to TikTok's `/pixel/event/update/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740858823774210)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `PATCH /api/uploadposts/ads/tiktok/pixels/{pixel_id}/events`
   * @param {UpdateTiktokAdsPixelEventOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsPixelEvent(options = {}) {
    return this._op('updateTiktokAdsPixelEvent', options);
  }

  /**
   * Delete a pixel event.
   *
   * Deletes one event of the pixel (`event_id` in the body). Needs `confirm: true`. Maps to TikTok's `/pixel/event/delete/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740858862104578)): parameters keep TikTok's names and types; the ad account is added by Upload-Post. Deletions cannot be undone.
   *
   * `POST /api/uploadposts/ads/tiktok/pixels/{pixel_id}/events/delete`
   * @param {DeleteTiktokAdsPixelEventOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsPixelEvent(options = {}) {
    return this._op('deleteTiktokAdsPixelEvent', options);
  }

  /**
   * Pixel event statistics.
   *
   * Event counts of the pixel (attributed, browser and server events) for `date_range` (JSON object `{"start_date":"YYYY-MM-DD","end_date":"YYYY-MM-DD"}`). Maps to TikTok's `/pixel/event/stats/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740858904557570)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/pixels/{pixel_id}/stats`
   * @param {GetTiktokAdsPixelStatsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsPixelStats(options = {}) {
    return this._op('getTiktokAdsPixelStats', options);
  }

  /**
   * Create a TikTok Reach & Frequency ad group.
   *
   * Creates a Reach & Frequency ad group, which books a reservation order (`/adgroup/rf/create/`). It commits ad spend: it needs `confirm: true` and is switched off in Upload-Post for now (`403 tiktok_ads_spend_ops_disabled`). TikTok's `request_id` is generated when you do not send it. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738235338194945
   *
   * `POST /api/uploadposts/ads/tiktok/reach-frequency/adgroups`
   * @param {CreateTiktokAdsReachFrequencyAdgroupOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsReachFrequencyAdgroup(options = {}) {
    return this._op('createTiktokAdsReachFrequencyAdgroup', options);
  }

  /**
   * Estimates of TikTok Reach & Frequency ad groups.
   *
   * Estimated delivery of existing Reach & Frequency ad groups (`/adgroup/rf/estimated/info/`; `adgroup_ids` JSON-encoded). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740489551354881
   *
   * `GET /api/uploadposts/ads/tiktok/reach-frequency/adgroups/estimates`
   * @param {GetTiktokAdsReachFrequencyEstimatesOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsReachFrequencyEstimates(options = {}) {
    return this._op('getTiktokAdsReachFrequencyEstimates', options);
  }

  /**
   * Update a TikTok Reach & Frequency ad group.
   *
   * Updates a Reach & Frequency ad group and its order (`/adgroup/rf/update/`). It can change committed spend: it needs `confirm: true` and is switched off in Upload-Post for now (`403 tiktok_ads_spend_ops_disabled`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738235402874882
   *
   * `PATCH /api/uploadposts/ads/tiktok/reach-frequency/adgroups/{adgroup_id}`
   * @param {UpdateTiktokAdsReachFrequencyAdgroupOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsReachFrequencyAdgroup(options = {}) {
    return this._op('updateTiktokAdsReachFrequencyAdgroup', options);
  }

  /**
   * TikTok Reach & Frequency contract.
   *
   * Whether the ad account has a valid Reach & Frequency contract for a date (`/rf/contract/query/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740489855138818
   *
   * `GET /api/uploadposts/ads/tiktok/reach-frequency/contracts`
   * @param {GetTiktokAdsReachFrequencyContractOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsReachFrequencyContract(options = {}) {
    return this._op('getTiktokAdsReachFrequencyContract', options);
  }

  /**
   * Estimate TikTok Reach & Frequency inventory.
   *
   * Estimated reach, impressions and cost of a Reach & Frequency buy (`/rf/inventory/estimate/`). Changes nothing; object parameters (`audience_info`) go JSON-encoded in the query. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738235487941633
   *
   * `GET /api/uploadposts/ads/tiktok/reach-frequency/estimate`
   * @param {EstimateTiktokAdsReachFrequencyOptions} options
   * @returns {Promise<Object>}
   */
  async estimateTiktokAdsReachFrequency(options = {}) {
    return this._op('estimateTiktokAdsReachFrequency', options);
  }

  /**
   * Cancel TikTok Reach & Frequency orders.
   *
   * Withdraws the reservation orders of Reach & Frequency ad groups and stops their delivery (`/rf/order/cancel/`). It changes committed spend: it needs `confirm: true` and is switched off in Upload-Post for now (`403 tiktok_ads_spend_ops_disabled`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740489099367425
   *
   * `POST /api/uploadposts/ads/tiktok/reach-frequency/orders/cancel`
   * @param {CancelTiktokAdsReachFrequencyOrdersOptions} options
   * @returns {Promise<Object>}
   */
  async cancelTiktokAdsReachFrequencyOrders(options = {}) {
    return this._op('cancelTiktokAdsReachFrequencyOrders', options);
  }

  /**
   * TikTok Reach & Frequency delivery time zones.
   *
   * Delivery time zones of regions for Reach & Frequency (`/rf/delivery/timezone/`; `region_codes` JSON-encoded). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740490147129345
   *
   * `GET /api/uploadposts/ads/tiktok/reach-frequency/timezones`
   * @param {GetTiktokAdsReachFrequencyTimezonesOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsReachFrequencyTimezones(options = {}) {
    return this._op('getTiktokAdsReachFrequencyTimezones', options);
  }

  /**
   * TikTok Ads benchmarks of your ads.
   *
   * How your ads compare with similar ads (Creative Insights). Cached for a few minutes per ad account and query.
   *
   * `GET /api/uploadposts/ads/tiktok/reports/ad-benchmarks`
   * @param {GetTiktokAdsAdBenchmarksOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsAdBenchmarks(options = {}) {
    return this._op('getTiktokAdsAdBenchmarks', options);
  }

  /**
   * TikTok Ads bid protection statuses.
   *
   * Bid protection (compensation) status of campaigns or ad groups.
   *
   * `GET /api/uploadposts/ads/tiktok/reports/bid-protection`
   * @param {GetTiktokAdsBidProtectionOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsBidProtection(options = {}) {
    return this._op('getTiktokAdsBidProtection', options);
  }

  /**
   * TikTok Ads bid protection history.
   *
   * Bid protection records of campaigns or ad groups in a date range.
   *
   * `GET /api/uploadposts/ads/tiktok/reports/bid-protection/history`
   * @param {GetTiktokAdsBidProtectionHistoryOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsBidProtectionHistory(options = {}) {
    return this._op('getTiktokAdsBidProtectionHistory', options);
  }

  /**
   * TikTok Ads creative report.
   *
   * Basic and Video Insights metrics per video or image creative. Cached for a few minutes per ad account and query.
   *
   * `GET /api/uploadposts/ads/tiktok/reports/creative`
   * @param {GetTiktokAdsCreativeReportOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCreativeReport(options = {}) {
    return this._op('getTiktokAdsCreativeReport', options);
  }

  /**
   * TikTok Ads creative fatigue detection.
   *
   * Whether the creatives of an ad group show fatigue. `adgroup_id` and `ad_material_ids` are required. Cached for a few minutes per ad account and query.
   *
   * `GET /api/uploadposts/ads/tiktok/reports/creative-fatigue`
   * @param {GetTiktokAdsCreativeFatigueOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCreativeFatigue(options = {}) {
    return this._op('getTiktokAdsCreativeFatigue', options);
  }

  /**
   * TikTok Ads GMV Max campaign report.
   *
   * Report of GMV Max (TikTok Shop) campaigns. `total_metrics` only with `enable_total_metrics=true`. Cached for a few minutes per ad account and query.
   *
   * `GET /api/uploadposts/ads/tiktok/reports/gmv-max`
   * @param {GetTiktokAdsGmvMaxReportOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsGmvMaxReport(options = {}) {
    return this._op('getTiktokAdsGmvMaxReport', options);
  }

  /**
   * TikTok Ads Upgraded Smart+ creative overview report.
   *
   * Creative overview report of Upgraded Smart+ campaigns. Cached for a few minutes per ad account and query.
   *
   * `GET /api/uploadposts/ads/tiktok/reports/smart-plus`
   * @param {GetTiktokAdsSmartPlusReportOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsSmartPlusReport(options = {}) {
    return this._op('getTiktokAdsSmartPlusReport', options);
  }

  /**
   * TikTok Ads Upgraded Smart+ creative breakdown report.
   *
   * Creative breakdown report of Upgraded Smart+ campaigns. Cached for a few minutes per ad account and query.
   *
   * `GET /api/uploadposts/ads/tiktok/reports/smart-plus/breakdown`
   * @param {GetTiktokAdsSmartPlusBreakdownOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsSmartPlusBreakdown(options = {}) {
    return this._op('getTiktokAdsSmartPlusBreakdown', options);
  }

  /**
   * Create an asynchronous TikTok Ads report task.
   *
   * Starts a report TikTok builds in the background (large date ranges, many dimensions). Poll `GET /reports/tasks/{task_id}` until `status` is `SUCCESS`, then download it.
   *
   * `POST /api/uploadposts/ads/tiktok/reports/tasks`
   * @param {CreateTiktokAdsReportTaskOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsReportTask(options = {}) {
    return this._op('createTiktokAdsReportTask', options);
  }

  /**
   * Status of a TikTok Ads report task.
   *
   * `task.status`: TikTok's status of the task (`QUEUING`, `PROCESSING`, `SUCCESS`, `FAILED`, `CANCELED`...).
   *
   * `GET /api/uploadposts/ads/tiktok/reports/tasks/{task_id}`
   * @param {GetTiktokAdsReportTaskOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsReportTask(options = {}) {
    return this._op('getTiktokAdsReportTask', options);
  }

  /**
   * Cancel a TikTok Ads report task.
   *
   * Cancels a task that has not finished.
   *
   * `POST /api/uploadposts/ads/tiktok/reports/tasks/{task_id}/cancel`
   * @param {CancelTiktokAdsReportTaskOptions} options
   * @returns {Promise<Object>}
   */
  async cancelTiktokAdsReportTask(options = {}) {
    return this._op('cancelTiktokAdsReportTask', options);
  }

  /**
   * Download a TikTok Ads report task.
   *
   * Tasks created with `output_format` `CSV_STRING` (TikTok's default) answer the CSV file itself (`Content-Disposition: attachment`). `CSV_DOWNLOAD` / `XLSX_DOWNLOAD` tasks answer TikTok's `download_url` (valid for about 1 hour; call again for a new one), or the file itself with `stream=true`.
   *
   * `GET /api/uploadposts/ads/tiktok/reports/tasks/{task_id}/download`
   * @param {DownloadTiktokAdsReportTaskOptions} options
   * @returns {Promise<Object|Buffer|string>} The JSON answer, or the file (a Buffer; a string for a text file)
   */
  async downloadTiktokAdsReportTask(options = {}) {
    return this._op('downloadTiktokAdsReportTask', options);
  }

  /**
   * TikTok Ads in-second video performance.
   *
   * Second-by-second retention of video ads (Creative Insights). Cached for a few minutes per ad account and query.
   *
   * `GET /api/uploadposts/ads/tiktok/reports/video-performance`
   * @param {GetTiktokAdsVideoPerformanceOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsVideoPerformance(options = {}) {
    return this._op('getTiktokAdsVideoPerformance', options);
  }

  /**
   * TikTok Ads review info (why an ad was rejected).
   *
   * Review status, rejection reasons and suggestions. One TikTok operation per `level`: `adgroup` → `GET /adgroup/review_info/` (`adgroup_ids`); `ad` → `GET /ad/review_info/` (`ad_ids`); `smart_plus_ad` → `GET /smart_plus/ad/review_info/` (`smart_plus_ad_ids`); `smart_plus_material` → `GET /smart_plus/material/review_info/` (`ad_material_ids`). `review_info`: TikTok's `data`, unchanged. Parameters keep TikTok's names.
   *
   * `GET /api/uploadposts/ads/tiktok/reviews`
   * @param {GetTiktokAdsReviewsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsReviews(options = {}) {
    return this._op('getTiktokAdsReviews', options);
  }

  /**
   * Appeal a TikTok Ads review rejection.
   *
   * Asks TikTok to review a rejected ad group (`level=adgroup` → `POST /adgroup/appeal/`) or Upgraded Smart+ ad (`level=smart_plus_ad` → `POST /smart_plus/ad/appeal/`) again. Parameters keep TikTok's names.
   *
   * `POST /api/uploadposts/ads/tiktok/reviews/appeal`
   * @param {AppealTiktokAdsReviewOptions} [options]
   * @returns {Promise<Object>}
   */
  async appealTiktokAdsReview(options = {}) {
    return this._op('appealTiktokAdsReview', options);
  }

  /**
   * TikTok Search Ads keyword ideas.
   *
   * Keyword ideas with search volume (`/tool/search_keyword/keyword_idea/`; `keywords` JSON-encoded). Cached for a while. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1855460985594881
   *
   * `GET /api/uploadposts/ads/tiktok/search-keywords/ideas`
   * @param {GetTiktokAdsSearchKeywordIdeasOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsSearchKeywordIdeas(options = {}) {
    return this._op('getTiktokAdsSearchKeywordIdeas', options);
  }

  /**
   * Recommended TikTok Search Ads keywords.
   *
   * Keyword recommendations for Search Ads (`/tool/search_keyword/recommend/`; list parameters JSON-encoded). Cached for a while. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1838630375757825
   *
   * `GET /api/uploadposts/ads/tiktok/search-keywords/recommendations`
   * @param {RecommendTiktokAdsSearchKeywordsOptions} options
   * @returns {Promise<Object>}
   */
  async recommendTiktokAdsSearchKeywords(options = {}) {
    return this._op('recommendTiktokAdsSearchKeywords', options);
  }

  /**
   * TikTok series of an identity.
   *
   * Series (paid collections) of a TikTok identity (`/identity/native_series/get/`; page with `cursor`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1863332009162754
   *
   * `GET /api/uploadposts/ads/tiktok/series`
   * @param {ListTiktokAdsSeriesOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsSeries(options = {}) {
    return this._op('listTiktokAdsSeries', options);
  }

  /**
   * Get Smart Creative materials.
   *
   * Smart Creative (Automated Creative Optimization) combines the materials of an ad group (videos, images, titles, calls to action) into ads. Materials of the ad groups in `adgroup_ids`.
   *
   * `GET /api/uploadposts/ads/tiktok/smart-creative`
   * @param {ListTiktokAdsSmartCreativeOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsSmartCreative(options = {}) {
    return this._op('listTiktokAdsSmartCreative', options);
  }

  /**
   * Create Smart Creative ads.
   *
   * Smart Creative (Automated Creative Optimization) combines the materials of an ad group (videos, images, titles, calls to action) into ads. TikTok has no status field here: the ad group's status decides whether they deliver (ad groups created through Upload-Post start paused).
   *
   * `POST /api/uploadposts/ads/tiktok/smart-creative`
   * @param {CreateTiktokAdsSmartCreativeOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsSmartCreative(options = {}) {
    return this._op('createTiktokAdsSmartCreative', options);
  }

  /**
   * Update Smart Creative materials.
   *
   * Updates the materials of an ad group's Smart Creative ads (`patch_update: true` adds to the existing ones).
   *
   * `PATCH /api/uploadposts/ads/tiktok/smart-creative`
   * @param {UpdateTiktokAdsSmartCreativeOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsSmartCreative(options = {}) {
    return this._op('updateTiktokAdsSmartCreative', options);
  }

  /**
   * Enable or disable a Smart Creative material.
   *
   * Turns one material of an ad group on (`ENABLE`) or off (`DISABLE`).
   *
   * `POST /api/uploadposts/ads/tiktok/smart-creative/materials/status`
   * @param {UpdateTiktokAdsSmartCreativeMaterialStatusOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsSmartCreativeMaterialStatus(options = {}) {
    return this._op('updateTiktokAdsSmartCreativeMaterialStatus', options);
  }

  /**
   * List Upgraded Smart+ ad groups.
   *
   * Lists the Upgraded Smart+ ad groups of the ad account (TikTok's `filtering`, `fields`, `page`, `page_size`).
   *
   * `GET /api/uploadposts/ads/tiktok/smart-plus/adgroups`
   * @param {ListTiktokAdsSmartPlusAdgroupsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsSmartPlusAdgroups(options = {}) {
    return this._op('listTiktokAdsSmartPlusAdgroups', options);
  }

  /**
   * Create an Upgraded Smart+ ad group.
   *
   * Creates an ad group in an Upgraded Smart+ campaign (targeting in `targeting_spec`). Created **paused** (`operation_status: DISABLE`) unless you send `operation_status`: nothing starts spending by default. `request_id` (TikTok's idempotency id, a string of a 64-bit integer) is optional here: Upload-Post generates one, derived from `idempotency_key` when you send it.
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/adgroups`
   * @param {CreateTiktokAdsSmartPlusAdgroupOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsSmartPlusAdgroup(options = {}) {
    return this._op('createTiktokAdsSmartPlusAdgroup', options);
  }

  /**
   * Update the budgets of Upgraded Smart+ ad groups.
   *
   * Sets new budgets (`budget`) or scheduled budget changes (`scheduled_budget`) for up to 20 ad groups.
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/adgroups/budgets`
   * @param {UpdateTiktokAdsSmartPlusAdgroupBudgetsOptions} [options]
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsSmartPlusAdgroupBudgets(options = {}) {
    return this._op('updateTiktokAdsSmartPlusAdgroupBudgets', options);
  }

  /**
   * Update an Upgraded Smart+ ad group.
   *
   * Updates the editable fields of the ad group (name, bids, schedule, targeting, budget...). The status is changed with `/pause`, `/resume` or `/delete`.
   *
   * `PATCH /api/uploadposts/ads/tiktok/smart-plus/adgroups/{adgroup_id}`
   * @param {UpdateTiktokAdsSmartPlusAdgroupOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsSmartPlusAdgroup(options = {}) {
    return this._op('updateTiktokAdsSmartPlusAdgroup', options);
  }

  /**
   * Delete an Upgraded Smart+ ad group.
   *
   * Sets the ad group to `DELETE`. Deleting cannot be undone: send `confirm: true`.
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/adgroups/{adgroup_id}/delete`
   * @param {DeleteTiktokAdsSmartPlusAdgroupOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsSmartPlusAdgroup(options = {}) {
    return this._op('deleteTiktokAdsSmartPlusAdgroup', options);
  }

  /**
   * Pause an Upgraded Smart+ ad group.
   *
   * Sets the ad group to `DISABLE`.
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/adgroups/{adgroup_id}/pause`
   * @param {PauseTiktokAdsSmartPlusAdgroupOptions} options
   * @returns {Promise<Object>}
   */
  async pauseTiktokAdsSmartPlusAdgroup(options = {}) {
    return this._op('pauseTiktokAdsSmartPlusAdgroup', options);
  }

  /**
   * Resume an Upgraded Smart+ ad group.
   *
   * Sets the ad group to `ENABLE`.
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/adgroups/{adgroup_id}/resume`
   * @param {ResumeTiktokAdsSmartPlusAdgroupOptions} options
   * @returns {Promise<Object>}
   */
  async resumeTiktokAdsSmartPlusAdgroup(options = {}) {
    return this._op('resumeTiktokAdsSmartPlusAdgroup', options);
  }

  /**
   * List Upgraded Smart+ ads.
   *
   * Lists the Upgraded Smart+ ads of the ad account (TikTok's `filtering`, `fields`, `page`, `page_size`).
   *
   * `GET /api/uploadposts/ads/tiktok/smart-plus/ads`
   * @param {ListTiktokAdsSmartPlusAdsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsSmartPlusAds(options = {}) {
    return this._op('listTiktokAdsSmartPlusAds', options);
  }

  /**
   * Create an Upgraded Smart+ ad.
   *
   * Creates an ad (creatives, texts, calls to action, landing pages...) in an Upgraded Smart+ ad group. Created **paused** (`operation_status: DISABLE`) unless you send `operation_status`: nothing starts spending by default.
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/ads`
   * @param {CreateTiktokAdsSmartPlusAdOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsSmartPlusAd(options = {}) {
    return this._op('createTiktokAdsSmartPlusAd', options);
  }

  /**
   * Preview an Upgraded Smart+ ad.
   *
   * Preview link of an existing ad (`preview_type: AD` + `smart_plus_ad_id`) or of an ad from its creation parameters (`preview_type: ADS_CREATION`). Changes nothing.
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/ads/preview`
   * @param {PreviewTiktokAdsSmartPlusAdOptions} options
   * @returns {Promise<Object>}
   */
  async previewTiktokAdsSmartPlusAd(options = {}) {
    return this._op('previewTiktokAdsSmartPlusAd', options);
  }

  /**
   * Update an Upgraded Smart+ ad.
   *
   * Updates the ad (name, creatives, texts...): a list you send replaces the ad's list. The status is changed with `/pause`, `/resume` or `/delete`.
   *
   * `PATCH /api/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}`
   * @param {UpdateTiktokAdsSmartPlusAdOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsSmartPlusAd(options = {}) {
    return this._op('updateTiktokAdsSmartPlusAd', options);
  }

  /**
   * List the creatives of an Upgraded Smart+ ad.
   *
   * Creatives of the ad, with cursor pagination (`cursor`, `count`).
   *
   * `GET /api/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}/creatives`
   * @param {ListTiktokAdsSmartPlusAdCreativesOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsSmartPlusAdCreatives(options = {}) {
    return this._op('listTiktokAdsSmartPlusAdCreatives', options);
  }

  /**
   * Enable or disable creatives of an Upgraded Smart+ ad.
   *
   * Turns up to 20 creatives of the ad (`ad_material_ids`) on (`ENABLE`) or off (`DISABLE`).
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}/creatives/status`
   * @param {UpdateTiktokAdsSmartPlusAdCreativesStatusOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsSmartPlusAdCreativesStatus(options = {}) {
    return this._op('updateTiktokAdsSmartPlusAdCreativesStatus', options);
  }

  /**
   * Delete an Upgraded Smart+ ad.
   *
   * Sets the ad to `DELETE`. Deleting cannot be undone: send `confirm: true`.
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}/delete`
   * @param {DeleteTiktokAdsSmartPlusAdOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsSmartPlusAd(options = {}) {
    return this._op('deleteTiktokAdsSmartPlusAd', options);
  }

  /**
   * Pause an Upgraded Smart+ ad.
   *
   * Sets the ad to `DISABLE`.
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}/pause`
   * @param {PauseTiktokAdsSmartPlusAdOptions} options
   * @returns {Promise<Object>}
   */
  async pauseTiktokAdsSmartPlusAd(options = {}) {
    return this._op('pauseTiktokAdsSmartPlusAd', options);
  }

  /**
   * Resume an Upgraded Smart+ ad.
   *
   * Sets the ad to `ENABLE`.
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}/resume`
   * @param {ResumeTiktokAdsSmartPlusAdOptions} options
   * @returns {Promise<Object>}
   */
  async resumeTiktokAdsSmartPlusAd(options = {}) {
    return this._op('resumeTiktokAdsSmartPlusAd', options);
  }

  /**
   * List Upgraded Smart+ campaigns.
   *
   * Upgraded Smart+ is TikTok's automated campaign type, and from 2027-01-01 the only way to create Sales, App Promotion and Lead Generation campaigns (except Search). Lists the campaigns of the ad account (TikTok's `filtering`, `fields`, `page`, `page_size`).
   *
   * `GET /api/uploadposts/ads/tiktok/smart-plus/campaigns`
   * @param {ListTiktokAdsSmartPlusCampaignsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsSmartPlusCampaigns(options = {}) {
    return this._op('listTiktokAdsSmartPlusCampaigns', options);
  }

  /**
   * Create an Upgraded Smart+ campaign.
   *
   * Upgraded Smart+ is TikTok's automated campaign type, and from 2027-01-01 the only way to create Sales, App Promotion and Lead Generation campaigns (except Search). Created **paused** (`operation_status: DISABLE`) unless you send `operation_status`: nothing starts spending by default. `request_id` (TikTok's idempotency id, a string of a 64-bit integer) is optional here: Upload-Post generates one, derived from `idempotency_key` when you send it. Check `GET /uploadposts/ads/tiktok/smart-plus/quota` first: an enabled campaign needs free quota.
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/campaigns`
   * @param {CreateTiktokAdsSmartPlusCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsSmartPlusCampaign(options = {}) {
    return this._op('createTiktokAdsSmartPlusCampaign', options);
  }

  /**
   * Update an Upgraded Smart+ campaign.
   *
   * Updates name, budget and the other editable fields of the campaign. The status is changed with `/pause`, `/resume` or `/delete`.
   *
   * `PATCH /api/uploadposts/ads/tiktok/smart-plus/campaigns/{campaign_id}`
   * @param {UpdateTiktokAdsSmartPlusCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsSmartPlusCampaign(options = {}) {
    return this._op('updateTiktokAdsSmartPlusCampaign', options);
  }

  /**
   * Copy an Upgraded Smart+ campaign (asynchronous).
   *
   * Starts an asynchronous copy of the campaign; follow it with `GET /uploadposts/ads/tiktok/smart-plus/copy-tasks/{task_id}`. The new campaign, and the ad groups and ads of `adgroup_list` / `ad_list` (custom copy), are created **paused** unless you send their `operation_status`. `request_id` (TikTok's idempotency id, a string of a 64-bit integer) is optional here: Upload-Post generates one, derived from `idempotency_key` when you send it. TikTok offers this to allow-listed ad accounts only.
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/campaigns/{campaign_id}/copy`
   * @param {CopyTiktokAdsSmartPlusCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async copyTiktokAdsSmartPlusCampaign(options = {}) {
    return this._op('copyTiktokAdsSmartPlusCampaign', options);
  }

  /**
   * Delete an Upgraded Smart+ campaign.
   *
   * Sets the campaign to `DELETE`. Deleting cannot be undone: send `confirm: true`.
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/campaigns/{campaign_id}/delete`
   * @param {DeleteTiktokAdsSmartPlusCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsSmartPlusCampaign(options = {}) {
    return this._op('deleteTiktokAdsSmartPlusCampaign', options);
  }

  /**
   * Pause an Upgraded Smart+ campaign.
   *
   * Sets the campaign to `DISABLE`.
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/campaigns/{campaign_id}/pause`
   * @param {PauseTiktokAdsSmartPlusCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async pauseTiktokAdsSmartPlusCampaign(options = {}) {
    return this._op('pauseTiktokAdsSmartPlusCampaign', options);
  }

  /**
   * Resume an Upgraded Smart+ campaign.
   *
   * Sets the campaign to `ENABLE`.
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/campaigns/{campaign_id}/resume`
   * @param {ResumeTiktokAdsSmartPlusCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async resumeTiktokAdsSmartPlusCampaign(options = {}) {
    return this._op('resumeTiktokAdsSmartPlusCampaign', options);
  }

  /**
   * Get an Upgraded Smart+ campaign copy task.
   *
   * Status and result of a campaign copy (`task_status`, `task_info`, `task_result`).
   *
   * `GET /api/uploadposts/ads/tiktok/smart-plus/copy-tasks/{task_id}`
   * @param {GetTiktokAdsSmartPlusCopyTaskOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsSmartPlusCopyTask(options = {}) {
    return this._op('getTiktokAdsSmartPlusCopyTask', options);
  }

  /**
   * Get the Upgraded Smart+ campaign quota.
   *
   * How many enabled Upgraded Smart+ campaigns the ad account may have (`total_quota`, `used_quota`, `available_quota`, `used_campaign_ids`). Paused campaigns do not use quota.
   *
   * `GET /api/uploadposts/ads/tiktok/smart-plus/quota`
   * @param {GetTiktokAdsSmartPlusQuotaOptions} [options]
   * @returns {Promise<Object>}
   */
  async getTiktokAdsSmartPlusQuota(options = {}) {
    return this._op('getTiktokAdsSmartPlusQuota', options);
  }

  /**
   * Recommended creatives for an Upgraded Smart+ ad group.
   *
   * Creatives TikTok recommends for an ad group (`channel_type`: your own content, creator content or auto-generated), with cursor pagination.
   *
   * `GET /api/uploadposts/ads/tiktok/smart-plus/recommended-creatives`
   * @param {ListTiktokAdsSmartPlusRecommendedCreativesOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsSmartPlusRecommendedCreatives(options = {}) {
    return this._op('listTiktokAdsSmartPlusRecommendedCreatives', options);
  }

  /**
   * List value rule sets.
   *
   * Value rule sets of the ad account (bid adjustments by audience value used by Upgraded Smart+ ad groups through `value_rule_set_id`).
   *
   * `GET /api/uploadposts/ads/tiktok/smart-plus/value-rules`
   * @param {ListTiktokAdsSmartPlusValueRuleSetsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsSmartPlusValueRuleSets(options = {}) {
    return this._op('listTiktokAdsSmartPlusValueRuleSets', options);
  }

  /**
   * Create, update or delete a value rule set.
   *
   * `operation_type` `CREATE` (answers 201), `UPDATE` or `DELETE` (needs `confirm: true`).
   *
   * `POST /api/uploadposts/ads/tiktok/smart-plus/value-rules`
   * @param {SaveTiktokAdsSmartPlusValueRuleSetOptions} options
   * @returns {Promise<Object>}
   */
  async saveTiktokAdsSmartPlusValueRuleSet(options = {}) {
    return this._op('saveTiktokAdsSmartPlusValueRuleSet', options);
  }

  /**
   * Unbind a TikTok Spark Ads post.
   *
   * Removes an authorized post (expired or revoked authorization) from the ad account's Spark Ads posts (`/tt_video/unbind/`). Cannot be undone: send `confirm: true`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738376509936641
   *
   * `POST /api/uploadposts/ads/tiktok/spark/posts/unbind`
   * @param {UnbindTiktokAdsSparkPostOptions} options
   * @returns {Promise<Object>}
   */
  async unbindTiktokAdsSparkPost(options = {}) {
    return this._op('unbindTiktokAdsSparkPost', options);
  }

  /**
   * Create a TikTok split test.
   *
   * Creates a Super Split Test between ad groups or campaigns (`/split_test/create/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1742666471475201
   *
   * `POST /api/uploadposts/ads/tiktok/split-tests`
   * @param {CreateTiktokAdsSplitTestOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsSplitTest(options = {}) {
    return this._op('createTiktokAdsSplitTest', options);
  }

  /**
   * Update the schedule of a TikTok split test.
   *
   * Changes the start and end time of a split test (`/split_test/update/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1742666501911553
   *
   * `PATCH /api/uploadposts/ads/tiktok/split-tests/{split_test_id}`
   * @param {UpdateTiktokAdsSplitTestOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsSplitTest(options = {}) {
    return this._op('updateTiktokAdsSplitTest', options);
  }

  /**
   * End a TikTok split test.
   *
   * Ends a split test now (`/split_test/end/`). Cannot be undone: send `confirm: true`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1742666522399746
   *
   * `POST /api/uploadposts/ads/tiktok/split-tests/{split_test_id}/end`
   * @param {EndTiktokAdsSplitTestOptions} options
   * @returns {Promise<Object>}
   */
  async endTiktokAdsSplitTest(options = {}) {
    return this._op('endTiktokAdsSplitTest', options);
  }

  /**
   * Promote the winner of a TikTok split test.
   *
   * Keeps delivering the winning ad group or campaign of a finished split test (`/split_test/promote/`). It commits ad spend: it needs `confirm: true` and is switched off in Upload-Post for now (`403 tiktok_ads_spend_ops_disabled`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1742666543736834
   *
   * `POST /api/uploadposts/ads/tiktok/split-tests/{split_test_id}/promote`
   * @param {PromoteTiktokAdsSplitTestOptions} options
   * @returns {Promise<Object>}
   */
  async promoteTiktokAdsSplitTest(options = {}) {
    return this._op('promoteTiktokAdsSplitTest', options);
  }

  /**
   * Results of a TikTok split test.
   *
   * Status, cells, key metric and statistical significance of a split test (`/split_test/result/get/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1742666557045761
   *
   * `GET /api/uploadposts/ads/tiktok/split-tests/{split_test_id}/results`
   * @param {GetTiktokAdsSplitTestResultsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsSplitTestResults(options = {}) {
    return this._op('getTiktokAdsSplitTestResults', options);
  }

  /**
   * Validate a URL.
   *
   * TikTok's verification of a landing page or deep link URL. Maps to TikTok's `/tool/url_validate/` ([reference](https://business-api.tiktok.com/portal/docs?id=1774487686007810)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/url-validation`
   * @param {GetTiktokAdsUrlValidationOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsUrlValidation(options = {}) {
    return this._op('getTiktokAdsUrlValidation', options);
  }

  /**
   * Value-Based Optimization eligibility.
   *
   * Whether Value-Based Optimization is available for the given settings, and its minimums. Maps to TikTok's `/tool/vbo_status/` ([reference](https://business-api.tiktok.com/portal/docs?id=1770016073586753)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/vbo-status`
   * @param {GetTiktokAdsVboStatusOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsVboStatus(options = {}) {
    return this._op('getTiktokAdsVboStatus', options);
  }

  /**
   * Apply a TikTok audience to ad groups.
   *
   * Includes or excludes an audience in ad groups (`action_mode`) (`/dmp/custom_audience/apply/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1758615097524225
   *
   * `POST /api/uploadposts/ads/tiktok/audiences/apply`
   * @param {ApplyTiktokAdsAudienceOptions} options
   * @returns {Promise<Object>}
   */
  async applyTiktokAdsAudience(options = {}) {
    return this._op('applyTiktokAdsAudience', options);
  }

  /**
   * Get the application log of TikTok audiences.
   *
   * Ad groups the audiences were applied to (`/dmp/custom_audience/apply/log/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1758615737388033
   *
   * `GET /api/uploadposts/ads/tiktok/audiences/apply-log`
   * @param {GetTiktokAdsAudienceApplyLogOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsAudienceApplyLog(options = {}) {
    return this._op('getTiktokAdsAudienceApplyLog', options);
  }

  /**
   * Get TikTok audience insights.
   *
   * Demographics of a potential audience by `dimensions` (`/audience/insight/info/`). Changes nothing; never cached. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1797016593782785
   *
   * `POST /api/uploadposts/ads/tiktok/audiences/insights`
   * @param {GetTiktokAdsAudienceInsightsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsAudienceInsights(options = {}) {
    return this._op('getTiktokAdsAudienceInsights', options);
  }

  /**
   * Get the overlap of TikTok audiences.
   *
   * Overlap between a benchmark audience and others (`/audience/insight/overlap/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1797023590780930
   *
   * `GET /api/uploadposts/ads/tiktok/audiences/overlap`
   * @param {GetTiktokAdsAudienceOverlapOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsAudienceOverlap(options = {}) {
    return this._op('getTiktokAdsAudienceOverlap', options);
  }

  /**
   * Create a TikTok audience by rule.
   *
   * Creates an engagement, app activity, website traffic, lead or shop audience from a rule (`/dmp/custom_audience/rule/create/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739940509849601
   *
   * `POST /api/uploadposts/ads/tiktok/audiences/rule`
   * @param {CreateTiktokAdsRuleAudienceOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsRuleAudience(options = {}) {
    return this._op('createTiktokAdsRuleAudience', options);
  }

  /**
   * Create or delete a TikTok audience segment.
   *
   * Streaming API (allow-listed by TikTok) audience segment (`/segment/audience/`): `action: create` (default) answers 201 with `audience_id`; `action: delete` + `delete_audience_id` needs `confirm: true` and answers 200. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739940583739393
   *
   * `POST /api/uploadposts/ads/tiktok/audiences/segments`
   * @param {SegmentTiktokAdsAudienceOptions} [options]
   * @returns {Promise<Object>}
   */
  async segmentTiktokAdsAudience(options = {}) {
    return this._op('segmentTiktokAdsAudience', options);
  }

  /**
   * Add or remove TikTok audience segment mappings.
   *
   * Adds or removes users or devices in Streaming API segments (`/segment/mapping/`). Each `batch_data[][].id` is normalised and hashed by Upload-Post for the `id_schema` of its position (`EMAIL_SHA256`, `PHONE_SHA256` in E.164, `IDFA_SHA256` / `IDFA_MD5` uppercase, `AAID_SHA256` / `AAID_MD5` lowercase); values already hashed pass through and an id that cannot be normalised is dropped (sent as `{}`). Never stored or logged. `advertiser_ids` defaults to the resolved ad account. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739940585975809
   *
   * `POST /api/uploadposts/ads/tiktok/audiences/segments/mappings`
   * @param {MapTiktokAdsAudienceSegmentsOptions} options
   * @returns {Promise<Object>}
   */
  async mapTiktokAdsAudienceSegments(options = {}) {
    return this._op('mapTiktokAdsAudienceSegments', options);
  }

  /**
   * Get a TikTok audience.
   *
   * Details of a custom audience (`/dmp/custom_audience/get/`, the first item of TikTok's `list`; 404 when TikTok returns none). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739940507792385
   *
   * `GET /api/uploadposts/ads/tiktok/audiences/{custom_audience_id}`
   * @param {GetTiktokAdsAudienceOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsAudience(options = {}) {
    return this._op('getTiktokAdsAudience', options);
  }

  /**
   * Update a TikTok audience.
   *
   * Renames an audience, changes its sub type, or changes the file of a Customer File audience (`/dmp/custom_audience/update/`). Send `identifiers` + `identifier_type` (emails, or phones in E.164; in clear or already SHA-256): Upload-Post normalises and SHA-256 hashes them, uploads the file (`/dmp/custom_audience/file/upload/`) and adds its path to `file_paths` with TikTok's `action` (`APPEND` by default, `REMOVE`, `REPLACE`). Identifiers are never stored or logged. TikTok allows 24 updates per audience per day and one `REPLACE`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post.
   *
   * `PATCH /api/uploadposts/ads/tiktok/audiences/{custom_audience_id}`
   * @param {UpdateTiktokAdsAudienceOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsAudience(options = {}) {
    return this._op('updateTiktokAdsAudience', options);
  }

  /**
   * Refresh a TikTok lookalike audience.
   *
   * Refreshes a lookalike audience (`/dmp/custom_audience/lookalike/update/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1758616888158209
   *
   * `POST /api/uploadposts/ads/tiktok/audiences/{custom_audience_id}/refresh`
   * @param {RefreshTiktokAdsLookalikeAudienceOptions} options
   * @returns {Promise<Object>}
   */
  async refreshTiktokAdsLookalikeAudience(options = {}) {
    return this._op('refreshTiktokAdsLookalikeAudience', options);
  }

  /**
   * Share a TikTok audience.
   *
   * Shares an audience with other ad accounts (`shared_advertiser_ids`) (`/dmp/custom_audience/share/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740245803888706
   *
   * `POST /api/uploadposts/ads/tiktok/audiences/{custom_audience_id}/share`
   * @param {ShareTiktokAdsAudienceOptions} options
   * @returns {Promise<Object>}
   */
  async shareTiktokAdsAudience(options = {}) {
    return this._op('shareTiktokAdsAudience', options);
  }

  /**
   * Get the sharing log of a TikTok audience.
   *
   * Ad accounts the audience is shared with (`/dmp/custom_audience/share/log/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740245827044354
   *
   * `GET /api/uploadposts/ads/tiktok/audiences/{custom_audience_id}/share-log`
   * @param {GetTiktokAdsAudienceShareLogOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsAudienceShareLog(options = {}) {
    return this._op('getTiktokAdsAudienceShareLog', options);
  }

  /**
   * Stop sharing a TikTok audience.
   *
   * Stops sharing an audience with an ad account (`/dmp/custom_audience/share/cancel/`). Cannot be undone: send `confirm: true`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740245829978113
   *
   * `POST /api/uploadposts/ads/tiktok/audiences/{custom_audience_id}/share/cancel`
   * @param {CancelTiktokAdsAudienceSharingOptions} options
   * @returns {Promise<Object>}
   */
  async cancelTiktokAdsAudienceSharing(options = {}) {
    return this._op('cancelTiktokAdsAudienceSharing', options);
  }

  /**
   * Get a suggested TikTok bid.
   *
   * Suggested bid for an objective and locations (`/tool/bid/recommend/`). Changes nothing; never cached. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1737107845597186
   *
   * `POST /api/uploadposts/ads/tiktok/bids/suggestion`
   * @param {SuggestTiktokAdsBidOptions} options
   * @returns {Promise<Object>}
   */
  async suggestTiktokAdsBid(options = {}) {
    return this._op('suggestTiktokAdsBid', options);
  }

  /**
   * List TikTok catalogs.
   *
   * Catalogs of a Business Center (`/catalog/get/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740315452868610
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs`
   * @param {ListTiktokAdsCatalogsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsCatalogs(options = {}) {
    return this._op('listTiktokAdsCatalogs', options);
  }

  /**
   * Create a TikTok catalog.
   *
   * Creates a catalog in a Business Center (`/catalog/create/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740306481704961
   *
   * `POST /api/uploadposts/ads/tiktok/catalogs`
   * @param {CreateTiktokAdsCatalogOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsCatalog(options = {}) {
    return this._op('createTiktokAdsCatalog', options);
  }

  /**
   * Regions available for TikTok catalogs.
   *
   * Regions where catalogs of the Business Center can be used (`/catalog/available_country/get/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740491257516034
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/available-regions`
   * @param {GetTiktokAdsCatalogAvailableRegionsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCatalogAvailableRegions(options = {}) {
    return this._op('getTiktokAdsCatalogAvailableRegions', options);
  }

  /**
   * Locations and currencies of TikTok catalogs.
   *
   * Locations supported by the Catalog Management API and the currencies of each (`/catalog/location_currency/get/`). No `bc_id` needed. TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740491571747841
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/locations-currencies`
   * @param {GetTiktokAdsCatalogLocationsCurrenciesOptions} [options]
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCatalogLocationsCurrencies(options = {}) {
    return this._op('getTiktokAdsCatalogLocationsCurrencies', options);
  }

  /**
   * Get a TikTok catalog.
   *
   * One catalog (`/catalog/get/` with `catalog_id`; 404 when TikTok lists none). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740315452868610
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}`
   * @param {GetTiktokAdsCatalogOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCatalog(options = {}) {
    return this._op('getTiktokAdsCatalog', options);
  }

  /**
   * Rename a TikTok catalog.
   *
   * Changes the name of a catalog (`/catalog/update/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740306544966657
   *
   * `PATCH /api/uploadposts/ads/tiktok/catalogs/{catalog_id}`
   * @param {UpdateTiktokAdsCatalogOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsCatalog(options = {}) {
    return this._op('updateTiktokAdsCatalog', options);
  }

  /**
   * Delete a TikTok catalog.
   *
   * Deletes a catalog (`/catalog/delete/`). Cannot be undone: send `confirm: true`. The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740310064588801
   *
   * `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/delete`
   * @param {DeleteTiktokAdsCatalogOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsCatalog(options = {}) {
    return this._op('deleteTiktokAdsCatalog', options);
  }

  /**
   * Product diagnostics of a TikTok catalog.
   *
   * Product issues of a catalog (`/diagnostic/catalog/`; `filtering` JSON-encoded). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1771117232728066
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/diagnostics`
   * @param {GetTiktokAdsCatalogDiagnosticsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCatalogDiagnostics(options = {}) {
    return this._op('getTiktokAdsCatalogDiagnostics', options);
  }

  /**
   * Create a TikTok catalog diagnostics download task.
   *
   * Starts an asynchronous file of the catalog's product issues (`/diagnostic/catalog/product/task/create/`). Changes nothing in the catalog. The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1771117279175682
   *
   * `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/diagnostics/tasks`
   * @param {CreateTiktokAdsCatalogDiagnosticTaskOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsCatalogDiagnosticTask(options = {}) {
    return this._op('createTiktokAdsCatalogDiagnosticTask', options);
  }

  /**
   * Status of a TikTok catalog diagnostics task.
   *
   * Status of a diagnostics task and, when done, `task.diagnostic_file_url` (`/diagnostic/catalog/product/task/get/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1771117294731266
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/diagnostics/tasks/{task_id}`
   * @param {GetTiktokAdsCatalogDiagnosticTaskOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCatalogDiagnosticTask(options = {}) {
    return this._op('getTiktokAdsCatalogDiagnosticTask', options);
  }

  /**
   * Event sources bound to a TikTok catalog.
   *
   * Pixels and apps bound to a catalog (`/catalog/eventsource_bind/get/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740492531343362
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/event-sources`
   * @param {ListTiktokAdsCatalogEventSourcesOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsCatalogEventSources(options = {}) {
    return this._op('listTiktokAdsCatalogEventSources', options);
  }

  /**
   * Bind an event source to a TikTok catalog.
   *
   * Binds a pixel (`pixel_code`) or app (`app_id`) of the ad account (`advertiser_id`) to a catalog (`/catalog/eventsource/bind/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740492491200513
   *
   * `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/event-sources/bind`
   * @param {BindTiktokAdsCatalogEventSourceOptions} options
   * @returns {Promise<Object>}
   */
  async bindTiktokAdsCatalogEventSource(options = {}) {
    return this._op('bindTiktokAdsCatalogEventSource', options);
  }

  /**
   * Event source issues of a TikTok catalog.
   *
   * Diagnostic issues of a catalog's pixel or app events (`/diagnostic/catalog/eventsource/issue/`; `time_range` JSON-encoded). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1780799405041665
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/event-sources/issues`
   * @param {GetTiktokAdsCatalogEventSourceIssuesOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCatalogEventSourceIssues(options = {}) {
    return this._op('getTiktokAdsCatalogEventSourceIssues', options);
  }

  /**
   * Event trends and match rate of a TikTok catalog.
   *
   * Event trends and match rate of a catalog's pixel or app (`/diagnostic/catalog/eventsource/metric/`; `time_range` JSON-encoded). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1780802101608450
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/event-sources/metrics`
   * @param {GetTiktokAdsCatalogEventSourceMetricsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCatalogEventSourceMetrics(options = {}) {
    return this._op('getTiktokAdsCatalogEventSourceMetrics', options);
  }

  /**
   * Unbind an event source from a TikTok catalog.
   *
   * Unbinds a pixel or app from a catalog (`/catalog/eventsource/unbind/`); catalog ads stop getting its signals: send `confirm: true`. The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740492512449538
   *
   * `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/event-sources/unbind`
   * @param {UnbindTiktokAdsCatalogEventSourceOptions} options
   * @returns {Promise<Object>}
   */
  async unbindTiktokAdsCatalogEventSource(options = {}) {
    return this._op('unbindTiktokAdsCatalogEventSource', options);
  }

  /**
   * List the feeds of a TikTok catalog.
   *
   * Feeds of a catalog (`/catalog/feed/get/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740665183073281
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds`
   * @param {ListTiktokAdsCatalogFeedsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsCatalogFeeds(options = {}) {
    return this._op('listTiktokAdsCatalogFeeds', options);
  }

  /**
   * Create a TikTok catalog feed.
   *
   * Creates a scheduled feed that imports products from a file URL (`/catalog/feed/create/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740665161957377
   *
   * `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds`
   * @param {CreateTiktokAdsCatalogFeedOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsCatalogFeed(options = {}) {
    return this._op('createTiktokAdsCatalogFeed', options);
  }

  /**
   * Get a TikTok catalog feed.
   *
   * One feed (`/catalog/feed/get/` with `feed_id`; 404 when TikTok lists none). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740665183073281
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds/{feed_id}`
   * @param {GetTiktokAdsCatalogFeedOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCatalogFeed(options = {}) {
    return this._op('getTiktokAdsCatalogFeed', options);
  }

  /**
   * Update a TikTok catalog feed.
   *
   * Updates the update mode and schedule of a feed (`/catalog/feed/update/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740665197662210
   *
   * `PATCH /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds/{feed_id}`
   * @param {UpdateTiktokAdsCatalogFeedOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsCatalogFeed(options = {}) {
    return this._op('updateTiktokAdsCatalogFeed', options);
  }

  /**
   * Delete a TikTok catalog feed.
   *
   * Deletes a feed (`/catalog/feed/delete/`). Cannot be undone: send `confirm: true`. The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740665210863617
   *
   * `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds/{feed_id}/delete`
   * @param {DeleteTiktokAdsCatalogFeedOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsCatalogFeed(options = {}) {
    return this._op('deleteTiktokAdsCatalogFeed', options);
  }

  /**
   * Log of a TikTok catalog feed.
   *
   * Import history of a feed (`/catalog/feed/log/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740665225631810
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds/{feed_id}/log`
   * @param {GetTiktokAdsCatalogFeedLogOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCatalogFeedLog(options = {}) {
    return this._op('getTiktokAdsCatalogFeedLog', options);
  }

  /**
   * Turn the schedule of a TikTok catalog feed on or off.
   *
   * Turns the scheduled imports of a feed on or off (`/catalog/feed/switch/`, `status` `ON`/`OFF`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1750349624999937
   *
   * `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds/{feed_id}/schedule`
   * @param {SwitchTiktokAdsCatalogFeedScheduleOptions} options
   * @returns {Promise<Object>}
   */
  async switchTiktokAdsCatalogFeedSchedule(options = {}) {
    return this._op('switchTiktokAdsCatalogFeedSchedule', options);
  }

  /**
   * Trending TikTok catalog product categories.
   *
   * Trending product categories of a catalog (`/catalog/insight/category/get/`; `filtering` JSON-encoded). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1805640900563969
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/insights/categories`
   * @param {GetTiktokAdsCatalogTrendingCategoriesOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCatalogTrendingCategories(options = {}) {
    return this._op('getTiktokAdsCatalogTrendingCategories', options);
  }

  /**
   * Filters for TikTok catalog product insights.
   *
   * Brands, availabilities and categories to filter catalog product insights by (`/catalog/insight/filter/get/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1805640864553985
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/insights/filters`
   * @param {GetTiktokAdsCatalogInsightFiltersOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCatalogInsightFilters(options = {}) {
    return this._op('getTiktokAdsCatalogInsightFilters', options);
  }

  /**
   * Trending TikTok catalog products.
   *
   * Trending products of a catalog (`/catalog/insight/product/get/`; `filtering` JSON-encoded). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1805640886872066
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/insights/products`
   * @param {GetTiktokAdsCatalogTrendingProductsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCatalogTrendingProducts(options = {}) {
    return this._op('getTiktokAdsCatalogTrendingProducts', options);
  }

  /**
   * Lexicon of a TikTok catalog.
   *
   * Fields (lexicon) of a catalog (`/catalog/lexicon/get/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740488375815169
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/lexicon`
   * @param {GetTiktokAdsCatalogLexiconOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCatalogLexicon(options = {}) {
    return this._op('getTiktokAdsCatalogLexicon', options);
  }

  /**
   * Migrate a TikTok catalog to a Business Center.
   *
   * Moves a catalog of an ad account (`advertiser_id`, a connected ad account) into a Business Center (`/catalog/capitalize/`). Cannot be undone: send `confirm: true`. The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740490222539778
   *
   * `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/migrate`
   * @param {MigrateTiktokAdsCatalogOptions} options
   * @returns {Promise<Object>}
   */
  async migrateTiktokAdsCatalog(options = {}) {
    return this._op('migrateTiktokAdsCatalog', options);
  }

  /**
   * Overview of a TikTok catalog.
   *
   * Approved, rejected and processing product counts of a catalog (`/catalog/overview/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740492470201345
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/overview`
   * @param {GetTiktokAdsCatalogOverviewOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCatalogOverview(options = {}) {
    return this._op('getTiktokAdsCatalogOverview', options);
  }

  /**
   * List the products of a TikTok catalog.
   *
   * Products of a catalog (`/catalog/product/get/`; list and object parameters JSON-encoded). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740564136678402
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/products`
   * @param {ListTiktokAdsCatalogProductsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsCatalogProducts(options = {}) {
    return this._op('listTiktokAdsCatalogProducts', options);
  }

  /**
   * Upload products to a TikTok catalog.
   *
   * Uploads products asynchronously: `products` (JSON schema, `/catalog/product/upload/`) or `file_url` (a CSV/XML file TikTok downloads, `/catalog/product/file/`; it wins when both are sent). Follow the result with `GET /uploadposts/ads/tiktok/catalogs/{catalog_id}/products/log?feed_log_id=`. The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740497429681153, https://business-api.tiktok.com/portal/docs?id=1740496787164161
   *
   * `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/products`
   * @param {UploadTiktokAdsCatalogProductsOptions} options
   * @returns {Promise<Object>}
   */
  async uploadTiktokAdsCatalogProducts(options = {}) {
    return this._op('uploadTiktokAdsCatalogProducts', options);
  }

  /**
   * Update products of a TikTok catalog.
   *
   * Updates products asynchronously (`/catalog/product/update/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740562287852546
   *
   * `PATCH /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/products`
   * @param {UpdateTiktokAdsCatalogProductsOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsCatalogProducts(options = {}) {
    return this._op('updateTiktokAdsCatalogProducts', options);
  }

  /**
   * Remove products from a TikTok catalog.
   *
   * Removes products by id (`/catalog/product/delete/`). Cannot be undone: send `confirm: true`. The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740562489236481
   *
   * `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/products/delete`
   * @param {DeleteTiktokAdsCatalogProductsOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsCatalogProducts(options = {}) {
    return this._op('deleteTiktokAdsCatalogProducts', options);
  }

  /**
   * Product handling log of a TikTok catalog.
   *
   * Result of a product upload, update or removal (`/catalog/product/log/`, `feed_log_id`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740570027173889
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/products/log`
   * @param {GetTiktokAdsCatalogProductLogOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCatalogProductLog(options = {}) {
    return this._op('getTiktokAdsCatalogProductLog', options);
  }

  /**
   * List the product sets of a TikTok catalog.
   *
   * Product sets of a catalog (`/catalog/set/get/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740570556295169
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/sets`
   * @param {ListTiktokAdsCatalogSetsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsCatalogSets(options = {}) {
    return this._op('listTiktokAdsCatalogSets', options);
  }

  /**
   * Create a TikTok product set.
   *
   * Creates a product set by `conditions` (JSON, `/catalog/set/create/`) or by a CSV of SKU ids (`multipart/form-data` with `file`, `/catalog/set/upload/`; `file_signature`, the MD5 of the file, is computed by Upload-Post when missing). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740572891104257, https://business-api.tiktok.com/portal/docs?id=1846770644217858
   *
   * `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/sets`
   * @param {CreateTiktokAdsCatalogSetOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsCatalogSet(options = {}) {
    return this._op('createTiktokAdsCatalogSet', options);
  }

  /**
   * Delete TikTok product sets.
   *
   * Deletes product sets (`/catalog/set/delete/`). Cannot be undone: send `confirm: true`. The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740573143966722
   *
   * `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/sets/delete`
   * @param {DeleteTiktokAdsCatalogSetsOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsCatalogSets(options = {}) {
    return this._op('deleteTiktokAdsCatalogSets', options);
  }

  /**
   * Update a TikTok product set.
   *
   * Changes the name or conditions of a product set (`/catalog/set/update/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740572974725122
   *
   * `PATCH /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/sets/{set_id}`
   * @param {UpdateTiktokAdsCatalogSetOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsCatalogSet(options = {}) {
    return this._op('updateTiktokAdsCatalogSet', options);
  }

  /**
   * Products in a TikTok product set.
   *
   * Products of a product set (`/catalog/set/product/get/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740571478441986
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/sets/{set_id}/products`
   * @param {ListTiktokAdsCatalogSetProductsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsCatalogSetProducts(options = {}) {
    return this._op('listTiktokAdsCatalogSetProducts', options);
  }

  /**
   * Video packages of a TikTok catalog.
   *
   * Video packages of a catalog (`/catalog/video_package/get/`; TikTok deprecated creating them: the template operations are reachable through the gateway). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740574099715073
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/video-packages`
   * @param {ListTiktokAdsCatalogVideoPackagesOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsCatalogVideoPackages(options = {}) {
    return this._op('listTiktokAdsCatalogVideoPackages', options);
  }

  /**
   * List the videos of a TikTok catalog.
   *
   * Videos uploaded to a catalog (`/catalog/video/get/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1803655082498050
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/videos`
   * @param {ListTiktokAdsCatalogVideosOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsCatalogVideos(options = {}) {
    return this._op('listTiktokAdsCatalogVideos', options);
  }

  /**
   * Upload videos to a TikTok catalog.
   *
   * Uploads catalog videos from a CSV file URL (`/catalog/video/file/`), asynchronously. `advertiser_ids` = ad accounts to sync the videos to (when omitted, the resolved ad account). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1803655037415489
   *
   * `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/videos`
   * @param {UploadTiktokAdsCatalogVideosOptions} options
   * @returns {Promise<Object>}
   */
  async uploadTiktokAdsCatalogVideos(options = {}) {
    return this._op('uploadTiktokAdsCatalogVideos', options);
  }

  /**
   * Delete videos of a TikTok catalog.
   *
   * Deletes catalog videos (`/catalog/video/delete/`). Cannot be undone: send `confirm: true`. The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1803655103069185
   *
   * `POST /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/videos/delete`
   * @param {DeleteTiktokAdsCatalogVideosOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsCatalogVideos(options = {}) {
    return this._op('deleteTiktokAdsCatalogVideos', options);
  }

  /**
   * Video handling log of a TikTok catalog.
   *
   * Result of a catalog video upload (`/catalog/video/log/`, `feed_log_id`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1803655061642242
   *
   * `GET /api/uploadposts/ads/tiktok/catalogs/{catalog_id}/videos/log`
   * @param {GetTiktokAdsCatalogVideoLogOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsCatalogVideoLog(options = {}) {
    return this._op('getTiktokAdsCatalogVideoLog', options);
  }

  /**
   * Recommended CTAs.
   *
   * Call-to-action recommendations for the given settings. Maps to TikTok's `/creative/cta/recommend/` ([reference](https://business-api.tiktok.com/portal/docs?id=1739362202742785)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/creatives/cta-recommendations`
   * @param {ListTiktokAdsCtaRecommendationsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsCtaRecommendations(options = {}) {
    return this._op('listTiktokAdsCtaRecommendations', options);
  }

  /**
   * Delete creative assets.
   *
   * Deletes library videos and images (`video_ids`, `image_ids`, up to 50 each). Needs `confirm: true`. Maps to TikTok's `/creative/asset/delete/` ([reference](https://business-api.tiktok.com/portal/docs?id=1797202997456897)): parameters keep TikTok's names and types; the ad account is added by Upload-Post. Deletions cannot be undone.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/delete`
   * @param {DeleteTiktokAdsCreativesOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsCreatives(options = {}) {
    return this._op('deleteTiktokAdsCreatives', options);
  }

  /**
   * Statuses of HTML end card files.
   *
   * Status of uploaded HTML end card files (`html_ids`). Maps to TikTok's `/file/html/get/` ([reference](https://business-api.tiktok.com/portal/docs?id=1882378682436753)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/creatives/html`
   * @param {ListTiktokAdsHtmlFilesOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsHtmlFiles(options = {}) {
    return this._op('listTiktokAdsHtmlFiles', options);
  }

  /**
   * Upload an HTML end card.
   *
   * Uploads an HTML end card file (multipart `html_file`, `.html` up to 5 MB). Multipart files up to 100 MB go through Upload-Post (`413`, `code`: `tiktok_ads_file_too_large`, above it): bigger files are uploaded by URL with `POST /uploadposts/ads/tiktok/files` (`upload_type: URL`) and used through their `file_id`. Maps to TikTok's `/file/html/upload/` ([reference](https://business-api.tiktok.com/portal/docs?id=1882378678365314)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/html`
   * @param {UploadTiktokAdsHtmlFileOptions} [options]
   * @returns {Promise<Object>}
   */
  async uploadTiktokAdsHtmlFile(options = {}) {
    return this._op('uploadTiktokAdsHtmlFile', options);
  }

  /**
   * Resize an image.
   *
   * Creates a resized copy of a library image (`width`, `height`, `edit_method`). Maps to TikTok's `/creative/image/edit/` ([reference](https://business-api.tiktok.com/portal/docs?id=1739067107903489)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/images/edit`
   * @param {EditTiktokAdsImageOptions} options
   * @returns {Promise<Object>}
   */
  async editTiktokAdsImage(options = {}) {
    return this._op('editTiktokAdsImage', options);
  }

  /**
   * Rename a library image.
   *
   * Changes the `file_name` of an image (1-100 characters). Maps to TikTok's `/file/image/ad/update/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740039806891010)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `PATCH /api/uploadposts/ads/tiktok/creatives/images/{image_id}`
   * @param {RenameTiktokAdsImageOptions} options
   * @returns {Promise<Object>}
   */
  async renameTiktokAdsImage(options = {}) {
    return this._op('renameTiktokAdsImage', options);
  }

  /**
   * List or search music.
   *
   * Music available to the ad account (`music_scene`, `search_type`, `filtering`). Maps to TikTok's `/file/music/get/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740053909509122)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/creatives/music`
   * @param {ListTiktokAdsMusicOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsMusic(options = {}) {
    return this._op('listTiktokAdsMusic', options);
  }

  /**
   * Upload music.
   *
   * Uploads a piece of music (multipart `music_file`; `upload_type` defaults to `UPLOAD_BY_FILE` and `music_signature` (MD5) is computed when missing), reuses an uploaded file (`upload_type: UPLOAD_BY_FILE_ID` + `file_id`, JSON) or changes the liked list (`material_action`). Multipart files up to 100 MB go through Upload-Post (`413`, `code`: `tiktok_ads_file_too_large`, above it): bigger files are uploaded by URL with `POST /uploadposts/ads/tiktok/files` (`upload_type: URL`) and used through their `file_id`.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/music`
   * @param {UploadTiktokAdsMusicOptions} [options]
   * @returns {Promise<Object>}
   */
  async uploadTiktokAdsMusic(options = {}) {
    return this._op('uploadTiktokAdsMusic', options);
  }

  /**
   * List playable ads.
   *
   * Playable assets of the ad account. Maps to TikTok's `/playable/get/` ([reference](https://business-api.tiktok.com/portal/docs?id=1737732758495234)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/creatives/playables`
   * @param {ListTiktokAdsPlayablesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsPlayables(options = {}) {
    return this._op('listTiktokAdsPlayables', options);
  }

  /**
   * Upload a playable.
   *
   * Uploads a playable package (multipart `playable_package`, ZIP up to 5 MB) or reuses an uploaded file (`upload_type: UPLOAD_BY_FILE_ID` + `file_id`, JSON). Then check it with the validation route and save it. Multipart files up to 100 MB go through Upload-Post (`413`, `code`: `tiktok_ads_file_too_large`, above it): bigger files are uploaded by URL with `POST /uploadposts/ads/tiktok/files` (`upload_type: URL`) and used through their `file_id`. Maps to TikTok's `/playable/upload/` ([reference](https://business-api.tiktok.com/portal/docs?id=1737730926765057)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/playables`
   * @param {UploadTiktokAdsPlayableOptions} [options]
   * @returns {Promise<Object>}
   */
  async uploadTiktokAdsPlayable(options = {}) {
    return this._op('uploadTiktokAdsPlayable', options);
  }

  /**
   * Delete a playable.
   *
   * Deletes a saved playable asset (`playable_id`). Needs `confirm: true`. Maps to TikTok's `/playable/delete/` ([reference](https://business-api.tiktok.com/portal/docs?id=1737733368940546)): parameters keep TikTok's names and types; the ad account is added by Upload-Post. Deletions cannot be undone.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/playables/delete`
   * @param {DeleteTiktokAdsPlayableOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsPlayable(options = {}) {
    return this._op('deleteTiktokAdsPlayable', options);
  }

  /**
   * Save a playable.
   *
   * Saves a validated playable asset with its `playable_name`. Maps to TikTok's `/playable/save/` ([reference](https://business-api.tiktok.com/portal/docs?id=1737732203851777)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/playables/{playable_id}/save`
   * @param {SaveTiktokAdsPlayableOptions} options
   * @returns {Promise<Object>}
   */
  async saveTiktokAdsPlayable(options = {}) {
    return this._op('saveTiktokAdsPlayable', options);
  }

  /**
   * Validation status of a playable.
   *
   * Status of an uploaded playable asset. Maps to TikTok's `/playable/validate/` ([reference](https://business-api.tiktok.com/portal/docs?id=1737732054892545)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/creatives/playables/{playable_id}/validation`
   * @param {GetTiktokAdsPlayableValidationOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsPlayableValidation(options = {}) {
    return this._op('getTiktokAdsPlayableValidation', options);
  }

  /**
   * List portfolios and end cards.
   *
   * Creative portfolios (CTA, cards, stickers, end cards...) of the ad account. Maps to TikTok's `/creative/portfolio/list/` ([reference](https://business-api.tiktok.com/portal/docs?id=1766324010279938)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/creatives/portfolios`
   * @param {ListTiktokAdsPortfoliosOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsPortfolios(options = {}) {
    return this._op('listTiktokAdsPortfolios', options);
  }

  /**
   * Create a portfolio or end card.
   *
   * Creates one creative portfolio (`creative_portfolio_type`, `portfolio_content`). Maps to TikTok's `/creative/portfolio/create/` ([reference](https://business-api.tiktok.com/portal/docs?id=1739091950439426)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/portfolios`
   * @param {CreateTiktokAdsPortfolioOptions} [options]
   * @returns {Promise<Object>}
   */
  async createTiktokAdsPortfolio(options = {}) {
    return this._op('createTiktokAdsPortfolio', options);
  }

  /**
   * Delete portfolios or end cards.
   *
   * Deletes up to 100 portfolios (`creative_portfolio_ids`). Needs `confirm: true`. Maps to TikTok's `/creative/portfolio/delete/` ([reference](https://business-api.tiktok.com/portal/docs?id=1834560049625089)): parameters keep TikTok's names and types; the ad account is added by Upload-Post. Deletions cannot be undone.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/portfolios/delete`
   * @param {DeleteTiktokAdsPortfoliosOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsPortfolios(options = {}) {
    return this._op('deleteTiktokAdsPortfolios', options);
  }

  /**
   * Get a portfolio or end card.
   *
   * One creative portfolio. Maps to TikTok's `/creative/portfolio/get/` ([reference](https://business-api.tiktok.com/portal/docs?id=1739092113671170)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/creatives/portfolios/{creative_portfolio_id}`
   * @param {GetTiktokAdsPortfolioOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsPortfolio(options = {}) {
    return this._op('getTiktokAdsPortfolio', options);
  }

  /**
   * Create a creative pre-review task.
   *
   * Asks TikTok to pre-review up to 5 materials (videos, images, ad texts, landing pages) for one location before they are used. Changes nothing in the ad account. Maps to TikTok's `/creative/pre_review/task/create/` ([reference](https://business-api.tiktok.com/portal/docs?id=1874110632584577)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/pre-review`
   * @param {CreateTiktokAdsPreReviewTaskOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsPreReviewTask(options = {}) {
    return this._op('createTiktokAdsPreReviewTask', options);
  }

  /**
   * Creative pre-review result.
   *
   * Status and rejection reasons of a pre-review task. Maps to TikTok's `/creative/pre_review/task/get/` ([reference](https://business-api.tiktok.com/portal/docs?id=1874110636550082)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/creatives/pre-review/{task_id}`
   * @param {GetTiktokAdsPreReviewTaskOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsPreReviewTask(options = {}) {
    return this._op('getTiktokAdsPreReviewTask', options);
  }

  /**
   * Preview an ad or creative.
   *
   * Preview link and iframe of an ad, a creative being built or a card (`preview_type`). Changes nothing in the ad account. Maps to TikTok's `/creative/ads_preview/create/` ([reference](https://business-api.tiktok.com/portal/docs?id=1739403070695426)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/preview`
   * @param {PreviewTiktokAdsCreativeOptions} options
   * @returns {Promise<Object>}
   */
  async previewTiktokAdsCreative(options = {}) {
    return this._op('previewTiktokAdsCreative', options);
  }

  /**
   * Share creative assets.
   *
   * Shares library videos, images or music (`material_ids`, up to 20) with other ad accounts (`shared_advertiser_ids`, up to 10). Maps to TikTok's `/creative/asset/share/` ([reference](https://business-api.tiktok.com/portal/docs?id=1773192725768193)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/share`
   * @param {ShareTiktokAdsCreativesOptions} options
   * @returns {Promise<Object>}
   */
  async shareTiktokAdsCreatives(options = {}) {
    return this._op('shareTiktokAdsCreatives', options);
  }

  /**
   * Create Smart Fix tasks.
   *
   * Checks up to 10 videos for issues and creates a fix task for each video with issues (`fix_task_id`, `flaw_types`); videos without issues come back with their `video_id`. Maps to TikTok's `/video/fix/task/create/` ([reference](https://business-api.tiktok.com/portal/docs?id=1741468875279361)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/smart-fix`
   * @param {CreateTiktokAdsSmartFixTasksOptions} [options]
   * @returns {Promise<Object>}
   */
  async createTiktokAdsSmartFixTasks(options = {}) {
    return this._op('createTiktokAdsSmartFixTasks', options);
  }

  /**
   * Smart Fix task result.
   *
   * Status and fixed videos of a Smart Fix task. Maps to TikTok's `/video/fix/task/get/` ([reference](https://business-api.tiktok.com/portal/docs?id=1741469487859714)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/creatives/smart-fix/{task_id}`
   * @param {GetTiktokAdsSmartFixTaskOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsSmartFixTask(options = {}) {
    return this._op('getTiktokAdsSmartFixTask', options);
  }

  /**
   * Smart Text recommendations.
   *
   * Ad text recommendations for an ad group (not available for US/CA ad accounts). Changes nothing in the ad account. Maps to TikTok's `/creative/smart_text/generate/` ([reference](https://business-api.tiktok.com/portal/docs?id=1739084248002626)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/smart-text`
   * @param {GenerateTiktokAdsSmartTextOptions} options
   * @returns {Promise<Object>}
   */
  async generateTiktokAdsSmartText(options = {}) {
    return this._op('generateTiktokAdsSmartText', options);
  }

  /**
   * Smart Text feedback.
   *
   * Tells TikTok which recommended texts were used (`generated_text_id`, `selected_titles`). Maps to TikTok's `/creative/smart_text/feedback/` ([reference](https://business-api.tiktok.com/portal/docs?id=1739084248002626)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/creatives/smart-text/feedback`
   * @param {SendTiktokAdsSmartTextFeedbackOptions} options
   * @returns {Promise<Object>}
   */
  async sendTiktokAdsSmartTextFeedback(options = {}) {
    return this._op('sendTiktokAdsSmartTextFeedback', options);
  }

  /**
   * Rename a library video.
   *
   * Changes the `file_name` of a video (1-100 characters). Maps to TikTok's `/file/video/ad/update/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740049987749890)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `PATCH /api/uploadposts/ads/tiktok/creatives/videos/{video_id}`
   * @param {RenameTiktokAdsVideoOptions} options
   * @returns {Promise<Object>}
   */
  async renameTiktokAdsVideo(options = {}) {
    return this._op('renameTiktokAdsVideo', options);
  }

  /**
   * Suggested thumbnails of a video.
   *
   * Cover images TikTok suggests for a library video (`poster_number`, 1-10). Maps to TikTok's `/file/video/suggestcover/` ([reference](https://business-api.tiktok.com/portal/docs?id=1740051189071873)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/creatives/videos/{video_id}/thumbnails`
   * @param {ListTiktokAdsVideoThumbnailsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsVideoThumbnails(options = {}) {
    return this._op('listTiktokAdsVideoThumbnails', options);
  }

  /**
   * Popular hashtags.
   *
   * Popular hashtags by country, category and date range. `discovery_type` defaults to `HASHTAG`. Maps to TikTok's `/discovery/trending_list/` ([reference](https://business-api.tiktok.com/portal/docs?id=1825119032526849)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/discovery/hashtags`
   * @param {ListTiktokAdsTrendingHashtagsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsTrendingHashtags(options = {}) {
    return this._op('listTiktokAdsTrendingHashtags', options);
  }

  /**
   * Trending videos of hashtags.
   *
   * Top videos of up to 10 hashtags (`hashtag_ids`). `discovery_type` defaults to `HASHTAG`. Maps to TikTok's `/discovery/video_list/` ([reference](https://business-api.tiktok.com/portal/docs?id=1825119056527362)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/discovery/hashtags/videos`
   * @param {ListTiktokAdsHashtagVideosOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsHashtagVideos(options = {}) {
    return this._op('listTiktokAdsHashtagVideos', options);
  }

  /**
   * Details of a popular hashtag.
   *
   * Views, posts, trend and audience of a popular hashtag (`country_code` and `date_range` as in the list). `discovery_type` defaults to `HASHTAG`. Maps to TikTok's `/discovery/detail/` ([reference](https://business-api.tiktok.com/portal/docs?id=1825119047070721)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/discovery/hashtags/{hashtag_id}`
   * @param {GetTiktokAdsHashtagOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsHashtag(options = {}) {
    return this._op('getTiktokAdsHashtag', options);
  }

  /**
   * Upload a file.
   *
   * Uploads a file (image, music, video or playable) to TikTok and returns a `file_id` to use in the other uploads: multipart `file` (`upload_type` defaults to `FILE`, `signature` (MD5) computed when missing) or by URL (`upload_type: URL` + `url`, JSON). Multipart files up to 100 MB go through Upload-Post (`413`, `code`: `tiktok_ads_file_too_large`, above it): bigger files are uploaded by URL with `POST /uploadposts/ads/tiktok/files` (`upload_type: URL`) and used through their `file_id`. Maps to TikTok's `/file/temporarily/upload/` ([reference](https://business-api.tiktok.com/portal/docs?id=1737720893061122)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/files`
   * @param {UploadTiktokAdsFileOptions} options
   * @returns {Promise<Object>}
   */
  async uploadTiktokAdsFile(options = {}) {
    return this._op('uploadTiktokAdsFile', options);
  }

  /**
   * Finish a chunked upload.
   *
   * Completes a chunked upload and returns the `file_id`. Maps to TikTok's `/file/finish/upload/` ([reference](https://business-api.tiktok.com/portal/docs?id=1737721642924033)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/files/chunked/finish`
   * @param {FinishTiktokAdsChunkedUploadOptions} options
   * @returns {Promise<Object>}
   */
  async finishTiktokAdsChunkedUpload(options = {}) {
    return this._op('finishTiktokAdsChunkedUpload', options);
  }

  /**
   * Start a chunked upload.
   *
   * Starts a chunked upload of a large file (`size`, `content_type`); returns `upload_id` and the first chunk's offsets. Maps to TikTok's `/file/start/upload/` ([reference](https://business-api.tiktok.com/portal/docs?id=1737721229896705)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/files/chunked/start`
   * @param {StartTiktokAdsChunkedUploadOptions} options
   * @returns {Promise<Object>}
   */
  async startTiktokAdsChunkedUpload(options = {}) {
    return this._op('startTiktokAdsChunkedUpload', options);
  }

  /**
   * Send a file chunk.
   *
   * Sends one chunk (multipart `file`, up to 100 MB per chunk) at `start_offset`; the MD5 `signature` of the chunk is computed when missing. Returns the next chunk's offsets. Maps to TikTok's `/file/transfer/upload/` ([reference](https://business-api.tiktok.com/portal/docs?id=1737721489945601)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/files/chunked/transfer`
   * @param {TransferTiktokAdsFileChunkOptions} options
   * @returns {Promise<Object>}
   */
  async transferTiktokAdsFileChunk(options = {}) {
    return this._op('transferTiktokAdsFileChunk', options);
  }

  /**
   * Check file names.
   *
   * Whether video or image names are already used in the library (`file_name` + `file_type`, or `files`). Maps to TikTok's `/file/name/check/` ([reference](https://business-api.tiktok.com/portal/docs?id=1759130033155073)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/files/name-check`
   * @param {CheckTiktokAdsFileNamesOptions} [options]
   * @returns {Promise<Object>}
   */
  async checkTiktokAdsFileNames(options = {}) {
    return this._op('checkTiktokAdsFileNames', options);
  }

  /**
   * List TikTok GMV Max campaigns.
   *
   * GMV Max campaigns of the ad account (`/gmv_max/campaign/get/`); `filtering.gmv_max_promotion_types` is required by TikTok. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1826463372290177
   *
   * `GET /api/uploadposts/ads/tiktok/gmv-max/campaigns`
   * @param {ListTiktokAdsGmvMaxCampaignsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsGmvMaxCampaigns(options = {}) {
    return this._op('listTiktokAdsGmvMaxCampaigns', options);
  }

  /**
   * Create a TikTok GMV Max campaign.
   *
   * Creates a Product or LIVE GMV Max campaign (`/campaign/gmv_max/create/`). TikTok has no status field here: the campaign delivers as soon as it is created, so it commits ad spend: it needs `confirm: true` and is switched off in Upload-Post for now (`403 tiktok_ads_spend_ops_disabled`). TikTok's `request_id` (idempotency) is generated when missing (derived from `idempotency_key` when given). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1822000988713089
   *
   * `POST /api/uploadposts/ads/tiktok/gmv-max/campaigns`
   * @param {CreateTiktokAdsGmvMaxCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsGmvMaxCampaign(options = {}) {
    return this._op('createTiktokAdsGmvMaxCampaign', options);
  }

  /**
   * Get a TikTok GMV Max campaign.
   *
   * Details of a GMV Max campaign (`/campaign/gmv_max/info/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1822000968821762
   *
   * `GET /api/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}`
   * @param {GetTiktokAdsGmvMaxCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsGmvMaxCampaign(options = {}) {
    return this._op('getTiktokAdsGmvMaxCampaign', options);
  }

  /**
   * Update a TikTok GMV Max campaign.
   *
   * Updates a GMV Max campaign: ROI target, budget, products, posts, schedule, name (`/campaign/gmv_max/update/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1822001009002497
   *
   * `PATCH /api/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}`
   * @param {UpdateTiktokAdsGmvMaxCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsGmvMaxCampaign(options = {}) {
    return this._op('updateTiktokAdsGmvMaxCampaign', options);
  }

  /**
   * Remove or add back creatives of a TikTok GMV Max campaign.
   *
   * Removes posts from an active GMV Max campaign or adds removed ones back (`action`: `REMOVE` | `ADD`; `/campaign/gmv_max/creative/update/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1861260625563202
   *
   * `POST /api/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/creatives`
   * @param {UpdateTiktokAdsGmvMaxCreativesOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsGmvMaxCreatives(options = {}) {
    return this._op('updateTiktokAdsGmvMaxCreatives', options);
  }

  /**
   * Delete a TikTok GMV Max campaign.
   *
   * Deletes a GMV Max campaign (`/campaign/gmv_max/status/update/` with `operation_status: DELETE`). Cannot be undone: send `confirm: true`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1884535093366786
   *
   * `POST /api/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/delete`
   * @param {DeleteTiktokAdsGmvMaxCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsGmvMaxCampaign(options = {}) {
    return this._op('deleteTiktokAdsGmvMaxCampaign', options);
  }

  /**
   * Pause a TikTok GMV Max campaign.
   *
   * Pauses a GMV Max campaign (`/campaign/gmv_max/status/update/` with `operation_status: DISABLE`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1884535093366786
   *
   * `POST /api/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/pause`
   * @param {PauseTiktokAdsGmvMaxCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async pauseTiktokAdsGmvMaxCampaign(options = {}) {
    return this._op('pauseTiktokAdsGmvMaxCampaign', options);
  }

  /**
   * Resume a TikTok GMV Max campaign.
   *
   * Enables a paused GMV Max campaign (`/campaign/gmv_max/status/update/` with `operation_status: ENABLE`); it starts delivering again. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1884535093366786
   *
   * `POST /api/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/resume`
   * @param {ResumeTiktokAdsGmvMaxCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async resumeTiktokAdsGmvMaxCampaign(options = {}) {
    return this._op('resumeTiktokAdsGmvMaxCampaign', options);
  }

  /**
   * List the sessions of a TikTok GMV Max campaign.
   *
   * Max delivery and creative boost sessions of a Product GMV Max campaign (`/campaign/gmv_max/session/list/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1835246996436162
   *
   * `GET /api/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/sessions`
   * @param {ListTiktokAdsGmvMaxSessionsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsGmvMaxSessions(options = {}) {
    return this._op('listTiktokAdsGmvMaxSessions', options);
  }

  /**
   * Create a TikTok GMV Max session.
   *
   * Creates a max delivery session for a product or a creative boost session for a post (`/campaign/gmv_max/session/create/`). It adds a daily budget on top of the campaign's and starts now (no status field), so it commits ad spend: it needs `confirm: true` and is switched off in Upload-Post for now (`403 tiktok_ads_spend_ops_disabled`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1835246967275522
   *
   * `POST /api/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/sessions`
   * @param {CreateTiktokAdsGmvMaxSessionOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsGmvMaxSession(options = {}) {
    return this._op('createTiktokAdsGmvMaxSession', options);
  }

  /**
   * Create shop-level customized TikTok posts.
   *
   * Creates shop-level customized TikTok posts for GMV Max (`/gmv_max/creation/custom_anchor_video_list/create/`); `result.failure_list` lists the ones TikTok could not create. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1866513154013585
   *
   * `POST /api/uploadposts/ads/tiktok/gmv-max/custom-posts`
   * @param {CreateTiktokAdsGmvMaxCustomPostsOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsGmvMaxCustomPosts(options = {}) {
    return this._op('createTiktokAdsGmvMaxCustomPosts', options);
  }

  /**
   * Get product links of customized TikTok posts.
   *
   * Product linkage details of the videos in customized posts (`/gmv_max/creation/shop_video/video_anchors/`; TikTok reads them with POST). Changes nothing. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1866513161692161
   *
   * `POST /api/uploadposts/ads/tiktok/gmv-max/custom-posts/anchors`
   * @param {GetTiktokAdsGmvMaxPostAnchorsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsGmvMaxPostAnchors(options = {}) {
    return this._op('getTiktokAdsGmvMaxPostAnchors', options);
  }

  /**
   * Delete customized TikTok posts.
   *
   * Deletes shop-level customized TikTok posts (`/gmv_max/creation/custom_anchor_video_list/delete/`). Cannot be undone: send `confirm: true`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1866513159202306
   *
   * `POST /api/uploadposts/ads/tiktok/gmv-max/custom-posts/delete`
   * @param {DeleteTiktokAdsGmvMaxCustomPostsOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsGmvMaxCustomPosts(options = {}) {
    return this._op('deleteTiktokAdsGmvMaxCustomPosts', options);
  }

  /**
   * List customized TikTok posts.
   *
   * Customized TikTok posts of a shop (`/gmv_max/creation/custom_anchor_video_list/get/`; TikTok reads them with POST). Changes nothing. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1866513156712449
   *
   * `POST /api/uploadposts/ads/tiktok/gmv-max/custom-posts/list`
   * @param {ListTiktokAdsGmvMaxCustomPostsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsGmvMaxCustomPosts(options = {}) {
    return this._op('listTiktokAdsGmvMaxCustomPosts', options);
  }

  /**
   * Get the TikTok Shop exclusive authorization of the ad account.
   *
   * Whether the ad account is the one authorized to run GMV Max for a shop (`/gmv_max/exclusive_authorization/get/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1822001184635905
   *
   * `GET /api/uploadposts/ads/tiktok/gmv-max/exclusive-authorization`
   * @param {GetTiktokAdsGmvMaxExclusiveAuthorizationOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsGmvMaxExclusiveAuthorization(options = {}) {
    return this._op('getTiktokAdsGmvMaxExclusiveAuthorization', options);
  }

  /**
   * Grant the ad account exclusive GMV Max authorization for a TikTok Shop.
   *
   * Makes the connected ad account the only one that can run GMV Max for the shop and accepts TikTok's GMV Max guidelines (`/gmv_max/exclusive_authorization/create/`). The ad account authorized is the one Upload-Post resolves. Send `confirm: true`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1822001200356354
   *
   * `POST /api/uploadposts/ads/tiktok/gmv-max/exclusive-authorization`
   * @param {GrantTiktokAdsGmvMaxExclusiveAuthorizationOptions} options
   * @returns {Promise<Object>}
   */
  async grantTiktokAdsGmvMaxExclusiveAuthorization(options = {}) {
    return this._op('grantTiktokAdsGmvMaxExclusiveAuthorization', options);
  }

  /**
   * List identities for TikTok GMV Max.
   *
   * Identities (TikTok accounts) associated with a TikTok Shop for GMV Max (`/gmv_max/identity/get/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1822001101474882
   *
   * `GET /api/uploadposts/ads/tiktok/gmv-max/identities`
   * @param {ListTiktokAdsGmvMaxIdentitiesOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsGmvMaxIdentities(options = {}) {
    return this._op('listTiktokAdsGmvMaxIdentities', options);
  }

  /**
   * Check TikTok Shopping Ads using identities or products.
   *
   * Enabled Shopping Ads currently using the given identities or products (`/gmv_max/occupied_custom_shop_ads/list/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1822001136924674
   *
   * `GET /api/uploadposts/ads/tiktok/gmv-max/occupancy`
   * @param {ListTiktokAdsGmvMaxOccupancyOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsGmvMaxOccupancy(options = {}) {
    return this._op('listTiktokAdsGmvMaxOccupancy', options);
  }

  /**
   * Get the recommended TikTok GMV Max ROI target and budget.
   *
   * Recommended ROI target and daily budget for a GMV Max campaign of a shop (`/gmv_max/bid/recommend/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1822001024720897
   *
   * `GET /api/uploadposts/ads/tiktok/gmv-max/recommendation`
   * @param {GetTiktokAdsGmvMaxRecommendationOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsGmvMaxRecommendation(options = {}) {
    return this._op('getTiktokAdsGmvMaxRecommendation', options);
  }

  /**
   * Delete a TikTok GMV Max session.
   *
   * Deletes a max delivery or creative boost session (`/campaign/gmv_max/session/delete/`). Cannot be undone: send `confirm: true`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1835246983475217
   *
   * `POST /api/uploadposts/ads/tiktok/gmv-max/sessions/delete`
   * @param {DeleteTiktokAdsGmvMaxSessionOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsGmvMaxSession(options = {}) {
    return this._op('deleteTiktokAdsGmvMaxSession', options);
  }

  /**
   * Get a TikTok GMV Max session.
   *
   * Details of a max delivery or creative boost session (`/campaign/gmv_max/session/get/` with `session_ids: [session_id]`); 404 if TikTok does not return it. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1835247031331842
   *
   * `GET /api/uploadposts/ads/tiktok/gmv-max/sessions/{session_id}`
   * @param {GetTiktokAdsGmvMaxSessionOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsGmvMaxSession(options = {}) {
    return this._op('getTiktokAdsGmvMaxSession', options);
  }

  /**
   * Update a TikTok GMV Max session.
   *
   * Updates the budget or schedule of a max delivery or creative boost session (`/campaign/gmv_max/session/update/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1835247009119233
   *
   * `PATCH /api/uploadposts/ads/tiktok/gmv-max/sessions/{session_id}`
   * @param {UpdateTiktokAdsGmvMaxSessionOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsGmvMaxSession(options = {}) {
    return this._op('updateTiktokAdsGmvMaxSession', options);
  }

  /**
   * List TikTok Shops for GMV Max.
   *
   * TikTok Shops the ad account can use in GMV Max campaigns (`/gmv_max/store/list/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1822001044479041
   *
   * `GET /api/uploadposts/ads/tiktok/gmv-max/stores`
   * @param {ListTiktokAdsGmvMaxStoresOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsGmvMaxStores(options = {}) {
    return this._op('listTiktokAdsGmvMaxStores', options);
  }

  /**
   * Check a TikTok Shop for Product GMV Max.
   *
   * Whether a TikTok Shop can be used in a Product GMV Max campaign (`/gmv_max/store/shop_ad_usage_check/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1822001084174338
   *
   * `GET /api/uploadposts/ads/tiktok/gmv-max/stores/availability`
   * @param {CheckTiktokAdsGmvMaxStoreOptions} options
   * @returns {Promise<Object>}
   */
  async checkTiktokAdsGmvMaxStore(options = {}) {
    return this._op('checkTiktokAdsGmvMaxStore', options);
  }

  /**
   * List posts for a TikTok Product GMV Max campaign.
   *
   * TikTok posts available for Product GMV Max campaigns of a shop (`/gmv_max/video/get/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1822001168512129
   *
   * `GET /api/uploadposts/ads/tiktok/gmv-max/videos`
   * @param {ListTiktokAdsGmvMaxVideosOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsGmvMaxVideos(options = {}) {
    return this._op('listTiktokAdsGmvMaxVideos', options);
  }

  /**
   * List Instant Pages.
   *
   * Instant Pages (lead forms, storefronts, app profile pages...) of the ad account. The TIP Editor SDK token operations are available through `POST /uploadposts/ads/tiktok/api/{endpoint}`. Maps to TikTok's `/page/get/` ([reference](https://business-api.tiktok.com/portal/docs?id=1820826387779586)): parameters keep TikTok's names and types; the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/instant-pages`
   * @param {ListTiktokAdsInstantPagesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsInstantPages(options = {}) {
    return this._op('listTiktokAdsInstantPages', options);
  }

  /**
   * Get a TikTok in-app link.
   *
   * TikTok in-app link for a URL (`/tool/open_url/`). Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738457335681026
   *
   * `GET /api/uploadposts/ads/tiktok/open-url`
   * @param {GetTiktokAdsOpenUrlOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsOpenUrl(options = {}) {
    return this._op('getTiktokAdsOpenUrl', options);
  }

  /**
   * List TikTok phone region codes.
   *
   * Region codes and calling codes for phone numbers (`/tool/phone_region_code/`). Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1774488637039618
   *
   * `GET /api/uploadposts/ads/tiktok/phone-region-codes`
   * @param {ListTiktokAdsPhoneRegionCodesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsPhoneRegionCodes(options = {}) {
    return this._op('listTiktokAdsPhoneRegionCodes', options);
  }

  /**
   * List TikTok Saved Audiences.
   *
   * Saved Audiences of the ad account (`/dmp/saved_audience/list/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1780154619404290
   *
   * `GET /api/uploadposts/ads/tiktok/saved-audiences`
   * @param {ListTiktokAdsSavedAudiencesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsSavedAudiences(options = {}) {
    return this._op('listTiktokAdsSavedAudiences', options);
  }

  /**
   * Create a TikTok Saved Audience.
   *
   * Saves a reusable targeting (`/dmp/saved_audience/create/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1780154541898754
   *
   * `POST /api/uploadposts/ads/tiktok/saved-audiences`
   * @param {CreateTiktokAdsSavedAudienceOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsSavedAudience(options = {}) {
    return this._op('createTiktokAdsSavedAudience', options);
  }

  /**
   * Delete TikTok Saved Audiences.
   *
   * Deletes Saved Audiences (`/dmp/saved_audience/delete/`). Cannot be undone: send `confirm: true`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1780154666312706
   *
   * `POST /api/uploadposts/ads/tiktok/saved-audiences/delete`
   * @param {DeleteTiktokAdsSavedAudiencesOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsSavedAudiences(options = {}) {
    return this._op('deleteTiktokAdsSavedAudiences', options);
  }

  /**
   * List identities with a TikTok Showcase.
   *
   * Identities with Showcase permission under the ad account (`/showcase/identity/get/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1759233549899778
   *
   * `GET /api/uploadposts/ads/tiktok/showcase/identities`
   * @param {ListTiktokAdsShowcaseIdentitiesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsShowcaseIdentities(options = {}) {
    return this._op('listTiktokAdsShowcaseIdentities', options);
  }

  /**
   * List the products of a TikTok Showcase.
   *
   * Products in a Showcase usable for the given regions (`/showcase/product/get/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1759233576199169
   *
   * `GET /api/uploadposts/ads/tiktok/showcase/products`
   * @param {ListTiktokAdsShowcaseProductsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsShowcaseProducts(options = {}) {
    return this._op('listTiktokAdsShowcaseProducts', options);
  }

  /**
   * List the regions of a TikTok Showcase.
   *
   * Countries or regions a Showcase (identity) can target (`/showcase/region/get/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1759233561597954
   *
   * `GET /api/uploadposts/ads/tiktok/showcase/regions`
   * @param {ListTiktokAdsShowcaseRegionsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsShowcaseRegions(options = {}) {
    return this._op('listTiktokAdsShowcaseRegions', options);
  }

  /**
   * List TikTok Shops of the ad account.
   *
   * Stores (TikTok Shops) available under the ad account (`/store/list/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1752267762718722
   *
   * `GET /api/uploadposts/ads/tiktok/stores`
   * @param {ListTiktokAdsStoresOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsStores(options = {}) {
    return this._op('listTiktokAdsStores', options);
  }

  /**
   * List the products of a TikTok Shop.
   *
   * Products of a TikTok Shop (`/store/product/get/`). `bc_id` is the Business Center that owns the shop and must be reachable with this connection (403 otherwise). TikTok's `advertiser_id` is sent when `filtering.ad_creation_eligible` is given. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1793482248880130
   *
   * `GET /api/uploadposts/ads/tiktok/stores/{store_id}/products`
   * @param {ListTiktokAdsStoreProductsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsStoreProducts(options = {}) {
    return this._op('listTiktokAdsStoreProducts', options);
  }

  /**
   * List TikTok action categories.
   *
   * Behavior (action) categories (`/tool/action_category/`). Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1737166752522241
   *
   * `GET /api/uploadposts/ads/tiktok/targeting/actions`
   * @param {ListTiktokAdsActionCategoriesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsActionCategories(options = {}) {
    return this._op('listTiktokAdsActionCategories', options);
  }

  /**
   * List TikTok targetable carriers.
   *
   * Carriers by country (`/tool/carrier/`). Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1737168013095938
   *
   * `GET /api/uploadposts/ads/tiktok/targeting/carriers`
   * @param {ListTiktokAdsCarriersOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsCarriers(options = {}) {
    return this._op('listTiktokAdsCarriers', options);
  }

  /**
   * List TikTok content exclusion categories.
   *
   * Content exclusion and vertical sensitivity categories (`/tool/content_exclusion/get/`). Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1769738074686465
   *
   * `GET /api/uploadposts/ads/tiktok/targeting/content-exclusions`
   * @param {ListTiktokAdsContentExclusionsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsContentExclusions(options = {}) {
    return this._op('listTiktokAdsContentExclusions', options);
  }

  /**
   * Get TikTok content exclusion categories by id.
   *
   * Details of content exclusion categories (`/tool/content_exclusion/info/`). Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1769738105333826
   *
   * `GET /api/uploadposts/ads/tiktok/targeting/content-exclusions/info`
   * @param {GetTiktokAdsContentExclusionsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsContentExclusions(options = {}) {
    return this._op('getTiktokAdsContentExclusions', options);
  }

  /**
   * List TikTok contextual tags.
   *
   * Available contextual tags (`/tool/contextual_tag/get/`). Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1747747118654465
   *
   * `GET /api/uploadposts/ads/tiktok/targeting/contextual-tags`
   * @param {ListTiktokAdsContextualTagsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsContextualTags(options = {}) {
    return this._op('listTiktokAdsContextualTags', options);
  }

  /**
   * Get TikTok contextual tags by id.
   *
   * Details of contextual tags (`/tool/contextual_tag/info/`). Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1747747180830722
   *
   * `GET /api/uploadposts/ads/tiktok/targeting/contextual-tags/info`
   * @param {GetTiktokAdsContextualTagsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsContextualTags(options = {}) {
    return this._op('getTiktokAdsContextualTags', options);
  }

  /**
   * List TikTok targetable device models.
   *
   * Device models (`/tool/device_model/`). Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1737172880570369
   *
   * `GET /api/uploadposts/ads/tiktok/targeting/device-models`
   * @param {ListTiktokAdsDeviceModelsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsDeviceModels(options = {}) {
    return this._op('listTiktokAdsDeviceModels', options);
  }

  /**
   * Search or get TikTok targeting hashtags.
   *
   * Searches targeting hashtags by `keywords` (`/tool/hashtag/recommend/` / `/tool/hashtag/get/`); with `ids` (comma list or JSON list, up to 50) or `keyword_ids`, gets their status (the second operation). Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1736271339521025; https://business-api.tiktok.com/portal/docs?id=1736280889167874
   *
   * `GET /api/uploadposts/ads/tiktok/targeting/hashtags`
   * @param {ListTiktokAdsTargetingHashtagsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsTargetingHashtags(options = {}) {
    return this._op('listTiktokAdsTargetingHashtags', options);
  }

  /**
   * Search or get TikTok additional interest categories.
   *
   * Searches additional interest categories (`/tool/interest_keyword/recommend/` / `/tool/interest_keyword/get/`): with `ids` (comma list or JSON list, up to 50) or `keyword_query`, gets them by id (the second operation). Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1763590884474882; https://business-api.tiktok.com/portal/docs?id=1763590894544897
   *
   * `GET /api/uploadposts/ads/tiktok/targeting/interest-keywords`
   * @param {ListTiktokAdsInterestKeywordsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsInterestKeywords(options = {}) {
    return this._op('listTiktokAdsInterestKeywords', options);
  }

  /**
   * List TikTok targetable internet service providers.
   *
   * Internet service providers of locations (`/tool/targeting/list/`). Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1762962378261506
   *
   * `GET /api/uploadposts/ads/tiktok/targeting/isps`
   * @param {ListTiktokAdsIspsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsIsps(options = {}) {
    return this._op('listTiktokAdsIsps', options);
  }

  /**
   * List TikTok targeting languages.
   *
   * Languages for targeting (`/tool/language/`). Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1737188554152962
   *
   * `GET /api/uploadposts/ads/tiktok/targeting/languages`
   * @param {ListTiktokAdsTargetingLanguagesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsTargetingLanguages(options = {}) {
    return this._op('listTiktokAdsTargetingLanguages', options);
  }

  /**
   * Get TikTok location targeting tags by id.
   *
   * Location targeting tags by id (`/tool/targeting/info/`). Changes nothing; cached for a day per ad account. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1761237001980929
   *
   * `POST /api/uploadposts/ads/tiktok/targeting/locations/info`
   * @param {GetTiktokAdsLocationTargetingInfoOptions} [options]
   * @returns {Promise<Object>}
   */
  async getTiktokAdsLocationTargetingInfo(options = {}) {
    return this._op('getTiktokAdsLocationTargetingInfo', options);
  }

  /**
   * Search TikTok location targeting tags.
   *
   * Location targeting tags matching keywords (`/tool/targeting/search/`). Changes nothing; cached for a day per ad account. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1761236883355649
   *
   * `POST /api/uploadposts/ads/tiktok/targeting/locations/search`
   * @param {SearchTiktokAdsLocationTargetingOptions} options
   * @returns {Promise<Object>}
   */
  async searchTiktokAdsLocationTargeting(options = {}) {
    return this._op('searchTiktokAdsLocationTargeting', options);
  }

  /**
   * List TikTok targetable OS versions.
   *
   * OS versions (`/tool/os_version/`). Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738308662898689
   *
   * `GET /api/uploadposts/ads/tiktok/targeting/os-versions`
   * @param {ListTiktokAdsOsVersionsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsOsVersions(options = {}) {
    return this._op('listTiktokAdsOsVersions', options);
  }

  /**
   * Get recommended TikTok targeting categories.
   *
   * Recommended interest and action categories (`/tool/targeting_category/recommend/`). Changes nothing; cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1736275204260866
   *
   * `POST /api/uploadposts/ads/tiktok/targeting/recommendations`
   * @param {RecommendTiktokAdsTargetingCategoriesOptions} options
   * @returns {Promise<Object>}
   */
  async recommendTiktokAdsTargetingCategories(options = {}) {
    return this._op('recommendTiktokAdsTargetingCategories', options);
  }

  /**
   * List TikTok targetable regions.
   *
   * Locations available to the ad account (`/search/region/`). Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1773644763581441
   *
   * `GET /api/uploadposts/ads/tiktok/targeting/regions`
   * @param {ListTiktokAdsTargetingRegionsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsTargetingRegions(options = {}) {
    return this._op('listTiktokAdsTargetingRegions', options);
  }

  /**
   * Search TikTok interest and behavior targeting.
   *
   * Interest and behavior categories and hashtags (`/targeting/search/`); TikTok's `data` in `results`. Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1796638342793218
   *
   * `GET /api/uploadposts/ads/tiktok/targeting/search`
   * @param {SearchTiktokAdsTargetingOptions} options
   * @returns {Promise<Object>}
   */
  async searchTiktokAdsTargeting(options = {}) {
    return this._op('searchTiktokAdsTargeting', options);
  }

  /**
   * List TikTok time zones.
   *
   * Time zones (`/tool/timezone/`). Cached for a day. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738455961470977
   *
   * `GET /api/uploadposts/ads/tiktok/timezones`
   * @param {ListTiktokAdsTimezonesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsTimezones(options = {}) {
    return this._op('listTiktokAdsTimezones', options);
  }

  /**
   * Balance and budget of the TikTok ad account.
   *
   * Balance and budget of ad accounts of a Business Center (`/advertiser/balance/get/`; `bc_id` required). Without `filtering`, only the resolved ad account (`filtering.keyword` = its id). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739939106470913
   *
   * `GET /api/uploadposts/ads/tiktok/account/balance`
   * @param {GetTiktokAdsAccountBalanceOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsAccountBalance(options = {}) {
    return this._op('getTiktokAdsAccountBalance', options);
  }

  /**
   * Transactions of the TikTok ad account.
   *
   * Transaction records of ad accounts of a Business Center (`/advertiser/transaction/get/`; `bc_id` required). Without `filtering`, only the resolved ad account (`filtering.keyword` = its id). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739939116353538
   *
   * `GET /api/uploadposts/ads/tiktok/account/transactions`
   * @param {ListTiktokAdsAccountTransactionsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsAccountTransactions(options = {}) {
    return this._op('listTiktokAdsAccountTransactions', options);
  }

  /**
   * TikTok Ad Network audience packages.
   *
   * Audience packages of the TikTok Ad Network for the ad account (`/pangle_audience_package/get/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740040177229826
   *
   * `GET /api/uploadposts/ads/tiktok/ad-network/audience-packages`
   * @param {ListTiktokAdsAdNetworkAudiencePackagesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsAdNetworkAudiencePackages(options = {}) {
    return this._op('listTiktokAdsAdNetworkAudiencePackages', options);
  }

  /**
   * TikTok Ad Network block list.
   *
   * Apps blocked from the ad account's TikTok Ad Network (Pangle) placements (`/pangle_block_list/get/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740039957181441
   *
   * `GET /api/uploadposts/ads/tiktok/ad-network/block-list`
   * @param {GetTiktokAdsAdNetworkBlockListOptions} [options]
   * @returns {Promise<Object>}
   */
  async getTiktokAdsAdNetworkBlockList(options = {}) {
    return this._op('getTiktokAdsAdNetworkBlockList', options);
  }

  /**
   * Update the TikTok Ad Network block list.
   *
   * Adds or removes apps of the TikTok Ad Network block list (`/pangle_block_list/update/`). With `clear_old_app: true` the current list is dropped first: send `confirm: true`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740040139110466
   *
   * `PATCH /api/uploadposts/ads/tiktok/ad-network/block-list`
   * @param {UpdateTiktokAdsAdNetworkBlockListOptions} [options]
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsAdNetworkBlockList(options = {}) {
    return this._op('updateTiktokAdsAdNetworkBlockList', options);
  }

  /**
   * Get the TikTok binding quota of an asset.
   *
   * Binding quota of an asset for the ad account (`/asset/bind/quota/`). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739659584022529
   *
   * `GET /api/uploadposts/ads/tiktok/assets/binding-quota`
   * @param {GetTiktokAdsAssetBindingQuotaOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsAssetBindingQuota(options = {}) {
    return this._op('getTiktokAdsAssetBindingQuota', options);
  }

  /**
   * Business Centers of the connection.
   *
   * Business Centers the connection of the ad account can reach (`/bc/get/`; `bc_id` filters to one). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1737115687501826
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers`
   * @param {ListTiktokAdsBusinessCentersOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenters(options = {}) {
    return this._op('listTiktokAdsBusinessCenters', options);
  }

  /**
   * Request access to TikTok ad accounts from a Business Center.
   *
   * Requests access to ad accounts for the Business Center (`/bc/advertiser/access/request/create/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1884646629242881
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/access-requests`
   * @param {CreateTiktokAdsBusinessCenterAccessRequestOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsBusinessCenterAccessRequest(options = {}) {
    return this._op('createTiktokAdsBusinessCenterAccessRequest', options);
  }

  /**
   * Business Center activity log.
   *
   * Activity log of the Business Center (`/changelog/get/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1820767460168705
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/activity-log`
   * @param {GetTiktokAdsBusinessCenterActivityLogOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsBusinessCenterActivityLog(options = {}) {
    return this._op('getTiktokAdsBusinessCenterActivityLog', options);
  }

  /**
   * Currencies and registration areas for ad accounts.
   *
   * Currencies and registration areas available for ad accounts of the Business Center (`/bc/advertiser/attribute/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1775752357139457
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/advertiser-attributes`
   * @param {GetTiktokAdsBusinessCenterAdvertiserAttributesOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsBusinessCenterAdvertiserAttributes(options = {}) {
    return this._op('getTiktokAdsBusinessCenterAdvertiserAttributes', options);
  }

  /**
   * Create a TikTok ad account in a Business Center.
   *
   * Creates an ad account in the Business Center (`/bc/advertiser/create/`). It commits or moves money: it needs `confirm: true` and is switched off in Upload-Post for now (`403 tiktok_ads_spend_ops_disabled`); ad accounts whose budget is locked in Upload-Post are refused (`403 tiktok_ads_budget_locked`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739939020318721
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/advertisers`
   * @param {CreateTiktokAdsBusinessCenterAdvertiserOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsBusinessCenterAdvertiser(options = {}) {
    return this._op('createTiktokAdsBusinessCenterAdvertiser', options);
  }

  /**
   * Disable a TikTok ad account of a Business Center.
   *
   * Disables an ad account of the Business Center (`/bc/advertiser/disable/`; the path id goes to TikTok's `advertiser_ids`). It commits or moves money: it needs `confirm: true` and is switched off in Upload-Post for now (`403 tiktok_ads_spend_ops_disabled`); ad accounts whose budget is locked in Upload-Post are refused (`403 tiktok_ads_budget_locked`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/advertisers/{target_advertiser_id}/disable`
   * @param {DisableTiktokAdsBusinessCenterAdvertiserOptions} options
   * @returns {Promise<Object>}
   */
  async disableTiktokAdsBusinessCenterAdvertiser(options = {}) {
    return this._op('disableTiktokAdsBusinessCenterAdvertiser', options);
  }

  /**
   * List TikTok asset groups.
   *
   * Asset groups of the Business Center (`/bc/asset_group/list/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1749001665910786
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/asset-groups`
   * @param {ListTiktokAdsBusinessCenterAssetGroupsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterAssetGroups(options = {}) {
    return this._op('listTiktokAdsBusinessCenterAssetGroups', options);
  }

  /**
   * Create a TikTok asset group.
   *
   * Creates an asset group (`/bc/asset_group/create/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1749001658583105
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/asset-groups`
   * @param {CreateTiktokAdsBusinessCenterAssetGroupOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsBusinessCenterAssetGroup(options = {}) {
    return this._op('createTiktokAdsBusinessCenterAssetGroup', options);
  }

  /**
   * Delete TikTok asset groups.
   *
   * Deletes asset groups (`/bc/asset_group/delete/`). Cannot be undone: send `confirm: true`. The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1749001673406466
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/asset-groups/delete`
   * @param {DeleteTiktokAdsBusinessCenterAssetGroupsOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsBusinessCenterAssetGroups(options = {}) {
    return this._op('deleteTiktokAdsBusinessCenterAssetGroups', options);
  }

  /**
   * Get a TikTok asset group.
   *
   * An asset group with its assets or members (`query_entity`) (`/bc/asset_group/get/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1749001669670913
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/asset-groups/{asset_group_id}`
   * @param {GetTiktokAdsBusinessCenterAssetGroupOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsBusinessCenterAssetGroup(options = {}) {
    return this._op('getTiktokAdsBusinessCenterAssetGroup', options);
  }

  /**
   * Update a TikTok asset group.
   *
   * Renames an asset group or changes its assets or members (`update_entity`) (`/bc/asset_group/update/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1749001662156801
   *
   * `PATCH /api/uploadposts/ads/tiktok/business-centers/{bc_id}/asset-groups/{asset_group_id}`
   * @param {UpdateTiktokAdsBusinessCenterAssetGroupOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsBusinessCenterAssetGroup(options = {}) {
    return this._op('updateTiktokAdsBusinessCenterAssetGroup', options);
  }

  /**
   * List TikTok Business Center assets.
   *
   * Assets of the Business Center you can access (`/bc/asset/get/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739432717798401
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/assets`
   * @param {ListTiktokAdsBusinessCenterAssetsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterAssets(options = {}) {
    return this._op('listTiktokAdsBusinessCenterAssets', options);
  }

  /**
   * List TikTok Business Center assets as admin.
   *
   * All assets of the Business Center, as an admin (`/bc/asset/admin/get/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739433007779841
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/admin`
   * @param {ListTiktokAdsBusinessCenterAdminAssetsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterAdminAssets(options = {}) {
    return this._op('listTiktokAdsBusinessCenterAdminAssets', options);
  }

  /**
   * Assign a TikTok Business Center asset to a member.
   *
   * Assigns an asset to a member of the Business Center (`/bc/asset/assign/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739438211077121
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/assign`
   * @param {AssignTiktokAdsBusinessCenterAssetOptions} options
   * @returns {Promise<Object>}
   */
  async assignTiktokAdsBusinessCenterAsset(options = {}) {
    return this._op('assignTiktokAdsBusinessCenterAsset', options);
  }

  /**
   * Delete TikTok assets from a Business Center.
   *
   * Deletes assets from the Business Center (`/bc/asset/admin/delete/`). Cannot be undone: send `confirm: true`. The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739657251102722
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/delete`
   * @param {DeleteTiktokAdsBusinessCenterAssetsOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsBusinessCenterAssets(options = {}) {
    return this._op('deleteTiktokAdsBusinessCenterAssets', options);
  }

  /**
   * List the members of a TikTok Business Center asset.
   *
   * Members with access to an asset (`/bc/asset/member/get/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739659558931458
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/members`
   * @param {ListTiktokAdsBusinessCenterAssetMembersOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterAssetMembers(options = {}) {
    return this._op('listTiktokAdsBusinessCenterAssetMembers', options);
  }

  /**
   * List the partners of a TikTok Business Center asset.
   *
   * Partners an asset is shared with (`/bc/asset/partner/get/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739663268166722
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/partners`
   * @param {ListTiktokAdsBusinessCenterAssetPartnersOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterAssetPartners(options = {}) {
    return this._op('listTiktokAdsBusinessCenterAssetPartners', options);
  }

  /**
   * Unassign a TikTok Business Center asset from a member.
   *
   * Removes a member's access to an asset (`/bc/asset/unassign/`). Cannot be undone: send `confirm: true`. The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739448126749698
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/unassign`
   * @param {UnassignTiktokAdsBusinessCenterAssetOptions} options
   * @returns {Promise<Object>}
   */
  async unassignTiktokAdsBusinessCenterAsset(options = {}) {
    return this._op('unassignTiktokAdsBusinessCenterAsset', options);
  }

  /**
   * Business Center balance.
   *
   * Balance of the Business Center (`/bc/balance/get/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739939128198145
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/balance`
   * @param {GetTiktokAdsBusinessCenterBalanceOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsBusinessCenterBalance(options = {}) {
    return this._op('getTiktokAdsBusinessCenterBalance', options);
  }

  /**
   * List TikTok billing groups.
   *
   * Billing groups of the Business Center (`/bc/billing_group/get/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738944324279297
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/billing-groups`
   * @param {ListTiktokAdsBusinessCenterBillingGroupsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterBillingGroups(options = {}) {
    return this._op('listTiktokAdsBusinessCenterBillingGroups', options);
  }

  /**
   * Create a TikTok billing group.
   *
   * Creates a billing group (`/bc/billing_group/create/`). It commits or moves money: it needs `confirm: true` and is switched off in Upload-Post for now (`403 tiktok_ads_spend_ops_disabled`); ad accounts whose budget is locked in Upload-Post are refused (`403 tiktok_ads_budget_locked`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738947780033537
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/billing-groups`
   * @param {CreateTiktokAdsBusinessCenterBillingGroupOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsBusinessCenterBillingGroup(options = {}) {
    return this._op('createTiktokAdsBusinessCenterBillingGroup', options);
  }

  /**
   * Update a TikTok billing group.
   *
   * Updates a billing group (`/bc/billing_group/update/`). It commits or moves money: it needs `confirm: true` and is switched off in Upload-Post for now (`403 tiktok_ads_spend_ops_disabled`); ad accounts whose budget is locked in Upload-Post are refused (`403 tiktok_ads_budget_locked`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738947843447809
   *
   * `PATCH /api/uploadposts/ads/tiktok/business-centers/{bc_id}/billing-groups/{billing_group_id}`
   * @param {UpdateTiktokAdsBusinessCenterBillingGroupOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsBusinessCenterBillingGroup(options = {}) {
    return this._op('updateTiktokAdsBusinessCenterBillingGroup', options);
  }

  /**
   * List the ad accounts of a TikTok billing group.
   *
   * Ad accounts of a billing group (`/bc/billing_group/advertiser/list/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738458108705794
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/billing-groups/{billing_group_id}/advertisers`
   * @param {ListTiktokAdsBusinessCenterBillingGroupAdvertisersOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterBillingGroupAdvertisers(options = {}) {
    return this._op('listTiktokAdsBusinessCenterBillingGroupAdvertisers', options);
  }

  /**
   * Budget change history of the ad account.
   *
   * Budget change history of the resolved ad account in this Business Center (`/bc/account/budget/changelog/get/`; the ad account is added by Upload-Post). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1830173979548674
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/budget-changes`
   * @param {ListTiktokAdsAdAccountBudgetChangesOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsAdAccountBudgetChanges(options = {}) {
    return this._op('listTiktokAdsAdAccountBudgetChanges', options);
  }

  /**
   * Upload a TikTok business certificate.
   *
   * Uploads a business certificate image for ad account creation (`/bc/image/upload/`; `multipart/form-data`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739938996913218
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/certificates`
   * @param {UploadTiktokAdsBusinessCenterCertificateOptions} options
   * @returns {Promise<Object>}
   */
  async uploadTiktokAdsBusinessCenterCertificate(options = {}) {
    return this._op('uploadTiktokAdsBusinessCenterCertificate', options);
  }

  /**
   * Business Center costs.
   *
   * Cost records of the Business Center and its ad accounts (`/bc/account/cost/get/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1829079287639041
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/costs`
   * @param {ListTiktokAdsBusinessCenterCostsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterCosts(options = {}) {
    return this._op('listTiktokAdsBusinessCenterCosts', options);
  }

  /**
   * List TikTok industries for new ad accounts.
   *
   * Industries you can use to create an ad account in the Business Center (`/bc/industry/get/`; TikTok's operation takes no `bc_id`: Upload-Post only checks the Business Center). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1883256234796033
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/industries`
   * @param {ListTiktokAdsBusinessCenterIndustriesOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterIndustries(options = {}) {
    return this._op('listTiktokAdsBusinessCenterIndustries', options);
  }

  /**
   * Invoice download tasks.
   *
   * Invoice download tasks of the Business Center (`/bc/invoice/task/list/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1754000504437762
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/invoice-tasks`
   * @param {ListTiktokAdsBusinessCenterInvoiceTasksOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterInvoiceTasks(options = {}) {
    return this._op('listTiktokAdsBusinessCenterInvoiceTasks', options);
  }

  /**
   * Create an invoice download task.
   *
   * Asynchronous download of invoices (`/bc/invoice/task/create/`). It only prepares a file: poll `GET .../invoice-tasks/{task_id}` for its `download_url`. The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1754000448122882
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/invoice-tasks`
   * @param {CreateTiktokAdsBusinessCenterInvoiceTaskOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsBusinessCenterInvoiceTask(options = {}) {
    return this._op('createTiktokAdsBusinessCenterInvoiceTask', options);
  }

  /**
   * Invoice download task.
   *
   * Status of an invoice download task and its `download_url` (`/bc/invoice/task/get/`). Once a `BILLING_REPORT` task is done TikTok answers the Excel file itself: it is returned as an attachment (`.xlsx`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1754000480307265
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/invoice-tasks/{task_id}`
   * @param {GetTiktokAdsBusinessCenterInvoiceTaskOptions} options
   * @returns {Promise<Object|Buffer|string>} The JSON answer, or the file (a Buffer; a string for a text file)
   */
  async getTiktokAdsBusinessCenterInvoiceTask(options = {}) {
    return this._op('getTiktokAdsBusinessCenterInvoiceTask', options);
  }

  /**
   * Business Center invoices.
   *
   * Invoices of the Business Center (`/bc/invoice/get/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740295890332674
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/invoices`
   * @param {ListTiktokAdsBusinessCenterInvoicesOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterInvoices(options = {}) {
    return this._op('listTiktokAdsBusinessCenterInvoices', options);
  }

  /**
   * Unpaid amount of a Business Center.
   *
   * Unpaid amount of the Business Center (`/bc/invoice/unpaid/get/`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740295904843777
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/invoices/unpaid`
   * @param {GetTiktokAdsBusinessCenterUnpaidAmountOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsBusinessCenterUnpaidAmount(options = {}) {
    return this._op('getTiktokAdsBusinessCenterUnpaidAmount', options);
  }

  /**
   * Download a Business Center invoice.
   *
   * The PDF of one invoice (`/bc/invoice/download/`), streamed. The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1754000198430722
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/invoices/{invoice_id}/download`
   * @param {DownloadTiktokAdsBusinessCenterInvoiceOptions} options
   * @returns {Promise<Buffer>} The file
   */
  async downloadTiktokAdsBusinessCenterInvoice(options = {}) {
    return this._op('downloadTiktokAdsBusinessCenterInvoice', options);
  }

  /**
   * List TikTok Business Center members.
   *
   * Members of the Business Center (`/bc/member/get/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739939404802049
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/members`
   * @param {ListTiktokAdsBusinessCenterMembersOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterMembers(options = {}) {
    return this._op('listTiktokAdsBusinessCenterMembers', options);
  }

  /**
   * Update a TikTok Business Center member.
   *
   * Updates a member's name or role (`/bc/member/update/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739696704424961
   *
   * `PATCH /api/uploadposts/ads/tiktok/business-centers/{bc_id}/members`
   * @param {UpdateTiktokAdsBusinessCenterMemberOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsBusinessCenterMember(options = {}) {
    return this._op('updateTiktokAdsBusinessCenterMember', options);
  }

  /**
   * Delete a TikTok Business Center member.
   *
   * Removes a member or revokes an invitation (`/bc/member/delete/`). Cannot be undone: send `confirm: true`. The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739939482851329
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/members/delete`
   * @param {DeleteTiktokAdsBusinessCenterMemberOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsBusinessCenterMember(options = {}) {
    return this._op('deleteTiktokAdsBusinessCenterMember', options);
  }

  /**
   * Invite members to a TikTok Business Center.
   *
   * Invites members by email (`/bc/member/invite/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739939455765505
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/members/invite`
   * @param {InviteTiktokAdsBusinessCenterMembersOptions} options
   * @returns {Promise<Object>}
   */
  async inviteTiktokAdsBusinessCenterMembers(options = {}) {
    return this._op('inviteTiktokAdsBusinessCenterMembers', options);
  }

  /**
   * Create a TikTok Organization Account.
   *
   * Creates an Organization Account in the Business Center (`/bc/oa/create/`; allowlist-only at TikTok). JSON or `multipart/form-data` (with `profile_image`); Upload-Post always sends it to TikTok as multipart. The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1855027199571138
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/organization-accounts`
   * @param {CreateTiktokAdsBusinessCenterOrganizationAccountOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsBusinessCenterOrganizationAccount(options = {}) {
    return this._op('createTiktokAdsBusinessCenterOrganizationAccount', options);
  }

  /**
   * List TikTok Business Center partners.
   *
   * Partners of the Business Center (`/bc/partner/get/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739662727395330
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/partners`
   * @param {ListTiktokAdsBusinessCenterPartnersOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterPartners(options = {}) {
    return this._op('listTiktokAdsBusinessCenterPartners', options);
  }

  /**
   * Add a TikTok Business Center partner.
   *
   * Adds a partner to the Business Center and shares assets with it (`/bc/partner/add/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739662756510721
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/partners`
   * @param {AddTiktokAdsBusinessCenterPartnerOptions} options
   * @returns {Promise<Object>}
   */
  async addTiktokAdsBusinessCenterPartner(options = {}) {
    return this._op('addTiktokAdsBusinessCenterPartner', options);
  }

  /**
   * Stop sharing TikTok assets with a partner.
   *
   * Cancels the sharing of assets with a partner (`/bc/partner/asset/delete/`). Cannot be undone: send `confirm: true`. The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739662800930817
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/partners/assets/delete`
   * @param {DeleteTiktokAdsBusinessCenterPartnerAssetsOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsBusinessCenterPartnerAssets(options = {}) {
    return this._op('deleteTiktokAdsBusinessCenterPartnerAssets', options);
  }

  /**
   * Delete a TikTok Business Center partner.
   *
   * Removes a partner (`/bc/partner/delete/`). Cannot be undone: send `confirm: true`. The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739662779301890
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/partners/delete`
   * @param {DeleteTiktokAdsBusinessCenterPartnerOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsBusinessCenterPartner(options = {}) {
    return this._op('deleteTiktokAdsBusinessCenterPartner', options);
  }

  /**
   * List the assets of a TikTok partner.
   *
   * Assets shared with or by a partner (`/bc/partner/asset/get/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739662828320769
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/partners/{partner_id}/assets`
   * @param {ListTiktokAdsBusinessCenterPartnerAssetsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterPartnerAssets(options = {}) {
    return this._op('listTiktokAdsBusinessCenterPartnerAssets', options);
  }

  /**
   * List ad accounts linked to a TikTok pixel.
   *
   * Ad accounts linked to a pixel of the Business Center (`/bc/pixel/link/get/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1753994966965249
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/pixels/links`
   * @param {ListTiktokAdsBusinessCenterPixelLinksOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterPixelLinks(options = {}) {
    return this._op('listTiktokAdsBusinessCenterPixelLinks', options);
  }

  /**
   * Link or unlink a TikTok pixel and ad accounts.
   *
   * Links a pixel of the Business Center to ad accounts, or unlinks it (`/bc/pixel/link/update/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1753994950327297
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/pixels/links`
   * @param {UpdateTiktokAdsBusinessCenterPixelLinksOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsBusinessCenterPixelLinks(options = {}) {
    return this._op('updateTiktokAdsBusinessCenterPixelLinks', options);
  }

  /**
   * Transfer a TikTok pixel to a Business Center.
   *
   * Moves a pixel from its ad account to the Business Center (`/bc/pixel/transfer/`). Cannot be undone: send `confirm: true`. The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1753994928261122
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/pixels/transfer`
   * @param {TransferTiktokAdsBusinessCenterPixelOptions} options
   * @returns {Promise<Object>}
   */
  async transferTiktokAdsBusinessCenterPixel(options = {}) {
    return this._op('transferTiktokAdsBusinessCenterPixel', options);
  }

  /**
   * List TikTok qualifications of a Business Center.
   *
   * Qualifications within the Business Center (`/bc/advertiser/qualification/get/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1770118680584194
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/qualifications`
   * @param {ListTiktokAdsBusinessCenterQualificationsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterQualifications(options = {}) {
    return this._op('listTiktokAdsBusinessCenterQualifications', options);
  }

  /**
   * List ad accounts linked to a TikTok account.
   *
   * Ad accounts linked to a TikTok account in the Business Center (`/bc/asset/advertiser/assigned/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1855027294743554
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/advertisers`
   * @param {ListTiktokAdsBusinessCenterTiktokAccountAdvertisersOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterTiktokAccountAdvertisers(options = {}) {
    return this._op('listTiktokAdsBusinessCenterTiktokAccountAdvertisers', options);
  }

  /**
   * Link a TikTok account to an ad account.
   *
   * Links a TikTok account of the Business Center to an ad account (`/bc/asset/advertiser/assign/`). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1846868953025538
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/advertisers/assign`
   * @param {AssignTiktokAdsBusinessCenterTiktokAccountAdvertiserOptions} options
   * @returns {Promise<Object>}
   */
  async assignTiktokAdsBusinessCenterTiktokAccountAdvertiser(options = {}) {
    return this._op('assignTiktokAdsBusinessCenterTiktokAccountAdvertiser', options);
  }

  /**
   * Unlink a TikTok account from an ad account.
   *
   * Unlinks a TikTok account of the Business Center from an ad account (`/bc/asset/advertiser/unassign/`). Cannot be undone: send `confirm: true`. The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1855027260369921
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/advertisers/unassign`
   * @param {UnassignTiktokAdsBusinessCenterTiktokAccountAdvertiserOptions} options
   * @returns {Promise<Object>}
   */
  async unassignTiktokAdsBusinessCenterTiktokAccountAdvertiser(options = {}) {
    return this._op('unassignTiktokAdsBusinessCenterTiktokAccountAdvertiser', options);
  }

  /**
   * Get a TikTok account ad delivery authorization URL.
   *
   * Builds the URL a TikTok account owner opens (or scans as a QR code) to grant ad delivery permissions to the Business Center (`/bc/asset/account/authorization/`; TikTok's `bc_auth_qr_code`). Changes nothing by itself. The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1846868897541122
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/authorization-url`
   * @param {GetTiktokAdsBusinessCenterTiktokAccountAuthorizationUrlOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsBusinessCenterTiktokAccountAuthorizationUrl(options = {}) {
    return this._op('getTiktokAdsBusinessCenterTiktokAccountAuthorizationUrl', options);
  }

  /**
   * Request to link a TikTok account to a Business Center.
   *
   * Requests to link a TikTok account to the Business Center (`/bc/asset/tt_account/link/`); the owner accepts with `link_url`. The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1879660350792706
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/link`
   * @param {LinkTiktokAdsBusinessCenterTiktokAccountOptions} options
   * @returns {Promise<Object>}
   */
  async linkTiktokAdsBusinessCenterTiktokAccount(options = {}) {
    return this._op('linkTiktokAdsBusinessCenterTiktokAccount', options);
  }

  /**
   * Unlink a TikTok account from a Business Center.
   *
   * Unlinks TikTok accounts from the Business Center (`/bc/asset/tt_account/unlink/`). Cannot be undone: send `confirm: true`. The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1879660354954833
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/unlink`
   * @param {UnlinkTiktokAdsBusinessCenterTiktokAccountOptions} options
   * @returns {Promise<Object>}
   */
  async unlinkTiktokAdsBusinessCenterTiktokAccount(options = {}) {
    return this._op('unlinkTiktokAdsBusinessCenterTiktokAccount', options);
  }

  /**
   * Business Center transactions.
   *
   * Transaction records. With TikTok's `transaction_level` (`BC`, `ADVERTISER`, `PAYMENT_PORTFOLIO`) they come from `/bc/account/transaction/get/` (Business Center or its ad accounts); without it from `/bc/transaction/get/` (the Business Center, with `transaction_summary`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1792849810925569 https://business-api.tiktok.com/portal/docs?id=1739939140408322
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/transactions`
   * @param {ListTiktokAdsBusinessCenterTransactionsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBusinessCenterTransactions(options = {}) {
    return this._op('listTiktokAdsBusinessCenterTransactions', options);
  }

  /**
   * Business Center payment.
   *
   * Moves balance between the Business Center and an ad account (`/bc/transfer/`; the body's `advertiser_id` is the ad account the money goes to or comes from, not the account that picks the connection). It moves money: it needs `confirm: true` and is switched off in Upload-Post for now (`403 tiktok_ads_spend_ops_disabled`); ad accounts whose budget is locked in Upload-Post are always refused (`403 tiktok_ads_budget_locked`). The Business Center (`bc_id`, required) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post.
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/transfer`
   * @param {TransferTiktokAdsBusinessCenterFundsOptions} options
   * @returns {Promise<Object>}
   */
  async transferTiktokAdsBusinessCenterFunds(options = {}) {
    return this._op('transferTiktokAdsBusinessCenterFunds', options);
  }

  /**
   * Check TikTok UnionPay verification requirement.
   *
   * Whether a business license needs UnionPay verification (`/bc/advertiser/unionpay_info/check/`; TikTok's operation takes no `bc_id`: Upload-Post only checks the Business Center). The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1813772238056449
   *
   * `GET /api/uploadposts/ads/tiktok/business-centers/{bc_id}/unionpay/check`
   * @param {CheckTiktokAdsBusinessCenterUnionpayOptions} options
   * @returns {Promise<Object>}
   */
  async checkTiktokAdsBusinessCenterUnionpay(options = {}) {
    return this._op('checkTiktokAdsBusinessCenterUnionpay', options);
  }

  /**
   * Submit TikTok UnionPay verification.
   *
   * Submits UnionPay verification for a business license (`/bc/advertiser/unionpay_info/submit/`). The representative's data goes to TikTok only: Upload-Post never stores or logs it. The Business Center (`bc_id` in the path) must be reachable with this TikTok connection (`403 tiktok_ads_permission_denied` otherwise; checked before TikTok is called). TikTok's parameters go unchanged (same names and nesting); the account parameters are checked by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1813772274039809
   *
   * `POST /api/uploadposts/ads/tiktok/business-centers/{bc_id}/unionpay/submit`
   * @param {SubmitTiktokAdsBusinessCenterUnionpayOptions} options
   * @returns {Promise<Object>}
   */
  async submitTiktokAdsBusinessCenterUnionpay(options = {}) {
    return this._op('submitTiktokAdsBusinessCenterUnionpay', options);
  }

  /**
   * TikTok Terms text.
   *
   * Text of a TikTok agreement for the ad account (`/term/get/`, e.g. `term_type=LeadAds`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1737191909315585
   *
   * `GET /api/uploadposts/ads/tiktok/terms`
   * @param {GetTiktokAdsTermsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsTerms(options = {}) {
    return this._op('getTiktokAdsTerms', options);
  }

  /**
   * Sign TikTok Terms for the ad account.
   *
   * Signs an agreement for the ad account (`/term/confirm/`). It is a legal commitment: send `confirm: true`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1737192284435457
   *
   * `POST /api/uploadposts/ads/tiktok/terms/sign`
   * @param {SignTiktokAdsTermsOptions} options
   * @returns {Promise<Object>}
   */
  async signTiktokAdsTerms(options = {}) {
    return this._op('signTiktokAdsTerms', options);
  }

  /**
   * Whether the ad account signed TikTok Terms.
   *
   * Whether the ad account signed an agreement (`/term/check/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1737192304571394
   *
   * `GET /api/uploadposts/ads/tiktok/terms/status`
   * @param {GetTiktokAdsTermsStatusOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsTermsStatus(options = {}) {
    return this._op('getTiktokAdsTermsStatus', options);
  }

  /**
   * TikTok for Business user of the connection.
   *
   * The TikTok for Business user who authorized the connection of the ad account (`/user/info/`; the email comes masked by TikTok). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739665513181185
   *
   * `GET /api/uploadposts/ads/tiktok/user`
   * @param {GetTiktokAdsUserOptions} [options]
   * @returns {Promise<Object>}
   */
  async getTiktokAdsUser(options = {}) {
    return this._op('getTiktokAdsUser', options);
  }

  /**
   * List TikTok blocked words.
   *
   * Blocked words of the ad account's ad comments (`/blockedword/list/`; `page_info` JSON-encoded). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739029260837889
   *
   * `GET /api/uploadposts/ads/tiktok/blocked-words`
   * @param {ListTiktokAdsBlockedWordsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsBlockedWords(options = {}) {
    return this._op('listTiktokAdsBlockedWords', options);
  }

  /**
   * Add TikTok blocked words.
   *
   * Adds words to the blocked word list: comments with them are hidden (`/blockedword/create/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739029218470913
   *
   * `POST /api/uploadposts/ads/tiktok/blocked-words`
   * @param {CreateTiktokAdsBlockedWordsOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsBlockedWords(options = {}) {
    return this._op('createTiktokAdsBlockedWords', options);
  }

  /**
   * Replace a TikTok blocked word.
   *
   * Replaces a blocked word with another (`/blockedword/update/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739029234526209
   *
   * `PATCH /api/uploadposts/ads/tiktok/blocked-words`
   * @param {UpdateTiktokAdsBlockedWordOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsBlockedWord(options = {}) {
    return this._op('updateTiktokAdsBlockedWord', options);
  }

  /**
   * Check whether words are blocked on TikTok.
   *
   * Whether each word is on the blocked word list (`/blockedword/check/`; `blocked_words` JSON-encoded). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739029247961089
   *
   * `GET /api/uploadposts/ads/tiktok/blocked-words/check`
   * @param {CheckTiktokAdsBlockedWordsOptions} options
   * @returns {Promise<Object>}
   */
  async checkTiktokAdsBlockedWords(options = {}) {
    return this._op('checkTiktokAdsBlockedWords', options);
  }

  /**
   * Delete TikTok blocked words.
   *
   * Removes words from the blocked word list (`/blockedword/delete/`). Cannot be undone: send `confirm: true`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739029277346817
   *
   * `POST /api/uploadposts/ads/tiktok/blocked-words/delete`
   * @param {DeleteTiktokAdsBlockedWordsOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsBlockedWords(options = {}) {
    return this._op('deleteTiktokAdsBlockedWords', options);
  }

  /**
   * Export TikTok blocked words.
   *
   * Starts an export of blocked words (`/blockedword/task/create/`); poll `GET /uploadposts/ads/tiktok/blocked-words/exports/{task_id}`. Changes nothing in the ad account. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739029296119809
   *
   * `POST /api/uploadposts/ads/tiktok/blocked-words/exports`
   * @param {CreateTiktokAdsBlockedWordExportOptions} [options]
   * @returns {Promise<Object>}
   */
  async createTiktokAdsBlockedWordExport(options = {}) {
    return this._op('createTiktokAdsBlockedWordExport', options);
  }

  /**
   * Status of a TikTok blocked word export.
   *
   * Status of a blocked word export (`/blockedword/task/check/`): `RUNNING`, `SUCCEED` or `FAILED`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739029311687681
   *
   * `GET /api/uploadposts/ads/tiktok/blocked-words/exports/{task_id}`
   * @param {GetTiktokAdsBlockedWordExportOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsBlockedWordExport(options = {}) {
    return this._op('getTiktokAdsBlockedWordExport', options);
  }

  /**
   * Download exported TikTok blocked words.
   *
   * The exported blocked words as a CSV file (`/blockedword/task/download/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739029325203457
   *
   * `GET /api/uploadposts/ads/tiktok/blocked-words/exports/{task_id}/download`
   * @param {DownloadTiktokAdsBlockedWordExportOptions} options
   * @returns {Promise<string>} The file
   */
  async downloadTiktokAdsBlockedWordExport(options = {}) {
    return this._op('downloadTiktokAdsBlockedWordExport', options);
  }

  /**
   * List comments on TikTok ads.
   *
   * Comments under the video ads of the ad account, paid and Spark Ads (`/comment/list/`; `search_field` + `search_value`, `start_time` and `end_time` required; list parameters JSON-encoded). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738086301876225
   *
   * `GET /api/uploadposts/ads/tiktok/comments`
   * @param {ListTiktokAdsAdCommentsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsAdComments(options = {}) {
    return this._op('listTiktokAdsAdComments', options);
  }

  /**
   * Delete a comment on a TikTok ad.
   *
   * Deletes a comment made with the ad's identity (`/comment/delete/`). Cannot be undone: send `confirm: true`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738957772267522
   *
   * `POST /api/uploadposts/ads/tiktok/comments/delete`
   * @param {DeleteTiktokAdsAdCommentOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsAdComment(options = {}) {
    return this._op('deleteTiktokAdsAdComment', options);
  }

  /**
   * Export comments on TikTok ads.
   *
   * Starts an export of comments (`/comment/task/create/`); poll `GET /uploadposts/ads/tiktok/comments/exports/{task_id}`. Changes nothing in the ad account. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738088144215041
   *
   * `POST /api/uploadposts/ads/tiktok/comments/exports`
   * @param {CreateTiktokAdsAdCommentExportOptions} [options]
   * @returns {Promise<Object>}
   */
  async createTiktokAdsAdCommentExport(options = {}) {
    return this._op('createTiktokAdsAdCommentExport', options);
  }

  /**
   * Status of a TikTok comment export.
   *
   * Status of a comment export (`/comment/task/check/`): `RUNNING`, `SUCCEED` or `FAILED`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738088242659330
   *
   * `GET /api/uploadposts/ads/tiktok/comments/exports/{task_id}`
   * @param {GetTiktokAdsAdCommentExportOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsAdCommentExport(options = {}) {
    return this._op('getTiktokAdsAdCommentExport', options);
  }

  /**
   * Download exported TikTok ad comments.
   *
   * The exported comments as a CSV file (`/comment/task/download/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738088341958658
   *
   * `GET /api/uploadposts/ads/tiktok/comments/exports/{task_id}/download`
   * @param {DownloadTiktokAdsAdCommentExportOptions} options
   * @returns {Promise<string>} The file
   */
  async downloadTiktokAdsAdCommentExport(options = {}) {
    return this._op('downloadTiktokAdsAdCommentExport', options);
  }

  /**
   * Related comments of a TikTok ad comment.
   *
   * A comment with its replies, or a reply with its original comment (`/comment/reference/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738086824859650
   *
   * `GET /api/uploadposts/ads/tiktok/comments/related`
   * @param {ListTiktokAdsRelatedAdCommentsOptions} options
   * @returns {Promise<Object>}
   */
  async listTiktokAdsRelatedAdComments(options = {}) {
    return this._op('listTiktokAdsRelatedAdComments', options);
  }

  /**
   * Reply to a comment on a TikTok ad.
   *
   * Publishes a reply to a first-level comment with the ad's identity (`/comment/post/`, `comment_type: REPLY`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738957702411265
   *
   * `POST /api/uploadposts/ads/tiktok/comments/reply`
   * @param {ReplyTiktokAdsToAdCommentOptions} options
   * @returns {Promise<Object>}
   */
  async replyTiktokAdsToAdComment(options = {}) {
    return this._op('replyTiktokAdsToAdComment', options);
  }

  /**
   * Hide or show comments on TikTok ads.
   *
   * Hides comments or makes them public again (`/comment/status/update/`, `operation` `HIDDEN` or `PUBLIC`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738086844585985
   *
   * `POST /api/uploadposts/ads/tiktok/comments/status`
   * @param {UpdateTiktokAdsAdCommentStatusOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsAdCommentStatus(options = {}) {
    return this._op('updateTiktokAdsAdCommentStatus', options);
  }

  /**
   * List TikTok lead form libraries.
   *
   * Form libraries (Business Center containers of leads) reachable with this connection (`/page/library/get/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740029915327489
   *
   * `GET /api/uploadposts/ads/tiktok/lead-forms/libraries`
   * @param {ListTiktokAdsLeadFormLibrariesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsLeadFormLibraries(options = {}) {
    return this._op('listTiktokAdsLeadFormLibraries', options);
  }

  /**
   * Migrate the leads of a TikTok ad account to a Business Center.
   *
   * Moves the leads of the ad account to a new form library of a Business Center (`/page/library/transfer/`); afterwards lead operations take `library_id` and only Business Center admins can download the leads. Cannot be undone: send `confirm: true`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1740029931324417
   *
   * `POST /api/uploadposts/ads/tiktok/lead-forms/libraries/transfer`
   * @param {TransferTiktokAdsLeadsToBusinessCenterOptions} options
   * @returns {Promise<Object>}
   */
  async transferTiktokAdsLeadsToBusinessCenter(options = {}) {
    return this._op('transferTiktokAdsLeadsToBusinessCenter', options);
  }

  /**
   * Fields of a TikTok Instant Form.
   *
   * Fields and metadata of an Instant Form (`/page/field/get/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739054080455681
   *
   * `GET /api/uploadposts/ads/tiktok/lead-forms/{page_id}/fields`
   * @param {GetTiktokAdsLeadFormFieldsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsLeadFormFields(options = {}) {
    return this._op('getTiktokAdsLeadFormFields', options);
  }

  /**
   * Get a TikTok Instant Form or direct message lead.
   *
   * One lead of an Instant Form (`lead_source: INSTANT_FORM` + `page_id`) or of direct messages (`DIRECT_MESSAGE`) (`/lead/get/`; TikTok takes no lead id). With `library_id` (a Business Center form library, after `POST /uploadposts/ads/tiktok/lead-forms/libraries/transfer`) the ad account is not sent to TikTok; without it, the connected ad account is. Lead data is personal data: Upload-Post passes it through and never logs or stores it. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1832112833212434
   *
   * `GET /api/uploadposts/ads/tiktok/leads`
   * @param {GetTiktokAdsLeadOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsLead(options = {}) {
    return this._op('getTiktokAdsLead', options);
  }

  /**
   * Fields of TikTok Instant Form or direct message leads.
   *
   * Fields and metadata of an Instant Form or of direct message leads (`/lead/field/get/`). With `library_id` (a Business Center form library, after `POST /uploadposts/ads/tiktok/lead-forms/libraries/transfer`) the ad account is not sent to TikTok; without it, the connected ad account is. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1832112377641026
   *
   * `GET /api/uploadposts/ads/tiktok/leads/fields`
   * @param {GetTiktokAdsLeadFieldsOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsLeadFields(options = {}) {
    return this._op('getTiktokAdsLeadFields', options);
  }

  /**
   * Create a TikTok lead download task.
   *
   * Starts a download of all the leads of an Instant Form (`page_id`) or an ad (`ad_id`) (`/page/lead/task/`); only ad account admins. Poll `GET /uploadposts/ads/tiktok/leads/tasks/{task_id}` until `status` is `SUCCEED`, then download the file within 10 minutes. With `task_id` in the body this call reads the task status instead (`200`, like TikTok). Send `lead_region` for leads stored in the EEA/Switzerland/UK (`eu`) or the US (`us`). With `library_id` (a Business Center form library, after `POST /uploadposts/ads/tiktok/lead-forms/libraries/transfer`) the ad account is not sent to TikTok; without it, the connected ad account is.
   *
   * `POST /api/uploadposts/ads/tiktok/leads/tasks`
   * @param {CreateTiktokAdsLeadDownloadTaskOptions} [options]
   * @returns {Promise<Object>}
   */
  async createTiktokAdsLeadDownloadTask(options = {}) {
    return this._op('createTiktokAdsLeadDownloadTask', options);
  }

  /**
   * Status of a TikTok lead download task.
   *
   * Status of a lead download task (TikTok's `/page/lead/task/` with `task_id`): `CREATED`, `RUNNING`, `SUCCEED` (with `file_name` and `file_type` `csv` or `zip`) or `FAILED`. Use the same `lead_region` as when it was created. With `library_id` (a Business Center form library, after `POST /uploadposts/ads/tiktok/lead-forms/libraries/transfer`) the ad account is not sent to TikTok; without it, the connected ad account is. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739052936772610
   *
   * `GET /api/uploadposts/ads/tiktok/leads/tasks/{task_id}`
   * @param {GetTiktokAdsLeadDownloadTaskOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsLeadDownloadTask(options = {}) {
    return this._op('getTiktokAdsLeadDownloadTask', options);
  }

  /**
   * Download TikTok leads.
   *
   * The leads of a finished download task (`/page/lead/task/download/`): CSV, or zip when the CSV is above 10 MB, streamed as TikTok sends it (`Cache-Control: no-store`). TikTok deletes the file 10 minutes after generating it (`file not exist` error). Use the same `lead_region` as the task. With `library_id` (a Business Center form library, after `POST /uploadposts/ads/tiktok/lead-forms/libraries/transfer`) the ad account is not sent to TikTok; without it, the connected ad account is. Lead data is personal data: Upload-Post passes it through and never logs or stores it. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post.
   *
   * `GET /api/uploadposts/ads/tiktok/leads/tasks/{task_id}/download`
   * @param {DownloadTiktokAdsLeadsOptions} options
   * @returns {Promise<Buffer>} The file
   */
  async downloadTiktokAdsLeads(options = {}) {
    return this._op('downloadTiktokAdsLeads', options);
  }

  /**
   * Get a TikTok test lead.
   *
   * The test lead of an Instant Form or of direct messages (`/page/lead/mock/get/`). With `library_id` (a Business Center form library, after `POST /uploadposts/ads/tiktok/lead-forms/libraries/transfer`) the ad account is not sent to TikTok; without it, the connected ad account is. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739048460493826
   *
   * `GET /api/uploadposts/ads/tiktok/leads/test`
   * @param {GetTiktokAdsTestLeadOptions} [options]
   * @returns {Promise<Object>}
   */
  async getTiktokAdsTestLead(options = {}) {
    return this._op('getTiktokAdsTestLead', options);
  }

  /**
   * Create a TikTok test lead.
   *
   * Creates a test lead for an Instant Form or for direct messages (`/page/lead/mock/create/`); only ad account admins. With `library_id` (a Business Center form library, after `POST /uploadposts/ads/tiktok/lead-forms/libraries/transfer`) the ad account is not sent to TikTok; without it, the connected ad account is. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739047132614722
   *
   * `POST /api/uploadposts/ads/tiktok/leads/test`
   * @param {CreateTiktokAdsTestLeadOptions} [options]
   * @returns {Promise<Object>}
   */
  async createTiktokAdsTestLead(options = {}) {
    return this._op('createTiktokAdsTestLead', options);
  }

  /**
   * Delete a TikTok test lead.
   *
   * Deletes a test lead (`/page/lead/mock/delete/`). Cannot be undone: send `confirm: true`. With `library_id` (a Business Center form library, after `POST /uploadposts/ads/tiktok/lead-forms/libraries/transfer`) the ad account is not sent to TikTok; without it, the connected ad account is. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1739049313198081
   *
   * `POST /api/uploadposts/ads/tiktok/leads/test/delete`
   * @param {DeleteTiktokAdsTestLeadOptions} options
   * @returns {Promise<Object>}
   */
  async deleteTiktokAdsTestLead(options = {}) {
    return this._op('deleteTiktokAdsTestLead', options);
  }

  /**
   * List TikTok automated rules.
   *
   * Automated rules by filters (`/optimizer/rule/list/`; `filtering` JSON-encoded), or by id with `rule_ids` (`/optimizer/rule/get/`; a JSON list or comma-separated ids). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738768861976578
   *
   * `GET /api/uploadposts/ads/tiktok/rules`
   * @param {ListTiktokAdsRulesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsRules(options = {}) {
    return this._op('listTiktokAdsRules', options);
  }

  /**
   * Create TikTok automated rules.
   *
   * Creates automated rules (`/optimizer/rule/create/`). Automated rules are your own: their actions can raise or lower budgets and bids, turn campaigns, ad groups or ads on or off and send notifications when their conditions match, without further confirmation. TikTok has no status field at creation (a new rule is on); Upload-Post creates the rules as you send them. Turn them off with `POST /uploadposts/ads/tiktok/rules/status` (`operate_type: TURN_OFF`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738767670852610
   *
   * `POST /api/uploadposts/ads/tiktok/rules`
   * @param {CreateTiktokAdsRulesOptions} [options]
   * @returns {Promise<Object>}
   */
  async createTiktokAdsRules(options = {}) {
    return this._op('createTiktokAdsRules', options);
  }

  /**
   * Update TikTok automated rules.
   *
   * Updates automated rules (`/optimizer/rule/update/`). Automated rules are your own: their actions can raise or lower budgets and bids, turn campaigns, ad groups or ads on or off and send notifications when their conditions match, without further confirmation. TikTok has no status field at creation (a new rule is on); Upload-Post creates the rules as you send them. Turn them off with `POST /uploadposts/ads/tiktok/rules/status` (`operate_type: TURN_OFF`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738769123170306
   *
   * `PATCH /api/uploadposts/ads/tiktok/rules`
   * @param {UpdateTiktokAdsRulesOptions} [options]
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsRules(options = {}) {
    return this._op('updateTiktokAdsRules', options);
  }

  /**
   * Bind or unbind objects to TikTok automated rules.
   *
   * Binds campaigns, ad groups or ads to rules, or unbinds them (`/optimizer/rule/batch_bind/`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738769164954626
   *
   * `POST /api/uploadposts/ads/tiktok/rules/bind`
   * @param {BindTiktokAdsRulesOptions} options
   * @returns {Promise<Object>}
   */
  async bindTiktokAdsRules(options = {}) {
    return this._op('bindTiktokAdsRules', options);
  }

  /**
   * Results of TikTok automated rules.
   *
   * Runs of the rules by filters (`/optimizer/rule/result/list/`; `filtering` JSON-encoded). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738769076676609
   *
   * `GET /api/uploadposts/ads/tiktok/rules/results`
   * @param {ListTiktokAdsRuleResultsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsRuleResults(options = {}) {
    return this._op('listTiktokAdsRuleResults', options);
  }

  /**
   * Details of a TikTok automated rule run.
   *
   * What a rule run did to each object (`/optimizer/rule/result/get/`): `result_id` is TikTok's `exec_id`; send its `rule_id`. A `result_detail` list (JSON-encoded) asks for several runs at once. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738769098314754
   *
   * `GET /api/uploadposts/ads/tiktok/rules/results/{result_id}`
   * @param {GetTiktokAdsRuleResultOptions} options
   * @returns {Promise<Object>}
   */
  async getTiktokAdsRuleResult(options = {}) {
    return this._op('getTiktokAdsRuleResult', options);
  }

  /**
   * Turn TikTok automated rules on or off, or delete them.
   *
   * Turns rules on or off or deletes them (`/optimizer/rule/update/status/`, `operate_type` `TURN_ON`, `TURN_OFF` or `DELETE`; all or none). `DELETE` cannot be undone: send `confirm: true`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1738769144119298
   *
   * `POST /api/uploadposts/ads/tiktok/rules/status`
   * @param {UpdateTiktokAdsRuleStatusOptions} options
   * @returns {Promise<Object>}
   */
  async updateTiktokAdsRuleStatus(options = {}) {
    return this._op('updateTiktokAdsRuleStatus', options);
  }

  /**
   * List TikTok welcome messages.
   *
   * Welcome messages of the ad account for Click-to-Message ads (`/creative/auto_message/get/`). `auto_message_type` defaults to `WELCOME_MESSAGE`. TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1822106498804738
   *
   * `GET /api/uploadposts/ads/tiktok/welcome-messages`
   * @param {ListTiktokAdsWelcomeMessagesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listTiktokAdsWelcomeMessages(options = {}) {
    return this._op('listTiktokAdsWelcomeMessages', options);
  }

  /**
   * Create a TikTok welcome message.
   *
   * Creates a welcome message (greeting and suggested questions) for Click-to-Message ads (`/creative/auto_message/create/`); TikTok reviews it (`audit_status`). TikTok's parameters go unchanged (same names and nesting); the ad account is added by Upload-Post. TikTok reference: https://business-api.tiktok.com/portal/docs?id=1822106113771521
   *
   * `POST /api/uploadposts/ads/tiktok/welcome-messages`
   * @param {CreateTiktokAdsWelcomeMessageOptions} options
   * @returns {Promise<Object>}
   */
  async createTiktokAdsWelcomeMessage(options = {}) {
    return this._op('createTiktokAdsWelcomeMessage', options);
  }

  // ---- Phone Numbers ----
  /**
   * Phone numbers: availability for this account.
   *
   * Whether the account can buy a number now and why not (`reason`: `phone_numbers_paid_plan_required`, `phone_numbers_limit_reached`, `purchase_velocity`, `phone_numbers_capacity`, `phone_numbers_not_configured`, `phone_numbers_account_suspended`), plus the current `terms_version`. Upload-Post numbers cannot call emergency services.
   *
   * `GET /api/uploadposts/phone-numbers/config`
   * @param {GetPhoneNumbersConfigOptions} [options]
   * @returns {Promise<Object>}
   */
  async getPhoneNumbersConfig(options = {}) {
    return this._op('getPhoneNumbersConfig', options);
  }

  /**
   * Countries and prices of phone numbers.
   *
   * Countries and number types on sale, cheapest first. Price per month in cents of the account's billing currency (3 to 30: $3 = 3 EUR = 3 GBP, the amount charged); `needs_kyc` = identity documents required; `sms` = can receive SMS, `sms_send` = can send.
   *
   * `GET /api/uploadposts/phone-numbers/countries`
   * @param {ListPhoneNumberCountriesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listPhoneNumberCountries(options = {}) {
    return this._op('listPhoneNumberCountries', options);
  }

  /**
   * Search numbers to buy.
   *
   * Numbers available now with their monthly price.
   *
   * `GET /api/uploadposts/phone-numbers/available`
   * @param {SearchAvailablePhoneNumbersOptions} options
   * @returns {Promise<Object>}
   */
  async searchAvailablePhoneNumbers(options = {}) {
    return this._op('searchAvailablePhoneNumbers', options);
  }

  /**
   * Buy a phone number.
   *
   * Charges the prorated price on the subscription first and orders the number once paid. Paid plans only. 200 = `active`. 202 `status`: `kyc_required` (nothing charged; send the documents of `fields_url` with the same body to POST /uploadposts/phone-numbers/kyc), `pending_regulatory` (paid; our carrier is reviewing the documents) or `pending_payment` (paid; our carrier is confirming the order: within about 15 minutes it ends `active`, `phone_number_activated` webhook, or `failed` with the charge refunded; poll GET /uploadposts/phone-numbers/{number_id}). Repeating the same `purchase_intent_id` returns the same number and never charges twice. API key only. No emergency calls.
   *
   * `POST /api/uploadposts/phone-numbers/purchase`
   * @param {PurchasePhoneNumberOptions} options
   * @returns {Promise<Object>}
   */
  async purchasePhoneNumber(options = {}) {
    return this._op('purchasePhoneNumber', options);
  }

  /**
   * Identity fields a country needs.
   *
   * The end-user fields every purchase needs and the carrier requirements of this country and type (`kind`: text, date, address, file).
   *
   * `GET /api/uploadposts/phone-numbers/kyc`
   * @param {GetPhoneNumberKycFieldsOptions} options
   * @returns {Promise<Object>}
   */
  async getPhoneNumberKycFields(options = {}) {
    return this._op('getPhoneNumberKycFields', options);
  }

  /**
   * Send identity documents and buy.
   *
   * Same body as the purchase plus `values` (requirement_id -> text) and `documents` (requirement_id -> `{filename, content_base64}`: PDF, JPG or PNG up to 10 MB, base64; sent to the carrier, not kept by Upload-Post). 202 `pending_regulatory` until approved, or `pending_payment` (paid; our carrier is confirming the order: within about 15 minutes it ends `active` or `failed` and refunded). Declined = `regulatory_declined` (`phone_number_declined` webhook): the payment is kept, the monthly charge paused; fix it with POST .../{number_id}/remediate (not fixed in 30 days, or released = refunded). Repeating the same `purchase_intent_id` returns the same number. API key only.
   *
   * `POST /api/uploadposts/phone-numbers/kyc`
   * @param {SubmitPhoneNumberKycOptions} options
   * @returns {Promise<Object>}
   */
  async submitPhoneNumberKyc(options = {}) {
    return this._op('submitPhoneNumberKyc', options);
  }

  /**
   * List phone numbers.
   *
   * Numbers of the account (pending and active unless `status` says otherwise).
   *
   * `GET /api/uploadposts/phone-numbers`
   * @param {ListPhoneNumbersOptions} [options]
   * @returns {Promise<Object>}
   */
  async listPhoneNumbers(options = {}) {
    return this._op('listPhoneNumbers', options);
  }

  /**
   * Get a phone number.
   *
   * One number.
   *
   * `GET /api/uploadposts/phone-numbers/{number_id}`
   * @param {GetPhoneNumberOptions} options
   * @returns {Promise<Object>}
   */
  async getPhoneNumber(options = {}) {
    return this._op('getPhoneNumber', options);
  }

  /**
   * Release a phone number.
   *
   * Final: WhatsApp and anything else using the number stop working and the carrier may give it to someone else later. Needs `confirm=true` (query or JSON body). The monthly charge stops (no proration). Releasing a number whose identity review was declined (`regulatory_declined`) cancels the purchase and refunds it.
   *
   * `DELETE /api/uploadposts/phone-numbers/{number_id}`
   * @param {ReleasePhoneNumberOptions} options
   * @returns {Promise<Object>}
   */
  async releasePhoneNumber(options = {}) {
    return this._op('releasePhoneNumber', options);
  }

  /**
   * Call settings of a number.
   *
   * Forwarding (`forward_to` as `tel:+E164`, only to geographic or mobile numbers in the number's country or the end user's country; `null` = off), voicemail, recording and transcription. Forwarded calls show this number as caller ID. Voicemail always tells the caller the call is recorded and transcribed; with recording off, calls are only logged as missed.
   *
   * `PATCH /api/uploadposts/phone-numbers/{number_id}/voice`
   * @param {UpdatePhoneNumberVoiceOptions} options
   * @returns {Promise<Object>}
   */
  async updatePhoneNumberVoice(options = {}) {
    return this._op('updatePhoneNumberVoice', options);
  }

  /**
   * Send an SMS.
   *
   * Billed per message part. Not from US/CA numbers yet (they receive SMS). Recipients who replied STOP cannot be messaged; max 10 messages per recipient per 24 h and 1 per second per number; spam, adult, gambling, drugs, crypto and loan content is refused.
   *
   * `POST /api/uploadposts/phone-numbers/{number_id}/sms`
   * @param {SendPhoneNumberSmsOptions} options
   * @returns {Promise<Object>}
   */
  async sendPhoneNumberSms(options = {}) {
    return this._op('sendPhoneNumberSms', options);
  }

  /**
   * SMS of a number.
   *
   * Inbound and outbound SMS, newest first.
   *
   * `GET /api/uploadposts/phone-numbers/{number_id}/messages`
   * @param {ListPhoneNumberMessagesOptions} options
   * @returns {Promise<Object>}
   */
  async listPhoneNumberMessages(options = {}) {
    return this._op('listPhoneNumberMessages', options);
  }

  /**
   * Calls and voicemails of a number.
   *
   * Calls newest first, with the voicemail transcript and a signed recording URL (1 hour).
   *
   * `GET /api/uploadposts/phone-numbers/{number_id}/calls`
   * @param {ListPhoneNumberCallsOptions} options
   * @returns {Promise<Object>}
   */
  async listPhoneNumberCalls(options = {}) {
    return this._op('listPhoneNumberCalls', options);
  }

  /**
   * Verification codes received.
   *
   * One-time codes (4-8 digits, also spoken in English, Spanish or Portuguese) found in SMS and call transcripts of the last 30 minutes. Poll it while connecting WhatsApp.
   *
   * `GET /api/uploadposts/phone-numbers/{number_id}/codes`
   * @param {ListPhoneNumberCodesOptions} options
   * @returns {Promise<Object>}
   */
  async listPhoneNumberCodes(options = {}) {
    return this._op('listPhoneNumberCodes', options);
  }

  /**
   * Get ready to receive the WhatsApp code.
   *
   * For 30 minutes, calls to this number are answered, recorded (up to 90 s) and transcribed so the code Meta reads out appears in GET /codes. In Meta's Embedded Signup add the number and choose **Phone call**.
   *
   * `POST /api/uploadposts/phone-numbers/{number_id}/whatsapp/prepare`
   * @param {PreparePhoneNumberWhatsappOptions} options
   * @returns {Promise<Object>}
   */
  async preparePhoneNumberWhatsapp(options = {}) {
    return this._op('preparePhoneNumberWhatsapp', options);
  }

  /**
   * Move a number to another carrier.
   *
   * What to give the new carrier: the name and address as submitted, the account number and the number. Owner only.
   *
   * `GET /api/uploadposts/phone-numbers/{number_id}/port-out`
   * @param {GetPhoneNumberPortOutInfoOptions} options
   * @returns {Promise<Object>}
   */
  async getPhoneNumberPortOutInfo(options = {}) {
    return this._op('getPhoneNumberPortOutInfo', options);
  }

  /**
   * Phone usage and charges.
   *
   * Billable usage (outbound SMS, forwarded minutes, recording, transcription; inbound minutes at cost; inbound SMS free) with totals in the account's billing currency. Charged on the next subscription invoice. Over the daily limit, outbound SMS, forwarding and recording stop until midnight UTC.
   *
   * `GET /api/uploadposts/phone-numbers/usage`
   * @param {GetPhoneNumbersUsageOptions} [options]
   * @returns {Promise<Object>}
   */
  async getPhoneNumbersUsage(options = {}) {
    return this._op('getPhoneNumbersUsage', options);
  }

  /**
   * Why the identity review declined a number.
   *
   * Status of the carrier review, which requirements were declined (`needs_fix`), the fields to send again (same shape as GET /kyc) and the reviewer thread. A declined number keeps its payment: fix it with POST, no second charge. Owner only.
   *
   * `GET /api/uploadposts/phone-numbers/{number_id}/remediate`
   * @param {GetPhoneNumberKycRemediationOptions} options
   * @returns {Promise<Object>}
   */
  async getPhoneNumberKycRemediation(options = {}) {
    return this._op('getPhoneNumberKycRemediation', options);
  }

  /**
   * Fix a declined identity review.
   *
   * Send ONLY what was declined (`needs_fix` in GET .../remediate): `values` (requirement_id -> text), `documents` (requirement_id -> `{filename, content_base64}`, PDF/JPG/PNG up to 10 MB, base64) and/or `end_user` (new address). Back to `pending_regulatory` (`phone_number_kyc_resubmitted` webhook); once approved, `active` (the paid period is not charged twice). Never charges again. 409 `phone_number_unavailable` (`keeps_payment: true`): send `phone_number` = another available number, same country and type, no higher price. 409 `phone_number_remediation_in_progress` or 503 `phone_numbers_capacity` (payment kept): try again later. 30 days unfixed = cancelled and refunded. Owner only.
   *
   * `POST /api/uploadposts/phone-numbers/{number_id}/remediate`
   * @param {RemediatePhoneNumberKycOptions} options
   * @returns {Promise<Object>}
   */
  async remediatePhoneNumberKyc(options = {}) {
    return this._op('remediatePhoneNumberKyc', options);
  }

  /**
   * Reply to the identity reviewer.
   *
   * Adds your message (and optional `attachments` [{filename, content_base64}], PDF/JPG/PNG up to 10 MB) to the reviewer thread shown in GET /remediate. Owner only.
   *
   * `POST /api/uploadposts/phone-numbers/{number_id}/remediate/reply`
   * @param {ReplyPhoneNumberKycReviewerOptions} options
   * @returns {Promise<Object>}
   */
  async replyPhoneNumberKycReviewer(options = {}) {
    return this._op('replyPhoneNumberKycReviewer', options);
  }

  /**
   * List shareable KYC links.
   *
   * Your KYC links, newest first, with their status and the number each one bought. Tokens are never returned. Owner only.
   *
   * `GET /api/uploadposts/phone-numbers/kyc/share`
   * @param {ListPhoneNumberKycLinksOptions} [options]
   * @returns {Promise<Object>}
   */
  async listPhoneNumberKycLinks(options = {}) {
    return this._op('listPhoneNumberKycLinks', options);
  }

  /**
   * Shareable KYC link for an end user.
   *
   * White-label hosted page (no login, single use, 7 days) where your end user fills in the identity details and documents for one number and accepts the phone-number terms. Optional `branding` (`company_name`, `logo_url` https, `brand_color` #RRGGBB) and `language` (en, es, pt-BR); after submitting, the page sends them to `redirect_url` (https) with `?kyc=submitted&country=XX`. The purchase is billed to YOUR account (paid plan checked now and on submit: 402 `phone_numbers_paid_plan_required`). Send your end user `url`; keep `id` to list or revoke it (the token is not shown again). At most 20 active links (409 `phone_kyc_links_limit`). Owner only.
   *
   * `POST /api/uploadposts/phone-numbers/kyc/share`
   * @param {CreatePhoneNumberKycLinkOptions} options
   * @returns {Promise<Object>}
   */
  async createPhoneNumberKycLink(options = {}) {
    return this._op('createPhoneNumberKycLink', options);
  }

  /**
   * Revoke a shareable KYC link.
   *
   * The link stops working at once: the hosted page answers 410 `phone_kyc_link_revoked`. A link already used cannot be revoked (release the number instead). Owner only.
   *
   * `DELETE /api/uploadposts/phone-numbers/kyc/share/{link_id}`
   * @param {RevokePhoneNumberKycLinkOptions} options
   * @returns {Promise<Object>}
   */
  async revokePhoneNumberKycLink(options = {}) {
    return this._op('revokePhoneNumberKycLink', options);
  }

  // ---- Pinterest Ads ----
  /**
   * Start connecting a Pinterest ad account.
   *
   * Returns `authorize_url`, Pinterest's authorization page for Upload-Post's Pinterest app with the ads permissions (`ads:read`, `ads:write`, `billing:read`, `biz_access:read`, `biz_access:write`, `catalogs:read`, `user_accounts:read`, `pins:read`, `boards:read`). The user approves it on Pinterest and is sent back to the Upload-Post dashboard, which finishes the connection. This authorization is separate from the Pinterest connection used to publish: that one, its permissions and its token never change. Spend always runs on the customer's own Pinterest ad account: Upload-Post never charges it.
   *
   * `POST /api/uploadposts/ads/pinterest/connect`
   * @param {StartPinterestAdsConnectionOptions} [options]
   * @returns {Promise<Object>}
   */
  async startPinterestAdsConnection(options = {}) {
    return this._op('startPinterestAdsConnection', options);
  }

  /**
   * List the ad accounts an ads authorization reaches.
   *
   * The Pinterest ad accounts the user who authorized can use (own ones and shared through Business Access), with `connected` for the ones already connected. `grant_id` comes from the connection's return.
   *
   * `GET /api/uploadposts/ads/pinterest/grants/{grant_id}/ad-accounts`
   * @param {ListPinterestAdsGrantAccountsOptions} options
   * @returns {Promise<Object>}
   */
  async listPinterestAdsGrantAccounts(options = {}) {
    return this._op('listPinterestAdsGrantAccounts', options);
  }

  /**
   * List connected Pinterest ad accounts.
   *
   * The connected ad accounts with their linked profiles and the scopes their authorization granted. Read from Upload-Post only (no Pinterest call).
   *
   * `GET /api/uploadposts/ads/pinterest/accounts`
   * @param {ListPinterestAdsAccountsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listPinterestAdsAccounts(options = {}) {
    return this._op('listPinterestAdsAccounts', options);
  }

  /**
   * Connect one Pinterest ad account.
   *
   * Connects one ad account an ads authorization reaches (see the grant listing).
   *
   * `POST /api/uploadposts/ads/pinterest/accounts`
   * @param {ConnectPinterestAdsAccountOptions} [options]
   * @returns {Promise<Object>}
   */
  async connectPinterestAdsAccount(options = {}) {
    return this._op('connectPinterestAdsAccount', options);
  }

  /**
   * Disconnect a Pinterest ad account.
   *
   * Removes the ad account from Upload-Post and unlinks it from every profile; with `profile_username` only that profile is unlinked. Campaigns keep running in Pinterest Ads. The Pinterest publishing connection is not touched.
   *
   * `DELETE /api/uploadposts/ads/pinterest/accounts/{ad_account_id}`
   * @param {DisconnectPinterestAdsAccountOptions} options
   * @returns {Promise<Object>}
   */
  async disconnectPinterestAdsAccount(options = {}) {
    return this._op('disconnectPinterestAdsAccount', options);
  }

  /**
   * Get the Pinterest ad account.
   *
   * Live details of the resolved ad account (name, currency, country, owner, your permissions) plus its scopes.
   *
   * `GET /api/uploadposts/ads/pinterest/account`
   * @param {GetPinterestAdsAccountOptions} [options]
   * @returns {Promise<Object>}
   */
  async getPinterestAdsAccount(options = {}) {
    return this._op('getPinterestAdsAccount', options);
  }

  /**
   * List Pinterest campaigns.
   *
   * The ad account's campaigns as Pinterest returns them (all fields), including the ones created outside Upload-Post. Paginate with `bookmark`.
   *
   * `GET /api/uploadposts/ads/pinterest/campaigns`
   * @param {ListPinterestCampaignsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listPinterestCampaigns(options = {}) {
    return this._op('listPinterestCampaigns', options);
  }

  /**
   * Create Pinterest campaigns.
   *
   * Creates one campaign (the body is the object, with Pinterest's own fields) or up to 30 (`items`). **Created PAUSED** unless an item sets `status` itself (`ACTIVE` starts spending). Money fields are in micro-currency of the ad account (1 EUR = 1000000). `items` in the answer are the created objects; `errors` lists the items Pinterest refused (with their index); `born_paused` counts the items Upload-Post set to PAUSED.
   *
   * `POST /api/uploadposts/ads/pinterest/campaigns`
   * @param {CreatePinterestCampaignsOptions} [options]
   * @returns {Promise<Object>}
   */
  async createPinterestCampaigns(options = {}) {
    return this._op('createPinterestCampaigns', options);
  }

  /**
   * Edit a Pinterest campaign.
   *
   * Sends the fields Pinterest accepts on update (name, budget, dates, targeting...). The status only changes if the body sets `status`.
   *
   * `PATCH /api/uploadposts/ads/pinterest/campaigns/{campaign_id}`
   * @param {UpdatePinterestCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async updatePinterestCampaign(options = {}) {
    return this._op('updatePinterestCampaign', options);
  }

  /**
   * Pause a Pinterest campaign.
   *
   * Sets the campaign to `PAUSED` in Pinterest.
   *
   * `POST /api/uploadposts/ads/pinterest/campaigns/{campaign_id}/pause`
   * @param {PausePinterestCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async pausePinterestCampaign(options = {}) {
    return this._op('pausePinterestCampaign', options);
  }

  /**
   * Resume a Pinterest campaign.
   *
   * Sets the campaign to `ACTIVE` in Pinterest. Resuming starts delivery (and spend) if its parents are active too.
   *
   * `POST /api/uploadposts/ads/pinterest/campaigns/{campaign_id}/resume`
   * @param {ResumePinterestCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async resumePinterestCampaign(options = {}) {
    return this._op('resumePinterestCampaign', options);
  }

  /**
   * Archive a Pinterest campaign.
   *
   * Sets the campaign to `ARCHIVED` in Pinterest. Archived objects cannot be resumed.
   *
   * `POST /api/uploadposts/ads/pinterest/campaigns/{campaign_id}/archive`
   * @param {ArchivePinterestCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async archivePinterestCampaign(options = {}) {
    return this._op('archivePinterestCampaign', options);
  }

  /**
   * List Pinterest ad groups.
   *
   * The ad account's ad groups as Pinterest returns them (all fields), including the ones created outside Upload-Post. Paginate with `bookmark`.
   *
   * `GET /api/uploadposts/ads/pinterest/ad-groups`
   * @param {ListPinterestAdGroupsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listPinterestAdGroups(options = {}) {
    return this._op('listPinterestAdGroups', options);
  }

  /**
   * Create Pinterest ad groups.
   *
   * Creates one ad group (the body is the object, with Pinterest's own fields) or up to 30 (`items`). **Created PAUSED** unless an item sets `status` itself (`ACTIVE` starts spending). Money fields are in micro-currency of the ad account (1 EUR = 1000000). `items` in the answer are the created objects; `errors` lists the items Pinterest refused (with their index); `born_paused` counts the items Upload-Post set to PAUSED.
   *
   * `POST /api/uploadposts/ads/pinterest/ad-groups`
   * @param {CreatePinterestAdGroupsOptions} [options]
   * @returns {Promise<Object>}
   */
  async createPinterestAdGroups(options = {}) {
    return this._op('createPinterestAdGroups', options);
  }

  /**
   * Edit a Pinterest ad group.
   *
   * Sends the fields Pinterest accepts on update (name, budget, dates, targeting...). The status only changes if the body sets `status`.
   *
   * `PATCH /api/uploadposts/ads/pinterest/ad-groups/{ad_group_id}`
   * @param {UpdatePinterestAdGroupOptions} options
   * @returns {Promise<Object>}
   */
  async updatePinterestAdGroup(options = {}) {
    return this._op('updatePinterestAdGroup', options);
  }

  /**
   * Pause a Pinterest ad group.
   *
   * Sets the ad group to `PAUSED` in Pinterest.
   *
   * `POST /api/uploadposts/ads/pinterest/ad-groups/{ad_group_id}/pause`
   * @param {PausePinterestAdGroupOptions} options
   * @returns {Promise<Object>}
   */
  async pausePinterestAdGroup(options = {}) {
    return this._op('pausePinterestAdGroup', options);
  }

  /**
   * Resume a Pinterest ad group.
   *
   * Sets the ad group to `ACTIVE` in Pinterest. Resuming starts delivery (and spend) if its parents are active too.
   *
   * `POST /api/uploadposts/ads/pinterest/ad-groups/{ad_group_id}/resume`
   * @param {ResumePinterestAdGroupOptions} options
   * @returns {Promise<Object>}
   */
  async resumePinterestAdGroup(options = {}) {
    return this._op('resumePinterestAdGroup', options);
  }

  /**
   * Archive a Pinterest ad group.
   *
   * Sets the ad group to `ARCHIVED` in Pinterest. Archived objects cannot be resumed.
   *
   * `POST /api/uploadposts/ads/pinterest/ad-groups/{ad_group_id}/archive`
   * @param {ArchivePinterestAdGroupOptions} options
   * @returns {Promise<Object>}
   */
  async archivePinterestAdGroup(options = {}) {
    return this._op('archivePinterestAdGroup', options);
  }

  /**
   * List Pinterest ads.
   *
   * The ad account's ads as Pinterest returns them (all fields), including the ones created outside Upload-Post. Paginate with `bookmark`.
   *
   * `GET /api/uploadposts/ads/pinterest/ads`
   * @param {ListPinterestAdsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listPinterestAds(options = {}) {
    return this._op('listPinterestAds', options);
  }

  /**
   * Create Pinterest ads.
   *
   * Creates one ad (the body is the object, with Pinterest's own fields) or up to 30 (`items`). **Created PAUSED** unless an item sets `status` itself (`ACTIVE` starts spending). Money fields are in micro-currency of the ad account (1 EUR = 1000000). `items` in the answer are the created objects; `errors` lists the items Pinterest refused (with their index); `born_paused` counts the items Upload-Post set to PAUSED.
   *
   * `POST /api/uploadposts/ads/pinterest/ads`
   * @param {CreatePinterestAdsOptions} [options]
   * @returns {Promise<Object>}
   */
  async createPinterestAds(options = {}) {
    return this._op('createPinterestAds', options);
  }

  /**
   * Edit a Pinterest ad.
   *
   * Sends the fields Pinterest accepts on update (name, budget, dates, targeting...). The status only changes if the body sets `status`.
   *
   * `PATCH /api/uploadposts/ads/pinterest/ads/{ad_id}`
   * @param {UpdatePinterestAdOptions} options
   * @returns {Promise<Object>}
   */
  async updatePinterestAd(options = {}) {
    return this._op('updatePinterestAd', options);
  }

  /**
   * Pause a Pinterest ad.
   *
   * Sets the ad to `PAUSED` in Pinterest.
   *
   * `POST /api/uploadposts/ads/pinterest/ads/{ad_id}/pause`
   * @param {PausePinterestAdOptions} options
   * @returns {Promise<Object>}
   */
  async pausePinterestAd(options = {}) {
    return this._op('pausePinterestAd', options);
  }

  /**
   * Resume a Pinterest ad.
   *
   * Sets the ad to `ACTIVE` in Pinterest. Resuming starts delivery (and spend) if its parents are active too.
   *
   * `POST /api/uploadposts/ads/pinterest/ads/{ad_id}/resume`
   * @param {ResumePinterestAdOptions} options
   * @returns {Promise<Object>}
   */
  async resumePinterestAd(options = {}) {
    return this._op('resumePinterestAd', options);
  }

  /**
   * Archive a Pinterest ad.
   *
   * Sets the ad to `ARCHIVED` in Pinterest. Archived objects cannot be resumed.
   *
   * `POST /api/uploadposts/ads/pinterest/ads/{ad_id}/archive`
   * @param {ArchivePinterestAdOptions} options
   * @returns {Promise<Object>}
   */
  async archivePinterestAd(options = {}) {
    return this._op('archivePinterestAd', options);
  }

  /**
   * Pinterest Ads metrics.
   *
   * Delivery metrics from Pinterest's analytics endpoints. `level`: `account`, `campaign`, `ad_group` or `ad`; `ids` (comma-separated, not for `account`). Dates default to the last 7 days (max 90). `columns` are Pinterest's own column names (default: spend, impressions, clicks, CTR, CPC, CPM, engagements, conversions). Money columns `*_MICRO_DOLLAR` are in micro-currency. Cached per ad account and query for 5 minutes (`refresh=true` skips it); every write through Upload-Post drops the cache.
   *
   * `GET /api/uploadposts/ads/pinterest/insights`
   * @param {GetPinterestAdsInsightsOptions} [options]
   * @returns {Promise<Object>}
   */
  async getPinterestAdsInsights(options = {}) {
    return this._op('getPinterestAdsInsights', options);
  }

  /**
   * List Pins to promote.
   *
   * Pins the ad account can promote (`GET /v5/pins?ad_account_id=`), with a thumbnail. Use an `id` as `pin_id` when creating an ad.
   *
   * `GET /api/uploadposts/ads/pinterest/pins`
   * @param {ListPinterestAdsPinsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listPinterestAdsPins(options = {}) {
    return this._op('listPinterestAdsPins', options);
  }

  /**
   * List the Pinterest Ads API operations.
   *
   * Every operation the Pinterest Ads gateway accepts (method, route, Pinterest path, scopes, whether it is beta/restricted at Pinterest and available here). No Pinterest call.
   *
   * `GET /api/uploadposts/ads/pinterest/api`
   * @param {DescribePinterestAdsApiOptions} [options]
   * @returns {Promise<Object>}
   */
  async describePinterestAdsApi(options = {}) {
    return this._op('describePinterestAdsApi', options);
  }

  /**
   * Pinterest Ads API v5 GET (110 operations).
   *
   * Calls Pinterest API v5 (ads) with the connected ad account: `{endpoint}` is the operation's route = the path of Pinterest's own reference (developers.pinterest.com/docs/api/v5) without the leading slash and without `ad_accounts/{ad_account_id}/` (the ad account goes in the `X-Ads-Account-Id` header; the account itself is `ad_account`). Same query parameters and JSON body as Pinterest; where Pinterest takes an `ad_account_id` query parameter it is filled in. Only the operations below are accepted (Pinterest's official OpenAPI description 5.32.0) and every parameter and body field is checked against it before calling Pinterest (`invalid_parameter` / `invalid_body`).
   *
   * `GET /api/uploadposts/ads/pinterest/api/{endpoint}`
   * @param {GetPinterestAdsApiOptions} options
   * @returns {Promise<Object>}
   */
  async getPinterestAdsApi(options = {}) {
    return this._op('getPinterestAdsApi', options);
  }

  /**
   * Pinterest Ads API v5 POST (59 operations).
   *
   * Calls Pinterest API v5 (ads) with the connected ad account: `{endpoint}` is the operation's route = the path of Pinterest's own reference (developers.pinterest.com/docs/api/v5) without the leading slash and without `ad_accounts/{ad_account_id}/` (the ad account goes in the `X-Ads-Account-Id` header; the account itself is `ad_account`). Same query parameters and JSON body as Pinterest; where Pinterest takes an `ad_account_id` query parameter it is filled in. Only the operations below are accepted (Pinterest's official OpenAPI description 5.32.0) and every parameter and body field is checked against it before calling Pinterest (`invalid_parameter` / `invalid_body`).
   *
   * `POST /api/uploadposts/ads/pinterest/api/{endpoint}`
   * @param {PostPinterestAdsApiOptions} options
   * @returns {Promise<Object>}
   */
  async postPinterestAdsApi(options = {}) {
    return this._op('postPinterestAdsApi', options);
  }

  /**
   * Pinterest Ads API v5 PATCH (36 operations).
   *
   * Calls Pinterest API v5 (ads) with the connected ad account: `{endpoint}` is the operation's route = the path of Pinterest's own reference (developers.pinterest.com/docs/api/v5) without the leading slash and without `ad_accounts/{ad_account_id}/` (the ad account goes in the `X-Ads-Account-Id` header; the account itself is `ad_account`). Same query parameters and JSON body as Pinterest; where Pinterest takes an `ad_account_id` query parameter it is filled in. Only the operations below are accepted (Pinterest's official OpenAPI description 5.32.0) and every parameter and body field is checked against it before calling Pinterest (`invalid_parameter` / `invalid_body`).
   *
   * `PATCH /api/uploadposts/ads/pinterest/api/{endpoint}`
   * @param {PatchPinterestAdsApiOptions} options
   * @returns {Promise<Object>}
   */
  async patchPinterestAdsApi(options = {}) {
    return this._op('patchPinterestAdsApi', options);
  }

  /**
   * Pinterest Ads API v5 DELETE (18 operations).
   *
   * Calls Pinterest API v5 (ads) with the connected ad account: `{endpoint}` is the operation's route = the path of Pinterest's own reference (developers.pinterest.com/docs/api/v5) without the leading slash and without `ad_accounts/{ad_account_id}/` (the ad account goes in the `X-Ads-Account-Id` header; the account itself is `ad_account`). Same query parameters and JSON body as Pinterest; where Pinterest takes an `ad_account_id` query parameter it is filled in. Only the operations below are accepted (Pinterest's official OpenAPI description 5.32.0) and every parameter and body field is checked against it before calling Pinterest (`invalid_parameter` / `invalid_body`).
   *
   * `DELETE /api/uploadposts/ads/pinterest/api/{endpoint}`
   * @param {DeletePinterestAdsApiOptions} options
   * @returns {Promise<Object>}
   */
  async deletePinterestAdsApi(options = {}) {
    return this._op('deletePinterestAdsApi', options);
  }

  // ---- X Ads ----
  /**
   * Connect an X ad account.
   *
   * Returns the X authorization URL (OAuth 2.0 with PKCE). The advertiser signs in with X and authorizes the ads permissions on top of the publishing ones: both use the same X app. If they reach a single ad account it is connected at once; with several, `redirect_url` comes back with `grant_id` so you can list and connect one. It also carries `disconnected_elsewhere=true` when that X user was publishing from another Upload-Post account, which has just lost the connection.
   *
   * `POST /api/uploadposts/ads/x/connect`
   * @param {StartXAdsConnectionOptions} [options]
   * @returns {Promise<Object>}
   */
  async startXAdsConnection(options = {}) {
    return this._op('startXAdsConnection', options);
  }

  /**
   * List the ad accounts of a sign-in.
   *
   * Ad accounts the X user who signed in can use, with the ones already connected marked. Cached for 5 minutes (X allows very few of these calls).
   *
   * `GET /api/uploadposts/ads/x/grants/{grant_id}/accounts`
   * @param {ListXAdsGrantAccountsOptions} options
   * @returns {Promise<Object>}
   */
  async listXAdsGrantAccounts(options = {}) {
    return this._op('listXAdsGrantAccounts', options);
  }

  /**
   * List connected ad accounts.
   *
   * X ad accounts connected to your Upload-Post account and the profiles linked to each. Does not call X.
   *
   * `GET /api/uploadposts/ads/x/accounts`
   * @param {ListXAdsAccountsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listXAdsAccounts(options = {}) {
    return this._op('listXAdsAccounts', options);
  }

  /**
   * Connect one ad account of a sign-in.
   *
   * The X user must reach the ad account (checked live).
   *
   * `POST /api/uploadposts/ads/x/accounts`
   * @param {ConnectXAdsAccountOptions} options
   * @returns {Promise<Object>}
   */
  async connectXAdsAccount(options = {}) {
    return this._op('connectXAdsAccount', options);
  }

  /**
   * Disconnect an ad account.
   *
   * With `profile_username` only that profile is unlinked. Without it the ad account is removed from Upload-Post. Campaigns keep running on X, and an X account connected for publishing is not affected.
   *
   * `DELETE /api/uploadposts/ads/x/accounts/{account_id}`
   * @param {DisconnectXAdsAccountOptions} options
   * @returns {Promise<Object>}
   */
  async disconnectXAdsAccount(options = {}) {
    return this._op('disconnectXAdsAccount', options);
  }

  /**
   * Get the ad account.
   *
   * The ad account as X describes it (name, time zone, approval status). `currency` comes from its funding instruments.
   *
   * `GET /api/uploadposts/ads/x/account`
   * @param {GetXAdsAccountOptions} [options]
   * @returns {Promise<Object>}
   */
  async getXAdsAccount(options = {}) {
    return this._op('getXAdsAccount', options);
  }

  /**
   * Get what the X user may do.
   *
   * Roles of the connected X user in the ad account (`ACCOUNT_ADMIN`, `AD_MANAGER`, `CREATIVE_MANAGER`, `CAMPAIGN_ANALYST`, `ANALYST`, `TWEET_COMPOSER`...) and the scopes granted.
   *
   * `GET /api/uploadposts/ads/x/account/access`
   * @param {GetXAdsAccountAccessOptions} [options]
   * @returns {Promise<Object>}
   */
  async getXAdsAccountAccess(options = {}) {
    return this._op('getXAdsAccountAccess', options);
  }

  /**
   * List funding instruments.
   *
   * Payment methods of the ad account. They are added in X Ads Manager, not here. Pages with `next_page_token`. Never cached.
   *
   * `GET /api/uploadposts/ads/x/funding-instruments`
   * @param {ListXAdsFundingInstrumentsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listXAdsFundingInstruments(options = {}) {
    return this._op('listXAdsFundingInstruments', options);
  }

  /**
   * List promotable X users.
   *
   * X users whose posts the ad account may promote. `FULL` ones can also be the author of new posts. Pages with `next_page_token`. Never cached.
   *
   * `GET /api/uploadposts/ads/x/promotable-users`
   * @param {ListXAdsPromotableUsersOptions} [options]
   * @returns {Promise<Object>}
   */
  async listXAdsPromotableUsers(options = {}) {
    return this._op('listXAdsPromotableUsers', options);
  }

  /**
   * List campaigns.
   *
   * The campaigns of the ad account, with X's own fields. Pages with `next_page_token`. Never cached.
   *
   * `GET /api/uploadposts/ads/x/campaigns`
   * @param {ListXAdsCampaignsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listXAdsCampaigns(options = {}) {
    return this._op('listXAdsCampaigns', options);
  }

  /**
   * Create a campaign.
   *
   * Created `PAUSED` unless you send another `status`, so nothing is spent until you resume it. X takes the daily budget on each line item, so `daily_budget_amount_local_micro` is refused here (400 `invalid_field`); `total_budget_amount_local_micro` is an optional cap for the whole campaign. Fields with X's names; unknown ones answer 400 `invalid_field`, missing ones 400 `missing_field`.
   *
   * `POST /api/uploadposts/ads/x/campaigns`
   * @param {CreateXAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async createXAdsCampaign(options = {}) {
    return this._op('createXAdsCampaign', options);
  }

  /**
   * Get a campaign.
   *
   * One campaign with X's own fields.
   *
   * `GET /api/uploadposts/ads/x/campaigns/{campaign_id}`
   * @param {GetXAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async getXAdsCampaign(options = {}) {
    return this._op('getXAdsCampaign', options);
  }

  /**
   * Update a campaign.
   *
   * Only the fields you send change; `null` empties an optional one, such as the total budget. X only takes the total budget here: the daily budget is on the line items. Unknown fields answer 400 `invalid_field`.
   *
   * `PATCH /api/uploadposts/ads/x/campaigns/{campaign_id}`
   * @param {UpdateXAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async updateXAdsCampaign(options = {}) {
    return this._op('updateXAdsCampaign', options);
  }

  /**
   * Delete a campaign.
   *
   * Needs `confirm: true`: X cannot undo it.
   *
   * `DELETE /api/uploadposts/ads/x/campaigns/{campaign_id}`
   * @param {DeleteXAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async deleteXAdsCampaign(options = {}) {
    return this._op('deleteXAdsCampaign', options);
  }

  /**
   * Pause a campaign.
   *
   * Sets the campaign to `PAUSED` on X. Its ads stop being served.
   *
   * `POST /api/uploadposts/ads/x/campaigns/{campaign_id}/pause`
   * @param {PauseXAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async pauseXAdsCampaign(options = {}) {
    return this._op('pauseXAdsCampaign', options);
  }

  /**
   * Resume a campaign.
   *
   * Sets the campaign to `ACTIVE` on X. **Delivery and spend start** on your X ad account as soon as the campaign and one of its line items are both active.
   *
   * `POST /api/uploadposts/ads/x/campaigns/{campaign_id}/resume`
   * @param {ResumeXAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async resumeXAdsCampaign(options = {}) {
    return this._op('resumeXAdsCampaign', options);
  }

  /**
   * List line items.
   *
   * The line items of the ad account, with X's own fields. Pages with `next_page_token`. Never cached.
   *
   * `GET /api/uploadposts/ads/x/line-items`
   * @param {ListXAdsLineItemsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listXAdsLineItems(options = {}) {
    return this._op('listXAdsLineItems', options);
  }

  /**
   * Create a line item.
   *
   * Created `PAUSED` unless you send another `status`, so nothing is spent until you resume it. The ad group of X: objective, bid, dates and placements. `daily_budget_amount_local_micro` is always required; the total one is an optional cap. Without targeting criteria X serves it worldwide: add them before turning it on. Fields with X's names; unknown ones answer 400 `invalid_field`, missing ones 400 `missing_field`. Every line item of a campaign must have the same objective.
   *
   * `POST /api/uploadposts/ads/x/line-items`
   * @param {CreateXAdsLineItemOptions} options
   * @returns {Promise<Object>}
   */
  async createXAdsLineItem(options = {}) {
    return this._op('createXAdsLineItem', options);
  }

  /**
   * Get a line item.
   *
   * One line item with X's own fields.
   *
   * `GET /api/uploadposts/ads/x/line-items/{line_item_id}`
   * @param {GetXAdsLineItemOptions} options
   * @returns {Promise<Object>}
   */
  async getXAdsLineItem(options = {}) {
    return this._op('getXAdsLineItem', options);
  }

  /**
   * Update a line item.
   *
   * Only the fields you send change; `null` empties an optional one, such as the total budget. The daily budget cannot be emptied. Unknown fields answer 400 `invalid_field`.
   *
   * `PATCH /api/uploadposts/ads/x/line-items/{line_item_id}`
   * @param {UpdateXAdsLineItemOptions} options
   * @returns {Promise<Object>}
   */
  async updateXAdsLineItem(options = {}) {
    return this._op('updateXAdsLineItem', options);
  }

  /**
   * Delete a line item.
   *
   * Needs `confirm: true`: X cannot undo it.
   *
   * `DELETE /api/uploadposts/ads/x/line-items/{line_item_id}`
   * @param {DeleteXAdsLineItemOptions} options
   * @returns {Promise<Object>}
   */
  async deleteXAdsLineItem(options = {}) {
    return this._op('deleteXAdsLineItem', options);
  }

  /**
   * Pause a line item.
   *
   * Sets the line item to `PAUSED` on X. Its ads stop being served.
   *
   * `POST /api/uploadposts/ads/x/line-items/{line_item_id}/pause`
   * @param {PauseXAdsLineItemOptions} options
   * @returns {Promise<Object>}
   */
  async pauseXAdsLineItem(options = {}) {
    return this._op('pauseXAdsLineItem', options);
  }

  /**
   * Resume a line item.
   *
   * Sets the line item to `ACTIVE` on X. **Delivery and spend start** on your X ad account as soon as the line item and its campaign are both active. Without targeting criteria X serves it worldwide: add them before.
   *
   * `POST /api/uploadposts/ads/x/line-items/{line_item_id}/resume`
   * @param {ResumeXAdsLineItemOptions} options
   * @returns {Promise<Object>}
   */
  async resumeXAdsLineItem(options = {}) {
    return this._op('resumeXAdsLineItem', options);
  }

  /**
   * List promoted posts.
   *
   * Posts attached to line items. Pages with `next_page_token`. Never cached.
   *
   * `GET /api/uploadposts/ads/x/promoted-posts`
   * @param {ListXAdsPromotedPostsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listXAdsPromotedPosts(options = {}) {
    return this._op('listXAdsPromotedPosts', options);
  }

  /**
   * Promote posts in a line item.
   *
   * Attaches one or more posts to a line item. X creates them active and has no paused state for them: whether they are served depends on the line item and its campaign.
   *
   * `POST /api/uploadposts/ads/x/promoted-posts`
   * @param {CreateXAdsPromotedPostsOptions} options
   * @returns {Promise<Object>}
   */
  async createXAdsPromotedPosts(options = {}) {
    return this._op('createXAdsPromotedPosts', options);
  }

  /**
   * Stop promoting a post.
   *
   * Needs `confirm: true`. The post itself stays on X.
   *
   * `DELETE /api/uploadposts/ads/x/promoted-posts/{promoted_post_id}`
   * @param {DeleteXAdsPromotedPostOptions} options
   * @returns {Promise<Object>}
   */
  async deleteXAdsPromotedPost(options = {}) {
    return this._op('deleteXAdsPromotedPost', options);
  }

  /**
   * List posts to promote.
   *
   * Posts of the ad account's X users. Post ids are strings. Pages with `next_page_token`. Never cached.
   *
   * `GET /api/uploadposts/ads/x/posts`
   * @param {ListXAdsPostsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listXAdsPosts(options = {}) {
    return this._op('listXAdsPosts', options);
  }

  /**
   * Create a post to promote.
   *
   * Promoted-only by default: it never shows on the profile or in the followers' timeline. With `promoted_only: false` it is a normal public post of the X user who connected. Needs `text` or `media_keys` (keys of the ad account's media library).
   *
   * `POST /api/uploadposts/ads/x/posts`
   * @param {CreateXAdsPostOptions} [options]
   * @returns {Promise<Object>}
   */
  async createXAdsPost(options = {}) {
    return this._op('createXAdsPost', options);
  }

  /**
   * Boost an existing post.
   *
   * Creates a campaign, a line item, its targeting and the promoted post in one call, everything `PAUSED`. With `status: ACTIVE` it is turned on at the very end. `daily_budget_amount_local_micro` and `end_time` are required (the total budget is an optional cap); the objective is `ENGAGEMENTS` unless you send another one, and the bid is automatic without `bid_amount_local_micro`. Without `targeting` X serves it worldwide. If it stops half way, `details.created` of the error lists what was created and stays on X; with `write_outcome_unknown` check X Ads Manager first, it may be running.
   *
   * `POST /api/uploadposts/ads/x/boost`
   * @param {BoostXPostOptions} options
   * @returns {Promise<Object>}
   */
  async boostXPost(options = {}) {
    return this._op('boostXPost', options);
  }

  /**
   * List targeting criteria.
   *
   * Targeting criteria of one or more line items. Pages with `next_page_token`. Never cached.
   *
   * `GET /api/uploadposts/ads/x/targeting`
   * @param {ListXAdsTargetingOptions} options
   * @returns {Promise<Object>}
   */
  async listXAdsTargeting(options = {}) {
    return this._op('listXAdsTargeting', options);
  }

  /**
   * Add targeting criteria.
   *
   * One criterion, or up to 500 in `criteria`: either all of them are added or none.
   *
   * `POST /api/uploadposts/ads/x/targeting`
   * @param {AddXAdsTargetingOptions} options
   * @returns {Promise<Object>}
   */
  async addXAdsTargeting(options = {}) {
    return this._op('addXAdsTargeting', options);
  }

  /**
   * Remove a targeting criterion.
   *
   * Needs `confirm: true`. A line item left without criteria is served worldwide.
   *
   * `DELETE /api/uploadposts/ads/x/targeting/{targeting_id}`
   * @param {DeleteXAdsTargetingOptions} options
   * @returns {Promise<Object>}
   */
  async deleteXAdsTargeting(options = {}) {
    return this._op('deleteXAdsTargeting', options);
  }

  /**
   * Search targeting values.
   *
   * Values for `targeting_value`. Cached for a day.
   *
   * `GET /api/uploadposts/ads/x/targeting/options/{kind}`
   * @param {ListXAdsTargetingOptionsOptions} options
   * @returns {Promise<Object>}
   */
  async listXAdsTargetingOptions(options = {}) {
    return this._op('listXAdsTargetingOptions', options);
  }

  /**
   * Get ad metrics.
   *
   * Metrics of up to 20 entities and 90 days. X answers 7 days at most per call; longer ranges are split and joined here. Every metric is a list with one value per item of `periods` (a single one with `TOTAL`), or null when X has no data; money is in micros. `totals` adds up every row.
   *
   * `GET /api/uploadposts/ads/x/insights`
   * @param {GetXAdsInsightsOptions} [options]
   * @returns {Promise<Object>}
   */
  async getXAdsInsights(options = {}) {
    return this._op('getXAdsInsights', options);
  }

  /**
   * List custom audiences.
   *
   * Custom audiences of the ad account. Pages with `next_page_token`. Never cached.
   *
   * `GET /api/uploadposts/ads/x/audiences`
   * @param {ListXAdsAudiencesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listXAdsAudiences(options = {}) {
    return this._op('listXAdsAudiences', options);
  }

  /**
   * Create a custom audience.
   *
   * Empty until you add users.
   *
   * `POST /api/uploadposts/ads/x/audiences`
   * @param {CreateXAdsAudienceOptions} options
   * @returns {Promise<Object>}
   */
  async createXAdsAudience(options = {}) {
    return this._op('createXAdsAudience', options);
  }

  /**
   * Get a custom audience.
   *
   * Size and whether it is big enough to target.
   *
   * `GET /api/uploadposts/ads/x/audiences/{audience_id}`
   * @param {GetXAdsAudienceOptions} options
   * @returns {Promise<Object>}
   */
  async getXAdsAudience(options = {}) {
    return this._op('getXAdsAudience', options);
  }

  /**
   * Delete a custom audience.
   *
   * Needs `confirm: true`: X cannot undo it.
   *
   * `DELETE /api/uploadposts/ads/x/audiences/{audience_id}`
   * @param {DeleteXAdsAudienceOptions} options
   * @returns {Promise<Object>}
   */
  async deleteXAdsAudience(options = {}) {
    return this._op('deleteXAdsAudience', options);
  }

  /**
   * Add or remove audience users.
   *
   * Up to 2500 users per request. Emails, phones, handles, X user ids and device ids are normalized and hashed (SHA-256) by Upload-Post before they are sent, and never stored; values already hashed are sent as they are.
   *
   * `POST /api/uploadposts/ads/x/audiences/{audience_id}/users`
   * @param {UpdateXAdsAudienceUsersOptions} options
   * @returns {Promise<Object>}
   */
  async updateXAdsAudienceUsers(options = {}) {
    return this._op('updateXAdsAudienceUsers', options);
  }

  /**
   * List lead forms.
   *
   * Lead generation forms of the ad account (read only). Pages with `next_page_token`. Never cached.
   *
   * `GET /api/uploadposts/ads/x/lead-forms`
   * @param {ListXAdsLeadFormsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listXAdsLeadForms(options = {}) {
    return this._op('listXAdsLeadForms', options);
  }

  /**
   * Get a lead form.
   *
   * One lead form (read only).
   *
   * `GET /api/uploadposts/ads/x/lead-forms/{lead_form_id}`
   * @param {GetXAdsLeadFormOptions} options
   * @returns {Promise<Object>}
   */
  async getXAdsLeadForm(options = {}) {
    return this._op('getXAdsLeadForm', options);
  }

  // ---- LinkedIn Ads ----
  /**
   * Start connecting a LinkedIn ad account.
   *
   * Returns `authorize_url`, LinkedIn's sign-in page for Upload-Post's LinkedIn Ads app. The member approves it and is sent back to the Upload-Post dashboard, which finishes the connection. This authorization is separate from the LinkedIn connection used to publish (connecting ads never touches it). Spend always runs on the customer's own LinkedIn ad account: Upload-Post never charges it.
   *
   * `POST /api/uploadposts/ads/linkedin/connect`
   * @param {StartLinkedinAdsConnectionOptions} [options]
   * @returns {Promise<Object>}
   */
  async startLinkedinAdsConnection(options = {}) {
    return this._op('startLinkedinAdsConnection', options);
  }

  /**
   * List the ad accounts a LinkedIn sign-in reaches.
   *
   * Ad accounts where the member who signed in has a role, with `connected` for the ones already connected.
   *
   * `GET /api/uploadposts/ads/linkedin/grants/{grant_id}/accounts`
   * @param {ListLinkedinAdsGrantAccountsOptions} options
   * @returns {Promise<Object>}
   */
  async listLinkedinAdsGrantAccounts(options = {}) {
    return this._op('listLinkedinAdsGrantAccounts', options);
  }

  /**
   * List connected LinkedIn ad accounts.
   *
   * Connected ad accounts (no LinkedIn call): name, currency, status, role, token expiry, linked profiles and `reauth_required`.
   *
   * `GET /api/uploadposts/ads/linkedin/accounts`
   * @param {ListLinkedinAdsAccountsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listLinkedinAdsAccounts(options = {}) {
    return this._op('listLinkedinAdsAccounts', options);
  }

  /**
   * Connect one ad account of a LinkedIn sign-in.
   *
   * Connects an ad account the sign-in reaches (checked live with LinkedIn).
   *
   * `POST /api/uploadposts/ads/linkedin/accounts`
   * @param {ConnectLinkedinAdsAccountOptions} options
   * @returns {Promise<Object>}
   */
  async connectLinkedinAdsAccount(options = {}) {
    return this._op('connectLinkedinAdsAccount', options);
  }

  /**
   * Disconnect a LinkedIn ad account.
   *
   * Without `profile_username` the account is removed from Upload-Post, unlinked from every profile and its LinkedIn authorization deleted from our side when no other connected account uses it (to withdraw it on LinkedIn too: Settings > Data privacy > Permitted services). With it, only that profile is unlinked. Campaigns keep running on LinkedIn. If it was the default account and several remain, none becomes the default.
   *
   * `DELETE /api/uploadposts/ads/linkedin/accounts/{account_id}`
   * @param {DisconnectLinkedinAdsAccountOptions} options
   * @returns {Promise<Object>}
   */
  async disconnectLinkedinAdsAccount(options = {}) {
    return this._op('disconnectLinkedinAdsAccount', options);
  }

  /**
   * Get the LinkedIn ad account.
   *
   * The ad account as LinkedIn has it now (status, serving statuses, currency, reference Page).
   *
   * `GET /api/uploadposts/ads/linkedin/account`
   * @param {GetLinkedinAdsAccountOptions} [options]
   * @returns {Promise<Object>}
   */
  async getLinkedinAdsAccount(options = {}) {
    return this._op('getLinkedinAdsAccount', options);
  }

  /**
   * Update the LinkedIn ad account.
   *
   * Only `name` and the `notifiedOn...` e-mail settings of LinkedIn.
   *
   * `PATCH /api/uploadposts/ads/linkedin/account`
   * @param {UpdateLinkedinAdsAccountOptions} [options]
   * @returns {Promise<Object>}
   */
  async updateLinkedinAdsAccount(options = {}) {
    return this._op('updateLinkedinAdsAccount', options);
  }

  /**
   * List the members of the ad account and their roles.
   *
   * LinkedIn `adAccountUsers` of the account.
   *
   * `GET /api/uploadposts/ads/linkedin/account/users`
   * @param {ListLinkedinAdsAccountUsersOptions} [options]
   * @returns {Promise<Object>}
   */
  async listLinkedinAdsAccountUsers(options = {}) {
    return this._op('listLinkedinAdsAccountUsers', options);
  }

  /**
   * Give or change a member's role on the ad account.
   *
   * Roles `VIEWER`, `CREATIVE_MANAGER`, `CAMPAIGN_MANAGER`, `ACCOUNT_MANAGER` (never the billing admin).
   *
   * `POST /api/uploadposts/ads/linkedin/account/users`
   * @param {SetLinkedinAdsAccountUserOptions} options
   * @returns {Promise<Object>}
   */
  async setLinkedinAdsAccountUser(options = {}) {
    return this._op('setLinkedinAdsAccountUser', options);
  }

  /**
   * Remove a member from the ad account.
   *
   * Needs `confirm=true`.
   *
   * `DELETE /api/uploadposts/ads/linkedin/account/users/{member_id}`
   * @param {RemoveLinkedinAdsAccountUserOptions} options
   * @returns {Promise<Object>}
   */
  async removeLinkedinAdsAccountUser(options = {}) {
    return this._op('removeLinkedinAdsAccountUser', options);
  }

  /**
   * List campaign groups.
   *
   * LinkedIn campaign groups of the ad account (cursor pages: pass `next_page_token` as `page_token`). Never cached.
   *
   * `GET /api/uploadposts/ads/linkedin/campaign-groups`
   * @param {ListLinkedinAdsCampaignGroupsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listLinkedinAdsCampaignGroups(options = {}) {
    return this._op('listLinkedinAdsCampaignGroups', options);
  }

  /**
   * Create a campaign group.
   *
   * Created in `DRAFT` unless you send another `status`, so nothing is spent until you resume it. The fields have LinkedIn's own names. Unknown fields answer 400 `invalid_field`.
   *
   * `POST /api/uploadposts/ads/linkedin/campaign-groups`
   * @param {CreateLinkedinAdsCampaignGroupOptions} options
   * @returns {Promise<Object>}
   */
  async createLinkedinAdsCampaignGroup(options = {}) {
    return this._op('createLinkedinAdsCampaignGroup', options);
  }

  /**
   * Get a campaign group.
   *
   * As LinkedIn returns it.
   *
   * `GET /api/uploadposts/ads/linkedin/campaign-groups/{object_id}`
   * @param {GetLinkedinAdsCampaignGroupOptions} options
   * @returns {Promise<Object>}
   */
  async getLinkedinAdsCampaignGroup(options = {}) {
    return this._op('getLinkedinAdsCampaignGroup', options);
  }

  /**
   * Update a campaign group.
   *
   * Only the fields you send change, with LinkedIn's own field names (flat, or all together under `set`). A field sent as `null` is removed. Money in the ad account's currency. Unknown fields answer 400 `invalid_field`.
   *
   * `PATCH /api/uploadposts/ads/linkedin/campaign-groups/{object_id}`
   * @param {UpdateLinkedinAdsCampaignGroupOptions} options
   * @returns {Promise<Object>}
   */
  async updateLinkedinAdsCampaignGroup(options = {}) {
    return this._op('updateLinkedinAdsCampaignGroup', options);
  }

  /**
   * Delete a campaign group.
   *
   * Needs `confirm=true`. A DRAFT is deleted; anything else moves to `PENDING_DELETION` (LinkedIn keeps objects with performance data fetchable).
   *
   * `DELETE /api/uploadposts/ads/linkedin/campaign-groups/{object_id}`
   * @param {DeleteLinkedinAdsCampaignGroupOptions} options
   * @returns {Promise<Object>}
   */
  async deleteLinkedinAdsCampaignGroup(options = {}) {
    return this._op('deleteLinkedinAdsCampaignGroup', options);
  }

  /**
   * Pause a campaign group.
   *
   * Sets the campaign group to `PAUSED` on LinkedIn: its campaigns stop being served.
   *
   * `POST /api/uploadposts/ads/linkedin/campaign-groups/{object_id}/pause`
   * @param {PauseLinkedinAdsCampaignGroupOptions} options
   * @returns {Promise<Object>}
   */
  async pauseLinkedinAdsCampaignGroup(options = {}) {
    return this._op('pauseLinkedinAdsCampaignGroup', options);
  }

  /**
   * Resume a campaign group.
   *
   * Sets the campaign group to `ACTIVE` on LinkedIn. **Delivery and spend start** on your LinkedIn ad account as soon as the group, one of its campaigns and one of its creatives are all active.
   *
   * `POST /api/uploadposts/ads/linkedin/campaign-groups/{object_id}/resume`
   * @param {ResumeLinkedinAdsCampaignGroupOptions} options
   * @returns {Promise<Object>}
   */
  async resumeLinkedinAdsCampaignGroup(options = {}) {
    return this._op('resumeLinkedinAdsCampaignGroup', options);
  }

  /**
   * Archive a campaign group.
   *
   * Sets the campaign group to `ARCHIVED` on LinkedIn: its campaigns stop being served.
   *
   * `POST /api/uploadposts/ads/linkedin/campaign-groups/{object_id}/archive`
   * @param {ArchiveLinkedinAdsCampaignGroupOptions} options
   * @returns {Promise<Object>}
   */
  async archiveLinkedinAdsCampaignGroup(options = {}) {
    return this._op('archiveLinkedinAdsCampaignGroup', options);
  }

  /**
   * Report of a campaign group.
   *
   * Same parameters as GET /uploadposts/ads/linkedin/insights for this object.
   *
   * `GET /api/uploadposts/ads/linkedin/campaign-groups/{object_id}/insights`
   * @param {GetLinkedinAdsCampaignGroupInsightsOptions} options
   * @returns {Promise<Object>}
   */
  async getLinkedinAdsCampaignGroupInsights(options = {}) {
    return this._op('getLinkedinAdsCampaignGroupInsights', options);
  }

  /**
   * List campaigns.
   *
   * LinkedIn campaigns of the ad account (cursor pages: pass `next_page_token` as `page_token`). Never cached.
   *
   * `GET /api/uploadposts/ads/linkedin/campaigns`
   * @param {ListLinkedinAdsCampaignsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listLinkedinAdsCampaigns(options = {}) {
    return this._op('listLinkedinAdsCampaigns', options);
  }

  /**
   * Create a campaign.
   *
   * Created in `DRAFT` unless you send another `status`, so nothing is spent until you resume it. The fields have LinkedIn's own names. It needs its campaign group (`campaignGroup` or `campaign_group_id`), `runSchedule` and a `dailyBudget` or a `totalBudget`; `unitCost` too, unless `optimizationTargetType` is an automatic bid (`MAX_CLICK`, `MAX_IMPRESSION`...). LinkedIn only serves audiences of 300 members or more. Unknown fields answer 400 `invalid_field`, missing ones 400 `missing_field`.
   *
   * `POST /api/uploadposts/ads/linkedin/campaigns`
   * @param {CreateLinkedinAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async createLinkedinAdsCampaign(options = {}) {
    return this._op('createLinkedinAdsCampaign', options);
  }

  /**
   * Get a campaign.
   *
   * As LinkedIn returns it.
   *
   * `GET /api/uploadposts/ads/linkedin/campaigns/{object_id}`
   * @param {GetLinkedinAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async getLinkedinAdsCampaign(options = {}) {
    return this._op('getLinkedinAdsCampaign', options);
  }

  /**
   * Update a campaign.
   *
   * Only the fields you send change, with LinkedIn's own field names (flat, or all together under `set`). A field sent as `null` is removed. Money in the ad account's currency. Unknown fields answer 400 `invalid_field`.
   *
   * `PATCH /api/uploadposts/ads/linkedin/campaigns/{object_id}`
   * @param {UpdateLinkedinAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async updateLinkedinAdsCampaign(options = {}) {
    return this._op('updateLinkedinAdsCampaign', options);
  }

  /**
   * Delete a campaign.
   *
   * Needs `confirm=true`. A DRAFT is deleted; anything else moves to `PENDING_DELETION` (LinkedIn keeps objects with performance data fetchable).
   *
   * `DELETE /api/uploadposts/ads/linkedin/campaigns/{object_id}`
   * @param {DeleteLinkedinAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async deleteLinkedinAdsCampaign(options = {}) {
    return this._op('deleteLinkedinAdsCampaign', options);
  }

  /**
   * Pause a campaign.
   *
   * Sets the campaign to `PAUSED` on LinkedIn: its ads stop being served.
   *
   * `POST /api/uploadposts/ads/linkedin/campaigns/{object_id}/pause`
   * @param {PauseLinkedinAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async pauseLinkedinAdsCampaign(options = {}) {
    return this._op('pauseLinkedinAdsCampaign', options);
  }

  /**
   * Resume a campaign.
   *
   * Sets the campaign to `ACTIVE` on LinkedIn. **Delivery and spend start** on your LinkedIn ad account as soon as the campaign, its group and one of its creatives are all active.
   *
   * `POST /api/uploadposts/ads/linkedin/campaigns/{object_id}/resume`
   * @param {ResumeLinkedinAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async resumeLinkedinAdsCampaign(options = {}) {
    return this._op('resumeLinkedinAdsCampaign', options);
  }

  /**
   * Archive a campaign.
   *
   * Sets the campaign to `ARCHIVED` on LinkedIn: its ads stop being served.
   *
   * `POST /api/uploadposts/ads/linkedin/campaigns/{object_id}/archive`
   * @param {ArchiveLinkedinAdsCampaignOptions} options
   * @returns {Promise<Object>}
   */
  async archiveLinkedinAdsCampaign(options = {}) {
    return this._op('archiveLinkedinAdsCampaign', options);
  }

  /**
   * Report of a campaign.
   *
   * Same parameters as GET /uploadposts/ads/linkedin/insights for this object.
   *
   * `GET /api/uploadposts/ads/linkedin/campaigns/{object_id}/insights`
   * @param {GetLinkedinAdsCampaignInsightsOptions} options
   * @returns {Promise<Object>}
   */
  async getLinkedinAdsCampaignInsights(options = {}) {
    return this._op('getLinkedinAdsCampaignInsights', options);
  }

  /**
   * List creatives (ads).
   *
   * LinkedIn creatives (ads) of the ad account (cursor pages: pass `next_page_token` as `page_token`). Never cached.
   *
   * `GET /api/uploadposts/ads/linkedin/creatives`
   * @param {ListLinkedinAdsCreativesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listLinkedinAdsCreatives(options = {}) {
    return this._op('listLinkedinAdsCreatives', options);
  }

  /**
   * Create a creative (ad).
   *
   * Created in `DRAFT` unless you send another `intendedStatus`, so nothing is spent until you resume it. The fields have LinkedIn's own names. It needs its campaign (`campaign` or `campaign_id`). Unknown fields answer 400 `invalid_field`.
   *
   * `POST /api/uploadposts/ads/linkedin/creatives`
   * @param {CreateLinkedinAdsCreativeOptions} options
   * @returns {Promise<Object>}
   */
  async createLinkedinAdsCreative(options = {}) {
    return this._op('createLinkedinAdsCreative', options);
  }

  /**
   * Get a creative (ad).
   *
   * As LinkedIn returns it.
   *
   * `GET /api/uploadposts/ads/linkedin/creatives/{object_id}`
   * @param {GetLinkedinAdsCreativeOptions} options
   * @returns {Promise<Object>}
   */
  async getLinkedinAdsCreative(options = {}) {
    return this._op('getLinkedinAdsCreative', options);
  }

  /**
   * Update a creative (ad).
   *
   * Only the fields you send change, with LinkedIn's own field names (flat, or all together under `set`). A field sent as `null` is removed. Unknown fields answer 400 `invalid_field`.
   *
   * `PATCH /api/uploadposts/ads/linkedin/creatives/{object_id}`
   * @param {UpdateLinkedinAdsCreativeOptions} options
   * @returns {Promise<Object>}
   */
  async updateLinkedinAdsCreative(options = {}) {
    return this._op('updateLinkedinAdsCreative', options);
  }

  /**
   * Delete a creative (ad).
   *
   * Needs `confirm=true`. A DRAFT is deleted; anything else moves to `PENDING_DELETION` (LinkedIn keeps objects with performance data fetchable).
   *
   * `DELETE /api/uploadposts/ads/linkedin/creatives/{object_id}`
   * @param {DeleteLinkedinAdsCreativeOptions} options
   * @returns {Promise<Object>}
   */
  async deleteLinkedinAdsCreative(options = {}) {
    return this._op('deleteLinkedinAdsCreative', options);
  }

  /**
   * Pause a creative (ad).
   *
   * Sets the creative (ad) to `PAUSED` on LinkedIn: it stops being served.
   *
   * `POST /api/uploadposts/ads/linkedin/creatives/{object_id}/pause`
   * @param {PauseLinkedinAdsCreativeOptions} options
   * @returns {Promise<Object>}
   */
  async pauseLinkedinAdsCreative(options = {}) {
    return this._op('pauseLinkedinAdsCreative', options);
  }

  /**
   * Resume a creative (ad).
   *
   * Sets the creative (ad) to `ACTIVE` on LinkedIn. **Delivery and spend start** on your LinkedIn ad account as soon as the creative, its campaign and its campaign group are all active.
   *
   * `POST /api/uploadposts/ads/linkedin/creatives/{object_id}/resume`
   * @param {ResumeLinkedinAdsCreativeOptions} options
   * @returns {Promise<Object>}
   */
  async resumeLinkedinAdsCreative(options = {}) {
    return this._op('resumeLinkedinAdsCreative', options);
  }

  /**
   * Archive a creative (ad).
   *
   * Sets the creative (ad) to `ARCHIVED` on LinkedIn: it stops being served.
   *
   * `POST /api/uploadposts/ads/linkedin/creatives/{object_id}/archive`
   * @param {ArchiveLinkedinAdsCreativeOptions} options
   * @returns {Promise<Object>}
   */
  async archiveLinkedinAdsCreative(options = {}) {
    return this._op('archiveLinkedinAdsCreative', options);
  }

  /**
   * Report of a creative (ad).
   *
   * Same parameters as GET /uploadposts/ads/linkedin/insights for this object.
   *
   * `GET /api/uploadposts/ads/linkedin/creatives/{object_id}/insights`
   * @param {GetLinkedinAdsCreativeInsightsOptions} options
   * @returns {Promise<Object>}
   */
  async getLinkedinAdsCreativeInsights(options = {}) {
    return this._op('getLinkedinAdsCreativeInsights', options);
  }

  /**
   * Sponsor an existing Page post.
   *
   * Creates a campaign group (or uses `campaign_group_id`), a `SPONSORED_UPDATES` campaign and a creative that references the post, all in DRAFT. `status: active` activates what this call created, group first; a `campaign_group_id` that already existed keeps its status. If LinkedIn refuses a step, the drafts already created are deleted. If something could not be deleted, or the failure came while activating, the error lists it in `details.created`: check its status in LinkedIn. Unknown fields answer 400 `invalid_field`.
   *
   * `POST /api/uploadposts/ads/linkedin/boost`
   * @param {BoostLinkedinAdsPostOptions} options
   * @returns {Promise<Object>}
   */
  async boostLinkedinAdsPost(options = {}) {
    return this._op('boostLinkedinAdsPost', options);
  }

  /**
   * Ads report.
   *
   * LinkedIn `adAnalytics` of the account at `level` account, campaign_group, campaign or creative. Cached a few minutes. Daily rows reach back 6 months; a report that starts earlier covers whole months, and each row says its dates. Demographic breakdowns are approximated by LinkedIn (values with fewer than 3 events are dropped, 24-48 h late).
   *
   * `GET /api/uploadposts/ads/linkedin/insights`
   * @param {GetLinkedinAdsInsightsOptions} [options]
   * @returns {Promise<Object>}
   */
  async getLinkedinAdsInsights(options = {}) {
    return this._op('getLinkedinAdsInsights', options);
  }

  /**
   * List targeting facets.
   *
   * LinkedIn targeting facets (locations, titles, skills, industries...). Cached.
   *
   * `GET /api/uploadposts/ads/linkedin/targeting/facets`
   * @param {ListLinkedinAdsTargetingFacetsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listLinkedinAdsTargetingFacets(options = {}) {
    return this._op('listLinkedinAdsTargetingFacets', options);
  }

  /**
   * Search targeting values.
   *
   * Values of a facet: with `query`, LinkedIn's typeahead; without it, the whole list of a small facet. Cached.
   *
   * `GET /api/uploadposts/ads/linkedin/targeting/entities`
   * @param {SearchLinkedinAdsTargetingEntitiesOptions} options
   * @returns {Promise<Object>}
   */
  async searchLinkedinAdsTargetingEntities(options = {}) {
    return this._op('searchLinkedinAdsTargetingEntities', options);
  }

  /**
   * Forecast an audience size.
   *
   * Members a `targeting_criteria` reaches (LinkedIn needs at least 300 to serve).
   *
   * `POST /api/uploadposts/ads/linkedin/targeting/audience-count`
   * @param {CountLinkedinAdsAudienceOptions} options
   * @returns {Promise<Object>}
   */
  async countLinkedinAdsAudience(options = {}) {
    return this._op('countLinkedinAdsAudience', options);
  }

  /**
   * Suggested bid and budget limits.
   *
   * LinkedIn `adBudgetPricing`: suggested, minimum and maximum bid and daily budget limits for a targeting, in the currency of the ad account.
   *
   * `POST /api/uploadposts/ads/linkedin/budget-pricing`
   * @param {GetLinkedinAdsBudgetPricingOptions} options
   * @returns {Promise<Object>}
   */
  async getLinkedinAdsBudgetPricing(options = {}) {
    return this._op('getLinkedinAdsBudgetPricing', options);
  }

  /**
   * List LinkedIn Pages of the signed-in member.
   *
   * Pages where the member who connected the ad account has an approved role (from the ads sign-in, not the publishing connection).
   *
   * `GET /api/uploadposts/ads/linkedin/pages`
   * @param {ListLinkedinAdsPagesOptions} [options]
   * @returns {Promise<Object>}
   */
  async listLinkedinAdsPages(options = {}) {
    return this._op('listLinkedinAdsPages', options);
  }

  /**
   * List posts of a Page to sponsor.
   *
   * The Page's posts, organic and ads-only, last modified first. `commentary` is the text as people read it, up to 500 characters.
   *
   * `GET /api/uploadposts/ads/linkedin/pages/{organization_id}/posts`
   * @param {ListLinkedinAdsPagePostsOptions} options
   * @returns {Promise<Object>}
   */
  async listLinkedinAdsPagePosts(options = {}) {
    return this._op('listLinkedinAdsPagePosts', options);
  }

  /**
   * Create an ads-only post.
   *
   * A Direct Sponsored Content post: published only for ads, never shown on the Page. The text is taken literally (LinkedIn's reserved characters are escaped for you; hashtags work). Spends nothing by itself; sponsor it with a creative whose `content.reference` is the returned `post_urn`.
   *
   * `POST /api/uploadposts/ads/linkedin/posts`
   * @param {CreateLinkedinAdsPostOptions} options
   * @returns {Promise<Object>}
   */
  async createLinkedinAdsPost(options = {}) {
    return this._op('createLinkedinAdsPost', options);
  }

  /**
   * Upload an image for ads.
   *
   * Multipart `file` or JSON `image_url` (PNG, JPEG or GIF, 5 MB) and `organization_id` → `image_urn` for an ads-only post.
   *
   * `POST /api/uploadposts/ads/linkedin/images`
   * @param {UploadLinkedinAdsImageOptions} options
   * @returns {Promise<Object>}
   */
  async uploadLinkedinAdsImage(options = {}) {
    return this._op('uploadLinkedinAdsImage', options);
  }

  /**
   * List lead gen forms.
   *
   * Forms owned by the ad account.
   *
   * `GET /api/uploadposts/ads/linkedin/lead-forms`
   * @param {ListLinkedinAdsLeadFormsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listLinkedinAdsLeadForms(options = {}) {
    return this._op('listLinkedinAdsLeadForms', options);
  }

  /**
   * Create a lead gen form.
   *
   * LinkedIn field names: `name`, `creationLocale`, `content` (headline, questions, legalInfo), `hiddenFields`. Created in DRAFT unless `state: PUBLISHED`.
   *
   * `POST /api/uploadposts/ads/linkedin/lead-forms`
   * @param {CreateLinkedinAdsLeadFormOptions} options
   * @returns {Promise<Object>}
   */
  async createLinkedinAdsLeadForm(options = {}) {
    return this._op('createLinkedinAdsLeadForm', options);
  }

  /**
   * Get a lead gen form.
   *
   * As LinkedIn returns it.
   *
   * `GET /api/uploadposts/ads/linkedin/lead-forms/{form_id}`
   * @param {GetLinkedinAdsLeadFormOptions} options
   * @returns {Promise<Object>}
   */
  async getLinkedinAdsLeadForm(options = {}) {
    return this._op('getLinkedinAdsLeadForm', options);
  }

  /**
   * Update a lead gen form.
   *
   * Partial update; `state: ARCHIVED` archives it. Once published LinkedIn only lets a few fields change.
   *
   * `PATCH /api/uploadposts/ads/linkedin/lead-forms/{form_id}`
   * @param {UpdateLinkedinAdsLeadFormOptions} options
   * @returns {Promise<Object>}
   */
  async updateLinkedinAdsLeadForm(options = {}) {
    return this._op('updateLinkedinAdsLeadForm', options);
  }

  /**
   * List leads.
   *
   * Lead form responses of the ad account; the ones of events, Page forms and product pages (`lead_type`) belong to a LinkedIn Page and need `organization_id`. Needs LinkedIn's Lead Sync permission on the connection (403 `linkedin_ads_scope_missing` otherwise). Returned as LinkedIn sends them; Upload-Post does not store them.
   *
   * `GET /api/uploadposts/ads/linkedin/leads`
   * @param {ListLinkedinAdsLeadsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listLinkedinAdsLeads(options = {}) {
    return this._op('listLinkedinAdsLeads', options);
  }

  /**
   * List conversion rules.
   *
   * Conversion rules of the account.
   *
   * `GET /api/uploadposts/ads/linkedin/conversions`
   * @param {ListLinkedinAdsConversionsOptions} [options]
   * @returns {Promise<Object>}
   */
  async listLinkedinAdsConversions(options = {}) {
    return this._op('listLinkedinAdsConversions', options);
  }

  /**
   * Create a conversion rule.
   *
   * LinkedIn field names: `name`, `type` (LEAD, PURCHASE, SIGN_UP...), `attributionType`, `postClickAttributionWindowSize`, `viewThroughAttributionWindowSize`, `conversionMethod` (default CONVERSIONS_API), `enabled`. `auto_association`: ALL_CAMPAIGNS or OBJECTIVE_BASED.
   *
   * `POST /api/uploadposts/ads/linkedin/conversions`
   * @param {CreateLinkedinAdsConversionOptions} options
   * @returns {Promise<Object>}
   */
  async createLinkedinAdsConversion(options = {}) {
    return this._op('createLinkedinAdsConversion', options);
  }

  /**
   * Update a conversion rule.
   *
   * Partial update with LinkedIn's field names.
   *
   * `PATCH /api/uploadposts/ads/linkedin/conversions/{conversion_id}`
   * @param {UpdateLinkedinAdsConversionOptions} options
   * @returns {Promise<Object>}
   */
  async updateLinkedinAdsConversion(options = {}) {
    return this._op('updateLinkedinAdsConversion', options);
  }

  /**
   * Attach a conversion rule to campaigns.
   *
   * Up to 50 campaigns per call.
   *
   * `POST /api/uploadposts/ads/linkedin/conversions/{conversion_id}/campaigns`
   * @param {AssociateLinkedinAdsConversionOptions} options
   * @returns {Promise<Object>}
   */
  async associateLinkedinAdsConversion(options = {}) {
    return this._op('associateLinkedinAdsConversion', options);
  }

  /**
   * Send conversion events.
   *
   * LinkedIn Conversions API (needs that permission on the connection: 403 `linkedin_ads_scope_missing`). Emails are normalised and SHA-256 hashed by Upload-Post before leaving; nothing is stored. Up to 5000 events, at most 90 days old. Each event needs one way to recognise the person: `email`, `user_ids`, `external_ids`, or `first_name` with `last_name`. They count on their own daily limit, apart from the rest of the API.
   *
   * `POST /api/uploadposts/ads/linkedin/conversions/events`
   * @param {SendLinkedinAdsConversionEventsOptions} options
   * @returns {Promise<Object>}
   */
  async sendLinkedinAdsConversionEvents(options = {}) {
    return this._op('sendLinkedinAdsConversionEvents', options);
  }

  // </openapi:methods>
}

// Option keys the API itself spells in camelCase (Google / YouTube names).
UploadPost.KEEP_CAMEL_KEYS = new Set([
  'ignoreRatingOnlyReviews', 'hasPaidProductPlacement', 'categoryId', 'privacyStatus',
  'publicStatsViewable', 'selfDeclaredMadeForKids', 'containsSyntheticMedia',
  'defaultLanguage', 'defaultAudioLanguage', 'recordingDate', 'allowedCountries',
  'blockedCountries', 'publishAt',
]);

// Fields that take a file (multipart) when given a local path, stream or Buffer.
UploadPost.FILE_FIELDS = new Set([
  'file', 'photo', 'animation', 'sticker', 'avatar', 'banner', 'thumbnail', 'image',
  'telegram_media', 'telegram_thumbnail', 'telegram_cover', 'telegram_live_photo_photo',
]);

// Operations behind the generated methods: [HTTP method, path, details]. Details:
// q = query parameters, b = body fields, f = file fields, mp = multipart only,
// k = body fields with camelCase names (an unlisted option goes as it is given),
// bearer = profile JWT instead of the API key, raw = the answer is a file,
// na = not generally available yet (HTTP 503 until switched on).
// <openapi:operations>
UploadPost.OPENAPI_OPERATIONS = {
  sendTelegramGift: ["POST", "/uploadposts/telegram/gifts", {"b": ["user", "user_id", "chat_id", "gift_id", "max_star_count", "pay_for_upgrade", "text", "text_parse_mode", "text_entities", "confirm", "idempotency_key"], "na": 1}],
  giftTelegramPremium: ["POST", "/uploadposts/telegram/gifts/premium", {"b": ["user", "user_id", "month_count", "star_count", "text", "confirm", "idempotency_key"], "na": 1}],
  getTelegramPaymentSettings: ["GET", "/uploadposts/telegram/payments/settings", {"q": ["user"]}],
  updateTelegramPaymentSettings: ["PUT", "/uploadposts/telegram/payments/settings", {"b": ["user", "pre_checkout", "max_total_amount", "allowed_payload_prefixes", "error_message", "shipping", "shipping_options", "shipping_countries", "only_upload_post_invoices", "confirm"]}],
  setTelegramUpdates: ["POST", "/uploadposts/telegram/updates", {"b": ["user", "enabled", "replace_existing_webhook", "forward_url", "business_chats", "auto_answer_callbacks", "extra_updates"], "na": 1}],
  answerTelegramQuery: ["POST", "/uploadposts/telegram/answer", {"b": ["user", "type", "query_id", "text", "show_alert", "url", "cache_time", "results", "is_personal", "next_offset", "button", "result", "web_app_url", "data", "ok", "shipping_options", "error_message"]}],
  getTelegramBusinessConnections: ["GET", "/uploadposts/telegram/business-connections", {"q": ["user", "business_connection_id"], "na": 1}],
  getTelegramBusinessProfile: ["GET", "/uploadposts/telegram/business-profile", {"q": ["user", "business_connection_id"], "na": 1}],
  updateTelegramBusinessProfile: ["PATCH", "/uploadposts/telegram/business-profile", {"b": ["user", "business_connection_id", "first_name", "last_name", "username", "bio", "media_url", "is_public", "remove_photo", "gift_settings"], "na": 1}],
  postTelegramStory: ["POST", "/uploadposts/telegram/business-stories", {"b": ["user", "business_connection_id", "media_url", "active_period", "caption", "parse_mode", "caption_entities", "areas", "post_to_chat_page", "protect_content", "story_id"], "na": 1}],
  editTelegramStory: ["PATCH", "/uploadposts/telegram/business-stories", {"b": ["user", "business_connection_id", "media_url", "active_period", "caption", "parse_mode", "caption_entities", "areas", "post_to_chat_page", "protect_content", "story_id"], "na": 1}],
  deleteTelegramStory: ["DELETE", "/uploadposts/telegram/business-stories", {"b": ["user", "business_connection_id", "media_url", "active_period", "caption", "parse_mode", "caption_entities", "areas", "post_to_chat_page", "protect_content", "story_id"], "na": 1}],
  repostTelegramStory: ["POST", "/uploadposts/telegram/business-stories/repost", {"b": ["user", "business_connection_id", "from_chat_id", "from_story_id", "active_period", "post_to_chat_page", "protect_content"], "na": 1}],
  getTelegramBusinessGifts: ["GET", "/uploadposts/telegram/business-gifts", {"q": ["user", "business_connection_id"], "na": 1}],
  manageTelegramBusinessGift: ["POST", "/uploadposts/telegram/business-gifts", {"b": ["user", "business_connection_id", "action", "owned_gift_id", "confirm", "keep_original_details", "star_count", "idempotency_key", "new_owner_chat_id"], "na": 1}],
  getTelegramBusinessStars: ["GET", "/uploadposts/telegram/business-stars", {"q": ["user", "business_connection_id"], "na": 1}],
  transferTelegramBusinessStars: ["POST", "/uploadposts/telegram/business-stars/transfer", {"b": ["user", "business_connection_id", "star_count", "idempotency_key", "confirm"], "na": 1}],
  analyzeShorts: ["POST", "/uploadposts/analyze-shorts", {"b": ["video", "platforms", "language"], "f": ["video"], "mp": 1}],
  rewriteCaptions: ["POST", "/uploadposts/rewrite-captions", {"b": ["content", "language", "platforms"]}],
  createMediaUpload: ["POST", "/uploadposts/media-uploads", {"b": ["media_type", "filename", "content_type", "content_length", "source"]}],
  completeMediaUpload: ["POST", "/uploadposts/media-uploads/{upload_id}/complete", {}],
  getMediaUpload: ["GET", "/uploadposts/media-uploads/{upload_id}", {"q": ["include_url"]}],
  deleteMediaUpload: ["DELETE", "/uploadposts/media-uploads/{upload_id}", {}],
  getScheduledPost: ["GET", "/uploadposts/schedule/{job_id}", {}],
  getScheduledPostThumbnail: ["GET", "/uploadposts/schedule/{job_id}/thumbnail", {}],
  getScheduledPostPreview: ["GET", "/uploadposts/schedule/{job_id}/preview", {}],
  createPinterestBoard: ["POST", "/uploadposts/pinterest/boards", {"q": ["profile", "user"], "b": ["user", "name", "description", "privacy", "profile"]}],
  queryYoutubeAnalytics: ["GET", "/uploadposts/youtube/analytics/query", {"q": ["user", "start_date", "end_date", "metrics", "dimensions", "filters", "sort", "max_results", "start_index", "report"], "na": 1}],
  listYoutubeAnalyticsReports: ["GET", "/uploadposts/youtube/analytics/reports", {"q": ["user"], "na": 1}],
  listYoutubeAnalyticsGroups: ["GET", "/uploadposts/youtube/analytics/groups", {"q": ["user", "ids", "page_token"], "na": 1}],
  listYoutubeAnalyticsGroupItems: ["GET", "/uploadposts/youtube/analytics/groups/{group_id}/items", {"q": ["user"], "na": 1}],
  getYoutubeAnalyticsUsage: ["GET", "/uploadposts/youtube/analytics/usage", {"na": 1}],
  listYoutubeReportTypes: ["GET", "/uploadposts/youtube/reporting/report-types", {"q": ["user", "page_token", "page_size"], "na": 1}],
  listYoutubeReportingJobs: ["GET", "/uploadposts/youtube/reporting/jobs", {"q": ["user", "page_token", "page_size"], "na": 1}],
  createYoutubeReportingJob: ["POST", "/uploadposts/youtube/reporting/jobs", {"b": ["user", "report_type_id", "name"], "na": 1}],
  getYoutubeReportingJob: ["GET", "/uploadposts/youtube/reporting/jobs/{job_id}", {"q": ["user"], "na": 1}],
  deleteYoutubeReportingJob: ["DELETE", "/uploadposts/youtube/reporting/jobs/{job_id}", {"b": ["user", "confirm"], "na": 1}],
  listYoutubeReports: ["GET", "/uploadposts/youtube/reporting/jobs/{job_id}/reports", {"q": ["user", "created_after", "start_time_at_or_after", "start_time_before", "page_token", "page_size"], "na": 1}],
  getYoutubeReport: ["GET", "/uploadposts/youtube/reporting/jobs/{job_id}/reports/{report_id}", {"q": ["user"], "na": 1}],
  downloadYoutubeReport: ["GET", "/uploadposts/youtube/reporting/jobs/{job_id}/reports/{report_id}/download", {"q": ["user"], "raw": "text", "na": 1}],
  getYoutubePush: ["GET", "/uploadposts/youtube/push", {"q": ["user"], "na": 1}],
  enableYoutubePush: ["POST", "/uploadposts/youtube/push", {"b": ["user"], "na": 1}],
  disableYoutubePush: ["DELETE", "/uploadposts/youtube/push", {"b": ["user"], "na": 1}],
  getInstagramPublishingLimit: ["GET", "/uploadposts/instagram/publishing_limit", {"q": ["profile", "refresh"]}],
  getThreadsPublishingLimit: ["GET", "/uploadposts/threads/publishing_limit", {"q": ["user", "profile", "refresh"]}],
  listPinterestBoardSections: ["GET", "/uploadposts/pinterest/boards/{board_id}/sections", {"q": ["profile"]}],
  createPinterestBoardSection: ["POST", "/uploadposts/pinterest/boards/{board_id}/sections", {"q": ["profile", "user"], "b": ["user", "name", "profile"]}],
  getFacebookPageInfo: ["GET", "/uploadposts/facebook/page-info", {"q": ["user", "page_id"]}],
  updateFacebookPageInfo: ["PATCH", "/uploadposts/facebook/page-info", {"b": ["user", "page_id", "validate_only", "about", "description", "website", "phone", "emails", "hours", "picture_url", "cover_url"]}],
  getFacebookInsights: ["GET", "/uploadposts/facebook/insights", {"q": ["user", "page_id", "metric", "object_id", "period", "since", "until", "breakdown"]}],
  listFacebookVideoCaptions: ["GET", "/uploadposts/facebook/videos/{video_id}/captions", {"q": ["user", "page_id"]}],
  updateFacebookVideoCaptions: ["POST", "/uploadposts/facebook/videos/{video_id}/captions", {"b": ["user", "page_id", "captions_file", "locale", "default_locale", "delete_locales", "confirm"], "f": ["captions_file"], "mp": 1}],
  listFacebookPageRatings: ["GET", "/uploadposts/facebook/ratings", {"q": ["user", "page_id", "limit", "after"]}],
  listFacebookPageTaggedPosts: ["GET", "/uploadposts/facebook/tagged", {"q": ["user", "page_id", "limit", "after"]}],
  listRedditSubreddits: ["GET", "/uploadposts/reddit/subreddits", {"q": ["profile"]}],
  getRedditPostTypes: ["GET", "/uploadposts/reddit/post-types", {"q": ["profile", "subreddit"]}],
  listRedditFlairs: ["GET", "/uploadposts/reddit/flairs", {"q": ["profile", "subreddit"]}],
  searchThreadsLocations: ["GET", "/uploadposts/threads/locations", {"q": ["user", "q", "latitude", "longitude"]}],
  getThreadsLocation: ["GET", "/uploadposts/threads/locations/{location_id}", {"q": ["user"]}],
  listThreadsMentions: ["GET", "/uploadposts/threads/mentions", {"q": ["user", "limit", "after", "before", "since", "until"]}],
  searchThreadsPosts: ["GET", "/uploadposts/threads/search", {"q": ["user", "q", "search_type", "search_mode", "media_type", "author_username", "limit", "after", "since", "until"]}],
  listThreadsRecentSearches: ["GET", "/uploadposts/threads/search/recent", {"q": ["user"]}],
  lookupThreadsProfile: ["GET", "/uploadposts/threads/profiles/{username}", {"q": ["user"]}],
  listThreadsProfilePosts: ["GET", "/uploadposts/threads/profiles/{username}/posts", {"q": ["user", "limit", "after", "before", "since", "until"]}],
  listThreadsGhostPosts: ["GET", "/uploadposts/threads/ghost-posts", {"q": ["user", "limit", "after", "before", "since", "until"]}],
  getThreadsGeoGatingEligibility: ["GET", "/uploadposts/threads/geo-gating", {"q": ["user"]}],
  listThreadsPendingReplies: ["GET", "/uploadposts/threads/pending-replies", {"q": ["user", "post_id", "approval_status", "reverse", "after", "before"]}],
  listInstagramStories: ["GET", "/uploadposts/instagram/stories", {"q": ["profile"]}],
  listInstagramTaggedMedia: ["GET", "/uploadposts/instagram/tagged", {"q": ["profile", "limit", "after"]}],
  getUserProfile: ["GET", "/uploadposts/users/{username}", {}],
  renameUserProfile: ["PATCH", "/uploadposts/users/{username}", {"b": ["display_name"]}],
  disconnectSocialAccount: ["DELETE", "/uploadposts/users/social", {"b": ["profile_username", "social_platform"]}],
  connectDiscordCredentials: ["POST", "/uploadposts/users/discord/credentials", {"b": ["profile_username", "webhook_url", "name"]}],
  connectTelegramCredentials: ["POST", "/uploadposts/users/telegram/credentials", {"b": ["profile_username", "bot_token", "chat_id", "receive_updates", "replace_existing_webhook", "forward_url", "auto_answer_callbacks", "extra_updates", "name"]}],
  connectSlackCredentials: ["POST", "/uploadposts/users/slack/credentials", {"b": ["profile_username", "webhook_url", "name"]}],
  connectMastodonCredentials: ["POST", "/uploadposts/users/mastodon/credentials", {"b": ["profile_username", "instance_url", "access_token", "name"]}],
  connectNostrCredentials: ["POST", "/uploadposts/users/nostr/credentials", {"b": ["profile_username", "private_key", "relays", "name"]}],
  connectLemmyCredentials: ["POST", "/uploadposts/users/lemmy/credentials", {"b": ["profile_username", "instance_url", "username", "password", "community", "name"]}],
  connectDevtoCredentials: ["POST", "/uploadposts/users/devto/credentials", {"b": ["profile_username", "api_key", "name"]}],
  connectHashnodeCredentials: ["POST", "/uploadposts/users/hashnode/credentials", {"b": ["profile_username", "pat", "publication_id", "name"]}],
  connectWordpressCredentials: ["POST", "/uploadposts/users/wordpress/credentials", {"b": ["profile_username", "site_url", "username", "application_password", "name"]}],
  connectWhopCredentials: ["POST", "/uploadposts/users/whop/credentials", {"b": ["profile_username", "api_key", "experience_id", "name"]}],
  connectListmonkCredentials: ["POST", "/uploadposts/users/listmonk/credentials", {"b": ["profile_username", "instance_url", "username", "password", "list_id", "name"]}],
  listFacebookPageChoices: ["GET", "/uploadposts/users/facebook-page", {"q": ["profile_username"]}],
  setFacebookPage: ["POST", "/uploadposts/users/facebook-page", {"b": ["profile_username", "facebook_page_id"]}],
  clearFacebookPage: ["DELETE", "/uploadposts/users/facebook-page", {"b": ["profile_username"]}],
  listLinkedinPageChoices: ["GET", "/uploadposts/users/linkedin-page", {"q": ["profile_username"]}],
  setLinkedinPage: ["POST", "/uploadposts/users/linkedin-page", {"b": ["profile_username", "linkedin_page_id"]}],
  clearLinkedinPage: ["DELETE", "/uploadposts/users/linkedin-page", {"b": ["profile_username"]}],
  connectBlueskyCredentials: ["POST", "/uploadposts/users/bluesky/credentials", {"b": ["profile_username", "handle", "password"]}],
  getCurrentUser: ["GET", "/uploadposts/me", {}],
  startOauthConnection: ["POST", "/uploadposts/oauth/{platform}/start", {"b": ["profile", "redirect_url"]}],
  createFfmpegJob: ["POST", "/uploadposts/ffmpeg/jobs/upload", {"b": ["files", "full_command", "output_extension", "publish", "file", "file1", "file2"], "f": ["file", "file1", "file2"]}],
  getFfmpegJobStatus: ["GET", "/uploadposts/ffmpeg/jobs/{job_id}", {}],
  downloadFfmpegResult: ["GET", "/uploadposts/ffmpeg/jobs/{job_id}/download", {"raw": "binary"}],
  getFfmpegConsumption: ["GET", "/uploadposts/ffmpeg/consumption", {}],
  listWebhookSubscriptions: ["GET", "/uploadposts/webhooks/subscriptions", {"q": ["status", "source", "url"], "na": 1}],
  createWebhookSubscription: ["POST", "/uploadposts/webhooks/subscriptions", {"b": ["url", "events", "profile_username", "source", "name"], "na": 1}],
  getWebhookSubscription: ["GET", "/uploadposts/webhooks/subscriptions/{subscription_id}", {"na": 1}],
  deleteWebhookSubscription: ["DELETE", "/uploadposts/webhooks/subscriptions/{subscription_id}", {"na": 1}],
  testWebhookSubscription: ["POST", "/uploadposts/webhooks/subscriptions/{subscription_id}/test", {"b": ["event"], "na": 1}],
  deleteCommentPost: ["POST", "/uploadposts/comments/delete", {"b": ["platform", "user", "comment_id", "post_id"]}],
  deleteBlueskyChatAccount: ["POST", "/uploadposts/dms/bluesky/account/delete", {"b": ["user", "confirm", "confirm_handle"], "na": 1}],
  listBlueskyMutualGroups: ["GET", "/uploadposts/dms/bluesky/groups", {"q": ["user", "subject", "limit", "cursor"], "na": 1}],
  createBlueskyGroup: ["POST", "/uploadposts/dms/bluesky/groups", {"b": ["user", "name", "members", "idempotency_key"], "na": 1}],
  editBlueskyGroup: ["PATCH", "/uploadposts/dms/bluesky/groups/{conversation_id}", {"b": ["user", "name", "locked"], "na": 1}],
  listBlueskyGroupMembers: ["GET", "/uploadposts/dms/bluesky/groups/{conversation_id}/members", {"q": ["user"], "na": 1}],
  addBlueskyGroupMembers: ["POST", "/uploadposts/dms/bluesky/groups/{conversation_id}/members", {"b": ["user", "members"], "na": 1}],
  removeBlueskyGroupMembers: ["DELETE", "/uploadposts/dms/bluesky/groups/{conversation_id}/members", {"b": ["user", "members"], "na": 1}],
  manageBlueskyJoinLink: ["POST", "/uploadposts/dms/bluesky/groups/{conversation_id}/join-link", {"b": ["user", "action", "require_approval", "join_rule"], "na": 1}],
  listBlueskyJoinRequests: ["GET", "/uploadposts/dms/bluesky/groups/{conversation_id}/join-requests", {"q": ["user"], "na": 1}],
  answerBlueskyJoinRequest: ["POST", "/uploadposts/dms/bluesky/groups/{conversation_id}/join-requests", {"b": ["user", "action", "member"], "na": 1}],
  previewBlueskyJoinLinks: ["GET", "/uploadposts/dms/bluesky/join-links", {"q": ["user", "codes"], "na": 1}],
  joinBlueskyGroup: ["POST", "/uploadposts/dms/bluesky/join-links", {"b": ["user", "code"], "na": 1}],
  downloadDmMedia: ["GET", "/uploadposts/dms/media", {"q": ["platform", "user", "media_id"], "raw": "binary"}],
  editWhatsappTemplate: ["PATCH", "/uploadposts/dms/templates", {"b": ["user", "platform", "template_id", "category", "components", "message_send_ttl_seconds", "current_category"]}],
  listWhatsappBlockedUsers: ["GET", "/uploadposts/dms/whatsapp/blocked", {"q": ["user", "limit", "after", "before"]}],
  blockWhatsappUsers: ["POST", "/uploadposts/dms/whatsapp/blocked", {"b": ["user", "users"]}],
  unblockWhatsappUsers: ["DELETE", "/uploadposts/dms/whatsapp/blocked", {"b": ["user", "users"]}],
  getWhatsappAutomation: ["GET", "/uploadposts/dms/whatsapp/automation", {"q": ["user"]}],
  setWhatsappAutomation: ["POST", "/uploadposts/dms/whatsapp/automation", {"b": ["user", "commands", "prompts"]}],
  getWhatsappNumber: ["GET", "/uploadposts/dms/whatsapp/number", {"q": ["user"]}],
  updateWhatsappNumber: ["POST", "/uploadposts/dms/whatsapp/number", {"b": ["user", "action", "display_name", "pin", "confirm"]}],
  getWhatsappAnalytics: ["GET", "/uploadposts/dms/whatsapp/analytics", {"q": ["user", "type", "start", "end", "granularity", "country_codes", "dimensions", "metric_types", "template_ids", "this_number_only"]}],
  enableWhatsappTemplateInsights: ["POST", "/uploadposts/dms/whatsapp/analytics", {"b": ["user", "action", "confirm"]}],
  listWhatsappTemplateLibrary: ["GET", "/uploadposts/dms/whatsapp/templates/library", {"q": ["user", "search", "topic", "usecase", "industry", "language", "after"]}],
  getInstagramMessagingProfile: ["GET", "/uploadposts/dms/instagram/profile", {"q": ["user", "fields"]}],
  setInstagramMessagingProfile: ["POST", "/uploadposts/dms/instagram/profile", {"b": ["user", "ice_breakers", "persistent_menu"]}],
  deleteInstagramMessagingProfile: ["DELETE", "/uploadposts/dms/instagram/profile", {"b": ["user", "fields", "confirm"]}],
  blueskyGraphAction: ["POST", "/uploadposts/bluesky/graph", {"b": ["user", "action", "actor", "list", "post_id", "only_reposts", "only_quoteposts"], "na": 1}],
  listBlueskyLists: ["GET", "/uploadposts/bluesky/lists", {"q": ["user", "purposes", "cursor"], "na": 1}],
  createBlueskyList: ["POST", "/uploadposts/bluesky/lists", {"b": ["user", "name", "purpose", "description", "avatar", "avatar_url", "remove_avatar"], "f": ["avatar"], "na": 1}],
  getBlueskyList: ["GET", "/uploadposts/bluesky/lists/{list_id}", {"q": ["user"], "na": 1}],
  updateBlueskyList: ["PATCH", "/uploadposts/bluesky/lists/{list_id}", {"b": ["user", "name", "purpose", "description", "avatar", "avatar_url", "remove_avatar"], "f": ["avatar"], "na": 1}],
  deleteBlueskyList: ["DELETE", "/uploadposts/bluesky/lists/{list_id}", {"b": ["user", "confirm"], "na": 1}],
  listBlueskyListMembers: ["GET", "/uploadposts/bluesky/lists/{list_id}/members", {"q": ["user"], "na": 1}],
  addBlueskyListMember: ["POST", "/uploadposts/bluesky/lists/{list_id}/members", {"b": ["user", "actor"], "na": 1}],
  removeBlueskyListMember: ["DELETE", "/uploadposts/bluesky/lists/{list_id}/members", {"b": ["user", "actor"], "na": 1}],
  optOutBlueskyList: ["POST", "/uploadposts/bluesky/lists/opt-out", {"b": ["user", "list"], "na": 1}],
  removeOptOutBlueskyList: ["DELETE", "/uploadposts/bluesky/lists/opt-out", {"b": ["user", "list"], "na": 1}],
  listBlueskyStarterPacks: ["GET", "/uploadposts/bluesky/starter-packs", {"q": ["user"], "na": 1}],
  createBlueskyStarterPack: ["POST", "/uploadposts/bluesky/starter-packs", {"b": ["user", "name", "description", "feeds", "list", "members"], "na": 1}],
  getBlueskyStarterPack: ["GET", "/uploadposts/bluesky/starter-packs/{pack_id}", {"q": ["user"], "na": 1}],
  updateBlueskyStarterPack: ["PATCH", "/uploadposts/bluesky/starter-packs/{pack_id}", {"b": ["user", "name", "description", "feeds", "list", "members"], "na": 1}],
  deleteBlueskyStarterPack: ["DELETE", "/uploadposts/bluesky/starter-packs/{pack_id}", {"b": ["user", "confirm", "delete_list"], "na": 1}],
  listBlueskyFeeds: ["GET", "/uploadposts/bluesky/feeds", {"q": ["user"], "na": 1}],
  createBlueskyFeed: ["POST", "/uploadposts/bluesky/feeds", {"b": ["user", "rkey", "did", "display_name", "description", "avatar", "accepts_interactions", "content_mode"], "f": ["avatar"], "na": 1}],
  updateBlueskyFeed: ["PATCH", "/uploadposts/bluesky/feeds/{rkey}", {"b": ["user", "did", "display_name", "description", "avatar", "accepts_interactions", "content_mode"], "f": ["avatar"], "na": 1}],
  deleteBlueskyFeed: ["DELETE", "/uploadposts/bluesky/feeds/{rkey}", {"b": ["user", "confirm"], "na": 1}],
  reportOnBluesky: ["POST", "/uploadposts/bluesky/report", {"b": ["user", "post_id", "actor", "reason_type", "reason", "confirm"], "na": 1}],
  listPostApprovals: ["GET", "/uploadposts/approvals", {"q": ["status", "profile_username", "author", "limit", "before", "count_only"], "na": 1}],
  getPostApproval: ["GET", "/uploadposts/approvals/{approval_id}", {"na": 1}],
  editPostApproval: ["PATCH", "/uploadposts/approvals/{approval_id}", {"b": ["title", "caption", "description", "platform_content", "fields", "scheduled_date", "timezone", "cover_image_base64", "remove_cover"], "na": 1}],
  withdrawPostApproval: ["DELETE", "/uploadposts/approvals/{approval_id}", {"na": 1}],
  approvePostApproval: ["POST", "/uploadposts/approvals/{approval_id}/approve", {"b": ["version", "comment", "scheduled_date", "timezone", "publish_now"], "na": 1}],
  rejectPostApproval: ["POST", "/uploadposts/approvals/{approval_id}/reject", {"b": ["comment"], "na": 1}],
  listClientPostApprovals: ["GET", "/uploadposts/approvals/client", {"bearer": 1, "na": 1}],
  approveClientPostApproval: ["POST", "/uploadposts/approvals/client/{approval_id}/approve", {"b": ["version", "comment"], "bearer": 1, "na": 1}],
  rejectClientPostApproval: ["POST", "/uploadposts/approvals/client/{approval_id}/reject", {"b": ["comment"], "bearer": 1, "na": 1}],
  getTeamRoles: ["GET", "/uploadposts/teams/roles", {}],
  listTeamAudit: ["GET", "/uploadposts/teams/audit", {"q": ["actor", "action", "profile_username", "target_id", "since", "until", "limit", "cursor"]}],
  sendFeedback: ["POST", "/uploadposts/feedback", {"b": ["message", "category", "endpoint", "request_id", "agent"]}],
  updateGoogleBusinessAccount: ["PATCH", "/uploadposts/google-business/accounts", {"b": ["user", "account", "account_name", "validate_only", "confirm"], "na": 1}],
  createGoogleBusinessAdmin: ["POST", "/uploadposts/google-business/admins", {"b": ["user", "scope", "account", "location_id", "admin", "admin_account", "role", "confirm"], "na": 1}],
  updateGoogleBusinessAdmin: ["PATCH", "/uploadposts/google-business/admins", {"b": ["user", "admin_name", "role", "confirm"], "na": 1}],
  deleteGoogleBusinessAdmin: ["DELETE", "/uploadposts/google-business/admins", {"b": ["user", "admin_name", "confirm"], "na": 1}],
  acceptGoogleBusinessInvitation: ["POST", "/uploadposts/google-business/invitations/accept", {"b": ["user", "invitation", "confirm"], "na": 1}],
  declineGoogleBusinessInvitation: ["POST", "/uploadposts/google-business/invitations/decline", {"b": ["user", "invitation", "confirm"], "na": 1}],
  transferGoogleBusinessLocation: ["POST", "/uploadposts/google-business/locations/transfer", {"b": ["user", "location_id", "destination_account", "confirm"], "na": 1}],
  createGoogleBusinessLocation: ["POST", "/uploadposts/google-business/locations/create", {"b": ["user", "account", "location", "language_code", "title", "primary_category", "request_id", "dry_run", "confirm"], "na": 1}],
  deleteGoogleBusinessLocation: ["DELETE", "/uploadposts/google-business/locations/delete", {"b": ["user", "location_id", "confirm"], "na": 1}],
  getGoogleBusinessNotificationSettings: ["GET", "/uploadposts/google-business/notifications", {"q": ["user", "account"], "na": 1}],
  updateGoogleBusinessNotificationSettings: ["PUT", "/uploadposts/google-business/notifications", {"b": ["user", "account", "enabled", "types", "confirm", "force", "confirm_other_tool"], "na": 1}],
  startGoogleBusinessVerification: ["POST", "/uploadposts/google-business/verification/start", {"b": ["user", "location_id", "method", "phone_number", "email_address", "mailer_contact", "trusted_partner_token", "token", "language_code", "context", "confirm"], "na": 1}],
  completeGoogleBusinessVerification: ["POST", "/uploadposts/google-business/verification/complete", {"b": ["user", "location_id", "verification_name", "verification_id", "pin"], "na": 1}],
  generateGoogleBusinessVerificationToken: ["POST", "/uploadposts/google-business/verification/token", {"b": ["user", "location_id"], "na": 1}],
  connectChatgptAdsAccount: ["POST", "/uploadposts/ads/chatgpt/connect", {"b": ["api_key", "profile_username", "name", "default"]}],
  listChatgptAdsAccounts: ["GET", "/uploadposts/ads/chatgpt/accounts", {}],
  disconnectChatgptAdsAccount: ["DELETE", "/uploadposts/ads/chatgpt/accounts/{ad_account_id}", {"q": ["profile_username"]}],
  getChatgptAdsAccount: ["GET", "/uploadposts/ads/chatgpt/account", {"q": ["ad_account_id", "profile_username"]}],
  listChatgptAdsCampaigns: ["GET", "/uploadposts/ads/chatgpt/campaigns", {"q": ["limit", "after", "before", "order", "ad_account_id", "profile_username"]}],
  createChatgptAdsCampaign: ["POST", "/uploadposts/ads/chatgpt/campaigns", {"q": ["ad_account_id", "profile_username"], "b": ["name", "budget", "budget_micros", "status", "description", "start_time", "end_time", "bidding_type", "conversion_event_setting_ids", "mode", "product_feed_id", "locations", "custom_audience_ids", "excluded_custom_audience_ids", "targeting", "ad_account_id", "profile_username"]}],
  getChatgptAdsCampaign: ["GET", "/uploadposts/ads/chatgpt/campaigns/{campaign_id}", {"q": ["ad_account_id", "profile_username"]}],
  updateChatgptAdsCampaign: ["POST", "/uploadposts/ads/chatgpt/campaigns/{campaign_id}", {"q": ["ad_account_id", "profile_username"], "b": ["name", "budget", "budget_micros", "status", "description", "start_time", "end_time", "locations", "custom_audience_ids", "excluded_custom_audience_ids", "targeting", "ad_account_id", "profile_username"]}],
  activateChatgptAdsCampaign: ["POST", "/uploadposts/ads/chatgpt/campaigns/{campaign_id}/activate", {"q": ["ad_account_id", "profile_username"]}],
  pauseChatgptAdsCampaign: ["POST", "/uploadposts/ads/chatgpt/campaigns/{campaign_id}/pause", {"q": ["ad_account_id", "profile_username"]}],
  archiveChatgptAdsCampaign: ["POST", "/uploadposts/ads/chatgpt/campaigns/{campaign_id}/archive", {"q": ["ad_account_id", "profile_username"]}],
  getChatgptAdsCampaignInsights: ["GET", "/uploadposts/ads/chatgpt/campaigns/{campaign_id}/insights", {"q": ["since", "until", "time_granularity", "aggregation_level", "fields", "segments", "filters", "sort", "time_ranges", "limit", "after", "before", "ad_account_id", "profile_username"]}],
  listChatgptAdsAdGroups: ["GET", "/uploadposts/ads/chatgpt/adgroups", {"q": ["campaign_id", "limit", "after", "before", "order", "ad_account_id", "profile_username"]}],
  createChatgptAdsAdGroup: ["POST", "/uploadposts/ads/chatgpt/adgroups", {"q": ["ad_account_id", "profile_username"], "b": ["campaign_id", "name", "max_bid", "max_bid_micros", "billing_event_type", "bidding_config", "status", "description", "context_hints", "product_set", "ad_account_id", "profile_username"]}],
  getChatgptAdsAdGroup: ["GET", "/uploadposts/ads/chatgpt/adgroups/{ad_group_id}", {"q": ["ad_account_id", "profile_username"]}],
  updateChatgptAdsAdGroup: ["POST", "/uploadposts/ads/chatgpt/adgroups/{ad_group_id}", {"q": ["ad_account_id", "profile_username"], "b": ["name", "max_bid", "max_bid_micros", "billing_event_type", "bidding_config", "status", "description", "context_hints", "product_set", "ad_account_id", "profile_username"]}],
  activateChatgptAdsAdGroup: ["POST", "/uploadposts/ads/chatgpt/adgroups/{ad_group_id}/activate", {"q": ["ad_account_id", "profile_username"]}],
  pauseChatgptAdsAdGroup: ["POST", "/uploadposts/ads/chatgpt/adgroups/{ad_group_id}/pause", {"q": ["ad_account_id", "profile_username"]}],
  archiveChatgptAdsAdGroup: ["POST", "/uploadposts/ads/chatgpt/adgroups/{ad_group_id}/archive", {"q": ["ad_account_id", "profile_username"]}],
  getChatgptAdsAdGroupInsights: ["GET", "/uploadposts/ads/chatgpt/adgroups/{ad_group_id}/insights", {"q": ["since", "until", "time_granularity", "aggregation_level", "fields", "segments", "filters", "sort", "time_ranges", "limit", "after", "before", "ad_account_id", "profile_username"]}],
  listChatgptAdsAds: ["GET", "/uploadposts/ads/chatgpt/ads", {"q": ["ad_group_id", "limit", "after", "before", "order", "ad_account_id", "profile_username"]}],
  createChatgptAdsAd: ["POST", "/uploadposts/ads/chatgpt/ads", {"q": ["ad_account_id", "profile_username"], "b": ["ad_group_id", "name", "title", "body", "target_url", "file_id", "price", "type", "status", "creative", "ad_account_id", "profile_username"]}],
  getChatgptAdsAd: ["GET", "/uploadposts/ads/chatgpt/ads/{ad_id}", {"q": ["ad_account_id", "profile_username"]}],
  updateChatgptAdsAd: ["POST", "/uploadposts/ads/chatgpt/ads/{ad_id}", {"q": ["ad_account_id", "profile_username"], "b": ["name", "status", "creative", "ad_account_id", "profile_username"]}],
  activateChatgptAdsAd: ["POST", "/uploadposts/ads/chatgpt/ads/{ad_id}/activate", {"q": ["ad_account_id", "profile_username"]}],
  pauseChatgptAdsAd: ["POST", "/uploadposts/ads/chatgpt/ads/{ad_id}/pause", {"q": ["ad_account_id", "profile_username"]}],
  archiveChatgptAdsAd: ["POST", "/uploadposts/ads/chatgpt/ads/{ad_id}/archive", {"q": ["ad_account_id", "profile_username"]}],
  getChatgptAdsAdInsights: ["GET", "/uploadposts/ads/chatgpt/ads/{ad_id}/insights", {"q": ["since", "until", "time_granularity", "aggregation_level", "fields", "segments", "filters", "sort", "time_ranges", "limit", "after", "before", "ad_account_id", "profile_username"]}],
  previewChatgptAdsAd: ["POST", "/uploadposts/ads/chatgpt/ads/{ad_id}/preview", {"q": ["ad_account_id", "profile_username"]}],
  uploadChatgptAdsCreative: ["POST", "/uploadposts/ads/chatgpt/creatives", {"q": ["ad_account_id", "profile_username"], "b": ["image_url", "ad_account_id", "profile_username", "file"], "f": ["file"]}],
  getChatgptAdsAccountInsights: ["GET", "/uploadposts/ads/chatgpt/insights", {"q": ["since", "until", "time_granularity", "aggregation_level", "fields", "segments", "filters", "sort", "time_ranges", "limit", "after", "before", "ad_account_id", "profile_username"]}],
  promoteChatgptAds: ["POST", "/uploadposts/ads/chatgpt/promote", {"q": ["ad_account_id", "profile_username"], "b": ["title", "body", "target_url", "image_url", "file_id", "budget", "budget_micros", "max_bid", "max_bid_micros", "name", "status", "bidding_type", "billing_event_type", "start_time", "end_time", "description", "conversion_event_setting_ids", "locations", "custom_audience_ids", "excluded_custom_audience_ids", "targeting", "context_hints", "price", "ad_group_name", "ad_name", "ad_account_id", "profile_username"]}],
  getXMentions: ["GET", "/uploadposts/x/mentions", {"q": ["user", "limit", "cursor", "verified_only", "verified_type", "min_followers", "replies"]}],
  readX: ["GET", "/uploadposts/x/read/{kind}", {"q": ["user", "limit", "cursor", "query", "post_id", "list_id", "woeid", "ids", "media_keys", "start_time", "end_time", "since_id", "until_id", "sort_order", "granularity", "exclude"]}],
  manageXLists: ["POST", "/uploadposts/x/lists", {"b": ["user", "action", "list_id", "name", "description", "private", "user_id", "confirm"]}],
  readPinterestApi: ["GET", "/uploadposts/pinterest/api/{endpoint}", {"q": ["user", "refresh"]}],
  postPinterestApi: ["POST", "/uploadposts/pinterest/api/{endpoint}", {"q": ["user", "confirm"]}],
  patchPinterestApi: ["PATCH", "/uploadposts/pinterest/api/{endpoint}", {"q": ["user", "confirm"]}],
  deletePinterestApi: ["DELETE", "/uploadposts/pinterest/api/{endpoint}", {"q": ["user", "confirm"]}],
  startTiktokAdsConnection: ["POST", "/uploadposts/ads/tiktok/connect", {"b": ["profile_username", "redirect_url"]}],
  listTiktokAdsGrantAdvertisers: ["GET", "/uploadposts/ads/tiktok/grants/{grant_id}/advertisers", {}],
  listTiktokAdsAccounts: ["GET", "/uploadposts/ads/tiktok/accounts", {}],
  connectTiktokAdsAccount: ["POST", "/uploadposts/ads/tiktok/accounts", {"b": ["grant_id", "advertiser_id", "profile_username", "default"]}],
  disconnectTiktokAdsAccount: ["DELETE", "/uploadposts/ads/tiktok/accounts/{advertiser_id}", {"q": ["profile_username"]}],
  getTiktokAdsAccount: ["GET", "/uploadposts/ads/tiktok/account", {"q": ["advertiser_id", "profile_username"]}],
  updateTiktokAdsAccount: ["PATCH", "/uploadposts/ads/tiktok/account", {"q": ["advertiser_id", "profile_username"], "b": ["advertiser_name", "company", "contact_name", "contact_email", "contact_number", "promotion_link", "license_no", "license_image_id", "qualification_images", "address", "tax_map", "need_submit_certificate", "budget_update_type", "request_id", "advertiser_budgets", "bc_id", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  boostTiktokPost: ["POST", "/uploadposts/ads/tiktok/boost", {"b": ["advertiser_id", "profile_username", "post_auth_code", "post_id", "identity_id", "identity_type", "identity_authorized_bc_id", "goal", "budget", "schedule", "targeting", "landing_page_url", "call_to_action", "name", "status", "idempotency_key", "frequency", "frequency_schedule", "pause_all_levels"]}],
  listTiktokSparkPosts: ["GET", "/uploadposts/ads/tiktok/spark/posts", {"q": ["advertiser_id", "profile_username", "page", "page_size", "identity_id", "identity_type", "identity_authorized_bc_id", "item_type", "cursor", "count", "exclude_adsonly"]}],
  pauseTiktokCampaign: ["POST", "/uploadposts/ads/tiktok/campaigns/{campaign_id}/pause", {"b": ["advertiser_id", "profile_username"]}],
  resumeTiktokCampaign: ["POST", "/uploadposts/ads/tiktok/campaigns/{campaign_id}/resume", {"b": ["advertiser_id", "profile_username"]}],
  deleteTiktokCampaign: ["POST", "/uploadposts/ads/tiktok/campaigns/{campaign_id}/delete", {"b": ["advertiser_id", "profile_username", "confirm"]}],
  pauseTiktokAdgroup: ["POST", "/uploadposts/ads/tiktok/adgroups/{adgroup_id}/pause", {"b": ["advertiser_id", "profile_username"]}],
  resumeTiktokAdgroup: ["POST", "/uploadposts/ads/tiktok/adgroups/{adgroup_id}/resume", {"b": ["advertiser_id", "profile_username"]}],
  deleteTiktokAdgroup: ["POST", "/uploadposts/ads/tiktok/adgroups/{adgroup_id}/delete", {"b": ["advertiser_id", "profile_username", "confirm"]}],
  pauseTiktokAd: ["POST", "/uploadposts/ads/tiktok/ads/{ad_id}/pause", {"b": ["advertiser_id", "profile_username"]}],
  resumeTiktokAd: ["POST", "/uploadposts/ads/tiktok/ads/{ad_id}/resume", {"b": ["advertiser_id", "profile_username"]}],
  deleteTiktokAd: ["POST", "/uploadposts/ads/tiktok/ads/{ad_id}/delete", {"b": ["advertiser_id", "profile_username", "confirm"]}],
  listTiktokAdsLocations: ["GET", "/uploadposts/ads/tiktok/locations", {"q": ["advertiser_id", "profile_username", "goal"]}],
  listTiktokAdsInterests: ["GET", "/uploadposts/ads/tiktok/interests", {"q": ["advertiser_id", "profile_username", "language"]}],
  listTiktokCampaigns: ["GET", "/uploadposts/ads/tiktok/campaigns", {"q": ["advertiser_id", "profile_username", "ids", "page", "page_size"]}],
  createTiktokCampaign: ["POST", "/uploadposts/ads/tiktok/campaigns", {"b": ["advertiser_id", "profile_username", "name", "goal", "budget", "status", "idempotency_key"]}],
  listTiktokAdgroups: ["GET", "/uploadposts/ads/tiktok/adgroups", {"q": ["advertiser_id", "profile_username", "ids", "campaign_id", "page", "page_size"]}],
  createTiktokAdgroup: ["POST", "/uploadposts/ads/tiktok/adgroups", {"b": ["advertiser_id", "profile_username", "campaign_id", "name", "goal", "budget", "schedule", "targeting", "status", "idempotency_key", "frequency", "frequency_schedule"]}],
  listTiktokAds: ["GET", "/uploadposts/ads/tiktok/ads", {"q": ["advertiser_id", "profile_username", "ids", "campaign_id", "adgroup_id", "page", "page_size"]}],
  createTiktokAd: ["POST", "/uploadposts/ads/tiktok/ads", {"b": ["advertiser_id", "profile_username", "adgroup_id", "name", "post_auth_code", "post_id", "identity_type", "identity_id", "identity_authorized_bc_id", "video_id", "image_id", "ad_text", "goal", "landing_page_url", "call_to_action", "status", "idempotency_key"]}],
  getTiktokAdsInsights: ["GET", "/uploadposts/ads/tiktok/insights", {"q": ["advertiser_id", "profile_username", "level", "ids", "start_date", "end_date", "breakdown"]}],
  getTiktokCampaignInsights: ["GET", "/uploadposts/ads/tiktok/campaigns/{campaign_id}/insights", {"q": ["advertiser_id", "profile_username", "start_date", "end_date", "breakdown"]}],
  getTiktokAdgroupInsights: ["GET", "/uploadposts/ads/tiktok/adgroups/{adgroup_id}/insights", {"q": ["advertiser_id", "profile_username", "start_date", "end_date", "breakdown"]}],
  getTiktokAdInsights: ["GET", "/uploadposts/ads/tiktok/ads/{ad_id}/insights", {"q": ["advertiser_id", "profile_username", "start_date", "end_date", "breakdown"]}],
  listTiktokAdsVideos: ["GET", "/uploadposts/ads/tiktok/creatives/videos", {"q": ["video_ids", "filtering", "sort_field", "page", "page_size", "advertiser_id", "profile_username"]}],
  uploadTiktokVideoCreative: ["POST", "/uploadposts/ads/tiktok/creatives/videos", {"b": ["advertiser_id", "profile_username", "video_url", "file_name", "file_id", "video_file"], "f": ["video_file"]}],
  listTiktokAdsImages: ["GET", "/uploadposts/ads/tiktok/creatives/images", {"q": ["image_ids", "filtering", "page", "page_size", "advertiser_id", "profile_username"]}],
  uploadTiktokImageCreative: ["POST", "/uploadposts/ads/tiktok/creatives/images", {"b": ["advertiser_id", "profile_username", "image_url", "file_name", "file_id", "image_file"], "f": ["image_file"]}],
  listTiktokAdsIdentities: ["GET", "/uploadposts/ads/tiktok/identities", {"q": ["advertiser_id", "profile_username", "identity_type", "identity_authorized_bc_id", "page", "page_size"]}],
  createTiktokAdsIdentity: ["POST", "/uploadposts/ads/tiktok/identities", {"q": ["advertiser_id", "profile_username"], "b": ["display_name", "image_uri", "advertiser_id", "profile_username", "idempotency_key"]}],
  listTiktokAdsPixels: ["GET", "/uploadposts/ads/tiktok/pixels", {"q": ["advertiser_id", "profile_username", "pixel_id", "page", "page_size"]}],
  createTiktokAdsPixel: ["POST", "/uploadposts/ads/tiktok/pixels", {"b": ["advertiser_id", "profile_username", "name", "idempotency_key"]}],
  listTiktokAdsAudiences: ["GET", "/uploadposts/ads/tiktok/audiences", {"q": ["advertiser_id", "profile_username", "page", "page_size"]}],
  createTiktokCustomerFileAudience: ["POST", "/uploadposts/ads/tiktok/audiences/customer-file", {"b": ["advertiser_id", "profile_username", "name", "identifier_type", "identifiers", "retention_in_days"]}],
  createTiktokLookalikeAudience: ["POST", "/uploadposts/ads/tiktok/audiences/lookalike", {"b": ["advertiser_id", "profile_username", "name", "source_audience_id", "countries", "audience_size", "include_source", "mobile_os", "placements"]}],
  updateTiktokCampaign: ["PATCH", "/uploadposts/ads/tiktok/campaigns/{campaign_id}", {"b": ["name", "budget", "advertiser_id", "profile_username"]}],
  updateTiktokAdGroup: ["PATCH", "/uploadposts/ads/tiktok/adgroups/{adgroup_id}", {"b": ["name", "budget", "advertiser_id", "profile_username"]}],
  updateTiktokAd: ["PATCH", "/uploadposts/ads/tiktok/ads/{ad_id}", {"b": ["name", "ad_text", "adgroup_id", "advertiser_id", "profile_username"]}],
  deleteTiktokAudience: ["POST", "/uploadposts/ads/tiktok/audiences/{audience_id}/delete", {"b": ["advertiser_id", "profile_username", "confirm"]}],
  estimateTiktokAdsAudienceSize: ["POST", "/uploadposts/ads/tiktok/adgroups/audience-estimate", {"q": ["advertiser_id", "profile_username"], "b": ["placement_type", "placements", "app_id", "pixel_id", "ios14_targeting", "objective_type", "optimization_goal", "promotion_type", "product_source", "catalog_id", "product_set_id", "catalog_authorized_bc_id", "shopping_ads_retargeting_type", "shopping_ads_retargeting_actions_days", "included_custom_actions", "excluded_custom_actions", "audience_ids", "excluded_audience_ids", "audience_rule", "audience_type", "location_ids", "zipcode_ids", "isp_ids", "gender", "age_groups", "languages", "interest_category_ids", "interest_keyword_ids", "purchase_intention_keyword_ids", "actions", "operating_systems", "min_ios_version", "min_android_version", "device_model_ids", "network_types", "household_income", "spending_power", "device_price_ranges", "carrier_ids", "included_pangle_audience_package_ids", "excluded_pangle_audience_package_ids", "blocked_pangle_app_ids", "targeting_expansion", "auto_targeting_enabled", "contextual_tag_ids", "advertiser_id", "profile_username"]}],
  updateTiktokAdsAdgroupBudgets: ["POST", "/uploadposts/ads/tiktok/adgroups/budgets", {"q": ["advertiser_id", "profile_username"], "b": ["budget", "scheduled_budget", "advertiser_id", "profile_username", "idempotency_key"]}],
  getTiktokAdsAdgroupQuota: ["GET", "/uploadposts/ads/tiktok/adgroups/quota", {"q": ["advertiser_id", "profile_username"]}],
  listTiktokAdsApps: ["GET", "/uploadposts/ads/tiktok/apps", {"q": ["app_platform_ids", "advertiser_id", "profile_username"]}],
  createTiktokAdsApp: ["POST", "/uploadposts/ads/tiktok/apps", {"b": ["advertiser_id", "profile_username", "download_url", "partner", "tracking_url", "idempotency_key"]}],
  getTiktokAdsApp: ["GET", "/uploadposts/ads/tiktok/apps/{app_id}", {"q": ["advertiser_id", "profile_username"]}],
  updateTiktokAdsApp: ["PATCH", "/uploadposts/ads/tiktok/apps/{app_id}", {"b": ["advertiser_id", "profile_username", "download_url", "platform", "partner", "tracking_url", "enable_retargeting", "idempotency_key"]}],
  listTiktokAdsAppOptimizationEvents: ["GET", "/uploadposts/ads/tiktok/apps/{app_id}/optimization-events", {"q": ["retargeting", "placement_type", "placement", "optimization_goal", "objective", "app_promotion_type", "available_only", "is_skan", "advertiser_id", "profile_username"]}],
  getTiktokAdsAttributionSources: ["GET", "/uploadposts/ads/tiktok/attribution/sources", {"q": ["app_id", "optimization_event", "campaign_type", "advertiser_id", "profile_username"]}],
  getTiktokAdsAttributionWindows: ["GET", "/uploadposts/ads/tiktok/attribution/windows", {"q": ["objective_type", "app_promotion_type", "campaign_type", "promotion_type", "promotion_target_type", "optimization_goal", "optimization_event", "app_id", "self_attribution_enabled", "advertiser_id", "profile_username"]}],
  listTiktokAdsCampaignLabels: ["GET", "/uploadposts/ads/tiktok/campaign-labels", {"q": ["advertiser_id", "profile_username", "campaign_label_ids", "campaign_label_names", "campaign_label_types", "page", "page_size"]}],
  getTiktokAdsCampaignCopyTask: ["GET", "/uploadposts/ads/tiktok/campaigns/copy-tasks/{task_id}", {"q": ["advertiser_id", "profile_username"]}],
  getTiktokAdsCampaignQuota: ["GET", "/uploadposts/ads/tiktok/campaigns/quota", {"q": ["advertiser_id", "profile_username", "app_id", "campaign_id", "adgroup_id", "has_advertiser_quota"]}],
  copyTiktokAdsCampaign: ["POST", "/uploadposts/ads/tiktok/campaigns/{campaign_id}/copy", {"q": ["advertiser_id", "profile_username"], "b": ["request_id", "operation_status", "virtual_objective_type", "sales_destination", "campaign_name", "is_advanced_dedicated_campaign", "budget", "rta_id", "po_number", "schedule_type", "schedule_start_time", "schedule_end_time", "deep_copy_mode", "adgroup_list", "advertiser_id", "profile_username", "idempotency_key"]}],
  createTiktokAdsChangeLogTask: ["POST", "/uploadposts/ads/tiktok/change-log/tasks", {"q": ["advertiser_id", "profile_username"], "b": ["start_time", "end_time", "timezone", "module", "object_ids", "object_type", "operation_types", "order_fields", "advertiser_id", "profile_username", "idempotency_key"]}],
  getTiktokAdsChangeLogTask: ["GET", "/uploadposts/ads/tiktok/change-log/tasks/{task_id}", {"q": ["advertiser_id", "profile_username"]}],
  downloadTiktokAdsChangeLogTask: ["GET", "/uploadposts/ads/tiktok/change-log/tasks/{task_id}/download", {"q": ["advertiser_id", "profile_username", "format"], "raw": "mixed"}],
  listTiktokAdsCrmEventSets: ["GET", "/uploadposts/ads/tiktok/crm-event-sets", {"q": ["name", "event_set_ids", "advertiser_id", "profile_username"]}],
  createTiktokAdsCrmEventSet: ["POST", "/uploadposts/ads/tiktok/crm-event-sets", {"b": ["advertiser_id", "profile_username", "name", "idempotency_key"]}],
  listTiktokAdsCustomConversions: ["GET", "/uploadposts/ads/tiktok/custom-conversions", {"q": ["event_source_type", "event_source_id", "search_keyword", "sort_field", "sort_type", "page", "page_size", "advertiser_id", "profile_username"]}],
  createTiktokAdsCustomConversion: ["POST", "/uploadposts/ads/tiktok/custom-conversions", {"b": ["advertiser_id", "profile_username", "name", "description", "event_source_type", "event_source_id", "optimization_event", "custom_event_type", "rules", "idempotency_key"]}],
  getTiktokAdsCustomConversion: ["GET", "/uploadposts/ads/tiktok/custom-conversions/{custom_conversion_id}", {"q": ["event_source_type", "event_source_id", "advertiser_id", "profile_username"]}],
  updateTiktokAdsCustomConversion: ["PATCH", "/uploadposts/ads/tiktok/custom-conversions/{custom_conversion_id}", {"b": ["advertiser_id", "profile_username", "name", "description", "idempotency_key"]}],
  deleteTiktokAdsCustomConversion: ["POST", "/uploadposts/ads/tiktok/custom-conversions/{custom_conversion_id}/delete", {"b": ["advertiser_id", "profile_username", "confirm"]}],
  getTiktokAdsDiagnoses: ["GET", "/uploadposts/ads/tiktok/diagnoses", {"q": ["advertiser_id", "profile_username", "filtering"], "qj": ["filtering"]}],
  getTiktokAdsSearchHealth: ["GET", "/uploadposts/ads/tiktok/diagnoses/search-health", {"q": ["advertiser_id", "profile_username", "adgroup_id", "ad_ids"], "qj": ["ad_ids"]}],
  reportTiktokAdsEvents: ["POST", "/uploadposts/ads/tiktok/events", {"b": ["advertiser_id", "profile_username", "event_source", "event_source_id", "test_event_code", "data"]}],
  getTiktokAdsMusicAuthorization: ["GET", "/uploadposts/ads/tiktok/identities/music-authorization", {"q": ["advertiser_id", "profile_username", "item_id", "identity_id", "identity_type", "identity_authorized_bc_id", "locations", "start_time", "end_time"]}],
  getTiktokAdsIdentity: ["GET", "/uploadposts/ads/tiktok/identities/{identity_id}", {"q": ["advertiser_id", "profile_username", "identity_type", "identity_authorized_bc_id"]}],
  deleteTiktokAdsIdentity: ["POST", "/uploadposts/ads/tiktok/identities/{identity_id}/delete", {"q": ["advertiser_id", "profile_username"], "b": ["identity_type", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  listTiktokAdsIdentityLives: ["GET", "/uploadposts/ads/tiktok/identities/{identity_id}/lives", {"q": ["advertiser_id", "profile_username", "identity_type", "identity_authorized_bc_id", "cursor"]}],
  listTiktokAdsMessageEventSets: ["GET", "/uploadposts/ads/tiktok/message-event-sets", {"q": ["messaging_app_type", "messaging_app_account_id", "message_event_name", "message_event_set_ids", "advertiser_id", "profile_username"]}],
  listTiktokAdsMmmRequests: ["GET", "/uploadposts/ads/tiktok/mmm/requests", {"q": ["advertiser_id", "profile_username", "from_date", "end_date"]}],
  createTiktokAdsMmmRequest: ["POST", "/uploadposts/ads/tiktok/mmm/requests", {"q": ["advertiser_id", "profile_username"], "b": ["request_info", "email", "advertiser_ids", "advertiser_id", "profile_username", "idempotency_key"]}],
  getTiktokAdsMmmRequest: ["GET", "/uploadposts/ads/tiktok/mmm/requests/{mmm_request_id}", {"q": ["advertiser_id", "profile_username"]}],
  downloadTiktokAdsMmmRequest: ["GET", "/uploadposts/ads/tiktok/mmm/requests/{mmm_request_id}/download", {"q": ["advertiser_id", "profile_username", "stream"], "raw": "mixed"}],
  listTiktokAdsNegativeKeywords: ["GET", "/uploadposts/ads/tiktok/negative-keywords", {"q": ["advertiser_id", "profile_username", "object_type", "object_id", "page", "page_size"]}],
  addTiktokAdsNegativeKeywords: ["POST", "/uploadposts/ads/tiktok/negative-keywords", {"q": ["advertiser_id", "profile_username"], "b": ["object_type", "object_ids", "replace", "keywords", "advertiser_id", "profile_username", "idempotency_key"]}],
  updateTiktokAdsNegativeKeyword: ["PATCH", "/uploadposts/ads/tiktok/negative-keywords", {"q": ["advertiser_id", "profile_username"], "b": ["object_type", "object_id", "old_keyword_id", "keyword", "advertiser_id", "profile_username", "idempotency_key"]}],
  deleteTiktokAdsNegativeKeywords: ["POST", "/uploadposts/ads/tiktok/negative-keywords/delete", {"q": ["advertiser_id", "profile_username"], "b": ["object_type", "object_id", "keyword_ids", "keyword_info_to_delete", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  downloadTiktokAdsNegativeKeywords: ["GET", "/uploadposts/ads/tiktok/negative-keywords/download", {"q": ["advertiser_id", "profile_username", "object_type", "object_id"], "raw": "binary"}],
  listTiktokAdsOfflineEventSets: ["GET", "/uploadposts/ads/tiktok/offline-event-sets", {"q": ["event_set_ids", "name", "advertiser_id", "profile_username"]}],
  createTiktokAdsOfflineEventSet: ["POST", "/uploadposts/ads/tiktok/offline-event-sets", {"b": ["advertiser_id", "profile_username", "name", "description", "auto_tracking", "idempotency_key"]}],
  updateTiktokAdsOfflineEventSet: ["PATCH", "/uploadposts/ads/tiktok/offline-event-sets/{event_set_id}", {"b": ["advertiser_id", "profile_username", "name", "auto_tracking", "idempotency_key"]}],
  deleteTiktokAdsOfflineEventSet: ["POST", "/uploadposts/ads/tiktok/offline-event-sets/{event_set_id}/delete", {"b": ["advertiser_id", "profile_username", "confirm"]}],
  listTiktokAdsInstantPageEvents: ["GET", "/uploadposts/ads/tiktok/pixels/instant-page-events", {"q": ["objective_type", "optimization_goal", "is_retargeting", "advertiser_id", "profile_username"]}],
  updateTiktokAdsPixel: ["PATCH", "/uploadposts/ads/tiktok/pixels/{pixel_id}", {"b": ["advertiser_id", "profile_username", "pixel_name", "advanced_matching_fields", "automatic_advanced_matching_fields", "enable_first_party_cookies", "enable_expanded_data_sharing", "idempotency_key"]}],
  createTiktokAdsPixelEvents: ["POST", "/uploadposts/ads/tiktok/pixels/{pixel_id}/events", {"b": ["advertiser_id", "profile_username", "pixel_events", "idempotency_key"]}],
  updateTiktokAdsPixelEvent: ["PATCH", "/uploadposts/ads/tiktok/pixels/{pixel_id}/events", {"b": ["advertiser_id", "profile_username", "currency_value", "currency", "event_id", "event_name", "idempotency_key"]}],
  deleteTiktokAdsPixelEvent: ["POST", "/uploadposts/ads/tiktok/pixels/{pixel_id}/events/delete", {"b": ["advertiser_id", "profile_username", "event_id", "confirm"]}],
  getTiktokAdsPixelStats: ["GET", "/uploadposts/ads/tiktok/pixels/{pixel_id}/stats", {"q": ["date_range", "advertiser_id", "profile_username"]}],
  createTiktokAdsReachFrequencyAdgroup: ["POST", "/uploadposts/ads/tiktok/reach-frequency/adgroups", {"q": ["advertiser_id", "profile_username"], "b": ["request_id", "campaign_id", "share_disabled", "adgroup_name", "promotion_type", "optimization_event", "app_id", "comment_disabled", "audience_ids", "excluded_audience_ids", "age_groups", "gender", "languages", "location_ids", "is_hfss", "operating_systems", "network_types", "device_model_ids", "device_price_ranges", "carrier_ids", "interest_category_ids", "rf_purchased_type", "budget", "purchased_impression", "purchased_reach", "schedule_start_time", "schedule_end_time", "frequency", "frequency_schedule", "optimization_goal", "cpv_video_duration", "brand_safety_type", "brand_safety_partner", "category_exclusion_ids", "video_download_disabled", "feed_type", "delivery_mode", "schedule_infos", "contextual_tag_ids", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  getTiktokAdsReachFrequencyEstimates: ["GET", "/uploadposts/ads/tiktok/reach-frequency/adgroups/estimates", {"q": ["advertiser_id", "profile_username", "adgroup_ids"]}],
  updateTiktokAdsReachFrequencyAdgroup: ["PATCH", "/uploadposts/ads/tiktok/reach-frequency/adgroups/{adgroup_id}", {"q": ["advertiser_id", "profile_username"], "b": ["share_disabled", "adgroup_name", "comment_disabled", "audience_ids", "excluded_audience_ids", "age_groups", "gender", "languages", "location_ids", "is_hfss", "operating_systems", "network_types", "device_model_ids", "device_price_ranges", "carrier_ids", "interest_category_ids", "rf_purchased_type", "budget", "purchased_impression", "purchased_reach", "schedule_start_time", "schedule_end_time", "frequency", "frequency_schedule", "feed_type", "delivery_mode", "schedule_infos", "contextual_tag_ids", "brand_safety_type", "category_exclusion_ids", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  getTiktokAdsReachFrequencyContract: ["GET", "/uploadposts/ads/tiktok/reach-frequency/contracts", {"q": ["advertiser_id", "profile_username", "included_date", "rf_campaign_type"]}],
  estimateTiktokAdsReachFrequency: ["GET", "/uploadposts/ads/tiktok/reach-frequency/estimate", {"q": ["advertiser_id", "profile_username", "audience_info", "schedule_start_time", "schedule_end_time", "frequency", "frequency_schedule", "objective_type", "cpv_video_duration", "feed_type", "rf_purchased_type", "budget", "purchased_impression", "purchased_reach", "rf_campaign_type"]}],
  cancelTiktokAdsReachFrequencyOrders: ["POST", "/uploadposts/ads/tiktok/reach-frequency/orders/cancel", {"q": ["advertiser_id", "profile_username"], "b": ["adgroup_ids", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  getTiktokAdsReachFrequencyTimezones: ["GET", "/uploadposts/ads/tiktok/reach-frequency/timezones", {"q": ["advertiser_id", "profile_username", "region_codes"]}],
  getTiktokAdsAdBenchmarks: ["GET", "/uploadposts/ads/tiktok/reports/ad-benchmarks", {"q": ["advertiser_id", "profile_username", "compare_time_window", "dimensions", "metrics_fields", "filtering", "sort_field", "sort_type", "page", "page_size"], "qj": ["dimensions", "metrics_fields", "filtering"]}],
  getTiktokAdsBidProtection: ["GET", "/uploadposts/ads/tiktok/reports/bid-protection", {"q": ["advertiser_id", "profile_username", "data_level", "query_ids"], "qj": ["query_ids"]}],
  getTiktokAdsBidProtectionHistory: ["GET", "/uploadposts/ads/tiktok/reports/bid-protection/history", {"q": ["advertiser_id", "profile_username", "data_level", "query_ids", "start_date", "end_date"], "qj": ["query_ids"]}],
  getTiktokAdsCreativeReport: ["GET", "/uploadposts/ads/tiktok/reports/creative", {"q": ["advertiser_id", "profile_username", "material_type", "lifetime", "start_date", "end_date", "info_fields", "metrics_fields", "filtering", "sort_field", "sort_type", "page", "page_size"], "qj": ["info_fields", "metrics_fields", "filtering"]}],
  getTiktokAdsCreativeFatigue: ["GET", "/uploadposts/ads/tiktok/reports/creative-fatigue", {"q": ["advertiser_id", "profile_username", "ad_id", "adgroup_id", "ad_material_ids", "filtering", "page", "page_size"], "qj": ["ad_material_ids", "filtering"]}],
  getTiktokAdsGmvMaxReport: ["GET", "/uploadposts/ads/tiktok/reports/gmv-max", {"q": ["advertiser_id", "profile_username", "store_ids", "start_date", "end_date", "metrics", "enable_total_metrics", "dimensions", "filtering", "sort_field", "sort_type", "page", "page_size"], "qj": ["store_ids", "metrics", "dimensions", "filtering"]}],
  getTiktokAdsSmartPlusReport: ["GET", "/uploadposts/ads/tiktok/reports/smart-plus", {"q": ["advertiser_id", "profile_username", "dimensions", "metrics", "filtering", "query_lifetime", "start_date", "end_date", "sort_field", "sort_type", "page", "page_size"], "qj": ["dimensions", "metrics", "filtering"]}],
  getTiktokAdsSmartPlusBreakdown: ["GET", "/uploadposts/ads/tiktok/reports/smart-plus/breakdown", {"q": ["advertiser_id", "profile_username", "dimensions", "metrics", "filtering", "start_date", "end_date", "sort_field", "sort_type", "page", "page_size"], "qj": ["dimensions", "metrics", "filtering"]}],
  createTiktokAdsReportTask: ["POST", "/uploadposts/ads/tiktok/reports/tasks", {"q": ["advertiser_id", "profile_username"], "b": ["advertiser_ids", "service_type", "report_type", "data_level", "dimensions", "metrics", "start_date", "end_date", "query_lifetime", "order_field", "order_type", "enable_report_title_translation", "output_format", "file_name", "filtering", "advertiser_id", "profile_username", "idempotency_key"]}],
  getTiktokAdsReportTask: ["GET", "/uploadposts/ads/tiktok/reports/tasks/{task_id}", {"q": ["advertiser_id", "profile_username"]}],
  cancelTiktokAdsReportTask: ["POST", "/uploadposts/ads/tiktok/reports/tasks/{task_id}/cancel", {"q": ["advertiser_id", "profile_username"], "b": ["advertiser_id", "profile_username", "idempotency_key"]}],
  downloadTiktokAdsReportTask: ["GET", "/uploadposts/ads/tiktok/reports/tasks/{task_id}/download", {"q": ["advertiser_id", "profile_username", "stream"], "raw": "mixed"}],
  getTiktokAdsVideoPerformance: ["GET", "/uploadposts/ads/tiktok/reports/video-performance", {"q": ["advertiser_id", "profile_username", "report_type", "metrics_fields", "filtering", "sort_field", "sort_type", "page", "page_size"], "qj": ["metrics_fields", "filtering"]}],
  getTiktokAdsReviews: ["GET", "/uploadposts/ads/tiktok/reviews", {"q": ["advertiser_id", "profile_username", "level", "adgroup_ids", "lang", "ad_ids", "smart_plus_ad_ids", "extra_info_setting", "ad_material_ids"], "qj": ["adgroup_ids", "ad_ids", "smart_plus_ad_ids", "extra_info_setting", "ad_material_ids"]}],
  appealTiktokAdsReview: ["POST", "/uploadposts/ads/tiktok/reviews/appeal", {"q": ["advertiser_id", "profile_username"], "b": ["adgroup_id", "ad_id", "appeal_reason", "attachment_list", "smart_plus_ad_id", "level", "advertiser_id", "profile_username", "idempotency_key"]}],
  getTiktokAdsSearchKeywordIdeas: ["GET", "/uploadposts/ads/tiktok/search-keywords/ideas", {"q": ["advertiser_id", "profile_username", "keywords", "order_field", "order_type", "brand_type", "country_codes"]}],
  recommendTiktokAdsSearchKeywords: ["GET", "/uploadposts/ads/tiktok/search-keywords/recommendations", {"q": ["advertiser_id", "profile_username", "search_queries", "ad_ids", "landing_page_urls", "regions", "order_field", "order_type", "total_size", "page", "page_size"]}],
  listTiktokAdsSeries: ["GET", "/uploadposts/ads/tiktok/series", {"q": ["advertiser_id", "profile_username", "identity_id", "identity_type", "identity_authorized_bc_id", "cursor", "count"]}],
  listTiktokAdsSmartCreative: ["GET", "/uploadposts/ads/tiktok/smart-creative", {"q": ["adgroup_ids", "exclude_field_types_in_response", "advertiser_id", "profile_username"]}],
  createTiktokAdsSmartCreative: ["POST", "/uploadposts/ads/tiktok/smart-creative", {"b": ["advertiser_id", "profile_username", "adgroup_id", "media_info_list", "title_list", "call_to_action_list", "deeplink_list", "display_name_list", "page_list", "card_list", "landing_page_urls", "common_material", "idempotency_key"]}],
  updateTiktokAdsSmartCreative: ["PATCH", "/uploadposts/ads/tiktok/smart-creative", {"b": ["advertiser_id", "profile_username", "adgroup_id", "patch_update", "media_info_list", "title_list", "call_to_action_list", "deeplink_list", "display_name_list", "avatar_icon_list", "page_list", "card_list", "common_material", "idempotency_key"]}],
  updateTiktokAdsSmartCreativeMaterialStatus: ["POST", "/uploadposts/ads/tiktok/smart-creative/materials/status", {"b": ["advertiser_id", "profile_username", "ad_group_id", "material_ids", "material_status", "idempotency_key"]}],
  listTiktokAdsSmartPlusAdgroups: ["GET", "/uploadposts/ads/tiktok/smart-plus/adgroups", {"q": ["fields", "include_effective_status", "filtering", "page", "page_size", "advertiser_id", "profile_username"]}],
  createTiktokAdsSmartPlusAdgroup: ["POST", "/uploadposts/ads/tiktok/smart-plus/adgroups", {"b": ["advertiser_id", "profile_username", "request_id", "campaign_id", "operation_status", "adgroup_name", "catalog_id", "catalog_authorized_bc_id", "product_source", "promotion_type", "promotion_target_type", "optimization_goal", "optimization_locations", "app_id", "gaming_ad_compliance_agreement", "pixel_id", "app_config", "minis_id", "optimization_event", "custom_conversion_id", "deep_funnel_optimization_status", "deep_funnel_event_source", "deep_funnel_event_source_id", "deep_funnel_optimization_event", "app_attribution_source", "app_data_source", "identity_id", "identity_type", "identity_authorized_bc_id", "native_series_id", "drama_selling_setting", "messaging_app_type", "zalo_id_type", "messaging_app_account_id", "message_event_set_id", "phone_info", "bid_type", "bid_price", "conversion_bid_price", "deep_bid_type", "roas_bid", "value_rule_set_id", "vbo_window", "click_attribution_window", "engaged_view_attribution_window", "view_attribution_window", "attribution_event_count", "billing_event", "automated_keywords_enabled", "search_keywords", "targeting_optimization_mode", "suggestion_audience_enabled", "targeting_spec", "budget_mode", "budget_auto_adjust_strategy", "budget", "scale_budget_setting", "min_budget", "schedule_type", "schedule_start_time", "schedule_end_time", "movie_premiere_date", "dayparting", "is_hfss", "is_lhf_compliance", "placement_type", "placements", "tiktok_subplacements", "organic_comment_disabled", "comment_disabled", "share_disabled", "video_download_disabled", "compensation_activity", "smb_compensation_conversion", "idempotency_key"]}],
  updateTiktokAdsSmartPlusAdgroupBudgets: ["POST", "/uploadposts/ads/tiktok/smart-plus/adgroups/budgets", {"b": ["advertiser_id", "profile_username", "budget", "scheduled_budget", "idempotency_key"]}],
  updateTiktokAdsSmartPlusAdgroup: ["PATCH", "/uploadposts/ads/tiktok/smart-plus/adgroups/{adgroup_id}", {"b": ["advertiser_id", "profile_username", "adgroup_name", "bid_price", "conversion_bid_price", "roas_bid", "value_rule_set_id", "automated_keywords_enabled", "search_keywords", "organic_comment_disabled", "comment_disabled", "share_disabled", "schedule_type", "schedule_start_time", "schedule_end_time", "dayparting", "is_hfss", "is_lhf_compliance", "targeting_optimization_mode", "suggestion_audience_enabled", "targeting_spec", "budget_auto_adjust_strategy", "budget_mode", "budget", "scale_budget_setting", "idempotency_key"]}],
  deleteTiktokAdsSmartPlusAdgroup: ["POST", "/uploadposts/ads/tiktok/smart-plus/adgroups/{adgroup_id}/delete", {"b": ["advertiser_id", "profile_username", "confirm"]}],
  pauseTiktokAdsSmartPlusAdgroup: ["POST", "/uploadposts/ads/tiktok/smart-plus/adgroups/{adgroup_id}/pause", {"b": ["advertiser_id", "profile_username"]}],
  resumeTiktokAdsSmartPlusAdgroup: ["POST", "/uploadposts/ads/tiktok/smart-plus/adgroups/{adgroup_id}/resume", {"b": ["advertiser_id", "profile_username"]}],
  listTiktokAdsSmartPlusAds: ["GET", "/uploadposts/ads/tiktok/smart-plus/ads", {"q": ["fields", "include_effective_status", "filtering", "page", "page_size", "advertiser_id", "profile_username"]}],
  createTiktokAdsSmartPlusAd: ["POST", "/uploadposts/ads/tiktok/smart-plus/ads", {"b": ["advertiser_id", "profile_username", "adgroup_id", "ad_name", "operation_status", "creative_list", "playable_list", "ad_text_list", "auto_message_list", "call_to_action_list", "interactive_add_on_list", "end_card_list", "page_list", "landing_page_url_list", "custom_product_page_list", "deeplink_list", "multi_dest_list", "disclaimer", "ad_configuration", "idempotency_key"]}],
  previewTiktokAdsSmartPlusAd: ["POST", "/uploadposts/ads/tiktok/smart-plus/ads/preview", {"b": ["advertiser_id", "profile_username", "preview_type", "catalog_enabled", "catalog_id", "catalog_authorized_bc_id", "creative_list", "ad_text_list", "call_to_action_list", "interactive_add_on_list", "disclaimer", "ad_configuration", "smart_plus_ad_id"]}],
  updateTiktokAdsSmartPlusAd: ["PATCH", "/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}", {"b": ["advertiser_id", "profile_username", "ad_name", "creative_list", "playable_list", "ad_text_list", "call_to_action_list", "interactive_add_on_list", "end_card_list", "page_list", "landing_page_url_list", "custom_product_page_list", "deeplink_list", "multi_dest_list", "disclaimer", "ad_configuration", "idempotency_key"]}],
  listTiktokAdsSmartPlusAdCreatives: ["GET", "/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}/creatives", {"q": ["cursor", "count", "advertiser_id", "profile_username"]}],
  updateTiktokAdsSmartPlusAdCreativesStatus: ["POST", "/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}/creatives/status", {"b": ["advertiser_id", "profile_username", "ad_material_ids", "operation_status", "idempotency_key"]}],
  deleteTiktokAdsSmartPlusAd: ["POST", "/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}/delete", {"b": ["advertiser_id", "profile_username", "confirm"]}],
  pauseTiktokAdsSmartPlusAd: ["POST", "/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}/pause", {"b": ["advertiser_id", "profile_username"]}],
  resumeTiktokAdsSmartPlusAd: ["POST", "/uploadposts/ads/tiktok/smart-plus/ads/{ad_id}/resume", {"b": ["advertiser_id", "profile_username"]}],
  listTiktokAdsSmartPlusCampaigns: ["GET", "/uploadposts/ads/tiktok/smart-plus/campaigns", {"q": ["fields", "page", "page_size", "include_effective_status", "filtering", "advertiser_id", "profile_username"]}],
  createTiktokAdsSmartPlusCampaign: ["POST", "/uploadposts/ads/tiktok/smart-plus/campaigns", {"b": ["advertiser_id", "profile_username", "request_id", "operation_status", "objective_type", "app_promotion_type", "sales_destination", "is_search_campaign", "catalog_enabled", "catalog_type", "customer_lifecycle_strategy", "excluded_audience_ids", "campaign_type", "is_promotional_campaign", "app_id", "gaming_ad_compliance_agreement", "campaign_app_profile_page_state", "disable_skan_campaign", "campaign_name", "special_industries", "budget_optimize_on", "budget_mode", "budget_auto_adjust_strategy", "budget", "scale_budget_setting", "postback_window_mode", "po_number", "rta_id", "rta_bid_enabled", "rta_product_selection_enabled", "idempotency_key"]}],
  updateTiktokAdsSmartPlusCampaign: ["PATCH", "/uploadposts/ads/tiktok/smart-plus/campaigns/{campaign_id}", {"b": ["advertiser_id", "profile_username", "campaign_name", "is_promotional_campaign", "budget_auto_adjust_strategy", "budget_mode", "budget", "scale_budget_setting", "excluded_audience_ids", "po_number", "idempotency_key"]}],
  copyTiktokAdsSmartPlusCampaign: ["POST", "/uploadposts/ads/tiktok/smart-plus/campaigns/{campaign_id}/copy", {"b": ["advertiser_id", "profile_username", "request_id", "operation_status", "campaign_name", "budget", "schedule_type", "schedule_start_time", "schedule_end_time", "dayparting", "deep_copy_mode", "adgroup_list", "idempotency_key"]}],
  deleteTiktokAdsSmartPlusCampaign: ["POST", "/uploadposts/ads/tiktok/smart-plus/campaigns/{campaign_id}/delete", {"b": ["advertiser_id", "profile_username", "confirm"]}],
  pauseTiktokAdsSmartPlusCampaign: ["POST", "/uploadposts/ads/tiktok/smart-plus/campaigns/{campaign_id}/pause", {"b": ["advertiser_id", "profile_username", "postback_window_mode"]}],
  resumeTiktokAdsSmartPlusCampaign: ["POST", "/uploadposts/ads/tiktok/smart-plus/campaigns/{campaign_id}/resume", {"b": ["advertiser_id", "profile_username"]}],
  getTiktokAdsSmartPlusCopyTask: ["GET", "/uploadposts/ads/tiktok/smart-plus/copy-tasks/{task_id}", {"q": ["advertiser_id", "profile_username"]}],
  getTiktokAdsSmartPlusQuota: ["GET", "/uploadposts/ads/tiktok/smart-plus/quota", {"q": ["advertiser_id", "profile_username"]}],
  listTiktokAdsSmartPlusRecommendedCreatives: ["GET", "/uploadposts/ads/tiktok/smart-plus/recommended-creatives", {"q": ["adgroup_id", "channel_type", "ad_configuration", "landing_page_url_list", "page_id_list", "need_preview_info", "cursor", "count", "advertiser_id", "profile_username"]}],
  listTiktokAdsSmartPlusValueRuleSets: ["GET", "/uploadposts/ads/tiktok/smart-plus/value-rules", {"q": ["with_rules", "value_rule_set_ids", "advertiser_id", "profile_username"]}],
  saveTiktokAdsSmartPlusValueRuleSet: ["POST", "/uploadposts/ads/tiktok/smart-plus/value-rules", {"b": ["advertiser_id", "profile_username", "operation_type", "value_rule_set", "idempotency_key", "confirm"]}],
  unbindTiktokAdsSparkPost: ["POST", "/uploadposts/ads/tiktok/spark/posts/unbind", {"q": ["advertiser_id", "profile_username"], "b": ["item_id", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  createTiktokAdsSplitTest: ["POST", "/uploadposts/ads/tiktok/split-tests", {"q": ["advertiser_id", "profile_username"], "b": ["split_test_level", "object_ids", "cells", "test_variable", "key_metric", "budget", "start_time", "end_time", "advertiser_id", "profile_username", "idempotency_key"]}],
  updateTiktokAdsSplitTest: ["PATCH", "/uploadposts/ads/tiktok/split-tests/{split_test_id}", {"q": ["advertiser_id", "profile_username"], "b": ["start_time", "end_time", "advertiser_id", "profile_username", "idempotency_key"]}],
  endTiktokAdsSplitTest: ["POST", "/uploadposts/ads/tiktok/split-tests/{split_test_id}/end", {"q": ["advertiser_id", "profile_username"], "b": ["advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  promoteTiktokAdsSplitTest: ["POST", "/uploadposts/ads/tiktok/split-tests/{split_test_id}/promote", {"q": ["advertiser_id", "profile_username"], "b": ["winning_object_id", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  getTiktokAdsSplitTestResults: ["GET", "/uploadposts/ads/tiktok/split-tests/{split_test_id}/results", {"q": ["advertiser_id", "profile_username"]}],
  getTiktokAdsUrlValidation: ["GET", "/uploadposts/ads/tiktok/url-validation", {"q": ["url", "advertiser_id", "profile_username"]}],
  getTiktokAdsVboStatus: ["GET", "/uploadposts/ads/tiktok/vbo-status", {"q": ["objective_type", "app_promotion_type", "campaign_type", "is_advanced_dedicated_campaign", "disable_skan_campaign", "bid_align_type", "promotion_type", "placements", "ios14_quota_type", "campaign_app_profile_page_state", "pixel_id", "app_id", "optimization_event", "store_id", "is_smart_performance_campaign", "campaign_automation_type", "budget_optimize_on", "advertiser_id", "profile_username"]}],
  applyTiktokAdsAudience: ["POST", "/uploadposts/ads/tiktok/audiences/apply", {"q": ["advertiser_id", "profile_username"], "b": ["custom_audience_id", "adgroup_ids", "action_mode", "usage_mode", "advertiser_id", "profile_username", "idempotency_key"]}],
  getTiktokAdsAudienceApplyLog: ["GET", "/uploadposts/ads/tiktok/audiences/apply-log", {"q": ["advertiser_id", "profile_username", "custom_audience_ids", "page", "page_size", "timezone"]}],
  getTiktokAdsAudienceInsights: ["POST", "/uploadposts/ads/tiktok/audiences/insights", {"q": ["advertiser_id", "profile_username"], "b": ["custom_audience_id", "locations", "dimensions", "selected_audience", "advertiser_id", "profile_username"]}],
  getTiktokAdsAudienceOverlap: ["GET", "/uploadposts/ads/tiktok/audiences/overlap", {"q": ["advertiser_id", "profile_username", "benchmark_custom_audience_id", "comparison_custom_audience_ids"]}],
  createTiktokAdsRuleAudience: ["POST", "/uploadposts/ads/tiktok/audiences/rule", {"q": ["advertiser_id", "profile_username"], "b": ["custom_audience_name", "audience_type", "audience_sub_type", "retention_in_days", "is_auto_refresh", "identity_id", "identity_type", "identity_authorized_bc_id", "rule_spec", "advertiser_id", "profile_username", "idempotency_key"]}],
  segmentTiktokAdsAudience: ["POST", "/uploadposts/ads/tiktok/audiences/segments", {"q": ["advertiser_id", "profile_username"], "b": ["action", "custom_audience_name", "delete_audience_id", "advertiser_id", "profile_username", "idempotency_key", "confirm"]}],
  mapTiktokAdsAudienceSegments: ["POST", "/uploadposts/ads/tiktok/audiences/segments/mappings", {"q": ["advertiser_id", "profile_username"], "b": ["action", "id_schema", "batch_data", "advertiser_id", "profile_username", "idempotency_key"]}],
  getTiktokAdsAudience: ["GET", "/uploadposts/ads/tiktok/audiences/{custom_audience_id}", {"q": ["advertiser_id", "profile_username", "history_size"]}],
  updateTiktokAdsAudience: ["PATCH", "/uploadposts/ads/tiktok/audiences/{custom_audience_id}", {"q": ["advertiser_id", "profile_username"], "b": ["custom_audience_name", "audience_sub_type", "file_paths", "action", "identifiers", "identifier_type", "advertiser_id", "profile_username", "idempotency_key"]}],
  refreshTiktokAdsLookalikeAudience: ["POST", "/uploadposts/ads/tiktok/audiences/{custom_audience_id}/refresh", {"q": ["advertiser_id", "profile_username"], "b": ["advertiser_id", "profile_username", "idempotency_key"]}],
  shareTiktokAdsAudience: ["POST", "/uploadposts/ads/tiktok/audiences/{custom_audience_id}/share", {"q": ["advertiser_id", "profile_username"], "b": ["shared_advertiser_ids", "advertiser_id", "profile_username", "idempotency_key"]}],
  getTiktokAdsAudienceShareLog: ["GET", "/uploadposts/ads/tiktok/audiences/{custom_audience_id}/share-log", {"q": ["advertiser_id", "profile_username"]}],
  cancelTiktokAdsAudienceSharing: ["POST", "/uploadposts/ads/tiktok/audiences/{custom_audience_id}/share/cancel", {"q": ["advertiser_id", "profile_username"], "b": ["shared_advertiser_id", "advertiser_id", "profile_username", "idempotency_key", "confirm"]}],
  suggestTiktokAdsBid: ["POST", "/uploadposts/ads/tiktok/bids/suggestion", {"q": ["advertiser_id", "profile_username"], "b": ["campaign_id", "objective_type", "location_ids", "external_action", "advertiser_id", "profile_username"]}],
  listTiktokAdsCatalogs: ["GET", "/uploadposts/ads/tiktok/catalogs", {"q": ["advertiser_id", "profile_username", "bc_id", "catalog_id", "page", "page_size"]}],
  createTiktokAdsCatalog: ["POST", "/uploadposts/ads/tiktok/catalogs", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "name", "catalog_type", "catalog_conf", "advertiser_id", "profile_username", "idempotency_key"]}],
  getTiktokAdsCatalogAvailableRegions: ["GET", "/uploadposts/ads/tiktok/catalogs/available-regions", {"q": ["advertiser_id", "profile_username", "bc_id"]}],
  getTiktokAdsCatalogLocationsCurrencies: ["GET", "/uploadposts/ads/tiktok/catalogs/locations-currencies", {"q": ["advertiser_id", "profile_username"]}],
  getTiktokAdsCatalog: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}", {"q": ["advertiser_id", "profile_username", "bc_id", "page", "page_size"]}],
  updateTiktokAdsCatalog: ["PATCH", "/uploadposts/ads/tiktok/catalogs/{catalog_id}", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "name", "advertiser_id", "profile_username", "idempotency_key"]}],
  deleteTiktokAdsCatalog: ["POST", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/delete", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  getTiktokAdsCatalogDiagnostics: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/diagnostics", {"q": ["advertiser_id", "profile_username", "bc_id", "feed_id", "filtering", "lang", "page", "page_size"]}],
  createTiktokAdsCatalogDiagnosticTask: ["POST", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/diagnostics/tasks", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "feed_id", "lang", "issue_id", "advertiser_id", "profile_username"]}],
  getTiktokAdsCatalogDiagnosticTask: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/diagnostics/tasks/{task_id}", {"q": ["advertiser_id", "profile_username", "bc_id"]}],
  listTiktokAdsCatalogEventSources: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/event-sources", {"q": ["advertiser_id", "profile_username", "bc_id"]}],
  bindTiktokAdsCatalogEventSource: ["POST", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/event-sources/bind", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "app_id", "pixel_code", "advertiser_id", "profile_username", "idempotency_key"]}],
  getTiktokAdsCatalogEventSourceIssues: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/event-sources/issues", {"q": ["advertiser_id", "profile_username", "bc_id", "event_source_type", "app_id", "pixel_code", "event_type", "time_range"]}],
  getTiktokAdsCatalogEventSourceMetrics: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/event-sources/metrics", {"q": ["advertiser_id", "profile_username", "bc_id", "event_source_type", "app_id", "pixel_code", "event_type", "time_range"]}],
  unbindTiktokAdsCatalogEventSource: ["POST", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/event-sources/unbind", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "app_id", "pixel_code", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  listTiktokAdsCatalogFeeds: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds", {"q": ["advertiser_id", "profile_username", "bc_id", "feed_id"]}],
  createTiktokAdsCatalogFeed: ["POST", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "feed_name", "update_mode", "feed_type", "schedule_param", "advertiser_id", "profile_username", "idempotency_key"]}],
  getTiktokAdsCatalogFeed: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds/{feed_id}", {"q": ["advertiser_id", "profile_username", "bc_id"]}],
  updateTiktokAdsCatalogFeed: ["PATCH", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds/{feed_id}", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "update_mode", "schedule_param", "advertiser_id", "profile_username", "idempotency_key"]}],
  deleteTiktokAdsCatalogFeed: ["POST", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds/{feed_id}/delete", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  getTiktokAdsCatalogFeedLog: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds/{feed_id}/log", {"q": ["advertiser_id", "profile_username", "bc_id"]}],
  switchTiktokAdsCatalogFeedSchedule: ["POST", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/feeds/{feed_id}/schedule", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "status", "advertiser_id", "profile_username", "idempotency_key"]}],
  getTiktokAdsCatalogTrendingCategories: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/insights/categories", {"q": ["advertiser_id", "profile_username", "bc_id", "filtering"]}],
  getTiktokAdsCatalogInsightFilters: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/insights/filters", {"q": ["advertiser_id", "profile_username", "bc_id", "filter_type", "page", "page_size"]}],
  getTiktokAdsCatalogTrendingProducts: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/insights/products", {"q": ["advertiser_id", "profile_username", "bc_id", "filtering"]}],
  getTiktokAdsCatalogLexicon: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/lexicon", {"q": ["advertiser_id", "profile_username", "bc_id"]}],
  migrateTiktokAdsCatalog: ["POST", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/migrate", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  getTiktokAdsCatalogOverview: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/overview", {"q": ["advertiser_id", "profile_username", "bc_id"]}],
  listTiktokAdsCatalogProducts: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/products", {"q": ["advertiser_id", "profile_username", "bc_id", "page", "page_size", "product_ids", "sku_ids", "series_ids", "product_set_ids", "product_available_type", "order", "conditions"]}],
  uploadTiktokAdsCatalogProducts: ["POST", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/products", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "feed_id", "products", "file_url", "update_mode", "advertiser_id", "profile_username", "idempotency_key"]}],
  updateTiktokAdsCatalogProducts: ["PATCH", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/products", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "feed_id", "products", "advertiser_id", "profile_username", "idempotency_key"]}],
  deleteTiktokAdsCatalogProducts: ["POST", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/products/delete", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "sku_ids", "hotel_ids", "flight_ids", "destination_ids", "vehicle_ids", "series_ids", "item_ids", "listing_ids", "feed_id", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  getTiktokAdsCatalogProductLog: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/products/log", {"q": ["advertiser_id", "profile_username", "bc_id", "feed_log_id", "language"]}],
  listTiktokAdsCatalogSets: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/sets", {"q": ["advertiser_id", "profile_username", "bc_id", "product_set_id", "return_product_count"]}],
  createTiktokAdsCatalogSet: ["POST", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/sets", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "product_set_name", "conditions", "file_signature", "advertiser_id", "profile_username", "idempotency_key", "file"], "f": ["file"]}],
  deleteTiktokAdsCatalogSets: ["POST", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/sets/delete", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "product_set_ids", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  updateTiktokAdsCatalogSet: ["PATCH", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/sets/{set_id}", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "product_set_name", "conditions", "advertiser_id", "profile_username", "idempotency_key"]}],
  listTiktokAdsCatalogSetProducts: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/sets/{set_id}/products", {"q": ["advertiser_id", "profile_username", "bc_id", "page", "page_size"]}],
  listTiktokAdsCatalogVideoPackages: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/video-packages", {"q": ["advertiser_id", "profile_username", "bc_id", "shopping_ads_video_package_id"]}],
  listTiktokAdsCatalogVideos: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/videos", {"q": ["advertiser_id", "profile_username", "bc_id", "catalog_video_ids", "page", "page_size"]}],
  uploadTiktokAdsCatalogVideos: ["POST", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/videos", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "file_url", "advertiser_ids", "video_name", "video_link", "sku_id_list", "category", "brand", "creator", "video_type", "description", "landing_page_url", "custom_label_0", "custom_label_1", "custom_label_2", "custom_label_3", "custom_label_4", "advertiser_id", "profile_username", "idempotency_key"]}],
  deleteTiktokAdsCatalogVideos: ["POST", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/videos/delete", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "catalog_video_ids", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  getTiktokAdsCatalogVideoLog: ["GET", "/uploadposts/ads/tiktok/catalogs/{catalog_id}/videos/log", {"q": ["advertiser_id", "profile_username", "bc_id", "feed_log_id", "language"]}],
  listTiktokAdsCtaRecommendations: ["GET", "/uploadposts/ads/tiktok/creatives/cta-recommendations", {"q": ["new_version", "asset_type", "content_type", "objective_type", "promotion_type", "language", "app_id", "placements", "region_codes", "optimization_goal", "ad_texts", "landing_page_url", "advertiser_id", "profile_username"]}],
  deleteTiktokAdsCreatives: ["POST", "/uploadposts/ads/tiktok/creatives/delete", {"b": ["advertiser_id", "profile_username", "video_ids", "image_ids", "confirm"]}],
  listTiktokAdsHtmlFiles: ["GET", "/uploadposts/ads/tiktok/creatives/html", {"q": ["html_ids", "advertiser_id", "profile_username"]}],
  uploadTiktokAdsHtmlFile: ["POST", "/uploadposts/ads/tiktok/creatives/html", {"b": ["advertiser_id", "profile_username", "file_name", "idempotency_key", "html_file"], "f": ["html_file"]}],
  editTiktokAdsImage: ["POST", "/uploadposts/ads/tiktok/creatives/images/edit", {"b": ["advertiser_id", "profile_username", "image_id", "edit_method", "width", "height", "image_name", "idempotency_key"]}],
  renameTiktokAdsImage: ["PATCH", "/uploadposts/ads/tiktok/creatives/images/{image_id}", {"b": ["advertiser_id", "profile_username", "file_name", "idempotency_key"]}],
  listTiktokAdsMusic: ["GET", "/uploadposts/ads/tiktok/creatives/music", {"q": ["music_scene", "search_type", "filtering", "page", "page_size", "advertiser_id", "profile_username"]}],
  uploadTiktokAdsMusic: ["POST", "/uploadposts/ads/tiktok/creatives/music", {"b": ["advertiser_id", "profile_username", "music_scene", "upload_type", "material_action", "music_signature", "file_name", "file_id", "material_id", "idempotency_key", "music_file"], "f": ["music_file"]}],
  listTiktokAdsPlayables: ["GET", "/uploadposts/ads/tiktok/creatives/playables", {"q": ["playable_id", "playable_name", "playable_url", "status", "operation_status", "page", "page_size", "advertiser_id", "profile_username"]}],
  uploadTiktokAdsPlayable: ["POST", "/uploadposts/ads/tiktok/creatives/playables", {"b": ["advertiser_id", "profile_username", "upload_type", "file_id", "idempotency_key", "playable_package"], "f": ["playable_package"]}],
  deleteTiktokAdsPlayable: ["POST", "/uploadposts/ads/tiktok/creatives/playables/delete", {"b": ["advertiser_id", "profile_username", "playable_id", "confirm"]}],
  saveTiktokAdsPlayable: ["POST", "/uploadposts/ads/tiktok/creatives/playables/{playable_id}/save", {"b": ["advertiser_id", "profile_username", "playable_name", "idempotency_key"]}],
  getTiktokAdsPlayableValidation: ["GET", "/uploadposts/ads/tiktok/creatives/playables/{playable_id}/validation", {"q": ["advertiser_id", "profile_username"]}],
  listTiktokAdsPortfolios: ["GET", "/uploadposts/ads/tiktok/creatives/portfolios", {"q": ["filtering", "page", "page_size", "advertiser_id", "profile_username"]}],
  createTiktokAdsPortfolio: ["POST", "/uploadposts/ads/tiktok/creatives/portfolios", {"b": ["advertiser_id", "profile_username", "creative_portfolio_type", "portfolio_content", "idempotency_key"]}],
  deleteTiktokAdsPortfolios: ["POST", "/uploadposts/ads/tiktok/creatives/portfolios/delete", {"b": ["advertiser_id", "profile_username", "creative_portfolio_ids", "confirm"]}],
  getTiktokAdsPortfolio: ["GET", "/uploadposts/ads/tiktok/creatives/portfolios/{creative_portfolio_id}", {"q": ["advertiser_id", "profile_username"]}],
  createTiktokAdsPreReviewTask: ["POST", "/uploadposts/ads/tiktok/creatives/pre-review", {"b": ["advertiser_id", "profile_username", "material_list", "location_codes", "is_ecommerce"]}],
  getTiktokAdsPreReviewTask: ["GET", "/uploadposts/ads/tiktok/creatives/pre-review/{task_id}", {"q": ["advertiser_id", "profile_username"]}],
  previewTiktokAdsCreative: ["POST", "/uploadposts/ads/tiktok/creatives/preview", {"b": ["advertiser_id", "profile_username", "preview_type", "objective_type", "is_smart_performance_campaign", "placement", "tiktok_subplacement", "preview_format", "shopping_ads_type", "product_source", "store_id", "store_authorized_bc_id", "showcase_products", "promotion_type", "identity_id", "identity_type", "identity_authorized_bc_id", "ad_format", "video_id", "image_ids", "end_card_cta", "music_id", "tiktok_item_id", "carousel_image_index", "ad_text", "call_to_action", "call_to_action_id", "card_id", "landing_page_url", "page_id", "catalog_id", "product_specific_type", "item_group_ids", "product_set_id", "sku_ids", "hotel_ids", "flight_ids", "destination_ids", "vehicle_ids", "auto_disclaimer_types", "catalog_authorized_bc_id", "dynamic_format", "vertical_video_strategy", "shopping_ads_video_template_id", "shopping_ads_fallback_type", "dynamic_destination", "instant_product_page_used", "ad_id", "device", "language", "thumbnail", "profile_image", "display_name", "placements", "image_id"]}],
  shareTiktokAdsCreatives: ["POST", "/uploadposts/ads/tiktok/creatives/share", {"b": ["advertiser_id", "profile_username", "asset_type", "material_ids", "shared_advertiser_ids", "idempotency_key"]}],
  createTiktokAdsSmartFixTasks: ["POST", "/uploadposts/ads/tiktok/creatives/smart-fix", {"b": ["advertiser_id", "profile_username", "tasks", "idempotency_key"]}],
  getTiktokAdsSmartFixTask: ["GET", "/uploadposts/ads/tiktok/creatives/smart-fix/{task_id}", {"q": ["advertiser_id", "profile_username"]}],
  generateTiktokAdsSmartText: ["POST", "/uploadposts/ads/tiktok/creatives/smart-text", {"b": ["advertiser_id", "profile_username", "adgroup_id", "param_type", "language", "industry_id", "keywords", "limit"]}],
  sendTiktokAdsSmartTextFeedback: ["POST", "/uploadposts/ads/tiktok/creatives/smart-text/feedback", {"b": ["advertiser_id", "profile_username", "adgroup_id", "generated_text_id", "selected_titles"]}],
  renameTiktokAdsVideo: ["PATCH", "/uploadposts/ads/tiktok/creatives/videos/{video_id}", {"b": ["advertiser_id", "profile_username", "file_name", "idempotency_key"]}],
  listTiktokAdsVideoThumbnails: ["GET", "/uploadposts/ads/tiktok/creatives/videos/{video_id}/thumbnails", {"q": ["poster_number", "advertiser_id", "profile_username"]}],
  listTiktokAdsTrendingHashtags: ["GET", "/uploadposts/ads/tiktok/discovery/hashtags", {"q": ["discovery_type", "country_code", "category_name", "date_range", "advertiser_id", "profile_username"]}],
  listTiktokAdsHashtagVideos: ["GET", "/uploadposts/ads/tiktok/discovery/hashtags/videos", {"q": ["discovery_type", "hashtag_ids", "country_code", "date_range", "advertiser_id", "profile_username"]}],
  getTiktokAdsHashtag: ["GET", "/uploadposts/ads/tiktok/discovery/hashtags/{hashtag_id}", {"q": ["discovery_type", "country_code", "date_range", "advertiser_id", "profile_username"]}],
  uploadTiktokAdsFile: ["POST", "/uploadposts/ads/tiktok/files", {"b": ["advertiser_id", "profile_username", "upload_type", "content_type", "url", "signature", "name", "idempotency_key", "file"], "f": ["file"]}],
  finishTiktokAdsChunkedUpload: ["POST", "/uploadposts/ads/tiktok/files/chunked/finish", {"b": ["advertiser_id", "profile_username", "upload_id", "idempotency_key"]}],
  startTiktokAdsChunkedUpload: ["POST", "/uploadposts/ads/tiktok/files/chunked/start", {"b": ["advertiser_id", "profile_username", "size", "content_type", "name"]}],
  transferTiktokAdsFileChunk: ["POST", "/uploadposts/ads/tiktok/files/chunked/transfer", {"b": ["advertiser_id", "profile_username", "upload_id", "signature", "start_offset", "file"], "f": ["file"], "mp": 1}],
  checkTiktokAdsFileNames: ["GET", "/uploadposts/ads/tiktok/files/name-check", {"q": ["files", "file_name", "file_type", "advertiser_id", "profile_username"]}],
  listTiktokAdsGmvMaxCampaigns: ["GET", "/uploadposts/ads/tiktok/gmv-max/campaigns", {"q": ["advertiser_id", "profile_username", "fields", "filtering", "page", "page_size"]}],
  createTiktokAdsGmvMaxCampaign: ["POST", "/uploadposts/ads/tiktok/gmv-max/campaigns", {"q": ["advertiser_id", "profile_username"], "b": ["request_id", "store_id", "store_authorized_bc_id", "shopping_ads_type", "product_specific_type", "item_group_ids", "optimization_goal", "deep_bid_type", "roas_bid", "budget", "promotion_days", "auto_budget", "auto_budget_enabled", "schedule_type", "schedule_start_time", "schedule_end_time", "product_video_specific_type", "identity_list", "affiliate_posts_enabled", "item_list", "custom_anchor_video_list", "campaign_name", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  getTiktokAdsGmvMaxCampaign: ["GET", "/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}", {"q": ["advertiser_id", "profile_username"]}],
  updateTiktokAdsGmvMaxCampaign: ["PATCH", "/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}", {"q": ["advertiser_id", "profile_username"], "b": ["roas_bid", "budget", "promotion_days", "auto_budget", "auto_budget_enabled", "item_group_ids", "schedule_type", "schedule_end_time", "affiliate_posts_enabled", "item_list", "custom_anchor_video_list", "campaign_name", "advertiser_id", "profile_username", "idempotency_key"]}],
  updateTiktokAdsGmvMaxCreatives: ["POST", "/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/creatives", {"q": ["advertiser_id", "profile_username"], "b": ["action", "item_list", "advertiser_id", "profile_username", "idempotency_key"]}],
  deleteTiktokAdsGmvMaxCampaign: ["POST", "/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/delete", {"q": ["advertiser_id", "profile_username"], "b": ["advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  pauseTiktokAdsGmvMaxCampaign: ["POST", "/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/pause", {"q": ["advertiser_id", "profile_username"], "b": ["advertiser_id", "profile_username", "idempotency_key"]}],
  resumeTiktokAdsGmvMaxCampaign: ["POST", "/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/resume", {"q": ["advertiser_id", "profile_username"], "b": ["advertiser_id", "profile_username", "idempotency_key"]}],
  listTiktokAdsGmvMaxSessions: ["GET", "/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/sessions", {"q": ["advertiser_id", "profile_username"]}],
  createTiktokAdsGmvMaxSession: ["POST", "/uploadposts/ads/tiktok/gmv-max/campaigns/{campaign_id}/sessions", {"q": ["advertiser_id", "profile_username"], "b": ["store_id", "session", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  createTiktokAdsGmvMaxCustomPosts: ["POST", "/uploadposts/ads/tiktok/gmv-max/custom-posts", {"q": ["advertiser_id", "profile_username"], "b": ["store_id", "store_authorized_bc_id", "custom_anchor_video_list", "advertiser_id", "profile_username", "idempotency_key"]}],
  getTiktokAdsGmvMaxPostAnchors: ["POST", "/uploadposts/ads/tiktok/gmv-max/custom-posts/anchors", {"q": ["advertiser_id", "profile_username"], "b": ["store_id", "store_authorized_bc_id", "item_ids", "campaign_id", "advertiser_id", "profile_username"]}],
  deleteTiktokAdsGmvMaxCustomPosts: ["POST", "/uploadposts/ads/tiktok/gmv-max/custom-posts/delete", {"q": ["advertiser_id", "profile_username"], "b": ["store_id", "store_authorized_bc_id", "custom_anchor_video_list", "campaign_id", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  listTiktokAdsGmvMaxCustomPosts: ["POST", "/uploadposts/ads/tiktok/gmv-max/custom-posts/list", {"q": ["advertiser_id", "profile_username"], "b": ["store_id", "store_authorized_bc_id", "creative_source", "spu_id_list", "sort_field", "sort_type", "keyword", "need_auth_code_video", "identity_list", "campaign_id", "page", "page_size", "advertiser_id", "profile_username"]}],
  getTiktokAdsGmvMaxExclusiveAuthorization: ["GET", "/uploadposts/ads/tiktok/gmv-max/exclusive-authorization", {"q": ["advertiser_id", "profile_username", "store_id", "store_authorized_bc_id"]}],
  grantTiktokAdsGmvMaxExclusiveAuthorization: ["POST", "/uploadposts/ads/tiktok/gmv-max/exclusive-authorization", {"q": ["advertiser_id", "profile_username"], "b": ["store_id", "store_authorized_bc_id", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  listTiktokAdsGmvMaxIdentities: ["GET", "/uploadposts/ads/tiktok/gmv-max/identities", {"q": ["advertiser_id", "profile_username", "store_id", "store_authorized_bc_id"]}],
  listTiktokAdsGmvMaxOccupancy: ["GET", "/uploadposts/ads/tiktok/gmv-max/occupancy", {"q": ["advertiser_id", "profile_username", "store_id", "occupied_asset_type", "asset_ids"]}],
  getTiktokAdsGmvMaxRecommendation: ["GET", "/uploadposts/ads/tiktok/gmv-max/recommendation", {"q": ["advertiser_id", "profile_username", "store_id", "shopping_ads_type", "optimization_goal", "item_group_ids", "identity_id"]}],
  deleteTiktokAdsGmvMaxSession: ["POST", "/uploadposts/ads/tiktok/gmv-max/sessions/delete", {"q": ["advertiser_id", "profile_username"], "b": ["session_id", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  getTiktokAdsGmvMaxSession: ["GET", "/uploadposts/ads/tiktok/gmv-max/sessions/{session_id}", {"q": ["advertiser_id", "profile_username"]}],
  updateTiktokAdsGmvMaxSession: ["PATCH", "/uploadposts/ads/tiktok/gmv-max/sessions/{session_id}", {"q": ["advertiser_id", "profile_username"], "b": ["campaign_id", "store_id", "session", "advertiser_id", "profile_username", "idempotency_key"]}],
  listTiktokAdsGmvMaxStores: ["GET", "/uploadposts/ads/tiktok/gmv-max/stores", {"q": ["advertiser_id", "profile_username"]}],
  checkTiktokAdsGmvMaxStore: ["GET", "/uploadposts/ads/tiktok/gmv-max/stores/availability", {"q": ["advertiser_id", "profile_username", "store_id"]}],
  listTiktokAdsGmvMaxVideos: ["GET", "/uploadposts/ads/tiktok/gmv-max/videos", {"q": ["advertiser_id", "profile_username", "store_id", "store_authorized_bc_id", "spu_id_list", "custom_posts_eligible", "sort_field", "sort_type", "keyword", "need_auth_code_video", "identity_list", "page", "page_size"]}],
  listTiktokAdsInstantPages: ["GET", "/uploadposts/ads/tiktok/instant-pages", {"q": ["library_id", "page", "page_size", "status", "title", "update_time_range", "business_type", "business_types", "advertiser_id", "profile_username"]}],
  getTiktokAdsOpenUrl: ["GET", "/uploadposts/ads/tiktok/open-url", {"q": ["advertiser_id", "profile_username", "url", "url_type"]}],
  listTiktokAdsPhoneRegionCodes: ["GET", "/uploadposts/ads/tiktok/phone-region-codes", {"q": ["advertiser_id", "profile_username"]}],
  listTiktokAdsSavedAudiences: ["GET", "/uploadposts/ads/tiktok/saved-audiences", {"q": ["advertiser_id", "profile_username", "saved_audience_ids"]}],
  createTiktokAdsSavedAudience: ["POST", "/uploadposts/ads/tiktok/saved-audiences", {"q": ["advertiser_id", "profile_username"], "b": ["saved_audience_name", "location_ids", "gender", "age_groups", "languages", "audience_ids", "excluded_audience_ids", "interest_category_ids", "interest_keyword_ids", "actions", "operating_systems", "min_android_version", "min_ios_version", "device_model_ids", "network_types", "carrier_ids", "device_price_ranges", "advertiser_id", "profile_username", "idempotency_key"]}],
  deleteTiktokAdsSavedAudiences: ["POST", "/uploadposts/ads/tiktok/saved-audiences/delete", {"q": ["advertiser_id", "profile_username"], "b": ["saved_audience_ids", "advertiser_id", "profile_username", "idempotency_key", "confirm"]}],
  listTiktokAdsShowcaseIdentities: ["GET", "/uploadposts/ads/tiktok/showcase/identities", {"q": ["advertiser_id", "profile_username"]}],
  listTiktokAdsShowcaseProducts: ["GET", "/uploadposts/ads/tiktok/showcase/products", {"q": ["advertiser_id", "profile_username", "identity_id", "identity_type", "identity_authorized_bc_id", "region_codes", "filtering", "page", "page_size"]}],
  listTiktokAdsShowcaseRegions: ["GET", "/uploadposts/ads/tiktok/showcase/regions", {"q": ["advertiser_id", "profile_username", "identity_id", "identity_type", "identity_authorized_bc_id"]}],
  listTiktokAdsStores: ["GET", "/uploadposts/ads/tiktok/stores", {"q": ["advertiser_id", "profile_username", "store_id", "store_type"]}],
  listTiktokAdsStoreProducts: ["GET", "/uploadposts/ads/tiktok/stores/{store_id}/products", {"q": ["advertiser_id", "profile_username", "bc_id", "filtering", "sort_field", "sort_type", "page", "page_size"]}],
  listTiktokAdsActionCategories: ["GET", "/uploadposts/ads/tiktok/targeting/actions", {"q": ["advertiser_id", "profile_username", "special_industries", "language"]}],
  listTiktokAdsCarriers: ["GET", "/uploadposts/ads/tiktok/targeting/carriers", {"q": ["advertiser_id", "profile_username"]}],
  listTiktokAdsContentExclusions: ["GET", "/uploadposts/ads/tiktok/targeting/content-exclusions", {"q": ["advertiser_id", "profile_username", "objective_type", "brand_safety_type"]}],
  getTiktokAdsContentExclusions: ["GET", "/uploadposts/ads/tiktok/targeting/content-exclusions/info", {"q": ["advertiser_id", "profile_username", "category_ids"]}],
  listTiktokAdsContextualTags: ["GET", "/uploadposts/ads/tiktok/targeting/contextual-tags", {"q": ["advertiser_id", "profile_username", "objective_type", "region_codes", "brand_safety_type", "rf_campaign_type"]}],
  getTiktokAdsContextualTags: ["GET", "/uploadposts/ads/tiktok/targeting/contextual-tags/info", {"q": ["advertiser_id", "profile_username", "contextual_tag_ids"]}],
  listTiktokAdsDeviceModels: ["GET", "/uploadposts/ads/tiktok/targeting/device-models", {"q": ["advertiser_id", "profile_username"]}],
  listTiktokAdsTargetingHashtags: ["GET", "/uploadposts/ads/tiktok/targeting/hashtags", {"q": ["advertiser_id", "profile_username", "ids", "keywords", "operator", "keyword_ids"]}],
  listTiktokAdsInterestKeywords: ["GET", "/uploadposts/ads/tiktok/targeting/interest-keywords", {"q": ["advertiser_id", "profile_username", "ids", "keywords", "keyword", "mode", "language", "limit", "audience_type", "keyword_query", "filtering"]}],
  listTiktokAdsIsps: ["GET", "/uploadposts/ads/tiktok/targeting/isps", {"q": ["advertiser_id", "profile_username", "location_ids", "scene"]}],
  listTiktokAdsTargetingLanguages: ["GET", "/uploadposts/ads/tiktok/targeting/languages", {"q": ["advertiser_id", "profile_username"]}],
  getTiktokAdsLocationTargetingInfo: ["POST", "/uploadposts/ads/tiktok/targeting/locations/info", {"q": ["advertiser_id", "profile_username"], "b": ["scene", "targeting_ids", "objective_type", "promotion_type", "placements", "operating_system", "brand_safety_type", "brand_safety_partner", "advertiser_id", "profile_username"]}],
  searchTiktokAdsLocationTargeting: ["POST", "/uploadposts/ads/tiktok/targeting/locations/search", {"q": ["advertiser_id", "profile_username"], "b": ["objective_type", "promotion_type", "placements", "search_type", "keywords", "geo_types", "region_codes", "operating_system", "brand_safety_type", "brand_safety_partner", "advertiser_id", "profile_username"]}],
  listTiktokAdsOsVersions: ["GET", "/uploadposts/ads/tiktok/targeting/os-versions", {"q": ["advertiser_id", "profile_username", "os_type"]}],
  recommendTiktokAdsTargetingCategories: ["POST", "/uploadposts/ads/tiktok/targeting/recommendations", {"q": ["advertiser_id", "profile_username"], "b": ["region_codes", "app_id", "advertiser_id", "profile_username"]}],
  listTiktokAdsTargetingRegions: ["GET", "/uploadposts/ads/tiktok/targeting/regions", {"q": ["advertiser_id", "profile_username", "language"]}],
  searchTiktokAdsTargeting: ["GET", "/uploadposts/ads/tiktok/targeting/search", {"q": ["advertiser_id", "profile_username", "targeting_type", "sub_targeting_types", "search_keywords", "language", "filtering"]}],
  listTiktokAdsTimezones: ["GET", "/uploadposts/ads/tiktok/timezones", {"q": ["advertiser_id", "profile_username"]}],
  getTiktokAdsAccountBalance: ["GET", "/uploadposts/ads/tiktok/account/balance", {"q": ["advertiser_id", "profile_username", "bc_id", "fields", "filtering", "page", "page_size"]}],
  listTiktokAdsAccountTransactions: ["GET", "/uploadposts/ads/tiktok/account/transactions", {"q": ["advertiser_id", "profile_username", "bc_id", "filtering", "page", "page_size"]}],
  listTiktokAdsAdNetworkAudiencePackages: ["GET", "/uploadposts/ads/tiktok/ad-network/audience-packages", {"q": ["advertiser_id", "profile_username"]}],
  getTiktokAdsAdNetworkBlockList: ["GET", "/uploadposts/ads/tiktok/ad-network/block-list", {"q": ["advertiser_id", "profile_username"]}],
  updateTiktokAdsAdNetworkBlockList: ["PATCH", "/uploadposts/ads/tiktok/ad-network/block-list", {"q": ["advertiser_id", "profile_username"], "b": ["add_app_list", "delete_app_list", "clear_old_app", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  getTiktokAdsAssetBindingQuota: ["GET", "/uploadposts/ads/tiktok/assets/binding-quota", {"q": ["advertiser_id", "profile_username", "asset_id", "asset_type"]}],
  listTiktokAdsBusinessCenters: ["GET", "/uploadposts/ads/tiktok/business-centers", {"q": ["advertiser_id", "profile_username", "bc_id", "page", "page_size"]}],
  createTiktokAdsBusinessCenterAccessRequest: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/access-requests", {"q": ["advertiser_id", "profile_username"], "b": ["advertiser_ids", "advertiser_role", "advertiser_id", "profile_username", "idempotency_key"]}],
  getTiktokAdsBusinessCenterActivityLog: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/activity-log", {"q": ["advertiser_id", "profile_username", "filtering", "lang", "sort_field", "sort_type", "page", "page_size"]}],
  getTiktokAdsBusinessCenterAdvertiserAttributes: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/advertiser-attributes", {"q": ["advertiser_id", "profile_username"]}],
  createTiktokAdsBusinessCenterAdvertiser: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/advertisers", {"q": ["advertiser_id", "profile_username"], "b": ["tied_to_billing_group", "advertiser_info", "customer_info", "qualification_info", "contact_info", "billing_info", "billing_group_info", "payment_info", "advertiser_id", "profile_username", "idempotency_key", "confirm"]}],
  disableTiktokAdsBusinessCenterAdvertiser: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/advertisers/{target_advertiser_id}/disable", {"q": ["advertiser_id", "profile_username"], "b": ["advertiser_id", "profile_username", "idempotency_key", "confirm"]}],
  listTiktokAdsBusinessCenterAssetGroups: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/asset-groups", {"q": ["advertiser_id", "profile_username", "filtering", "page", "page_size"]}],
  createTiktokAdsBusinessCenterAssetGroup: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/asset-groups", {"q": ["advertiser_id", "profile_username"], "b": ["asset_group_name", "assets", "members", "advertiser_id", "profile_username", "idempotency_key"]}],
  deleteTiktokAdsBusinessCenterAssetGroups: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/asset-groups/delete", {"q": ["advertiser_id", "profile_username"], "b": ["asset_group_ids", "advertiser_id", "profile_username", "idempotency_key", "confirm"]}],
  getTiktokAdsBusinessCenterAssetGroup: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/asset-groups/{asset_group_id}", {"q": ["advertiser_id", "profile_username", "query_entity", "filtering", "page", "page_size"]}],
  updateTiktokAdsBusinessCenterAssetGroup: ["PATCH", "/uploadposts/ads/tiktok/business-centers/{bc_id}/asset-groups/{asset_group_id}", {"q": ["advertiser_id", "profile_username"], "b": ["update_entity", "asset_group_name", "action", "assets", "members", "advertiser_id", "profile_username", "idempotency_key"]}],
  listTiktokAdsBusinessCenterAssets: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/assets", {"q": ["advertiser_id", "profile_username", "asset_type", "filtering", "page", "page_size"]}],
  listTiktokAdsBusinessCenterAdminAssets: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/admin", {"q": ["advertiser_id", "profile_username", "asset_type", "filtering", "page", "page_size"]}],
  assignTiktokAdsBusinessCenterAsset: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/assign", {"q": ["advertiser_id", "profile_username"], "b": ["user_id", "asset_type", "asset_id", "advertiser_role", "catalog_role", "form_library_role", "tt_account_roles", "business_account_roles", "store_role", "advertiser_id", "profile_username", "idempotency_key"]}],
  deleteTiktokAdsBusinessCenterAssets: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/delete", {"q": ["advertiser_id", "profile_username"], "b": ["asset_ids", "asset_type", "advertiser_id", "profile_username", "idempotency_key", "confirm"]}],
  listTiktokAdsBusinessCenterAssetMembers: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/members", {"q": ["advertiser_id", "profile_username", "asset_type", "asset_id", "page", "page_size", "filtering"]}],
  listTiktokAdsBusinessCenterAssetPartners: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/partners", {"q": ["advertiser_id", "profile_username", "asset_type", "asset_id", "filtering", "page", "page_size"]}],
  unassignTiktokAdsBusinessCenterAsset: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/assets/unassign", {"q": ["advertiser_id", "profile_username"], "b": ["user_id", "asset_type", "asset_id", "advertiser_id", "profile_username", "idempotency_key", "confirm"]}],
  getTiktokAdsBusinessCenterBalance: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/balance", {"q": ["advertiser_id", "profile_username", "payment_portfolio_id"]}],
  listTiktokAdsBusinessCenterBillingGroups: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/billing-groups", {"q": ["advertiser_id", "profile_username", "filtering", "page", "page_size"]}],
  createTiktokAdsBusinessCenterBillingGroup: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/billing-groups", {"q": ["advertiser_id", "profile_username"], "b": ["billing_group_name", "advertiser_ids", "billing_group_emails", "is_primary", "billing_group_type", "advertiser_id", "profile_username", "idempotency_key", "confirm"]}],
  updateTiktokAdsBusinessCenterBillingGroup: ["PATCH", "/uploadposts/ads/tiktok/business-centers/{bc_id}/billing-groups/{billing_group_id}", {"q": ["advertiser_id", "profile_username"], "b": ["new_billing_group_name", "new_billing_group_emails", "add_advertiser_ids", "delete_advertiser_ids", "is_primary", "advertiser_id", "profile_username", "idempotency_key", "confirm"]}],
  listTiktokAdsBusinessCenterBillingGroupAdvertisers: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/billing-groups/{billing_group_id}/advertisers", {"q": ["advertiser_id", "profile_username", "page", "page_size"]}],
  listTiktokAdsAdAccountBudgetChanges: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/budget-changes", {"q": ["advertiser_id", "profile_username", "filtering", "page", "page_size"]}],
  uploadTiktokAdsBusinessCenterCertificate: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/certificates", {"q": ["advertiser_id", "profile_username"], "b": ["advertiser_id", "profile_username", "idempotency_key", "image_file"], "f": ["image_file"], "mp": 1}],
  listTiktokAdsBusinessCenterCosts: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/costs", {"q": ["advertiser_id", "profile_username", "filtering", "page", "page_size"]}],
  listTiktokAdsBusinessCenterIndustries: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/industries", {"q": ["advertiser_id", "profile_username", "lang"]}],
  listTiktokAdsBusinessCenterInvoiceTasks: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/invoice-tasks", {"q": ["advertiser_id", "profile_username", "page", "page_size"]}],
  createTiktokAdsBusinessCenterInvoiceTask: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/invoice-tasks", {"q": ["advertiser_id", "profile_username"], "b": ["download_type", "invoice_id", "filtering", "profile_username"]}],
  getTiktokAdsBusinessCenterInvoiceTask: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/invoice-tasks/{task_id}", {"q": ["advertiser_id", "profile_username"], "raw": "mixed"}],
  listTiktokAdsBusinessCenterInvoices: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/invoices", {"q": ["advertiser_id", "profile_username", "invoice_id", "invoice_title", "invoice_types", "pay_statuses", "start_time", "end_time", "page", "page_size"]}],
  getTiktokAdsBusinessCenterUnpaidAmount: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/invoices/unpaid", {"q": ["advertiser_id", "profile_username", "invoice_type"]}],
  downloadTiktokAdsBusinessCenterInvoice: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/invoices/{invoice_id}/download", {"q": ["advertiser_id", "profile_username"], "raw": "binary"}],
  listTiktokAdsBusinessCenterMembers: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/members", {"q": ["advertiser_id", "profile_username", "page", "page_size", "filtering"]}],
  updateTiktokAdsBusinessCenterMember: ["PATCH", "/uploadposts/ads/tiktok/business-centers/{bc_id}/members", {"q": ["advertiser_id", "profile_username"], "b": ["user_id", "user_role", "user_name", "ext_user_role", "advertiser_id", "profile_username", "idempotency_key"]}],
  deleteTiktokAdsBusinessCenterMember: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/members/delete", {"q": ["advertiser_id", "profile_username"], "b": ["user_id", "user_email", "advertiser_id", "profile_username", "idempotency_key", "confirm"]}],
  inviteTiktokAdsBusinessCenterMembers: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/members/invite", {"q": ["advertiser_id", "profile_username"], "b": ["emails", "user_role", "asset_ids", "advertiser_role", "ext_user_role", "advertiser_id", "profile_username", "idempotency_key"]}],
  createTiktokAdsBusinessCenterOrganizationAccount: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/organization-accounts", {"q": ["advertiser_id", "profile_username"], "b": ["display_name", "handle", "operating_region_code", "qualification_info", "advertiser_id", "profile_username", "idempotency_key", "profile_image"], "f": ["profile_image"]}],
  listTiktokAdsBusinessCenterPartners: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/partners", {"q": ["advertiser_id", "profile_username", "page", "page_size", "filtering"]}],
  addTiktokAdsBusinessCenterPartner: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/partners", {"q": ["advertiser_id", "profile_username"], "b": ["partner_id", "asset_type", "asset_ids", "advertiser_role", "advertiser_id", "profile_username", "idempotency_key"]}],
  deleteTiktokAdsBusinessCenterPartnerAssets: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/partners/assets/delete", {"q": ["advertiser_id", "profile_username"], "b": ["partner_id", "asset_type", "asset_ids", "advertiser_id", "profile_username", "idempotency_key", "confirm"]}],
  deleteTiktokAdsBusinessCenterPartner: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/partners/delete", {"q": ["advertiser_id", "profile_username"], "b": ["partner_id", "advertiser_id", "profile_username", "idempotency_key", "confirm"]}],
  listTiktokAdsBusinessCenterPartnerAssets: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/partners/{partner_id}/assets", {"q": ["advertiser_id", "profile_username", "asset_type", "share_type", "filtering", "page", "page_size"]}],
  listTiktokAdsBusinessCenterPixelLinks: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/pixels/links", {"q": ["advertiser_id", "profile_username", "pixel_code"]}],
  updateTiktokAdsBusinessCenterPixelLinks: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/pixels/links", {"q": ["advertiser_id", "profile_username"], "b": ["pixel_code", "advertiser_ids", "relation_status", "advertiser_id", "profile_username", "idempotency_key"]}],
  transferTiktokAdsBusinessCenterPixel: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/pixels/transfer", {"q": ["advertiser_id", "profile_username"], "b": ["pixel_code", "advertiser_id", "profile_username", "idempotency_key", "confirm"]}],
  listTiktokAdsBusinessCenterQualifications: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/qualifications", {"q": ["advertiser_id", "profile_username", "filtering", "page", "page_size"]}],
  listTiktokAdsBusinessCenterTiktokAccountAdvertisers: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/advertisers", {"q": ["advertiser_id", "profile_username", "asset_id", "asset_type", "page", "page_size"]}],
  assignTiktokAdsBusinessCenterTiktokAccountAdvertiser: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/advertisers/assign", {"q": ["advertiser_id", "profile_username"], "b": ["asset_type", "asset_id", "advertiser_id", "profile_username", "idempotency_key"]}],
  unassignTiktokAdsBusinessCenterTiktokAccountAdvertiser: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/advertisers/unassign", {"q": ["advertiser_id", "profile_username"], "b": ["asset_id", "asset_type", "advertiser_id", "profile_username", "idempotency_key", "confirm"]}],
  getTiktokAdsBusinessCenterTiktokAccountAuthorizationUrl: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/authorization-url", {"q": ["advertiser_id", "profile_username"], "b": ["is_ads_only_mode", "advertiser_id", "profile_username"]}],
  linkTiktokAdsBusinessCenterTiktokAccount: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/link", {"q": ["advertiser_id", "profile_username"], "b": ["linking_method", "permission_level", "permission_detail", "tt_account_handle", "asset_id", "advertiser_id", "profile_username", "idempotency_key"]}],
  unlinkTiktokAdsBusinessCenterTiktokAccount: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/tiktok-accounts/unlink", {"q": ["advertiser_id", "profile_username"], "b": ["asset_ids", "advertiser_id", "profile_username", "idempotency_key", "confirm"]}],
  listTiktokAdsBusinessCenterTransactions: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/transactions", {"q": ["advertiser_id", "profile_username", "transaction_level", "filtering", "page", "page_size", "start_date", "end_date"]}],
  transferTiktokAdsBusinessCenterFunds: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/transfer", {"q": ["advertiser_id", "profile_username"], "b": ["transfer_level", "advertiser_id", "payment_portfolio_id", "transfer_type", "amount_info", "cash_amount", "grant_amount", "request_id", "profile_username", "confirm", "idempotency_key"]}],
  checkTiktokAdsBusinessCenterUnionpay: ["GET", "/uploadposts/ads/tiktok/business-centers/{bc_id}/unionpay/check", {"q": ["advertiser_id", "profile_username", "license_no"]}],
  submitTiktokAdsBusinessCenterUnionpay: ["POST", "/uploadposts/ads/tiktok/business-centers/{bc_id}/unionpay/submit", {"q": ["advertiser_id", "profile_username"], "b": ["representative_name", "representative_document_type", "representative_id", "unionpay_account", "representative_phone_number", "advertiser_id", "profile_username", "idempotency_key"]}],
  getTiktokAdsTerms: ["GET", "/uploadposts/ads/tiktok/terms", {"q": ["advertiser_id", "profile_username", "lang", "term_type"]}],
  signTiktokAdsTerms: ["POST", "/uploadposts/ads/tiktok/terms/sign", {"q": ["advertiser_id", "profile_username"], "b": ["term_type", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  getTiktokAdsTermsStatus: ["GET", "/uploadposts/ads/tiktok/terms/status", {"q": ["advertiser_id", "profile_username", "term_type"]}],
  getTiktokAdsUser: ["GET", "/uploadposts/ads/tiktok/user", {"q": ["advertiser_id", "profile_username"]}],
  listTiktokAdsBlockedWords: ["GET", "/uploadposts/ads/tiktok/blocked-words", {"q": ["advertiser_id", "profile_username", "page_info"]}],
  createTiktokAdsBlockedWords: ["POST", "/uploadposts/ads/tiktok/blocked-words", {"q": ["advertiser_id", "profile_username"], "b": ["blocked_words", "advertiser_id", "profile_username", "idempotency_key"]}],
  updateTiktokAdsBlockedWord: ["PATCH", "/uploadposts/ads/tiktok/blocked-words", {"q": ["advertiser_id", "profile_username"], "b": ["old_word", "new_word", "advertiser_id", "profile_username", "idempotency_key"]}],
  checkTiktokAdsBlockedWords: ["GET", "/uploadposts/ads/tiktok/blocked-words/check", {"q": ["advertiser_id", "profile_username", "blocked_words"]}],
  deleteTiktokAdsBlockedWords: ["POST", "/uploadposts/ads/tiktok/blocked-words/delete", {"q": ["advertiser_id", "profile_username"], "b": ["blocked_words", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  createTiktokAdsBlockedWordExport: ["POST", "/uploadposts/ads/tiktok/blocked-words/exports", {"q": ["advertiser_id", "profile_username"], "b": ["blocked_words", "lang", "advertiser_id", "profile_username"]}],
  getTiktokAdsBlockedWordExport: ["GET", "/uploadposts/ads/tiktok/blocked-words/exports/{task_id}", {"q": ["advertiser_id", "profile_username"]}],
  downloadTiktokAdsBlockedWordExport: ["GET", "/uploadposts/ads/tiktok/blocked-words/exports/{task_id}/download", {"q": ["advertiser_id", "profile_username"], "raw": "text"}],
  listTiktokAdsAdComments: ["GET", "/uploadposts/ads/tiktok/comments", {"q": ["advertiser_id", "profile_username", "comment_type", "search_field", "search_value", "sort_field", "sort_type", "start_time", "end_time", "page_size", "page"]}],
  deleteTiktokAdsAdComment: ["POST", "/uploadposts/ads/tiktok/comments/delete", {"q": ["advertiser_id", "profile_username"], "b": ["ad_id", "tiktok_item_id", "comment_id", "identity_type", "identity_id", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  createTiktokAdsAdCommentExport: ["POST", "/uploadposts/ads/tiktok/comments/exports", {"q": ["advertiser_id", "profile_username"], "b": ["comment_status", "comment_type", "search_field", "search_value", "comment_ids", "sort_field", "sort_type", "start_time", "end_time", "lang", "advertiser_id", "profile_username"]}],
  getTiktokAdsAdCommentExport: ["GET", "/uploadposts/ads/tiktok/comments/exports/{task_id}", {"q": ["advertiser_id", "profile_username"]}],
  downloadTiktokAdsAdCommentExport: ["GET", "/uploadposts/ads/tiktok/comments/exports/{task_id}/download", {"q": ["advertiser_id", "profile_username"], "raw": "text"}],
  listTiktokAdsRelatedAdComments: ["GET", "/uploadposts/ads/tiktok/comments/related", {"q": ["advertiser_id", "profile_username", "comment_id", "comment_type", "original_comment_id", "page_size", "page"]}],
  replyTiktokAdsToAdComment: ["POST", "/uploadposts/ads/tiktok/comments/reply", {"q": ["advertiser_id", "profile_username"], "b": ["ad_id", "tiktok_item_id", "comment_id", "comment_type", "text", "identity_type", "identity_id", "advertiser_id", "profile_username", "idempotency_key"]}],
  updateTiktokAdsAdCommentStatus: ["POST", "/uploadposts/ads/tiktok/comments/status", {"q": ["advertiser_id", "profile_username"], "b": ["comment_ids", "operation", "advertiser_id", "profile_username", "idempotency_key"]}],
  listTiktokAdsLeadFormLibraries: ["GET", "/uploadposts/ads/tiktok/lead-forms/libraries", {"q": ["advertiser_id", "profile_username", "page", "page_size"]}],
  transferTiktokAdsLeadsToBusinessCenter: ["POST", "/uploadposts/ads/tiktok/lead-forms/libraries/transfer", {"q": ["advertiser_id", "profile_username"], "b": ["bc_id", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  getTiktokAdsLeadFormFields: ["GET", "/uploadposts/ads/tiktok/lead-forms/{page_id}/fields", {"q": ["advertiser_id", "profile_username"]}],
  getTiktokAdsLead: ["GET", "/uploadposts/ads/tiktok/leads", {"q": ["advertiser_id", "profile_username", "lead_source", "library_id", "page_id"]}],
  getTiktokAdsLeadFields: ["GET", "/uploadposts/ads/tiktok/leads/fields", {"q": ["advertiser_id", "profile_username", "lead_source", "library_id", "page_id"]}],
  createTiktokAdsLeadDownloadTask: ["POST", "/uploadposts/ads/tiktok/leads/tasks", {"q": ["advertiser_id", "profile_username"], "b": ["library_id", "ad_id", "page_id", "task_id", "advertiser_id", "profile_username", "lead_region"]}],
  getTiktokAdsLeadDownloadTask: ["GET", "/uploadposts/ads/tiktok/leads/tasks/{task_id}", {"q": ["advertiser_id", "profile_username", "library_id", "ad_id", "page_id", "lead_region"]}],
  downloadTiktokAdsLeads: ["GET", "/uploadposts/ads/tiktok/leads/tasks/{task_id}/download", {"q": ["advertiser_id", "profile_username", "library_id", "lead_region"], "raw": "binary"}],
  getTiktokAdsTestLead: ["GET", "/uploadposts/ads/tiktok/leads/test", {"q": ["advertiser_id", "profile_username", "lead_source", "library_id", "page_id"]}],
  createTiktokAdsTestLead: ["POST", "/uploadposts/ads/tiktok/leads/test", {"q": ["advertiser_id", "profile_username"], "b": ["lead_source", "library_id", "page_id", "advertiser_id", "profile_username"]}],
  deleteTiktokAdsTestLead: ["POST", "/uploadposts/ads/tiktok/leads/test/delete", {"q": ["advertiser_id", "profile_username"], "b": ["library_id", "lead_id", "advertiser_id", "profile_username", "confirm"]}],
  listTiktokAdsRules: ["GET", "/uploadposts/ads/tiktok/rules", {"q": ["advertiser_id", "profile_username", "filtering", "tzone", "page", "page_size", "rule_ids"]}],
  createTiktokAdsRules: ["POST", "/uploadposts/ads/tiktok/rules", {"q": ["advertiser_id", "profile_username"], "b": ["rules", "lang", "advertiser_id", "profile_username", "idempotency_key"]}],
  updateTiktokAdsRules: ["PATCH", "/uploadposts/ads/tiktok/rules", {"q": ["advertiser_id", "profile_username"], "b": ["rules", "lang", "advertiser_id", "profile_username", "idempotency_key"]}],
  bindTiktokAdsRules: ["POST", "/uploadposts/ads/tiktok/rules/bind", {"q": ["advertiser_id", "profile_username"], "b": ["bind_info", "lang", "advertiser_id", "profile_username", "idempotency_key"]}],
  listTiktokAdsRuleResults: ["GET", "/uploadposts/ads/tiktok/rules/results", {"q": ["advertiser_id", "profile_username", "filtering", "page", "page_size", "lang"]}],
  getTiktokAdsRuleResult: ["GET", "/uploadposts/ads/tiktok/rules/results/{result_id}", {"q": ["advertiser_id", "profile_username", "lang", "rule_id", "result_detail"]}],
  updateTiktokAdsRuleStatus: ["POST", "/uploadposts/ads/tiktok/rules/status", {"q": ["advertiser_id", "profile_username"], "b": ["rule_ids", "operate_type", "lang", "advertiser_id", "profile_username", "confirm", "idempotency_key"]}],
  listTiktokAdsWelcomeMessages: ["GET", "/uploadposts/ads/tiktok/welcome-messages", {"q": ["advertiser_id", "profile_username", "auto_message_type", "auto_message_id", "page", "page_size"]}],
  createTiktokAdsWelcomeMessage: ["POST", "/uploadposts/ads/tiktok/welcome-messages", {"q": ["advertiser_id", "profile_username"], "b": ["auto_message_type", "welcome_message", "advertiser_id", "profile_username", "idempotency_key"]}],
  getPhoneNumbersConfig: ["GET", "/uploadposts/phone-numbers/config", {}],
  listPhoneNumberCountries: ["GET", "/uploadposts/phone-numbers/countries", {}],
  searchAvailablePhoneNumbers: ["GET", "/uploadposts/phone-numbers/available", {"q": ["country", "number_type", "area_code", "locality", "contains", "sms", "limit"]}],
  purchasePhoneNumber: ["POST", "/uploadposts/phone-numbers/purchase", {"b": ["profile_username", "country", "number_type", "phone_number", "area_code", "purchase_intent_id", "end_user", "accept_terms", "terms_version", "immediate_start_consent"]}],
  getPhoneNumberKycFields: ["GET", "/uploadposts/phone-numbers/kyc", {"q": ["country", "number_type"]}],
  submitPhoneNumberKyc: ["POST", "/uploadposts/phone-numbers/kyc", {"b": ["profile_username", "country", "number_type", "phone_number", "area_code", "purchase_intent_id", "end_user", "accept_terms", "terms_version", "immediate_start_consent", "values", "documents"]}],
  listPhoneNumbers: ["GET", "/uploadposts/phone-numbers", {"q": ["status", "profile_username"]}],
  getPhoneNumber: ["GET", "/uploadposts/phone-numbers/{number_id}", {}],
  releasePhoneNumber: ["DELETE", "/uploadposts/phone-numbers/{number_id}", {"q": ["confirm"]}],
  updatePhoneNumberVoice: ["PATCH", "/uploadposts/phone-numbers/{number_id}/voice", {"b": ["forward_to", "voicemail_enabled", "voicemail_greeting", "recording_enabled", "transcription_enabled", "transcription_language"]}],
  sendPhoneNumberSms: ["POST", "/uploadposts/phone-numbers/{number_id}/sms", {"b": ["to", "text"]}],
  listPhoneNumberMessages: ["GET", "/uploadposts/phone-numbers/{number_id}/messages", {"q": ["limit", "before"]}],
  listPhoneNumberCalls: ["GET", "/uploadposts/phone-numbers/{number_id}/calls", {"q": ["limit", "before"]}],
  listPhoneNumberCodes: ["GET", "/uploadposts/phone-numbers/{number_id}/codes", {"q": ["since"]}],
  preparePhoneNumberWhatsapp: ["POST", "/uploadposts/phone-numbers/{number_id}/whatsapp/prepare", {"b": ["language"]}],
  getPhoneNumberPortOutInfo: ["GET", "/uploadposts/phone-numbers/{number_id}/port-out", {}],
  getPhoneNumbersUsage: ["GET", "/uploadposts/phone-numbers/usage", {"q": ["from", "to"]}],
  getPhoneNumberKycRemediation: ["GET", "/uploadposts/phone-numbers/{number_id}/remediate", {}],
  remediatePhoneNumberKyc: ["POST", "/uploadposts/phone-numbers/{number_id}/remediate", {"b": ["values", "documents", "end_user", "phone_number"]}],
  replyPhoneNumberKycReviewer: ["POST", "/uploadposts/phone-numbers/{number_id}/remediate/reply", {"b": ["text", "attachments"]}],
  listPhoneNumberKycLinks: ["GET", "/uploadposts/phone-numbers/kyc/share", {}],
  createPhoneNumberKycLink: ["POST", "/uploadposts/phone-numbers/kyc/share", {"b": ["profile_username", "country", "number_type", "phone_number", "branding", "redirect_url", "language"]}],
  revokePhoneNumberKycLink: ["DELETE", "/uploadposts/phone-numbers/kyc/share/{link_id}", {}],
  startPinterestAdsConnection: ["POST", "/uploadposts/ads/pinterest/connect", {"b": ["profile_username", "redirect_url"]}],
  listPinterestAdsGrantAccounts: ["GET", "/uploadposts/ads/pinterest/grants/{grant_id}/ad-accounts", {}],
  listPinterestAdsAccounts: ["GET", "/uploadposts/ads/pinterest/accounts", {}],
  connectPinterestAdsAccount: ["POST", "/uploadposts/ads/pinterest/accounts", {"b": ["grant_id", "ad_account_id", "profile_username", "default"]}],
  disconnectPinterestAdsAccount: ["DELETE", "/uploadposts/ads/pinterest/accounts/{ad_account_id}", {"q": ["profile_username"]}],
  getPinterestAdsAccount: ["GET", "/uploadposts/ads/pinterest/account", {"q": ["ad_account_id", "profile_username"]}],
  listPinterestCampaigns: ["GET", "/uploadposts/ads/pinterest/campaigns", {"q": ["ad_account_id", "profile_username", "campaign_ids", "entity_statuses", "page_size", "order", "bookmark"]}],
  createPinterestCampaigns: ["POST", "/uploadposts/ads/pinterest/campaigns", {"q": ["ad_account_id"], "b": ["items", "profile_username"]}],
  updatePinterestCampaign: ["PATCH", "/uploadposts/ads/pinterest/campaigns/{campaign_id}", {"q": ["ad_account_id", "profile_username"]}],
  pausePinterestCampaign: ["POST", "/uploadposts/ads/pinterest/campaigns/{campaign_id}/pause", {"q": ["ad_account_id", "profile_username"]}],
  resumePinterestCampaign: ["POST", "/uploadposts/ads/pinterest/campaigns/{campaign_id}/resume", {"q": ["ad_account_id", "profile_username"]}],
  archivePinterestCampaign: ["POST", "/uploadposts/ads/pinterest/campaigns/{campaign_id}/archive", {"q": ["ad_account_id", "profile_username"]}],
  listPinterestAdGroups: ["GET", "/uploadposts/ads/pinterest/ad-groups", {"q": ["ad_account_id", "profile_username", "campaign_ids", "ad_group_ids", "entity_statuses", "page_size", "order", "bookmark", "translate_interests_to_names"]}],
  createPinterestAdGroups: ["POST", "/uploadposts/ads/pinterest/ad-groups", {"q": ["ad_account_id"], "b": ["items", "profile_username"]}],
  updatePinterestAdGroup: ["PATCH", "/uploadposts/ads/pinterest/ad-groups/{ad_group_id}", {"q": ["ad_account_id", "profile_username"]}],
  pausePinterestAdGroup: ["POST", "/uploadposts/ads/pinterest/ad-groups/{ad_group_id}/pause", {"q": ["ad_account_id", "profile_username"]}],
  resumePinterestAdGroup: ["POST", "/uploadposts/ads/pinterest/ad-groups/{ad_group_id}/resume", {"q": ["ad_account_id", "profile_username"]}],
  archivePinterestAdGroup: ["POST", "/uploadposts/ads/pinterest/ad-groups/{ad_group_id}/archive", {"q": ["ad_account_id", "profile_username"]}],
  listPinterestAds: ["GET", "/uploadposts/ads/pinterest/ads", {"q": ["ad_account_id", "profile_username", "campaign_ids", "ad_group_ids", "ad_ids", "entity_statuses", "page_size", "order", "bookmark"]}],
  createPinterestAds: ["POST", "/uploadposts/ads/pinterest/ads", {"q": ["ad_account_id"], "b": ["items", "profile_username"]}],
  updatePinterestAd: ["PATCH", "/uploadposts/ads/pinterest/ads/{ad_id}", {"q": ["ad_account_id", "profile_username"]}],
  pausePinterestAd: ["POST", "/uploadposts/ads/pinterest/ads/{ad_id}/pause", {"q": ["ad_account_id", "profile_username"]}],
  resumePinterestAd: ["POST", "/uploadposts/ads/pinterest/ads/{ad_id}/resume", {"q": ["ad_account_id", "profile_username"]}],
  archivePinterestAd: ["POST", "/uploadposts/ads/pinterest/ads/{ad_id}/archive", {"q": ["ad_account_id", "profile_username"]}],
  getPinterestAdsInsights: ["GET", "/uploadposts/ads/pinterest/insights", {"q": ["ad_account_id", "profile_username", "level", "ids", "start_date", "end_date", "granularity", "columns", "refresh"]}],
  listPinterestAdsPins: ["GET", "/uploadposts/ads/pinterest/pins", {"q": ["ad_account_id", "profile_username", "page_size", "bookmark"]}],
  describePinterestAdsApi: ["GET", "/uploadposts/ads/pinterest/api", {}],
  getPinterestAdsApi: ["GET", "/uploadposts/ads/pinterest/api/{endpoint}", {"q": ["ad_account_id", "profile_username", "refresh"]}],
  postPinterestAdsApi: ["POST", "/uploadposts/ads/pinterest/api/{endpoint}", {"q": ["ad_account_id", "profile_username"]}],
  patchPinterestAdsApi: ["PATCH", "/uploadposts/ads/pinterest/api/{endpoint}", {"q": ["ad_account_id", "profile_username"]}],
  deletePinterestAdsApi: ["DELETE", "/uploadposts/ads/pinterest/api/{endpoint}", {"q": ["ad_account_id", "profile_username", "confirm"]}],
  startXAdsConnection: ["POST", "/uploadposts/ads/x/connect", {"b": ["profile_username", "redirect_url"]}],
  listXAdsGrantAccounts: ["GET", "/uploadposts/ads/x/grants/{grant_id}/accounts", {}],
  listXAdsAccounts: ["GET", "/uploadposts/ads/x/accounts", {}],
  connectXAdsAccount: ["POST", "/uploadposts/ads/x/accounts", {"b": ["grant_id", "account_id", "profile_username", "default"]}],
  disconnectXAdsAccount: ["DELETE", "/uploadposts/ads/x/accounts/{account_id}", {"q": ["profile_username"]}],
  getXAdsAccount: ["GET", "/uploadposts/ads/x/account", {"q": ["account_id", "profile_username"]}],
  getXAdsAccountAccess: ["GET", "/uploadposts/ads/x/account/access", {"q": ["account_id", "profile_username"]}],
  listXAdsFundingInstruments: ["GET", "/uploadposts/ads/x/funding-instruments", {"q": ["account_id", "profile_username", "ids", "sort_by", "with_deleted", "page_size", "page_token"]}],
  listXAdsPromotableUsers: ["GET", "/uploadposts/ads/x/promotable-users", {"q": ["account_id", "profile_username", "ids", "sort_by", "with_deleted", "page_size", "page_token"]}],
  listXAdsCampaigns: ["GET", "/uploadposts/ads/x/campaigns", {"q": ["account_id", "profile_username", "ids", "funding_instrument_id", "name", "sort_by", "with_deleted", "with_draft", "page_size", "page_token"]}],
  createXAdsCampaign: ["POST", "/uploadposts/ads/x/campaigns", {"q": ["account_id", "profile_username"], "b": ["funding_instrument_id", "name", "total_budget_amount_local_micro", "purchase_order_number", "budget_optimization", "status", "idempotency_key"]}],
  getXAdsCampaign: ["GET", "/uploadposts/ads/x/campaigns/{campaign_id}", {"q": ["account_id", "profile_username", "with_deleted"]}],
  updateXAdsCampaign: ["PATCH", "/uploadposts/ads/x/campaigns/{campaign_id}", {"q": ["account_id", "profile_username"], "b": ["name", "daily_budget_amount_local_micro", "total_budget_amount_local_micro", "purchase_order_number", "budget_optimization", "status", "idempotency_key"]}],
  deleteXAdsCampaign: ["DELETE", "/uploadposts/ads/x/campaigns/{campaign_id}", {"q": ["account_id", "profile_username"], "b": ["confirm"]}],
  pauseXAdsCampaign: ["POST", "/uploadposts/ads/x/campaigns/{campaign_id}/pause", {"q": ["account_id", "profile_username"], "b": ["idempotency_key"]}],
  resumeXAdsCampaign: ["POST", "/uploadposts/ads/x/campaigns/{campaign_id}/resume", {"q": ["account_id", "profile_username"], "b": ["idempotency_key"]}],
  listXAdsLineItems: ["GET", "/uploadposts/ads/x/line-items", {"q": ["account_id", "profile_username", "ids", "campaign_id", "funding_instrument_id", "name", "sort_by", "with_deleted", "with_draft", "page_size", "page_token"]}],
  createXAdsLineItem: ["POST", "/uploadposts/ads/x/line-items", {"q": ["account_id", "profile_username"], "b": ["campaign_id", "objective", "placements", "product_type", "primary_web_event_tag", "standard_delivery", "name", "daily_budget_amount_local_micro", "total_budget_amount_local_micro", "start_time", "end_time", "bid_strategy", "bid_amount_local_micro", "goal", "pay_by", "audience_expansion", "frequency_cap", "duration_in_days", "categories", "advertiser_domain", "advertiser_user_id", "android_app_store_identifier", "ios_app_store_identifier", "status", "idempotency_key"]}],
  getXAdsLineItem: ["GET", "/uploadposts/ads/x/line-items/{line_item_id}", {"q": ["account_id", "profile_username", "with_deleted"]}],
  updateXAdsLineItem: ["PATCH", "/uploadposts/ads/x/line-items/{line_item_id}", {"q": ["account_id", "profile_username"], "b": ["name", "daily_budget_amount_local_micro", "total_budget_amount_local_micro", "start_time", "end_time", "bid_strategy", "bid_amount_local_micro", "goal", "pay_by", "audience_expansion", "frequency_cap", "duration_in_days", "categories", "advertiser_domain", "advertiser_user_id", "android_app_store_identifier", "ios_app_store_identifier", "status", "idempotency_key"]}],
  deleteXAdsLineItem: ["DELETE", "/uploadposts/ads/x/line-items/{line_item_id}", {"q": ["account_id", "profile_username"], "b": ["confirm"]}],
  pauseXAdsLineItem: ["POST", "/uploadposts/ads/x/line-items/{line_item_id}/pause", {"q": ["account_id", "profile_username"], "b": ["idempotency_key"]}],
  resumeXAdsLineItem: ["POST", "/uploadposts/ads/x/line-items/{line_item_id}/resume", {"q": ["account_id", "profile_username"], "b": ["idempotency_key"]}],
  listXAdsPromotedPosts: ["GET", "/uploadposts/ads/x/promoted-posts", {"q": ["account_id", "profile_username", "ids", "line_item_id", "sort_by", "with_deleted", "page_size", "page_token"]}],
  createXAdsPromotedPosts: ["POST", "/uploadposts/ads/x/promoted-posts", {"q": ["account_id", "profile_username"], "b": ["line_item_id", "post_id", "post_ids", "idempotency_key"]}],
  deleteXAdsPromotedPost: ["DELETE", "/uploadposts/ads/x/promoted-posts/{promoted_post_id}", {"q": ["account_id", "profile_username"], "b": ["confirm"]}],
  listXAdsPosts: ["GET", "/uploadposts/ads/x/posts", {"q": ["account_id", "profile_username", "type", "ids", "x_user_id", "name", "include_mentions_and_replies", "page_size", "page_token"]}],
  createXAdsPost: ["POST", "/uploadposts/ads/x/posts", {"q": ["account_id", "profile_username"], "b": ["text", "promoted_only", "as_user_id", "media_keys", "card_uri", "name", "conversation_settings", "video_title", "video_description", "video_cta", "video_cta_value", "idempotency_key"]}],
  boostXPost: ["POST", "/uploadposts/ads/x/boost", {"q": ["account_id", "profile_username"], "b": ["post_id", "post_ids", "name", "daily_budget_amount_local_micro", "total_budget_amount_local_micro", "end_time", "start_time", "objective", "placements", "targeting", "bid_strategy", "bid_amount_local_micro", "goal", "pay_by", "audience_expansion", "frequency_cap", "duration_in_days", "advertiser_domain", "funding_instrument_id", "status", "idempotency_key"]}],
  listXAdsTargeting: ["GET", "/uploadposts/ads/x/targeting", {"q": ["account_id", "profile_username", "line_item_id", "ids", "lang", "sort_by", "with_deleted", "page_size", "page_token"]}],
  addXAdsTargeting: ["POST", "/uploadposts/ads/x/targeting", {"q": ["account_id", "profile_username"], "b": ["line_item_id", "criteria", "targeting_type", "targeting_value", "operator_type", "idempotency_key"]}],
  deleteXAdsTargeting: ["DELETE", "/uploadposts/ads/x/targeting/{targeting_id}", {"q": ["account_id", "profile_username"], "b": ["confirm"]}],
  listXAdsTargetingOptions: ["GET", "/uploadposts/ads/x/targeting/options/{kind}", {"q": ["account_id", "profile_username", "q", "country_code", "location_type", "event_types", "country_codes", "start_time", "end_time", "conversation_type", "lang", "page_size", "page_token"]}],
  getXAdsInsights: ["GET", "/uploadposts/ads/x/insights", {"q": ["account_id", "profile_username", "entity", "entity_ids", "start", "end", "granularity", "placement", "metric_groups"]}],
  listXAdsAudiences: ["GET", "/uploadposts/ads/x/audiences", {"q": ["account_id", "profile_username", "ids", "name", "permission_scope", "sort_by", "with_deleted", "page_size", "page_token"]}],
  createXAdsAudience: ["POST", "/uploadposts/ads/x/audiences", {"q": ["account_id", "profile_username"], "b": ["name", "description", "idempotency_key"]}],
  getXAdsAudience: ["GET", "/uploadposts/ads/x/audiences/{audience_id}", {"q": ["account_id", "profile_username"]}],
  deleteXAdsAudience: ["DELETE", "/uploadposts/ads/x/audiences/{audience_id}", {"q": ["account_id", "profile_username"], "b": ["confirm"]}],
  updateXAdsAudienceUsers: ["POST", "/uploadposts/ads/x/audiences/{audience_id}/users", {"q": ["account_id", "profile_username"], "b": ["operation", "users", "effective_at", "expires_at", "idempotency_key"]}],
  listXAdsLeadForms: ["GET", "/uploadposts/ads/x/lead-forms", {"q": ["account_id", "profile_username", "with_deleted", "page_size", "page_token"]}],
  getXAdsLeadForm: ["GET", "/uploadposts/ads/x/lead-forms/{lead_form_id}", {"q": ["account_id", "profile_username", "with_deleted"]}],
  startLinkedinAdsConnection: ["POST", "/uploadposts/ads/linkedin/connect", {"b": ["profile_username", "redirect_url"]}],
  listLinkedinAdsGrantAccounts: ["GET", "/uploadposts/ads/linkedin/grants/{grant_id}/accounts", {}],
  listLinkedinAdsAccounts: ["GET", "/uploadposts/ads/linkedin/accounts", {}],
  connectLinkedinAdsAccount: ["POST", "/uploadposts/ads/linkedin/accounts", {"b": ["grant_id", "account_id", "profile_username", "default"]}],
  disconnectLinkedinAdsAccount: ["DELETE", "/uploadposts/ads/linkedin/accounts/{account_id}", {"q": ["profile_username"]}],
  getLinkedinAdsAccount: ["GET", "/uploadposts/ads/linkedin/account", {"q": ["account_id", "profile_username"]}],
  updateLinkedinAdsAccount: ["PATCH", "/uploadposts/ads/linkedin/account", {"q": ["account_id", "profile_username"], "b": ["name", "notifiedOnCampaignOptimization", "notifiedOnCreativeApproval", "notifiedOnCreativeRejection", "notifiedOnEndOfCampaign", "notifiedOnNewFeaturesEnabled"], "k": 1}],
  listLinkedinAdsAccountUsers: ["GET", "/uploadposts/ads/linkedin/account/users", {"q": ["account_id", "profile_username", "start", "count"]}],
  setLinkedinAdsAccountUser: ["POST", "/uploadposts/ads/linkedin/account/users", {"q": ["account_id", "profile_username"], "b": ["member_id", "role"]}],
  removeLinkedinAdsAccountUser: ["DELETE", "/uploadposts/ads/linkedin/account/users/{member_id}", {"q": ["account_id", "profile_username", "confirm"]}],
  listLinkedinAdsCampaignGroups: ["GET", "/uploadposts/ads/linkedin/campaign-groups", {"q": ["account_id", "profile_username", "status", "ids", "page_size", "page_token", "sort_order", "test", "name"]}],
  createLinkedinAdsCampaignGroup: ["POST", "/uploadposts/ads/linkedin/campaign-groups", {"q": ["account_id", "profile_username"], "b": ["name", "runSchedule", "totalBudget", "status", "idempotency_key", "dailyBudget", "objectiveType", "budgetOptimization", "buyingType", "billingReference", "billingParentReference", "beneficiaryReference"], "k": 1}],
  getLinkedinAdsCampaignGroup: ["GET", "/uploadposts/ads/linkedin/campaign-groups/{object_id}", {"q": ["account_id", "profile_username"]}],
  updateLinkedinAdsCampaignGroup: ["PATCH", "/uploadposts/ads/linkedin/campaign-groups/{object_id}", {"q": ["account_id", "profile_username"], "b": ["set", "idempotency_key", "name", "runSchedule", "totalBudget", "dailyBudget", "status", "budgetOptimization"], "k": 1}],
  deleteLinkedinAdsCampaignGroup: ["DELETE", "/uploadposts/ads/linkedin/campaign-groups/{object_id}", {"q": ["account_id", "profile_username", "confirm"]}],
  pauseLinkedinAdsCampaignGroup: ["POST", "/uploadposts/ads/linkedin/campaign-groups/{object_id}/pause", {"q": ["account_id", "profile_username"]}],
  resumeLinkedinAdsCampaignGroup: ["POST", "/uploadposts/ads/linkedin/campaign-groups/{object_id}/resume", {"q": ["account_id", "profile_username"]}],
  archiveLinkedinAdsCampaignGroup: ["POST", "/uploadposts/ads/linkedin/campaign-groups/{object_id}/archive", {"q": ["account_id", "profile_username"]}],
  getLinkedinAdsCampaignGroupInsights: ["GET", "/uploadposts/ads/linkedin/campaign-groups/{object_id}/insights", {"q": ["account_id", "profile_username", "start_date", "end_date", "granularity", "breakdown", "metrics"]}],
  listLinkedinAdsCampaigns: ["GET", "/uploadposts/ads/linkedin/campaigns", {"q": ["account_id", "profile_username", "status", "ids", "page_size", "page_token", "sort_order", "test", "campaign_group_id", "type", "name"]}],
  createLinkedinAdsCampaign: ["POST", "/uploadposts/ads/linkedin/campaigns", {"q": ["account_id", "profile_username"], "b": ["campaignGroup", "name", "type", "costType", "unitCost", "dailyBudget", "locale", "targetingCriteria", "offsiteDeliveryEnabled", "politicalIntent", "status", "idempotency_key", "totalBudget", "objectiveType", "optimizationTargetType", "runSchedule", "campaign_group_id", "audienceExpansionEnabled", "creativeSelection", "format", "pacingStrategy", "associatedEntity", "offsitePreferences", "connectedTelevisionOnly", "storyDeliveryEnabled"], "k": 1}],
  getLinkedinAdsCampaign: ["GET", "/uploadposts/ads/linkedin/campaigns/{object_id}", {"q": ["account_id", "profile_username"]}],
  updateLinkedinAdsCampaign: ["PATCH", "/uploadposts/ads/linkedin/campaigns/{object_id}", {"q": ["account_id", "profile_username"], "b": ["set", "idempotency_key", "name", "campaignGroup", "unitCost", "dailyBudget", "totalBudget", "runSchedule", "targetingCriteria", "status", "objectiveType", "costType", "optimizationTargetType", "politicalIntent", "locale", "offsiteDeliveryEnabled", "audienceExpansionEnabled", "creativeSelection", "pacingStrategy", "offsitePreferences", "connectedTelevisionOnly"], "k": 1}],
  deleteLinkedinAdsCampaign: ["DELETE", "/uploadposts/ads/linkedin/campaigns/{object_id}", {"q": ["account_id", "profile_username", "confirm"]}],
  pauseLinkedinAdsCampaign: ["POST", "/uploadposts/ads/linkedin/campaigns/{object_id}/pause", {"q": ["account_id", "profile_username"]}],
  resumeLinkedinAdsCampaign: ["POST", "/uploadposts/ads/linkedin/campaigns/{object_id}/resume", {"q": ["account_id", "profile_username"]}],
  archiveLinkedinAdsCampaign: ["POST", "/uploadposts/ads/linkedin/campaigns/{object_id}/archive", {"q": ["account_id", "profile_username"]}],
  getLinkedinAdsCampaignInsights: ["GET", "/uploadposts/ads/linkedin/campaigns/{object_id}/insights", {"q": ["account_id", "profile_username", "start_date", "end_date", "granularity", "breakdown", "metrics"]}],
  listLinkedinAdsCreatives: ["GET", "/uploadposts/ads/linkedin/creatives", {"q": ["account_id", "profile_username", "status", "ids", "page_size", "page_token", "sort_order", "test", "campaign_id"]}],
  createLinkedinAdsCreative: ["POST", "/uploadposts/ads/linkedin/creatives", {"q": ["account_id", "profile_username"], "b": ["campaign", "name", "content", "intendedStatus", "idempotency_key", "campaign_id", "leadgenCallToAction"], "k": 1}],
  getLinkedinAdsCreative: ["GET", "/uploadposts/ads/linkedin/creatives/{object_id}", {"q": ["account_id", "profile_username"]}],
  updateLinkedinAdsCreative: ["PATCH", "/uploadposts/ads/linkedin/creatives/{object_id}", {"q": ["account_id", "profile_username"], "b": ["set", "idempotency_key", "name", "content", "intendedStatus", "leadgenCallToAction"], "k": 1}],
  deleteLinkedinAdsCreative: ["DELETE", "/uploadposts/ads/linkedin/creatives/{object_id}", {"q": ["account_id", "profile_username", "confirm"]}],
  pauseLinkedinAdsCreative: ["POST", "/uploadposts/ads/linkedin/creatives/{object_id}/pause", {"q": ["account_id", "profile_username"]}],
  resumeLinkedinAdsCreative: ["POST", "/uploadposts/ads/linkedin/creatives/{object_id}/resume", {"q": ["account_id", "profile_username"]}],
  archiveLinkedinAdsCreative: ["POST", "/uploadposts/ads/linkedin/creatives/{object_id}/archive", {"q": ["account_id", "profile_username"]}],
  getLinkedinAdsCreativeInsights: ["GET", "/uploadposts/ads/linkedin/creatives/{object_id}/insights", {"q": ["account_id", "profile_username", "start_date", "end_date", "granularity", "breakdown", "metrics"]}],
  boostLinkedinAdsPost: ["POST", "/uploadposts/ads/linkedin/boost", {"q": ["account_id", "profile_username"], "b": ["post_urn", "name", "daily_budget", "total_budget", "unit_cost", "targeting_criteria", "political_intent", "campaign_group_id", "objective_type", "cost_type", "optimization_target_type", "run_schedule", "locale", "offsite_delivery_enabled", "leadgen_call_to_action", "status", "idempotency_key"]}],
  getLinkedinAdsInsights: ["GET", "/uploadposts/ads/linkedin/insights", {"q": ["account_id", "profile_username", "level", "ids", "start_date", "end_date", "granularity", "breakdown", "metrics", "campaign_id"]}],
  listLinkedinAdsTargetingFacets: ["GET", "/uploadposts/ads/linkedin/targeting/facets", {"q": ["account_id", "profile_username"]}],
  searchLinkedinAdsTargetingEntities: ["GET", "/uploadposts/ads/linkedin/targeting/entities", {"q": ["account_id", "profile_username", "facet", "query", "language", "country", "start", "count"]}],
  countLinkedinAdsAudience: ["POST", "/uploadposts/ads/linkedin/targeting/audience-count", {"q": ["account_id", "profile_username"], "b": ["targeting_criteria"]}],
  getLinkedinAdsBudgetPricing: ["POST", "/uploadposts/ads/linkedin/budget-pricing", {"q": ["account_id", "profile_username"], "b": ["targeting_criteria", "bid_type", "campaign_type", "match_type", "daily_budget", "objective_type", "optimization_target_type"]}],
  listLinkedinAdsPages: ["GET", "/uploadposts/ads/linkedin/pages", {"q": ["account_id", "profile_username"]}],
  listLinkedinAdsPagePosts: ["GET", "/uploadposts/ads/linkedin/pages/{organization_id}/posts", {"q": ["account_id", "profile_username", "start", "count"]}],
  createLinkedinAdsPost: ["POST", "/uploadposts/ads/linkedin/posts", {"q": ["account_id", "profile_username"], "b": ["organization_id", "commentary", "content", "idempotency_key", "disable_reshare"]}],
  uploadLinkedinAdsImage: ["POST", "/uploadposts/ads/linkedin/images", {"q": ["account_id", "profile_username"], "b": ["organization_id", "image_url", "name", "file"], "f": ["file"]}],
  listLinkedinAdsLeadForms: ["GET", "/uploadposts/ads/linkedin/lead-forms", {"q": ["account_id", "profile_username", "start", "count"]}],
  createLinkedinAdsLeadForm: ["POST", "/uploadposts/ads/linkedin/lead-forms", {"q": ["account_id", "profile_username"], "b": ["name", "creationLocale", "content", "state", "idempotency_key", "hiddenFields", "versionTag"], "k": 1}],
  getLinkedinAdsLeadForm: ["GET", "/uploadposts/ads/linkedin/lead-forms/{form_id}", {"q": ["account_id", "profile_username"]}],
  updateLinkedinAdsLeadForm: ["PATCH", "/uploadposts/ads/linkedin/lead-forms/{form_id}", {"q": ["account_id", "profile_username"], "b": ["state", "name", "content", "creationLocale", "hiddenFields", "versionTag", "landingPageUrl", "privacyPolicyUrl", "thankYouMessage", "thankYouPageCta"], "k": 1}],
  listLinkedinAdsLeads: ["GET", "/uploadposts/ads/linkedin/leads", {"q": ["account_id", "profile_username", "form_id", "form_version", "lead_type", "organization_id", "since", "until", "test_leads", "start", "count"]}],
  listLinkedinAdsConversions: ["GET", "/uploadposts/ads/linkedin/conversions", {"q": ["account_id", "profile_username", "start", "count"]}],
  createLinkedinAdsConversion: ["POST", "/uploadposts/ads/linkedin/conversions", {"q": ["account_id", "profile_username"], "b": ["name", "type", "auto_association", "idempotency_key", "valueType", "attributionType", "postClickAttributionWindowSize", "viewThroughAttributionWindowSize", "conversionMethod", "enabled", "value", "urlRules"], "k": 1}],
  updateLinkedinAdsConversion: ["PATCH", "/uploadposts/ads/linkedin/conversions/{conversion_id}", {"q": ["account_id", "profile_username"], "b": ["enabled", "name", "type", "attributionType", "postClickAttributionWindowSize", "viewThroughAttributionWindowSize", "conversionMethod", "value", "valueType", "urlRules"], "k": 1}],
  associateLinkedinAdsConversion: ["POST", "/uploadposts/ads/linkedin/conversions/{conversion_id}/campaigns", {"q": ["account_id", "profile_username"], "b": ["campaign_ids"]}],
  sendLinkedinAdsConversionEvents: ["POST", "/uploadposts/ads/linkedin/conversions/events", {"q": ["account_id", "profile_username"], "b": ["conversion_id", "events", "idempotency_key"]}],
};
// </openapi:operations>

// Default export for CommonJS compatibility
export default UploadPost;
