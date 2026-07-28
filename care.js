(() => {
  const FEED_INTERVAL_MS = 12 * 60 * 60 * 1000;
  const STARVE_MS = 7 * 24 * 60 * 60 * 1000;
  /** Fallback step; real growth is paced to hit max size by mature age. */
  const GROWTH_PER_TICK = 0.1;
  const FOOD_FULL_G = 24;
  const FOOD_DEPLETE_PER_MS = FOOD_FULL_G / FEED_INTERVAL_MS;
  /** Game age when a well-cared fish should reach maxSizeInches. */
  const MATURE_AGE_MONTHS = 36;
  const REAL_MS_PER_GAME_MONTH = 24 * 60 * 60 * 1000;
  const HATCH_SIZE_INCHES = 0.5;

  const MAX_SIZE_BY_STARS = {
    1: [4, 5],
    2: [5, 6.5],
    3: [6, 8],
    4: [7, 9.5],
    5: [8, 11],
  };

  const FEED_PRODUCTS = [
    {
      id: "feed_200",
      kind: "feed",
      name: "Fish Food — 200g",
      grams: 200,
      price: 20,
      description: "200g bag · tops each fish up to 24g · only uses what the bar needs",
    },
    {
      id: "feed_500",
      kind: "feed",
      name: "Fish Food — 500g",
      grams: 500,
      price: 45,
      description: "500g bag · tops each fish up to 24g · only uses what the bar needs",
    },
  ];

  const BLOODWORM_PRODUCTS = [
    {
      id: "bloodworm_3",
      kind: "bloodworm",
      name: "Bloodworm Bites — 3 Pack",
      uses: 3,
      price: 35,
      description:
        "3 bites · feed one to a resting breeder to cut 2.5% off their 24h cooldown · one bite per fish per rest",
    },
  ];

  function nowMs() {
    return window.GKS_ServerClock ? window.GKS_ServerClock.now() : Date.now();
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function roundTenth(n) {
    return Math.round(n * 10) / 10;
  }

  function roundHundredth(n) {
    return Math.round(n * 100) / 100;
  }

  function uid(prefix = "bag") {
    return `${prefix}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
  }

  /**
   * 0 = small parents, 1 = large parents (current size + their max potential).
   */
  function parentSizeBias(father, mother) {
    const fSize = Number(father && father.sizeInches) || 0;
    const mSize = Number(mother && mother.sizeInches) || 0;
    const fMax = Number(father && father.maxSizeInches) || fSize;
    const mMax = Number(mother && mother.maxSizeInches) || mSize;
    const avgSize = (fSize + mSize) / 2;
    const avgMax = (fMax + mMax) / 2;
    const score = avgSize * 0.65 + avgMax * 0.35;
    // ~3" → 0, ~9.5" → 1
    return clamp((score - 3) / 6.5, 0, 1);
  }

  /**
   * Roll genetic max size within the star band.
   * options.parentSizeBias (0–1) pulls the roll toward the high end when parents are large.
   */
  function rollMaxSize(stars, options = {}) {
    const band = MAX_SIZE_BY_STARS[stars] || MAX_SIZE_BY_STARS[1];
    const [lo, hi] = band;
    const bias = Number(options.parentSizeBias);
    let t = Math.random();
    if (Number.isFinite(bias)) {
      // Large parents → low exponent → more rolls near hi; small → favor lo
      const exp = 1.55 - clamp(bias, 0, 1) * 1.2;
      t = Math.pow(Math.random(), Math.max(0.25, exp));
    }
    return roundTenth(lo + t * (hi - lo));
  }

  function growthStartSize(fish) {
    if (Number.isFinite(Number(fish.growthStartSize))) {
      return Number(fish.growthStartSize);
    }
    if (fish.fromEgg || fish.hatchedAt) return HATCH_SIZE_INCHES;
    return Number(fish.purchaseSizeInches) || Number(fish.sizeInches) || 1.5;
  }

  function growthStartAgeMonths(fish) {
    if (Number.isFinite(Number(fish.growthStartAgeMonths))) {
      return Number(fish.growthStartAgeMonths);
    }
    return Number(fish.ageMonthsAtEntry) || 0;
  }

  /** Expected size at a game age if growth stayed on schedule. */
  function sizeTargetAtAge(fish, ageMonths) {
    const maxSize = Number(fish.maxSizeInches);
    const startSize = growthStartSize(fish);
    const startAge = growthStartAgeMonths(fish);
    if (!Number.isFinite(maxSize) || maxSize <= 0) return startSize;
    if (ageMonths >= MATURE_AGE_MONTHS || startAge >= MATURE_AGE_MONTHS) {
      return maxSize;
    }
    if (ageMonths <= startAge) return startSize;
    const t = clamp(
      (ageMonths - startAge) / (MATURE_AGE_MONTHS - startAge),
      0,
      1,
    );
    return startSize + (maxSize - startSize) * t;
  }

  /** Inches gained per successful 12h growth tick, paced to hit max by age 3. */
  function growthIncrement(fish) {
    const maxSize = Number(fish.maxSizeInches);
    const startSize = growthStartSize(fish);
    const startAge = growthStartAgeMonths(fish);
    const spanMonths =
      startAge >= MATURE_AGE_MONTHS
        ? 7 // past mature when acquired: catch up over ~1 week of feeds
        : Math.max(1, MATURE_AGE_MONTHS - startAge);
    const ticks = (spanMonths * REAL_MS_PER_GAME_MONTH) / FEED_INTERVAL_MS;
    const delta = Math.max(0, maxSize - startSize);
    return Math.max(0.05, delta / Math.max(1, ticks));
  }

  function isInTank(fish) {
    return Boolean(fish && fish.aquariumId);
  }

  function feedProduct(productId) {
    return FEED_PRODUCTS.find((p) => p.id === productId) || null;
  }

  function bloodwormProduct(productId) {
    return BLOODWORM_PRODUCTS.find((p) => p.id === productId) || null;
  }

  function normalizeBloodwormPacks(inventory) {
    return Array.isArray(inventory && inventory.bloodwormPacks)
      ? inventory.bloodwormPacks
          .map((pack) => ({
            id: pack.id || uid("bw"),
            productId: pack.productId || "bloodworm_3",
            remainingUses: Math.max(0, Math.floor(Number(pack.remainingUses) || 0)),
            capacityUses:
              Math.max(
                0,
                Math.floor(
                  Number(pack.capacityUses) ||
                    Number(pack.remainingUses) ||
                    bloodwormProduct(pack.productId)?.uses ||
                    3,
                ),
              ),
            boughtAt: Number(pack.boughtAt) || nowMs(),
          }))
          .filter((pack) => pack.remainingUses > 0)
      : [];
  }

  function normalizeInventory(inventory) {
    const bags = Array.isArray(inventory && inventory.feedBags)
      ? inventory.feedBags
          .map((bag) => ({
            id: bag.id || uid(),
            productId: bag.productId || "feed_200",
            capacityGrams: Number(bag.capacityGrams) || Number(bag.remainingGrams) || 0,
            remainingGrams: roundHundredth(Math.max(0, Number(bag.remainingGrams) || 0)),
            boughtAt: Number(bag.boughtAt) || nowMs(),
          }))
          .filter((bag) => bag.remainingGrams > 0)
      : [];
    return {
      feedBags: bags,
      bloodwormPacks: normalizeBloodwormPacks(inventory),
    };
  }

  function totalFeedGrams(inventory) {
    return normalizeInventory(inventory).feedBags.reduce(
      (sum, bag) => sum + Number(bag.remainingGrams),
      0,
    );
  }

  function totalBloodwormUses(inventory) {
    return normalizeInventory(inventory).bloodwormPacks.reduce(
      (sum, pack) => sum + Number(pack.remainingUses),
      0,
    );
  }

  function createFeedBag(productId, at = nowMs()) {
    const product = feedProduct(productId);
    if (!product) return null;
    return {
      id: uid("bag"),
      productId: product.id,
      capacityGrams: product.grams,
      remainingGrams: product.grams,
      boughtAt: at,
    };
  }

  function createBloodwormPack(productId, at = nowMs()) {
    const product = bloodwormProduct(productId);
    if (!product) return null;
    return {
      id: uid("bw"),
      productId: product.id,
      remainingUses: product.uses,
      capacityUses: product.uses,
      boughtAt: at,
    };
  }

  function consumeFeedGrams(inventory, grams) {
    const need = roundHundredth(Math.max(0, Number(grams) || 0));
    const inv = normalizeInventory(inventory);
    if (need <= 0) return { ok: true, inventory: inv, consumed: 0 };
    if (totalFeedGrams(inv) + 1e-9 < need) {
      return { ok: false, inventory: inv, consumed: 0, error: "Not enough fish food." };
    }

    let left = need;
    const bags = [];
    inv.feedBags.forEach((bag) => {
      if (left <= 0) {
        bags.push(bag);
        return;
      }
      const take = Math.min(Number(bag.remainingGrams), left);
      const remaining = roundHundredth(Number(bag.remainingGrams) - take);
      left = roundHundredth(left - take);
      if (remaining > 0) bags.push({ ...bag, remainingGrams: remaining });
    });

    return {
      ok: true,
      inventory: { feedBags: bags, bloodwormPacks: inv.bloodwormPacks },
      consumed: need,
    };
  }

  function consumeBloodwormUse(inventory) {
    const inv = normalizeInventory(inventory);
    if (totalBloodwormUses(inv) < 1) {
      return {
        ok: false,
        inventory: inv,
        consumed: 0,
        error: "No Bloodworm Bites left. Buy a pack in Marketplace → Equipment.",
      };
    }
    let took = false;
    const packs = [];
    inv.bloodwormPacks.forEach((pack) => {
      if (took || Number(pack.remainingUses) <= 0) {
        if (Number(pack.remainingUses) > 0) packs.push(pack);
        return;
      }
      const remaining = Number(pack.remainingUses) - 1;
      took = true;
      if (remaining > 0) packs.push({ ...pack, remainingUses: remaining });
    });
    return {
      ok: true,
      inventory: { feedBags: inv.feedBags, bloodwormPacks: packs },
      consumed: 1,
    };
  }

  /** Snapshot food at a point in time (holding freezes depletion). */
  function foodAt(fish, at = nowMs()) {
    let foodGrams = Number(fish.foodGrams);
    let foodUpdatedAt = Number(fish.foodUpdatedAt);
    const entered = Number(fish.inventoryEnteredAt) || Number(fish.boughtAt) || at;

    if (!Number.isFinite(foodGrams)) {
      // Migrate old lastFedAt saves
      const lastFedAt = Number(fish.lastFedAt) || entered;
      if (isInTank(fish)) {
        const sinceFeed = Math.max(0, at - lastFedAt);
        foodGrams = clamp(FOOD_FULL_G - sinceFeed * FOOD_DEPLETE_PER_MS, 0, FOOD_FULL_G);
        foodUpdatedAt = at;
      } else {
        foodGrams = FOOD_FULL_G;
        foodUpdatedAt = entered;
      }
      return roundHundredth(foodGrams);
    }

    foodGrams = clamp(foodGrams, 0, FOOD_FULL_G);
    if (!isInTank(fish)) return roundHundredth(foodGrams);
    if (!Number.isFinite(foodUpdatedAt)) foodUpdatedAt = entered;
    const elapsed = Math.max(0, at - foodUpdatedAt);
    return roundHundredth(
      clamp(foodGrams - elapsed * FOOD_DEPLETE_PER_MS, 0, FOOD_FULL_G),
    );
  }

  function emptyAtTime(fish) {
    const foodGrams = Number(fish.foodGrams);
    const foodUpdatedAt = Number(fish.foodUpdatedAt);
    if (!isInTank(fish)) {
      if (Number.isFinite(foodGrams) && foodGrams <= 0) {
        return Number(fish.starvingSince) || foodUpdatedAt || nowMs();
      }
      return null;
    }
    if (!Number.isFinite(foodGrams) || !Number.isFinite(foodUpdatedAt)) return null;
    if (foodGrams <= 0) return Number(fish.starvingSince) || foodUpdatedAt;
    return foodUpdatedAt + foodGrams / FOOD_DEPLETE_PER_MS;
  }

  function healthFromFood(foodGrams, starvingSince, at = nowMs()) {
    const food = clamp(Number(foodGrams), 0, FOOD_FULL_G);
    if (food > 0) return roundTenth((food / FOOD_FULL_G) * 100);
    const since = Number(starvingSince) || at;
    const emptyFor = Math.max(0, at - since);
    if (emptyFor >= STARVE_MS) return 0;
    return roundTenth(clamp(100 * (1 - emptyFor / STARVE_MS), 0, 100));
  }

  /**
   * Commit current projected food into the fish snapshot (call on feed / tank moves / aging).
   */
  function commitFood(fish, at = nowMs()) {
    const entered = Number(fish.inventoryEnteredAt) || Number(fish.boughtAt) || at;
    let foodGrams = Number(fish.foodGrams);
    let foodUpdatedAt = Number(fish.foodUpdatedAt);

    if (!Number.isFinite(foodGrams)) {
      const lastFedAt = Number(fish.lastFedAt) || entered;
      if (isInTank(fish)) {
        const sinceFeed = Math.max(0, at - lastFedAt);
        foodGrams = clamp(FOOD_FULL_G - sinceFeed * FOOD_DEPLETE_PER_MS, 0, FOOD_FULL_G);
      } else {
        foodGrams = FOOD_FULL_G;
      }
      foodUpdatedAt = at;
    } else {
      foodGrams = foodAt(fish, at);
      foodUpdatedAt = at;
    }

    let starvingSince =
      fish.starvingSince == null ? null : Number(fish.starvingSince);
    if (foodGrams <= 0) {
      foodGrams = 0;
      if (!Number.isFinite(starvingSince)) {
        starvingSince = emptyAtTime({ ...fish, foodGrams: Number(fish.foodGrams), foodUpdatedAt: Number(fish.foodUpdatedAt) }) || at;
      }
    } else {
      starvingSince = null;
    }

    return {
      ...fish,
      foodGrams: roundHundredth(foodGrams),
      foodUpdatedAt,
      starvingSince,
      lastFedAt: foodUpdatedAt,
      health: healthFromFood(foodGrams, starvingSince, at),
    };
  }

  function ensureCareFields(fish, at = nowMs()) {
    const entered = Number(fish.inventoryEnteredAt) || Number(fish.boughtAt) || at;
    const stars = Math.max(1, Math.min(5, Number(fish.stars) || 1));
    let maxSizeInches = Number(fish.maxSizeInches);
    if (!Number.isFinite(maxSizeInches) || maxSizeInches <= 0) {
      maxSizeInches = rollMaxSize(stars);
    }
    let sizeInches = Number(fish.sizeInches);
    if (!Number.isFinite(sizeInches) || sizeInches <= 0) sizeInches = 1.5;
    sizeInches = roundTenth(Math.min(sizeInches, maxSizeInches));

    const lastGrowthAt = Number(fish.lastGrowthAt) || entered;
    const startSize = Number.isFinite(Number(fish.growthStartSize))
      ? Number(fish.growthStartSize)
      : fish.fromEgg || fish.hatchedAt
        ? HATCH_SIZE_INCHES
        : Number(fish.purchaseSizeInches) || sizeInches;
    const startAge = Number.isFinite(Number(fish.growthStartAgeMonths))
      ? Number(fish.growthStartAgeMonths)
      : Number(fish.ageMonthsAtEntry) || 0;

    let next = {
      ...fish,
      stars,
      sizeInches,
      maxSizeInches: roundTenth(maxSizeInches),
      lastGrowthAt,
      growthStartSize: roundTenth(startSize),
      growthStartAgeMonths: startAge,
    };

    if (!Number.isFinite(Number(next.foodGrams))) {
      next = commitFood(next, at);
    }

    const food = foodAt(next, at);
    let starvingSince =
      next.starvingSince == null ? null : Number(next.starvingSince);
    if (food <= 0) {
      if (!Number.isFinite(starvingSince)) {
        starvingSince = emptyAtTime(next) || at;
      }
    } else {
      starvingSince = null;
    }

    return {
      ...next,
      health: healthFromFood(food, starvingSince, at),
      starvingSince,
    };
  }

  function initOwnedCare(fish, at = nowMs()) {
    const stars = Math.max(1, Math.min(5, Number(fish.stars) || 1));
    const existingMax = Number(fish.maxSizeInches);
    const maxSizeInches =
      Number.isFinite(existingMax) && existingMax > 0
        ? roundTenth(existingMax)
        : rollMaxSize(stars);
    const shopSize = Number(fish.sizeInches);
    const sizeInches = roundTenth(
      Math.min(Number.isFinite(shopSize) ? shopSize : 1.5, maxSizeInches),
    );
    const growthStartSize = Number.isFinite(Number(fish.growthStartSize))
      ? roundTenth(Number(fish.growthStartSize))
      : sizeInches;
    const growthStartAgeMonths = Number.isFinite(Number(fish.growthStartAgeMonths))
      ? Number(fish.growthStartAgeMonths)
      : Number(fish.ageMonthsAtEntry) || 0;
    return {
      ...fish,
      sizeInches,
      maxSizeInches,
      growthStartSize,
      growthStartAgeMonths,
      lastGrowthAt: at,
      foodGrams: FOOD_FULL_G,
      foodUpdatedAt: at,
      starvingSince: null,
      health: 100,
      lastFedAt: at,
    };
  }

  function projectedFoodGrams(fish, at = nowMs()) {
    return foodAt(ensureCareFields(fish, at), at);
  }

  function foodPercent(fish, at = nowMs()) {
    return clamp((projectedFoodGrams(fish, at) / FOOD_FULL_G) * 100, 0, 100);
  }

  function foodBarHtml(fish, at = nowMs()) {
    const cared = ensureCareFields(fish, at);
    const pct = foodPercent(cared, at);
    const grams = projectedFoodGrams(cared, at);
    const paused = !isInTank(cared);
    const label = paused
      ? `Food ${grams}g (paused)`
      : `Food ${grams}g / ${FOOD_FULL_G}g`;
    return `
      <div class="food-bar" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}" aria-label="${label}">
        <div class="food-bar-track">
          <div class="food-bar-fill" style="width:${pct.toFixed(1)}%"></div>
        </div>
        <span class="food-bar-label">${label}</span>
      </div>
    `;
  }

  function gramsToFill(fish, at = nowMs()) {
    return roundHundredth(Math.max(0, FOOD_FULL_G - projectedFoodGrams(fish, at)));
  }

  /** Grams needed to top this fish's bar up to 24g (partial top-ups allowed). */
  function mealCostGrams(fish, at = nowMs()) {
    if (!fish) return FOOD_FULL_G;
    return gramsToFill(fish, at);
  }

  function feed(fish, inventory, at = nowMs()) {
    const cared = ensureCareFields(fish, at);
    if (!isInTank(cared)) {
      return {
        ok: false,
        fish: cared,
        inventory: normalizeInventory(inventory),
        consumed: 0,
        error: "Fish in holding cannot be fed. Move them into a tank first.",
      };
    }

    const meal = gramsToFill(cared, at);
    if (meal <= 0) {
      return {
        ok: false,
        fish: cared,
        inventory: normalizeInventory(inventory),
        consumed: 0,
        error: "Food bar is already full.",
      };
    }

    const used = consumeFeedGrams(inventory, meal);
    if (!used.ok) {
      return {
        ok: false,
        fish: cared,
        inventory: used.inventory,
        consumed: 0,
        error: used.error || `Need ${meal}g of fish food. Buy a bag in Equipment.`,
      };
    }

    const fed = {
      ...cared,
      foodGrams: FOOD_FULL_G,
      foodUpdatedAt: at,
      starvingSince: null,
      health: 100,
      lastFedAt: at,
    };

    return {
      ok: true,
      fish: fed,
      inventory: used.inventory,
      consumed: used.consumed,
      error: null,
    };
  }

  function feedStatus(fish, at = nowMs()) {
    const cared = ensureCareFields(fish, at);
    if (!isInTank(cared)) return "Paused in holding";
    const food = projectedFoodGrams(cared, at);
    if (food <= 0) {
      const since = Number(cared.starvingSince) || emptyAtTime(cared) || at;
      const leftMs = STARVE_MS - Math.max(0, at - since);
      if (leftMs <= 0) return "Starving";
      const days = Math.ceil(leftMs / (24 * 60 * 60 * 1000));
      return days <= 1 ? "Empty · ~1 day until death" : `Empty · ~${days} days until death`;
    }
    const hoursLeft = food / FOOD_DEPLETE_PER_MS / (60 * 60 * 1000);
    const h = Math.ceil(hoursLeft);
    return h <= 1 ? "Food lasting ~1h" : `Food lasting ~${h}h`;
  }

  function foodAtFromSnapshot(snapshot, at) {
    return foodAt(snapshot, at);
  }

  function applyCare(fish, at = nowMs(), options = {}) {
    const { tank = null } = options;
    if (fish && fish.lifeStage === "egg") {
      return { fish, died: null };
    }
    let cared = ensureCareFields(fish, at);
    const inTank = isInTank(cared);

    if (!inTank) {
      return { fish: cared, died: null };
    }

    const emptyAt = emptyAtTime(cared);
    if (
      projectedFoodGrams(cared, at) <= 0 &&
      Number.isFinite(emptyAt) &&
      at - emptyAt >= STARVE_MS
    ) {
      const dead = commitFood(cared, at);
      return {
        fish: null,
        died: {
          ...dead,
          diedAt: at,
          deathReason: "starvation",
          health: 0,
          foodGrams: 0,
        },
      };
    }

    // Stamp starvingSince once when the bar hits empty
    if (projectedFoodGrams(cared, at) <= 0 && !Number.isFinite(Number(cared.starvingSince))) {
      cared = {
        ...cared,
        starvingSince: emptyAt || at,
        foodGrams: 0,
        foodUpdatedAt: emptyAt || at,
      };
    }

    let size = Number(cared.sizeInches);
    const maxSize = Number(cared.maxSizeInches);
    let cursor = Number(cared.lastGrowthAt);
    const snapshot = { ...cared };
    const Aq = window.GKS_Aquariums;
    const Aging = window.GKS_Aging;
    const step = growthIncrement(cared);

    while (cursor + FEED_INTERVAL_MS <= at && size < maxSize - 1e-9) {
      const tickAt = cursor + FEED_INTERVAL_MS;
      const fedOk = foodAtFromSnapshot(snapshot, cursor) > 0;
      const waterOk = Aq && tank ? Aq.waterSupportsGrowth(tank, cursor) : false;
      // Grow only when fed and tank water quality still supports growth
      if (fedOk && waterOk) {
        const ageMonths = Aging
          ? Aging.ageMonthsAt(cared, tickAt)
          : growthStartAgeMonths(cared) +
            (tickAt - (Number(cared.inventoryEnteredAt) || tickAt)) /
              REAL_MS_PER_GAME_MONTH;
        const target = sizeTargetAtAge(cared, ageMonths);
        size = roundTenth(Math.min(maxSize, Math.min(target, size + step)));
      }
      cursor += FEED_INTERVAL_MS;
    }

    while (cursor + FEED_INTERVAL_MS <= at) {
      cursor += FEED_INTERVAL_MS;
    }

    const food = projectedFoodGrams(cared, at);
    cared = {
      ...cared,
      sizeInches: size,
      lastGrowthAt: cursor,
      health: healthFromFood(food, cared.starvingSince || emptyAt, at),
    };

    return { fish: cared, died: null };
  }

  function applyCareToOwned(owned, at = nowMs()) {
    const next = [];
    const died = [];
    (owned || []).forEach((raw) => {
      const result = applyCare(raw, at);
      if (result.fish) next.push(result.fish);
      else if (result.died) died.push(result.died);
    });
    return { owned: next, died };
  }

  window.GKS_Care = {
    FEED_INTERVAL_MS,
    STARVE_MS,
    GROWTH_PER_TICK,
    MATURE_AGE_MONTHS,
    FOOD_FULL_G,
    MAX_SIZE_BY_STARS,
    FEED_PRODUCTS,
    BLOODWORM_PRODUCTS,
    nowMs,
    rollMaxSize,
    parentSizeBias,
    sizeTargetAtAge,
    growthIncrement,
    ensureCareFields,
    initOwnedCare,
    commitFood,
    feed,
    feedStatus,
    foodPercent,
    foodBarHtml,
    projectedFoodGrams,
    gramsToFill,
    applyCare,
    applyCareToOwned,
    normalizeInventory,
    totalFeedGrams,
    totalBloodwormUses,
    createFeedBag,
    createBloodwormPack,
    consumeFeedGrams,
    consumeBloodwormUse,
    mealCostGrams,
    feedProduct,
    bloodwormProduct,
    isInTank,
  };
})();
