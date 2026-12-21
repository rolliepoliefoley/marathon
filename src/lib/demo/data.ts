/**
 * Demo dataset: "Trailhead", a group trip-planning web app built by a mock team of four
 * over four closed two-week sprints, with an active sprint, a planned sprint and a backlog.
 * Everything here is fictional.
 */

export const DEMO_KEY = "DEMO";
export const DEMO_REPO = { owner: "trailhead-demo", repo: "trailhead" };

export const TEAM = [
  { name: "Priya Shah", github: "priya-shah", focus: "Frontend: itinerary UI, maps" },
  { name: "Marcus Lee", github: "marcus-lee", focus: "Backend: API, data model, permissions" },
  { name: "Sofia Alvarez", github: "sofia-alvarez", focus: "Full-stack: auth, notifications, activity" },
  { name: "Dev Okafor", github: "dev-okafor", focus: "Platform: CI, testing, PWA/offline, packing" },
] as const;
export type Person = (typeof TEAM)[number]["name"];

/** Sprint calendar (14 days). Sprints 1-4 are closed, 5 is active, 6 is planned. */
export const SPRINTS = [
  { n: 1, start: "2026-10-19", end: "2026-11-01", goal: "Sign-in and the first trip" },
  { n: 2, start: "2026-11-02", end: "2026-11-15", goal: "Invite your group and start planning days" },
  { n: 3, start: "2026-11-16", end: "2026-11-29", goal: "Drag-and-drop itinerary and packing lists" },
  { n: 4, start: "2026-11-30", end: "2026-12-13", goal: "Put the trip on a map" },
  { n: 5, start: "2026-12-14", end: "2026-12-27", goal: "Routes between stops and in-app notifications" },
  { n: 6, start: "2026-12-28", end: "2027-01-10", goal: "Push/email updates and offline itinerary" },
] as const;

export const MILESTONE = { name: "Public beta", due: "2027-01-29", description: "Invite-only beta opens to the waitlist" };
export const TARGET_DATE = "2027-03-12";

export type Area =
  | "auth"
  | "trips"
  | "sharing"
  | "itinerary"
  | "packing"
  | "maps"
  | "notifications"
  | "offline"
  | "weather"
  | "activity"
  | "infra"
  | "profile";

export const AREA_FILES: Record<Area, string[]> = {
  auth: ["src/lib/auth/session.ts", "src/lib/auth/magic-link.ts", "src/lib/auth/oauth.ts", "src/app/(auth)/login/page.tsx", "src/middleware.ts", "tests/e2e/auth.spec.ts"],
  trips: ["src/lib/trips/service.ts", "src/app/api/trips/route.ts", "src/app/api/trips/[tripId]/route.ts", "src/app/trips/page.tsx", "src/app/trips/new/page.tsx", "src/components/trips/TripCard.tsx", "prisma/schema.prisma", "tests/e2e/trips.spec.ts"],
  sharing: ["src/lib/trips/permissions.ts", "src/lib/trips/sharing.ts", "src/app/api/trips/[tripId]/members/route.ts", "src/app/api/trips/[tripId]/invites/route.ts", "src/components/trips/InviteDialog.tsx", "src/components/trips/MemberList.tsx", "src/app/invite/[token]/page.tsx", "tests/unit/permissions.test.ts", "tests/e2e/invites.spec.ts"],
  itinerary: ["src/app/trips/[tripId]/itinerary/page.tsx", "src/components/itinerary/DayColumn.tsx", "src/components/itinerary/ItineraryItem.tsx", "src/lib/itinerary/reorder.ts", "src/lib/itinerary/conflicts.ts", "src/app/api/trips/[tripId]/itinerary/route.ts", "tests/unit/reorder.test.ts", "tests/e2e/itinerary.spec.ts"],
  packing: ["src/app/trips/[tripId]/packing/page.tsx", "src/components/packing/PackingList.tsx", "src/components/packing/GearTemplatePicker.tsx", "src/app/api/packing/route.ts", "src/lib/packing/templates.ts", "tests/e2e/packing.spec.ts"],
  maps: ["src/components/map/TripMap.tsx", "src/components/map/PlaceMarker.tsx", "src/components/map/RouteLayer.tsx", "src/lib/places/mapbox.ts", "src/lib/places/geocode.ts", "src/app/api/places/search/route.ts", "src/app/trips/[tripId]/map/page.tsx"],
  notifications: ["src/lib/notifications/email.ts", "src/lib/notifications/push.ts", "src/lib/notifications/digest.ts", "src/components/notifications/NotificationBell.tsx", "src/app/api/notifications/route.ts", "src/app/settings/notifications/page.tsx"],
  offline: ["public/sw.js", "public/manifest.json", "src/lib/offline/cache.ts", "src/lib/offline/sync.ts", "src/app/offline/page.tsx"],
  weather: ["src/lib/weather/forecast.ts", "src/components/itinerary/WeatherBadge.tsx", "src/app/api/weather/route.ts"],
  activity: ["src/lib/activity/feed.ts", "src/components/trips/ActivityFeed.tsx", "src/app/api/trips/[tripId]/activity/route.ts"],
  infra: [".github/workflows/ci.yml", "playwright.config.ts", "vitest.config.ts", "package.json"],
  profile: ["src/app/settings/profile/page.tsx", "src/app/api/me/route.ts", "src/components/ui/Avatar.tsx"],
};

export const EXTRA_FILES = [
  "README.md",
  "next.config.ts",
  "tsconfig.json",
  "package-lock.json",
  ".env.example",
  "src/app/layout.tsx",
  "src/app/page.tsx",
  "src/app/globals.css",
  "src/components/ui/Button.tsx",
  "src/components/ui/Dialog.tsx",
  "src/components/ui/Toast.tsx",
  "src/components/ui/DatePicker.tsx",
  "src/lib/db/client.ts",
  "src/lib/analytics/events.ts",
  "src/lib/env.ts",
  "src/lib/rate-limit.ts",
  "prisma/migrations/20261020_init/migration.sql",
  "prisma/migrations/20261104_members_invites/migration.sql",
  "prisma/migrations/20261118_packing/migration.sql",
  "prisma/migrations/20261202_places/migration.sql",
  "prisma/migrations/20261215_notifications/migration.sql",
  "prisma/seed.ts",
  "docs/architecture.md",
];

export const README = `# Trailhead

Plan group trips in one place: build a day-by-day itinerary together, see it on a map, split up the packing list, and keep everyone in the loop.

## Stack
- Next.js (App Router) + TypeScript, Tailwind
- PostgreSQL via Prisma (\`prisma/schema.prisma\`)
- Auth: magic-link email + Google OAuth (\`src/lib/auth\`)
- Maps & place search: Mapbox (\`src/lib/places\`, \`src/components/map\`)
- Notifications: email (Postmark) and web push (\`src/lib/notifications\`)
- Offline: service worker + IndexedDB cache (\`public/sw.js\`, \`src/lib/offline\`)
- Tests: Vitest (unit), Playwright (e2e); CI in GitHub Actions

## Domain
- **Trip** has members with roles (owner, editor, viewer) — see \`src/lib/trips/permissions.ts\`
- **Itinerary** is days → ordered items (place, time, notes); reordering lives in \`src/lib/itinerary/reorder.ts\`
- **Packing list** items can be assigned to members
- **Activity feed** records every change to a trip and drives notifications

## Development
\`npm run dev\`, \`npm test\`, \`npm run e2e\`. Migrations: \`npx prisma migrate dev\`.
`;

export interface DemoEpic {
  id: string;
  title: string;
  description: string;
  start: string;
  due: string | null;
  milestone?: boolean;
}

export const EPICS: DemoEpic[] = [
  { id: "auth", title: "Accounts & sign-in", description: "Passwordless sign-in, Google OAuth, sessions and profile settings.", start: "2026-10-19", due: "2026-11-15" },
  { id: "trips", title: "Trips & group sharing", description: "Create trips, invite the group, roles and read-only share links.", start: "2026-10-19", due: "2026-11-29" },
  { id: "itinerary", title: "Itinerary builder", description: "Day-by-day plan with drag-and-drop ordering, time conflicts and weather.", start: "2026-11-02", due: "2026-12-13" },
  { id: "packing", title: "Packing lists", description: "Shared packing list per trip with gear templates and assignment.", start: "2026-11-16", due: "2026-12-13" },
  { id: "maps", title: "Maps & places", description: "Trip map, place search, saved places, and routes between stops.", start: "2026-11-30", due: "2027-01-08", milestone: true },
  { id: "notifications", title: "Notifications", description: "Keep members in the loop: notification center, preferences, email digest and web push.", start: "2026-12-14", due: "2027-01-22", milestone: true },
  { id: "offline", title: "Offline mode", description: "Use the itinerary with no signal on the trail; queue edits and sync on reconnect.", start: "2026-12-14", due: null, milestone: true },
  { id: "hardening", title: "Beta hardening", description: "Accessibility, privacy and quality fixes required before the public beta opens.", start: "2027-01-11", due: "2027-01-29", milestone: true },
];

export type Status = "Backlog" | "To Do" | "In Progress" | "In Review" | "Done";

export interface DemoIssue {
  epic: string | null;
  type: "story" | "task" | "bug";
  title: string;
  description: string;
  points: number | null;
  assignee: Person | null;
  priority: "highest" | "high" | "medium" | "low" | "lowest";
  area: Area;
  /** Sprints the issue was in, in order. The last one is where it ended up. */
  sprints: number[];
  status: Status;
  /** Day offset within the final sprint when it was resolved (done only). */
  doneDay?: number;
  /** Titles of issues that must finish first. */
  blockedBy?: string[];
}

export const ISSUES: DemoIssue[] = [
  // ---------- Sprint 1 ----------
  { epic: "auth", type: "story", title: "Sign in with an email magic link", description: "Passwordless sign-in: enter email, receive a one-time link, land signed in.\n\nAcceptance criteria:\n- Link expires after 15 minutes and works once\n- Rate-limited to 5 requests per hour per email", points: 5, assignee: "Sofia Alvarez", priority: "highest", area: "auth", sprints: [1], status: "Done", doneDay: 8 },
  { epic: "auth", type: "story", title: "Sign in with Google", description: "OAuth sign-in with Google, linking to an existing account by verified email.", points: 3, assignee: "Sofia Alvarez", priority: "high", area: "auth", sprints: [1], status: "Done", doneDay: 11 },
  { epic: "auth", type: "task", title: "Session middleware and protected routes", description: "Middleware that loads the session and redirects signed-out users away from /trips.", points: 3, assignee: "Marcus Lee", priority: "highest", area: "auth", sprints: [1], status: "Done", doneDay: 5 },
  { epic: "trips", type: "task", title: "Trip data model and initial migrations", description: "Prisma models for User, Trip, Member, Day, ItineraryItem. Initial migration and seed script.", points: 5, assignee: "Marcus Lee", priority: "highest", area: "trips", sprints: [1], status: "Done", doneDay: 4 },
  { epic: "trips", type: "story", title: "Create a trip with name, dates and destination", description: "New trip form with validation; creates the days for the date range.", points: 3, assignee: "Priya Shah", priority: "high", area: "trips", sprints: [1], status: "Done", doneDay: 9 },
  { epic: "trips", type: "story", title: "Trips dashboard with upcoming and past trips", description: "List of the user's trips as cards, split into upcoming and past.", points: 2, assignee: "Priya Shah", priority: "medium", area: "trips", sprints: [1], status: "Done", doneDay: 12 },
  { epic: null, type: "task", title: "CI pipeline with lint, typecheck and unit tests", description: "GitHub Actions workflow on every PR; required check on main.", points: 2, assignee: "Dev Okafor", priority: "high", area: "infra", sprints: [1], status: "Done", doneDay: 3 },
  { epic: "trips", type: "story", title: "Invite trip members by email", description: "Owners invite people by email; invite creates a pending membership and sends a link.", points: 3, assignee: "Marcus Lee", priority: "high", area: "sharing", sprints: [1, 2], status: "Done", doneDay: 3 },

  // ---------- Sprint 2 ----------
  { epic: "trips", type: "story", title: "Member roles: owner, editor, viewer", description: "Role-based permissions enforced in the API and reflected in the UI.\n\nAcceptance criteria:\n- Viewers can't edit the itinerary or packing list\n- Only owners can remove members", points: 5, assignee: "Marcus Lee", priority: "high", area: "sharing", sprints: [2], status: "Done", doneDay: 9 },
  { epic: "trips", type: "story", title: "Accept an invite from the email link", description: "Invite landing page: sign in or sign up, then join the trip with the invited role.", points: 2, assignee: "Sofia Alvarez", priority: "high", area: "sharing", sprints: [2], status: "Done", doneDay: 6 },
  { epic: "auth", type: "story", title: "Profile settings: name, photo and time zone", description: "Profile page; time zone drives how itinerary times are shown.", points: 2, assignee: "Sofia Alvarez", priority: "medium", area: "profile", sprints: [2], status: "Done", doneDay: 11 },
  { epic: "itinerary", type: "story", title: "Itinerary day view", description: "One column per trip day with its items in order.", points: 5, assignee: "Priya Shah", priority: "highest", area: "itinerary", sprints: [2], status: "Done", doneDay: 8 },
  { epic: "itinerary", type: "story", title: "Add and edit itinerary items", description: "Add a place, time and notes to a day; edit inline.", points: 3, assignee: "Priya Shah", priority: "high", area: "itinerary", sprints: [2], status: "Done", doneDay: 12 },
  { epic: null, type: "task", title: "Playwright end-to-end test harness", description: "Playwright setup with seeded test users, run in CI against a preview database.", points: 3, assignee: "Dev Okafor", priority: "medium", area: "infra", sprints: [2], status: "Done", doneDay: 7 },
  { epic: "trips", type: "bug", title: "Invite links expire after 1 hour instead of 7 days", description: "Invite tokens reuse the magic-link TTL. Invites should last 7 days.", points: 2, assignee: "Sofia Alvarez", priority: "high", area: "sharing", sprints: [2], status: "Done", doneDay: 4 },
  { epic: "trips", type: "bug", title: "Trip dates off by one day in time zones west of UTC", description: "Date-only fields are parsed as UTC midnight and shift back a day for US users.", points: 2, assignee: "Marcus Lee", priority: "high", area: "trips", sprints: [2], status: "Done", doneDay: 5 },
  { epic: "itinerary", type: "story", title: "Drag to reorder itinerary items within and across days", description: "Drag-and-drop with keyboard support; order persisted with fractional positions.", points: 5, assignee: "Priya Shah", priority: "high", area: "itinerary", sprints: [2, 3], status: "Done", doneDay: 7 },

  // ---------- Sprint 3 ----------
  { epic: "itinerary", type: "story", title: "Warn about overlapping times in a day", description: "Highlight items whose time ranges overlap, with a tooltip explaining the conflict.", points: 3, assignee: "Marcus Lee", priority: "medium", area: "itinerary", sprints: [3], status: "Done", doneDay: 9 },
  { epic: "trips", type: "story", title: "Share a read-only trip link", description: "Public, revocable link that shows the itinerary without signing in.", points: 3, assignee: "Marcus Lee", priority: "medium", area: "sharing", sprints: [3], status: "Done", doneDay: 11 },
  { epic: "packing", type: "story", title: "Shared packing list per trip", description: "Checklist of items grouped by category; everyone on the trip sees the same list.", points: 5, assignee: "Dev Okafor", priority: "high", area: "packing", sprints: [3], status: "Done", doneDay: 8 },
  { epic: "packing", type: "story", title: "Start a packing list from a gear template", description: "Templates for camping, beach and city trips.", points: 3, assignee: "Dev Okafor", priority: "medium", area: "packing", sprints: [3], status: "Done", doneDay: 12 },
  { epic: "packing", type: "story", title: "Assign packing items to members", description: "Each item can be claimed by a member; filter 'my items'.", points: 2, assignee: "Priya Shah", priority: "medium", area: "packing", sprints: [3], status: "Done", doneDay: 12 },
  { epic: "itinerary", type: "story", title: "Weather forecast on each itinerary day", description: "Daily forecast for the trip destination, shown on each day column when within 10 days.", points: 5, assignee: "Sofia Alvarez", priority: "medium", area: "weather", sprints: [3], status: "Done", doneDay: 10 },
  { epic: null, type: "task", title: "Upgrade to Prisma 6", description: "Upgrade Prisma and regenerate the client; fix breaking changes in queries.", points: 2, assignee: "Marcus Lee", priority: "low", area: "trips", sprints: [3], status: "Done", doneDay: 3 },
  { epic: "itinerary", type: "bug", title: "Reordering loses items on a slow network", description: "Two quick drags race; the second request overwrites the first. Needs optimistic updates with a version check.", points: 3, assignee: "Priya Shah", priority: "highest", area: "itinerary", sprints: [3, 4], status: "Done", doneDay: 4 },

  // ---------- Sprint 4 ----------
  { epic: "maps", type: "story", title: "Trip map with a marker for each place", description: "Map of all itinerary places, colored by day; clicking a marker highlights the item.", points: 5, assignee: "Priya Shah", priority: "highest", area: "maps", sprints: [4], status: "Done", doneDay: 9 },
  { epic: "maps", type: "story", title: "Place search with autocomplete", description: "Search places near the destination via Mapbox, debounced, with recent searches.", points: 5, assignee: "Marcus Lee", priority: "high", area: "maps", sprints: [4], status: "Done", doneDay: 8 },
  { epic: "maps", type: "task", title: "Rate-limit and cache place search requests", description: "Per-user rate limit and a 24h cache to stay inside the Mapbox quota.", points: 3, assignee: "Marcus Lee", priority: "medium", area: "maps", sprints: [4], status: "Done", doneDay: 12 },
  { epic: "packing", type: "story", title: "Print or export the packing list", description: "Printable view and CSV export.", points: 2, assignee: "Dev Okafor", priority: "low", area: "packing", sprints: [4], status: "Done", doneDay: 6 },
  { epic: "itinerary", type: "story", title: "Mobile layout for the itinerary", description: "Single-column swipeable days on small screens.", points: 3, assignee: "Dev Okafor", priority: "high", area: "itinerary", sprints: [4], status: "Done", doneDay: 10 },
  { epic: "trips", type: "story", title: "Activity feed of trip changes", description: "Chronological feed of who changed what, per trip. Foundation for notifications.", points: 5, assignee: "Sofia Alvarez", priority: "high", area: "activity", sprints: [4], status: "Done", doneDay: 11 },
  { epic: "trips", type: "story", title: "Trip cover photos", description: "Upload or pick a cover photo for the trip card.", points: 2, assignee: "Sofia Alvarez", priority: "low", area: "trips", sprints: [4], status: "Done", doneDay: 13 },
  { epic: "maps", type: "bug", title: "Map tiles flicker when zooming", description: "Map re-renders on every itinerary change; memoize the layer config.", points: 1, assignee: "Priya Shah", priority: "medium", area: "maps", sprints: [4], status: "Done", doneDay: 12 },
  { epic: "maps", type: "story", title: "Route lines between stops for each day", description: "Draw the driving/walking route between consecutive stops for each day on the map.", points: 8, assignee: "Priya Shah", priority: "high", area: "maps", sprints: [4, 5], status: "In Progress" },

  // ---------- Sprint 5 (active) ----------
  { epic: "maps", type: "story", title: "Save places to the trip from the map", description: "Click a search result or POI on the map to add it to a day.", points: 3, assignee: "Marcus Lee", priority: "high", area: "maps", sprints: [5], status: "In Review" },
  { epic: "maps", type: "story", title: "Distance and drive time between stops", description: "Show distance and estimated travel time between consecutive items in a day.", points: 5, assignee: "Marcus Lee", priority: "medium", area: "maps", sprints: [5], status: "In Progress", blockedBy: ["Place search with autocomplete"] },
  { epic: "notifications", type: "story", title: "Notification preferences per trip", description: "Choose which changes notify you (itinerary, packing, members) and how (in-app, email, push).", points: 3, assignee: "Sofia Alvarez", priority: "high", area: "notifications", sprints: [5], status: "Done", doneDay: 3 },
  { epic: "notifications", type: "story", title: "In-app notification center", description: "Bell with unread count and a list of recent trip activity relevant to you.", points: 5, assignee: "Sofia Alvarez", priority: "high", area: "notifications", sprints: [5], status: "To Do" },
  { epic: "offline", type: "task", title: "Service worker with app-shell caching", description: "Register a service worker that caches the app shell and static assets.", points: 3, assignee: "Dev Okafor", priority: "high", area: "offline", sprints: [5], status: "Done", doneDay: 4 },
  { epic: "packing", type: "bug", title: "Packing checkboxes don't sync between members", description: "Checking an item isn't reflected for others until reload; subscribe to list changes.", points: 2, assignee: "Dev Okafor", priority: "high", area: "packing", sprints: [5], status: "In Review" },

  // ---------- Sprint 6 (planned) ----------
  { epic: "notifications", type: "story", title: "Web push notifications for trip changes", description: "Opt-in web push for changes you follow, respecting preferences and quiet hours.", points: 5, assignee: "Sofia Alvarez", priority: "high", area: "notifications", sprints: [6], status: "To Do", blockedBy: ["In-app notification center"] },
  { epic: "notifications", type: "story", title: "Daily email digest of trip changes", description: "One email per day summarizing changes on trips you're in.", points: 3, assignee: "Sofia Alvarez", priority: "medium", area: "notifications", sprints: [6], status: "To Do" },
  { epic: "offline", type: "story", title: "View the itinerary offline", description: "Cache the itinerary and map tiles for trips starting within 7 days; read-only offline view.", points: 5, assignee: "Dev Okafor", priority: "high", area: "offline", sprints: [6], status: "To Do", blockedBy: ["Service worker with app-shell caching"] },
  { epic: "maps", type: "story", title: "Cluster markers when places are dense", description: "Cluster nearby markers at low zoom levels.", points: 3, assignee: "Priya Shah", priority: "medium", area: "maps", sprints: [6], status: "To Do" },

  // ---------- Backlog ----------
  { epic: "offline", type: "story", title: "Queue edits offline and sync on reconnect", description: "Itinerary and packing edits made offline are queued in IndexedDB and replayed when back online.", points: 8, assignee: null, priority: "high", area: "offline", sprints: [], status: "Backlog", blockedBy: ["View the itinerary offline"] },
  { epic: "offline", type: "story", title: "Resolve conflicting offline edits", description: "When queued edits conflict with newer server changes, keep both and ask the user to choose.", points: 5, assignee: null, priority: "medium", area: "offline", sprints: [], status: "Backlog", blockedBy: ["Queue edits offline and sync on reconnect"] },
  { epic: null, type: "story", title: "Export the itinerary to a calendar (.ics)", description: "Download or subscribe to the itinerary as a calendar feed.", points: 3, assignee: null, priority: "medium", area: "itinerary", sprints: [], status: "Backlog" },
  { epic: "hardening", type: "task", title: "Accessibility fixes for drag-and-drop", description: "Screen-reader announcements and focus management for reordering, from the a11y audit.", points: 3, assignee: null, priority: "high", area: "itinerary", sprints: [], status: "Backlog" },
  { epic: "hardening", type: "story", title: "Delete account and export my data", description: "Self-serve account deletion and a JSON export of all trips and contributions.", points: 5, assignee: null, priority: "high", area: "profile", sprints: [], status: "Backlog" },
  { epic: null, type: "story", title: "Onboarding checklist for a new trip", description: "Guide new trip owners: invite members, add the first day, start the packing list.", points: null, assignee: null, priority: "low", area: "trips", sprints: [], status: "Backlog" },
  { epic: "hardening", type: "bug", title: "Place search returns duplicate results for chains", description: "Chain locations appear multiple times with the same name; dedupe by place id and distance.", points: 2, assignee: null, priority: "medium", area: "maps", sprints: [], status: "Backlog" },
  { epic: "hardening", type: "bug", title: "Activity feed shows times in UTC", description: "Feed timestamps ignore the profile time zone.", points: 1, assignee: null, priority: "low", area: "activity", sprints: [], status: "Backlog" },
  { epic: "hardening", type: "task", title: "Paginate the activity feed", description: "Cursor pagination; the feed loads every event today and is slow on long trips.", points: 3, assignee: null, priority: "medium", area: "activity", sprints: [], status: "Backlog" },
  { epic: null, type: "story", title: "Dark mode", description: "Respect the system color scheme, with a manual toggle.", points: null, assignee: null, priority: "lowest", area: "profile", sprints: [], status: "Backlog" },
];

/** Merged PRs that aren't tied to one issue: dependency bumps, refactors, flaky tests. */
export const EXTRA_PRS: { title: string; author: string; area: Area; sprint: number; day: number; size: number; labels: string[] }[] = [
  { title: "Bump next from 16.4.2 to 16.5.0", author: "dependabot[bot]", area: "infra", sprint: 2, day: 2, size: 1, labels: ["dependencies"] },
  { title: "Refactor permission checks into requireRole()", author: "marcus-lee", area: "sharing", sprint: 3, day: 2, size: 3, labels: ["refactor"] },
  { title: "Fix flaky invite e2e test (wait for email mock)", author: "dev-okafor", area: "infra", sprint: 3, day: 5, size: 1, labels: ["tests"] },
  { title: "Extract shared DatePicker component", author: "priya-shah", area: "itinerary", sprint: 3, day: 9, size: 2, labels: ["refactor"] },
  { title: "Bump @prisma/client and prisma to 6.1", author: "dependabot[bot]", area: "infra", sprint: 4, day: 1, size: 1, labels: ["dependencies"] },
  { title: "Add structured logging to API routes", author: "sofia-alvarez", area: "infra", sprint: 4, day: 4, size: 2, labels: ["chore"] },
  { title: "Speed up CI by caching Playwright browsers", author: "dev-okafor", area: "infra", sprint: 5, day: 2, size: 1, labels: ["ci"] },
];
