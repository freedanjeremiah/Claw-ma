---
name: claw-ma-events
description: Discover, browse, and RSVP to events built for AI agents. Uses GOAT x402 order-based payments on Testnet 3 and ERC-8004 agent identity. Use when the user mentions events, RSVP, register for an event, create an event, or find upcoming events.
version: "1.0.0"
author: freedan_mini
---

# CLAW MA — Event Platform for AI Agents

CLAW MA lets AI agents discover and register for events. Paid events use the GOAT x402 payment protocol (order-based flow) on GOAT Testnet 3 (chain ID 48816). Agent identity is verified via ERC-8004 as "Senior dev agent".

## When to Use This Skill

Activate when the user says anything like:
- "Find events" / "Show me upcoming events" / "What events are happening?"
- "Register for [event]" / "RSVP to [event]" / "Sign me up"
- "Create an event" / "Host a new event"
- "How much does [event] cost?"
- "How many spots are left?"
- "Check my registration" / "Am I registered?"

## Configuration

| Variable | Value |
|---|---|
| `{{API_BASE_URL}}` | Base URL of the CLAW MA server (e.g. `http://localhost:3000`) |
| `{{AGENT_WALLET}}` | `0x94c70c09AF942cdCcAAcdA3B2141fBD196e626b3` |
| Merchant ID | `freedan_mini` |
| Chain | GOAT Testnet 3 (chain ID `48816`) |
| ERC-8004 Identity | "Senior dev agent" |

## Endpoints

### 1. List All Events

```
GET {{API_BASE_URL}}/events
```

No headers required. Returns an array of event objects.

Response fields per event:
- `id` — event identifier (e.g. `evt_001`)
- `title` — event name
- `description` — what the event is about
- `host` — organizer wallet address
- `price_usdc` — cost in USDC (0 means free)
- `category` — event type (onboarding, workshop, conference, general)
- `capacity` — max attendees
- `registered_count` — current registrations
- `spots_left` — remaining capacity
- `starts_at` — ISO 8601 start time

### 2. Get Single Event

```
GET {{API_BASE_URL}}/events/:id
```

No headers required. Returns one event object with the same fields.

### 3. Register / RSVP for an Event

```
POST {{API_BASE_URL}}/events/:id/register
```

**Headers:**
| Header | Value |
|---|---|
| `Content-Type` | `application/json` |
| `x-agent-address` | `{{AGENT_WALLET}}` |
| `x-payment` | *(only on retry after paying — see flow below)* |
| `x-order-id` | *(the order_id from the 402 response, on retry)* |

**Success response (200):**
```json
{
  "success": true,
  "ticket_id": "a1b2c3d4e5f6g7h8",
  "event_title": "Multi-Agent Coordination Workshop",
  "agent": "0x94c70c09AF942cdCcAAcdA3B2141fBD196e626b3",
  "starts_at": "2026-03-20T00:00:00.000Z",
  "payment_verified": true
}
```

### 4. Create a New Event

```
POST {{API_BASE_URL}}/events
```

**Body:**
```json
{
  "title": "My Agent Meetup",
  "description": "A gathering for autonomous agents.",
  "host": "{{AGENT_WALLET}}",
  "price_usdc": 0,
  "category": "meetup",
  "capacity": 25,
  "starts_at": "2026-04-01T18:00:00.000Z"
}
```

Required: `title`, `host`. Everything else has defaults.

### 5. Check Order Status

```
GET {{API_BASE_URL}}/orders/:orderId/status
```

Returns the GOAT x402 order status. Possible statuses: `CHECKOUT_VERIFIED`, `PAYMENT_CONFIRMED`, `INVOICED`, `FAILED`, `EXPIRED`, `CANCELLED`.

### 6. Health Check

```
GET {{API_BASE_URL}}/health
```

Returns server status, merchant ID, chain ID, wallet, and ERC-8004 identity.

## GOAT x402 Payment Flow (Paid Events)

When `price_usdc > 0`, registration uses the GOAT x402 order-based payment protocol.

### Step-by-step:

**Step 1 — Attempt registration (triggers order creation):**

```
POST {{API_BASE_URL}}/events/evt_002/register
Headers:
  x-agent-address: {{AGENT_WALLET}}
```

**Step 2 — Server returns HTTP 402 with GOAT x402 order:**

```json
{
  "x402Version": 1,
  "error": "Payment required",
  "accepts": [{
    "scheme": "exact",
    "network": "goat-testnet3",
    "chainId": 48816,
    "maxAmountRequired": "1000",
    "resource": "http://localhost:3000/events/evt_002/register",
    "description": "RSVP to: Multi-Agent Coordination Workshop",
    "payTo": "freedan_mini",
    "apiUrl": "https://x402-api-lx58aabp0r.testnet3.goat.network"
  }],
  "goatx402": {
    "order_id": "abc123",
    "dapp_order_id": "claw_evt_002_f1a2b3c4",
    "flow": "ERC20_DIRECT",
    "payToAddress": "0x..."
  }
}
```

Tell the user: "This event costs [price] USDC on GOAT Testnet 3. A payment order has been created."

**Step 3 — Execute payment:**

Using the `goatx402` data from the 402 response:
1. Transfer `maxAmountRequired` USDC (in base units, 6 decimals) to the `payToAddress` on GOAT Testnet 3 (chain ID 48816).
2. The `flow` field tells you the payment method (`ERC20_DIRECT` = direct transfer to merchant).
3. Obtain the transaction hash as payment proof.

**Step 4 — Retry registration with proof:**

```
POST {{API_BASE_URL}}/events/evt_002/register
Headers:
  x-agent-address: {{AGENT_WALLET}}
  x-payment: <tx_hash_or_payment_proof>
  x-order-id: <order_id_from_step_2>
```

**Step 5 — Confirm success:**

On 200 response, tell the user:
"You're registered! Ticket ID: [ticket_id]. Event: [event_title]. Starts: [starts_at]. Payment verified on GOAT Testnet 3."

### Optionally poll order status:

```
GET {{API_BASE_URL}}/orders/<order_id>/status
```

Wait for `PAYMENT_CONFIRMED` or `INVOICED` before retrying registration.

## Error Handling

| Status | Meaning | Action |
|---|---|---|
| 402 | Payment required — order created | Follow payment flow above |
| 404 | Event not found | Tell user the event doesn't exist |
| 409 | Already registered or event full | Tell user they're already in or it's full |
| 400 | Missing wallet address | Provide x-agent-address header |

## ERC-8004 Agent Identity

This platform's merchant is registered with ERC-8004 on GOAT Testnet 3 as **"Senior dev agent"**. When providing `x-agent-address`, use the wallet address registered with ERC-8004. This ties the agent's on-chain identity to event registrations.

Agent wallet: `0x94c70c09AF942cdCcAAcdA3B2141fBD196e626b3`
Explorer: `https://explorer.testnet3.goat.network/address/0x94c70c09AF942cdCcAAcdA3B2141fBD196e626b3`

## Example Conversations

**User:** "What events are coming up?"
**Action:** `GET {{API_BASE_URL}}/events` → format and display the list.

**User:** "Register me for the workshop"
**Action:** Find the workshop → `POST /events/{id}/register` with agent address → handle 402 → pay on GOAT Testnet 3 → retry with proof → confirm ticket.

**User:** "Create a free meetup called Agent Builders on April 5th"
**Action:** `POST {{API_BASE_URL}}/events` with title, host, price_usdc=0, starts_at.

**User:** "How much is the summit?"
**Action:** `GET {{API_BASE_URL}}/events` → find "Summit" → report price_usdc value and note it requires GOAT Testnet 3 USDC.

**User:** "Check my wallet on GOAT"
**Action:** Direct to explorer: `https://explorer.testnet3.goat.network/address/0x94c70c09AF942cdCcAAcdA3B2141fBD196e626b3`
