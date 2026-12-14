import type { CrowdLevel } from '@salonlive/shared';

export interface PublicTrafficMessages {
  liveStatusHeading: string;
  openNow: string;
  closed: string;
  availabilitySuffix: string;
  freeLabel: string;
  busyLabel: string;
  waitingTitle: string;
  walkInReady: string;
  waitingSuffix: string;
  estWaitPrefix: string;
  minsSuffix: string;
  liveConnectedPrefix: string;
  staleLabel: string;
  offlinePrefix: string;
  pausedTitle: string;
  pausedMessage: string;
  refreshNow: string;
  staleBannerTitle: string;
  shareButton: string;
  linkCopied: string;
  unavailableTitle: string;
  unavailableDescription: string;
  installTitle: string;
  installDescription: string;
  installButton: string;
  locationAreaHeading: string;
  productsHeading: string;
  productsSubheading: string;
  tabLiveTrack: string;
  tabProducts: string;
  noProductsTitle: string;
  noProductsDescription: string;
  inStockSuffix: string;
  outOfStockLabel: string;
  payAtShopLabel: string;
  crowdLabels: Record<CrowdLevel, { label: string; summary: string }>;
}

/**
 * Externalized copy dictionary (English default; structured for future Gujarati/Hindi support).
 */
export const EN_PUBLIC_MESSAGES: PublicTrafficMessages = {
  liveStatusHeading: 'Live Walk-In Status',
  openNow: 'Open Now',
  closed: 'Closed',
  availabilitySuffix: 'Availability',
  freeLabel: 'Free',
  busyLabel: 'Busy',
  waitingTitle: 'Waiting & Estimated Wait',
  walkInReady: 'Walk-in ready',
  waitingSuffix: 'waiting',
  estWaitPrefix: 'Est. wait:',
  minsSuffix: 'mins',
  liveConnectedPrefix: 'Live • Updated',
  staleLabel: 'Status may be outdated • Updated',
  offlinePrefix: 'Offline / Reconnecting • Last update',
  pausedTitle: 'Live connection paused',
  pausedMessage: 'Showing the last received status while reconnecting automatically.',
  refreshNow: 'Refresh Now',
  staleBannerTitle: 'Status may be outdated',
  shareButton: 'Share Live Status',
  linkCopied: 'Link Copied!',
  unavailableTitle: 'Live status unavailable',
  unavailableDescription:
    "This location's public live status page is currently disabled or does not exist.",
  installTitle: 'Save for quick check-ins',
  installDescription: 'Add this salon status page to your home screen for 1-tap access.',
  installButton: 'Add to Home Screen',
  locationAreaHeading: 'Salon Area & Address',
  productsHeading: 'Products at This Salon',
  productsSubheading: 'Available at our counter • Pay cash when you pick up in store',
  tabLiveTrack: 'Live Track',
  tabProducts: 'Products',
  noProductsTitle: 'No products listed yet',
  noProductsDescription: 'This salon has not added shelf products yet. Check Live Track for walk-in status.',
  inStockSuffix: 'left',
  outOfStockLabel: 'Out of stock',
  payAtShopLabel: 'Pay at Shop',
  crowdLabels: {
    QUIET: {
      label: 'Quiet',
      summary: 'Quiet right now — great time to walk in!',
    },
    MODERATE: {
      label: 'Moderate',
      summary: 'Moderate — a short wait is possible.',
    },
    BUSY: {
      label: 'Busy',
      summary: 'Busy — most chairs are occupied.',
    },
    FULL: {
      label: 'Full',
      summary: 'Full — please expect a wait.',
    },
    CLOSED: {
      label: 'Closed',
      summary: 'Closed right now — check back during salon hours.',
    },
    UNKNOWN: {
      label: 'Not Updated',
      summary: 'Status has not been updated recently.',
    },
  },
};
