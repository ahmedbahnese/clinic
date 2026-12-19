import test from 'node:test';
import assert from 'node:assert/strict';
import {
  egyptianMobileInternational,
  contactPhoneTelLink,
  contactPhoneWhatsAppLink,
  contactPhoneStructuredData,
} from './contactPhone.ts';

// Inquiry phone WhatsApp/tel links — Ahmed 2026-12-18. The number comes
// from CMS settings; helpers derive the international form only.

test('local form 0155… becomes 20155… with tel and wa.me links', () => {
  assert.equal(egyptianMobileInternational('01556316528'), '201556316528');
  assert.equal(contactPhoneTelLink('01556316528'), 'tel:+201556316528');
  assert.equal(
    contactPhoneWhatsAppLink('01556316528'),
    'https://wa.me/201556316528'
  );
});

test('international forms +20… / 0020… / 20… normalize the same', () => {
  for (const raw of ['+201556316528', '00201556316528', '201556316528']) {
    assert.equal(egyptianMobileInternational(raw), '201556316528', raw);
  }
});

test('spaces, dashes and Arabic-Indic digits are accepted', () => {
  assert.equal(egyptianMobileInternational('0155 631 6528'), '201556316528');
  assert.equal(egyptianMobileInternational('0155-631-6528'), '201556316528');
  assert.equal(egyptianMobileInternational('٠١٥٥٦٣١٦٥٢٨'), '201556316528');
  assert.equal(egyptianMobileInternational('1556316528'), '201556316528');
});

test('empty or invalid input yields null (plain-text fallback)', () => {
  for (const raw of ['', '   ', null, undefined, '12345', '0451234567', '+441234567890', 'abcdefghijk']) {
    assert.equal(egyptianMobileInternational(raw), null, String(raw));
    assert.equal(contactPhoneTelLink(raw), null, String(raw));
    assert.equal(contactPhoneWhatsAppLink(raw), null, String(raw));
  }
});

test('structured-data telephone is +20 form, null for empty/placeholder', () => {
  assert.equal(contactPhoneStructuredData('01556316528'), '+201556316528');
  assert.equal(contactPhoneStructuredData('+20 155 631 6528'), '+201556316528');
  for (const raw of ['', '   ', null, undefined, 'XXXX', '01031234567', '12345']) {
    assert.equal(contactPhoneStructuredData(raw), null, String(raw));
  }
});
