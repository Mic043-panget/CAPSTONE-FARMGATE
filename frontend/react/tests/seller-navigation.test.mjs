import assert from 'node:assert/strict';
import test from 'node:test';
import {
    findActiveSellerNavigationGroup,
    findActiveSellerNavigationItem,
    findSellerNavigationItem,
    sellerNavigationItemMatchesRoute,
} from './.seller-navigation-build/sellerNavigation.js';

test('active seller destination and group follow the current feature route', () => {
    const route = { page: 'seller-center', centerTab: 'marketing', centerSection: 'vouchers' };
    assert.equal(findActiveSellerNavigationItem(route)?.key, 'vouchers');
    assert.equal(findActiveSellerNavigationGroup(route), 'marketing');
});

test('specific aliases remain selectable while sharing an existing page', () => {
    const route = { page: 'account', settingsTab: 'shop' };
    assert.equal(findActiveSellerNavigationItem(route)?.key, 'shop-profile');
    assert.equal(findActiveSellerNavigationItem(route, 'identity-verification')?.key, 'identity-verification');
});

test('listing details and the existing pickup route keep their supported destinations active', () => {
    const route = { page: 'listing-detail' };
    assert.equal(findActiveSellerNavigationItem(route)?.key, 'all-listings');
    assert.equal(findActiveSellerNavigationGroup(route), 'livestock');
    assert.equal(findActiveSellerNavigationItem({ page: 'location', settingsTab: 'pickup' })?.key, 'delivery-payment');
    assert.equal(findActiveSellerNavigationItem({ page: 'returns' }), null);
});

test('action-only account controls do not masquerade as active content routes', () => {
    assert.equal(sellerNavigationItemMatchesRoute({
        key: 'switch-account',
        label: 'Switch Account',
        icon: 'users',
        route: { page: 'account', settingsTab: 'profile' },
        action: 'switch-account',
    }, { page: 'account', settingsTab: 'profile' }), false);
});

    test('seller home shortcuts and action counters resolve to existing seller destinations', () => {
        assert.equal(findSellerNavigationItem('my-orders')?.route.page, 'orders');
        assert.equal(findSellerNavigationItem('to-prepare'), null);
        assert.equal(findSellerNavigationItem('delivery-payment')?.route.page, 'location');
        assert.equal(findSellerNavigationItem('seller-academy'), null);
    });
