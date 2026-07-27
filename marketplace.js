(() => {
  const SHOP_SIZE = 10;
  const RESET_MS = 10 * 60 * 1000;
  const STAR_WEIGHTS = [42, 28, 17, 9, 4]; // 1★ → 5★, sum 100
  const STAR_PRICE = [1, 1.65, 2.7, 4.25, 7.1];

  function rand() {
    return Math.random();
  }

  function pick(arr) {
    return arr[Math.floor(rand() * arr.length)];
  }

  function weightedIndex(weights) {
    const total = weights.reduce((a, b) => a + b, 0);
    let roll = rand() * total;
    for (let i = 0; i < weights.length; i += 1) {
      roll -= weights[i];
      if (roll <= 0) return i;
    }
    return weights.length - 1;
  }

  /** Small fish are common; large fish are rare (power curve). */
  function rollSizeInches() {
    const t = Math.pow(rand(), 2.15);
    const inches = 1.5 + t * 8.5;
    return Math.round(inches * 2) / 2;
  }

  function rollStars() {
    return weightedIndex(STAR_WEIGHTS) + 1;
  }

  function rollAge() {
    return 1 + weightedIndex([30, 28, 22, 14, 6]);
  }

  function uid() {
    return `fish_${Date.now().toString(36)}_${Math.floor(rand() * 1e6).toString(36)}`;
  }

  function priceFor({ breedId, stars, sizeInches }) {
    const breed = window.GKS_BREEDS.find((b) => b.id === breedId);
    const mult = breed ? breed.priceMult : 1;
    const s = Math.max(1, Math.min(5, Number(stars) || 1));
    const size = Math.max(0.5, Number(sizeInches) || 1.5);
    const raw = 3.62 * mult * Math.pow(size, 1.5) * STAR_PRICE[s - 1];
    return Math.max(5, Math.round(raw / 5) * 5);
  }

  function roundMoney(n) {
    return Math.max(5, Math.round(Number(n) / 5) * 5);
  }

  /**
   * Hatchling worth from quality + genetic max size (not the tiny fry length).
   * Starts as a fraction of adult potential; resale climbs as the fish grows.
   */
  function hatchValue(fish) {
    const stars = Math.max(1, Math.min(5, Number(fish.stars) || 1));
    const maxSize = Math.max(
      1.5,
      Number(fish.maxSizeInches) || Number(fish.sizeInches) || 4,
    );
    const adult = priceFor({
      breedId: fish.breedId,
      stars,
      sizeInches: maxSize,
    });
    const curSize = Math.max(0.5, Number(fish.sizeInches) || 0.5);
    const progress = Math.max(
      0,
      Math.min(1, (curSize - 0.5) / Math.max(0.5, maxSize - 0.5)),
    );
    // ~12% of adult potential at hatch → full adult price near max size
    const frac = 0.12 + 0.88 * Math.pow(progress, 0.9);
    return roundMoney(adult * frac);
  }

  /**
   * Resale value from purchase price, grown size, and months owned.
   * Fresh buy ≈ paid price; grows with size (strong) and age (steady).
   * Hatched fish use quality + max-size potential instead of the $5 fry floor.
   */
  function resaleValue(fish, at = Date.now()) {
    if (fish && (fish.fromEgg || fish.hatchedAt)) {
      return hatchValue(fish);
    }

    const paid = Number(fish.paidPrice ?? fish.price) || 0;
    if (paid <= 0) return 5;

    const buySize = Math.max(
      0.5,
      Number(fish.purchaseSizeInches) || Number(fish.sizeInches) || 1.5,
    );
    const curSize = Math.max(0.5, Number(fish.sizeInches) || buySize);
    const sizeMult = Math.pow(curSize / buySize, 1.35);

    const Aging = window.GKS_Aging;
    let monthsOwned = 0;
    if (Aging) {
      const ageNow = Aging.ageMonthsAt(fish, at);
      const entry = Number(fish.ageMonthsAtEntry) || 0;
      monthsOwned = Math.max(0, ageNow - entry);
    } else {
      const boughtAt = Number(fish.boughtAt) || Number(fish.inventoryEnteredAt) || at;
      monthsOwned = Math.max(0, (at - boughtAt) / (24 * 60 * 60 * 1000));
    }
    // ~1.5% per game month (1 IRL day), soft-capped
    const ageMult = 1 + Math.min(1.0, monthsOwned * 0.015);

    return roundMoney(paid * sizeMult * ageMult);
  }

  function attachPurchaseValue(fish) {
    const size = Number(fish.sizeInches) || 1.5;
    const paid = Number(fish.price) || 0;
    return {
      ...fish,
      paidPrice: paid,
      purchaseSizeInches: size,
      price: paid,
    };
  }

  function generateFish() {
    const breed = pick(window.GKS_BREEDS);
    const stars = rollStars();
    const sizeInches = rollSizeInches();
    const sex = rand() < 0.5 ? "Male" : "Female";
    const ageYears = rollAge();
    const colorway = pick(breed.colorways);
    const listing = {
      id: uid(),
      breedId: breed.id,
      breedName: breed.name,
      colorway,
      stars,
      sizeInches,
      sex,
      ageYears,
      sold: false,
    };
    listing.price = priceFor(listing);
    return listing;
  }

  function generateStock() {
    return Array.from({ length: SHOP_SIZE }, () => generateFish());
  }

  function nextResetAt(from = Date.now()) {
    return from + RESET_MS;
  }

  function starsLabel(n) {
    return "★".repeat(n) + "☆".repeat(5 - n);
  }

  window.GKS_Marketplace = {
    SHOP_SIZE,
    RESET_MS,
    generateStock,
    generateFish,
    nextResetAt,
    priceFor,
    hatchValue,
    resaleValue,
    attachPurchaseValue,
    starsLabel,
  };
})();
