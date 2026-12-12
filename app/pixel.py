"""First-party browser tracking snippet (/pixel.js) and Shopify Customer Events / Cart Attribute snippets."""

from __future__ import annotations


def render_pixel_js(endpoint_base: str = "") -> str:
    """Return lightweight, self-hosted first-party JS pixel served at GET /pixel.js."""
    base = endpoint_base.rstrip("/")
    return f"""/* Open Triple Whale — First-Party Attribution & CAPI Pixel (/pixel.js) */
(function (w, d) {{
  if (w.ftw && w.ftw.__loaded) return;
  var COLLECT_URL = "{base}/api/collect";
  var COOKIE_AID = "_ftw_aid";
  var COOKIE_SID = "_ftw_sid";

  function getCookie(name) {{
    var m = d.cookie.match(new RegExp("(?:^|; )" + name.replace(/[.$?*|{{}}()\\[\\]\\\\/+^]/g, "\\\\$&") + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : "";
  }}
  function setCookie(name, val, days) {{
    var exp = new Date(Date.now() + days * 864e5).toUTCString();
    d.cookie = name + "=" + encodeURIComponent(val) + "; expires=" + exp + "; path=/; SameSite=Lax";
  }}
  function randId(prefix) {{
    return prefix + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 10);
  }}
  function getParam(name) {{
    try {{ return new URLSearchParams(w.location.search).get(name) || ""; }} catch (e) {{ return ""; }}
  }}
  function hasConsent() {{
    try {{
      if (w.Shopify && w.Shopify.customerPrivacy && typeof w.Shopify.customerPrivacy.analyticsProcessingAllowed === "function") {{
        return !!w.Shopify.customerPrivacy.analyticsProcessingAllowed();
      }}
    }} catch (e) {{}}
    return true;
  }}

  var aid = getCookie(COOKIE_AID);
  if (!aid) {{ aid = randId("ftw"); setCookie(COOKIE_AID, aid, 365); }}
  var sid = getCookie(COOKIE_SID);
  if (!sid) {{ sid = randId("sess"); }}
  setCookie(COOKIE_SID, sid, 0.0208); // 30-min rolling session

  var fbclid = getParam("fbclid");
  var fbc = getCookie("_fbc") || (fbclid ? ("fb.1." + Math.floor(Date.now() / 1000) + "." + fbclid) : "");
  if (fbc && !getCookie("_fbc")) setCookie("_fbc", fbc, 90);
  var fbp = getCookie("_fbp") || ("fb.1." + Math.floor(Date.now() / 1000) + "." + Math.floor(1e9 + Math.random() * 9e9));
  if (!getCookie("_fbp")) setCookie("_fbp", fbp, 90);

  function track(eventName, props) {{
    if (!hasConsent()) return null;
    props = props || {{}};
    var eventId = props.event_id || randId("evt");
    var body = JSON.stringify({{
      event_id: eventId,
      event_name: eventName,
      anonymous_id: aid,
      session_id: sid,
      customer_id: props.customer_id || null,
      order_id: props.order_id || null,
      page_url: w.location.href,
      referrer: d.referrer || "",
      utm_source: getParam("utm_source") || props.utm_source || "",
      utm_medium: getParam("utm_medium") || props.utm_medium || "",
      utm_campaign: getParam("utm_campaign") || props.utm_campaign || "",
      utm_content: getParam("utm_content") || props.utm_content || "",
      fbclid: fbclid || null,
      ttclid: getParam("ttclid") || null,
      gclid: getParam("gclid") || null,
      fbp: fbp,
      fbc: fbc || null,
      revenue: props.revenue || 0,
      currency: props.currency || "USD",
      content_ids: props.content_ids || [],
      email: props.email || null,
      phone: props.phone || null,
      consent_granted: true
    }});
    try {{
      if (navigator.sendBeacon) {{
        navigator.sendBeacon(COLLECT_URL, new Blob([body], {{ type: "application/json" }}));
      }} else {{
        fetch(COLLECT_URL, {{ method: "POST", headers: {{ "Content-Type": "application/json" }}, body: body, keepalive: true }});
      }}
    }} catch (e) {{}}
    return eventId;
  }}

  w.ftw = {{ __loaded: true, aid: aid, sid: sid, fbp: fbp, fbc: fbc, track: track }};
  track("page_view");
}})(window, document);
"""


SHOPIFY_CUSTOMER_EVENTS_SNIPPET = """// Paste into Shopify Admin -> Settings -> Customer events -> Add custom pixel
const COLLECT_ENDPOINT = "https://YOUR_HOST/api/collect";

analytics.subscribe("page_viewed", (event) => {
  sendEvent("page_view", event);
});
analytics.subscribe("product_added_to_cart", (event) => {
  sendEvent("add_to_cart", event, {
    revenue: Number(event.data?.cartLine?.cost?.totalAmount?.amount || 0),
    content_ids: [event.data?.cartLine?.merchandise?.sku].filter(Boolean),
  });
});
analytics.subscribe("checkout_started", (event) => {
  sendEvent("checkout", event, {
    revenue: Number(event.data?.checkout?.totalPrice?.amount || 0),
  });
});
analytics.subscribe("checkout_completed", (event) => {
  const c = event.data?.checkout || {};
  sendEvent("purchase", event, {
    event_id: event.id, // Matches Shopify webhook for Meta CAPI deduplication
    order_id: c.order?.id,
    revenue: Number(c.subtotalPrice?.amount || c.totalPrice?.amount || 0),
    currency: c.currencyCode || "USD",
    content_ids: (c.lineItems || []).map((li) => li.variant?.sku).filter(Boolean),
  });
});

function sendEvent(name, event, extra = {}) {
  const url = new URL(event.context?.document?.location?.href || "https://store.example");
  fetch(COLLECT_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    keepalive: true,
    body: JSON.stringify({
      event_id: extra.event_id || event.id,
      event_name: name,
      anonymous_id: event.clientId,
      session_id: event.clientId + "_" + new Date().toISOString().slice(0, 13),
      page_url: url.href,
      referrer: event.context?.document?.referrer || "",
      utm_source: url.searchParams.get("utm_source") || "",
      utm_medium: url.searchParams.get("utm_medium") || "",
      utm_campaign: url.searchParams.get("utm_campaign") || "",
      fbclid: url.searchParams.get("fbclid"),
      ttclid: url.searchParams.get("ttclid"),
      gclid: url.searchParams.get("gclid"),
      ...extra,
    }),
  });
}
"""

SHOPIFY_CART_ATTRIBUTES_SNIPPET = """<!-- Add to theme.liquid before </body> to persist _fbc, _fbp, click IDs onto Shopify orders -->
<script src="https://YOUR_HOST/pixel.js" defer></script>
<script>
  window.addEventListener("load", function () {
    if (!window.ftw) return;
    const p = new URLSearchParams(window.location.search);
    fetch("/cart/update.js", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        attributes: {
          _ftw_aid: window.ftw.aid,
          _fbp: window.ftw.fbp,
          _fbc: window.ftw.fbc,
          ttclid: p.get("ttclid") || "",
          gclid: p.get("gclid") || "",
          utm_source: p.get("utm_source") || "",
          utm_medium: p.get("utm_medium") || "",
          utm_campaign: p.get("utm_campaign") || ""
        }
      })
    });
  });
</script>
"""
