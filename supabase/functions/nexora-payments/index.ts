const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

// NEXORA AI DRAMA is ads-only. Retire the legacy PayMongo checkout endpoint;
// do not create payment orders, process checkout requests, or grant paid entitlements.
Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET" && req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed." }), { status: 405, headers: cors });
  }
  return new Response(JSON.stringify({
    ok: false,
    code: "PAYMENTS_DISABLED",
    error: "Payments and subscriptions are disabled. NEXORA AI DRAMA uses ads and earned coins only.",
  }), { status: 410, headers: cors });
});
