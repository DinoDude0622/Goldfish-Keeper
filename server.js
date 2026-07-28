const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");

const PORT = process.env.PORT || 3847;
const HOST = process.env.HOST || "0.0.0.0";
const SITE_DOMAIN = process.env.SITE_DOMAIN || "goldfishkeepersimulator.com";
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(ROOT, "data");
const DB_PATH = path.join(DATA_DIR, "accounts.json");
const SESSION_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
const REAL_MS_PER_GAME_MONTH = 24 * 60 * 60 * 1000;
const JUVENILE_MONTHS = 12;
const AUCTION_DURATIONS_MS = {
  12: 12 * 60 * 60 * 1000,
  24: 24 * 60 * 60 * 1000,
  48: 48 * 60 * 60 * 1000,
  72: 72 * 60 * 60 * 1000,
};
const BID_INCREMENT = 5;
const AI_TICK_MS = 8 * 60 * 1000; // top up toward max every ~8 minutes when already stocked
const AI_MIN_ACTIVE = 5;
const AI_MAX_ACTIVE = 8;
const AI_BIN_MAX_AGE_MS = 48 * 60 * 60 * 1000;
const AI_SELLERS = [
  "AquaDealer",
  "GoldieMart",
  "PearlPond",
  "FinTrader",
  "KoiKing",
  "RanchuRoyale",
];
/** Prefer high quality — opposite of the NPC shop curve. */
const AI_STAR_WEIGHTS = [1, 4, 12, 32, 51]; // 1★ → 5★
const AI_STAR_PRICE = [1, 1.65, 2.7, 4.25, 7.1];
const AI_MAX_SIZE_BANDS = {
  1: [4, 5],
  2: [5, 6.5],
  3: [6, 8],
  4: [7, 9.5],
  5: [8, 11],
};
const AI_BREEDS = [
  {
    id: "fantail",
    name: "Fantail",
    priceMult: 0.9,
    colorways: ["Red", "Orange", "Red & White", "Calico", "Yellow", "White", "Sarasa"],
  },
  {
    id: "ryukin",
    name: "Ryukin",
    priceMult: 1.0,
    colorways: ["Red", "Red & White", "Calico", "Black", "Chocolate", "Blue", "Tricolor"],
  },
  {
    id: "oranda",
    name: "Oranda",
    priceMult: 1.15,
    colorways: ["Red", "Redcap", "Jade Seal", "Panda", "Calico", "Blue", "Chocolate", "Black", "Sakura"],
  },
  {
    id: "telescope",
    name: "Telescope",
    priceMult: 1.2,
    colorways: [
      "Black Moor",
      "Panda Moor",
      "Red",
      "Calico",
      "White",
      "Chocolate",
      "Butterfly Calico",
      "Butterfly Black",
    ],
  },
  {
    id: "pearlscale",
    name: "Pearlscale",
    priceMult: 1.25,
    colorways: [
      "Red",
      "Red & White",
      "Calico",
      "Orange",
      "Chocolate",
      "Blue",
      "Crown Pearlscale",
      "Ping-Pong Pearl",
    ],
  },
  {
    id: "ranchu",
    name: "Ranchu",
    priceMult: 1.4,
    colorways: ["Red", "Orange", "Red & White", "Calico", "Edonishiki", "White", "Chocolate", "Blue"],
  },
  {
    id: "bubbleeye",
    name: "Bubble Eye",
    priceMult: 1.3,
    colorways: ["Red", "Orange", "White", "Black", "Calico", "Red & White", "Chocolate", "Blue"],
  },
];

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
};

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(
      DB_PATH,
      JSON.stringify({ users: {}, sessions: {}, market: { listings: [] } }, null, 2),
      "utf8",
    );
  }
}

function readDb() {
  ensureDb();
  const db = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
  if (!db.users) db.users = {};
  if (!db.sessions) db.sessions = {};
  if (!db.market || !Array.isArray(db.market.listings)) {
    db.market = { listings: [] };
  }
  return db;
}

function writeDb(db) {
  ensureDb();
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), "utf8");
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return { salt, hash };
}

function verifyPassword(password, salt, hash) {
  const next = crypto.scryptSync(password, salt, 64).toString("hex");
  const a = Buffer.from(hash, "hex");
  const b = Buffer.from(next, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function cleanUsername(raw) {
  return String(raw || "").trim();
}

function validUsername(username) {
  return /^[a-zA-Z0-9_]{4,20}$/.test(username);
}

function validPassword(password) {
  return (
    typeof password === "string" &&
    password.length >= 5 &&
    password.length <= 72 &&
    /[a-zA-Z]/.test(password) &&
    /[0-9]/.test(password) &&
    /^[a-zA-Z0-9]+$/.test(password)
  );
}

function newSessionToken() {
  return crypto.randomBytes(24).toString("hex");
}

function marketId(prefix = "listing") {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
}

function purgeExpiredSessions(db, now = Date.now()) {
  for (const [token, session] of Object.entries(db.sessions || {})) {
    if (!session || session.expiresAt <= now) delete db.sessions[token];
  }
}

function getUserFromAuth(req, db) {
  const header = req.headers.authorization || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  purgeExpiredSessions(db);
  const session = db.sessions[match[1]];
  if (!session || session.expiresAt <= Date.now()) return null;
  const user = db.users[session.username];
  if (!user) return null;
  return { token: match[1], username: session.username, user };
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => {
      chunks.push(chunk);
      if (Buffer.concat(chunks).length > 1_000_000) {
        reject(new Error("Body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function defaultSave(now = Date.now()) {
  return {
    money: 500,
    owned: [],
    aquariums: [
      {
        id: `tank_starter_${now.toString(36)}`,
        sizeGallons: 30,
        capacity: 3,
        ageMonthsAtEntry: 12 * 12,
        inventoryEnteredAt: now,
        fishIds: [],
        isStarter: true,
        pricePaid: 0,
        tankKind: "display",
        waterQuality: 100,
        waterUpdatedAt: now,
      },
    ],
    inventory: { feedBags: [], bloodwormPacks: [] },
    shop: null,
  };
}

function ensureUserSave(user) {
  if (!user.save || typeof user.save !== "object") {
    user.save = defaultSave();
  }
  if (!Array.isArray(user.save.owned)) user.save.owned = [];
  if (!Array.isArray(user.save.aquariums)) user.save.aquariums = [];
  if (!user.save.inventory || typeof user.save.inventory !== "object") {
    user.save.inventory = { feedBags: [], bloodwormPacks: [] };
  }
  if (!Array.isArray(user.save.inventory.bloodwormPacks)) {
    user.save.inventory.bloodwormPacks = [];
  }
  if (!Number.isFinite(Number(user.save.money))) user.save.money = 0;
  return user.save;
}

function normalizeSavePayload(body) {
  return {
    money: Number(body.money) || 0,
    owned: Array.isArray(body.owned) ? body.owned : [],
    aquariums: Array.isArray(body.aquariums) ? body.aquariums : [],
    inventory:
      body.inventory && typeof body.inventory === "object"
        ? {
            feedBags: Array.isArray(body.inventory.feedBags)
              ? body.inventory.feedBags
              : [],
            bloodwormPacks: Array.isArray(body.inventory.bloodwormPacks)
              ? body.inventory.bloodwormPacks
              : [],
          }
        : { feedBags: [], bloodwormPacks: [] },
    shop:
      body.shop && typeof body.shop === "object"
        ? {
            listings: Array.isArray(body.shop.listings) ? body.shop.listings : [],
            resetAt: Number(body.shop.resetAt) || Date.now(),
          }
        : null,
  };
}

function getServerTime(now = Date.now()) {
  const date = new Date(now);
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = date.getUTCSeconds();
  const pad = (n) => String(n).padStart(2, "0");
  return {
    now,
    timezone: "UTC",
    hours,
    minutes,
    seconds,
    formatted: `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`,
    iso: date.toISOString(),
  };
}

function fishAgeMonths(fish, at = Date.now()) {
  if (!fish || fish.lifeStage === "egg") return 0;
  const entry = Number(fish.ageMonthsAtEntry) || 0;
  const entered = Number(fish.inventoryEnteredAt) || Number(fish.boughtAt) || at;
  return entry + Math.max(0, at - entered) / REAL_MS_PER_GAME_MONTH;
}

function isJuvenileFish(fish, at = Date.now()) {
  if (!fish) return false;
  if (fish.lifeStage === "egg") return true;
  return fishAgeMonths(fish, at) < JUVENILE_MONTHS;
}

function isBreederTank(tank) {
  if (!tank) return false;
  if (tank.tankKind === "breeder") return true;
  const g = Number(tank.sizeGallons);
  return g === 20 || g === 40;
}

function findTankForFish(save, fish, at = Date.now()) {
  const juvenile = isJuvenileFish(fish, at);
  return (save.aquariums || []).find((tank) => {
    const used = (tank.fishIds || []).length;
    if (used >= Number(tank.capacity || 0)) return false;
    const breeder = isBreederTank(tank);
    if (juvenile) return breeder;
    return !breeder;
  }) || null;
}

function deliverFishToUser(user, fish, at = Date.now()) {
  const save = ensureUserSave(user);
  const delivered = {
    ...fish,
    aquariumId: null,
    foodUpdatedAt: Number(fish.foodUpdatedAt) || at,
  };
  const tank = findTankForFish(save, delivered, at);
  if (tank) {
    delivered.aquariumId = tank.id;
    tank.fishIds = [...(tank.fishIds || []), delivered.id];
  }
  save.owned = [...save.owned, delivered];
  return delivered;
}

function removeFishFromSave(save, fishId) {
  const fish = (save.owned || []).find((f) => f.id === fishId);
  if (!fish) return null;
  save.owned = save.owned.filter((f) => f.id !== fishId);
  save.aquariums = (save.aquariums || []).map((tank) => ({
    ...tank,
    fishIds: (tank.fishIds || []).filter((id) => id !== fishId),
  }));
  return { ...fish, aquariumId: null };
}

function creditUser(db, username, amount) {
  const user = db.users[username];
  if (!user) return;
  ensureUserSave(user);
  user.pendingMarketDelta =
    Math.round((Number(user.pendingMarketDelta) || 0) + Number(amount));
}

function debitUser(db, username, amount) {
  const user = db.users[username];
  if (!user) return false;
  const save = ensureUserSave(user);
  const pending = Number(user.pendingMarketDelta) || 0;
  const available = Number(save.money) + pending;
  const need = Number(amount);
  if (available + 1e-9 < need) return false;

  let left = need;
  if (pending > 0) {
    const use = Math.min(pending, left);
    user.pendingMarketDelta = pending - use;
    left -= use;
  }
  if (left > 0) {
    save.money = Number(save.money) - left;
  }
  return true;
}

/** Fold pending market credits into save.money before returning to client. */
function saveForClient(user) {
  const save = ensureUserSave(user);
  const pending = Number(user.pendingMarketDelta) || 0;
  if (pending) {
    save.money = Number(save.money) + pending;
    user.pendingMarketDelta = 0;
  }
  return save;
}

function publicListing(listing, now = Date.now()) {
  return {
    ...listing,
    timeLeftMs:
      listing.mode === "auction" && listing.status === "active"
        ? Math.max(0, Number(listing.endsAt) - now)
        : null,
  };
}

function settleAuction(db, listing, now = Date.now()) {
  if (listing.mode !== "auction" || listing.status !== "active") return false;
  if (now < Number(listing.endsAt)) return false;

  if (listing.currentBidder && Number(listing.currentBid) > 0) {
    const buyer = db.users[listing.currentBidder];
    const seller = db.users[listing.seller];
    if (buyer && seller) {
      creditUser(db, listing.seller, Number(listing.currentBid));
      deliverFishToUser(buyer, listing.fish, now);
      listing.status = "sold";
      listing.soldAt = now;
      listing.buyer = listing.currentBidder;
      listing.salePrice = Number(listing.currentBid);
      return true;
    }
  }

  // No bids or missing users: return fish to seller
  const seller = db.users[listing.seller];
  if (seller) {
    deliverFishToUser(seller, listing.fish, now);
  }
  listing.status = "expired";
  listing.soldAt = now;
  return true;
}

function settleExpiredAuctions(db, now = Date.now()) {
  let changed = false;
  for (const listing of db.market.listings) {
    if (settleAuction(db, listing, now)) changed = true;
  }
  if (expireStaleAiListings(db, now)) changed = true;
  if (maybeSpawnAiListings(db, now)) changed = true;
  return changed;
}

function aiRand() {
  return Math.random();
}

function aiPick(arr) {
  return arr[Math.floor(aiRand() * arr.length)];
}

function aiWeightedIndex(weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = aiRand() * total;
  for (let i = 0; i < weights.length; i += 1) {
    roll -= weights[i];
    if (roll <= 0) return i;
  }
  return weights.length - 1;
}

function aiRoundMoney(n) {
  return Math.max(5, Math.round(Number(n) / 5) * 5);
}

function aiPriceFor({ breedId, stars, sizeInches }) {
  const breed = AI_BREEDS.find((b) => b.id === breedId);
  const mult = breed ? breed.priceMult : 1;
  const raw = 3.62 * mult * Math.pow(sizeInches, 1.5) * AI_STAR_PRICE[stars - 1];
  return aiRoundMoney(raw);
}

function aiRollStars() {
  return aiWeightedIndex(AI_STAR_WEIGHTS) + 1;
}

function aiRollAgeYears() {
  // Adults only; lean a bit older/more grown
  return 1 + aiWeightedIndex([12, 18, 24, 28, 18]);
}

/** Size within the star's max band, biased toward the large end. */
function aiRollSizeForStars(stars) {
  const band = AI_MAX_SIZE_BANDS[stars] || AI_MAX_SIZE_BANDS[3];
  const maxSize = Math.round((band[0] + aiRand() * (band[1] - band[0])) * 10) / 10;
  const floor = Math.max(band[0] * 0.85, maxSize * 0.55);
  const t = Math.pow(aiRand(), 0.4); // mass toward larger
  const sizeInches = Math.round((floor + t * (maxSize - floor)) * 2) / 2;
  return { sizeInches, maxSizeInches: maxSize };
}

function generateAiFish(at = Date.now()) {
  const breed = aiPick(AI_BREEDS);
  const stars = aiRollStars();
  const { sizeInches, maxSizeInches } = aiRollSizeForStars(stars);
  const sex = aiRand() < 0.5 ? "Male" : "Female";
  const ageYears = aiRollAgeYears();
  const colorway = aiPick(breed.colorways);
  const price = aiPriceFor({ breedId: breed.id, stars, sizeInches });
  const id = `fish_ai_${Date.now().toString(36)}_${Math.floor(aiRand() * 1e9).toString(36)}`;

  // Care fields so buyers get a ready-to-keep fish
  return {
    id,
    lifeStage: "fish",
    breedId: breed.id,
    breedName: breed.name,
    colorway,
    stars,
    sizeInches,
    maxSizeInches,
    sex,
    ageMonthsAtEntry: ageYears * 12,
    inventoryEnteredAt: at,
    boughtAt: at,
    aquariumId: null,
    paidPrice: price,
    purchaseSizeInches: sizeInches,
    price,
    foodGrams: 24,
    foodUpdatedAt: at,
    lastGrowthAt: at,
    lastFedAt: at,
    health: 100,
    starvingSince: null,
  };
}

function countActiveAiListings(db) {
  return db.market.listings.filter(
    (l) => l.status === "active" && l.aiSeller,
  ).length;
}

function expireStaleAiListings(db, now = Date.now()) {
  let changed = false;
  for (const listing of db.market.listings) {
    if (!listing.aiSeller || listing.status !== "active") continue;
    if (listing.mode === "bin" && now - Number(listing.createdAt) >= AI_BIN_MAX_AGE_MS) {
      listing.status = "expired";
      listing.soldAt = now;
      changed = true;
    }
  }
  return changed;
}

function createAiListing(now = Date.now()) {
  const fish = generateAiFish(now);
  const seller = aiPick(AI_SELLERS);
  const basePrice = aiPriceFor(fish);
  // Premium on Sale House vs shop value
  const listPrice = aiRoundMoney(basePrice * (1.05 + aiRand() * 0.35));

  // ~35% auctions, rest Buy It Now
  if (aiRand() < 0.35) {
    const hours = aiPick([12, 24, 48]);
    const startPrice = aiRoundMoney(listPrice * (0.55 + aiRand() * 0.25));
    return {
      id: marketId("auc"),
      mode: "auction",
      seller,
      aiSeller: true,
      fish,
      createdAt: now,
      endsAt: now + AUCTION_DURATIONS_MS[hours],
      status: "active",
      startPrice,
      currentBid: 0,
      currentBidder: null,
      bidHistory: [],
      offers: [],
    };
  }

  return {
    id: marketId("bin"),
    mode: "bin",
    seller,
    aiSeller: true,
    fish,
    createdAt: now,
    endsAt: null,
    status: "active",
    buyPrice: listPrice,
    currentBid: 0,
    currentBidder: null,
    bidHistory: [],
    offers: [],
  };
}

/**
 * Keep AI Sale House stock between AI_MIN_ACTIVE and AI_MAX_ACTIVE.
 * Immediately restocks when below the minimum; otherwise tops up toward max on a timer.
 * Favors larger, higher-star fish.
 */
function maybeSpawnAiListings(db, now = Date.now()) {
  const active = countActiveAiListings(db);
  if (active >= AI_MAX_ACTIVE) return false;

  let toList = 0;
  if (active < AI_MIN_ACTIVE) {
    const target =
      AI_MIN_ACTIVE + Math.floor(aiRand() * (AI_MAX_ACTIVE - AI_MIN_ACTIVE + 1));
    toList = Math.min(AI_MAX_ACTIVE - active, target - active);
    db.market.lastAiTickAt = now;
  } else {
    if (!db.market.lastAiTickAt) db.market.lastAiTickAt = now - AI_TICK_MS;
    if (now - Number(db.market.lastAiTickAt) < AI_TICK_MS) return false;
    db.market.lastAiTickAt = now;
    toList = Math.min(AI_MAX_ACTIVE - active, 1 + Math.floor(aiRand() * 2)); // 1–2
  }

  if (toList <= 0) return false;

  for (let i = 0; i < toList; i += 1) {
    db.market.listings.unshift(createAiListing(now));
  }
  return true;
}

function activeListings(db, now = Date.now()) {
  settleExpiredAuctions(db, now);
  return db.market.listings
    .filter((l) => l.status === "active")
    .map((l) => publicListing(l, now));
}

async function handleMarketApi(req, res, url, db, auth) {
  const now = Date.now();

  if (req.method === "GET" && url.pathname === "/api/market/listings") {
    const listings = activeListings(db, now);
    writeDb(db);
    return sendJson(res, 200, { listings, now });
  }

  if (req.method === "GET" && url.pathname === "/api/market/mine") {
    settleExpiredAuctions(db, now);
    const mine = db.market.listings
      .filter((l) => l.seller === auth.username)
      .map((l) => publicListing(l, now));
    const myBids = db.market.listings.filter(
      (l) =>
        l.mode === "auction" &&
        l.status === "active" &&
        l.currentBidder === auth.username,
    );
    const myOffers = db.market.listings.flatMap((l) =>
      (l.offers || [])
        .filter((o) => o.buyer === auth.username && o.status === "pending")
        .map((o) => ({ listingId: l.id, listing: publicListing(l, now), offer: o })),
    );
    writeDb(db);
    return sendJson(res, 200, {
      listings: mine,
      myBids: myBids.map((l) => publicListing(l, now)),
      myOffers,
      now,
    });
  }

  if (req.method === "POST" && url.pathname === "/api/market/list") {
    const body = await readBody(req);
    const mode = body.mode === "auction" ? "auction" : body.mode === "bin" ? "bin" : null;
    if (!mode) return sendJson(res, 400, { error: "Mode must be auction or bin." });

    const fishId = String(body.fishId || "");
    const save = ensureUserSave(auth.user);
    const fish = (save.owned || []).find((f) => f.id === fishId);
    if (!fish) return sendJson(res, 404, { error: "Fish not found." });
    if (fish.lifeStage === "egg") {
      return sendJson(res, 400, { error: "Eggs cannot be listed. Wait until they hatch." });
    }

    let listing;
    if (mode === "auction") {
      const hours = Number(body.durationHours);
      const durationMs = AUCTION_DURATIONS_MS[hours];
      if (!durationMs) {
        return sendJson(res, 400, { error: "Auction duration must be 12, 24, 48, or 72 hours." });
      }
      const startPrice = Math.max(5, Math.round(Number(body.startPrice) || 0));
      if (!Number.isFinite(startPrice) || startPrice < 5) {
        return sendJson(res, 400, { error: "Starting price must be at least $5." });
      }
      const removed = removeFishFromSave(save, fishId);
      listing = {
        id: marketId("auc"),
        mode: "auction",
        seller: auth.username,
        fish: removed,
        createdAt: now,
        endsAt: now + durationMs,
        status: "active",
        startPrice,
        currentBid: 0,
        currentBidder: null,
        bidHistory: [],
        offers: [],
      };
    } else {
      const buyPrice = Math.max(5, Math.round(Number(body.buyPrice) || 0));
      if (!Number.isFinite(buyPrice) || buyPrice < 5) {
        return sendJson(res, 400, { error: "Buy It Now price must be at least $5." });
      }
      const removed = removeFishFromSave(save, fishId);
      listing = {
        id: marketId("bin"),
        mode: "bin",
        seller: auth.username,
        fish: removed,
        createdAt: now,
        endsAt: null,
        status: "active",
        buyPrice,
        currentBid: 0,
        currentBidder: null,
        bidHistory: [],
        offers: [],
      };
    }

    db.market.listings.unshift(listing);
    writeDb(db);
    return sendJson(res, 201, {
      listing: publicListing(listing, now),
      save: saveForClient(auth.user),
    });
  }

  if (req.method === "POST" && url.pathname === "/api/market/cancel") {
    const body = await readBody(req);
    settleExpiredAuctions(db, now);
    const listing = db.market.listings.find((l) => l.id === body.listingId);
    if (!listing) return sendJson(res, 404, { error: "Listing not found." });
    if (listing.seller !== auth.username) {
      return sendJson(res, 403, { error: "Not your listing." });
    }
    if (listing.status !== "active") {
      return sendJson(res, 400, { error: "Listing is no longer active." });
    }
    if (listing.mode === "auction" && listing.currentBidder) {
      return sendJson(res, 400, { error: "Cannot cancel an auction that already has bids." });
    }
    const pendingOffers = (listing.offers || []).filter((o) => o.status === "pending");
    // Cancel is allowed with pending offers; reject them (offers never held money)
    pendingOffers.forEach((o) => {
      o.status = "cancelled";
    });

    deliverFishToUser(auth.user, listing.fish, now);
    listing.status = "cancelled";
    listing.soldAt = now;
    writeDb(db);
    return sendJson(res, 200, {
      ok: true,
      listing: publicListing(listing, now),
      save: saveForClient(auth.user),
    });
  }

  if (req.method === "POST" && url.pathname === "/api/market/bid") {
    const body = await readBody(req);
    settleExpiredAuctions(db, now);
    const listing = db.market.listings.find((l) => l.id === body.listingId);
    if (!listing || listing.status !== "active" || listing.mode !== "auction") {
      return sendJson(res, 404, { error: "Active auction not found." });
    }
    if (listing.seller === auth.username) {
      return sendJson(res, 400, { error: "You cannot bid on your own listing." });
    }
    if (now >= Number(listing.endsAt)) {
      settleAuction(db, listing, now);
      writeDb(db);
      return sendJson(res, 400, { error: "Auction has ended." });
    }

    const amount = Math.round(Number(body.amount) || 0);
    const minBid =
      listing.currentBid > 0
        ? Number(listing.currentBid) + BID_INCREMENT
        : Number(listing.startPrice);
    if (amount < minBid) {
      return sendJson(res, 400, { error: `Bid must be at least $${minBid}.` });
    }

    let charge = amount;
    if (listing.currentBidder === auth.username) {
      charge = amount - Number(listing.currentBid);
    }

    // Refund previous bidder if different
    if (listing.currentBidder && listing.currentBidder !== auth.username) {
      creditUser(db, listing.currentBidder, Number(listing.currentBid));
    }

    if (charge > 0 && !debitUser(db, auth.username, charge)) {
      // Roll back refund if we can't charge the new bidder
      if (listing.currentBidder && listing.currentBidder !== auth.username) {
        debitUser(db, listing.currentBidder, Number(listing.currentBid));
      }
      return sendJson(res, 400, { error: "Not enough money for that bid." });
    }

    listing.currentBid = amount;
    listing.currentBidder = auth.username;
    listing.bidHistory = listing.bidHistory || [];
    listing.bidHistory.push({
      buyer: auth.username,
      amount,
      at: now,
    });

    writeDb(db);
    return sendJson(res, 200, {
      listing: publicListing(listing, now),
      save: saveForClient(auth.user),
    });
  }

  if (req.method === "POST" && url.pathname === "/api/market/buy") {
    const body = await readBody(req);
    settleExpiredAuctions(db, now);
    const listing = db.market.listings.find((l) => l.id === body.listingId);
    if (!listing || listing.status !== "active" || listing.mode !== "bin") {
      return sendJson(res, 404, { error: "Active Buy It Now listing not found." });
    }
    if (listing.seller === auth.username) {
      return sendJson(res, 400, { error: "You cannot buy your own listing." });
    }

    const price = Number(listing.buyPrice);
    if (!debitUser(db, auth.username, price)) {
      return sendJson(res, 400, { error: "Not enough money." });
    }
    creditUser(db, listing.seller, price);
    deliverFishToUser(auth.user, listing.fish, now);
    (listing.offers || []).forEach((o) => {
      if (o.status === "pending") o.status = "cancelled";
    });
    listing.status = "sold";
    listing.soldAt = now;
    listing.buyer = auth.username;
    listing.salePrice = price;

    writeDb(db);
    return sendJson(res, 200, {
      listing: publicListing(listing, now),
      save: saveForClient(auth.user),
    });
  }

  if (req.method === "POST" && url.pathname === "/api/market/offer") {
    const body = await readBody(req);
    settleExpiredAuctions(db, now);
    const listing = db.market.listings.find((l) => l.id === body.listingId);
    if (!listing || listing.status !== "active" || listing.mode !== "bin") {
      return sendJson(res, 404, { error: "Active Buy It Now listing not found." });
    }
    if (listing.seller === auth.username) {
      return sendJson(res, 400, { error: "You cannot offer on your own listing." });
    }

    const amount = Math.round(Number(body.amount) || 0);
    if (amount < 5) {
      return sendJson(res, 400, { error: "Offer must be at least $5." });
    }
    if (amount >= Number(listing.buyPrice)) {
      return sendJson(res, 400, { error: "Offer must be below the Buy It Now price. Use Buy instead." });
    }

    const buyerSave = ensureUserSave(auth.user);
    const pending = Number(auth.user.pendingMarketDelta) || 0;
    if (Number(buyerSave.money) + pending + 1e-9 < amount) {
      return sendJson(res, 400, { error: "Not enough money for that offer." });
    }

    // Replace existing pending offer from same buyer
    listing.offers = listing.offers || [];
    listing.offers.forEach((o) => {
      if (o.buyer === auth.username && o.status === "pending") o.status = "cancelled";
    });
    const offer = {
      id: marketId("offer"),
      buyer: auth.username,
      amount,
      status: "pending",
      createdAt: now,
    };
    listing.offers.push(offer);

    writeDb(db);
    return sendJson(res, 200, {
      listing: publicListing(listing, now),
      offer,
      save: saveForClient(auth.user),
    });
  }

  if (req.method === "POST" && url.pathname === "/api/market/offer/respond") {
    const body = await readBody(req);
    settleExpiredAuctions(db, now);
    const listing = db.market.listings.find((l) => l.id === body.listingId);
    if (!listing || listing.status !== "active" || listing.mode !== "bin") {
      return sendJson(res, 404, { error: "Active listing not found." });
    }
    if (listing.seller !== auth.username) {
      return sendJson(res, 403, { error: "Not your listing." });
    }

    const offer = (listing.offers || []).find((o) => o.id === body.offerId);
    if (!offer || offer.status !== "pending") {
      return sendJson(res, 404, { error: "Pending offer not found." });
    }

    const accept = body.accept === true || body.accept === "true";
    if (!accept) {
      offer.status = "rejected";
      writeDb(db);
      return sendJson(res, 200, {
        ok: true,
        listing: publicListing(listing, now),
        save: saveForClient(auth.user),
      });
    }

    const buyer = db.users[offer.buyer];
    if (!buyer) {
      offer.status = "cancelled";
      writeDb(db);
      return sendJson(res, 400, { error: "Buyer account missing." });
    }
    if (!debitUser(db, offer.buyer, Number(offer.amount))) {
      offer.status = "cancelled";
      writeDb(db);
      return sendJson(res, 400, { error: "Buyer can no longer afford that offer." });
    }

    creditUser(db, listing.seller, Number(offer.amount));
    deliverFishToUser(buyer, listing.fish, now);
    offer.status = "accepted";
    (listing.offers || []).forEach((o) => {
      if (o.id !== offer.id && o.status === "pending") o.status = "cancelled";
    });
    listing.status = "sold";
    listing.soldAt = now;
    listing.buyer = offer.buyer;
    listing.salePrice = Number(offer.amount);

    writeDb(db);
    return sendJson(res, 200, {
      ok: true,
      listing: publicListing(listing, now),
      save: saveForClient(auth.user),
    });
  }

  return null;
}

async function handleApi(req, res, url) {
  const db = readDb();
  purgeExpiredSessions(db);

  if (req.method === "GET" && url.pathname === "/api/health") {
    return sendJson(res, 200, {
      ok: true,
      service: "goldfish-keeper-simulator",
      domain: SITE_DOMAIN,
      now: Date.now(),
    });
  }

  if (req.method === "GET" && url.pathname === "/api/time") {
    return sendJson(res, 200, getServerTime());
  }

  if (req.method === "POST" && url.pathname === "/api/register") {
    const body = await readBody(req);
    const username = cleanUsername(body.username);
    const password = body.password;

    if (!validUsername(username)) {
      return sendJson(res, 400, {
        error: "Username must be 4–20 letters, numbers, or underscores.",
      });
    }
    if (!validPassword(password)) {
      return sendJson(res, 400, {
        error: "Password must be 5+ letters and numbers (both required).",
      });
    }
    const taken = Object.keys(db.users).some(
      (u) => u.toLowerCase() === username.toLowerCase(),
    );
    if (taken) {
      return sendJson(res, 409, { error: "That username is already taken." });
    }
    if (AI_SELLERS.some((n) => n.toLowerCase() === username.toLowerCase())) {
      return sendJson(res, 400, { error: "That username is reserved." });
    }

    const { salt, hash } = hashPassword(password);
    const key = username;
    db.users[key] = {
      username: key,
      salt,
      hash,
      createdAt: Date.now(),
      save: defaultSave(),
    };

    const token = newSessionToken();
    db.sessions[token] = {
      username: key,
      expiresAt: Date.now() + SESSION_MS,
    };
    writeDb(db);

    return sendJson(res, 201, {
      token,
      username: key,
      save: db.users[key].save,
    });
  }

  if (req.method === "POST" && url.pathname === "/api/login") {
    const body = await readBody(req);
    const username = cleanUsername(body.username);
    const password = body.password;
    const entry = Object.values(db.users).find(
      (u) => u.username.toLowerCase() === username.toLowerCase(),
    );

    if (!entry || !verifyPassword(password, entry.salt, entry.hash)) {
      return sendJson(res, 401, { error: "Invalid username or password." });
    }

    settleExpiredAuctions(db, Date.now());
    writeDb(db);

    const token = newSessionToken();
    db.sessions[token] = {
      username: entry.username,
      expiresAt: Date.now() + SESSION_MS,
    };
    writeDb(db);

    return sendJson(res, 200, {
      token,
      username: entry.username,
      save: saveForClient(entry),
    });
  }

  if (req.method === "POST" && url.pathname === "/api/logout") {
    const auth = getUserFromAuth(req, db);
    if (auth) {
      delete db.sessions[auth.token];
      writeDb(db);
    }
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && url.pathname === "/api/me") {
    const auth = getUserFromAuth(req, db);
    if (!auth) return sendJson(res, 401, { error: "Not signed in." });
    settleExpiredAuctions(db, Date.now());
    writeDb(db);
    return sendJson(res, 200, {
      username: auth.username,
      save: saveForClient(auth.user),
    });
  }

  if (req.method === "GET" && url.pathname === "/api/save") {
    const auth = getUserFromAuth(req, db);
    if (!auth) return sendJson(res, 401, { error: "Not signed in." });
    settleExpiredAuctions(db, Date.now());
    writeDb(db);
    return sendJson(res, 200, { save: saveForClient(auth.user) });
  }

  if (req.method === "PUT" && url.pathname === "/api/save") {
    const auth = getUserFromAuth(req, db);
    if (!auth) return sendJson(res, 401, { error: "Not signed in." });
    const body = await readBody(req);
    if (!body || typeof body !== "object") {
      return sendJson(res, 400, { error: "Invalid save payload." });
    }

    const save = normalizeSavePayload(body);
    const pending = Number(auth.user.pendingMarketDelta) || 0;
    save.money = Number(save.money) + pending;
    auth.user.pendingMarketDelta = 0;
    db.users[auth.username].save = save;
    db.sessions[auth.token].expiresAt = Date.now() + SESSION_MS;
    writeDb(db);
    return sendJson(res, 200, { ok: true, save });
  }

  if (url.pathname.startsWith("/api/market/")) {
    const auth = getUserFromAuth(req, db);
    if (!auth) return sendJson(res, 401, { error: "Not signed in." });
    const handled = await handleMarketApi(req, res, url, db, auth);
    if (handled === null) {
      return sendJson(res, 404, { error: "Not found." });
    }
    return handled;
  }

  return sendJson(res, 404, { error: "Not found." });
}

function safeJoin(root, requestPath) {
  const decoded = decodeURIComponent(requestPath.split("?")[0]);
  const cleaned = path.normalize(decoded).replace(/^(\.\.[/\\])+/, "");
  const full = path.join(root, cleaned);
  if (!full.startsWith(root)) return null;
  return full;
}

function serveStatic(req, res, url) {
  let reqPath = url.pathname === "/" ? "/index.html" : url.pathname;
  let filePath = safeJoin(ROOT, reqPath);
  if (!filePath) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not found");
    }
    const ext = path.extname(filePath).toLowerCase();
    const noCache = ext === ".html" || ext === ".js" || ext === ".css";
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": noCache ? "no-store, max-age=0" : "public, max-age=3600",
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const host = String(req.headers.host || "").split(":")[0].toLowerCase();
    if (host === `www.${SITE_DOMAIN}`) {
      res.writeHead(301, {
        Location: `https://${SITE_DOMAIN}${url.pathname}${url.search}`,
      });
      return res.end();
    }
    if (url.pathname.startsWith("/api/")) {
      return await handleApi(req, res, url);
    }
    return serveStatic(req, res, url);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: "Server error." });
    }
  }
});

ensureDb();
server.listen(PORT, HOST, () => {
  console.log("Goldfish Keeper Simulator");
  console.log(`  Local:   http://localhost:${PORT}`);
  console.log(`  Domain:  https://${SITE_DOMAIN}`);
  console.log("Register / sign in to keep your collection saved.");
});
