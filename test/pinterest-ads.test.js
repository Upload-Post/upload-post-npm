// Pinterest Ads (the customer's own Pinterest ad account): each method sends the
// request the API expects, the ad account goes as ad_account_id (the API also
// reads it from the X-Ads-Account-Id header), and the gateway keeps Pinterest's
// paths and bodies.
//
// No network: axios is given an adapter that records the request.

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import { UploadPost } from '../index.js';

const BASE = 'https://api.upload-post.com/api/uploadposts/ads/pinterest';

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

const LEVELS = [['Campaign', 'campaigns', 'campaignId'], ['AdGroup', 'ad-groups', 'adGroupId'], ['Ad', 'ads', 'adId']];
const METHODS = [
  'startPinterestAdsConnection', 'listPinterestAdsGrantAccounts', 'listPinterestAdsAccounts', 'connectPinterestAdsAccount',
  'disconnectPinterestAdsAccount', 'getPinterestAdsAccount', 'listPinterestCampaigns', 'createPinterestCampaigns',
  'listPinterestAdGroups', 'createPinterestAdGroups', 'listPinterestAds', 'createPinterestAds',
  ...LEVELS.flatMap(([l]) => [`update${'Pinterest'}${l}`, `pausePinterest${l}`, `resumePinterest${l}`, `archivePinterest${l}`]),
  'getPinterestAdsInsights', 'listPinterestAdsPins', 'describePinterestAdsApi', 'getPinterestAdsApi', 'postPinterestAdsApi',
  'patchPinterestAdsApi', 'deletePinterestAdsApi',
];

describe('Pinterest Ads', () => {
  test('every operation has a method, none marked not generally available', () => {
    assert.equal(METHODS.length, 31);
    for (const name of METHODS) {
      assert.equal(typeof UploadPost.prototype[name], 'function', name);
      assert.ok(!UploadPost.OPENAPI_OPERATIONS[name][2].na, `${name} is marked not generally available`);
    }
    const pinterestAds = Object.entries(UploadPost.OPENAPI_OPERATIONS).filter(([, [, route]]) => route.startsWith('/uploadposts/ads/pinterest'));
    assert.deepEqual(pinterestAds.map(([name]) => name).sort(), [...METHODS].sort());
  });

  test('createPinterestCampaigns posts one campaign as JSON, the ad account in the query', async () => {
    await client().createPinterestCampaigns({ adAccountId: '549755885175', name: 'Spring sale', objective_type: 'AWARENESS', daily_spend_cap: 25000000 });
    assert.equal(sent[0].method, 'post');
    assert.equal(sent[0].url, `${BASE}/campaigns`);
    assert.deepEqual(sent[0].params, { ad_account_id: '549755885175' });
    assert.deepEqual(body(), { name: 'Spring sale', objective_type: 'AWARENESS', daily_spend_cap: 25000000 });
  });

  test('createPinterestAdGroups and createPinterestAds take several items', async () => {
    const c = client();
    await c.createPinterestAdGroups({ profileUsername: 'my-profile', items: [{ campaign_id: 'c1', name: 'ES', billable_event: 'IMPRESSION' }] });
    await c.createPinterestAds({ items: [{ ad_group_id: 'g1', pin_id: '813', creative_type: 'VIDEO' }] });
    assert.deepEqual(sent.map((s) => [s.method, s.url]), [['post', `${BASE}/ad-groups`], ['post', `${BASE}/ads`]]);
    assert.deepEqual(body(0), { profile_username: 'my-profile', items: [{ campaign_id: 'c1', name: 'ES', billable_event: 'IMPRESSION' }] });
    assert.deepEqual(body(1).items[0], { ad_group_id: 'g1', pin_id: '813', creative_type: 'VIDEO' });
  });

  test('pause, resume and archive pick the ad account in the query (the API reads no body there)', async () => {
    const c = client();
    for (const [level, path, idKey] of LEVELS) {
      for (const action of ['pause', 'resume', 'archive']) {
        await c[`${action}Pinterest${level}`]({ [idKey]: 'x1', adAccountId: '549755885175', profileUsername: 'my-profile' });
        const s = sent[sent.length - 1];
        assert.equal(s.method, 'post');
        assert.equal(s.url, `${BASE}/${path}/x1/${action}`);
        assert.deepEqual(s.params, { ad_account_id: '549755885175', profile_username: 'my-profile' });
      }
    }
  });

  test('update sends only the fields to change', async () => {
    await client().updatePinterestAdGroup({ adGroupId: 'g1', adAccountId: '549755885175', bid_in_micro_currency: 800000 });
    assert.equal(sent[0].method, 'patch');
    assert.equal(sent[0].url, `${BASE}/ad-groups/g1`);
    assert.deepEqual(sent[0].params, { ad_account_id: '549755885175' });
    assert.deepEqual(body(), { bid_in_micro_currency: 800000 });
  });

  test('lists, insights and pins read Pinterest filters in the query', async () => {
    const c = client();
    await c.listPinterestAds({ adAccountId: '549755885175', entityStatuses: ['ACTIVE', 'PAUSED'], adGroupIds: ['g1'], pageSize: 50, bookmark: 'b1' });
    await c.getPinterestAdsInsights({ level: 'campaign', ids: 'c1,c2', granularity: 'TOTAL', startDate: '2026-11-25' });
    await c.listPinterestAdsPins({ pageSize: 100 });
    assert.equal(sent[0].url, `${BASE}/ads`);
    assert.deepEqual(sent[0].params, { ad_account_id: '549755885175', entity_statuses: 'ACTIVE,PAUSED', ad_group_ids: 'g1', page_size: 50, bookmark: 'b1' });
    assert.deepEqual(sent[1].params, { level: 'campaign', ids: 'c1,c2', granularity: 'TOTAL', start_date: '2026-11-25' });
    assert.deepEqual([sent[2].url, sent[2].params], [`${BASE}/pins`, { page_size: 100 }]);
  });

  test('gateway: Pinterest paths, Pinterest bodies, deletes with confirm in the query', async () => {
    const c = client();
    await c.getPinterestAdsApi({ endpoint: 'audiences', adAccountId: '549755885175', page_size: 50 });
    await c.postPinterestAdsApi({ endpoint: 'keywords', parent_id: 'g1', keywords: [{ value: 'linen', match_type: 'PHRASE' }] });
    await c.deletePinterestAdsApi({ endpoint: 'customer_lists', confirm: true });
    assert.deepEqual([sent[0].method, sent[0].url, sent[0].params], ['get', `${BASE}/api/audiences`, { ad_account_id: '549755885175', page_size: 50 }]);
    assert.deepEqual([sent[1].method, sent[1].url, body(1)], ['post', `${BASE}/api/keywords`, { parent_id: 'g1', keywords: [{ value: 'linen', match_type: 'PHRASE' }] }]);
    assert.deepEqual([sent[2].method, sent[2].url, sent[2].params], ['delete', `${BASE}/api/customer_lists`, { confirm: 'true' }]);
  });

  test('connection: authorize link, accounts of a grant, disconnect', async () => {
    const c = client();
    await c.startPinterestAdsConnection({ profileUsername: 'my-profile', redirectUrl: 'https://example.com/done' });
    await c.listPinterestAdsGrantAccounts({ grantId: 'g_1' });
    await c.connectPinterestAdsAccount({ grantId: 'g_1', adAccountId: '549755885176', default: true });
    await c.disconnectPinterestAdsAccount({ adAccountId: '549755885175', profileUsername: 'my-profile' });
    assert.deepEqual(body(0), { profile_username: 'my-profile', redirect_url: 'https://example.com/done' });
    assert.equal(sent[1].url, `${BASE}/grants/g_1/ad-accounts`);
    assert.deepEqual(body(2), { grant_id: 'g_1', ad_account_id: '549755885176', default: true });
    assert.deepEqual([sent[3].method, sent[3].url, sent[3].params], ['delete', `${BASE}/accounts/549755885175`, { profile_username: 'my-profile' }]);
  });
});
