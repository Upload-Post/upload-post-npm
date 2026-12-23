// X Ads (the customer's own X ad account): there is a method per route of the
// spec, each one sends every documented field where the API reads it, the ad
// account goes as account_id (the API also reads it from the X-Ads-Account-Id
// header), deletes send confirm, and a write is never sent twice.
//
// No network: axios is given an adapter that records the request.

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import axios from 'axios';
import { UploadPost } from '../index.js';

const API = 'https://api.upload-post.com/api';
const PREFIX = '/uploadposts/ads/x';
const BASE = API + PREFIX;
const spec = JSON.parse(fs.readFileSync(new URL('../codegen/openapi.json', import.meta.url)));
const TABLE = UploadPost.OPENAPI_OPERATIONS;

const METHODS = {
  startXAdsConnection: 'POST /connect',
  listXAdsGrantAccounts: 'GET /grants/{grant_id}/accounts',
  listXAdsAccounts: 'GET /accounts',
  connectXAdsAccount: 'POST /accounts',
  disconnectXAdsAccount: 'DELETE /accounts/{account_id}',
  getXAdsAccount: 'GET /account',
  getXAdsAccountAccess: 'GET /account/access',
  listXAdsFundingInstruments: 'GET /funding-instruments',
  listXAdsPromotableUsers: 'GET /promotable-users',
  listXAdsCampaigns: 'GET /campaigns',
  createXAdsCampaign: 'POST /campaigns',
  getXAdsCampaign: 'GET /campaigns/{campaign_id}',
  updateXAdsCampaign: 'PATCH /campaigns/{campaign_id}',
  deleteXAdsCampaign: 'DELETE /campaigns/{campaign_id}',
  pauseXAdsCampaign: 'POST /campaigns/{campaign_id}/pause',
  resumeXAdsCampaign: 'POST /campaigns/{campaign_id}/resume',
  listXAdsLineItems: 'GET /line-items',
  createXAdsLineItem: 'POST /line-items',
  getXAdsLineItem: 'GET /line-items/{line_item_id}',
  updateXAdsLineItem: 'PATCH /line-items/{line_item_id}',
  deleteXAdsLineItem: 'DELETE /line-items/{line_item_id}',
  pauseXAdsLineItem: 'POST /line-items/{line_item_id}/pause',
  resumeXAdsLineItem: 'POST /line-items/{line_item_id}/resume',
  listXAdsPromotedPosts: 'GET /promoted-posts',
  createXAdsPromotedPosts: 'POST /promoted-posts',
  deleteXAdsPromotedPost: 'DELETE /promoted-posts/{promoted_post_id}',
  listXAdsPosts: 'GET /posts',
  createXAdsPost: 'POST /posts',
  boostXPost: 'POST /boost',
  listXAdsTargeting: 'GET /targeting',
  addXAdsTargeting: 'POST /targeting',
  deleteXAdsTargeting: 'DELETE /targeting/{targeting_id}',
  listXAdsTargetingOptions: 'GET /targeting/options/{kind}',
  getXAdsInsights: 'GET /insights',
  listXAdsAudiences: 'GET /audiences',
  createXAdsAudience: 'POST /audiences',
  getXAdsAudience: 'GET /audiences/{audience_id}',
  deleteXAdsAudience: 'DELETE /audiences/{audience_id}',
  updateXAdsAudienceUsers: 'POST /audiences/{audience_id}/users',
  listXAdsLeadForms: 'GET /lead-forms',
  getXAdsLeadForm: 'GET /lead-forms/{lead_form_id}',
};

const resolve = (node) => {
  while (node?.$ref) node = node.$ref.slice(2).split('/').reduce((n, part) => n[part], spec);
  return node || {};
};
// What the spec says of every X Ads route: 'VERB /path' -> its query and body
// fields. {action} counts as one route per value (pause, resume).
const ROUTES = {};
for (const [path, item] of Object.entries(spec.paths)) {
  if (!path.startsWith(`${PREFIX}/`)) continue;
  for (const [verb, op] of Object.entries(item)) {
    const params = (op.parameters || []).map(resolve);
    const actions = params.find((p) => p.name === 'action')?.schema.enum || [''];
    const fields = {
      query: params.filter((p) => p.in === 'query').map((p) => [p.name, resolve(p.schema)]),
      body: Object.entries(resolve(op.requestBody?.content['application/json'].schema).properties || {})
        .map(([name, schema]) => [name, resolve(schema)]),
      required: resolve(op.requestBody?.content['application/json'].schema).required || [],
    };
    for (const action of actions) {
      ROUTES[`${verb.toUpperCase()} ${path.slice(PREFIX.length).replace('{action}', action)}`] = fields;
    }
  }
}

const camel = (name) => name.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const sample = (name, schema) => {
  if (schema.enum) return schema.enum[0];
  if (schema.type === 'integer') return 5500000;
  if (schema.type === 'boolean') return true;
  if (schema.type === 'array') return resolve(schema.items).type === 'object' ? [{ some_key: 'v' }] : ['v1', 'v2'];
  return `v_${name}`;
};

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
const request = (i = 0) => [sent[i].method.toUpperCase(), sent[i].url.replace(BASE, '')];

describe('X Ads covers the spec', () => {
  test('every route of the spec has its method, and no method is left without a route', () => {
    assert.deepEqual(Object.values(METHODS).sort(), Object.keys(ROUTES).sort());
    assert.equal(Object.keys(METHODS).length, 41);
    const generated = Object.fromEntries(Object.entries(TABLE)
      .filter(([, [, route]]) => route.startsWith(`${PREFIX}/`))
      .map(([name, [verb, route]]) => [name, `${verb} ${route.slice(PREFIX.length)}`]));
    assert.deepEqual(generated, METHODS);
    for (const name of Object.keys(METHODS)) {
      assert.equal(typeof UploadPost.prototype[name], 'function', name);
      assert.ok(!TABLE[name][2].na, `${name} is marked not generally available`);
    }
  });

  for (const [name, route] of Object.entries(METHODS)) {
    test(`${name} sends every field of ${route}`, async () => {
      const [verb, path] = route.split(' ');
      const { query, body: fields, required } = ROUTES[route];
      const options = {};
      const url = path.replace(/\{(\w+)\}/g, (_, param) => {
        options[camel(param)] = `id ${param}`;
        return encodeURIComponent(`id ${param}`);
      });
      const expected = { query: {}, body: {} };
      for (const [field, schema] of query) {
        options[camel(field)] = sample(field, schema);
        expected.query[field] = schema.type === 'boolean' ? 'true' : sample(field, schema);
      }
      for (const [field, schema] of fields) {
        options[camel(field)] = sample(field, schema);
        expected.body[field] = sample(field, schema);
      }
      await client()[name](options);
      assert.equal(sent.length, 1);
      assert.deepEqual(request(), [verb, url]);
      assert.equal(sent[0].headers.Authorization, 'Apikey k');
      assert.deepEqual(sent[0].params ?? {}, expected.query);
      assert.deepEqual(fields.length ? body() : (body() ?? {}), expected.body);
      if (verb === 'DELETE' && fields.length) assert.deepEqual(required, ['confirm']);
    });
  }
});

describe('X Ads requests', () => {
  test('a campaign and its line item, the ad account in the query and the money in micros', async () => {
    const c = client();
    await c.createXAdsCampaign({ accountId: '18ce54abc1d', name: 'Spring sale', totalBudgetAmountLocalMicro: 100000000, idempotencyKey: 'spring-1' });
    await c.createXAdsLineItem({
      profileUsername: 'my-profile', campaignId: 'hx7k2', objective: 'ENGAGEMENTS', productType: 'PROMOTED_TWEETS',
      placements: ['ALL_ON_TWITTER'], dailyBudgetAmountLocalMicro: 10000000,
      startTime: '2027-01-01T00:00:00Z', endTime: '2027-01-08T00:00:00Z',
    });
    assert.deepEqual(request(0), ['POST', '/campaigns']);
    assert.deepEqual(sent[0].params, { account_id: '18ce54abc1d' });
    assert.deepEqual(body(0), { name: 'Spring sale', total_budget_amount_local_micro: 100000000, idempotency_key: 'spring-1' });
    assert.deepEqual(request(1), ['POST', '/line-items']);
    assert.deepEqual(sent[1].params, { profile_username: 'my-profile' });
    assert.deepEqual(body(1), {
      campaign_id: 'hx7k2', objective: 'ENGAGEMENTS', product_type: 'PROMOTED_TWEETS', placements: ['ALL_ON_TWITTER'],
      daily_budget_amount_local_micro: 10000000, start_time: '2027-01-01T00:00:00Z', end_time: '2027-01-08T00:00:00Z',
    });
  });

  test('boost and targeting keep their criteria, and a post id stays a string', async () => {
    const criteria = [{ targeting_type: 'LANGUAGE', targeting_value: 'en' }, { targeting_type: 'UNORDERED_KEYWORD', targeting_value: 'casino', operator_type: 'NE' }];
    const c = client();
    await c.boostXPost({ postId: '1990000000000000001', dailyBudgetAmountLocalMicro: 10000000, endTime: '2027-01-08T00:00:00Z', targeting: criteria });
    await c.addXAdsTargeting({ lineItemId: 'm4p9z', criteria });
    assert.equal(body(0).post_id, '1990000000000000001');
    assert.deepEqual(body(0).targeting, criteria);
    assert.deepEqual(body(1), { line_item_id: 'm4p9z', criteria });
  });

  test('null reaches the API, so an update can empty the total budget', async () => {
    await client().updateXAdsLineItem({ lineItemId: 'm4p9z', totalBudgetAmountLocalMicro: null, name: undefined });
    assert.deepEqual(request(), ['PATCH', '/line-items/m4p9z']);
    assert.deepEqual(body(), { total_budget_amount_local_micro: null });
  });

  test('pause and resume need nothing but the id', async () => {
    const c = client();
    await c.pauseXAdsCampaign({ campaignId: 'hx7k2' });
    await c.resumeXAdsLineItem({ lineItemId: 'm4p9z', accountId: '18ce54abc1d', idempotencyKey: 'go-1' });
    assert.deepEqual([request(0), body(0)], [['POST', '/campaigns/hx7k2/pause'], {}]);
    assert.deepEqual([request(1), sent[1].params, body(1)], [['POST', '/line-items/m4p9z/resume'], { account_id: '18ce54abc1d' }, { idempotency_key: 'go-1' }]);
    await assert.rejects(() => c.pauseXAdsCampaign({}), /campaign_id is required/);
    assert.equal(sent.length, 2);
  });

  test('deletes send confirm only when it is given: nothing is confirmed on its own', async () => {
    const c = client();
    await c.deleteXAdsCampaign({ campaignId: 'hx7k2', confirm: true });
    await c.deleteXAdsCampaign({ campaignId: 'hx7k2' });
    assert.deepEqual([request(0), body(0)], [['DELETE', '/campaigns/hx7k2'], { confirm: true }]);
    assert.ok(!body(1)?.confirm && !sent[1].params?.confirm);
  });

  test('lists of ids go comma-separated in the query', async () => {
    const c = client();
    await c.getXAdsInsights({ entity: 'LINE_ITEM', entityIds: ['m4p9z', 'm4p9y'], granularity: 'DAY', start: '2027-01-01', end: '2027-01-03' });
    await c.listXAdsTargetingOptions({ kind: 'locations', q: 'Madrid', locationType: 'CITIES' });
    assert.deepEqual(sent[0].params, { entity: 'LINE_ITEM', entity_ids: 'm4p9z,m4p9y', granularity: 'DAY', start: '2027-01-01', end: '2027-01-03' });
    assert.deepEqual([request(1), sent[1].params], [['GET', '/targeting/options/locations'], { q: 'Madrid', location_type: 'CITIES' }]);
  });

  test('a write with an unknown outcome is sent once and keeps its code and details', async () => {
    const data = { success: false, code: 'write_outcome_unknown', message: 'X did not confirm the change', details: { created: { campaign_id: 'hx7k2' } } };
    axios.defaults.adapter = async (config) => {
      sent.push(config);
      throw Object.assign(new Error('Request failed'), { config, response: { status: 502, data, headers: {} } });
    };
    await assert.rejects(
      () => client().boostXPost({ postId: '1', dailyBudgetAmountLocalMicro: 10000000, endTime: '2027-01-08T00:00:00Z' }),
      (err) => err.status === 502 && err.code === 'write_outcome_unknown' && err.response.details.created.campaign_id === 'hx7k2');
    assert.equal(sent.length, 1);
  });
});
