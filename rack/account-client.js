(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  root.MuseAccount = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  var STORAGE_KEY = "muse.account.session.v1";
  var ITEM_SELECT = "id,source,external_id,url,title,price_amount,price_currency,image_url,brand_name,created_at";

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
      brand_name: labelOrNull(input.brand_name)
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
      source: row.source === "affiliate" ? "affiliate" : "user",
      external_id: row.external_id || null,
      url: row.url,
      title: row.title,
      price: price,
      image_url: row.image_url || null,
      brand_name: row.brand_name || null,
      created_at: row.created_at
    };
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
      source_name: fields.brand_name || "Added",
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
      category: "",
      subcategory: "",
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

    function origin() {
      return new URL(base + "/");
    }

    function remember(next) {
      session = next;
      if (!storage) return;
      if (!next) storage.removeItem(STORAGE_KEY);
      else storage.setItem(STORAGE_KEY, JSON.stringify(next));
    }

    function rest(path, init) {
      init = init || {};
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
          return payload;
        });
      });
    }

    function one(rows) {
      if (!rows || !rows[0]) throw new Error("empty");
      return rows[0];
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
        if (!address || password == null || String(password) === "") return Promise.reject(new Error("sign_in"));
        var form = new URLSearchParams();
        form.set("grant_type", "password");
        form.set("email", address);
        form.set("password", String(password));
        return fetchImpl(new URL("/auth/v1/token?grant_type=password", origin()), {
          method: "POST",
          headers: { apikey: anonKey, "content-type": "application/x-www-form-urlencoded" },
          body: form
        }).then(function (response) {
          return response.json().then(function (payload) {
            if (!response.ok || !payload || !payload.access_token || !payload.user || !payload.user.id) {
              remember(null);
              throw new Error("sign_in");
            }
            var next = {
              accessToken: payload.access_token,
              refreshToken: payload.refresh_token || "",
              expiresAt: Date.now() + (Number(payload.expires_in) || 3600) * 1000,
              userId: payload.user.id,
              email: payload.user.email || address
            };
            remember(next);
            return { userId: next.userId, email: next.email, expiresAt: next.expiresAt };
          });
        });
      },
      signOut: function () {
        remember(null);
      },
      session: function () {
        if (!session) return null;
        return { userId: session.userId, email: session.email, expiresAt: session.expiresAt };
      },
      restore: function () {
        if (!storage) return null;
        var raw = storage.getItem(STORAGE_KEY);
        if (!raw) return null;
        try {
          var stored = JSON.parse(raw);
          if (!stored || !stored.accessToken || !stored.userId || !stored.expiresAt || stored.expiresAt <= Date.now()) {
            storage.removeItem(STORAGE_KEY);
            session = null;
            return null;
          }
          if (Object.prototype.hasOwnProperty.call(stored, "password")) {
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
              return { item: item, saved: true };
            }, function (error) {
              if (error.status === 409) return { item: item, saved: true };
              throw error;
            });
          });
        });
      },
      unsaveItem: function (input) {
        var itemId = input && input.item_id;
        if (!itemId) return Promise.reject(new Error("item"));
        return rest("saves?item_id=eq." + encodeURIComponent(itemId), { method: "DELETE", prefer: "return=minimal" });
      },
      dismissItem: function (input) {
        var reason = String((input && input.reason) || "").trim();
        if (!reason || reason.length > 500) return Promise.reject(new Error("reason"));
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
              return { item_id: row.item_id, reason: row.reason, dismissed: true };
            });
          });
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
          return one(rows);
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
      listState: function () {
        return Promise.all([
          rest("items?select=" + ITEM_SELECT + "&order=created_at.desc"),
          rest("saves?select=item_id,created_at"),
          rest("dismissals?select=id,item_id,reason,created_at"),
          rest("purchase_records?select=id,item_id,note,recorded_at,kind&order=recorded_at.desc"),
          rest("closet_items?select=id,item_id,purchase_record_id,title,url,note,created_at&order=created_at.desc")
        ]).then(function (rows) {
          return {
            items: (rows[0] || []).map(toItem),
            saves: rows[1] || [],
            dismissals: rows[2] || [],
            purchases: rows[3] || [],
            closet: rows[4] || []
          };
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
    dismissalReason: dismissalReason,
    formatAmount: formatAmount,
    storageKey: STORAGE_KEY
  };
});
