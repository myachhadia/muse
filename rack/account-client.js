(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  root.MuseAccount = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  var STORAGE_KEY = "muse.account.session.v1";
  var CONFIRM_EMAIL = "Check your email to confirm, then sign in here";

  function cleanName(value) {
    if (typeof value !== "string") return "";
    var text = value.replace(/\s+/g, " ").trim();
    if (!text || text.length > 40) return "";
    if (/[<>]/.test(text) || /[\u0000-\u001F\u007F]/.test(text)) return "";
    return text;
  }

  function cleanFirstName(value) {
    return cleanName(value);
  }

  function cleanLastName(value) {
    return cleanName(value);
  }

  function cleanEmail(value) {
    if (typeof value !== "string") return "";
    var text = value.trim();
    if (!text || text.length > 320) return "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return "";
    return text;
  }

  function firstNameFromUser(user) {
    var meta = user && user.user_metadata;
    return cleanFirstName(meta && meta.first_name);
  }

  function lastNameFromUser(user) {
    var meta = user && user.user_metadata;
    return cleanLastName(meta && meta.last_name);
  }

  function avatarUrlFromUser(user) {
    var meta = user && user.user_metadata;
    var url = meta && (meta.avatar_url || meta.picture);
    if (typeof url !== "string") return "";
    url = url.trim();
    return /^https:\/\/\S+$/.test(url) ? url : "";
  }

  var AUTH_LINK_TYPES = { email: 1, signup: 1, magiclink: 1, recovery: 1, invite: 1, email_change: 1 };

  function authLinkType(value) {
    var text = String(value || "").toLowerCase();
    return AUTH_LINK_TYPES[text] ? text : "";
  }

  var PENDING_EMAIL_KEY = "muse.account.pending-email.v1";
  var PKCE_KEY = "muse.account.pkce.v1";

  function browserOrigin() {
    try {
      if (root.location && typeof root.location.origin === "string" && root.location.origin && root.location.origin !== "null") {
        return root.location.origin;
      }
    } catch (err) { /* no window */ }
    return "";
  }

  function cleanAuthHref(loc, flags) {
    var path = (loc && loc.pathname) || "/";
    var params = new URLSearchParams(String((loc && loc.search) || "").replace(/^\?/, ""));
    if (flags && flags.dropToken) {
      params.delete("token_hash");
      params.delete("type");
    }
    if (flags && flags.dropCode) params.delete("code");
    if (flags && flags.dropError) {
      params.delete("error");
      params.delete("error_code");
      params.delete("error_description");
    }
    var hash = flags && flags.dropHash ? "" : String((loc && loc.hash) || "");
    var search = params.toString();
    return path + (search ? "?" + search : "") + hash;
  }

  function parseAuthCallback(loc) {
    if (!loc) return null;
    var hashBody = String(loc.hash || "").replace(/^#/, "");
    var searchBody = String(loc.search || "").replace(/^\?/, "");
    var hashParams = new URLSearchParams(hashBody);
    var searchParams = new URLSearchParams(searchBody);
    var access = hashParams.get("access_token") || "";
    var tokenHash = searchParams.get("token_hash") || "";
    var searchType = authLinkType(searchParams.get("type"));
    var authCode = searchParams.get("code") || "";
    var hashError = hashParams.get("error_code") || hashParams.get("error") || "";
    var queryError = searchParams.get("error_code") || searchParams.get("error") || "";
    var dropToken = !!(tokenHash && searchType);
    if (!access && !dropToken && !authCode && !hashError && !queryError) return null;
    var href = cleanAuthHref(loc, {
      dropHash: !!access || (!!hashError && !access),
      dropToken: dropToken,
      dropCode: !!authCode,
      dropError: !!(hashError || queryError)
    });
    if (access) {
      return {
        kind: "hash",
        accessToken: access,
        refreshToken: hashParams.get("refresh_token") || "",
        expiresIn: hashParams.get("expires_in") || "",
        type: authLinkType(hashParams.get("type")),
        href: href
      };
    }
    if (dropToken) {
      return { kind: "token_hash", tokenHash: tokenHash, type: searchType, href: href };
    }
    if (authCode && !queryError) return { kind: "code", code: authCode, href: href };
    return { kind: "error", code: "link_expired", href: href };
  }

  function base64UrlEncode(bytes) {
    var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var out = "";
    for (var i = 0; i < bytes.length; i += 3) {
      var b = i + 1 < bytes.length ? bytes[i + 1] : 0;
      var c = i + 2 < bytes.length ? bytes[i + 2] : 0;
      var triple = (bytes[i] << 16) | (b << 8) | c;
      out += alphabet[(triple >> 18) & 63];
      out += alphabet[(triple >> 12) & 63];
      out += i + 1 < bytes.length ? alphabet[(triple >> 6) & 63] : "=";
      out += i + 2 < bytes.length ? alphabet[triple & 63] : "=";
    }
    return out.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function randomVerifier() {
    var bytes = new Uint8Array(32);
    if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(bytes);
    else {
      for (var i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    return base64UrlEncode(bytes);
  }

  function codeChallenge(verifier) {
    if (!root.crypto || !root.crypto.subtle || typeof TextEncoder === "undefined") return Promise.resolve("");
    return root.crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)).then(function (buf) {
      return base64UrlEncode(new Uint8Array(buf));
    }, function () { return ""; });
  }
  var REFRESH_SKEW_MS = 60000;
  var ITEM_SELECT = "id,source,external_id,url,title,price_amount,price_currency,image_url,brand_name,category,why_picked,recommendation_source,expires_at,created_at";
  var ITEM_SELECT_IMAGES = ITEM_SELECT.replace("image_url,", "image_url,image_urls,").replace("category,", "category,subcategory,");
  var ITEM_SELECT_AVAILABILITY = ITEM_SELECT_IMAGES + ",available_size,available_color,availability_confirmed_at";
  var ITEM_SELECT_AGENT = ITEM_SELECT_AVAILABILITY + ",agent_client_id,agent_name";
  var EVENT_SELECT = "id,item_id,action,reason,note,reason_chips,created_at";
  var EVENT_SELECT_READS = EVENT_SELECT.replace("created_at", "created_at,agent_read_at");

  function paymentProvider() {
    return null;
  }

  function affiliateFeed() {
    return null;
  }

  function httpUrl(value) {
    if (typeof value !== "string") return false;
    var text = value.trim();
    if (!text || text.length > 2000) return false;
    try {
      var url = new URL(text);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch (err) {
      return false;
    }
  }

  function formatAmount(value) {
    var text = String(value).trim();
    var match = /^(\d{1,8})(?:\.(\d{1,2})?)?$/.exec(text);
    if (!match) throw new Error("price");
    return match[1] + "." + (match[2] || "").padEnd(2, "0").slice(0, 2);
  }

  function normalizePrice(price) {
    if (price == null || price === "") return null;
    if (typeof price === "number") {
      if (!isFinite(price) || price < 0) throw new Error("price");
      return { amount: formatAmount(price.toFixed(2)), currency: "USD" };
    }
    if (typeof price === "string") {
      if (!price.trim()) return null;
      return { amount: formatAmount(price), currency: "USD" };
    }
    if (typeof price === "object") {
      var amount = price.amount == null ? "" : String(price.amount).trim();
      var currency = price.currency == null || price.currency === "" ? "USD" : String(price.currency).trim();
      if (!amount) return null;
      if (!/^[A-Z]{3}$/.test(currency)) throw new Error("price");
      return { amount: formatAmount(amount), currency: currency };
    }
    throw new Error("price");
  }

  function labelOrNull(value) {
    if (value == null) return null;
    var text = String(value).trim().replace(/\s+/g, " ");
    if (!text) return null;
    if (text.length > 80) throw new Error("label");
    return text;
  }

  function itemInput(input) {
    input = input || {};
    var url = typeof input.url === "string" ? input.url.trim() : "";
    var title = typeof input.title === "string" ? input.title.trim() : "";
    if (!httpUrl(url)) throw new Error("url");
    if (!title || title.length > 200) throw new Error("title");
    var image = input.image_url == null || input.image_url === "" ? null : String(input.image_url).trim();
    if (image && !httpUrl(image)) throw new Error("image_url");
    return {
      url: url,
      title: title,
      price: normalizePrice(input.price),
      image_url: image,
      brand_name: labelOrNull(input.brand_name),
      category: labelOrNull(input.category),
      subcategory: labelOrNull(input.subcategory)
    };
  }

  function itemRow(input) {
    return {
      source: "user",
      external_id: null,
      url: input.url,
      title: input.title,
      image_url: input.image_url,
      brand_name: input.brand_name,
      category: input.category,
      subcategory: input.subcategory,
      price_amount: input.price ? input.price.amount : null,
      price_currency: input.price ? input.price.currency : null
    };
  }

  function toItem(row) {
    var price = row.price_amount == null || row.price_currency == null
      ? null
      : { amount: formatAmount(row.price_amount), currency: row.price_currency };
    return {
      id: row.id,
      source: row.source === "affiliate" || row.source === "bot" ? row.source : "user",
      external_id: row.external_id || null,
      url: row.url,
      title: row.title,
      price: price,
      image_url: row.image_url || null,
      image_urls: httpsImageUrls(row.image_urls),
      brand_name: row.brand_name || null,
      category: row.category || null,
      subcategory: row.subcategory || null,
      why_picked: row.why_picked || null,
      recommendation_source: row.recommendation_source || null,
      expires_at: row.expires_at || null,
      created_at: row.created_at,
      available_size: plainText(row.available_size),
      available_color: plainText(row.available_color),
      availability_confirmed_at: plainText(row.availability_confirmed_at),
      agent_client_id: plainText(row.agent_client_id),
      agent_name: plainText(row.agent_name)
    };
  }

  function plainText(value) {
    if (typeof value !== "string") return null;
    var text = value.replace(/\s+/g, " ").trim();
    return text || null;
  }

  function missingColumn(error) {
    var payload = error && error.payload;
    var code = payload && typeof payload.code === "string" ? payload.code : "";
    return code === "PGRST204" || code === "42703";
  }

  function reasonChips(values) {
    if (!Array.isArray(values)) return [];
    var out = [];
    values.forEach(function (value) {
      if (typeof value !== "string") return;
      var text = value.trim();
      if (!text || text.length > 80 || out.length >= 12) return;
      out.push(text);
    });
    return out;
  }

  function activeRecommendations(items, now) {
    var time = typeof now === "number" ? now : Date.now();
    return (items || []).filter(function (item) {
      if (!item || item.source !== "bot" || !item.recommendation_source) return false;
      if (!item.expires_at) return true;
      var expires = Date.parse(item.expires_at);
      return isNaN(expires) || expires > time;
    });
  }

  function httpsImageUrls(values) {
    var urls = [];
    (Array.isArray(values) ? values : []).forEach(function (value) {
      if (typeof value !== "string" || urls.length >= 8) return;
      try {
        var parsed = new URL(value);
        if (parsed.protocol !== "https:" || parsed.username || parsed.password) return;
        var text = parsed.toString();
        if (text.length > 2000 || urls.indexOf(text) !== -1) return;
        urls.push(text);
      } catch (error) {}
    });
    return urls;
  }

  function recommendationShots(item) {
    var urls = [];
    function push(url) {
      if (!url || urls.indexOf(url) !== -1 || urls.length >= 8) return;
      urls.push(url);
    }
    httpsImageUrls(item.image_url ? [item.image_url] : []).forEach(push);
    httpsImageUrls(item.image_urls).forEach(push);
    return urls.map(function (url) {
      return { url: url, alt: item.title, rights: "Image URL from the recommendation." };
    });
  }

  function recommendationColor(item) {
    var color = item && item.color;
    if (!color || typeof color !== "object") return {};
    var name = plainText(color.official_name);
    var visual = plainText(color.visual_description);
    if (!name && !visual) return {};
    var out = {};
    if (name) out.official_name = name;
    if (visual) out.visual_description = visual;
    return out;
  }

  function recommendationPiece(item) {
    var price = item.price ? Number(item.price.amount) : null;
    var compareAt = item.price && item.price.compare_at != null ? Number(item.price.compare_at) : null;
    var shots = recommendationShots(item);
    var evidence = { provenance: item.recommendation_source || "Recommendation" };
    if (isFinite(compareAt) && compareAt > 0) evidence.compare_at_price = compareAt;
    var size = plainText(item.size);
    var piece = {
      id: item.id,
      name: item.title,
      brand: item.brand_name || "",
      source_name: item.brand_name || item.recommendation_source || "Muse",
      product_url: item.url,
      price: isFinite(price) ? price : null,
      currency: item.price ? item.price.currency : "USD",
      image: null,
      remote_image: shots[0] || null,
      remote_images: shots,
      relationship: "bot_recommendation",
      source: "bot",
      external_id: null,
      reference_only: false,
      reviews: { rating: null, count: null, note: "No rating on file." },
      category: item.category || "",
      subcategory: item.subcategory || "",
      color: recommendationColor(item),
      buyability_reason: "A recommendation. Stock, reviews, and ratings are unknown. Opening the link is not a purchase.",
      currently_buyable: false,
      buyable_for_user: false,
      size_availability: "unknown",
      attributes: [],
      occasions_tentative: [],
      evidence: evidence,
      user_feedback: "",
      why_muse_picked: item.why_picked || "",
      added_at: item.created_at || "",
      available_size: plainText(item.available_size),
      available_color: plainText(item.available_color),
      availability_confirmed_at: plainText(item.availability_confirmed_at),
      agent_client_id: plainText(item.agent_client_id),
      agent_name: plainText(item.agent_name)
    };
    if (size) piece.user_size = { value: size };
    return piece;
  }

  function clip(value) {
    var text = String(value || "").replace(/\s+/g, " ").trim();
    if (text.length > 180) return text.slice(0, 177) + "...";
    return text;
  }

  function authFailure(payload, status) {
    var code = "";
    var msg = "";
    if (payload && typeof payload === "object") {
      if (typeof payload.error_code === "string") code = payload.error_code;
      else if (typeof payload.error === "string") code = payload.error;
      if (typeof payload.msg === "string") msg = payload.msg;
      else if (typeof payload.error_description === "string") msg = payload.error_description;
      else if (typeof payload.message === "string") msg = payload.message;
    }
    var error = new Error(code || "auth");
    error.code = code;
    error.msg = clip(msg);
    error.status = status || 0;
    return error;
  }

  function authMessage(error) {
    var code = error && typeof error.code === "string" ? error.code : "";
    var msg = error && typeof error.msg === "string" ? error.msg : "";
    var status = error && error.status;
    if (code === "invalid_credentials") return "Wrong email or password.";
    if (code === "email_not_confirmed") return "Confirm your email first, then sign in.";
    if (code === "empty_email") return "Enter an email address.";
    if (code === "invalid_email" || code === "email_address_invalid") return "Enter a valid email address.";
    if (code === "otp_expired" || code === "otp_disabled") return "That code is wrong or expired.";
    if (code === "link_expired") return "That link expired, send a new one.";
    if (code === "access_denied") return "That link expired, send a new one.";
    if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || status === 429 || /email rate limit exceeded/i.test(msg)) return "Too many emails just now, try again in a few minutes.";
    if (code === "user_already_exists" || code === "email_exists") return "That email already has an account; sign in instead.";
    if (code === "weak_password") return msg || "That password is too weak.";
    if (code === "provider_disabled" || /provider is not enabled|unsupported provider/i.test(msg)) return "Google sign-in isn't turned on yet.";
    if (msg && /token has expired|invalid otp|\botp\b/i.test(msg)) return "That code is wrong or expired.";
    if (msg) return "Supabase refused that. " + msg;
    return "Supabase refused that.";
  }

  function hashUrl(url) {
    var n = 0;
    for (var i = 0; i < url.length; i += 1) n = (n * 33 + url.charCodeAt(i)) >>> 0;
    return n.toString(16);
  }

  function userPiece(input) {
    var fields = itemInput(input);
    var id = input && input.id ? String(input.id) : "user-" + hashUrl(fields.url);
    return {
      id: id,
      name: fields.title,
      brand: fields.brand_name || "",
      source_name: fields.brand_name || "",
      product_url: fields.url,
      price: fields.price ? Number(fields.price.amount) : null,
      currency: fields.price ? fields.price.currency : "USD",
      image: null,
      remote_image: fields.image_url ? { url: fields.image_url, alt: fields.title, rights: "Image URL you added." } : null,
      relationship: "user_added",
      source: "user",
      external_id: null,
      reference_only: false,
      reviews: { rating: null, count: null, note: "No rating on file." },
      category: fields.category || "",
      subcategory: fields.subcategory || "",
      color: {},
      buyability_reason: "You added this piece. Stock, reviews, and ratings are unknown.",
      currently_buyable: false,
      buyable_for_user: false,
      size_availability: "unknown",
      attributes: [],
      occasions_tentative: [],
      evidence: { provenance: "Added by you. Not an affiliate feed." },
      user_feedback: "",
      why_muse_picked: ""
    };
  }

  function dismissalReason(reasons, note) {
    var parts = [];
    (reasons || []).forEach(function (reason) {
      if (typeof reason === "string" && reason.trim()) parts.push(reason.trim());
    });
    if (typeof note === "string" && note.trim()) parts.push(note.trim());
    var text = parts.join(". ");
    if (!text) text = "No reason given";
    return text.slice(0, 500);
  }

  function parseCatalogDocument(text) {
    var raw = String(text || "").trim();
    if (!raw || raw.indexOf("var ") === 0) throw new Error("catalog must be JSON");
    var data = JSON.parse(raw);
    if (!data || !Array.isArray(data.products)) throw new Error("catalog");
    return data;
  }

  function resolveBase(config) {
    if (config && config.mode === "fixture" && typeof location !== "undefined" && location && location.origin && location.origin !== "null") {
      return location.origin;
    }
    return String((config && config.supabaseUrl) || "").replace(/\/$/, "");
  }

  function create(config, deps) {
    config = config || {};
    deps = deps || {};
    var fetchImpl = deps.fetch || root.fetch.bind(root);
    var storage = deps.storage || root.sessionStorage;
    var base = resolveBase(config);
    var anonKey = config.anonKey || "";
    var session = null;
    var refreshing = null;
    var epoch = 0;

    function wipeMuseKeys(store) {
      if (!store || typeof store.removeItem !== "function") return;
      var keys = [];
      if (typeof store.key === "function" && typeof store.length === "number") {
        for (var i = 0; i < store.length; i += 1) {
          var key = store.key(i);
          if (key) keys.push(key);
        }
      } else if (typeof store.dump === "function") {
        keys = Object.keys(store.dump());
      }
      keys.forEach(function (key) {
        if (String(key).toLowerCase().indexOf("muse") === 0) store.removeItem(key);
      });
    }

    function clearStoredState() {
      wipeMuseKeys(storage);
      wipeMuseKeys(deps.localStorage);
      try { wipeMuseKeys(root.localStorage); } catch (err) { /* private mode */ }
      try {
        if (root.sessionStorage && root.sessionStorage !== storage) wipeMuseKeys(root.sessionStorage);
      } catch (err) { /* private mode */ }
    }

    function origin() {
      return new URL(base + "/");
    }

    function remember(next) {
      session = next;
      if (!storage) return;
      if (!next) storage.removeItem(STORAGE_KEY);
      else storage.setItem(STORAGE_KEY, JSON.stringify(next));
    }

    function readPayload(response) {
      var read = typeof response.text === "function"
        ? response.text()
        : response.json().then(function (payload) { return JSON.stringify(payload); });
      return read.then(function (text) {
        if (!text) return null;
        try { return JSON.parse(text); } catch (err) { return null; }
      }, function () {
        return null;
      });
    }

    function doRefresh() {
      if (!session || !session.refreshToken) return Promise.reject(new Error("signed_out"));
      var token = session.refreshToken;
      var userId = session.userId;
      var email = session.email;
      var knownName = session.firstName || "";
      var knownLast = session.lastName || "";
      var knownAvatar = session.avatarUrl || "";
      var started = epoch;
      return fetchImpl(new URL("/auth/v1/token?grant_type=refresh_token", origin()), {
        method: "POST",
        headers: { apikey: anonKey, accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ refresh_token: token })
      }).then(function (response) {
        return readPayload(response).then(function (payload) {
          if (!response.ok || !payload || !payload.access_token || !payload.refresh_token) throw authFailure(payload, response.status);
          if (payload.user && payload.user.id && payload.user.id !== userId) throw authFailure(payload, response.status);
          if (started !== epoch) return;
          remember({
            accessToken: payload.access_token,
            refreshToken: payload.refresh_token,
            expiresAt: Date.now() + (Number(payload.expires_in) || 3600) * 1000,
            userId: userId,
            email: (payload.user && payload.user.email) || email,
            firstName: firstNameFromUser(payload.user) || knownName,
            lastName: lastNameFromUser(payload.user) || knownLast,
            avatarUrl: avatarUrlFromUser(payload.user) || knownAvatar
          });
        });
      });
    }

    function ensureSession() {
      if (!session || !session.accessToken) return Promise.reject(new Error("signed_out"));
      if (session.expiresAt && session.expiresAt - Date.now() > REFRESH_SKEW_MS) return Promise.resolve();
      if (!session.refreshToken) {
        remember(null);
        return Promise.reject(new Error("signed_out"));
      }
      if (!refreshing) {
        var started = epoch;
        refreshing = doRefresh().then(function () {
          refreshing = null;
        }, function (err) {
          refreshing = null;
          if (started === epoch) remember(null);
          throw err;
        });
      }
      return refreshing;
    }

    function rest(path, init) {
      init = init || {};
      return ensureSession().then(function () {
      if (!session || !session.accessToken) return Promise.reject(new Error("signed_out"));
      var headers = {
        apikey: anonKey,
        authorization: "Bearer " + session.accessToken,
        accept: "application/json"
      };
      if (init.body !== undefined) headers["content-type"] = "application/json";
      if (init.prefer) headers.prefer = init.prefer;
      return fetchImpl(new URL("/rest/v1/" + path, origin()), {
        method: init.method || (init.body === undefined ? "GET" : "POST"),
        headers: headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body)
      }).then(function (response) {
        return response.text().then(function (text) {
          var payload = null;
          if (text) {
            try { payload = JSON.parse(text); } catch (err) { payload = null; }
          }
          if (!response.ok) {
            var error = new Error("query");
            error.status = response.status;
            error.payload = payload;
            throw error;
          }
          if (init.withRange) {
            return {
              rows: payload || [],
              range: response.headers && response.headers.get ? response.headers.get("content-range") : null
            };
          }
          return payload;
        });
      });
      });
    }

    function one(rows) {
      if (!rows || !rows[0]) throw new Error("empty");
      return rows[0];
    }

    function workerBase() {
      var value = config && config.workerOrigin;
      if (typeof value === "string" && /^https:\/\//.test(value)) return value.replace(/\/$/, "");
      return "https://muse-mcp.mya-chhadia.workers.dev";
    }

    function publicWebhook(payload) {
      return {
        connected: !!(payload && payload.connected),
        webhook_url: payload && typeof payload.webhook_url === "string" ? payload.webhook_url : ""
      };
    }

    function normalizeScan(row) {
      if (!row || typeof row.requested_at !== "string" || !row.requested_at) return null;
      var price = row.max_price == null || row.max_price === "" ? null : Number(row.max_price);
      return {
        requested_at: row.requested_at,
        count: Number(row.count) || 5,
        category: typeof row.category === "string" ? row.category : "",
        max_price: isFinite(price) ? price : null,
        stores: Array.isArray(row.stores) ? row.stores.filter(function (store) { return typeof store === "string"; }) : [],
        note: typeof row.note === "string" ? row.note : "",
        fulfilled_at: row.fulfilled_at || null
      };
    }

    function workerJson(path, init) {
      init = init || {};
      return ensureSession().then(function () {
        if (!session || !session.accessToken) return Promise.reject(new Error("signed_out"));
        return fetchImpl(workerBase() + path, {
          method: init.method || "GET",
          headers: {
            authorization: "Bearer " + session.accessToken,
            accept: "application/json",
            "content-type": "application/json"
          },
          body: init.body === undefined ? undefined : JSON.stringify(init.body)
        }).then(function (response) {
          return readPayload(response).then(function (payload) {
            if (!response.ok) {
              var error = new Error("scan");
              error.status = response.status;
              error.payload = payload;
              throw error;
            }
            return payload || {};
          });
        });
      });
    }

    var PAGE = 60;
    var EVENT_PAGE = 100;

    function bounded(path, limit, offset) {
      var sep = path.indexOf("?") === -1 ? "?" : "&";
      return rest(path + sep + "limit=" + limit + "&offset=" + (offset || 0), { prefer: "count=exact", withRange: true }).then(function (result) {
        var rows = result && result.rows ? result.rows : [];
        var totalMatch = /\/(\d+)$/.exec((result && result.range) || "");
        return { rows: rows, total: totalMatch ? Number(totalMatch[1]) : rows.length };
      });
    }

    function itemPage(offset) {
      function page(select) {
        return bounded("items?select=" + select + "&order=created_at.desc", PAGE, offset);
      }
      return page(ITEM_SELECT_AGENT).catch(function (error) {
        if (!missingColumn(error)) throw error;
        return page(ITEM_SELECT_AVAILABILITY);
      }).catch(function (error) {
        if (!missingColumn(error)) throw error;
        return page(ITEM_SELECT_IMAGES);
      }).catch(function (error) {
        if (!missingColumn(error)) throw error;
        return page(ITEM_SELECT);
      });
    }

    function itemsByIds(ids) {
      if (!ids.length) return Promise.resolve([]);
      function load(select) {
        return rest("items?select=" + select + "&id=in.(" + ids.join(",") + ")").then(function (rows) {
          return rows || [];
        });
      }
      return load(ITEM_SELECT_AGENT).catch(function (error) {
        if (!missingColumn(error)) return [];
        return load(ITEM_SELECT_AVAILABILITY);
      }).catch(function (error) {
        if (!missingColumn(error)) return [];
        return load(ITEM_SELECT_IMAGES);
      }).catch(function (error) {
        if (!missingColumn(error)) return [];
        return load(ITEM_SELECT).catch(function () { return []; });
      });
    }

    function listAll(path) {
      var pageSize = 1000;
      var offset = 0;
      var all = [];
      function step() {
        var sep = path.indexOf("?") === -1 ? "?" : "&";
        return rest(path + sep + "limit=" + pageSize + "&offset=" + offset, { prefer: "count=exact", withRange: true }).then(function (result) {
          var rows = result && result.rows ? result.rows : [];
          all = all.concat(rows);
          var range = result && result.range ? result.range : "";
          var end = /^(\d+)-(\d+)/.exec(range);
          var total = /\/(\d+)$/.exec(range);
          var more = total && end ? Number(end[2]) + 1 < Number(total[1]) : rows.length >= pageSize;
          if (!more || !rows.length || offset > 20000) return all;
          offset += rows.length;
          return step();
        });
      }
      return step();
    }

    function findByUrl(url) {
      return rest("items?select=" + ITEM_SELECT + "&url=eq." + encodeURIComponent(url)).then(function (rows) {
        return rows && rows[0] ? toItem(rows[0]) : null;
      });
    }

    function insertItem(input) {
      return rest("items", { body: itemRow(input), prefer: "return=representation" }).then(function (rows) {
        return toItem(one(rows));
      });
    }

    function updateItem(id, input) {
      var patch = {
        title: input.title,
        image_url: input.image_url,
        brand_name: input.brand_name,
        category: input.category,
        subcategory: input.subcategory,
        price_amount: input.price ? input.price.amount : null,
        price_currency: input.price ? input.price.currency : null
      };
      return rest("items?id=eq." + encodeURIComponent(id), {
        method: "PATCH",
        body: patch,
        prefer: "return=representation"
      }).then(function (rows) {
        return toItem(one(rows));
      });
    }

    function postEvent(itemId, action, reason, note, reasons) {
      return rest("feedback_events", {
        body: {
          item_id: itemId,
          action: action,
          reason: reason || "",
          note: note || "",
          reason_chips: reasonChips(reasons)
        },
        prefer: "return=minimal"
      });
    }

    function emailRedirect() {
      var loc = root.location;
      if (!loc || (loc.protocol !== "http:" && loc.protocol !== "https:")) return "";
      if (!loc.origin || loc.origin === "null") return "";
      return loc.origin + "/";
    }

    function postEmailOtp(email, extra) {
      var raw = email == null ? "" : String(email);
      if (!raw.trim()) return Promise.reject(authFailure({ error_code: "empty_email" }, 0));
      var address = cleanEmail(raw);
      if (!address) return Promise.reject(authFailure({ error_code: "invalid_email" }, 0));
      var url = new URL("/auth/v1/otp", origin());
      var redirect = emailRedirect();
      if (redirect) url.searchParams.set("redirect_to", redirect);
      var body = { email: address, create_user: true };
      if (extra) Object.keys(extra).forEach(function (key) { body[key] = extra[key]; });
      return fetchImpl(url, {
        method: "POST",
        headers: { apikey: anonKey, accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify(body)
      }).then(function (response) {
        return readPayload(response).then(function (payload) {
          if (!response.ok) throw authFailure(payload, response.status);
          return { email: address };
        });
      });
    }

    function sessionFromPayload(payload, fallbackEmail) {
      var user = payload && payload.user && payload.user.id ? payload.user : null;
      if (!payload || !payload.access_token || !user) return null;
      return {
        accessToken: payload.access_token,
        refreshToken: payload.refresh_token || "",
        expiresAt: Date.now() + (Number(payload.expires_in) || 3600) * 1000,
        userId: user.id,
        email: user.email || fallbackEmail || "",
        firstName: firstNameFromUser(user),
        lastName: lastNameFromUser(user),
        avatarUrl: avatarUrlFromUser(user)
      };
    }

    function publicSession(next) {
      return { userId: next.userId, email: next.email, expiresAt: next.expiresAt };
    }

    function storeSession(next) {
      remember(next);
      return publicSession(next);
    }

    function putUser(data) {
      return ensureSession().then(function () {
        if (!session || !session.accessToken) return Promise.reject(new Error("signed_out"));
        return fetchImpl(new URL("/auth/v1/user", origin()), {
          method: "PUT",
          headers: {
            apikey: anonKey,
            authorization: "Bearer " + session.accessToken,
            accept: "application/json",
            "content-type": "application/json"
          },
          body: JSON.stringify({ data: data })
        }).then(function (response) {
          return readPayload(response).then(function (payload) {
            if (!response.ok) throw authFailure(payload, response.status);
            return payload;
          });
        });
      });
    }

    function resolveItem(input) {
      if (input.item_id) return Promise.resolve({ id: input.item_id });
      var fields = itemInput({ url: input.url, title: input.title || "Saved piece", price: null, image_url: null, brand_name: null });
      return findByUrl(fields.url).then(function (existing) {
        if (existing) return existing;
        if (!input.title) throw new Error("title");
        return insertItem(itemInput(input));
      });
    }

    return {
      mode: config.mode || "supabase",
      payments: "not_configured",
      affiliateFeed: "not_configured",
      signIn: function (email, password) {
        var address = String(email || "").trim();
        var secret = password == null ? "" : String(password);
        if (!address || !secret) return Promise.reject(authFailure(null, 0));
        return fetchImpl(new URL("/auth/v1/token?grant_type=password", origin()), {
          method: "POST",
          headers: { apikey: anonKey, accept: "application/json", "content-type": "application/json" },
          body: JSON.stringify({ email: address, password: secret })
        }).then(function (response) {
          return readPayload(response).then(function (payload) {
            var next = sessionFromPayload(payload, address);
            if (!response.ok || !next) {
              remember(null);
              throw authFailure(payload, response.status);
            }
            return storeSession(next);
          });
        });
      },
      requestEmailCode: function (email) {
        return postEmailOtp(email, null);
      },
      requestEmailLink: function (email) {
        var raw = email == null ? "" : String(email);
        if (!raw.trim()) return Promise.reject(authFailure({ error_code: "empty_email" }, 0));
        var address = cleanEmail(raw);
        if (!address) return Promise.reject(authFailure({ error_code: "invalid_email" }, 0));
        var verifier = randomVerifier();
        if (storage && storage.setItem) {
          storage.setItem(PKCE_KEY, verifier);
          storage.setItem(PENDING_EMAIL_KEY, address);
        }
        return codeChallenge(verifier).then(function (challenge) {
          var extra = challenge ? { code_challenge: challenge, code_challenge_method: "s256" } : null;
          return postEmailOtp(address, extra);
        });
      },
      verifyEmailCode: function (email, token) {
        var address = cleanEmail(email == null ? "" : String(email));
        var code = String(token == null ? "" : token).replace(/\D/g, "");
        if (!address) return Promise.reject(authFailure({ error_code: "invalid_email" }, 0));
        if (!/^\d{6}$/.test(code)) return Promise.reject(authFailure({ error_code: "otp_expired" }, 0));
        return fetchImpl(new URL("/auth/v1/verify", origin()), {
          method: "POST",
          headers: { apikey: anonKey, accept: "application/json", "content-type": "application/json" },
          body: JSON.stringify({ email: address, token: code, type: "email" })
        }).then(function (response) {
          return readPayload(response).then(function (payload) {
            var next = sessionFromPayload(payload, address);
            if (!response.ok || !next) {
              remember(null);
              throw authFailure(payload, response.status);
            }
            return storeSession(next);
          });
        });
      },
      consumeAuthCallback: function (pending) {
        if (!pending) return Promise.resolve(null);
        if (pending.kind === "error") return Promise.reject(authFailure({ error_code: "link_expired" }, 400));
        if (pending.kind === "code") {
          var verifier = storage && storage.getItem ? storage.getItem(PKCE_KEY) : "";
          if (!verifier) return Promise.reject(authFailure({ error_code: "link_expired" }, 400));
          return fetchImpl(new URL("/auth/v1/token?grant_type=pkce", origin()), {
            method: "POST",
            headers: { apikey: anonKey, accept: "application/json", "content-type": "application/json" },
            body: JSON.stringify({ auth_code: pending.code, code_verifier: verifier })
          }).then(function (response) {
            return readPayload(response).then(function (payload) {
              if (storage && storage.removeItem) storage.removeItem(PKCE_KEY);
              var next = sessionFromPayload(payload, "");
              if (!response.ok || !next) {
                remember(null);
                throw authFailure(payload, response.status);
              }
              return storeSession(next);
            });
          });
        }
        if (pending.kind === "token_hash") {
          return fetchImpl(new URL("/auth/v1/verify", origin()), {
            method: "POST",
            headers: { apikey: anonKey, accept: "application/json", "content-type": "application/json" },
            body: JSON.stringify({ type: pending.type || "email", token_hash: pending.tokenHash })
          }).then(function (response) {
            return readPayload(response).then(function (payload) {
              var next = sessionFromPayload(payload, "");
              if (!response.ok || !next) {
                remember(null);
                throw authFailure(payload, response.status);
              }
              return storeSession(next);
            });
          });
        }
        if (pending.kind !== "hash" || !pending.accessToken) return Promise.resolve(null);
        return fetchImpl(new URL("/auth/v1/user", origin()), {
          method: "GET",
          headers: {
            apikey: anonKey,
            authorization: "Bearer " + pending.accessToken,
            accept: "application/json"
          }
        }).then(function (response) {
          return readPayload(response).then(function (payload) {
            var user = payload && payload.id ? payload : (payload && payload.user);
            if (!response.ok || !user || !user.id) {
              remember(null);
              throw authFailure(payload, response.status);
            }
            return storeSession({
              accessToken: pending.accessToken,
              refreshToken: pending.refreshToken || "",
              expiresAt: Date.now() + (Number(pending.expiresIn) || 3600) * 1000,
              userId: user.id,
              email: user.email || "",
              firstName: firstNameFromUser(user),
              lastName: lastNameFromUser(user),
              avatarUrl: avatarUrlFromUser(user)
            });
          });
        });
      },
      signUp: function (email, password, firstName) {
        var address = String(email || "").trim();
        var secret = password == null ? "" : String(password);
        var name = cleanFirstName(firstName);
        if (!address || !secret) return Promise.reject(new Error("sign_up"));
        if (!name) return Promise.reject(new Error("first_name"));
        var url = new URL("/auth/v1/signup", origin());
        var redirect = emailRedirect();
        if (redirect) url.searchParams.set("redirect_to", redirect);
        return fetchImpl(url, {
          method: "POST",
          headers: { apikey: anonKey, accept: "application/json", "content-type": "application/json" },
          body: JSON.stringify({ email: address, password: secret, data: { first_name: name } })
        }).then(function (response) {
          return readPayload(response).then(function (payload) {
            if (!response.ok || !payload || typeof payload !== "object") throw authFailure(payload, response.status);
            var user = payload.user && payload.user.id ? payload.user : null;
            if (payload.access_token && user) {
              var next = sessionFromPayload(payload, address) || {
                accessToken: payload.access_token,
                refreshToken: payload.refresh_token || "",
                expiresAt: Date.now() + (Number(payload.expires_in) || 3600) * 1000,
                userId: user.id,
                email: user.email || address,
                firstName: firstNameFromUser(user) || name,
                lastName: lastNameFromUser(user)
              };
              if (!next.firstName) next.firstName = name;
              remember(next);
              return { confirmationRequired: false, userId: next.userId, email: next.email, expiresAt: next.expiresAt };
            }
            remember(null);
            return { confirmationRequired: true, message: CONFIRM_EMAIL };
          });
        });
      },
      signInWithOAuth: function (credentials) {
        var provider = credentials && credentials.provider;
        var redirectTo = credentials && credentials.options && credentials.options.redirectTo;
        if (!redirectTo) redirectTo = browserOrigin();
        if (provider !== "google" || !redirectTo) {
          return Promise.resolve({
            data: { provider: provider || "", url: null },
            error: { message: "provider is not enabled", code: "provider_disabled", status: 400 }
          });
        }
        var url = new URL("/auth/v1/authorize", origin());
        url.searchParams.set("provider", "google");
        url.searchParams.set("redirect_to", redirectTo);
        return fetchImpl(url, {
          method: "GET",
          redirect: "manual",
          headers: { apikey: anonKey, accept: "application/json" }
        }).then(function (response) {
          return readPayload(response).then(function (payload) {
            var location = "";
            if (response.headers && response.headers.get) location = response.headers.get("location") || "";
            var redirected = response.status === 302 || response.status === 303 || response.type === "opaqueredirect";
            if (redirected && (location || response.type === "opaqueredirect")) {
              return { data: { provider: "google", url: location || url.toString() }, error: null };
            }
            var message = payload && (payload.msg || payload.error_description || payload.message || payload.error) || "";
            return {
              data: { provider: "google", url: null },
              error: { message: String(message || "provider is not enabled"), code: "provider_disabled", status: response.status || 400 }
            };
          });
        }, function () {
          return {
            data: { provider: "google", url: null },
            error: { message: "provider is not enabled", code: "provider_disabled", status: 400 }
          };
        });
      },
      signInWithGoogle: function () {
        var redirectTo = browserOrigin();
        return this.signInWithOAuth({ provider: "google", options: { redirectTo: redirectTo } }).then(function (result) {
          if (!result || result.error) {
            var error = result && result.error;
            throw authFailure({
              error_code: "provider_disabled",
              msg: error && error.message
            }, (error && error.status) || 400);
          }
          var next = result.data && result.data.url;
          if (next && deps.assign) deps.assign(next);
          else if (next && root.location && root.location.assign) root.location.assign(next);
          return result.data;
        });
      },
      signOut: function () {
        var token = session && session.accessToken;
        epoch += 1;
        session = null;
        refreshing = null;
        clearStoredState();
        if (!token) return Promise.resolve();
        return fetchImpl(new URL("/auth/v1/logout", origin()), {
          method: "POST",
          headers: {
            apikey: anonKey,
            authorization: "Bearer " + token,
            accept: "application/json",
            "content-type": "application/json"
          },
          body: "{}"
        }).then(function () { return null; }, function () { return null; });
      },
      session: function () {
        if (!session) return null;
        return {
          userId: session.userId,
          email: session.email,
          expiresAt: session.expiresAt,
          firstName: cleanFirstName(session.firstName),
          lastName: cleanLastName(session.lastName),
          avatarUrl: /^https:\/\/\S+$/.test(session.avatarUrl || "") ? session.avatarUrl : ""
        };
      },
      updateFirstName: function (firstName) {
        var name = cleanFirstName(firstName);
        if (!name) return Promise.reject(new Error("first_name"));
        return putUser({ first_name: name }).then(function (payload) {
          var saved = firstNameFromUser(payload && payload.user ? payload.user : payload) || name;
          remember({
            accessToken: session.accessToken,
            refreshToken: session.refreshToken,
            expiresAt: session.expiresAt,
            userId: session.userId,
            email: session.email,
            firstName: saved,
            lastName: cleanLastName(session.lastName)
          });
          return { firstName: saved };
        });
      },
      updateAccountName: function (firstName, lastName) {
        var name = cleanFirstName(firstName);
        if (!name) return Promise.reject(new Error("first_name"));
        var rawLast = lastName == null ? "" : String(lastName);
        var last = cleanLastName(rawLast);
        if (rawLast.trim() && !last) return Promise.reject(new Error("last_name"));
        var data = { first_name: name };
        if (last) data.last_name = last;
        return putUser(data).then(function (payload) {
          var user = payload && payload.user ? payload.user : payload;
          var saved = firstNameFromUser(user) || name;
          var savedLast = lastNameFromUser(user) || last;
          remember({
            accessToken: session.accessToken,
            refreshToken: session.refreshToken,
            expiresAt: session.expiresAt,
            userId: session.userId,
            email: session.email,
            firstName: saved,
            lastName: savedLast
          });
          return { firstName: saved, lastName: savedLast };
        });
      },
      updateFeedbackReason: function (id, reason) {
        var text = String(reason || "").replace(/\s+/g, " ").trim();
        if (!id || text.length > 500 || /[<>]/.test(text)) return Promise.reject(new Error("reason"));
        return ensureSession().then(function () {
          return rest("feedback_events?id=eq." + encodeURIComponent(id), {
            method: "PATCH",
            body: { reason: text, note: text, reason_chips: [], agent_read_at: null },
            prefer: "return=minimal"
          });
        });
      },
      addLabels: function (table, names) {
        var rows = (names || []).map(function (name) { return { name: String(name || "").trim() }; }).filter(function (row) { return row.name && row.name.length <= 80; });
        if (!rows.length || (table !== "brands" && table !== "styles")) return Promise.resolve([]);
        return rest(table, { body: rows, prefer: "return=representation" });
      },
      saveOwnWords: function (words) {
        var text = String(words || "").replace(/\s+/g, " ").trim();
        if (text.length > 280 || /[<>]/.test(text)) return Promise.reject(new Error("words"));
        return ensureSession().then(function () {
          return rest("profiles?on_conflict=user_id", {
            body: { own_words: text || null },
            prefer: "resolution=merge-duplicates,return=minimal"
          });
        });
      },
      restore: function () {
        if (!storage) return null;
        var raw = storage.getItem(STORAGE_KEY);
        if (!raw) return null;
        try {
          var stored = JSON.parse(raw);
          if (!stored || !stored.accessToken || !stored.userId) {
            storage.removeItem(STORAGE_KEY);
            session = null;
            return null;
          }
          if (Object.prototype.hasOwnProperty.call(stored, "password")) {
            storage.removeItem(STORAGE_KEY);
            session = null;
            return null;
          }
          var fresh = stored.expiresAt && stored.expiresAt - Date.now() > REFRESH_SKEW_MS;
          if (!fresh && !stored.refreshToken) {
            storage.removeItem(STORAGE_KEY);
            session = null;
            return null;
          }
          session = stored;
          return { userId: stored.userId, email: stored.email, expiresAt: stored.expiresAt };
        } catch (err) {
          storage.removeItem(STORAGE_KEY);
          session = null;
          return null;
        }
      },
      addItem: function (input) {
        var fields = itemInput(input);
        return findByUrl(fields.url).then(function (existing) {
          if (existing) return updateItem(existing.id, fields);
          return insertItem(fields);
        });
      },
      saveItem: function (input) {
        var fields = itemInput(input);
        return findByUrl(fields.url).then(function (existing) {
          var write = existing ? updateItem(existing.id, fields) : insertItem(fields);
          return write.then(function (item) {
            return rest("saves", { body: { item_id: item.id }, prefer: "return=minimal" }).then(function () {
              return item;
            }, function (error) {
              if (error.status === 409) return item;
              throw error;
            }).then(function (savedItem) {
              return postEvent(savedItem.id, "save", "", "", []).then(function () {
                return { item: savedItem, saved: true };
              });
            });
          });
        });
      },
      attachSaveReason: function (input) {
        input = input || {};
        var itemId = input.item_id;
        if (!itemId) return Promise.reject(new Error("item"));
        var note = String(input.note || "").trim();
        var reasons = reasonChips(input.reasons);
        var reason = [reasons.join(", "), note].filter(Boolean).join(". ");
        if (reason.length > 500) reason = reason.slice(0, 500);
        return rest("feedback_events?select=id&item_id=eq." + encodeURIComponent(itemId) + "&action=eq.save&order=created_at.desc&limit=1").then(function (rows) {
          var body = { reason: reason, note: note, reason_chips: reasons };
          if (rows && rows[0]) {
            return rest("feedback_events?id=eq." + encodeURIComponent(rows[0].id), {
              method: "PATCH",
              body: body,
              prefer: "return=minimal"
            });
          }
          return postEvent(itemId, "save", reason, note, reasons);
        });
      },
      unsaveItem: function (input) {
        var itemId = input && input.item_id;
        if (!itemId) return Promise.reject(new Error("item"));
        return rest("saves?item_id=eq." + encodeURIComponent(itemId), { method: "DELETE", prefer: "return=minimal" }).then(function () {
          return postEvent(itemId, "unsave", "", "", []);
        });
      },
      dismissItem: function (input) {
        var reason = String((input && input.reason) || "").trim();
        if (!reason || reason.length > 500) return Promise.reject(new Error("reason"));
        var note = String((input && input.note) || "").trim();
        var reasons = reasonChips(input && input.reasons);
        return resolveItem(input || {}).then(function (item) {
          return rest("dismissals?select=id,item_id,reason,created_at&item_id=eq." + encodeURIComponent(item.id)).then(function (existing) {
            var write = existing && existing[0]
              ? rest("dismissals?id=eq." + encodeURIComponent(existing[0].id), {
                method: "PATCH",
                body: { reason: reason },
                prefer: "return=representation"
              })
              : rest("dismissals", {
                body: { item_id: item.id, reason: reason },
                prefer: "return=representation"
              });
            return write.then(function (rows) {
              var row = one(rows);
              return postEvent(row.item_id, "dismiss", row.reason, note, reasons).then(function () {
                return { item_id: row.item_id, reason: row.reason, dismissed: true };
              });
            });
          });
        });
      },
      deleteFeedback: function (id) {
        if (!id) return Promise.resolve({ deleted: false });
        return rest("feedback_events?id=eq." + encodeURIComponent(id), {
          method: "DELETE",
          prefer: "return=minimal"
        }).then(function () {
          return { deleted: true };
        }, function (error) {
          if (error.status === 404) return { deleted: false };
          throw error;
        });
      },
      restoreItem: function (itemId) {
        if (!itemId) return Promise.reject(new Error("item"));
        return rest("dismissals?item_id=eq." + encodeURIComponent(itemId), { method: "DELETE", prefer: "return=minimal" });
      },
      recordPurchase: function (input) {
        input = input || {};
        var note = String(input.note || "").trim();
        if (note.length > 1000) return Promise.reject(new Error("note"));
        return resolveItem(input).then(function (item) {
          return rest("purchase_records", {
            body: { item_id: item.id, note: note, kind: "approval" },
            prefer: "return=representation"
          }).then(function (rows) {
            var row = one(rows);
            return postEvent(row.item_id, "purchase", "", row.note || "", []).then(function () {
              return {
                id: row.id,
                item_id: row.item_id,
                note: row.note || "",
                recorded_at: row.recorded_at,
                kind: "approval",
                order_placed: false,
                payment_captured: false
              };
            });
          });
        });
      },
      recordFeedback: function (input) {
        input = input || {};
        var action = input.action;
        if (["save", "unsave", "dismiss", "purchase", "closet_add", "like", "rating"].indexOf(action) === -1) {
          return Promise.reject(new Error("action"));
        }
        var note = String(input.note || "").trim();
        var reason = String(input.reason || "").trim();
        return resolveItem(input).then(function (item) {
          return postEvent(item.id, action, reason, note, input.reasons).then(function () {
            return { item_id: item.id, action: action };
          });
        });
      },
      addClosetItem: function (input) {
        input = input || {};
        var title = String(input.title || "").trim();
        if (!title || title.length > 200) return Promise.reject(new Error("title"));
        var url = input.url == null || input.url === "" ? null : String(input.url).trim();
        if (url && !httpUrl(url)) return Promise.reject(new Error("url"));
        var note = String(input.note || "").trim();
        if (note.length > 1000) return Promise.reject(new Error("note"));
        return rest("closet_items", {
          body: {
            title: title,
            url: url,
            note: note,
            item_id: input.item_id || null,
            purchase_record_id: input.purchase_record_id || null
          },
          prefer: "return=representation"
        }).then(function (rows) {
          var closet = one(rows);
          var follow = closet.item_id
            ? postEvent(closet.item_id, "closet_add", "", closet.note || "", [])
            : Promise.resolve();
          return follow.then(function () { return closet; });
        });
      },
      removeClosetItem: function (id) {
        if (!id) return Promise.reject(new Error("closet"));
        return rest("closet_items?id=eq." + encodeURIComponent(id), { method: "DELETE", prefer: "return=minimal" }).then(function () {
          return { removed: true };
        }, function (error) {
          if (error.status === 404) return { removed: false };
          throw error;
        });
      },
      scanWebhookStatus: function () {
        return workerJson("/scan-webhook", { method: "GET" }).then(publicWebhook);
      },
      saveScanWebhook: function (url, key) {
        return workerJson("/scan-webhook", {
          method: "PUT",
          body: { webhook_url: url, key: key }
        }).then(publicWebhook);
      },
      removeScanWebhook: function () {
        return workerJson("/scan-webhook", { method: "DELETE" }).then(publicWebhook);
      },
      loadAccountSettings: function () {
        return rest("account_settings?select=weekly_budget,lead_grant_id,price_band,categories,brands_prefer,brands_avoid,currency,region,setup_step,setup_app,setup_updated_at&limit=1").then(function (rows) {
          return rows && rows[0] ? rows[0] : null;
        });
      },
      saveAccountSettings: function (patch) {
        return rest("account_settings?on_conflict=user_id", {
          body: patch,
          prefer: "resolution=merge-duplicates,return=representation"
        }).then(function (rows) {
          return rows && rows[0] ? rows[0] : patch;
        });
      },
      loadAgentSettings: function (grantId) {
        return rest("agent_connections?select=settings,paused_at&grant_id=eq." + encodeURIComponent(grantId) + "&limit=1").then(function (rows) {
          return rows && rows[0] ? rows[0] : null;
        });
      },
      saveAgentSettings: function (grantId, patch) {
        return rest("agent_connections?grant_id=eq." + encodeURIComponent(grantId), {
          method: "PATCH",
          body: patch,
          prefer: "return=representation"
        }).then(function (rows) {
          return rows && rows[0] ? rows[0] : patch;
        });
      },
      readUsage: function () {
        return workerJson("/usage", { method: "GET" });
      },
      listAgents: function () {
        function cleanSignals(value) {
          if (!Array.isArray(value)) return [];
          return value.slice(0, 5).map(function (signal) {
            signal = signal || {};
            var detail = signal.detail && typeof signal.detail === "object" ? signal.detail : {};
            var clean = {};
            if (typeof detail.tool === "string") clean.tool = detail.tool;
            if (typeof detail.has_image === "boolean") clean.has_image = detail.has_image;
            if (typeof detail.item_id === "string") clean.item_id = detail.item_id;
            return {
              kind: typeof signal.kind === "string" ? signal.kind : "",
              created_at: typeof signal.created_at === "string" ? signal.created_at : "",
              detail: clean
            };
          }).filter(function (signal) { return signal.kind; });
        }
        return workerJson("/agents", { method: "GET" }).then(function (payload) {
          var agents = payload && Array.isArray(payload.agents) ? payload.agents : [];
          return {
            agents: agents.map(function (row) {
              row = row || {};
              var status = row.status === "healthy" || row.status === "needs_setup" || row.status === "disconnected" ? row.status : "needs_setup";
              return {
                grant_id: typeof row.grant_id === "string" ? row.grant_id : "",
                client_id: typeof row.client_id === "string" ? row.client_id : "",
                name: typeof row.name === "string" ? row.name : "",
                agent_type: typeof row.agent_type === "string" ? row.agent_type : "",
                label: typeof row.label === "string" ? row.label : null,
                created_at: typeof row.created_at === "string" ? row.created_at : "",
                scopes: Array.isArray(row.scopes) ? row.scopes.filter(function (scope) { return typeof scope === "string"; }) : [],
                status: status,
                last_write_at: typeof row.last_write_at === "string" ? row.last_write_at : null,
                last_write_ok: row.last_write_ok === true,
                last_seen_at: typeof row.last_seen_at === "string" ? row.last_seen_at : null,
                write_count: typeof row.write_count === "number" ? row.write_count : 0,
                signals: cleanSignals(row.signals)
              };
            }).filter(function (row) { return row.grant_id && (row.name || row.agent_type); })
          };
        });
      },
      renameAgent: function (grantId, label) {
        var id = typeof grantId === "string" ? grantId : "";
        if (!id || id.length > 200 || /[\s/\\]/.test(id)) return Promise.reject(new Error("grant"));
        var next = label == null ? "" : String(label);
        return workerJson("/agents/" + encodeURIComponent(id), {
          method: "PATCH",
          body: { label: next }
        }).then(function (payload) {
          var agent = payload && payload.agent ? payload.agent : {};
          return { label: typeof agent.label === "string" ? agent.label : (next ? next : null) };
        });
      },
      revokeAgent: function (grantId) {
        var id = typeof grantId === "string" ? grantId : "";
        if (!id || id.length > 200 || /[\s/\\]/.test(id)) return Promise.reject(new Error("grant"));
        return workerJson("/agents/" + encodeURIComponent(id), { method: "DELETE" }).then(function (payload) {
          return { revoked: !!(payload && payload.revoked) };
        });
      },
      requestScan: function (input) {
        input = input || {};
        return workerJson("/scan", {
          method: "POST",
          body: {
            count: input.count,
            category: input.category,
            max_price: input.max_price,
            stores: input.stores,
            note: input.note
          }
        }).then(function (payload) {
          return {
            status: payload && payload.status,
            message: payload && typeof payload.message === "string" ? payload.message : "",
            requested_at: payload && payload.requested_at,
            woken: payload && payload.woken === true
          };
        });
      },
      listPage: function (kind, offset) {
        if (kind === "closet") {
          return bounded("closet_items?select=id,item_id,purchase_record_id,title,url,note,created_at&order=created_at.desc", PAGE, offset).then(function (page) {
            var ids = page.rows.map(function (row) { return row.item_id; }).filter(Boolean);
            return itemsByIds(ids).then(function (rows) {
              return { closet: page.rows, items: rows.map(toItem), total: page.total };
            });
          });
        }
        if (kind === "saves") {
          return bounded("saves?select=item_id,created_at&order=created_at.desc", PAGE, offset).then(function (page) {
            var ids = page.rows.map(function (row) { return row.item_id; }).filter(Boolean);
            return itemsByIds(ids).then(function (rows) {
              return { items: rows.map(toItem), saves: page.rows, total: page.total };
            });
          });
        }
        return itemPage(offset).then(function (page) {
          return { items: page.rows.map(toItem), total: page.total };
        });
      },
      listState: function () {
        function events() {
          return bounded("feedback_events?select=" + EVENT_SELECT_READS + ",actor_grant_id&action=neq.context&order=created_at.desc", EVENT_PAGE, 0).then(function (page) {
            return { rows: page.rows, reads: true };
          }, function () {
            return bounded("feedback_events?select=" + EVENT_SELECT_READS + "&action=neq.context&order=created_at.desc", EVENT_PAGE, 0).then(function (page) {
            return { rows: page.rows, reads: true };
          }, function () {
            return bounded("feedback_events?select=" + EVENT_SELECT + "&action=neq.context&order=created_at.desc", EVENT_PAGE, 0).then(function (page) {
              return { rows: page.rows, reads: false };
            }, function () {
              return { rows: [], reads: false };
            });
          });
          });
        }
        return Promise.all([
          itemPage(0),
          bounded("saves?select=item_id,created_at&order=created_at.desc", PAGE, 0),
          bounded("dismissals?select=id,item_id,reason,created_at&order=created_at.desc", PAGE, 0),
          bounded("purchase_records?select=id,item_id,note,recorded_at,kind&order=recorded_at.desc", PAGE, 0),
          bounded("closet_items?select=id,item_id,purchase_record_id,title,url,note,created_at&order=created_at.desc", PAGE, 0),
          events(),
          rest("profiles?select=taste_summary,own_words,updated_at").then(function (rows) {
            return rows || [];
          }, function () {
            return rest("profiles?select=taste_summary,updated_at").then(function (rows) {
              return rows || [];
            }, function () {
              return [];
            });
          }),
          rest("learning_batches?select=learned_at,event_count,event_ids,item_ids&order=learned_at.desc&limit=1").then(function (rows) {
            return rows || [];
          }, function () {
            return [];
          }),
          rest("scan_requests?select=requested_at,count,category,max_price,stores,note,fulfilled_at&limit=1").then(function (rows) {
            return rows && rows[0] ? rows[0] : null;
          }, function () {
            return null;
          })
        ]).then(function (rows) {
          var itemPack = rows[0] || { rows: [], total: 0 };
          var savePack = rows[1] || { rows: [], total: 0 };
          var dismissalPack = rows[2] || { rows: [], total: 0 };
          var purchasePack = rows[3] || { rows: [], total: 0 };
          var closetPack = rows[4] || { rows: [], total: 0 };
          var have = {};
          (itemPack.rows || []).forEach(function (row) { if (row && row.id) have[row.id] = true; });
          var missing = (savePack.rows || []).map(function (row) { return row.item_id; }).filter(function (id) { return id && !have[id]; });
          return itemsByIds(missing).then(function (extra) {
          var profile = rows[6] && rows[6][0];
          var eventPack = rows[5] || { rows: [], reads: false };
          var batch = eventPack.reads === true ? (rows[7] && rows[7][0]) || null : null;
          return {
            items: (itemPack.rows || []).concat(extra).map(toItem),
            items_total: itemPack.total,
            saves: savePack.rows || [],
            saves_total: savePack.total,
            dismissals: dismissalPack.rows || [],
            purchases: purchasePack.rows || [],
            closet: closetPack.rows || [],
            closet_total: closetPack.total,
            taste_summary: profile && typeof profile.taste_summary === "string" ? profile.taste_summary : "",
            own_words: profile && typeof profile.own_words === "string" ? profile.own_words : "",
            style_reads: eventPack.reads === true,
            learning_batch: batch,
            scan_request: normalizeScan(rows[8]),
            events: (eventPack.rows || []).filter(function (row) {
              return row.action !== "context";
            }).map(function (row) {
              return {
                id: row.id,
                item_id: row.item_id,
                action: row.action,
                reason: row.reason || "",
                note: row.note || "",
                reason_chips: Array.isArray(row.reason_chips) ? row.reason_chips : [],
                actor_grant_id: row.actor_grant_id || null,
                created_at: row.created_at,
                agent_read_at: row.agent_read_at || null
              };
            })
          };
          });
        });
      }
    };
  }

  return {
    create: create,
    paymentProvider: paymentProvider,
    affiliateFeed: affiliateFeed,
    parseCatalogDocument: parseCatalogDocument,
    userPiece: userPiece,
    recommendationPiece: recommendationPiece,
    activeRecommendations: activeRecommendations,
    dismissalReason: dismissalReason,
    formatAmount: formatAmount,
    storageKey: STORAGE_KEY,
    confirmEmailMessage: CONFIRM_EMAIL,
    cleanFirstName: cleanFirstName,
    cleanLastName: cleanLastName,
    cleanEmail: cleanEmail,
    parseAuthCallback: parseAuthCallback,
    pendingEmailKey: PENDING_EMAIL_KEY,
    authMessage: authMessage
  };
});
