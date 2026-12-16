# Feature Specification: Card Disputes

**Feature Branch**: `130-card-disputes`

**Created**: 2026-12-16

**Status**: Draft (US4 and FR-016/018 corrected during planning, 2026-12-16)

**Input**: User description: "Card disputes (chargebacks). When a customer disputes a card payment with their bank, Effy
today is never told and misses the evidence deadline. Decided scope (operator, 2026-12-16): 'track and alert' - record each
dispute against its order and payment, alert staff at once (email to the operational mailbox + an alarm), show disputes in
back-office (a list of disputes with status and evidence deadline, and the dispute on the order page and its activity log),
and keep the dispute's status up to date as it moves (needs response, under review, won, lost, warning closed) until it
ends. Evidence is NOT gathered or submitted by Effy: staff submit it in the payment provider's own dashboard; back-office
links there and shows the order's facts that serve as evidence (delivery proof, receipt, address). A lost dispute is money
taken back: it must be visible in the money exports, and points paid on the order are unaffected. A shop never sees a
dispute. The customer is told nothing by Effy. Must work for live payments in production."

## Background

**Today.** When a customer asks their bank to reverse a card payment, the payment provider tells Effy at once and gives a
date by which Effy must answer with evidence. Effy hears that message and ignores it. Nobody at Effy learns of the dispute
unless they happen to open the provider's dashboard. If the date passes with no answer, the bank takes the money back
automatically, with a fee on top, and too many lost disputes put the business's ability to take cards at risk.

Refunds already exist (055), and the provider refuses to refund a payment that is being disputed - so today a staff member
who tries to refund such an order gets a failure with no explanation.

**The idea.** Every dispute the provider reports becomes a record on its order, staff are told the moment it arrives and
again before its deadline, and back-office shows every open dispute with the time left to answer and the order's facts
that make the case. Answering the bank stays in the provider's dashboard, one link away.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Staff are told the moment a dispute arrives (Priority: P1)

A customer disputes a $84.60 order with their bank on a Saturday night. Within minutes the operational mailbox receives
"Card dispute on order EF-10482: $84.60, answer by 3 January", with the reason the bank gave and a link to the dispute in
back-office. The operations alarm also goes off.

**Why this priority**: a dispute nobody knows about is lost by default. Being told is the whole difference between a
chance to keep the money and none.

**Independent Test**: raise a test dispute on a paid test order through the provider's test mode; the email and alarm
arrive and name the order, the amount and the deadline.

**Acceptance Scenarios**:

1. **Given** a paid order, **When** the provider reports a new dispute on its card payment, **Then** a dispute is recorded
   against that order and payment, and the operational mailbox receives one email naming the order number, the disputed
   amount, the reason, the deadline on Effy's clock and a link to the dispute in back-office.
2. **Given** a new dispute, **When** it is recorded, **Then** the operations alarm fires once for it.
3. **Given** the provider sends the same dispute message twice, or messages arrive out of order, **When** they are
   processed, **Then** there is still one dispute, one email, and its status is the latest one the provider reported.
4. **Given** an early warning (the bank's inquiry before a formal dispute), **When** it is reported, **Then** it is recorded
   and staff are told in the same way, worded as a warning rather than a dispute.

---

### User Story 2 - Back-office shows every dispute and the time left (Priority: P1)

A manager opens back-office › Orders › Disputes. Each row shows the order, the customer, the amount, the reason, the status
in plain words ("Needs an answer", "Under review", "Won", "Lost", "Warning closed") and the deadline with the time left
("2 days left"). Open disputes come first, nearest deadline at the top. They open one: it shows the order's facts that make
Effy's case - what was ordered, the receipt, the delivery address, when and how it was delivered, the delivery photo and any
signature, and the customer's history with Effy - beside a button that opens this dispute in the provider's dashboard.

**Why this priority**: the email says a dispute exists; this page is where staff work it and see that none are forgotten.

**Independent Test**: with disputes in several states, the list shows each with its words and deadline; the detail opens
the provider's dashboard at that dispute.

**Acceptance Scenarios**:

1. **Given** disputes in several states, **When** a manager opens the Disputes list, **Then** each shows order, customer,
   amount, reason, status words, deadline and time left; it can be searched by order number or customer, filtered by status
   and sorted, and its state is kept in the address like every console list.
2. **Given** an open dispute, **When** a manager opens it, **Then** they see the order's evidence facts and a link that opens
   that exact dispute in the provider's dashboard.
3. **Given** an order with a dispute, **When** any staff member opens the order, **Then** the order page says the payment is
   disputed, with its status and deadline, and links to the dispute.
4. **Given** a dispute that changes status, **When** staff have the list or the order open, **Then** it shows the new status
   without a reload.
5. **Given** a shop user, **When** they look at the order in the shop console, **Then** nothing tells them about the
   dispute.

---

### User Story 3 - The status follows the provider until the end (Priority: P2)

Staff submit evidence in the provider's dashboard. The dispute moves to "Under review" in back-office without anyone touching
it. Six weeks later the bank decides: back-office shows "Won" (or "Lost"), the mailbox gets one email with the outcome, and
the order's activity log records every step.

**Why this priority**: an outcome Effy never records cannot be reconciled or learned from.

**Independent Test**: take a test dispute through each outcome in the provider's test mode; back-office, the email and the
activity log follow.

**Acceptance Scenarios**:

1. **Given** an open dispute, **When** the provider reports a new status, **Then** the dispute shows it and the order's
   activity log gains a line (when, from what to what).
2. **Given** a dispute, **When** the provider reports it won, lost, or a warning closed, **Then** the dispute is ended, the
   mailbox receives one outcome email, and nothing about it changes again unless the provider reports a change.
3. **Given** a dispute that still needs an answer, **When** its deadline is three days away and again one day away, **Then**
   the mailbox receives a reminder; no reminder is sent once evidence has been submitted or the dispute has ended.

---

### User Story 4 - Disputed money shows in the money exports (Priority: P2)

At the end of the month the operator downloads the money exports to reconcile with the provider's payouts. The provider takes
the disputed amount and its fee out of Effy's balance when a dispute opens, and puts them back if Effy wins. The disputes
export shows each of those movements on the day it happened, so it lines up with the payouts.

**Why this priority**: the exports are how the business reconciles; a withdrawal missing from them makes the books wrong.

**Independent Test**: open, win and lose test disputes; the export for their period shows each movement once, on its day.

**Acceptance Scenarios**:

1. **Given** a dispute whose money was taken, **When** the operator exports disputes for that period, **Then** each row
   shows the day, the order, the dispute, the movement (taken / returned), the amount, the fee and the dispute's status.
2. **Given** a won dispute, **When** the period it was won in is exported, **Then** the money (and any fee) returned
   appears on the day it came back.
3. **Given** a dispute on an order paid partly with points, **When** it is recorded, **Then** the points are not returned,
   not taken and not mentioned; only the card amount is affected.
4. **Given** any dispute, **When** the shop's "what each shop is owed" export is made, **Then** the shop's amount is
   unchanged: the loss is Effy's.
5. **Given** an early warning (no money moves), **When** exported, **Then** it shows no movement.

---

### User Story 5 - A refund on a disputed payment is refused clearly (Priority: P3)

A customer service agent tries to refund an item on an order that is under dispute. Back-office refuses before anything is
sent, saying "This payment is disputed. The bank decides what is returned; a refund now would pay the customer twice. See
the dispute."

**Why this priority**: today this fails with no reason; the risk is staff retrying or promising a refund twice.

**Independent Test**: dispute a test payment, then try a refund, a cancellation and a shortfall refund on its order.

**Acceptance Scenarios**:

1. **Given** an order whose payment has an open dispute, **When** staff try to refund or cancel it with a refund, **Then**
   it is refused with that sentence and a link to the dispute, and no refund is attempted.
2. **Given** a shop refunds items it could not supply on a disputed order, **When** the refund is made, **Then** the shop
   sees it accepted as always, but nothing is sent to the card: it is held, listed on the dispute, and staff decide what
   happens to it.
3. **Given** a dispute that has ended as won or a warning closed, **When** staff refund afterwards, **Then** refunds work as
   before; after a loss, a refund of the amount already taken back is refused.

### Edge Cases

- A dispute reported for a payment Effy cannot match to an order (deleted test data, another system on the same account):
  it is still recorded and staff are alerted, marked "Order not found".
- A dispute for part of the payment: the disputed amount is shown, not the order total.
- More than one dispute on the same payment over time: each is its own record; the order shows all of them.
- The customer's account has been deleted or is being erased: the dispute and its order facts stay (the order is kept for
  tax already); no personal data beyond what the kept order holds is shown.
- A dispute arrives on a review-set order (paid with points only): it cannot happen, since there is no card payment.
- The provider reports the dispute in a currency other than the order's: shown as reported, never converted.
- The deadline falls while back-office is not open: the reminders by email still go.
- The provider is unreachable when a message arrives: the provider re-sends; nothing is lost and nothing is recorded twice.
- Test-mode disputes in dev and live disputes in production never mix: each environment only records its own.

## Requirements *(mandatory)*

### Functional Requirements

**Recording**

- **FR-001**: The platform MUST record every dispute and early warning the payment provider reports, against its payment
  and order, with: amount, currency, reason, status, evidence deadline, whether evidence has been submitted, fee, the
  provider's reference, and when it was opened and ended.
- **FR-002**: Recording MUST be idempotent and order-proof: a repeated or late message never creates a second dispute, a
  second email, or moves the status backwards.
- **FR-003**: Each change of a dispute's status MUST be kept as a history entry (when, from, to) that is never edited or
  removed, and MUST appear in the order's activity log.
- **FR-004**: A dispute that cannot be matched to an order MUST still be recorded and alerted, marked "Order not found".

**Alerts**

- **FR-005**: A new dispute or warning MUST send one email to the operational mailbox and fire the operations alarm. The
  email names the order number, amount, reason, deadline on Effy's clock, and links to the dispute in back-office.
- **FR-006**: A dispute that still needs an answer MUST send a reminder email three days and one day before its deadline,
  and none once evidence is submitted or it has ended.
- **FR-007**: An ended dispute MUST send one outcome email (won, lost, warning closed).
- **FR-008**: Alert emails MUST NOT contain the customer's card details or contact details; they carry the order number
  and the customer's name only.

**Back-office**

- **FR-009**: Back-office MUST have a Disputes list under Orders showing order, customer, amount, reason, status words,
  deadline and time left, with search (order number, customer), a status filter, sorting, and open disputes with the nearest
  deadline first by default.
- **FR-010**: A dispute's page MUST show its history and the order's evidence facts - items and receipt, delivery address,
  delivery time and method, delivery photo and signature if any, the hand-over record, and the customer's number of
  previous orders and disputes - and a link that opens this dispute in the provider's dashboard.
- **FR-011**: The order page MUST show that the payment is disputed, with status and deadline, linked to the dispute.
- **FR-012**: The Disputes list and dispute page MUST be visible to administrators and managers; customer service agents
  MUST see the dispute on the order page (so they do not promise a refund) but not the list.
- **FR-013**: Disputes MUST update on open screens when their status changes, without a timer.
- **FR-014**: The Disputes list MUST have a guided tour like every console page.
- **FR-015**: Status MUST always be said in these words: Warning (needs an answer), Warning (under review), Warning closed,
  Needs an answer, Under review, Won, Lost, Prevented (the bank stopped it before it became a dispute; no money moved).

**Money**

- **FR-016**: On a payment with an open dispute, staff refunds, cancellations with a refund and moves with compensation MUST
  be refused with the sentence in User Story 5; a shop's refund MUST be held (the shop sees nothing different) and listed on
  the dispute. When the dispute is won or a warning closes, held refunds are sent; when it is lost, staff send or cancel each
  one on the dispute.
- **FR-017**: After a loss, a refund MUST NOT return any of the amount the bank already took back.
- **FR-018**: The money exports MUST gain a disputes export listing every money movement a dispute caused (taken, returned)
  on the day it happened, with order, dispute, amount, fee and status; warnings with no movement are listed with none.
- **FR-019**: A dispute MUST NOT change points, the order's total, the order's status, or what a shop is owed.

**Boundaries**

- **FR-020**: A shop MUST never see a dispute, its existence, or its outcome, in any screen, export or message.
- **FR-021**: The customer MUST NOT be told anything by Effy about a dispute; nothing in the customer's apps changes.
- **FR-022**: Each environment MUST record only its own provider mode (test in dev, live in production).

### Key Entities

- **Dispute**: the bank's challenge to one card payment - payment, order (or "not found"), amount and currency, reason,
  status, evidence deadline, evidence submitted (yes/no), fee, provider reference, opened, ended, outcome.
- **Dispute history entry**: one change of a dispute's status - when, from, to. Never edited.
- **Held refund**: a shop's refund recorded while the payment was disputed, not yet sent to the card.
- **Money movement**: an amount (and fee) the provider took or returned because of a dispute, with its day.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Staff learn of 100% of disputes the provider reports, by email within 10 minutes of the provider's message.
- **SC-002**: No dispute reaches its deadline without at least two reminders having been sent while it still needed an
  answer.
- **SC-003**: From the email, a staff member reaches the dispute in the provider's dashboard in two clicks.
- **SC-004**: Every dispute's status in back-office matches the provider's within 10 minutes of a change.
- **SC-005**: A month's exports reconcile with the provider's payouts for disputes: every amount taken back, returned and
  every fee appears exactly once.
- **SC-006**: Zero shop-facing or customer-facing screens, exports or messages mention a dispute.

## Assumptions

- Evidence is written and submitted by staff in the provider's dashboard; Effy only shows the facts and links there
  (operator decision 2026-12-16). Sending evidence from back-office is a later feature.
- Reminders at three days and one day are a default; the operator may change them.
- The operations alarm is the existing alerts destination; the email goes to the approved operational mailbox
  (`workspace-admin@`), never a new address.
- The loss is Effy's: a shop is paid for what it supplied whatever the bank decides.
- No automatic action is taken against a customer who disputes (no bar, no block); staff may use existing tools.
- Points are a way of paying: only the card amount can be disputed, and points are never touched by a dispute.
- Production payments are live; the provider's live webhook endpoint for production is part of the production setup.
