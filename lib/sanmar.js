// SanMar Web Services helpers: builds the SOAP requests and reads the replies.
// Endpoints and field names come from SanMar's Web Services Integration Guide v24.7.

const HOSTS = {
  production: "https://ws.sanmar.com:8080/SanMarWebService",
  edev: "https://edev-ws.sanmar.com:8080/SanMarWebService",
};

const xmlEsc = s => String(s ?? "").replace(/[<>&'"]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]));
const xmlUnesc = s => String(s ?? "")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&");

function envelope(method, arg0, auth) {
  return `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:impl="http://impl.webservice.integration.sanmar.com/">
<soapenv:Header/><soapenv:Body><impl:${method}>
<arg0>${arg0}</arg0>
<arg1><sanMarCustomerNumber>${xmlEsc(auth.customer)}</sanMarCustomerNumber><sanMarUserName>${xmlEsc(auth.user)}</sanMarUserName><sanMarUserPassword>${xmlEsc(auth.password)}</sanMarUserPassword></arg1>
</impl:${method}></soapenv:Body></soapenv:Envelope>`;
}

function productInfoRequest(style, auth) {
  return envelope("getProductInfoByStyleColorSize", `<style>${xmlEsc(style)}</style>`, auth);
}

function pricingRequest(style, auth) {
  return envelope("getPricing", `<casePrice/><color/><dozenPrice/><inventoryKey/><myPrice/><piecePrice/><salePrice/><size/><sizeIndex/><style>${xmlEsc(style)}</style>`, auth);
}

// Every leaf element in a block, as { tagName: text }. SanMar wraps long URLs across lines, so whitespace inside a value is removed for URLs.
function leaves(block) {
  const out = {};
  const re = /<(?:[\w-]+:)?([\w-]+)(?:\s[^>]*)?>([^<]*)<\/(?:[\w-]+:)?\1>/g;
  let m;
  while ((m = re.exec(block))) {
    let v = xmlUnesc(m[2]).trim();
    if (/^https?:/i.test(v)) v = v.replace(/\s+/g, "");
    else v = v.replace(/\s+/g, " ");
    if (!(m[1] in out)) out[m[1]] = v;
  }
  return out;
}

function readReply(xml) {
  const ret = (xml.match(/<return>([\s\S]*)<\/return>/) || [, ""])[1];
  const err = /<errorOccur+ed>\s*true\s*<\/errorOccur+ed>/i.test(ret);
  const message = xmlUnesc(((ret.match(/<message>([\s\S]*?)<\/message>/) || [, ""])[1]).trim());
  const items = [...ret.matchAll(/<listResponse\b[^>]*>([\s\S]*?)<\/listResponse>/g)].map(m => leaves(m[1]));
  const fault = xmlUnesc(((xml.match(/<faultstring>([\s\S]*?)<\/faultstring>/) || [, ""])[1]).trim());
  return { error: err || !!fault, message: fault || message, items };
}

const num = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null; };

// One row per SanMar SKU (style + color + size), keyed by SanMar's unique key.
function catalogRows(info, pricing) {
  const price = new Map();
  for (const p of pricing) price.set(`${p.inventoryKey}|${p.sizeIndex}`, p);
  const rows = new Map();
  for (const it of info) {
    const key = it.uniqueKey || `${it.inventoryKey}${it.sizeIndex}`;
    if (!key || rows.has(key)) continue;
    const pr = price.get(`${it.inventoryKey}|${it.sizeIndex}`) || {};
    rows.set(key, {
      unique_key: String(key),
      style: String(it.style || "").toUpperCase(),
      color: it.color || it.catalogColor || "",
      catalog_color: it.catalogColor || "",
      size: it.size || "",
      size_index: Number(it.sizeIndex) || null,
      inventory_key: it.inventoryKey || null,
      title: it.productTitle || "",
      brand: it.brandName || "",
      status: it.productStatus || "",
      piece_price: num(pr.piecePrice) ?? num(it.piecePrice),
      case_price: num(pr.casePrice) ?? num(it.casePrice),
      sale_price: num(pr.salePrice) ?? num(it.pieceSalePrice),
      my_price: num(pr.myPrice),
      image_url: it.colorProductImage || it.productImage || null,
      swatch_url: it.colorSquareImage || null,
      front_model_url: it.frontModel || null,
      front_flat_url: it.frontFlat || null,
    });
  }
  return [...rows.values()];
}

// Your cost for one piece: your SanMar price if there is one, otherwise the 1-5 piece price.
const unitCost = r => r.my_price ?? r.piece_price ?? null;

// The style as the admin needs it: one entry per color, with sizes and the lowest cost.
function styleSummary(rows) {
  if (!rows.length) return null;
  const colors = new Map();
  for (const r of rows) {
    const c = colors.get(r.color) || { color: r.color, catalogColor: r.catalog_color, image: r.front_model_url || r.image_url || r.front_flat_url, swatch: r.swatch_url, sizes: [], cost: null, costMax: null };
    c.sizes.push({ size: r.size, index: r.size_index, cost: unitCost(r) });
    const u = unitCost(r);
    if (u != null) { c.cost = c.cost == null ? u : Math.min(c.cost, u); c.costMax = c.costMax == null ? u : Math.max(c.costMax, u); }
    colors.set(r.color, c);
  }
  for (const c of colors.values()) c.sizes.sort((a, b) => (a.index || 0) - (b.index || 0));
  return {
    style: rows[0].style, title: rows[0].title, brand: rows[0].brand, status: rows[0].status,
    colors: [...colors.values()].sort((a, b) => a.color.localeCompare(b.color)),
  };
}

module.exports = { HOSTS, productInfoRequest, pricingRequest, readReply, catalogRows, styleSummary, unitCost };
