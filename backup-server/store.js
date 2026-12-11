"use strict";

/**
 * تخزين بسيط على ملفات JSON محلياً، أو على Redis متوافق مع Upstash REST في السحابة.
 *
 * - محلياً: الكتابة ذرّية (ملف مؤقت ثم إعادة تسمية) فور كل تعديل.
 * - على Vercel: لا يمكن الكتابة على القرص؛ نقرأ البيانات من KV عند أول طلب،
 *   ثم نكتب النسخة المعدّلة في نهاية الطلب عبر flush().
 *
 * متغيرات البيئة للسحابة:
 *   KV_REST_API_URL, KV_REST_API_TOKEN   (Upstash / Vercel KV)
 */

const fs = require("node:fs");
const path = require("node:path");

/* ------------------------------ KV client ------------------------------ */

function createKvClient() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;

  const command = async (args) => {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
    });
    if (!response.ok) throw new Error(`KV HTTP ${response.status}`);
    const body = await response.json();
    if (body.error) throw new Error(`KV: ${body.error}`);
    return body.result;
  };

  return {
    async get(key) {
      const value = await command(["GET", key]);
      if (value == null) return null;
      try {
        return JSON.parse(value);
      } catch {
        return null;
      }
    },
    async set(key, value) {
      await command(["SET", key, JSON.stringify(value)]);
    },
  };
}

const KV = createKvClient();
const CLOUD = Boolean(KV);

/* ------------------------------- JsonFile ------------------------------ */

class JsonFile {
  constructor(file, fallback, options = {}) {
    this.file = file;
    this.fallback = fallback;
    this.key = options.key || null;
    this.kv = options.kv || null;
    this.dirty = false;
    this.initialized = false;
    this.data = this.load();
  }

  load() {
    try {
      return JSON.parse(fs.readFileSync(this.file, "utf8"));
    } catch (error) {
      if (error.code && error.code !== "ENOENT") {
        console.error(`[store] تعذّر قراءة ${this.file}: ${error.message} — سيتم البدء بملف جديد`);
        try {
          fs.copyFileSync(this.file, `${this.file}.corrupt-${Date.now()}`);
        } catch {
          /* ignore */
        }
      }
      const initial = JSON.parse(JSON.stringify(this.fallback));
      try {
        this.write(initial);
      } catch {
        /* على القرص للقراءة فقط (Vercel) */
      }
      return initial;
    }
  }

  /**
   * في السحابة: يجلب أحدث نسخة من KV.
   *
   * على Vercel تعمل عدة نسخ من الدالة بالتوازي ولا يمكن الاعتماد على ذاكرة
   * عملية واحدة، لذلك نعيد القراءة قبل كل طلب بدل مرة واحدة عند الإقلاع.
   * محلياً (بلا KV) لا يفعل شيئاً، فالسلوك المحلي كما هو تماماً.
   */
  async init() {
    if (!this.kv || !this.key) return;
    if (this._initPromise) return this._initPromise;
    this._initPromise = this.refresh().finally(() => {
      this._initPromise = null;
    });
    return this._initPromise;
  }

  async refresh() {
    // إن تعذّر حفظ تغييرات سابقة، احفظها قبل جلب النسخة الأحدث.
    if (this.dirty) {
      try {
        await this.kv.set(this.key, this.data);
        this.dirty = false;
      } catch (error) {
        console.error(`[store] تعذّر حفظ ${this.key} قبل القراءة: ${error.message}`);
      }
    }
    try {
      const remote = await this.kv.get(this.key);
      if (remote && typeof remote === "object") this.data = remote;
      else await this.kv.set(this.key, this.data);
    } catch (error) {
      console.error(`[store] تعذّر تهيئة ${this.key}: ${error.message}`);
    }
  }

  write(data) {
    if (this.kv && this.key) {
      this.data = data;
      this.dirty = true;
      return;
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
    // على Windows قد يفشل rename مؤقتاً إذا كان ملف آخر يقرأ/يكتب الهدف؛
    // نعيد المحاولة قصيراً بدل إسقاط العملية.
    for (let attempt = 0; ; attempt++) {
      try {
        fs.renameSync(tmp, this.file);
        return;
      } catch (error) {
        if (attempt >= 6) {
          try {
            fs.unlinkSync(tmp);
          } catch {}
          throw error;
        }
        const until = Date.now() + 20 * (attempt + 1);
        while (Date.now() < until) {
          /* انتظار قصير متزامن */
        }
      }
    }
  }

  save() {
    this.write(this.data);
  }

  async flush() {
    if (!this.kv || !this.key || !this.dirty) return;
    await this.kv.set(this.key, this.data);
    this.dirty = false;
  }

  update(mutator) {
    const result = mutator(this.data);
    this.save();
    return result;
  }
}

/* -------------------------------- Store -------------------------------- */

class Store {
  constructor(dataDir) {
    this.dataDir = dataDir;
    try {
      fs.mkdirSync(dataDir, { recursive: true });
    } catch {
      /* Vercel: القرص للقراءة فقط */
    }

    const cloud = (key) => ({ key, kv: KV });

    this.usersFile = new JsonFile(path.join(dataDir, "users.json"), { users: [] }, cloud("emahata:users"));
    this.ordersFile = new JsonFile(
      path.join(dataDir, "orders.json"),
      { orders: [], nextId: 1000 },
      cloud("emahata:orders")
    );
    this.sessionsFile = new JsonFile(
      path.join(dataDir, "sessions.json"),
      { sessions: {} },
      cloud("emahata:sessions")
    );

    this.communesFile = new JsonFile(path.join(dataDir, "communes.json"), { communes: [] });
    this.tiresFile = new JsonFile(path.join(dataDir, "tires.json"), { products: [] });
    this.stockFile = new JsonFile(path.join(dataDir, "stock.json"), { stock: {} }, cloud("emahata:stock"));
  }

  get cloud() {
    return CLOUD;
  }

  async init() {
    await Promise.all([
      this.usersFile.init(),
      this.ordersFile.init(),
      this.sessionsFile.init(),
      this.stockFile.init(),
    ]);
  }

  async flush() {
    await Promise.all([
      this.usersFile.flush(),
      this.ordersFile.flush(),
      this.sessionsFile.flush(),
      this.stockFile.flush(),
    ]);
  }

  /* ---------------- المستخدمون ---------------- */

  get users() {
    return this.usersFile.data.users;
  }

  findUserByEmail(email) {
    const needle = String(email || "").trim().toLowerCase();
    return this.users.find((u) => u.email.toLowerCase() === needle) || null;
  }

  findUserById(id) {
    return this.users.find((u) => u.id === id) || null;
  }

  addUser(user) {
    return this.usersFile.update((data) => {
      data.users.push(user);
      return user;
    });
  }

  updateUser(id, patch) {
    return this.usersFile.update((data) => {
      const user = data.users.find((u) => u.id === id);
      if (!user) return null;
      Object.assign(user, patch);
      return user;
    });
  }

  /* ---------------- الجلسات ---------------- */

  getSession(sid) {
    if (!sid) return null;
    const session = this.sessionsFile.data.sessions[sid];
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      delete this.sessionsFile.data.sessions[sid];
      this.sessionsFile.save();
      return null;
    }
    return session;
  }

  createSession(userId, ttlMs) {
    const sid = require("node:crypto").randomBytes(32).toString("base64url");
    this.sessionsFile.update((data) => {
      data.sessions[sid] = {
        userId,
        createdAt: Date.now(),
        expiresAt: Date.now() + ttlMs,
      };
    });
    return sid;
  }

  touchSession(sid, ttlMs) {
    const session = this.sessionsFile.data.sessions[sid];
    if (!session) return;
    session.expiresAt = Date.now() + ttlMs;
    this.sessionsFile.save();
  }

  destroySession(sid) {
    if (!sid) return;
    this.sessionsFile.update((data) => {
      delete data.sessions[sid];
    });
  }

  /* ---------------- الطلبات ---------------- */

  get orders() {
    return this.ordersFile.data.orders;
  }

  addOrder(order) {
    return this.ordersFile.update((data) => {
      const id = data.nextId;
      data.nextId += 1;
      const record = { ...order, id };
      data.orders.push(record);
      return record;
    });
  }

  updateOrder(id, patch) {
    return this.ordersFile.update((data) => {
      const order = data.orders.find((o) => o.id === Number(id));
      if (!order) return null;
      Object.assign(order, patch);
      return order;
    });
  }

  findOrder(id) {
    return this.orders.find((o) => o.id === Number(id)) || null;
  }

  /** طلبات الزبون النشطة فقط؛ الملغى يُنزع من قائمته. */
  ordersForUser(userId) {
    return this.orders
      .filter((o) => o.userId === userId && o.status !== "ANNULE")
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  /* ---------------- المرجعيات ---------------- */

  get communes() {
    return this.communesFile.data.communes;
  }

  get products() {
    return this.tiresFile.data.products;
  }

  findCommune(code) {
    return this.communes.find((c) => String(c.CODE_COMMUNE) === String(code)) || null;
  }

  findProduct(code) {
    return this.products.find((p) => String(p.code) === String(code)) || null;
  }

  stockFor(tireCode) {
    const stock = this.stockFile.data.stock || {};
    const entry = stock[String(tireCode)];
    if (entry == null) return 3; // قيمة افتراضية: متوفر
    if (typeof entry === "number") return entry;
    return Number(entry.available ?? 0);
  }

  updateStock(tireCode, available) {
    this.stockFile.update((data) => {
      data.stock[String(tireCode)] = available;
    });
  }
}

module.exports = { Store, JsonFile, createKvClient };
