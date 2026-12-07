export type WorkspaceRole = 'BUYER' | 'SELLER' | 'RIDER' | 'ADMIN';
export type FeatureIcon =
    | 'dashboard' | 'marketplace' | 'package' | 'clipboard' | 'truck' | 'wallet'
    | 'shield' | 'store' | 'settings' | 'megaphone' | 'users' | 'ticket'
    | 'gift' | 'graduation' | 'message' | 'star' | 'bell' | 'scan'
    | 'chart' | 'warning' | 'user' | 'calendar' | 'credit-card' | 'promotion';

export type FeatureIntroductionDefinition = {
    role: WorkspaceRole;
    title: string;
    description: string;
    icon: FeatureIcon;
    version: number;
};

export const featureIntroductions = {
    'buyer.marketplace': { role: 'BUYER', title: 'Marketplace', description: 'Explore livestock listings from eligible Farmgate sellers and compare the details that matter to you.', icon: 'marketplace', version: 1 },
    'buyer.promotions': { role: 'BUYER', title: 'Promotions & events', description: 'Find current promotions and Farmgate events in one place.', icon: 'promotion', version: 1 },
    'buyer.orders': { role: 'BUYER', title: 'Your orders', description: 'Follow order updates, delivery progress, payment status, and saved order records.', icon: 'clipboard', version: 1 },
    'buyer.chats': { role: 'BUYER', title: 'Chats', description: 'Ask sellers questions and keep order-related conversations connected to Farmgate.', icon: 'message', version: 1 },
    'buyer.notifications': { role: 'BUYER', title: 'Notifications', description: 'Review important account, order, chat, and marketplace updates.', icon: 'bell', version: 1 },
    'buyer.account': { role: 'BUYER', title: 'Account settings', description: 'Manage your profile, delivery addresses, security, and communication preferences.', icon: 'user', version: 1 },
    'seller.dashboard': { role: 'SELLER', title: 'Seller dashboard', description: 'See your shop activity, action items, recent orders, and performance at a glance.', icon: 'dashboard', version: 1 },
    'seller.listings': { role: 'SELLER', title: 'Livestock listings', description: 'Create and manage livestock details, prices, availability, and listing photos.', icon: 'package', version: 1 },
    'seller.orders': { role: 'SELLER', title: 'Orders', description: 'Review buyer orders and update fulfillment using the recorded order workflow.', icon: 'clipboard', version: 1 },
    'seller.delivery-payment': { role: 'SELLER', title: 'Delivery & pickup', description: 'Set a confirmed pickup location and manage the delivery options available to your shop.', icon: 'truck', version: 1 },
    'seller.earnings': { role: 'SELLER', title: 'Earnings & payouts', description: 'Review seller earnings, payout records, and available payment details.', icon: 'wallet', version: 1 },
    'seller.marketing': { role: 'SELLER', title: 'Promotions', description: 'Manage eligible listing promotions and review their current status.', icon: 'megaphone', version: 1 },
    'seller.shop-profile': { role: 'SELLER', title: 'Farm profile', description: 'Manage your public shop information and preview how your farm appears to buyers.', icon: 'store', version: 1 },
    'seller.security': { role: 'SELLER', title: 'Account security', description: 'Manage your sign-in password, verified phone, and account protection settings.', icon: 'shield', version: 1 },
    'seller.complaints': { role: 'SELLER', title: 'Complaints & cases', description: 'Review order cases and respond with relevant information through the supported workflow.', icon: 'warning', version: 1 },
    'seller.reviews': { role: 'SELLER', title: 'Reviews', description: 'Read buyer feedback and manage review reports available to your shop.', icon: 'star', version: 1 },
    'seller.chats': { role: 'SELLER', title: 'Chats', description: 'Respond to buyer questions and keep conversations in Farmgate.', icon: 'message', version: 1 },
    'seller.notifications': { role: 'SELLER', title: 'Notifications', description: 'Review order, chat, moderation, and account updates that need your attention.', icon: 'bell', version: 1 },
    'seller.reports': { role: 'SELLER', title: 'Reports', description: 'Filter shop activity and review order and listing summaries.', icon: 'chart', version: 1 },
    'seller.account': { role: 'SELLER', title: 'Seller settings', description: 'Manage your seller profile, shop information, security, preferences, and pickup settings.', icon: 'settings', version: 1 },
    'rider.dashboard': { role: 'RIDER', title: 'Rider dashboard', description: 'Review delivery activity, performance totals, and recent status changes.', icon: 'dashboard', version: 1 },
    'rider.nearby-orders': { role: 'RIDER', title: 'Nearby orders', description: 'Review eligible delivery offers and their approximate pickup and drop-off areas.', icon: 'marketplace', version: 1 },
    'rider.deliveries': { role: 'RIDER', title: 'My deliveries', description: 'Manage assigned deliveries and follow the required pickup and handover steps.', icon: 'truck', version: 1 },
    'rider.delivery-history': { role: 'RIDER', title: 'Delivery history', description: 'Find completed and past delivery records using status and search filters.', icon: 'clipboard', version: 1 },
    'rider.scanner': { role: 'RIDER', title: 'QR scanner', description: 'Verify the assigned order using the existing QR and delivery confirmation requirements.', icon: 'scan', version: 1 },
    'rider.earnings': { role: 'RIDER', title: 'Earnings', description: 'Review recorded delivery earnings, payout status, and payment history.', icon: 'wallet', version: 1 },
    'rider.events': { role: 'RIDER', title: 'Events', description: 'View Farmgate events and calendar information available to your account.', icon: 'calendar', version: 1 },
    'rider.chats': { role: 'RIDER', title: 'Chats', description: 'Review delivery-related conversations while keeping customer information protected.', icon: 'message', version: 1 },
    'rider.notifications': { role: 'RIDER', title: 'Notifications', description: 'Review delivery offers, assignment changes, and account updates.', icon: 'bell', version: 1 },
    'rider.reports': { role: 'RIDER', title: 'Reports', description: 'Filter your delivery records and review completion activity.', icon: 'chart', version: 1 },
    'rider.account': { role: 'RIDER', title: 'Rider settings', description: 'Manage your profile, delivery preferences, vehicle details, payout destination, and location permissions.', icon: 'settings', version: 1 },
    'rider.security': { role: 'RIDER', title: 'Rider account security', description: 'Manage your password and verified contact details.', icon: 'shield', version: 1 },
    'rider.vehicle': { role: 'RIDER', title: 'Vehicle information', description: 'Review approved vehicle details and submit updates for administrator review.', icon: 'truck', version: 1 },
    'rider.location-permissions': { role: 'RIDER', title: 'Location permissions', description: 'Review browser location access and control when delivery location sharing is started.', icon: 'shield', version: 1 },
    'admin.dashboard': { role: 'ADMIN', title: 'Admin dashboard', description: 'Monitor marketplace operations and open the records that need review.', icon: 'dashboard', version: 1 },
    'admin.users': { role: 'ADMIN', title: 'Users & accounts', description: 'Review account records and use the available account-management controls.', icon: 'users', version: 1 },
    'admin.listings': { role: 'ADMIN', title: 'Listing moderation', description: 'Review marketplace listings and apply the existing moderation workflow.', icon: 'package', version: 1 },
    'admin.orders': { role: 'ADMIN', title: 'Orders', description: 'Inspect order history and the current fulfillment and payment status.', icon: 'clipboard', version: 1 },
    'admin.transactions': { role: 'ADMIN', title: 'Transactions', description: 'Review authorized transaction, order, and delivery activity.', icon: 'clipboard', version: 1 },
    'admin.payments': { role: 'ADMIN', title: 'Payments', description: 'Review payment operations and reconciliation records available to administrators.', icon: 'credit-card', version: 1 },
    'admin.deliveries': { role: 'ADMIN', title: 'Deliveries', description: 'Monitor authorized delivery records, rider assignments, and completion evidence.', icon: 'truck', version: 1 },
    'admin.categories': { role: 'ADMIN', title: 'Categories', description: 'Manage active livestock categories used by the marketplace.', icon: 'package', version: 1 },
    'admin.complaints': { role: 'ADMIN', title: 'Complaints & disputes', description: 'Review reported cases and follow the established resolution workflow.', icon: 'warning', version: 1 },
    'admin.reviews': { role: 'ADMIN', title: 'Review moderation', description: 'Inspect reported reviews and apply the available moderation actions.', icon: 'star', version: 1 },
    'admin.riders': { role: 'ADMIN', title: 'Rider applications', description: 'Review rider applications and approved vehicle-change requests.', icon: 'shield', version: 1 },
    'admin.promotions': { role: 'ADMIN', title: 'Promotions & events', description: 'Review platform promotions and event records.', icon: 'megaphone', version: 1 },
    'admin.seller-center': { role: 'ADMIN', title: 'Seller Center administration', description: 'Manage Seller Academy content and review shop-closure requests.', icon: 'store', version: 1 },
    'admin.notifications': { role: 'ADMIN', title: 'Notifications', description: 'Review administrative alerts and follow their links to authorized records.', icon: 'bell', version: 1 },
    'admin.reports': { role: 'ADMIN', title: 'Reports', description: 'Filter operational records and review the available marketplace summaries.', icon: 'chart', version: 1 },
    'admin.chats': { role: 'ADMIN', title: 'Chats', description: 'Review conversations that are available under administrator permissions.', icon: 'message', version: 1 },
    'admin.security': { role: 'ADMIN', title: 'Security history', description: 'Review audit activity and account-security records.', icon: 'shield', version: 1 },
    'admin.settings': { role: 'ADMIN', title: 'System settings', description: 'Manage available platform settings and review configuration changes.', icon: 'settings', version: 1 },
} as const satisfies Record<string, FeatureIntroductionDefinition>;

export type FeatureIntroductionKey = keyof typeof featureIntroductions;

export function featuresForRole(role: WorkspaceRole): [FeatureIntroductionKey, FeatureIntroductionDefinition][] {
    return (Object.entries(featureIntroductions) as [FeatureIntroductionKey, FeatureIntroductionDefinition][])
        .filter(([, feature]) => feature.role === role);
}
