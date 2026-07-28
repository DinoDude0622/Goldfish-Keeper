(() => {
  const MAX_AGE_YEARS = 20;
  const MAX_AGE_MONTHS = MAX_AGE_YEARS * 12;
  const STARTER_AGE_YEARS = 12;
  const REAL_MS_PER_GAME_MONTH = 24 * 60 * 60 * 1000;
  const WATER_CHANGE_MS = 48 * 60 * 60 * 1000;
  const WATER_FULL = 100;
  const WATER_DEPLETE_PER_MS = WATER_FULL / WATER_CHANGE_MS;
  const WATER_CHANGE_COST_PER_GALLON = 1;
  const JUVENILE_MONTHS = 12;

  /** Display tanks — adult fish only. */
  const SIZES = [
    { sizeGallons: 30, capacity: 3, price: 300, tankKind: "display" },
    { sizeGallons: 50, capacity: 6, price: 500, tankKind: "display" },
    { sizeGallons: 75, capacity: 10, price: 750, tankKind: "display" },
    { sizeGallons: 120, capacity: 15, price: 1250, tankKind: "display" },
  ];

  /** Breeder tanks — eggs + fish under 1 year only. */
  const BREEDER_SIZES = [
    { sizeGallons: 20, capacity: 20, price: 220, tankKind: "breeder" },
    { sizeGallons: 40, capacity: 40, price: 420, tankKind: "breeder" },
  ];

  const ALL_SIZES = [...SIZES, ...BREEDER_SIZES];

  const PRICE_BY_GALLONS = {
    20: 220,
    30: 300,
    40: 420,
    50: 500,
    75: 750,
    120: 1250,
  };

  function nowMs() {
    return window.GKS_ServerClock ? window.GKS_ServerClock.now() : Date.now();
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function roundTenth(n) {
    return Math.round(n * 10) / 10;
  }

  function uid(prefix = "tank") {
    return `${prefix}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
  }

  function specFor(gallons) {
    return ALL_SIZES.find((s) => s.sizeGallons === Number(gallons)) || null;
  }

  function priceForGallons(gallons) {
    const g = Number(gallons);
    if (PRICE_BY_GALLONS[g] != null) return PRICE_BY_GALLONS[g];
    const spec = specFor(g);
    return spec ? spec.price : 0;
  }

  function isBreeder(tank) {
    if (!tank) return false;
    if (tank.tankKind === "breeder") return true;
    const spec = specFor(tank.sizeGallons);
    return Boolean(spec && spec.tankKind === "breeder");
  }

  function isDisplayTank(tank) {
    return !isBreeder(tank);
  }

  function waterChangeCost(tankOrGallons) {
    const gallons =
      typeof tankOrGallons === "object"
        ? Number(tankOrGallons.sizeGallons)
        : Number(tankOrGallons);
    return Math.max(0, Math.round(gallons * WATER_CHANGE_COST_PER_GALLON));
  }

  function aquariumListings() {
    return SIZES.map((spec) => ({
      id: `equip_aq_${spec.sizeGallons}`,
      kind: "aquarium",
      tankKind: "display",
      name: `${spec.sizeGallons} Gallon Aquarium`,
      sizeGallons: spec.sizeGallons,
      capacity: spec.capacity,
      ageYears: 0,
      price: PRICE_BY_GALLONS[spec.sizeGallons],
      description: `Display tank · up to ${spec.capacity} adult fish · ${MAX_AGE_YEARS} yr lifespan · $${PRICE_BY_GALLONS[spec.sizeGallons]}`,
    }));
  }

  function breederListings() {
    return BREEDER_SIZES.map((spec) => ({
      id: `equip_br_${spec.sizeGallons}`,
      kind: "aquarium",
      tankKind: "breeder",
      name: `${spec.sizeGallons} Gallon Breeder`,
      sizeGallons: spec.sizeGallons,
      capacity: spec.capacity,
      ageYears: 0,
      price: PRICE_BY_GALLONS[spec.sizeGallons],
      description: `Breeding tank · holds ${spec.capacity} eggs/babies under 1 yr · $${PRICE_BY_GALLONS[spec.sizeGallons]}`,
    }));
  }

  function feedListings() {
    const Care = window.GKS_Care;
    if (!Care) return [];
    return Care.FEED_PRODUCTS.map((product) => ({ ...product }));
  }

  function bloodwormListings() {
    const Care = window.GKS_Care;
    if (!Care) return [];
    return Care.BLOODWORM_PRODUCTS.map((product) => ({ ...product }));
  }

  function equipmentListings() {
    return [
      ...aquariumListings(),
      ...breederListings(),
      ...feedListings(),
      ...bloodwormListings(),
    ];
  }

  function createAquarium({
    sizeGallons,
    ageMonthsAtEntry = 0,
    at = nowMs(),
    isStarter = false,
    pricePaid = 0,
    tankKind,
  }) {
    const spec = specFor(sizeGallons);
    if (!spec) throw new Error("Invalid aquarium size");
    const kind = tankKind || spec.tankKind || "display";
    return {
      id: uid(isStarter ? "tank_starter" : kind === "breeder" ? "breeder" : "tank"),
      sizeGallons: spec.sizeGallons,
      capacity: spec.capacity,
      ageMonthsAtEntry,
      inventoryEnteredAt: at,
      fishIds: [],
      isStarter: Boolean(isStarter),
      pricePaid,
      tankKind: kind,
      waterQuality: WATER_FULL,
      waterUpdatedAt: at,
    };
  }

  function createStarterAquarium(at = nowMs()) {
    return createAquarium({
      sizeGallons: 30,
      ageMonthsAtEntry: STARTER_AGE_YEARS * 12,
      at,
      isStarter: true,
      pricePaid: 0,
      tankKind: "display",
    });
  }

  function createPurchasedAquarium(sizeGallons, at = nowMs()) {
    const spec = specFor(sizeGallons);
    const price = priceForGallons(sizeGallons);
    return createAquarium({
      sizeGallons,
      ageMonthsAtEntry: 0,
      at,
      isStarter: false,
      pricePaid: price,
      tankKind: spec ? spec.tankKind : "display",
    });
  }

  function migrateAquarium(tank, at = nowMs()) {
    const spec =
      specFor(Number(tank.sizeGallons)) ||
      { sizeGallons: 30, capacity: 3, price: 300, tankKind: "display" };
    let ageMonthsAtEntry = Number.isFinite(Number(tank.ageMonthsAtEntry))
      ? Number(tank.ageMonthsAtEntry)
      : 0;

    if (tank.isStarter && ageMonthsAtEntry >= MAX_AGE_MONTHS) {
      ageMonthsAtEntry = STARTER_AGE_YEARS * 12;
    }

    const entered = Number(tank.inventoryEnteredAt) || at;
    let waterQuality = Number(tank.waterQuality);
    let waterUpdatedAt = Number(tank.waterUpdatedAt);
    if (!Number.isFinite(waterQuality)) waterQuality = WATER_FULL;
    if (!Number.isFinite(waterUpdatedAt)) waterUpdatedAt = entered;

    const tankKind =
      tank.tankKind === "breeder" || tank.tankKind === "display"
        ? tank.tankKind
        : spec.tankKind || "display";

    return {
      id: tank.id || uid(),
      sizeGallons: spec.sizeGallons,
      capacity: Number(tank.capacity) || spec.capacity,
      ageMonthsAtEntry,
      inventoryEnteredAt: entered,
      fishIds: Array.isArray(tank.fishIds) ? tank.fishIds.filter(Boolean) : [],
      isStarter: Boolean(tank.isStarter),
      pricePaid: Number(tank.pricePaid) || 0,
      tankKind,
      waterQuality: clamp(waterQuality, 0, WATER_FULL),
      waterUpdatedAt,
    };
  }

  function waterPercent(tank, at = nowMs()) {
    const t = migrateAquarium(tank, at);
    const elapsed = Math.max(0, at - Number(t.waterUpdatedAt));
    return roundTenth(
      clamp(Number(t.waterQuality) - elapsed * WATER_DEPLETE_PER_MS, 0, WATER_FULL),
    );
  }

  function waterSupportsGrowth(tank, at = nowMs()) {
    if (!tank) return false;
    return waterPercent(tank, at) > 0;
  }

  function waterStatus(tank, at = nowMs()) {
    const pct = waterPercent(tank, at);
    if (pct <= 0) return "Water due · growth paused";
    const hoursLeft = (pct / WATER_FULL) * (WATER_CHANGE_MS / (60 * 60 * 1000));
    const h = Math.ceil(hoursLeft);
    return h <= 1 ? "Water OK · ~1h left" : `Water OK · ~${h}h left`;
  }

  function waterBarHtml(tank, at = nowMs()) {
    const pct = waterPercent(tank, at);
    const label = `Water ${pct}%`;
    return `
      <div class="water-bar" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}" aria-label="${label}">
        <div class="water-bar-track">
          <div class="water-bar-fill" style="width:${pct.toFixed(1)}%"></div>
        </div>
        <span class="water-bar-label">${label} · ${waterStatus(tank, at)}</span>
      </div>
    `;
  }

  function performWaterChange(tank, at = nowMs()) {
    const t = migrateAquarium(tank, at);
    return {
      ...t,
      waterQuality: WATER_FULL,
      waterUpdatedAt: at,
    };
  }

  function ageMonthsAt(tank, at = nowMs()) {
    const t = migrateAquarium(tank, at);
    const elapsed = Math.max(0, at - Number(t.inventoryEnteredAt));
    return Number(t.ageMonthsAtEntry) + elapsed / REAL_MS_PER_GAME_MONTH;
  }

  function isUsable(tank, at = nowMs()) {
    return ageMonthsAt(tank, at) < MAX_AGE_MONTHS;
  }

  function formatAge(months) {
    if (window.GKS_Aging && window.GKS_Aging.formatAge) {
      return window.GKS_Aging.formatAge(months);
    }
    const totalMonths = Math.floor(Math.max(0, months));
    const years = Math.floor(totalMonths / 12);
    const mo = totalMonths % 12;
    if (years <= 0) return `${mo} mo`;
    if (mo === 0) return `${years} yr`;
    return `${years} yr ${mo} mo`;
  }

  function lifespanLabel() {
    return `${MAX_AGE_YEARS} yr`;
  }

  function applyAging(aquariumsList, at = nowMs()) {
    const next = [];
    const expired = [];
    const releasedFishIds = [];

    (aquariumsList || []).forEach((raw) => {
      const tank = migrateAquarium(raw, at);
      if (isUsable(tank, at)) {
        next.push(tank);
      } else {
        expired.push({
          ...tank,
          expiredAt: at,
          finalAgeMonths: ageMonthsAt(tank, at),
        });
        releasedFishIds.push(...tank.fishIds);
      }
    });

    return { aquariums: next, expired, releasedFishIds };
  }

  window.GKS_Aquariums = {
    MAX_AGE_YEARS,
    MAX_AGE_MONTHS,
    STARTER_AGE_YEARS,
    JUVENILE_MONTHS,
    WATER_CHANGE_MS,
    WATER_FULL,
    WATER_CHANGE_COST_PER_GALLON,
    SIZES,
    BREEDER_SIZES,
    ALL_SIZES,
    PRICE_BY_GALLONS,
    nowMs,
    specFor,
    priceForGallons,
    isBreeder,
    isDisplayTank,
    waterChangeCost,
    aquariumListings,
    breederListings,
    feedListings,
    equipmentListings,
    createStarterAquarium,
    createPurchasedAquarium,
    migrateAquarium,
    waterPercent,
    waterSupportsGrowth,
    waterStatus,
    waterBarHtml,
    performWaterChange,
    ageMonthsAt,
    isUsable,
    formatAge,
    lifespanLabel,
    applyAging,
  };
})();
