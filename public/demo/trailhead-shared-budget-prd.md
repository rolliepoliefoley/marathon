# PRD: Shared Trip Budget & Expense Splitting

**Product:** Trailhead · **Author:** Product · **Status:** Ready for planning · **Target:** Public beta (Jan 29, 2027)

## Problem
Groups plan the trip in Trailhead, then go elsewhere to deal with money: one spreadsheet for the budget, a separate app to split costs, and a group chat to chase people for what they owe. In beta interviews, 7 of 10 trip owners said "who owes what" was the most stressful part of a group trip, and 4 of them had abandoned Trailhead mid-trip for a splitting app.

## Goals
- Let a group set a budget for a trip and see spending against it as they plan and travel.
- Make logging an expense fast enough to do at the table (under 15 seconds on mobile).
- Show each member exactly who owes whom, with the fewest possible payments to settle up.

**Success metrics:** 40% of trips with 3+ members log at least one expense; median time to log an expense under 15s; fewer than 2% of settle-ups disputed.

## Non-goals
- Moving money. Trailhead records payments; it doesn't process them (Venmo/PayPal links only).
- Receipt scanning/OCR (considered for a later phase).
- Business expense reports or tax features.

## Users
- **Trip owner:** sets the budget and categories, sees the overview.
- **Trip member (editor):** logs expenses, sees their balance, settles up.
- **Viewer:** sees the budget overview but no individual balances.

## Requirements

### 1. Trip budget
- Owners set a total budget and optional per-category budgets (Lodging, Food, Transport, Activities, Other) in one currency per trip.
- Budget overview: spent vs. budget per category, and per day of the itinerary.
- Warn at 80% and 100% of a category budget (in-app, using existing notification preferences).

### 2. Log expenses
- Add an expense: amount, currency, description, category, date, who paid, and who it's for.
- Split methods: equally (default), by exact amounts, by percentage, or by shares.
- Optionally attach an expense to an itinerary item (e.g., "Dinner at Ostra" on Day 2) and a photo of the receipt.
- Expenses in another currency are converted to the trip currency using the rate on the expense date; show both amounts.
- Edits and deletions appear in the trip activity feed.

### 3. Balances & settle up
- Each member sees their balance: what they owe and are owed, per person.
- "Settle up" suggests the minimum set of payments that zeroes all balances.
- Mark a payment as paid (both sides see it). Optional deep links to Venmo/PayPal with the amount filled in.
- Export all expenses and settlements to CSV.

### 4. Permissions & privacy
- Editors can add expenses and edit their own; owners can edit any.
- Viewers and read-only share links never see individual expenses or balances, only the budget overview.

## Technical notes
- New Prisma models: `Budget`, `BudgetCategory`, `Expense`, `ExpenseSplit`, `Settlement` (migration required).
- Store amounts as integer minor units; never floats.
- Exchange rates from a daily-cached rates API; cache per currency pair per day.
- Reuse `src/lib/trips/permissions.ts` for role checks and `src/lib/activity/feed.ts` for change events.
- Offline: logging an expense should work offline once offline edit queueing ships; until then, show a clear "you're offline" state.

## Milestones
- **M1 (must have for beta):** budget, log expenses with equal split, balances, settle up (mark as paid).
- **M2:** other split methods, currency conversion, itinerary linking, receipt photos, CSV export, budget warnings.

## Open questions
- Should settle-up be per trip or across all trips with the same people?
- Do we cap the number of currencies per trip?
