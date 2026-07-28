(() => {
  const HATCH_MS = 12 * 60 * 60 * 1000;
  const BREED_COOLDOWN_MS = 24 * 60 * 60 * 1000;
  /** Bloodworm Bites cut this fraction off the full cooldown (not stackable per rest). */
  const BLOODWORM_COOLDOWN_CUT = 0.025;
  const SPAWN_MIN = 4;
  const SPAWN_MAX = 10;
  const BABY_SIZE_INCHES = 0.5;

  function nowMs() {
    return window.GKS_ServerClock ? window.GKS_ServerClock.now() : Date.now();
  }

  function uid(prefix = "spawn") {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function rand() {
    return Math.random();
  }

  function isEgg(fish) {
    return Boolean(fish && fish.lifeStage === "egg");
  }

  function isJuvenile(fish, at = nowMs()) {
    if (isEgg(fish)) return true;
    const Aging = window.GKS_Aging;
    if (!Aging) return false;
    return Aging.ageMonthsAt(fish, at) < (window.GKS_Aquariums?.JUVENILE_MONTHS || 12);
  }

  function isBreedableAdult(fish, at = nowMs()) {
    if (!fish || isEgg(fish)) return false;
    if (fish.sex !== "Male" && fish.sex !== "Female") return false;
    const Aging = window.GKS_Aging;
    if (!Aging) return false;
    return Aging.ageMonthsAt(fish, at) >= (window.GKS_Aquariums?.JUVENILE_MONTHS || 12);
  }

  function breedCooldownRemainingMs(fish, at = nowMs()) {
    const last = Number(fish && fish.lastBredAt);
    if (!Number.isFinite(last) || last <= 0) return 0;
    return Math.max(0, last + BREED_COOLDOWN_MS - at);
  }

  function isOnBreedCooldown(fish, at = nowMs()) {
    return breedCooldownRemainingMs(fish, at) > 0;
  }

  function breedCooldownLabel(fish, at = nowMs()) {
    const ms = breedCooldownRemainingMs(fish, at);
    if (ms <= 0) return "";
    const hours = Math.ceil(ms / (60 * 60 * 1000));
    if (hours >= 24) return "Ready again in ~24h";
    if (hours <= 1) return "Ready again in ~1h";
    return `Ready again in ~${hours}h`;
  }

  function canTankHoldOccupant(tank, fish, at = nowMs()) {
    const Aq = window.GKS_Aquariums;
    if (!Aq || !tank || !fish) return false;
    const juvenile = isJuvenile(fish, at);
    if (Aq.isBreeder(tank)) return juvenile;
    return !juvenile;
  }

  function rollSpawnCount() {
    return SPAWN_MIN + Math.floor(rand() * (SPAWN_MAX - SPAWN_MIN + 1));
  }

  /**
   * Baby quality biased toward parent average.
   * High parents → much higher chance of 4–5★; low parents → mostly 1–2★.
   */
  function rollBabyStars(fatherStars, motherStars) {
    const avg = (Number(fatherStars) + Number(motherStars)) / 2;
    const weights = [0, 0, 0, 0, 0];
    for (let s = 1; s <= 5; s += 1) {
      const dist = Math.abs(s - avg);
      // Tight peak around average; still allows low/high tails
      let w = Math.exp(-(dist * dist) / (2 * 0.85 * 0.85));
      // Extra boost when both parents are high and target is high
      if (avg >= 4 && s >= 4) w *= 1.55;
      if (avg >= 4.5 && s === 5) w *= 1.35;
      if (avg <= 2 && s <= 2) w *= 1.4;
      if (avg <= 2 && s >= 4) w *= 0.35;
      weights[s - 1] = w;
    }
    const total = weights.reduce((a, b) => a + b, 0);
    let roll = rand() * total;
    for (let i = 0; i < 5; i += 1) {
      roll -= weights[i];
      if (roll <= 0) return i + 1;
    }
    return clamp(Math.round(avg), 1, 5);
  }

  function rollBabyColorway(fatherColor, motherColor) {
    return rand() < 0.5 ? fatherColor : motherColor;
  }

  function rollBabySex() {
    return rand() < 0.5 ? "Male" : "Female";
  }

  function createEgg({ father, mother, tankId, at = nowMs() }) {
    return {
      id: uid("egg"),
      lifeStage: "egg",
      breedId: father.breedId,
      breedName: father.breedName,
      fatherId: father.id,
      motherId: mother.id,
      fatherColorway: father.colorway,
      motherColorway: mother.colorway,
      fatherStars: father.stars,
      motherStars: mother.stars,
      fatherSizeInches: Number(father.sizeInches) || 0,
      motherSizeInches: Number(mother.sizeInches) || 0,
      fatherMaxSizeInches: Number(father.maxSizeInches) || Number(father.sizeInches) || 0,
      motherMaxSizeInches: Number(mother.maxSizeInches) || Number(mother.sizeInches) || 0,
      laidAt: at,
      hatchAt: at + HATCH_MS,
      aquariumId: tankId,
      sizeInches: BABY_SIZE_INCHES,
      sex: "Unknown",
      stars: 0,
      colorway: "Egg",
      ageMonthsAtEntry: 0,
      inventoryEnteredAt: at,
      boughtAt: at,
      paidPrice: 0,
      purchaseSizeInches: BABY_SIZE_INCHES,
      price: 0,
    };
  }

  function hatchEgg(egg, at = nowMs()) {
    const stars = rollBabyStars(egg.fatherStars, egg.motherStars);
    const colorway = rollBabyColorway(egg.fatherColorway, egg.motherColorway);
    const sex = rollBabySex();
    const Market = window.GKS_Marketplace;
    const Care = window.GKS_Care;

    const sizeBias = Care
      ? Care.parentSizeBias(
          {
            sizeInches: egg.fatherSizeInches,
            maxSizeInches: egg.fatherMaxSizeInches,
          },
          {
            sizeInches: egg.motherSizeInches,
            maxSizeInches: egg.motherMaxSizeInches,
          },
        )
      : 0.5;
    const maxSizeInches = Care
      ? Care.rollMaxSize(stars, { parentSizeBias: sizeBias })
      : 6;

    let baby = {
      id: egg.id,
      lifeStage: "fish",
      breedId: egg.breedId,
      breedName: egg.breedName,
      colorway,
      stars,
      sex,
      sizeInches: BABY_SIZE_INCHES,
      maxSizeInches,
      growthStartSize: BABY_SIZE_INCHES,
      growthStartAgeMonths: 0,
      ageMonthsAtEntry: 0,
      inventoryEnteredAt: at,
      boughtAt: at,
      aquariumId: egg.aquariumId || null,
      fatherId: egg.fatherId,
      motherId: egg.motherId,
      hatchedAt: at,
      fromEgg: true,
    };

    if (Care) {
      baby = Care.initOwnedCare(baby, at);
      baby.sizeInches = Math.min(BABY_SIZE_INCHES, baby.maxSizeInches);
      baby.growthStartSize = BABY_SIZE_INCHES;
      baby.growthStartAgeMonths = 0;
    }

    const value =
      Market && Market.hatchValue
        ? Market.hatchValue(baby)
        : Market && Market.priceFor
          ? Market.priceFor({
              breedId: baby.breedId,
              stars: baby.stars,
              sizeInches: baby.maxSizeInches || 4,
            })
          : 5;
    baby.paidPrice = value;
    baby.purchaseSizeInches = baby.sizeInches;
    baby.price = value;

    return baby;
  }

  function canBreedPair(father, mother, at = nowMs()) {
    if (!isBreedableAdult(father, at) || father.sex !== "Male") {
      return { ok: false, error: "Select an adult male." };
    }
    if (!isBreedableAdult(mother, at) || mother.sex !== "Female") {
      return { ok: false, error: "Select an adult female." };
    }
    if (father.id === mother.id) {
      return { ok: false, error: "Pick two different fish." };
    }
    if (father.breedId !== mother.breedId) {
      return { ok: false, error: "Parents must be the same breed." };
    }
    if (isOnBreedCooldown(father, at)) {
      return {
        ok: false,
        error: `Male is resting — ${breedCooldownLabel(father, at).replace(/^Ready again /, "ready ")}.`,
      };
    }
    if (isOnBreedCooldown(mother, at)) {
      return {
        ok: false,
        error: `Female is resting — ${breedCooldownLabel(mother, at).replace(/^Ready again /, "ready ")}.`,
      };
    }
    return { ok: true };
  }

  function applyBloodwormBites(state, fishId, at = nowMs()) {
    const fish = (state.owned || []).find((f) => f.id === fishId);
    if (!fish) return { ok: false, error: "Fish not found." };
    if (!isOnBreedCooldown(fish, at)) {
      return {
        ok: false,
        error: "Bloodworm Bites only work on fish resting after breeding.",
      };
    }
    if (fish.bloodwormBreedBoostUsed) {
      return {
        ok: false,
        error: "Already used Bloodworm Bites on this fish during this rest.",
      };
    }

    const Care = window.GKS_Care;
    if (!Care) return { ok: false, error: "Inventory unavailable." };
    const used = Care.consumeBloodwormUse(state.inventory);
    if (!used.ok) {
      return { ok: false, error: used.error || "No Bloodworm Bites left." };
    }

    const cutMs = BREED_COOLDOWN_MS * BLOODWORM_COOLDOWN_CUT;
    const nextFish = {
      ...fish,
      lastBredAt: Number(fish.lastBredAt) - cutMs,
      bloodwormBreedBoostUsed: true,
    };

    return {
      ok: true,
      cutMs,
      fish: nextFish,
      inventory: used.inventory,
      state: {
        ...state,
        inventory: used.inventory,
        owned: state.owned.map((f) => (f.id === fishId ? nextFish : f)),
      },
    };
  }

  function findBreederWithSpace(state, slotsNeeded) {
    const Aq = window.GKS_Aquariums;
    return (
      (state.aquariums || []).find((tank) => {
        if (!Aq.isBreeder(tank) || !Aq.isUsable(tank)) return false;
        const used = (tank.fishIds || []).length;
        return used + slotsNeeded <= Number(tank.capacity);
      }) || null
    );
  }

  function ownedBreeders(state) {
    const Aq = window.GKS_Aquariums;
    return (state.aquariums || []).filter((t) => Aq.isBreeder(t) && Aq.isUsable(t));
  }

  function enrichEggParentSizes(egg, owned) {
    if (
      Number(egg.fatherSizeInches) > 0 &&
      Number(egg.motherSizeInches) > 0
    ) {
      return egg;
    }
    const father = (owned || []).find((f) => f.id === egg.fatherId);
    const mother = (owned || []).find((f) => f.id === egg.motherId);
    return {
      ...egg,
      fatherSizeInches:
        Number(egg.fatherSizeInches) || Number(father && father.sizeInches) || 0,
      motherSizeInches:
        Number(egg.motherSizeInches) || Number(mother && mother.sizeInches) || 0,
      fatherMaxSizeInches:
        Number(egg.fatherMaxSizeInches) ||
        Number(father && father.maxSizeInches) ||
        Number(father && father.sizeInches) ||
        0,
      motherMaxSizeInches:
        Number(egg.motherMaxSizeInches) ||
        Number(mother && mother.maxSizeInches) ||
        Number(mother && mother.sizeInches) ||
        0,
    };
  }

  function hatchReadyEggs(owned, at = nowMs()) {
    const hatched = [];
    const next = (owned || []).map((fish) => {
      if (!isEgg(fish)) return fish;
      if (at < Number(fish.hatchAt)) return fish;
      const baby = hatchEgg(enrichEggParentSizes(fish, owned), at);
      hatched.push(baby);
      return baby;
    });
    return { owned: next, hatched };
  }

  /** Move fish that aged out of juvenile from breeder tanks into holding. */
  function graduateFromBreeders(state, at = nowMs()) {
    const Aq = window.GKS_Aquariums;
    const Aging = window.GKS_Aging;
    const graduated = [];
    let owned = state.owned.map((fish) => {
      if (isEgg(fish) || !fish.aquariumId) return fish;
      const tank = state.aquariums.find((t) => t.id === fish.aquariumId);
      if (!tank || !Aq.isBreeder(tank)) return fish;
      if (Aging.ageMonthsAt(fish, at) < Aq.JUVENILE_MONTHS) return fish;
      graduated.push(fish);
      return { ...fish, aquariumId: null };
    });

    const aquariums = state.aquariums.map((tank) => {
      if (!Aq.isBreeder(tank)) return tank;
      const keep = new Set(
        owned.filter((f) => f.aquariumId === tank.id).map((f) => f.id),
      );
      return { ...tank, fishIds: tank.fishIds.filter((id) => keep.has(id)) };
    });

    return {
      state: { ...state, owned, aquariums },
      graduated,
    };
  }

  function hoursUntilHatch(egg, at = nowMs()) {
    return Math.max(0, (Number(egg.hatchAt) - at) / (60 * 60 * 1000));
  }

  function eggStatus(egg, at = nowMs()) {
    const h = hoursUntilHatch(egg, at);
    if (h <= 0) return "Hatching…";
    const rounded = Math.ceil(h);
    return rounded <= 1 ? "Hatches in ~1h" : `Hatches in ~${rounded}h`;
  }

  window.GKS_Breeding = {
    HATCH_MS,
    BREED_COOLDOWN_MS,
    BLOODWORM_COOLDOWN_CUT,
    SPAWN_MIN,
    SPAWN_MAX,
    BABY_SIZE_INCHES,
    nowMs,
    isEgg,
    isJuvenile,
    isBreedableAdult,
    breedCooldownRemainingMs,
    isOnBreedCooldown,
    breedCooldownLabel,
    canTankHoldOccupant,
    rollSpawnCount,
    rollBabyStars,
    rollBabyColorway,
    createEgg,
    hatchEgg,
    canBreedPair,
    applyBloodwormBites,
    findBreederWithSpace,
    ownedBreeders,
    hatchReadyEggs,
    graduateFromBreeders,
    hoursUntilHatch,
    eggStatus,
  };
})();
