# GarageLink Capstone — client, proposal, acceptance

## Client profile — PENDING REAL INTERVIEW (honest status)
No real client has been interviewed yet. The profile below is a **sample
client profile** used to design the product; it must be replaced with notes
from a real interview before any sales claim is made. No quotes are invented.

Sample profile: a 3-branch used/new car showroom + auto-parts counter in
Karachi (PECHS, North Nazimabad, DHA) tracking stock in registers/WhatsApp,
losing leads, no single view of inventory or service due dates.

### Interview script (to run with a real showroom owner)
1. How do you track car/part stock across branches today? Where does it break?
2. How do salespeople check availability/price while a customer waits?
3. How are leads and test drives recorded? What follow-up actually happens?
4. Do you remind past buyers about service? What is a returning service customer worth?
5. Who should see what (branch staff vs owner)? Any data you would never put online?
6. What would "worth paying monthly for" look like in the first 30 days?

## Proposal
GarageLink MCP connects the showroom's stock, parts, customers, orders,
test drives and service reminders to the AI assistant staff already use —
ask in plain language, get branch-scoped answers, book test drives, and see
a live dashboard. Delivered as a hosted remote MCP server (no local install),
with audit log and role/branch tenancy.

**Price: PKR 18,000–35,000 / month** depending on branches and volume
(Pro PKR 18,000 up to 3 branches; Team PKR 35,000 up to 10 branches — see
step 20). Justification: one recovered car sale or a handful of returning
service customers per month covers the fee many times over; priced below a
part-time data-entry salary while removing register/WhatsApp stock errors.

## Acceptance tests (real pass evidence recorded in NOTES.md / evals/RESULTS.txt)
1. `dashboard` returns live KPIs + widget for the caller's branch scope.
2. `search_inventory "hybrid"` finds the Corolla Cross Hybrid; `"brake"` (parts) finds brake parts.
3. `create_order` decrements part stock (and marks an ordered car sold), audit-logs the sale; ordering a sold car errors.
4. `book_test_drive` books an available car and rejects a sold car.
5. `audit_log` is denied for sales role and allowed for manager role.
Plus: 25-prompt eval suite (`npm run evals`) against the live server.

## Design notes
- Search is keyword+filters today; the semantic upgrade path is pgvector
  embeddings on Neon (embed model/part descriptions, cosine search, same tool shape).
- Demo auth (unsigned JWT/header) must become verified IdP JWTs before real client data.
