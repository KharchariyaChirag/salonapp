import { z } from 'zod';
import { CROWD_LEVELS, ENTRY_STATUSES, RATE_MODES, RESOURCE_STATUSES, USER_ROLES } from './enums.js';

export const HealthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.string(),
  db: z.enum(['connected', 'disconnected']),
  timestampUtc: z.string(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ProblemDetailsSchema = z.object({
  type: z.string().default('about:blank'),
  title: z.string(),
  status: z.number().int(),
  detail: z.string().optional(),
  instance: z.string().optional(),
});

export type ProblemDetails = z.infer<typeof ProblemDetailsSchema>;

export const PublicTrafficDtoSchema = z.object({
  slug: z.string(),
  displayName: z.string(),
  isOpen: z.boolean(),
  crowdLevel: z.enum(CROWD_LEVELS),
  availableCount: z.number().int().nonnegative(),
  busyCount: z.number().int().nonnegative(),
  onBreakCount: z.number().int().nonnegative().optional(),
  waitingCount: z.number().int().nonnegative().nullable(),
  estimatedWaitMin: z.number().int().nonnegative().nullable(),
  estimatedWaitMax: z.number().int().nonnegative().nullable(),
  resourceLabel: z.string(),
  updatedAtUtc: z.string(),
  staleAfterMinutes: z.number().int().positive(),
  version: z.number().int().nonnegative(),
});

export type PublicTrafficDto = z.infer<typeof PublicTrafficDtoSchema>;

// --- Phase 1 Schemas ---

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(120).optional(),
  active: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const LoginRequestSchema = z.object({
  identifier: z.string().trim().min(3).max(190),
  password: z.string().min(1).max(128),
});

export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AcceptInviteRequestSchema = z.object({
  token: z.string().trim().min(16).max(256),
  newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export type AcceptInviteRequest = z.infer<typeof AcceptInviteRequestSchema>;

export const AuthSessionDtoSchema = z.object({
  user: z.object({
    id: z.string().uuid(),
    identifier: z.string(),
    displayName: z.string(),
  }),
  membership: z.object({
    businessId: z.string().uuid(),
    businessName: z.string(),
    role: z.enum(USER_ROLES),
    locationId: z.string().uuid(),
    locationName: z.string(),
    locationSlug: z.string(),
  }),
  employeeId: z.string().uuid().nullable(),
  csrfToken: z.string(),
});

export type AuthSessionDto = z.infer<typeof AuthSessionDtoSchema>;

export const BusinessSummaryDtoSchema = z.object({
  business: z.object({
    id: z.string().uuid(),
    name: z.string(),
    type: z.string(),
    timezone: z.string(),
    currency: z.string(),
  }),
  location: z.object({
    id: z.string().uuid(),
    name: z.string(),
    slug: z.string(),
    publicEnabled: z.boolean(),
  }),
  onboarding: z
    .object({
      servicesCount: z.number().int().nonnegative(),
      employeesCount: z.number().int().nonnegative(),
      ratesCount: z.number().int().nonnegative(),
      missingRatePairsCount: z.number().int().nonnegative(),
    })
    .optional(),
});

export type BusinessSummaryDto = z.infer<typeof BusinessSummaryDtoSchema>;

export const UpdateBusinessSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  locationName: z.string().trim().min(2).max(160).optional(),
  publicEnabled: z.boolean().optional(),
});

export type UpdateBusinessRequest = z.infer<typeof UpdateBusinessSchema>;

export const CreateEmployeeSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
  identifier: z.string().trim().min(3).max(190).toLowerCase(),
});

export type CreateEmployeeRequest = z.infer<typeof CreateEmployeeSchema>;

export const UpdateEmployeeSchema = z.object({
  displayName: z.string().trim().min(2).max(120).optional(),
  active: z.boolean().optional(),
});

export type UpdateEmployeeRequest = z.infer<typeof UpdateEmployeeSchema>;

export const EmployeeDtoSchema = z.object({
  id: z.string().uuid(),
  displayName: z.string(),
  identifier: z.string(),
  locationId: z.string().uuid(),
  active: z.boolean(),
  hasPasswordSet: z.boolean(),
  createdAtUtc: z.string(),
});

export type EmployeeDto = z.infer<typeof EmployeeDtoSchema>;

export const CreateServiceSchema = z.object({
  name: z.string().trim().min(2).max(140),
  category: z.string().trim().min(1).max(64).default('General'),
  defaultPricePaise: z.number().int().min(0).max(100_000_000),
});

export type CreateServiceRequest = z.infer<typeof CreateServiceSchema>;

export const UpdateServiceSchema = z.object({
  version: z.number().int().min(1),
  name: z.string().trim().min(2).max(140).optional(),
  category: z.string().trim().min(1).max(64).optional(),
  defaultPricePaise: z.number().int().min(0).max(100_000_000).optional(),
  active: z.boolean().optional(),
});

export type UpdateServiceRequest = z.infer<typeof UpdateServiceSchema>;

export const ServiceDtoSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  category: z.string(),
  defaultPricePaise: z.number().int().nonnegative(),
  active: z.boolean(),
  version: z.number().int().positive(),
  createdAtUtc: z.string(),
});

export type ServiceDto = z.infer<typeof ServiceDtoSchema>;

export const PutEmployeeRatesSchema = z.object({
  items: z
    .array(
      z.object({
        serviceId: z.string().uuid(),
        mode: z.enum(RATE_MODES),
        value: z.number().int().min(0).max(100_000_000),
        confirmAbovePrice: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(200),
});

export type PutEmployeeRatesRequest = z.infer<typeof PutEmployeeRatesSchema>;

export const EmployeeRateItemDtoSchema = z.object({
  serviceId: z.string().uuid(),
  serviceName: z.string(),
  serviceCategory: z.string(),
  defaultPricePaise: z.number().int().nonnegative(),
  serviceActive: z.boolean(),
  rate: z
    .object({
      id: z.string().uuid(),
      mode: z.enum(RATE_MODES),
      value: z.number().int().nonnegative(),
      effectiveFromUtc: z.string(),
    })
    .nullable(),
});

export type EmployeeRateItemDto = z.infer<typeof EmployeeRateItemDtoSchema>;

// --- Phase 2 Schemas ---

export const CalendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');

export const StaffServiceItemDtoSchema = z.object({
  serviceId: z.string().uuid(),
  name: z.string(),
  category: z.string(),
  defaultPricePaise: z.number().int().nonnegative(),
  eligible: z.boolean(),
  rateMode: z.enum(RATE_MODES).nullable(),
  rateValue: z.number().int().nonnegative().nullable(),
  unitEarningPaise: z.number().int().nonnegative().nullable(),
});

export type StaffServiceItemDto = z.infer<typeof StaffServiceItemDtoSchema>;

export const EntriesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  date: CalendarDateSchema.optional(),
  fromDate: CalendarDateSchema.optional(),
  toDate: CalendarDateSchema.optional(),
  employeeId: z.string().uuid().optional(),
  status: z.enum(['ACTIVE', 'VOIDED', 'ALL']).default('ACTIVE'),
});

export const CreateServiceEntrySchema = z.object({
  serviceId: z.string().uuid(),
  quantity: z.number().int().min(1).max(1000).default(1),
  idempotencyKey: z.string().trim().min(8).max(128),
  completedAtUtc: z.string().datetime().optional(),
  note: z.string().trim().max(240).optional(),
  employeeId: z.string().uuid().optional(),
  unitPriceOverridePaise: z.number().int().min(0).max(100_000_000).optional(),
  reason: z.string().trim().min(3).max(240).optional(),
});

export type CreateServiceEntryRequest = z.infer<typeof CreateServiceEntrySchema>;

export const PatchServiceEntrySchema = z.object({
  version: z.number().int().min(1),
  serviceId: z.string().uuid().optional(),
  employeeId: z.string().uuid().optional(),
  quantity: z.number().int().min(1).max(1000).optional(),
  completedAtUtc: z.string().datetime().optional(),
  note: z.string().trim().max(240).nullable().optional(),
  unitPriceOverridePaise: z.number().int().min(0).max(100_000_000).optional(),
  reason: z.string().trim().min(3).max(240).optional(),
});

export type PatchServiceEntryRequest = z.infer<typeof PatchServiceEntrySchema>;

export const VoidServiceEntrySchema = z.object({
  version: z.number().int().min(1),
  reason: z.string().trim().min(3, 'Please enter a short reason for cancelling').max(240),
});

export type VoidServiceEntryRequest = z.infer<typeof VoidServiceEntrySchema>;

export const ServiceEntryDtoSchema = z.object({
  id: z.string().uuid(),
  locationId: z.string().uuid(),
  employeeId: z.string().uuid(),
  employeeName: z.string(),
  serviceId: z.string().uuid(),
  serviceName: z.string(),
  completedAtUtc: z.string(),
  businessDate: z.string(),
  quantity: z.number().int().positive(),
  unitPriceSnapshotPaise: z.number().int().nonnegative(),
  rateModeSnapshot: z.enum(RATE_MODES),
  rateValueSnapshot: z.number().int().nonnegative(),
  unitEarningSnapshotPaise: z.number().int().nonnegative(),
  totalRevenuePaise: z.number().int().nonnegative(),
  totalEarningPaise: z.number().int().nonnegative(),
  status: z.enum(ENTRY_STATUSES),
  note: z.string().nullable(),
  version: z.number().int().positive(),
  createdAtUtc: z.string(),
});

export type ServiceEntryDto = z.infer<typeof ServiceEntryDtoSchema>;

export const DailyReportQuerySchema = z.object({
  date: CalendarDateSchema.optional(),
  days: z.coerce.number().int().min(1).max(31).default(7),
});

export const AdminDailyReportDtoSchema = z.object({
  role: z.literal('OWNER_ADMIN'),
  date: z.string(),
  isDayClosed: z.boolean(),
  closedAtUtc: z.string().nullable(),
  totalRevenuePaise: z.number().int().nonnegative(),
  totalEarningPaise: z.number().int().nonnegative(),
  remainingBeforeExpensesPaise: z.number().int(),
  servicesCount: z.number().int().nonnegative(),
  entriesCount: z.number().int().nonnegative(),
  byEmployee: z.array(
    z.object({
      employeeId: z.string().uuid(),
      employeeName: z.string(),
      servicesCount: z.number().int().nonnegative(),
      entriesCount: z.number().int().nonnegative(),
      totalRevenuePaise: z.number().int().nonnegative(),
      totalEarningPaise: z.number().int().nonnegative(),
    }),
  ),
  dailySeries: z.array(
    z.object({
      date: z.string(),
      totalRevenuePaise: z.number().int().nonnegative(),
      totalEarningPaise: z.number().int().nonnegative(),
      servicesCount: z.number().int().nonnegative(),
    }),
  ),
});

export type AdminDailyReportDto = z.infer<typeof AdminDailyReportDtoSchema>;

export const EmployeeDailyReportDtoSchema = z.object({
  role: z.literal('EMPLOYEE'),
  date: z.string(),
  isDayClosed: z.boolean(),
  closedAtUtc: z.string().nullable(),
  totalEarningPaise: z.number().int().nonnegative(),
  servicesCount: z.number().int().nonnegative(),
  entriesCount: z.number().int().nonnegative(),
  dailySeries: z.array(
    z.object({
      date: z.string(),
      totalEarningPaise: z.number().int().nonnegative(),
      servicesCount: z.number().int().nonnegative(),
    }),
  ),
});

export type EmployeeDailyReportDto = z.infer<typeof EmployeeDailyReportDtoSchema>;

// --- Phase 3 Schemas ---

export const TrafficResourceDtoSchema = z.object({
  id: z.string().uuid(),
  resourceType: z.string(),
  internalLabel: z.string(),
  active: z.boolean(),
  status: z.enum(RESOURCE_STATUSES),
  updatedAtUtc: z.string(),
});

export type TrafficResourceDto = z.infer<typeof TrafficResourceDtoSchema>;

export const AdminTrafficViewDtoSchema = z.object({
  state: z.object({
    isOpen: z.boolean(),
    crowdLevel: z.enum(CROWD_LEVELS),
    waitingCount: z.number().int().nonnegative().nullable(),
    waitMin: z.number().int().nonnegative().nullable(),
    waitMax: z.number().int().nonnegative().nullable(),
    updatedAtUtc: z.string(),
    version: z.number().int().positive(),
  }),
  settings: z.object({
    resourceSingular: z.string(),
    resourcePlural: z.string(),
    staleAfterMinutes: z.number().int().positive(),
  }),
  resources: z.array(TrafficResourceDtoSchema),
  staffUtilization: z.number().min(0).max(1).nullable(),
  publicPreview: PublicTrafficDtoSchema,
});

export type AdminTrafficViewDto = z.infer<typeof AdminTrafficViewDtoSchema>;

export const PatchTrafficStateSchema = z.object({
  version: z.number().int().min(1),
  isOpen: z.boolean().optional(),
  crowdLevel: z.enum(CROWD_LEVELS).optional(),
  waitingCount: z.number().int().min(0).max(500).nullable().optional(),
  waitMin: z.number().int().min(0).max(600).nullable().optional(),
  waitMax: z.number().int().min(0).max(600).nullable().optional(),
  staleAfterMinutes: z.number().int().min(1).max(720).optional(),
  resourceSingular: z.string().trim().min(1).max(48).optional(),
  resourcePlural: z.string().trim().min(1).max(48).optional(),
});

export type PatchTrafficStateRequest = z.infer<typeof PatchTrafficStateSchema>;

export const CreateTrafficResourceSchema = z.object({
  internalLabel: z.string().trim().min(1).max(120),
  resourceType: z.string().trim().min(1).max(48).default('staff'),
  status: z.enum(RESOURCE_STATUSES).default('AVAILABLE'),
});

export type CreateTrafficResourceRequest = z.infer<typeof CreateTrafficResourceSchema>;

export const PatchTrafficResourceSchema = z.object({
  internalLabel: z.string().trim().min(1).max(120).optional(),
  status: z.enum(RESOURCE_STATUSES).optional(),
  active: z.boolean().optional(),
});

export type PatchTrafficResourceRequest = z.infer<typeof PatchTrafficResourceSchema>;

export const PublicBrandingDtoSchema = z.object({
  slug: z.string(),
  displayName: z.string(),
  resourceSingular: z.string(),
  resourcePlural: z.string(),
});

export type PublicBrandingDto = z.infer<typeof PublicBrandingDtoSchema>;

export type TrafficWsServerMessage =
  | { type: 'subscribed'; data: PublicTrafficDto }
  | { type: 'traffic_updated'; data: PublicTrafficDto }
  | { type: 'location_unavailable'; slug: string }
  | { type: 'pong'; timestampUtc: string }
  | { type: 'error'; message: string };


