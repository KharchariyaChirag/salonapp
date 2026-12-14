export const USER_ROLES = ['OWNER_ADMIN', 'EMPLOYEE'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const RATE_MODES = ['FIXED', 'PERCENT'] as const;
export type RateMode = (typeof RATE_MODES)[number];

export const ENTRY_STATUSES = ['ACTIVE', 'VOIDED'] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

export const CROWD_LEVELS = ['CLOSED', 'QUIET', 'MODERATE', 'BUSY', 'FULL', 'UNKNOWN'] as const;
export type CrowdLevel = (typeof CROWD_LEVELS)[number];

export const RESOURCE_STATUSES = ['AVAILABLE', 'BUSY', 'ON_BREAK', 'OFF_DUTY'] as const;
export type ResourceStatus = (typeof RESOURCE_STATUSES)[number];

export const PICKUP_PAYMENT_METHODS = ['PAY_AT_SHOP'] as const;
export type PickupPaymentMethod = (typeof PICKUP_PAYMENT_METHODS)[number];

export const PICKUP_FULFILLMENT_TYPES = ['SHOP_PICKUP'] as const;
export type PickupFulfillmentType = (typeof PICKUP_FULFILLMENT_TYPES)[number];

export const PICKUP_ORDER_STATUSES = [
  'CONFIRMED',
  'READY',
  'PICKED_UP',
  'CANCELLED',
  'EXPIRED',
] as const;
export type PickupOrderStatus = (typeof PICKUP_ORDER_STATUSES)[number];

export const PICKUP_ORDER_ACTIONS = ['MARK_READY', 'COMPLETE_PICKUP', 'CANCEL'] as const;
export type PickupOrderAction = (typeof PICKUP_ORDER_ACTIONS)[number];
