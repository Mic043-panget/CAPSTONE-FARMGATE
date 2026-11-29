import assert from 'node:assert/strict';
import test from 'node:test';
import {
    conditional,
    dateRange,
    dateTimeRange,
    decimalNumber,
    email,
    imageUpload,
    livestockAge,
    normalizePhilippineMobileNumber,
    numericalRange,
    password,
    passwordConfirmation,
    positiveNumber,
    requiredCheckbox,
    requiredSelection,
    stockQuantity,
    validDate,
    validDateTime,
    validUrl,
    verificationCode,
} from './.validation-build/validation.js';

test('email and configurable password validation provide field-specific messages', () => {
    assert.equal(email(''), 'Email is required.');
    assert.equal(email('not-an-email'), 'Enter a valid email address.');
    assert.equal(email('buyer@example.com'), null);
    assert.equal(password('short', { minimumLength: 10 }), 'Use at least 10 characters.');
    assert.equal(password('abcdefgh', { minimumLength: 8 }), null);
    assert.equal(password('Abcdefg1!', {
        minimumLength: 8,
        maximumLength: 12,
        requireUppercase: true,
        requireLowercase: true,
        requireNumber: true,
        requireSymbol: true,
    }), null);
    assert.equal(password('abcdefgh', { requireUppercase: true }), 'Include at least one uppercase letter.');
    assert.equal(password('A'.repeat(13), { maximumLength: 12 }), 'Use no more than 12 characters.');
    assert.equal(passwordConfirmation('different', 'password'), 'Passwords do not match.');
    assert.equal(passwordConfirmation('password', 'password'), null);
});

test('Philippine mobile normalization accepts the backend-supported formats', () => {
    assert.equal(normalizePhilippineMobileNumber('0917 123 4567'), '09171234567');
    assert.equal(normalizePhilippineMobileNumber('+63 (917) 123-4567'), '09171234567');
    assert.equal(normalizePhilippineMobileNumber('0212345678'), null);
});

test('numeric validators reject empty, non-finite, and unsupported values', () => {
    assert.notEqual(positiveNumber('   ', 'Price'), null);
    assert.notEqual(positiveNumber('Infinity', 'Price'), null);
    assert.notEqual(positiveNumber('NaN', 'Price'), null);
    assert.notEqual(positiveNumber('1e3', 'Price'), null);
    assert.equal(positiveNumber('0.01', 'Price'), null);
    assert.equal(stockQuantity('4', 'Quantity', 1, 10), null);
    assert.notEqual(stockQuantity('4.5', 'Quantity'), null);
    assert.notEqual(stockQuantity('9007199254740992', 'Quantity'), null);
    assert.equal(decimalNumber('1.25', 'Weight'), null);
    assert.notEqual(decimalNumber('-1', 'Weight'), null);
    assert.equal(numericalRange('90', 'Latitude', -90, 90), null);
    assert.notEqual(numericalRange('91', 'Latitude', -90, 90), null);
    assert.equal(livestockAge('600'), null);
    assert.notEqual(livestockAge('601'), null);
});

test('date, URL, selection, checkbox, and verification validators enforce their inputs', () => {
    assert.equal(validDate('2026-02-28'), null);
    assert.notEqual(validDate('2026-02-30'), null);
    assert.equal(dateRange('2026-01-01', '2026-01-02'), null);
    assert.notEqual(dateRange('2026-01-02', '2026-01-01'), null);
    assert.equal(validDateTime('2026-02-28T09:30'), null);
    assert.notEqual(validDateTime('2026-02-30T09:30'), null);
    assert.equal(dateTimeRange('2026-02-28T09:30', '2026-02-28T10:00'), null);
    assert.notEqual(dateTimeRange('2026-02-28T10:00', '2026-02-28T09:30'), null);
    assert.equal(validUrl('https://farmgates.site'), null);
    assert.notEqual(validUrl('javascript:alert(1)'), null);
    assert.equal(requiredSelection('BUYER', 'account type'), null);
    assert.notEqual(requiredSelection('', 'account type'), null);
    assert.notEqual(requiredCheckbox(false, 'the policy'), null);
    assert.equal(verificationCode('123456'), null);
    assert.notEqual(verificationCode('12345'), null);
});

test('image upload validation checks supported formats and configured size limits', () => {
    const png = new File(['image'], 'listing.png', { type: 'image/png' });
    const maximumSizePng = new File([new Uint8Array(100)], 'listing.png', { type: 'image/png' });
    const gif = new File(['image'], 'listing.gif', { type: 'image/gif' });
    assert.equal(imageUpload(png, { required: true, maximumBytes: 100 }), null);
    assert.equal(imageUpload(maximumSizePng, { required: true, maximumBytes: 100 }), null);
    assert.notEqual(imageUpload(gif, { required: true }), null);
    assert.notEqual(imageUpload(maximumSizePng, { maximumBytes: 99 }), null);
    assert.notEqual(imageUpload(null, { required: true }), null);
    assert.equal(conditional('value', false, () => 'Invalid.'), null);
});
