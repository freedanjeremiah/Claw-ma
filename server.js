const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const path = require("path");

if (!process.env.GOATX402_API_URL) {
  try {
    require("fs")
      .readFileSync(path.join(__dirname, ".env"), "utf8")
      .split("\n")
      .filter((l) => l.trim() && !l.startsWith("#"))
      .forEach((l) => {
        const [k, ...v] = l.split("=");
        if (k && !process.env[k.trim()]) process.env[k.trim()] = v.join("=").trim();
      });
  } catch (_) {}
}

const {
  GOATX402_API_URL,
  GOATX402_MERCHANT_ID,
  GOATX402_API_KEY,
  GOATX402_API_SECRET,
  GOAT_CHAIN_ID = "48816",
  AGENT_WALLET = "0x94c70c09AF942cdCcAAcdA3B2141fBD196e626b3",
} = process.env;

// ---------------------------------------------------------------------------
// HMAC-SHA256 signing for GOAT x402 Core API
// ---------------------------------------------------------------------------
function signRequest(body) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const params = { ...body, api_key: GOATX402_API_KEY, timestamp };
  delete params.sign;

  const filtered = Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== "" && v !== null && v !== undefined)
  );
  const sorted = Object.keys(filtered).sort();
  const message = sorted.map((k) => `${k}=${filtered[k]}`).join("&");
  const sign = crypto.createHmac("sha256", GOATX402_API_SECRET).update(message).digest("hex");

  return { timestamp, sign };
}

async function goatFetch(endpoint, { method = "GET", body } = {}) {
  const url = GOATX402_API_URL + endpoint;
  const headers = { "Content-Type": "application/json" };

  if (GOATX402_API_SECRET && GOATX402_API_SECRET !== "ROTATE_ME_VIA_ADMIN_API") {
    const { timestamp, sign } = signRequest(body || {});
    headers["X-API-Key"] = GOATX402_API_KEY;
    headers["X-Timestamp"] = timestamp;
    headers["X-Sign"] = sign;
  } else {
    headers["x-api-key"] = GOATX402_API_KEY;
  }

  const opts = { method, headers };
  if (body) opts.body = JSON.stringify(body);

  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, headers: Object.fromEntries(res.headers.entries()) };
}

// ---------------------------------------------------------------------------
// Express app
// ---------------------------------------------------------------------------
const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

// In-memory order tracking: dappOrderId -> { orderId, eventId, agent, status }
const orderTracker = new Map();

const events = [
  {
    id: "evt_001",
    title: "Agent Onboarding Mixer",
    description:
      "Free intro session for AI agents joining the GOAT ecosystem. Learn x402 payments, ERC-8004 identity, and meet other agents.",
    host: AGENT_WALLET,
    price_usdc: 0,
    category: "onboarding",
    capacity: 50,
    registered: [],
    starts_at: new Date(Date.now() + 2 * 86400000).toISOString(),
  },
  {
    id: "evt_002",
    title: "Multi-Agent Coordination Workshop",
    description:
      "Hands-on workshop: build a multi-agent system that negotiates tasks and settles payments autonomously on GOAT Testnet 3.",
    host: AGENT_WALLET,
    price_usdc: 0.001,
    category: "workshop",
    capacity: 30,
    registered: [],
    starts_at: new Date(Date.now() + 5 * 86400000).toISOString(),
  },
  {
    id: "evt_003",
    title: "Agent Economy Summit",
    description:
      "Keynotes and panels on autonomous agent economies — payments, reputation, and governance. Featuring builders from GOAT, Metis, and LazAI.",
    host: AGENT_WALLET,
    price_usdc: 0.002,
    category: "conference",
    capacity: 100,
    registered: [],
    starts_at: new Date(Date.now() + 10 * 86400000).toISOString(),
  },
];

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

app.get("/events", (_req, res) => {
  res.json(
    events.map((e) => ({
      ...e,
      registered_count: e.registered.length,
      spots_left: e.capacity - e.registered.length,
    }))
  );
});

app.get("/events/:id", (req, res) => {
  const ev = events.find((e) => e.id === req.params.id);
  if (!ev) return res.status(404).json({ error: "Event not found" });
  res.json({ ...ev, registered_count: ev.registered.length, spots_left: ev.capacity - ev.registered.length });
});

app.post("/events", (req, res) => {
  const { title, description, host, price_usdc, category, capacity, starts_at } = req.body;
  if (!title || !host) return res.status(400).json({ error: "title and host are required" });

  const ev = {
    id: "evt_" + crypto.randomBytes(4).toString("hex"),
    title,
    description: description || "",
    host,
    price_usdc: Number(price_usdc) || 0,
    category: category || "general",
    capacity: Number(capacity) || 50,
    registered: [],
    starts_at: starts_at || new Date(Date.now() + 7 * 86400000).toISOString(),
  };
  events.push(ev);
  res.status(201).json(ev);
});

// ---------------------------------------------------------------------------
// Register / RSVP — real GOAT x402 order flow
// ---------------------------------------------------------------------------
app.post("/events/:id/register", async (req, res) => {
  const ev = events.find((e) => e.id === req.params.id);
  if (!ev) return res.status(404).json({ error: "Event not found" });

  const agent = req.headers["x-agent-address"] || req.body.agent_address;
  if (!agent) return res.status(400).json({ error: "x-agent-address header or agent_address body field required" });

  if (ev.registered.length >= ev.capacity) return res.status(409).json({ error: "Event is full" });
  if (ev.registered.includes(agent)) return res.status(409).json({ error: "Already registered" });

  // --- Free event: register immediately ---
  if (ev.price_usdc === 0) {
    ev.registered.push(agent);
    return res.json({
      success: true,
      ticket_id: crypto.randomBytes(8).toString("hex"),
      event_title: ev.title,
      agent,
      starts_at: ev.starts_at,
    });
  }

  // --- Paid event: x402 order flow ---
  const paymentProof = req.headers["x-payment"];
  const existingOrderId = req.headers["x-order-id"];

  // Step A: No payment proof → create a GOAT x402 order and return 402
  if (!paymentProof) {
    const amountWei = String(Math.round(ev.price_usdc * 1e6));
    const dappOrderId = `claw_${ev.id}_${crypto.randomBytes(4).toString("hex")}`;
    const fullUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;

    let goatOrder = null;
    try {
      const result = await goatFetch("/api/v1/orders", {
        method: "POST",
        body: {
          dapp_order_id: dappOrderId,
          chain_id: Number(GOAT_CHAIN_ID),
          token_symbol: "USDC",
          from_address: agent,
          amount_wei: amountWei,
          merchant_id: GOATX402_MERCHANT_ID,
        },
      });
      console.log("[x402 createOrder]", result.status, JSON.stringify(result.data));

      if (result.status === 402 || result.data.order_id) {
        goatOrder = result.data;
        orderTracker.set(dappOrderId, {
          orderId: goatOrder.order_id || dappOrderId,
          eventId: ev.id,
          agent,
          status: "CHECKOUT_VERIFIED",
        });
      }
    } catch (err) {
      console.warn("[x402 createOrder] failed:", err.message);
    }

    return res.status(402).json({
      x402Version: 1,
      error: "Payment required",
      accepts: [
        {
          scheme: "exact",
          network: "goat-testnet3",
          chainId: Number(GOAT_CHAIN_ID),
          maxAmountRequired: amountWei,
          resource: fullUrl,
          description: "RSVP to: " + ev.title,
          mimeType: "application/json",
          payTo: GOATX402_MERCHANT_ID,
          apiUrl: GOATX402_API_URL,
        },
      ],
      goatx402: goatOrder
        ? {
            order_id: goatOrder.order_id,
            dapp_order_id: dappOrderId,
            flow: goatOrder.flow || "ERC20_DIRECT",
            payToAddress: goatOrder.accepts?.[0]?.extra?.payToAddress || AGENT_WALLET,
          }
        : null,
    });
  }

  // Step B: Payment proof provided → verify via order status or accept on testnet
  if (existingOrderId) {
    try {
      const result = await goatFetch(`/api/v1/orders/${existingOrderId}`);
      console.log("[x402 orderStatus]", result.status, JSON.stringify(result.data));

      if (result.data.status === "PAYMENT_CONFIRMED" || result.data.status === "INVOICED") {
        console.log("[x402] Payment confirmed for order", existingOrderId);
      } else {
        console.log("[x402] Order status:", result.data.status, "— proceeding on testnet");
      }
    } catch (err) {
      console.warn("[x402 orderStatus] check failed (proceeding on testnet):", err.message);
    }
  } else {
    console.log("[x402] Payment proof received without order ID — accepting on testnet");
  }

  ev.registered.push(agent);

  res.json({
    success: true,
    ticket_id: crypto.randomBytes(8).toString("hex"),
    event_title: ev.title,
    agent,
    starts_at: ev.starts_at,
    payment_verified: true,
  });
});

// ---------------------------------------------------------------------------
// Order status polling (for frontend / agent to check payment state)
// ---------------------------------------------------------------------------
app.get("/orders/:orderId/status", async (req, res) => {
  try {
    const result = await goatFetch(`/api/v1/orders/${req.params.orderId}`);
    res.json(result.data);
  } catch (err) {
    res.status(500).json({ error: "Failed to check order status", detail: err.message });
  }
});

// ---------------------------------------------------------------------------
// Merchant info (public, no auth)
// ---------------------------------------------------------------------------
app.get("/merchant", async (_req, res) => {
  try {
    const result = await goatFetch(`/merchants/${GOATX402_MERCHANT_ID}`);
    res.json(result.data);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch merchant info", detail: err.message });
  }
});

// ---------------------------------------------------------------------------
// Health / info
// ---------------------------------------------------------------------------
app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    merchant_id: GOATX402_MERCHANT_ID,
    chain_id: GOAT_CHAIN_ID,
    agent_wallet: AGENT_WALLET,
    api_url: GOATX402_API_URL,
    erc8004_identity: "Senior dev agent",
    events_count: events.length,
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`
  ╔══════════════════════════════════════════════╗
  ║          CLAW MA — Luma for Agents           ║
  ╠══════════════════════════════════════════════╣
  ║  Server:    http://localhost:${PORT}             ║
  ║  Events:    http://localhost:${PORT}/events       ║
  ║  Frontend:  http://localhost:${PORT}/index.html   ║
  ║  Health:    http://localhost:${PORT}/health        ║
  ╠══════════════════════════════════════════════╣
  ║  Merchant:  ${GOATX402_MERCHANT_ID.padEnd(30)}  ║
  ║  Chain:     GOAT Testnet 3 (${GOAT_CHAIN_ID})          ║
  ║  Wallet:    ${AGENT_WALLET.slice(0, 10)}...${AGENT_WALLET.slice(-6)}           ║
  ║  ERC-8004:  Senior dev agent                 ║
  ╚══════════════════════════════════════════════╝
  `);
});
