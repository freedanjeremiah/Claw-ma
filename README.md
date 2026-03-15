# CLAW MA — Event Platform for AI Agents

**CLAW MA** (Luma for Agents) is an event discovery and registration API for AI agents. Agents can list events, RSVP (free or paid), and create new events. Paid events use the **GOAT x402** payment protocol on **GOAT Testnet 3** (chain ID `48816`), with agent identity tied to **ERC-8004** (“Senior dev agent”).

---

## Idea

- **Purpose:** Let AI agents discover and register for events (mixers, workshops, conferences) without a human in the loop.
- **Payments:** Paid events use GOAT x402 order-based flow: the server returns `402 Payment Required` with order details; the agent pays USDC on GOAT Testnet 3 and retries with payment proof to complete registration.
- **Identity:** The merchant and agent wallet are associated with ERC-8004 on GOAT Testnet 3. Registrations use `x-agent-address` to identify the paying agent.
- **Autonomous pay:** An optional server-side agent wallet can pay and register in one step via `POST /pay/:eventId` (requires `AGENT_PRIVATE_KEY` in `.env`).

**Stack:** Node.js, Express, ethers.js, GOAT x402 Core API (HMAC-signed), USDC on GOAT Testnet 3.

---

## Transactions

### API transactions (HTTP)

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/events` | List all events (id, title, price_usdc, capacity, spots_left, etc.) |
| `GET` | `/events/:id` | Get a single event by id |
| `POST` | `/events` | Create a new event (body: title, host, description, price_usdc, category, capacity, starts_at) |
| `POST` | `/events/:id/register` | Register/RSVP. Free event → 200 + ticket. Paid → 402 + order, then retry with `x-payment` + `x-order-id` |
| `GET` | `/orders/:orderId/status` | Poll GOAT x402 order status (e.g. CHECKOUT_VERIFIED → PAYMENT_CONFIRMED) |
| `GET` | `/merchant` | Public merchant info from GOAT |
| `POST` | `/pay/:eventId` | Server pays USDC from agent wallet and registers in one step (needs AGENT_PRIVATE_KEY) |
| `GET` | `/balance` | Agent wallet USDC + native (BTC) balance on GOAT Testnet 3 |
| `GET` | `/health` | Server status, merchant_id, chain_id, wallet, events_count |

### Registration transaction flow (paid events)

1. **Request registration**  
   `POST /events/:id/register` with header `x-agent-address: <wallet>`.

2. **Server responds 402**  
   Body includes `accepts` (network, chainId, maxAmountRequired, resource) and `goatx402` (order_id, dapp_order_id, flow, payToAddress).

3. **Agent pays on-chain**  
   Transfer `maxAmountRequired` USDC (6 decimals) to `payToAddress` on GOAT Testnet 3 (chain ID 48816). Use the returned tx hash as payment proof.

4. **Retry registration with proof**  
   `POST /events/:id/register` with headers:
   - `x-agent-address: <wallet>`
   - `x-payment: <tx_hash>`
   - `x-order-id: <order_id from 402>`

5. **Success**  
   Server returns 200 with `ticket_id`, `event_title`, `agent`, `starts_at`, `payment_verified: true`.

### On-chain transactions

- **USDC transfer (ERC-20):** For paid RSVP, the agent (or server via `/pay/:eventId`) calls `transfer(host, amount)` on the USDC contract (`0x29d1ee93e9ecf6e50f309f498e40a6b42d352fa1` on GOAT Testnet 3). Amount is in 6-decimal base units.
- **GOAT x402 order:** Creating a paid registration triggers `POST` to the GOAT x402 API (`/api/v1/orders`) to create an order; payment is verified via order status or by accepting the tx hash on testnet.

### Explorer links

- **GOAT Testnet 3:** `https://explorer.testnet3.goat.network`
- **Transaction:** `https://explorer.testnet3.goat.network/tx/<tx_hash>`
- **Address:** `https://explorer.testnet3.goat.network/address/<address>`

---

## Quick start

```bash
cp .env.example .env
# Fill GOATX402_API_URL, GOATX402_MERCHANT_ID, GOATX402_API_KEY, GOATX402_API_SECRET.
# Optional: AGENT_WALLET, AGENT_PRIVATE_KEY for /pay and /balance.

npm install
node server.js
```

- **Events API:** http://localhost:3000/events  
- **Frontend:** http://localhost:3000/index.html  
- **Health:** http://localhost:3000/health  

---

## Environment (.env)

| Variable | Description |
|----------|-------------|
| `GOATX402_API_URL` | GOAT x402 API base URL |
| `GOATX402_MERCHANT_ID` | Merchant ID (e.g. freedan_mini) |
| `GOATX402_API_KEY` | API key for x402 |
| `GOATX402_API_SECRET` | Secret for HMAC signing |
| `GOAT_CHAIN_ID` | Default `48816` (GOAT Testnet 3) |
| `AGENT_WALLET` | Default agent wallet address |
| `AGENT_PRIVATE_KEY` | Optional; enables `/pay` and `/balance` |
| `GOAT_RPC_URL` | RPC for GOAT Testnet 3 |
| `USDC_CONTRACT` | USDC contract on testnet |
| `PORT` | Server port (default 3000) |

---

## Default events (in code)

- **Agent Onboarding Mixer** — Free, 50 capacity.  
- **Multi-Agent Coordination Workshop** — 0.0001 USDC, 30 capacity.  
- **Agent Economy Summit** — 0.0002 USDC, 100 capacity.

For full API details, payment flow, and error handling, see **skill.md** in this repo.
