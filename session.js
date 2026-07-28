(() => {
  const TOKEN_KEY = "gks-auth-token";
  const STARTING_CASH = 500;

  function marketplace() {
    return window.GKS_Marketplace;
  }

  function aging() {
    return window.GKS_Aging;
  }

  function aquariums() {
    return window.GKS_Aquariums;
  }

  function defaultInventory(now = aquariums().nowMs()) {
    const Care = window.GKS_Care;
    if (!Care) return { feedBags: [], bloodwormPacks: [] };
    // Starter bag so new keepers can feed before shopping
    const starter = Care.createFeedBag("feed_200", now);
    return Care.normalizeInventory({
      feedBags: starter ? [starter] : [],
      bloodwormPacks: [],
    });
  }

  function defaultState() {
    const now = aquariums().nowMs();
    return {
      money: STARTING_CASH,
      owned: [],
      aquariums: [aquariums().createStarterAquarium(now)],
      inventory: defaultInventory(now),
      shop: {
        listings: marketplace().generateStock(),
        resetAt: marketplace().nextResetAt(now),
      },
    };
  }

  function normalizeSave(save) {
    const base = defaultState();
    if (!save || typeof save !== "object") return base;
    const now = aquariums().nowMs();
    const A = aquariums();
    const Aging = aging();
    const Care = window.GKS_Care;

    let tanks = Array.isArray(save.aquariums)
      ? save.aquariums.map((t) => A.migrateAquarium(t, now))
      : [];

    // Keep only usable tanks; if none left, grant the 12-year-old starter 30g.
    tanks = tanks.filter((t) => A.isUsable(t, now));
    if (!tanks.length) {
      tanks = [A.createStarterAquarium(now)];
    }

    const owned = (Array.isArray(save.owned) ? save.owned : []).map((fish) => {
      const migrated = Aging.migrateOwnedFish(fish, now);
      return {
        ...migrated,
        aquariumId: migrated.aquariumId || null,
      };
    });

    // Legacy saves with no inventory field get one starter bag once.
    // Saves that already have inventory (even empty) are left alone — do not refill.
    let inventory;
    if (!Object.prototype.hasOwnProperty.call(save, "inventory")) {
      inventory = defaultInventory(now);
    } else {
      inventory = Care
        ? Care.normalizeInventory(save.inventory)
        : { feedBags: [], bloodwormPacks: [] };
    }

    return {
      money: Number.isFinite(Number(save.money)) ? Number(save.money) : STARTING_CASH,
      owned,
      aquariums: tanks,
      inventory,
      shop:
        save.shop && Array.isArray(save.shop.listings)
          ? {
              listings: save.shop.listings,
              resetAt: Number(save.shop.resetAt) || marketplace().nextResetAt(now),
            }
          : base.shop,
    };
  }

  function apiFactory(getToken) {
    return async function api(pathname, options = {}) {
      const token = getToken();
      const headers = {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      };
      if (token) headers.Authorization = `Bearer ${token}`;

      let response;
      try {
        response = await fetch(pathname, {
          ...options,
          headers,
        });
      } catch {
        throw new Error(window.GKS_SITE.serverUnreachableMessage());
      }

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Request failed.");
      }
      return data;
    };
  }

  function openCapacity(state) {
    const A = aquariums();
    return (state.aquariums || []).reduce((sum, tank) => {
      if (!A.isUsable(tank) || A.isBreeder(tank)) return sum;
      const used = (tank.fishIds || []).length;
      return sum + Math.max(0, Number(tank.capacity) - used);
    }, 0);
  }

  function findTankWithSpace(state) {
    const A = aquariums();
    return (
      (state.aquariums || []).find((tank) => {
        if (!A.isUsable(tank) || A.isBreeder(tank)) return false;
        return (tank.fishIds || []).length < Number(tank.capacity);
      }) || null
    );
  }

  function placeFishInTank(state, fish, tankId) {
    const result = assignFishToTank(
      {
        ...state,
        owned: state.owned.some((f) => f.id === fish.id)
          ? state.owned
          : [...state.owned, fish],
      },
      fish.id,
      tankId,
    );
    return result;
  }

  /** Apply hatching, fish + aquarium aging, graduate adults from breeders. */
  function processWorldAging(state) {
    const now = aquariums().nowMs();
    const Aging = aging();
    const A = aquariums();
    const Breeding = window.GKS_Breeding;

    let working = state;
    let hatched = [];
    let graduated = [];

    if (Breeding) {
      const hatchResult = Breeding.hatchReadyEggs(working.owned, now);
      working = { ...working, owned: hatchResult.owned };
      hatched = hatchResult.hatched;
      // Keep tank fishIds in sync for newly hatched (same ids usually)
      working = {
        ...working,
        aquariums: working.aquariums.map((tank) => {
          const ids = working.owned
            .filter((f) => f.aquariumId === tank.id)
            .map((f) => f.id);
          const merged = [...new Set([...(tank.fishIds || []), ...ids])].filter((id) =>
            working.owned.some((f) => f.id === id && f.aquariumId === tank.id),
          );
          return { ...tank, fishIds: merged };
        }),
      };
    }

    const fishResult = Aging.applyAging(working.owned, now, working.aquariums);
    const tankResult = A.applyAging(working.aquariums, now);

    const released = new Set(tankResult.releasedFishIds);
    const Care = window.GKS_Care;
    let owned = fishResult.owned.map((fish) => {
      const shouldHold =
        (fish.aquariumId && released.has(fish.id)) ||
        (fish.aquariumId &&
          !tankResult.aquariums.some((t) => t.id === fish.aquariumId));
      if (!shouldHold) return fish;
      let synced = fish;
      if (Care && fish.lifeStage !== "egg") {
        synced = Care.ensureCareFields(fish, now);
      }
      return { ...synced, aquariumId: null, foodUpdatedAt: now };
    });

    const ownedIds = new Set(owned.map((f) => f.id));
    let tanks = tankResult.aquariums.map((tank) => ({
      ...tank,
      fishIds: tank.fishIds.filter((id) => ownedIds.has(id)),
    }));

    working = { ...working, owned, aquariums: tanks };

    if (Breeding) {
      const grad = Breeding.graduateFromBreeders(working, now);
      working = grad.state;
      graduated = grad.graduated;
    }

    if (!working.inventory) {
      working = { ...working, inventory: { feedBags: [], bloodwormPacks: [] } };
    }

    return {
      state: working,
      diedFish: fishResult.died,
      expiredTanks: tankResult.expired,
      hatched,
      graduated,
    };
  }

  function unassignedFish(state) {
    return state.owned.filter((f) => !f.aquariumId);
  }

  function fishInTank(state, tankId) {
    return state.owned.filter((f) => f.aquariumId === tankId);
  }

  function syncOwnedFish(fish, at = aquariums().nowMs()) {
    const Care = window.GKS_Care;
    const Aging = aging();
    let next = Aging.migrateOwnedFish(fish, at);
    if (Care && next.lifeStage !== "egg") {
      next = Care.commitFood(Care.ensureCareFields(next, at), at);
    }
    return next;
  }

  function assignFishToTank(state, fishId, tankId) {
    const tank = state.aquariums.find((t) => t.id === tankId);
    const fish = state.owned.find((f) => f.id === fishId);
    if (!tank || !fish) return { ok: false, error: "Not found." };
    if (!aquariums().isUsable(tank)) {
      return { ok: false, error: "That aquarium is no longer usable." };
    }

    const Breeding = window.GKS_Breeding;
    const now = aquariums().nowMs();
    if (Breeding && !Breeding.canTankHoldOccupant(tank, fish, now)) {
      if (aquariums().isBreeder(tank)) {
        return {
          ok: false,
          error: "Breeder tanks only hold eggs and fish under 1 year old.",
        };
      }
      return {
        ok: false,
        error: "Display tanks only hold adult fish (1 year+). Use a breeder for babies.",
      };
    }

    const current = tank.fishIds.filter((id) => id !== fishId);
    if (current.length >= tank.capacity) {
      return { ok: false, error: "Aquarium is at capacity." };
    }

    const synced = syncOwnedFish(fish, now);

    const aquariumsNext = state.aquariums.map((t) => {
      let fishIds = t.fishIds.filter((id) => id !== fishId);
      if (t.id === tankId && !fishIds.includes(fishId)) {
        fishIds = [...fishIds, fishId];
      }
      return { ...t, fishIds };
    });

    const owned = state.owned.map((f) =>
      f.id === fishId
        ? { ...synced, aquariumId: tankId, foodUpdatedAt: now }
        : f,
    );

    return {
      ok: true,
      state: { ...state, owned, aquariums: aquariumsNext },
    };
  }

  function removeFishFromTank(state, fishId) {
    const now = aquariums().nowMs();
    const owned = state.owned.map((f) => {
      if (f.id !== fishId) return f;
      const synced = syncOwnedFish(f, now);
      return { ...synced, aquariumId: null, foodUpdatedAt: now };
    });
    const aquariumsNext = state.aquariums.map((t) => ({
      ...t,
      fishIds: t.fishIds.filter((id) => id !== fishId),
    }));
    return { ok: true, state: { ...state, owned, aquariums: aquariumsNext } };
  }

  /** Sell an owned fish for current resale value. */
  function sellFish(state, fishId, at = aquariums().nowMs()) {
    const fish = state.owned.find((f) => f.id === fishId);
    if (!fish) return { ok: false, error: "Fish not found." };
    if (fish.lifeStage === "egg") {
      return { ok: false, error: "Eggs cannot be sold. Wait for them to hatch." };
    }

    const Market = marketplace();
    const value = Market.resaleValue(fish, at);
    const cleared = removeFishFromTank(state, fishId);
    const nextOwned = cleared.state.owned.filter((f) => f.id !== fishId);

    return {
      ok: true,
      value,
      fish,
      state: {
        ...cleared.state,
        owned: nextOwned,
        money: Number(cleared.state.money) + value,
      },
    };
  }

  /** Breed adult male + female of same breed into a breeder tank. */
  function breedFish(state, fatherId, motherId, at = aquariums().nowMs()) {
    const Breeding = window.GKS_Breeding;
    if (!Breeding) return { ok: false, error: "Breeding system unavailable." };

    const father = state.owned.find((f) => f.id === fatherId);
    const mother = state.owned.find((f) => f.id === motherId);
    const pair = Breeding.canBreedPair(father, mother, at);
    if (!pair.ok) return pair;

    const breeders = Breeding.ownedBreeders(state);
    if (!breeders.length) {
      return {
        ok: false,
        error: "You need a breeder tank. Buy one in Marketplace → Equipment.",
      };
    }

    const count = Breeding.rollSpawnCount();
    const tank = Breeding.findBreederWithSpace(state, count);
    if (!tank) {
      return {
        ok: false,
        error: `Need ${count} open breeder slots for this spawn. Free space or buy a larger breeder.`,
      };
    }

    const eggs = [];
    for (let i = 0; i < count; i += 1) {
      eggs.push(Breeding.createEgg({ father, mother, tankId: tank.id, at }));
    }

    const eggIds = eggs.map((e) => e.id);
    const aquariumsNext = state.aquariums.map((t) => {
      if (t.id !== tank.id) return t;
      return { ...t, fishIds: [...t.fishIds, ...eggIds] };
    });

    const ownedNext = state.owned.map((fish) => {
      if (fish.id === father.id || fish.id === mother.id) {
        return { ...fish, lastBredAt: at, bloodwormBreedBoostUsed: false };
      }
      return fish;
    });

    return {
      ok: true,
      count,
      tank,
      eggs,
      state: {
        ...state,
        owned: [...ownedNext, ...eggs],
        aquariums: aquariumsNext,
      },
    };
  }

  /** Pay $1/gallon and reset tank water quality to 100%. */
  function changeTankWater(state, tankId, at = aquariums().nowMs()) {
    const A = aquariums();
    const tank = state.aquariums.find((t) => t.id === tankId);
    if (!tank) return { ok: false, error: "Aquarium not found." };
    if (!A.isUsable(tank, at)) {
      return { ok: false, error: "That aquarium is no longer usable." };
    }

    const cost = A.waterChangeCost(tank);
    if (Number(state.money) < cost) {
      return { ok: false, error: `Need $${cost} for a water change.` };
    }

    const refreshed = A.performWaterChange(tank, at);
    return {
      ok: true,
      cost,
      state: {
        ...state,
        money: Number(state.money) - cost,
        aquariums: state.aquariums.map((t) => (t.id === tankId ? refreshed : t)),
      },
    };
  }

  window.GKS_Session = {
    TOKEN_KEY,
    STARTING_CASH,
    defaultState,
    normalizeSave,
    apiFactory,
    processWorldAging,
    openCapacity,
    findTankWithSpace,
    placeFishInTank,
    unassignedFish,
    fishInTank,
    assignFishToTank,
    removeFishFromTank,
    sellFish,
    changeTankWater,
    breedFish,
  };
})();
