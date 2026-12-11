// Looks up one SanMar style for the store admin: colors, sizes, your cost and photos.
// Only signed-in store admins can use it. Results are kept in the sanmar_catalog table for a day.
// Needs Vercel environment variables SANMAR_CUSTOMER_NUMBER, SANMAR_USERNAME and SANMAR_PASSWORD
// (a SanMar.com web user). Optional: SANMAR_ENV=edev to use SanMar's test servers.
const { HOSTS, productInfoRequest, pricingRequest, readReply, catalogRows, styleSummary } = require("../lib/sanmar");

const SB_URL = "https://kltimlhrxrlallcxwdjd.supabase.co";
const SB_KEY = "sb_publishable_irRm75ZoaSUjwucHz28ryg_hPODdfL9";
const FRESH_MS = 24 * 3600 * 1000;

const sbHeaders = token => ({ apikey: SB_KEY, Authorization: "Bearer " + token, "Content-Type": "application/json" });

async function isAdmin(token) {
  try {
    const r = await fetch(SB_URL + "/rest/v1/rpc/is_admin", { method: "POST", headers: sbHeaders(token), body: "{}" });
    return r.ok && (await r.json()) === true;
  } catch { return false; }
}

async function soap(url, body) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 9000);
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: '""' }, body, signal: ac.signal });
    return readReply(await r.text());
  } finally { clearTimeout(t); }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
  if (!token || !(await isAdmin(token))) return res.status(401).json({ error: "admins_only" });

  const style = String(req.query?.style || "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 20);
  if (!style) return res.status(400).json({ error: "missing_style" });
  const refresh = req.query?.refresh === "1";

  // Use what we already have if it's from the last day.
  if (!refresh) {
    const r = await fetch(`${SB_URL}/rest/v1/sanmar_catalog?style=eq.${encodeURIComponent(style)}&select=*`, { headers: sbHeaders(token) });
    const rows = r.ok ? await r.json() : [];
    if (rows.length && rows.every(x => Date.now() - Date.parse(x.updated_at) < FRESH_MS))
      return res.status(200).json({ source: "saved", checkedAt: rows[0].updated_at, ...styleSummary(rows) });
  }

  const auth = {
    customer: (process.env.SANMAR_CUSTOMER_NUMBER || "").trim(),
    user: (process.env.SANMAR_USERNAME || "").trim(),
    password: process.env.SANMAR_PASSWORD || "",
  };
  if (!auth.customer || !auth.user || !auth.password) return res.status(503).json({ error: "sanmar_not_configured" });
  const host = HOSTS[(process.env.SANMAR_ENV || "production").trim().toLowerCase()] || HOSTS.production;

  let info, pricing;
  try {
    [info, pricing] = await Promise.all([
      soap(host + "/SanMarProductInfoServicePort", productInfoRequest(style, auth)),
      soap(host + "/SanMarPricingServicePort", pricingRequest(style, auth)),
    ]);
  } catch (e) {
    console.error("sanmar request failed", style, e && e.name);
    return res.status(502).json({ error: "sanmar_unreachable" });
  }
  if (info.error) {
    // SanMar's messages say what's wrong (bad login, unknown style) and never include the password.
    console.error("sanmar product info error", style, info.message);
    const login = /authenticat|password|user/i.test(info.message);
    return res.status(login ? 502 : 404).json({ error: login ? "sanmar_login_failed" : "style_not_found", message: info.message.slice(0, 200) });
  }
  const rows = catalogRows(info.items, pricing.error ? [] : pricing.items);
  if (!rows.length) return res.status(404).json({ error: "style_not_found" });

  const now = new Date().toISOString();
  const save = await fetch(SB_URL + "/rest/v1/sanmar_catalog?on_conflict=unique_key", {
    method: "POST",
    headers: { ...sbHeaders(token), Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(rows.map(r => ({ ...r, updated_at: now }))),
  });
  if (!save.ok) console.error("sanmar_catalog save failed", style, save.status);

  return res.status(200).json({ source: "sanmar", checkedAt: now, pricingMissing: pricing.error, ...styleSummary(rows) });
};
