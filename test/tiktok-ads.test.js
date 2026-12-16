// TikTok Ads (the customer's own TikTok ad account): each method sends the
// request the API expects, and what TikTok has not granted Upload-Post
// (spark/authorize-post, the boost of the profile's own post) stays out.
//
// No network: axios is given an adapter that records the request.

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import axios from 'axios';
import { UploadPost } from '../index.js';

const BASE = 'https://api.upload-post.com/api/uploadposts/ads/tiktok';
const shipped = ['index.js', 'index.d.ts', 'README.md', 'CHANGELOG.md']
  .map((f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n');
const dts = fs.readFileSync(new URL('../index.d.ts', import.meta.url), 'utf8');

let sent;
beforeEach(() => {
  sent = [];
  axios.defaults.adapter = async (config) => {
    sent.push(config);
    return { data: { success: true }, status: 200, statusText: 'OK', headers: {}, config };
  };
});
const client = () => new UploadPost('k');
const body = (i = 0) => (typeof sent[i].data === 'string' ? JSON.parse(sent[i].data) : sent[i].data);

const METHODS = [
  'startTiktokAdsConnection', 'listTiktokAdsGrantAdvertisers', 'listTiktokAdsAccounts', 'connectTiktokAdsAccount',
  'disconnectTiktokAdsAccount', 'getTiktokAdsAccount', 'boostTiktokPost', 'listTiktokSparkPosts',
  'pauseTiktokCampaign', 'resumeTiktokCampaign', 'deleteTiktokCampaign', 'pauseTiktokAdgroup', 'resumeTiktokAdgroup',
  'deleteTiktokAdgroup', 'pauseTiktokAd', 'resumeTiktokAd', 'deleteTiktokAd', 'listTiktokAdsLocations',
  'listTiktokAdsInterests', 'listTiktokCampaigns', 'createTiktokCampaign', 'listTiktokAdgroups', 'createTiktokAdgroup',
  'listTiktokAds', 'createTiktokAd', 'getTiktokAdsInsights', 'getTiktokCampaignInsights', 'getTiktokAdgroupInsights',
  'getTiktokAdInsights', 'uploadTiktokVideoCreative', 'uploadTiktokImageCreative', 'listTiktokAdsIdentities',
  'listTiktokAdsAudiences', 'createTiktokCustomerFileAudience', 'createTiktokLookalikeAudience', 'updateTiktokCampaign',
  'updateTiktokAdGroup', 'updateTiktokAd', 'deleteTiktokAudience',
];

describe('TikTok Ads', () => {
  test('every operation has a method, none marked not generally available', () => {
    assert.equal(METHODS.length, 39);
    for (const name of METHODS) {
      assert.equal(typeof UploadPost.prototype[name], 'function', name);
      assert.ok(!UploadPost.OPENAPI_OPERATIONS[name][2].na, `${name} is marked not generally available`);
    }
    // The full TikTok Marketing API surface (reports, measurement, Smart+, catalogs,
    // commerce, creatives, account, engagement, Business Center) is generated too.
    const tiktokAds = Object.entries(UploadPost.OPENAPI_OPERATIONS).filter(([, [, route]]) => route.startsWith('/uploadposts/ads/tiktok'));
    assert.equal(tiktokAds.length, 410);
    const names = tiktokAds.map(([name]) => name);
    for (const name of METHODS) assert.ok(names.includes(name), name);
    for (const [name, [, , meta]] of tiktokAds) {
      assert.ok(!meta.na, `${name} is marked not generally available`);
      assert.match(name, /^[a-z]+Tiktok/, `${name}: verb first, like the rest of the SDK`);
    }
  });

  test('no Spark authorization of the own post: the method, the field and its texts stay out', () => {
    assert.ok(!('authorizeTiktokPostForSparkAds' in UploadPost.prototype));
    assert.ok(!UploadPost.OPENAPI_OPERATIONS.boostTiktokPost[2].b.includes('authorization_days'));
    for (const text of ['spark/authorize-post', 'tiktok_spark_scope_missing', 'Spark Ads permission', 'own TikTok account', 'Not generally available yet.** Off by default: answers `503` with `tiktok_ads_disabled`']) {
      assert.ok(!shipped.includes(text), text);
    }
  });

  test('boostTiktokPost sends a JSON body with the post of the linked TikTok account', async () => {
    await client().boostTiktokPost({
      profileUsername: 'my-profile', identityId: '5f39abca-0000-4000-8000-000000000001', postId: '7311111111111111111',
      goal: 'reach', budget: { amount: 20, type: 'daily' }, targeting: { countries: ['ES'], age_min: 18 },
      pauseAllLevels: true, idempotencyKey: 'boost-1',
    });
    assert.equal(sent[0].method, 'post');
    assert.equal(sent[0].url, `${BASE}/boost`);
    assert.deepEqual(body(), {
      profile_username: 'my-profile', identity_id: '5f39abca-0000-4000-8000-000000000001', post_id: '7311111111111111111',
      goal: 'reach', budget: { amount: 20, type: 'daily' }, targeting: { countries: ['ES'], age_min: 18 },
      pause_all_levels: true, idempotency_key: 'boost-1',
    });
  });

  test('listTiktokSparkPosts reads the posts of an identity in the query', async () => {
    await client().listTiktokSparkPosts({ identityId: 'id-1', cursor: '1732700000000', count: 20, excludeAdsonly: true });
    assert.equal(sent[0].method, 'get');
    assert.equal(sent[0].url, `${BASE}/spark/posts`);
    assert.deepEqual(sent[0].params, { identity_id: 'id-1', cursor: '1732700000000', count: 20, exclude_adsonly: 'true' });
  });

  test('list reads pick the ad account in the query', async () => {
    await client().listTiktokAdgroups({ advertiserId: '7300000000000000001', campaignId: '1800000000000000001', pageSize: 10 });
    assert.equal(sent[0].url, `${BASE}/adgroups`);
    assert.deepEqual(sent[0].params, { advertiser_id: '7300000000000000001', campaign_id: '1800000000000000001', page_size: 10 });
  });

  test('createTiktokCampaign, createTiktokAdgroup and createTiktokAd post JSON bodies', async () => {
    const c = client();
    await c.createTiktokCampaign({ profileUsername: 'my-profile', name: 'Summer', goal: 'video_views' });
    await c.createTiktokAdgroup({
      profileUsername: 'my-profile', campaignId: 'c1', name: 'ES', goal: 'video_views',
      budget: { amount: 25 }, targeting: { countries: ['ES'] },
    });
    await c.createTiktokAd({
      profileUsername: 'my-profile', adgroupId: 'g1', name: 'Ad', identityId: 'id-1', postId: 'p1',
      landingPageUrl: 'https://example.com', callToAction: 'SHOP_NOW',
    });
    assert.deepEqual(sent.map((s) => [s.method, s.url]), [
      ['post', `${BASE}/campaigns`], ['post', `${BASE}/adgroups`], ['post', `${BASE}/ads`],
    ]);
    assert.deepEqual(body(0), { profile_username: 'my-profile', name: 'Summer', goal: 'video_views' });
    assert.deepEqual(body(1).targeting, { countries: ['ES'] });
    assert.equal(body(1).campaign_id, 'c1');
    assert.deepEqual(body(2), {
      profile_username: 'my-profile', adgroup_id: 'g1', name: 'Ad', identity_id: 'id-1', post_id: 'p1',
      landing_page_url: 'https://example.com', call_to_action: 'SHOP_NOW',
    });
  });

  test('pause, resume and delete put the id in the path and the rest in the body', async () => {
    const c = client();
    await c.pauseTiktokCampaign({ campaignId: '18001', advertiserId: '7300' });
    await c.resumeTiktokAdgroup({ adgroupId: '18002', profileUsername: 'my-profile' });
    await c.deleteTiktokAd({ adId: '18003', confirm: true });
    assert.deepEqual(sent.map((s) => [s.method, s.url]), [
      ['post', `${BASE}/campaigns/18001/pause`], ['post', `${BASE}/adgroups/18002/resume`], ['post', `${BASE}/ads/18003/delete`],
    ]);
    assert.deepEqual(body(0), { advertiser_id: '7300' });
    assert.deepEqual(body(1), { profile_username: 'my-profile' });
    assert.deepEqual(body(2), { confirm: true });
  });

  test('updateTiktokAdGroup is a PATCH with only the fields to change', async () => {
    await client().updateTiktokAdGroup({ adgroupId: '18002', budget: 40 });
    assert.equal(sent[0].method, 'patch');
    assert.equal(sent[0].url, `${BASE}/adgroups/18002`);
    assert.deepEqual(body(), { budget: 40 });
  });

  test('getTiktokCampaignInsights reads one campaign by day', async () => {
    await client().getTiktokCampaignInsights({ campaignId: '18001', startDate: '2026-11-18', endDate: '2026-11-24', breakdown: 'day' });
    assert.equal(sent[0].url, `${BASE}/campaigns/18001/insights`);
    assert.deepEqual(sent[0].params, { start_date: '2026-11-18', end_date: '2026-11-24', breakdown: 'day' });
  });

  test('disconnectTiktokAdsAccount sends profile_username in the query', async () => {
    await client().disconnectTiktokAdsAccount({ advertiserId: '7300', profileUsername: 'my-profile' });
    assert.equal(sent[0].method, 'delete');
    assert.equal(sent[0].url, `${BASE}/accounts/7300`);
    assert.deepEqual(sent[0].params, { profile_username: 'my-profile' });
    assert.equal(sent[0].data, undefined);
  });

  test('a missing path id fails before any request', async () => {
    await assert.rejects(() => client().pauseTiktokAd({}), /ad_id is required/);
    assert.equal(sent.length, 0);
  });

  test('the types document the boost body', () => {
    assert.match(dts, /interface BoostTiktokPostOptions/);
    assert.match(dts, /pauseAllLevels\?: boolean/);
  });
});

describe('TikTok Ads gateway: any TikTok Marketing API endpoint', () => {
  test('a GET goes to /api/<endpoint>/ with the ad account header and JSON-encoded objects', async () => {
    await client().tiktokAdsApi('get', '/open_api/v1.3/campaign/get/', {
      advertiserId: '7300', profileUsername: 'my-profile',
      params: { filtering: { campaign_ids: ['1', '2'] }, fields: ['campaign_id'], page: 2, skip: undefined },
    });
    assert.equal(sent[0].method.toUpperCase(), 'GET');
    assert.equal(sent[0].url, `${BASE}/api/campaign/get/`);
    assert.equal(sent[0].headers['X-Ads-Account-Id'], '7300');
    assert.deepEqual(sent[0].params, {
      profile_username: 'my-profile', filtering: '{"campaign_ids":["1","2"]}', fields: '["campaign_id"]', page: 2,
    });
  });

  test('a POST sends TikTok fields untouched plus confirm and idempotency_key', async () => {
    await client().tiktokAdsApi('POST', 'campaign/status/update', {
      body: { campaign_ids: ['1'], operation_status: 'DELETE' }, confirm: true, idempotencyKey: 'k-1',
    });
    assert.equal(sent[0].method.toUpperCase(), 'POST');
    assert.equal(sent[0].url, `${BASE}/api/campaign/status/update/`);
    assert.equal(sent[0].headers['X-Ads-Account-Id'], undefined);
    assert.deepEqual(body(), { campaign_ids: ['1'], operation_status: 'DELETE', confirm: true, idempotency_key: 'k-1' });
  });

  test('a POST with files is multipart', async () => {
    await client().tiktokAdsApi('POST', 'file/image/ad/upload', {
      body: { upload_type: 'UPLOAD_BY_FILE', image_signature: 'abc' }, files: { image_file: Buffer.from('x') },
    });
    assert.equal(sent[0].url, `${BASE}/api/file/image/ad/upload/`);
    assert.match(sent[0].data.getHeaders()['content-type'], /multipart\/form-data/);
  });

  test('a bad method or an empty endpoint fails before any request', async () => {
    await assert.rejects(() => client().tiktokAdsApi('DELETE', 'campaign/get'), /GET' or 'POST/);
    await assert.rejects(() => client().tiktokAdsApi('GET', '/'), /endpoint is required/);
    await assert.rejects(() => client().tiktokAdsApi('GET', 'campaign/../oauth2'), /endpoint is required/);
    await assert.rejects(() => client().tiktokAdsApi('GET', 'campaign/get', { body: { a: 1 } }), /takes params/);
    assert.equal(sent.length, 0);
  });

  test('listTiktokAdsOperations and getTiktokAdsCapabilities read the catalog and the grant', async () => {
    await client().listTiktokAdsOperations({ area: 'reporting', q: 'report' });
    assert.equal(sent[0].url, `${BASE}/api`);
    assert.deepEqual(sent[0].params, { area: 'reporting', q: 'report' });
    await client().getTiktokAdsCapabilities({ advertiserId: '7300', profileUsername: 'p' });
    assert.equal(sent[1].url, `${BASE}/capabilities`);
    assert.equal(sent[1].headers['X-Ads-Account-Id'], '7300');
    assert.deepEqual(sent[1].params, { profile_username: 'p' });
  });

  test('an API error keeps its code', async () => {
    axios.defaults.adapter = async () => {
      const error = new Error('Request failed');
      error.response = { status: 403, data: { success: false, code: 'tiktok_ads_spend_ops_disabled', message: 'off' }, headers: {} };
      throw error;
    };
    await assert.rejects(() => client().tiktokAdsApi('POST', 'bc/transfer', { confirm: true }),
      (err) => err.status === 403 && err.code === 'tiktok_ads_spend_ops_disabled');
  });

  test('the types declare the gateway methods', () => {
    assert.match(dts, /tiktokAdsApi\(method: 'GET' \| 'POST', endpoint: string, options\?: TiktokAdsApiOptions\)/);
    assert.match(dts, /listTiktokAdsOperations\(options\?/);
    assert.match(dts, /getTiktokAdsCapabilities\(options\?/);
  });
});

describe('TikTok Ads full API: typed methods', () => {
  test('path parameters go in the URL, the rest in the query of a GET', async () => {
    await client().getTiktokAdsCatalog({ catalogId: '7400000000000000001', bcId: '7300000000000000009', advertiserId: '7300' });
    assert.equal(sent[0].method, 'get');
    assert.equal(sent[0].url, `${BASE}/catalogs/7400000000000000001`);
    assert.deepEqual(sent[0].params, { bc_id: '7300000000000000009', advertiser_id: '7300' });
    await assert.rejects(() => client().getTiktokAdsCatalog({ bcId: 'b' }), /catalog_id is required/);
  });

  test('query parameters the API reads as JSON take the list itself', async () => {
    await client().getTiktokAdsCreativeReport({
      materialType: 'VIDEO', startDate: '2026-12-01', endDate: '2026-12-07',
      metricsFields: ['spend', 'impressions'], filtering: { material_ids: ['1'] }, page: 2,
    });
    assert.equal(sent[0].url, `${BASE}/reports/creative`);
    assert.deepEqual(sent[0].params, {
      material_type: 'VIDEO', start_date: '2026-12-01', end_date: '2026-12-07',
      metrics_fields: '["spend","impressions"]', filtering: '{"material_ids":["1"]}', page: 2,
    });
    assert.match(dts, /metricsFields\?: string \| string\[\];/);
  });

  test('a create sends TikTok fields untouched in a JSON body', async () => {
    await client().createTiktokAdsSmartPlusCampaign({
      advertiserId: '7300', objectiveType: 'WEB_CONVERSIONS', campaignName: 'Sales Q1',
      budget_mode: 'BUDGET_MODE_DAY', idempotencyKey: 'sp-1',
    });
    assert.equal(sent[0].method, 'post');
    assert.equal(sent[0].url, `${BASE}/smart-plus/campaigns`);
    assert.deepEqual(body(), {
      advertiser_id: '7300', objective_type: 'WEB_CONVERSIONS', campaign_name: 'Sales Q1',
      budget_mode: 'BUDGET_MODE_DAY', idempotency_key: 'sp-1',
    });
    assert.match(dts, /createTiktokAdsSmartPlusCampaign\(options: CreateTiktokAdsSmartPlusCampaignOptions\)/);
  });

  test('a local file is uploaded as multipart', async () => {
    await client().uploadTiktokAdsFile({ advertiserId: '7300', contentType: 'image', file: Buffer.from('png') });
    assert.equal(sent[0].method, 'post');
    assert.equal(sent[0].url, `${BASE}/files`);
    assert.match(sent[0].data.getHeaders()['content-type'], /multipart\/form-data/);
    const form = sent[0].data.getBuffer().toString();
    assert.match(form, /name="content_type"\r\n\r\nimage/);
    assert.match(form, /name="file"; filename="file"/);
  });

  test('deletes and money operations carry confirm in the body', async () => {
    await client().deleteTiktokAdsCatalog({ catalogId: '74', bcId: '73', confirm: true });
    assert.equal(sent[0].url, `${BASE}/catalogs/74/delete`);
    assert.deepEqual(body(), { bc_id: '73', confirm: true });
    await client().transferTiktokAdsBusinessCenterFunds({
      bcId: '73', advertiserId: '7300', transferType: 'RECHARGE', cashAmount: 10, confirm: true,
    });
    assert.equal(sent[1].url, `${BASE}/business-centers/73/transfer`);
    assert.deepEqual(sent[1].params, { advertiser_id: '7300' });
    assert.deepEqual(body(1), { transfer_type: 'RECHARGE', cash_amount: 10, confirm: true });
    assert.match(dts, /interface DeleteTiktokAdsCatalogOptions[^}]*confirm\?: boolean/s);
  });

  test('operationIds named tiktokAds<Verb>... get verb-first method names', () => {
    for (const name of ['updateTiktokAdsAccount', 'listTiktokAdsBusinessCenterAssetGroups', 'transferTiktokAdsBusinessCenterFunds',
      'pauseTiktokAdsSmartPlusCampaign', 'listTiktokAdsGmvMaxCampaigns']) {
      assert.equal(typeof UploadPost.prototype[name], 'function', name);
    }
    for (const name of ['tiktokAdsUpdateAccount', 'tiktokAdsListBcAssetGroups', 'tiktokAdsBusinessCenterTransfer']) {
      assert.ok(!(name in UploadPost.prototype), name);
    }
  });
});

describe('TikTok Ads: answers that are JSON or a file', () => {
  const answer = (contentType, text) => {
    axios.defaults.adapter = async (config) => {
      sent.push(config);
      return { data: Buffer.from(text), status: 200, statusText: 'OK', headers: { 'content-type': contentType }, config };
    };
  };

  test('a task status is JSON, the finished task is the file', async () => {
    answer('application/json; charset=utf-8', '{"success":true,"data":{"status":"PROCESSING"}}');
    const status = await client().getTiktokAdsBusinessCenterInvoiceTask({ bcId: '7300', taskId: '9' });
    assert.equal(sent[0].responseType, 'arraybuffer');
    assert.deepEqual(status, { success: true, data: { status: 'PROCESSING' } });

    answer('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'PK\u0003\u0004xlsx');
    const file = await client().getTiktokAdsBusinessCenterInvoiceTask({ bcId: '7300', taskId: '9' });
    assert.ok(Buffer.isBuffer(file));
    assert.equal(file.toString('latin1'), 'PK\u0003\u0004xlsx');

    answer('text/csv', 'Budget changes,0\n');
    assert.equal(await client().downloadTiktokAdsChangeLogTask({ taskId: '5' }), 'Budget changes,0\n');
  });

  test('the gateway gives the file of a download operation', async () => {
    answer('application/octet-stream', '\u0000\u0001bytes');
    const file = await client().tiktokAdsApi('GET', 'report/task/download', { params: { task_id: '1' } });
    assert.ok(Buffer.isBuffer(file));
    answer('application/json', '{"success":true,"data":{"list":[]}}');
    assert.deepEqual(await client().tiktokAdsApi('GET', 'campaign/get'), { success: true, data: { list: [] } });
  });

  test('the types say these answers may be a file', () => {
    assert.match(dts, /getTiktokAdsBusinessCenterInvoiceTask\(options: \w+\): Promise<\w+ \| Buffer \| string>/);
    assert.match(dts, /tiktokAdsApi\([^)]*\): Promise<TiktokAdsApiResponse \| Buffer \| string>/);
  });
});
