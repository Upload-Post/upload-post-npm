// Phone numbers (buy a number for WhatsApp, SMS and calls): each method sends
// the request the API expects, and the public texts keep internal names out.
//
// No network: axios is given an adapter that records the request.

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import axios from 'axios';
import { UploadPost } from '../index.js';

const BASE = 'https://api.upload-post.com/api/uploadposts/phone-numbers';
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

const endUser = {
  type: 'business', first_name: 'Ana', last_name: 'Garcia', business_name: 'Acme SL', phone: '+34600111222',
  address: { street_address: 'Calle Mayor 1', locality: 'Madrid', postal_code: '28013', country_code: 'ES' },
};
const purchase = {
  profileUsername: 'p', country: 'ES', numberType: 'mobile', phoneNumber: '+34600000001',
  purchaseIntentId: 'intent-123456', endUser, acceptTerms: true, termsVersion: '2026-11-28',
};

describe('phone numbers', () => {
  test('every operation has a method, none marked not generally available', () => {
    for (const name of [
      'getPhoneNumbersConfig', 'listPhoneNumberCountries', 'searchAvailablePhoneNumbers', 'purchasePhoneNumber',
      'getPhoneNumberKycFields', 'submitPhoneNumberKyc', 'listPhoneNumbers', 'getPhoneNumber', 'releasePhoneNumber',
      'updatePhoneNumberVoice', 'sendPhoneNumberSms', 'listPhoneNumberMessages', 'listPhoneNumberCalls',
      'listPhoneNumberCodes', 'preparePhoneNumberWhatsapp', 'getPhoneNumberPortOutInfo', 'getPhoneNumbersUsage',
      'getPhoneNumberKycRemediation', 'remediatePhoneNumberKyc', 'replyPhoneNumberKycReviewer',
      'createPhoneNumberKycLink', 'listPhoneNumberKycLinks', 'revokePhoneNumberKycLink',
    ]) {
      assert.equal(typeof UploadPost.prototype[name], 'function', name);
      assert.ok(!UploadPost.OPENAPI_OPERATIONS[name][2].na, `${name} is marked not generally available`);
    }
  });

  test('searchAvailablePhoneNumbers sends the filters in the query', async () => {
    await client().searchAvailablePhoneNumbers({ country: 'ES', numberType: 'mobile', sms: true, limit: 5 });
    assert.equal(sent[0].method, 'get');
    assert.equal(sent[0].url, `${BASE}/available`);
    assert.deepEqual(sent[0].params, { country: 'ES', number_type: 'mobile', sms: 'true', limit: 5 });
  });

  test('purchasePhoneNumber sends a JSON body with end_user as given', async () => {
    await client().purchasePhoneNumber(purchase);
    assert.equal(sent[0].method, 'post');
    assert.equal(sent[0].url, `${BASE}/purchase`);
    assert.deepEqual(body(), {
      profile_username: 'p', country: 'ES', number_type: 'mobile', phone_number: '+34600000001',
      purchase_intent_id: 'intent-123456', end_user: endUser, accept_terms: true, terms_version: '2026-11-28',
    });
    assert.equal(sent[0].headers.Authorization, 'Apikey k');
  });

  test('consumers send immediate_start_consent on purchase and KYC', async () => {
    const individual = { ...endUser, type: 'individual' };
    await client().purchasePhoneNumber({ ...purchase, endUser: individual, immediateStartConsent: true });
    assert.equal(body(0).immediate_start_consent, true);
    await client().submitPhoneNumberKyc({ ...purchase, endUser: individual, immediateStartConsent: true, values: {} });
    assert.equal(body(1).immediate_start_consent, true);
    for (const type of ['PurchasePhoneNumberOptions', 'SubmitPhoneNumberKycOptions']) {
      const block = dts.split(`export interface ${type} extends ApiParams {`)[1].split('\n  }')[0];
      assert.match(block, /`individual` \(consumers\)[^*]*400 `immediate_start_consent_required`[^*]*\*\/\n {4}immediateStartConsent\?: boolean;/, type);
    }
    const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
    assert.match(readme, /immediateStartConsent: true, +\/\/ required when endUser.type is 'individual'/);
    assert.match(readme, /termsVersion: config.terms_version, \/\/ e.g. '2026-11-28'/);
  });

  test('submitPhoneNumberKyc sends values and base64 documents in JSON', async () => {
    const documents = { req_id: { filename: 'id.pdf', content_base64: Buffer.from('%PDF').toString('base64') } };
    await client().submitPhoneNumberKyc({ ...purchase, values: { req_tax: 'DE1' }, documents });
    assert.equal(sent[0].url, `${BASE}/kyc`);
    assert.deepEqual(body().documents, documents);
    assert.deepEqual(body().values, { req_tax: 'DE1' });
    assert.equal(body().end_user.first_name, 'Ana');
  });

  test('releasePhoneNumber sends confirm=true and the number in the path', async () => {
    await client().releasePhoneNumber({ numberId: 'pn_1', confirm: true });
    assert.equal(sent[0].method, 'delete');
    assert.equal(sent[0].url, `${BASE}/pn_1`);
    assert.deepEqual(sent[0].params, { confirm: 'true' });
    assert.equal(sent[0].data, undefined);
    assert.match(dts, /export interface ReleasePhoneNumberOptions extends ApiParams \{[^}]*\n {4}confirm: boolean;/);
  });

  test('the query parameters of a DELETE go in the query string, not in a JSON body', async () => {
    await client().disconnectChatgptAdsAccount({ adAccountId: 'acc', profileUsername: 'p' });
    assert.deepEqual(sent[0].params, { profile_username: 'p' });
    assert.equal(sent[0].data, undefined);
    await client().deletePinterestApi({ endpoint: 'boards/1', user: 'u', confirm: true });
    assert.deepEqual(sent[1].params, { user: 'u', confirm: 'true' });
    assert.equal(sent[1].data, undefined);
  });

  test('a missing number id fails before any request', async () => {
    await assert.rejects(() => client().sendPhoneNumberSms({ to: '+34600999888', text: 'hi' }), /number_id is required/);
    assert.equal(sent.length, 0);
  });

  test('SMS, voice, codes and WhatsApp go to the number', async () => {
    await client().sendPhoneNumberSms({ numberId: 'pn_1', to: '+34600999888', text: 'hi' });
    assert.equal(sent[0].url, `${BASE}/pn_1/sms`);
    assert.deepEqual(body(0), { to: '+34600999888', text: 'hi' });

    await client().updatePhoneNumberVoice({ numberId: 'pn_1', forward_to: null, voicemailEnabled: true, transcriptionLanguage: 'es' });
    assert.equal(sent[1].method, 'patch');
    assert.equal(sent[1].url, `${BASE}/pn_1/voice`);
    assert.deepEqual(body(1), { forward_to: null, voicemail_enabled: true, transcription_language: 'es' });

    await client().listPhoneNumberCodes({ numberId: 'pn_1', since: '2026-11-27T10:00:00Z' });
    assert.equal(sent[2].url, `${BASE}/pn_1/codes`);
    assert.deepEqual(sent[2].params, { since: '2026-11-27T10:00:00Z' });

    await client().preparePhoneNumberWhatsapp({ numberId: 'pn_1', language: 'es' });
    assert.equal(sent[3].url, `${BASE}/pn_1/whatsapp/prepare`);
    assert.deepEqual(body(3), { language: 'es' });

    await client().listPhoneNumberMessages({ numberId: 'pn_1', limit: 10, before: '2026-11-27T00:00:00Z' });
    assert.deepEqual(sent[4].params, { limit: 10, before: '2026-11-27T00:00:00Z' });
  });

  test('the phone webhook events can be subscribed', async () => {
    const events = ['sms_received', 'call_received', 'voicemail_received', 'phone_number_activated',
      'phone_number_declined', 'phone_number_released', 'phone_number_port_out',
      'phone_number_kyc_comment', 'phone_number_kyc_resubmitted'];
    await client().updateNotificationConfig({ webhookUrl: 'https://example.com/h', webhookEvents: events, channels: { webhook: true } });
    assert.deepEqual(body().webhook_events, events);
    const union = dts.split('export type PhoneNumberWebhookEvent =')[1].split(';')[0];
    const subscription = dts.split('export interface CreateWebhookSubscriptionOptions')[1].split('\n  }')[0];
    for (const event of events) {
      assert.ok(union.includes(`'${event}'`), `PhoneNumberWebhookEvent lacks ${event}`);
      assert.ok(subscription.includes(`"${event}"`), `createWebhookSubscription events lack ${event}`);
    }
    assert.match(dts, /\| 'comment_received'\n {4}\| PhoneNumberWebhookEvent;/);
    const payload = dts.split('export interface PhoneNumberWebhookPayload {')[1].split('\n  }')[0];
    assert.match(payload, /\n {4}comment\?: \{ id\?: string; from\?: 'reviewer' \| 'you'; body\?: string;/);
    assert.match(payload, /\n {4}order\?: 'same_order' \| 'already_ordered' \| 'new_order' \| 'new_order_other_number' \| 'order_unknown'/);
    const src = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
    assert.ok(src.includes('phone_number_kyc_comment, phone_number_kyc_resubmitted). `dm_received`'));
  });

  test('a declined review: read it, send only the corrections, answer the reviewer', async () => {
    await client().getPhoneNumberKycRemediation({ numberId: 'pn_1' });
    assert.equal(sent[0].method, 'get');
    assert.equal(sent[0].url, `${BASE}/pn_1/remediate`);
    assert.equal(sent[0].data, undefined);

    const documents = { req_id: { filename: 'id.pdf', content_base64: 'JVBERg==' } };
    await client().remediatePhoneNumberKyc({ numberId: 'pn_1', values: { req_tax: 'DE2' }, documents, phoneNumber: '+4930123' });
    assert.equal(sent[1].method, 'post');
    assert.equal(sent[1].url, `${BASE}/pn_1/remediate`);
    assert.deepEqual(body(1), { values: { req_tax: 'DE2' }, documents, phone_number: '+4930123' });

    await client().remediatePhoneNumberKyc({ numberId: 'pn_1', endUser });
    assert.deepEqual(body(2), { end_user: endUser });

    const attachments = [{ filename: 'id.png', content_base64: 'iVBORw==' }];
    await client().replyPhoneNumberKycReviewer({ numberId: 'pn_1', text: 'New ID attached', attachments });
    assert.equal(sent[3].method, 'post');
    assert.equal(sent[3].url, `${BASE}/pn_1/remediate/reply`);
    assert.deepEqual(body(3), { text: 'New ID attached', attachments });
    assert.match(dts, /export interface ReplyPhoneNumberKycReviewerOptions extends ApiParams \{[^}]*\n {4}text: string;/);
  });

  test('shareable KYC links: create with branding and redirect, list, revoke', async () => {
    const branding = { company_name: 'Acme', logo_url: 'https://example.com/l.png', brand_color: '#4F46E5' };
    await client().createPhoneNumberKycLink({
      profileUsername: 'client-a', country: 'ES', numberType: 'local', branding,
      redirectUrl: 'https://example.com/done', language: 'es',
    });
    assert.equal(sent[0].method, 'post');
    assert.equal(sent[0].url, `${BASE}/kyc/share`);
    assert.deepEqual(body(0), {
      profile_username: 'client-a', country: 'ES', number_type: 'local', branding,
      redirect_url: 'https://example.com/done', language: 'es',
    });
    assert.equal(sent[0].headers.Authorization, 'Apikey k');
    const options = dts.split('export interface CreatePhoneNumberKycLinkOptions extends ApiParams {')[1].split('\n  }')[0];
    for (const field of ['profileUsername: string;', 'country: string;', 'redirectUrl: string;']) {
      assert.ok(options.includes(`\n    ${field}`), field);
    }

    await client().listPhoneNumberKycLinks();
    assert.equal(sent[1].method, 'get');
    assert.equal(sent[1].url, `${BASE}/kyc/share`);

    await client().revokePhoneNumberKycLink({ linkId: 'kl_1' });
    assert.equal(sent[2].method, 'delete');
    assert.equal(sent[2].url, `${BASE}/kyc/share/kl_1`);
    assert.equal(sent[2].data, undefined);
    await assert.rejects(() => client().revokePhoneNumberKycLink({}), /link_id is required/);
    assert.equal(sent.length, 3);
  });

  test('the hosted KYC page endpoints are not SDK methods', () => {
    for (const [name, [, route]] of Object.entries(UploadPost.OPENAPI_OPERATIONS)) {
      assert.ok(!route.includes('phone-kyc'), name);
    }
  });

  test('a declined review keeps the payment: no text says it is refunded at once', () => {
    assert.ok(!/declined = refunded/i.test(shipped));
    assert.ok(!/declined[^.\n]{0,40}refunded at once/i.test(shipped.replace('no longer refunds at once', '')));
    const src = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
    const doc = (name) => src.split(`  async ${name}(options`)[0].split('/**').pop();
    assert.match(doc('submitPhoneNumberKyc'), /the payment is kept, the monthly charge paused; fix it with POST .*remediate \(not fixed in 30 days, or released = refunded\)/);
    assert.match(doc('remediatePhoneNumberKyc'), /Never charges again/);
    assert.match(doc('remediatePhoneNumberKyc'), /30 days unfixed = cancelled and refunded/);
    assert.match(doc('remediatePhoneNumberKyc'), /409 `phone_number_remediation_in_progress` or 503 `phone_numbers_capacity` \(payment kept\)/);
    assert.match(dts, /order\?: "same_order" \| "already_ordered" \| "new_order" \| "new_order_other_number" \| "order_unknown";/);
    assert.match(doc('releasePhoneNumber'), /declined \(`regulatory_declined`\) cancels the purchase and refunds it/);
    assert.match(doc('createPhoneNumberKycLink'), /billed to YOUR account/);
    const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
    assert.match(readme, /#### Fix a declined identity review\n\nA declined review does not refund at once/);
    assert.match(readme, /#### Let your customers verify their identity with a link/);
    assert.match(readme, /purchase is billed to \*\*your\*\* account/);
    assert.ok(readme.includes('(https://docs.upload-post.com/guides/phone-number-kyc-link)'));
  });

  test('purchase and KYC docs explain pending_payment; limits are integers', () => {
    const src = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
    for (const name of ['purchasePhoneNumber', 'submitPhoneNumberKyc']) {
      const doc = src.split(`  async ${name}(options`)[0].split('/**').pop();
      assert.match(doc, /`pending_payment` \(paid; our carrier is confirming the order/, name);
      assert.match(doc, /Repeating the same `purchase_intent_id` returns the same number/, name);
    }
    for (const type of ['SearchAvailablePhoneNumbersOptions', 'ListPhoneNumberMessagesOptions', 'ListPhoneNumberCallsOptions']) {
      const block = dts.split(`export interface ${type} extends ApiParams {`)[1].split('\n  }')[0];
      assert.match(block, /\n {4}limit\?: number;/, type);
    }
  });

  test('the shipped files never name the carrier', () => {
    assert.ok(!/tel[n]yx/i.test(shipped));
  });

  for (const marker of ['PHONE_NUMBERS_', 'UPLOADPOSTS_PHONE', '_ALLOWLIST']) {
    test(`the shipped files do not mention ${marker}`, () => {
      assert.ok(!shipped.includes(marker), marker);
    });
  }
});
