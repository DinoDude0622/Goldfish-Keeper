(() => {
  const MAX_AGE_YEARS = 15;
  const MAX_AGE_MONTHS = MAX_AGE_YEARS * 12;
  const REAL_MS_PER_GAME_MONTH = 24 * 60 * 60 * 1000;

  function nowMs() {
    return window.GKS_ServerClock ? window.GKS_ServerClock.now() : Date.now();
  }

  function shopAgeMonths(fish) {
    const years = Number(fish.ageYears);
    if (Number.isFinite(years)) return Math.max(0, years) * 12;
    if (Number.isFinite(Number(fish.ageMonthsAtEntry))) {
      return Math.max(0, Number(fish.ageMonthsAtEntry));
    }
    return 12;
  }

  /** Freeze shop age and start inventory aging from server time. */
  function enterInventory(fish, at = nowMs()) {
    const ageMonthsAtEntry = shopAgeMonths(fish);
    const Market = window.GKS_Marketplace;
    let owned = {
      ...fish,
      sold: undefined,
      ageYears: undefined,
      ageMonthsAtEntry,
      inventoryEnteredAt: at,
      boughtAt: at,
      lifeStage: "fish",
    };
    if (Market && Market.attachPurchaseValue) {
      owned = Market.attachPurchaseValue(owned);
    } else {
      owned.paidPrice = Number(owned.price) || 0;
      owned.purchaseSizeInches = Number(owned.sizeInches) || 1.5;
    }
    if (window.GKS_Care) {
      owned = window.GKS_Care.initOwnedCare(owned, at);
    }
    return owned;
  }

  function migrateOwnedFish(fish, at = nowMs()) {
    let owned = fish;
    if (
      !(
        Number.isFinite(Number(fish.inventoryEnteredAt)) &&
        Number.isFinite(Number(fish.ageMonthsAtEntry))
      )
    ) {
      const entered = Number(fish.boughtAt) || at;
      owned = {
        ...fish,
        ageMonthsAtEntry: shopAgeMonths(fish),
        inventoryEnteredAt: entered,
        boughtAt: entered,
      };
    }
    if (!Number.isFinite(Number(owned.paidPrice))) {
      owned = {
        ...owned,
        paidPrice: Number(owned.price) || 0,
      };
    }
    if (!Number.isFinite(Number(owned.purchaseSizeInches))) {
      owned = {
        ...owned,
        purchaseSizeInches: Number(owned.sizeInches) || 1.5,
      };
    }
    if (window.GKS_Care) {
      owned = window.GKS_Care.ensureCareFields(owned, at);
    }
    if (!owned.lifeStage) {
      owned = { ...owned, lifeStage: "fish" };
    }
    return owned;
  }

  function ageMonthsAt(fish, at = nowMs()) {
    if (fish && fish.lifeStage === "egg") return 0;
    const owned = migrateOwnedFish(fish, at);
    const elapsed = Math.max(0, at - Number(owned.inventoryEnteredAt));
    return Number(owned.ageMonthsAtEntry) + elapsed / REAL_MS_PER_GAME_MONTH;
  }

  function isAlive(fish, at = nowMs()) {
    if (fish && fish.lifeStage === "egg") return true;
    if (ageMonthsAt(fish, at) >= MAX_AGE_MONTHS) return false;
    if (window.GKS_Care) {
      const cared = window.GKS_Care.ensureCareFields(fish, at);
      if (
        Number(cared.foodGrams) <= 0 &&
        Number.isFinite(Number(cared.starvingSince)) &&
        at - Number(cared.starvingSince) >= window.GKS_Care.STARVE_MS
      ) {
        return false;
      }
    }
    return true;
  }

  function formatAge(months) {
    const clamped = Math.max(0, months);
    const totalMonths = Math.floor(clamped);
    const years = Math.floor(totalMonths / 12);
    const mo = totalMonths % 12;
    if (years <= 0) return `${mo} mo`;
    if (mo === 0) return `${years} yr`;
    return `${years} yr ${mo} mo`;
  }

  function lifespanLabel() {
    return `${MAX_AGE_YEARS} yr`;
  }

  /**
   * Returns { owned, died } after applying offline/online aging + care.
   * aquariumsList is used for water-quality growth gating.
   */
  function applyAging(owned, at = nowMs(), aquariumsList = []) {
    const tanks = aquariumsList || [];
    const next = [];
    const died = [];
    (owned || []).forEach((fish) => {
      const migrated = migrateOwnedFish(fish, at);
      if (migrated.lifeStage === "egg") {
        next.push(migrated);
        return;
      }
      if (ageMonthsAt(migrated, at) >= MAX_AGE_MONTHS) {
        died.push({
          ...migrated,
          diedAt: at,
          deathReason: "old_age",
          finalAgeMonths: ageMonthsAt(migrated, at),
        });
        return;
      }
      if (window.GKS_Care) {
        const tank = migrated.aquariumId
          ? tanks.find((t) => t.id === migrated.aquariumId) || null
          : null;
        const result = window.GKS_Care.applyCare(migrated, at, { tank });
        if (result.died) {
          died.push(result.died);
          return;
        }
        next.push(result.fish);
        return;
      }
      next.push(migrated);
    });
    return { owned: next, died };
  }

  window.GKS_Aging = {
    MAX_AGE_YEARS,
    MAX_AGE_MONTHS,
    REAL_MS_PER_GAME_MONTH,
    nowMs,
    enterInventory,
    migrateOwnedFish,
    ageMonthsAt,
    isAlive,
    formatAge,
    lifespanLabel,
    applyAging,
    shopAgeMonths,
  };
})();
