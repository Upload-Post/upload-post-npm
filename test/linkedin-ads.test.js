// LinkedIn Ads (the customer's own LinkedIn ad account): there is a method per
// route of the spec, each one sends every field where the API reads it, LinkedIn's
// own camelCase names reach the API as they are, deletes send confirm, and a write
// is never sent twice.
//
// No network: axios is given an adapter that records the request.

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import axios from 'axios';
import { UploadPost } from '../index.js';

const API = 'https://api.upload-post.com/api';
const PREFIX = '/uploadposts/ads/linkedin';
const BASE = API + PREFIX;
const spec = JSON.parse(fs.readFileSync(new URL('../codegen/openapi.json', import.meta.url)));
const map = JSON.parse(fs.readFileSync(new URL('../codegen/sdk-map.json', import.meta.url)));
const TABLE = UploadPost.OPENAPI_OPERATIONS;

const METHODS = {
  startLinkedinAdsConnection: 'POST /connect',
  listLinkedinAdsGrantAccounts: 'GET /grants/{grant_id}/accounts',
  listLinkedinAdsAccounts: 'GET /accounts',
  connectLinkedinAdsAccount: 'POST /accounts',
  disconnectLinkedinAdsAccount: 'DELETE /accounts/{account_id}',
  getLinkedinAdsAccount: 'GET /account',
  updateLinkedinAdsAccount: 'PATCH /account',
  listLinkedinAdsAccountUsers: 'GET /account/users',
  setLinkedinAdsAccountUser: 'POST /account/users',
  removeLinkedinAdsAccountUser: 'DELETE /account/users/{member_id}',
  listLinkedinAdsCampaignGroups: 'GET /campaign-groups',
  createLinkedinAdsCampaignGroup: 'POST /campaign-groups',
  getLinkedinAdsCampaignGroup: 'GET /campaign-groups/{object_id}',
  updateLinkedinAdsCampaignGroup: 'PATCH /campaign-groups/{object_id}',
  deleteLinkedinAdsCampaignGroup: 'DELETE /campaign-groups/{object_id}',
  pauseLinkedinAdsCampaignGroup: 'POST /campaign-groups/{object_id}/pause',
  resumeLinkedinAdsCampaignGroup: 'POST /campaign-groups/{object_id}/resume',
  archiveLinkedinAdsCampaignGroup: 'POST /campaign-groups/{object_id}/archive',
  getLinkedinAdsCampaignGroupInsights: 'GET /campaign-groups/{object_id}/insights',
  listLinkedinAdsCampaigns: 'GET /campaigns',
  createLinkedinAdsCampaign: 'POST /campaigns',
  getLinkedinAdsCampaign: 'GET /campaigns/{object_id}',
  updateLinkedinAdsCampaign: 'PATCH /campaigns/{object_id}',
  deleteLinkedinAdsCampaign: 'DELETE /campaigns/{object_id}',
  pauseLinkedinAdsCampaign: 'POST /campaigns/{object_id}/pause',
  resumeLinkedinAdsCampaign: 'POST /campaigns/{object_id}/resume',
  archiveLinkedinAdsCampaign: 'POST /campaigns/{object_id}/archive',
  getLinkedinAdsCampaignInsights: 'GET /campaigns/{object_id}/insights',
  listLinkedinAdsCreatives: 'GET /creatives',
  createLinkedinAdsCreative: 'POST /creatives',
  getLinkedinAdsCreative: 'GET /creatives/{object_id}',
  updateLinkedinAdsCreative: 'PATCH /creatives/{object_id}',
  deleteLinkedinAdsCreative: 'DELETE /creatives/{object_id}',
  pauseLinkedinAdsCreative: 'POST /creatives/{object_id}/pause',
  resumeLinkedinAdsCreative: 'POST /creatives/{object_id}/resume',
  archiveLinkedinAdsCreative: 'POST /creatives/{object_id}/archive',
  getLinkedinAdsCreativeInsights: 'GET /creatives/{object_id}/insights',
  boostLinkedinAdsPost: 'POST /boost',
  getLinkedinAdsInsights: 'GET /insights',
  listLinkedinAdsTargetingFacets: 'GET /targeting/facets',
  searchLinkedinAdsTargetingEntities: 'GET /targeting/entities',
  countLinkedinAdsAudience: 'POST /targeting/audience-count',
  getLinkedinAdsBudgetPricing: 'POST /budget-pricing',
  listLinkedinAdsPages: 'GET /pages',
  listLinkedinAdsPagePosts: 'GET /pages/{organization_id}/posts',
  createLinkedinAdsPost: 'POST /posts',
  uploadLinkedinAdsImage: 'POST /images',
  listLinkedinAdsLeadForms: 'GET /lead-forms',
  createLinkedinAdsLeadForm: 'POST /lead-forms',
  getLinkedinAdsLeadForm: 'GET /lead-forms/{form_id}',
  updateLinkedinAdsLeadForm: 'PATCH /lead-forms/{form_id}',
  listLinkedinAdsLeads: 'GET /leads',
  listLinkedinAdsConversions: 'GET /conversions',
  createLinkedinAdsConversion: 'POST /conversions',
  updateLinkedinAdsConversion: 'PATCH /conversions/{conversion_id}',
  associateLinkedinAdsConversion: 'POST /conversions/{conversion_id}/campaigns',
  sendLinkedinAdsConversionEvents: 'POST /conversions/events',
};

const resolve = (node) => {
  while (node?.$ref) node = node.$ref.slice(2).split('/').reduce((n, part) => n[part], spec);
  return node || {};
};
// Every LinkedIn Ads route: 'VERB /path' -> its query and body fields, from the
// spec and from sdk-map.json "extra_fields" (what the API takes and the spec does
// not list). {action} counts as one route per value (pause, resume, archive).
const ROUTES = {};
for (const [path, item] of Object.entries(spec.paths)) {
  if (!path.startsWith(`${PREFIX}/`)) continue;
  for (const [verb, op] of Object.entries(item)) {
    const params = (op.parameters || []).map(resolve);
    const actions = params.find((p) => p.name === 'action')?.schema.enum || [''];
    const fields = {
      query: params.filter((p) => p.in === 'query').map((p) => [p.name, resolve(p.schema)]),
      body: Object.entries({
        ...resolve(op.requestBody?.content['application/json'].schema).properties,
        ...map.extra_fields[op.operationId],
      }).map(([name, schema]) => [name, resolve(schema)]),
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
  if (schema.type === 'number') return 12.5;
  if (schema.type === 'boolean') return true;
  if (schema.type === 'object') return { someKey: 'v', other_key: 1 };
  if (schema.type === 'array') return resolve(schema.items).type === 'object' ? [{ someKey: 'v', other_key: 1 }] : ['v1', 'v2'];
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

describe('LinkedIn Ads covers the spec', () => {
  test('every route of the spec has its method, and no method is left without a route', () => {
    assert.deepEqual(Object.values(METHODS).sort(), Object.keys(ROUTES).sort());
    assert.equal(Object.keys(METHODS).length, 57);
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
      const { query, body: fields } = ROUTES[route];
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
    });
  }
});

describe('LinkedIn Ads requests', () => {
  const targeting = { include: { and: [{ or: { 'urn:li:adTargetingFacet:locations': ['urn:li:geo:103644278'] } }] } };
  const dailyBudget = { amount: '50', currencyCode: 'USD' };

  test("LinkedIn's own field names go as they are, and the ad account in the query", async () => {
    const c = client();
    await c.createLinkedinAdsCampaignGroup({ accountId: '512345678', name: 'Spring', runSchedule: { start: 1798761600000 }, idempotencyKey: 'spring-1' });
    await c.createLinkedinAdsCampaign({
      profileUsername: 'my-profile', campaignGroupId: '601', name: 'Spring posts', type: 'SPONSORED_UPDATES', objectiveType: 'ENGAGEMENT',
      costType: 'CPM', unitCost: { amount: '8', currencyCode: 'USD' }, dailyBudget, locale: { country: 'US', language: 'en' },
      runSchedule: { start: 1798761600000 }, targetingCriteria: targeting, offsiteDeliveryEnabled: false, politicalIntent: 'NOT_POLITICAL',
    });
    assert.deepEqual(request(0), ['POST', '/campaign-groups']);
    assert.deepEqual(sent[0].params, { account_id: '512345678' });
    assert.deepEqual(body(0), { name: 'Spring', runSchedule: { start: 1798761600000 }, idempotency_key: 'spring-1' });
    assert.deepEqual(request(1), ['POST', '/campaigns']);
    assert.deepEqual(sent[1].params, { profile_username: 'my-profile' });
    assert.deepEqual(body(1), {
      campaign_group_id: '601', name: 'Spring posts', type: 'SPONSORED_UPDATES', objectiveType: 'ENGAGEMENT',
      costType: 'CPM', unitCost: { amount: '8', currencyCode: 'USD' }, dailyBudget, locale: { country: 'US', language: 'en' },
      runSchedule: { start: 1798761600000 }, targetingCriteria: targeting, offsiteDeliveryEnabled: false, politicalIntent: 'NOT_POLITICAL',
    });
  });

  test('a LinkedIn field the SDK does not list keeps its name too', async () => {
    const c = client();
    await c.createLinkedinAdsCampaign({ name: 'n', someNewLinkedinField: 1, campaign_group_id: '601' });
    await c.updateLinkedinAdsCampaign({ objectId: '701', set: { someNewLinkedinField: 1 } });
    assert.deepEqual(body(0), { name: 'n', someNewLinkedinField: 1, campaign_group_id: '601' });
    assert.deepEqual([request(1), body(1)], [['PATCH', '/campaigns/701'], { set: { someNewLinkedinField: 1 } }]);
  });

  test('an edit sends only what it is given', async () => {
    await client().updateLinkedinAdsCampaign({ objectId: '701', dailyBudget, name: undefined });
    assert.deepEqual([request(), body()], [['PATCH', '/campaigns/701'], { dailyBudget }]);
  });

  test('null reaches the API, flat or under set: it removes the field', async () => {
    const c = client();
    await c.updateLinkedinAdsCampaign({ objectId: '701', totalBudget: null, dailyBudget });
    await c.updateLinkedinAdsCampaignGroup({ objectId: '601', set: { totalBudget: null } });
    await c.updateLinkedinAdsCreative({ objectId: '801', leadgenCallToAction: null });
    assert.deepEqual([body(0), body(1), body(2)], [{ totalBudget: null, dailyBudget }, { set: { totalBudget: null } }, { leadgenCallToAction: null }]);
  });

  test('a boost for leads with an automatic bid needs no unitCost', async () => {
    const cta = { destination: 'urn:li:adForm:901', label: 'SIGN_UP' };
    await client().boostLinkedinAdsPost({
      postUrn: 'urn:li:share:1', dailyBudget: 50, targetingCriteria: targeting, politicalIntent: 'NOT_POLITICAL',
      objectiveType: 'LEAD_GENERATION', optimizationTargetType: 'MAX_LEAD', leadgenCallToAction: cta,
    });
    assert.deepEqual(body(), {
      post_urn: 'urn:li:share:1', daily_budget: 50, targeting_criteria: targeting, political_intent: 'NOT_POLITICAL',
      objective_type: 'LEAD_GENERATION', optimization_target_type: 'MAX_LEAD', leadgen_call_to_action: cta,
    });
  });

  test("boost takes the API's own names in camelCase and keeps the targeting", async () => {
    await client().boostLinkedinAdsPost({
      postUrn: 'urn:li:share:7300000000000000001', dailyBudget: 50, unitCost: 8, targetingCriteria: targeting,
      politicalIntent: 'NOT_POLITICAL', offsiteDeliveryEnabled: true,
    });
    assert.deepEqual([request(), body()], [['POST', '/boost'], {
      post_urn: 'urn:li:share:7300000000000000001', daily_budget: 50, unit_cost: 8, targeting_criteria: targeting,
      political_intent: 'NOT_POLITICAL', offsite_delivery_enabled: true,
    }]);
  });

  test('pause, resume and archive need nothing but the id', async () => {
    const c = client();
    await c.pauseLinkedinAdsCampaignGroup({ objectId: '601' });
    await c.resumeLinkedinAdsCampaign({ objectId: '701', accountId: '512345678' });
    await c.archiveLinkedinAdsCreative({ objectId: '801' });
    assert.deepEqual([request(0), body(0)], [['POST', '/campaign-groups/601/pause'], {}]);
    assert.deepEqual([request(1), sent[1].params, body(1)], [['POST', '/campaigns/701/resume'], { account_id: '512345678' }, {}]);
    assert.deepEqual(request(2), ['POST', '/creatives/801/archive']);
    await assert.rejects(() => c.pauseLinkedinAdsCampaign({}), /object_id is required/);
    assert.equal(sent.length, 3);
  });

  test('deletes send confirm only when it is given: nothing is confirmed on its own', async () => {
    const c = client();
    await c.deleteLinkedinAdsCampaign({ objectId: '701', confirm: true });
    await c.removeLinkedinAdsAccountUser({ memberId: 'abc123', confirm: true });
    await c.deleteLinkedinAdsCampaign({ objectId: '701' });
    assert.deepEqual([request(0), sent[0].params], [['DELETE', '/campaigns/701'], { confirm: 'true' }]);
    assert.deepEqual([request(1), sent[1].params], [['DELETE', '/account/users/abc123'], { confirm: 'true' }]);
    assert.ok(!body(2)?.confirm && !sent[2].params?.confirm);
  });

  test('leads and reports: filters in the query, lists comma-separated', async () => {
    const c = client();
    await c.listLinkedinAdsLeads({ formId: '901', since: '2027-01-01T00:00:00Z', testLeads: false, count: 100 });
    await c.getLinkedinAdsInsights({ level: 'creative', ids: ['801', '802'], metrics: ['impressions', 'costInLocalCurrency'], granularity: 'daily' });
    assert.deepEqual([request(0), sent[0].params], [['GET', '/leads'], { form_id: '901', since: '2027-01-01T00:00:00Z', test_leads: 'false', count: 100 }]);
    assert.deepEqual(sent[1].params, { level: 'creative', ids: '801,802', metrics: 'impressions,costInLocalCurrency', granularity: 'daily' });
  });

  test('conversion events arrive whole, with every key of each person', async () => {
    const events = [
      { happened_at: 1798761600000, email: 'ana@example.com', value: 49.9, currency: 'EUR', event_id: 'order-1', first_name: 'Ana', last_name: 'Diaz', country: 'ES' },
      { happened_at: 1798761600000, user_ids: [{ idType: 'LINKEDIN_FIRST_PARTY_ADS_TRACKING_UUID', idValue: 'u-1' }] },
      { happened_at: 1798761600000, sha256_email: 'a'.repeat(64), external_ids: ['crm-7'], value: 0 },
    ];
    await client().sendLinkedinAdsConversionEvents({ conversionId: '1001', events, idempotencyKey: 'batch-1' });
    assert.deepEqual([request(), body()], [['POST', '/conversions/events'], { conversion_id: '1001', events, idempotency_key: 'batch-1' }]);
  });

  test('an image goes as a file (multipart) or by its URL (JSON)', async () => {
    const c = client();
    await c.uploadLinkedinAdsImage({ organizationId: '1337', file: Buffer.from('\x89PNG'), name: 'Banner', accountId: '512345678' });
    await c.uploadLinkedinAdsImage({ organizationId: '1337', imageUrl: 'https://example.com/a.png' });
    const form = sent[0].data.getBuffer().toString('latin1');
    assert.match(form, /name="file"; filename="file"/);
    assert.match(form, /name="organization_id"\r\n\r\n1337/);
    assert.deepEqual(sent[0].params, { account_id: '512345678' });
    assert.deepEqual(body(1), { organization_id: '1337', image_url: 'https://example.com/a.png' });
  });

  test('a write with an unknown outcome is sent once and keeps its code and details', async () => {
    const data = { success: false, code: 'write_outcome_unknown', message: 'LinkedIn did not confirm the change', details: { created: { campaign_group_id: '601' } } };
    axios.defaults.adapter = async (config) => {
      sent.push(config);
      throw Object.assign(new Error('Request failed'), { config, response: { status: 502, data, headers: {} } });
    };
    await assert.rejects(
      () => client().boostLinkedinAdsPost({ postUrn: 'urn:li:share:1', dailyBudget: 50, unitCost: 8, targetingCriteria: targeting, politicalIntent: 'NOT_POLITICAL' }),
      (err) => err.status === 502 && err.code === 'write_outcome_unknown' && err.response.details.created.campaign_group_id === '601');
    assert.equal(sent.length, 1);
  });
});
