export type SellerPage =
    | 'dashboard'
    | 'orders'
    | 'payouts'
    | 'notifications'
    | 'listings'
    | 'listing-detail'
    | 'inventory'
    | 'promotions'
    | 'seller-center'
    | 'complaints'
    | 'reviews'
    | 'reports'
    | 'chats'
    | 'location'
    | 'account';

export type SellerSettingsTab = 'profile' | 'shop' | 'password' | 'phone' | 'preferences' | 'pickup' | 'payments';
export type SellerCenterTab = 'marketing' | 'closure';
export type SellerCenterSection = 'followers' | 'announcements' | 'vouchers' | 'referrals' | 'closure';
export type SellerNavigationBadge = 'orders' | 'notifications' | 'complaints' | 'chats';
export type SellerNavigationGroupId =
    | 'orders'
    | 'livestock'
    | 'buyers'
    | 'marketing'
    | 'business'
    | 'my-farm'
    | 'help-support'
    | 'account';

export type SellerNavigationRoute = {
    page: SellerPage;
    settingsTab?: SellerSettingsTab;
    centerTab?: SellerCenterTab;
    centerSection?: SellerCenterSection;
};

export type SellerNavigationItem = {
    key: string;
    label: string;
    icon: string;
    route: SellerNavigationRoute;
    activePages?: SellerPage[];
    badge?: SellerNavigationBadge;
    verificationBadge?: boolean;
    action?: 'add-listing' | 'storefront-preview' | 'help-center' | 'switch-account' | 'logout';
};

export type SellerNavigationGroup = {
    id: SellerNavigationGroupId;
    label: string;
    icon: string;
    items: SellerNavigationItem[];
};

export const sellerDashboardNavigationItem: SellerNavigationItem = {
    key: 'dashboard',
    label: 'Dashboard',
    icon: 'dashboard',
    route: { page: 'dashboard' },
};

export const sellerNavigationGroups: SellerNavigationGroup[] = [
    {
        id: 'orders',
        label: 'Orders',
        icon: 'orders',
        items: [
            { key: 'my-orders', label: 'My Orders', icon: 'orders', route: { page: 'orders' }, badge: 'orders' },
            { key: 'complaints-disputes', label: 'Complaints & Disputes', icon: 'complaints', route: { page: 'complaints' }, badge: 'complaints' },
        ],
    },
    {
        id: 'livestock',
        label: 'Livestock',
        icon: 'listings',
        items: [
            { key: 'all-listings', label: 'All Listings', icon: 'listings', route: { page: 'listings' }, activePages: ['listing-detail'] },
            { key: 'add-listing', label: 'Add Listing', icon: 'listings', route: { page: 'listings' }, activePages: ['listing-detail'], action: 'add-listing' },
            { key: 'inventory', label: 'Inventory', icon: 'listings', route: { page: 'inventory' } },
        ],
    },
    {
        id: 'buyers',
        label: 'Buyers',
        icon: 'users',
        items: [
            { key: 'chats', label: 'Chats', icon: 'chats', route: { page: 'chats' }, badge: 'chats' },
            { key: 'reviews', label: 'Reviews', icon: 'reviews', route: { page: 'reviews' } },
            { key: 'followers', label: 'Followers', icon: 'users', route: { page: 'seller-center', centerTab: 'marketing', centerSection: 'followers' } },
        ],
    },
    {
        id: 'marketing',
        label: 'Marketing',
        icon: 'promotions',
        items: [
            { key: 'promotions', label: 'Promotions', icon: 'promotions', route: { page: 'promotions' } },
            { key: 'announcements', label: 'Announcements', icon: 'notifications', route: { page: 'seller-center', centerTab: 'marketing', centerSection: 'announcements' } },
            { key: 'vouchers', label: 'Vouchers', icon: 'promotions', route: { page: 'seller-center', centerTab: 'marketing', centerSection: 'vouchers' } },
            { key: 'referrals', label: 'Referrals', icon: 'users', route: { page: 'seller-center', centerTab: 'marketing', centerSection: 'referrals' } },
        ],
    },
    {
        id: 'business',
        label: 'Business',
        icon: 'reports',
        items: [
            { key: 'analytics', label: 'Analytics', icon: 'reports', route: { page: 'reports' } },
            { key: 'earnings-payouts', label: 'Earnings & Payouts', icon: 'earnings', route: { page: 'payouts' } },
        ],
    },
    {
        id: 'my-farm',
        label: 'My Farm',
        icon: 'settings',
        items: [
            { key: 'shop-profile', label: 'Shop Profile', icon: 'settings', route: { page: 'account', settingsTab: 'shop' } },
            { key: 'delivery-payment', label: 'Delivery & Payment', icon: 'deliveries', route: { page: 'location', settingsTab: 'pickup' } },
            { key: 'payment-methods', label: 'Payment Methods', icon: 'settings', route: { page: 'account', settingsTab: 'payments' } },
            { key: 'shop-settings', label: 'Shop Settings', icon: 'settings', route: { page: 'account', settingsTab: 'shop' } },
            { key: 'identity-verification', label: 'Identity Verification', icon: 'security', route: { page: 'account', settingsTab: 'shop' }, verificationBadge: true },
            { key: 'shop-closure', label: 'Shop Closure', icon: 'security', route: { page: 'seller-center', centerTab: 'closure', centerSection: 'closure' } },
            { key: 'view-storefront', label: 'View Storefront', icon: 'listings', route: { page: 'dashboard' }, action: 'storefront-preview' },
        ],
    },
    {
        id: 'help-support',
        label: 'Help & Support',
        icon: 'chats',
        items: [
            { key: 'help-center', label: 'Help Center', icon: 'security', route: { page: 'account', settingsTab: 'profile' }, action: 'help-center' },
        ],
    },
    {
        id: 'account',
        label: 'Account',
        icon: 'settings',
        items: [
            { key: 'notifications', label: 'Notifications', icon: 'notifications', route: { page: 'notifications' }, badge: 'notifications' },
            { key: 'account-settings', label: 'Account Settings', icon: 'settings', route: { page: 'account', settingsTab: 'profile' } },
            { key: 'switch-account', label: 'Switch Account', icon: 'users', route: { page: 'account', settingsTab: 'profile' }, action: 'switch-account' },
            { key: 'logout', label: 'Log out', icon: 'security', route: { page: 'account', settingsTab: 'profile' }, action: 'logout' },
        ],
    },
];

export function sellerNavigationItemMatchesRoute(item: SellerNavigationItem, route: SellerNavigationRoute): boolean {
    if (item.action === 'switch-account' || item.action === 'logout') return false;
    const matchesPage = item.route.page === route.page || item.activePages?.includes(route.page) === true;
    if (!matchesPage) return false;
    if (item.route.settingsTab && item.route.settingsTab !== route.settingsTab) return false;
    if (item.route.centerTab && item.route.centerTab !== route.centerTab) return false;
    if (item.route.centerSection && item.route.centerSection !== route.centerSection) return false;
    return true;
}

export function findSellerNavigationItem(key: string): SellerNavigationItem | null {
    if (sellerDashboardNavigationItem.key === key) return sellerDashboardNavigationItem;
    return sellerNavigationGroups.flatMap((group) => group.items).find((item) => item.key === key) ?? null;
}

export function findActiveSellerNavigationItem(
    route: SellerNavigationRoute,
    selectedKey?: string,
): SellerNavigationItem | null {
    const items = [sellerDashboardNavigationItem, ...sellerNavigationGroups.flatMap((group) => group.items)];
    const matches = items.filter((item) => sellerNavigationItemMatchesRoute(item, route)
        && (!item.action || item.key === selectedKey));
    return matches.find((item) => item.key === selectedKey) ?? matches[0] ?? null;
}

export function findActiveSellerNavigationGroup(
    route: SellerNavigationRoute,
    selectedKey?: string,
): SellerNavigationGroupId | null {
    const activeItem = findActiveSellerNavigationItem(route, selectedKey);
    if (!activeItem) return null;
    return sellerNavigationGroups.find((group) => group.items.some((item) => item.key === activeItem.key))?.id ?? null;
}
