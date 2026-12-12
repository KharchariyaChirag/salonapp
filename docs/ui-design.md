# UI & UX Design Specification — SalonLive

Goal: Deliver a calm, premium, ultra-friendly mobile-first experience that non-technical salon owners, busy staff, and walk-in customers can use effortlessly with zero training.

---

## 1. Visual System & Tokens

### Color Palette
| Token | Hex | Usage |
|---|---|---|
| `--bg-canvas` | `#F7F6F2` | Warm ivory app background |
| `--bg-surface` | `#FFFFFF` | Cards, bottom sheets, modals |
| `--bg-subtle` | `#EFECE4` | Pill backgrounds, secondary buttons, dividers |
| `--text-primary` | `#17251F` | Charcoal headings & primary text (WCAG AA+) |
| `--text-muted` | `#52605A` | Helper text, timestamps, secondary labels |
| `--brand-primary` | `#203D32` | Deep emerald primary actions & active nav |
| `--brand-accent` | `#C59B43` | Restrained warm gold badges / highlights |

### Traffic Status Palette (Always Paired With Icon + Label)
| Status | Color | Icon (Lucide) | Plain-English Customer Copy |
|---|---|---|---|
| `QUIET` | `#1E8E5A` | `Sparkles` / `CheckCircle2` | "Quiet right now — walk right in!" |
| `MODERATE` | `#D98218` | `Clock` | "Moderate — short wait possible" |
| `BUSY` | `#D95326` | `Users` | "Busy — most chairs are occupied" |
| `FULL` | `#C42B2B` | `AlertCircle` | "Full — expect a wait" |
| `CLOSED` | `#64748B` | `Moon` | "Closed right now" |
| `UNKNOWN` | `#64748B` | `HelpCircle` | "Status not updated recently" |

### Typography, Rhythm & Touch Targets
- **Font**: `Inter` (or `Plus Jakarta Sans`) + system sans fallback; `font-variant-numeric: tabular-nums` on all prices, earnings, counts, and timestamps.
- **Formatting**: Indian rupee grouping (`₹1,200`), 12-hour readable time + relative freshness (`2 mins ago • 10:15 AM`).
- **Spacing**: `8px` base rhythm; `14px–20px` card border radius; `1px` subtle warm borders (`#E4E0D6`).
- **Touch Targets**: Minimum `44×44px` everywhere; `48px–56px` height on primary mobile CTAs, service tiles, and traffic buttons.
- **Responsive Breakpoints**: Verified at `360px`, `390px`, `768px`, `1024px`, `1440px` with **zero horizontal page scrolling**.

---

## 2. Friendly Language Guide (No Jargon)

| Avoid in UI | Use Instead | Helper / Tooltip Note |
|---|---|---|
| Accrued Earnings Liability | Staff Earnings Due | "Earned from logged services (not yet marked paid)" |
| Recorded Service Revenue | Total Service Value | "Sum of service prices logged today (may differ from cash collected)" |
| Resource Capacity Utilization | Staff Free / Busy | "Based on manual staff availability set by admin" |
| Idempotency Conflict / Optimistic Lock | "This was just updated on another device. Refresh to see the latest." | Actionable 1-tap "Refresh Now" button |
| Void Service Entry | Cancel / Strike Entry | Requires reason; keeps clear record without deleting history |

All user-facing copy lives in externalized message files so Gujarati and Hindi translations can be added cleanly later.

---

## 3. Portal Flows & Wireframe Structure

### A. Employee Portal (`/staff/*`) — "2–3 Tap Quick Log"
- **Bottom Navigation (Mobile)**: `Home` | `Quick Add` (highlighted center action) | `History` | `Profile`
- **Home Screen (`/staff`)**:
  - **Today's Hero Card**: Large `₹480` earned today + `7 services done` + pill showing `Day Open (editable)` or `Day Closed (locked)`.
  - **Quick-Log Favorites**: Top 4–6 pinned/most-used service tiles immediately reachable with one thumb.
  - **Recent Entries List**: Today's timeline with service name, time, qty, earned amount, and a simple `Edit` button (while day is open).
- **Quick Add Flow (`/staff/entries` or Global Quick-Add Sheet)**:
  1. **Search + Category Chips** (`All`, `Hair`, `Beard`, `Facial`, etc.).
  2. **Service Tile**: Displays service name, customer price (`₹200`), and clear badge: **`You earn ₹80`** (or `40% • ₹80`). If no rate is configured yet, tile is disabled with calm label: *"Rate not set — ask admin"*.
  3. **Confirm Bottom Sheet**:
     - Big `-  1  +` quantity stepper.
     - Optional quick note chips (`Regular`, `Combo`, `VIP`) or short text field.
     - Clear live payout preview: **"Total you earn: ₹80"**.
     - Full-width green **`Save Service`** button (disables immediately on tap to prevent duplicate submissions).
  4. **Toast Confirmation**: `"Saved Haircut (+₹80)"` with 1-tap `Edit` action.

### B. Admin Dashboard & Management (`/admin/*`)
- **Navigation**: Desktop left sidebar + top bar with business name & date selector; Mobile bottom tabs (`Home`, `Entries`, `Traffic`, `More` drawer).
- **Onboarding Card (New Salons)**: Dismissible 3-step checklist:
  1. `Add Services & Prices`
  2. `Add Staff & Set Pay Rates`
  3. `Open Live Status & Print QR Poster`
- **Admin Home (`/admin`)**:
  - **Live Status Strip**: Shows current `OPEN` / `CLOSED` + Crowd Level + `Update Status` 1-tap button.
  - **4 KPI Cards**: Total Service Value, Staff Earnings Due, Services Completed, Staff Free / On Duty.
  - **Staff Breakdown Table/Cards**: Searchable per-staff summary (services count, value, earnings due).
  - **Quick Actions**: `Close Day`, `Add Entry for Staff`, `Set Rates`, `View Daily Chart` (lazy-loaded ECharts).
- **Easy Rate Matrix (`/admin/rates`)**:
  - Toggle view: **By Staff Member** or **By Service**.
  - Inline preview: `"Customer ₹200 -> Staff ₹80"` (Fixed ₹ or % Commission toggle).
  - Highlight any active staff/service pair missing a rate so employees never get blocked unexpectedly.
- **Safe Day Close Modal**:
  - Clear summary: *"12 services • ₹2,400 value • ₹920 staff earnings due"*.
  - Plain warning: *"Closing the day locks staff from editing today's entries. Admins can still make audited corrections with a reason."*

### C. Admin Live Traffic Editor (`/admin/traffic`)
Designed for single-handed operation during busy salon hours:
1. **Master Open / Closed Switch**: Prominent top toggle; turning **OFF (Close)** prompts a quick confirmation sheet so it is never triggered by mistake.
2. **Crowd Level Selector**: 4 large tactile cards (`Quiet`, `Moderate`, `Busy`, `Full`) with icons and short meanings.
3. **Waiting Count & Wait Estimate**: Big `- 0 +` stepper + quick wait pills (`No wait`, `5–10 min`, `15–20 min`, `30+ min`, `Custom`).
4. **Staff Status Chips**: Compact rows per staff/chair with 1-tap `Free` | `Busy` | `Break` | `Off` pills.
5. **Save & Preview Bar**: Sticky bottom bar on mobile showing `Save Changes` + `Customer Preview` modal + `Share / Printable QR Poster` (generates clean branded QR card for door/mirror).
6. **Stale Reminder**: If status hasn't been verified in >30 mins while Open, show gentle amber nudge: *"Last updated 35 mins ago — tap Confirm Still Accurate or update status."*

### D. Public Customer Portal (`/b/{slug}`) — "3-Second Comprehension"
- **Header**: Salon logo/initials, business/location name, optional cover photo, unmistakable **`OPEN NOW`** (emerald) or **`CLOSED`** (slate) pill.
- **Hero Traffic Card**:
  - Lightweight inline SVG semi-circular gauge + semantic icon + bold status word (`QUIET`, `MODERATE`, `BUSY`, `FULL`).
  - Immediate plain-English sentence underneath (*"Quiet right now — great time to walk in!"*).
- **Availability & Wait Cards**:
  - Anonymous chair/staff visual dots + text (*"3 Free • 2 Busy"*).
  - Optional Wait Card (shown **only** if admin entered waiting count or wait range).
  - *Closed state rule*: When `CLOSED`, hide waiting count and staff free/busy claims cleanly.
- **Trust & Freshness Strip**:
  - Connected + fresh: subtle emerald pulse + `"Live • Updated 2 mins ago"`.
  - Disconnected / reconnecting: calm amber banner `"Connection paused — showing last update from 4 mins ago"` (no green dot).
  - Stale (> threshold): `"Last updated 45 mins ago — call salon to confirm"`.
- **Footer Actions**: `Share Live Link` (Web Share API + copy-link fallback) and subtle non-blocking `Save to Home Screen` PWA prompt.

---

## 4. Required States on Every Screen
Every view must design and test:
1. **Loading**: Layout-matched skeleton placeholders (no jarring layout shifts).
2. **Empty**: Friendly illustration/icon, 1-line explanation, and 1 primary CTA button (e.g., *"No services yet — Add your first service"*).
3. **Inline Validation & Errors**: Human-readable error banner with retry button; never raw stack traces or generic `"Error 500"`.
4. **Offline / Stale**: Clear status pill and safe retry preserving unsent entry `idempotency_key` (never silently dropping or duplicating financial writes).
