(() => {
  const Session = window.GKS_Session;
  const { generateStock, nextResetAt, starsLabel, RESET_MS, resaleValue } = window.GKS_Marketplace;
  const Aging = window.GKS_Aging;
  const Aq = window.GKS_Aquariums;

  const els = {
    authScreen: document.getElementById("auth-screen"),
    gameApp: document.getElementById("game-app"),
    authForm: document.getElementById("auth-form"),
    authUsername: document.getElementById("auth-username"),
    authPassword: document.getElementById("auth-password"),
    authError: document.getElementById("auth-error"),
    authSubmit: document.getElementById("auth-submit"),
    tabLogin: document.getElementById("tab-login"),
    tabRegister: document.getElementById("tab-register"),
    accountName: document.getElementById("account-name"),
    btnLogout: document.getElementById("btn-logout"),
    wallet: document.getElementById("wallet"),
    listings: document.getElementById("listings"),
    equipmentListings: document.getElementById("equipment-listings"),
    inventoryListings: document.getElementById("inventory-listings"),
    inventoryEmptyNote: document.getElementById("inventory-empty-note"),
    shopTimer: document.getElementById("shop-timer"),
    fishTimer: document.getElementById("fish-timer"),
    marketNote: document.getElementById("market-note"),
    marketSub: document.getElementById("market-sub"),
    ownedList: document.getElementById("owned-list"),
    inventoryEmpty: document.getElementById("inventory-empty"),
    deathNote: document.getElementById("death-note"),
    tabFish: document.getElementById("tab-fish"),
    tabEquipment: document.getElementById("tab-equipment"),
    tabInventory: document.getElementById("tab-inventory"),
  };

  let authMode = "login";
  let token = localStorage.getItem(Session.TOKEN_KEY) || "";
  let username = "";
  let state = null;
  let timerId = null;
  let saveTimer = null;
  let marketTab = "fish";
  let lastAgeRenderKey = "";

  const api = Session.apiFactory(() => token);

  function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      save().catch((err) => console.warn("Save failed:", err.message));
    }, 200);
  }

  async function save() {
    if (!token || !state) return;
    await api("/api/save", {
      method: "PUT",
      body: JSON.stringify(state),
    });
  }

  function showAuthError(message) {
    els.authError.hidden = !message;
    els.authError.textContent = message || "";
  }

  function setAuthMode(mode) {
    authMode = mode;
    const registering = mode === "register";
    els.tabLogin.classList.toggle("active", !registering);
    els.tabRegister.classList.toggle("active", registering);
    els.authSubmit.textContent = registering ? "Create Account" : "Sign In";
    els.authPassword.autocomplete = registering ? "new-password" : "current-password";
    showAuthError("");
  }

  function showAuth() {
    els.authScreen.classList.remove("hidden");
    els.gameApp.classList.add("hidden");
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function showGame() {
    els.authScreen.classList.add("hidden");
    els.gameApp.classList.remove("hidden");
    els.accountName.textContent = username;
  }

  function ensureFreshShop(now = Aging.nowMs()) {
    if (!state.shop || !state.shop.resetAt || now >= state.shop.resetAt) {
      const cycles =
        state.shop && state.shop.resetAt
          ? Math.floor((now - state.shop.resetAt) / RESET_MS) + 1
          : 1;
      const base = (state.shop && state.shop.resetAt) || now;
      state.shop = {
        listings: generateStock(),
        resetAt: base + cycles * RESET_MS,
      };
      if (state.shop.resetAt <= now) {
        state.shop.resetAt = nextResetAt(now);
      }
      scheduleSave();
      return true;
    }
    return false;
  }

  function showNotices(diedFish, expiredTanks) {
    const parts = [];
    if (diedFish.length) {
      const names = diedFish
        .map((f) => {
          const why =
            f.deathReason === "starvation" ? "starved" : "died of old age";
          return `${f.colorway} ${f.breedName} (${why})`;
        })
        .join(", ");
      parts.push(names);
    }
    if (expiredTanks.length) {
      const names = expiredTanks
        .map((t) => `${t.sizeGallons}g aquarium`)
        .join(", ");
      parts.push(`${names} wore out after ${Aq.lifespanLabel()}. Buy a new tank in Equipment.`);
    }
    if (!parts.length) return;
    els.deathNote.hidden = false;
    els.deathNote.textContent = parts.join(" · ");
  }

  function careFingerprint(owned) {
    const Care = window.GKS_Care;
    return (owned || [])
      .map((f) => {
        const pct = Care ? Math.round(Care.foodPercent(f)) : 0;
        return `${f.id}:${f.sizeInches}:${f.maxSizeInches}:${pct}:${f.aquariumId || ""}:${f.lastGrowthAt || 0}`;
      })
      .join("|");
  }

  function saveFingerprint(owned, aquariums) {
    return [
      (owned || [])
        .map(
          (f) =>
            `${f.id}:${f.sizeInches}:${f.maxSizeInches}:${f.aquariumId || ""}:${f.lastGrowthAt || 0}:${f.starvingSince || 0}`,
        )
        .join("|"),
      (aquariums || []).map((t) => `${t.id}:${(t.fishIds || []).join(",")}`).join("|"),
    ].join("::");
  }

  function processAging(options = {}) {
    const { render = true } = options;
    if (!state) return;
    const beforeSave = saveFingerprint(state.owned, state.aquariums);
    const result = Session.processWorldAging(state);
    const careChanged =
      result.diedFish.length > 0 ||
      result.expiredTanks.length > 0 ||
      saveFingerprint(result.state.owned, result.state.aquariums) !== beforeSave;
    state = result.state;
    if (careChanged) {
      showNotices(result.diedFish, result.expiredTanks);
      scheduleSave();
    }
    if (render) {
      const now = Aging.nowMs();
      const key = [
        careFingerprint(state.owned),
        ...state.owned.map((f) => `${f.id}:${Math.floor(Aging.ageMonthsAt(f, now))}`),
        ...state.aquariums.map((t) => `${t.id}:${Math.floor(Aq.ageMonthsAt(t, now))}`),
      ].join("|");
      if (careChanged || key !== lastAgeRenderKey) {
        lastAgeRenderKey = key;
        renderInventory();
      }
    }
  }

  function formatMoney(n) {
    return `$${Number(n).toLocaleString("en-US")}`;
  }

  function formatTimer(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function renderWallet() {
    els.wallet.textContent = formatMoney(state.money);
  }

  function setMarketTab(tab) {
    marketTab = tab;
    const fish = tab === "fish";
    const equipment = tab === "equipment";
    const inventory = tab === "inventory";
    els.tabFish.classList.toggle("active", fish);
    els.tabEquipment.classList.toggle("active", equipment);
    els.tabInventory.classList.toggle("active", inventory);
    els.listings.classList.toggle("hidden", !fish);
    els.equipmentListings.classList.toggle("hidden", !equipment);
    els.inventoryListings.classList.toggle("hidden", !inventory);
    els.fishTimer.classList.toggle("hidden", !fish);
    els.inventoryEmptyNote.hidden = true;
    els.marketNote.hidden = true;
    if (fish) {
      els.marketSub.textContent = "10 fish for sale · all breeds available";
      renderShop();
    } else if (equipment) {
      els.marketSub.textContent =
        "Display tanks · Breeders · Fish food · Bloodworm Bites ($35 / 3)";
      renderEquipment();
    } else {
      const Care = window.GKS_Care;
      const grams = Care.totalFeedGrams(state.inventory);
      const bites = Care.totalBloodwormUses(state.inventory);
      els.marketSub.textContent = `Your supplies · ${grams}g food · ${bites} bloodworm bite${bites === 1 ? "" : "s"}`;
      renderItemInventory();
    }
  }

  function listingCard(fish) {
    const article = document.createElement("article");
    article.className = `listing${fish.sold ? " sold" : ""}`;
    article.setAttribute("role", "listitem");
    const canAfford = state.money >= fish.price;
    const hasSpace = Session.openCapacity(state) > 0;
    const canBuy = !fish.sold && canAfford && hasSpace;
    let buyLabel = "Buy";
    if (fish.sold) buyLabel = "Sold";
    else if (!hasSpace) buyLabel = "No Tank Space";
    else if (!canAfford) buyLabel = "Buy";

    article.innerHTML = `
      ${window.GKS_FishSketch.portraitHtml(fish)}
      <div class="listing-top">
        <h3 class="listing-name">${fish.colorway} ${fish.breedName}</h3>
        <p class="listing-stars" aria-label="${fish.stars} of 5 stars">${starsLabel(fish.stars)}</p>
      </div>
      <dl class="listing-meta">
        <div><dt>Size</dt><dd>${fish.sizeInches}&quot;</dd></div>
        <div><dt>Sex</dt><dd>${fish.sex}</dd></div>
        <div><dt>Age</dt><dd>${fish.ageYears} yr</dd></div>
        <div><dt>Quality</dt><dd>${fish.stars}★</dd></div>
      </dl>
      <div class="listing-foot">
        <span class="listing-price">${formatMoney(fish.price)}</span>
        <button type="button" class="action buy-btn" ${canBuy ? "" : "disabled"}>
          ${buyLabel}
        </button>
      </div>
    `;
    article.querySelector(".buy-btn").addEventListener("click", () => buyFish(fish.id));
    return article;
  }

  function equipmentCard(item) {
    const article = document.createElement("article");
    article.className = "listing equipment-card";
    article.setAttribute("role", "listitem");
    const price = Number(item.price);
    const canAfford = state.money >= price;

    if (item.kind === "feed") {
      article.innerHTML = `
        <div class="equip-visual equip-feed" data-grams="${item.grams}">
          <span class="equip-gallons">${item.grams}g</span>
          <span class="equip-capacity">Fish food bag</span>
        </div>
        <div class="listing-top">
          <h3 class="listing-name">${item.name}</h3>
          <p class="listing-stars">Stored in Inventory</p>
        </div>
        <p class="owned-meta">${item.description}</p>
        <div class="listing-foot">
          <span class="listing-price">$${price}</span>
          <button type="button" class="action buy-feed-btn" data-product="${item.id}" data-price="${price}" ${canAfford ? "" : "disabled"}>Buy</button>
        </div>
      `;
      article.querySelector(".buy-feed-btn").addEventListener("click", (event) => {
        const btn = event.currentTarget;
        buyFeed(btn.dataset.product, Number(btn.dataset.price));
      });
      return article;
    }

    if (item.kind === "bloodworm") {
      article.innerHTML = `
        <div class="equip-visual equip-bloodworm">
          <span class="equip-gallons">${item.uses}×</span>
          <span class="equip-capacity">Breeding bites</span>
        </div>
        <div class="listing-top">
          <h3 class="listing-name">${item.name}</h3>
          <p class="listing-stars">Stored in Inventory</p>
        </div>
        <p class="owned-meta">${item.description}</p>
        <div class="listing-foot">
          <span class="listing-price">$${price}</span>
          <button type="button" class="action buy-bloodworm-btn" data-product="${item.id}" data-price="${price}" ${canAfford ? "" : "disabled"}>Buy</button>
        </div>
      `;
      article.querySelector(".buy-bloodworm-btn").addEventListener("click", (event) => {
        const btn = event.currentTarget;
        buyBloodworm(btn.dataset.product, Number(btn.dataset.price));
      });
      return article;
    }

    article.innerHTML = `
      <div class="equip-visual${item.tankKind === "breeder" ? " equip-breeder" : ""}" data-gallons="${item.sizeGallons}">
        <span class="equip-gallons">${item.sizeGallons}g</span>
        <span class="equip-capacity">${item.tankKind === "breeder" ? `Breeder · ${item.capacity} spawn` : `Holds ${item.capacity} fish`}</span>
      </div>
      <div class="listing-top">
        <h3 class="listing-name">${item.name}</h3>
        <p class="listing-stars">${item.tankKind === "breeder" ? "Eggs & babies under 1 yr" : `Brand new · ${Aq.lifespanLabel()} lifespan`}</p>
      </div>
      <p class="owned-meta">${item.description}</p>
      <div class="listing-foot">
        <span class="listing-price">$${price}</span>
        <button type="button" class="action buy-equip-btn" data-gallons="${item.sizeGallons}" data-price="${price}" ${canAfford ? "" : "disabled"}>Buy</button>
      </div>
    `;
    article.querySelector(".buy-equip-btn").addEventListener("click", (event) => {
      const btn = event.currentTarget;
      buyAquarium(Number(btn.dataset.gallons), Number(btn.dataset.price));
    });
    return article;
  }

  function bagCard(bag) {
    const Care = window.GKS_Care;
    const product = Care.feedProduct(bag.productId);
    const article = document.createElement("article");
    article.className = "listing equipment-card bag-card";
    article.setAttribute("role", "listitem");
    const pct = Math.round(
      (Number(bag.remainingGrams) / Math.max(1, Number(bag.capacityGrams))) * 100,
    );
    article.innerHTML = `
      <div class="equip-visual equip-feed" data-grams="${bag.capacityGrams}">
        <span class="equip-gallons">${Number(bag.remainingGrams).toFixed(0)}g</span>
        <span class="equip-capacity">of ${bag.capacityGrams}g</span>
      </div>
      <div class="listing-top">
        <h3 class="listing-name">${product ? product.name : "Fish Food"}</h3>
        <p class="listing-stars">${pct}% remaining</p>
      </div>
      <div class="food-bar" role="meter" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
        <div class="food-bar-track"><div class="food-bar-fill" style="width:${pct}%"></div></div>
        <span class="food-bar-label">${Number(bag.remainingGrams).toFixed(1)}g left in bag</span>
      </div>
    `;
    return article;
  }

  function bloodwormPackCard(pack) {
    const Care = window.GKS_Care;
    const product = Care.bloodwormProduct(pack.productId);
    const article = document.createElement("article");
    article.className = "listing equipment-card bag-card";
    article.setAttribute("role", "listitem");
    const left = Number(pack.remainingUses);
    const cap = Math.max(1, Number(pack.capacityUses) || left);
    article.innerHTML = `
      <div class="equip-visual equip-bloodworm">
        <span class="equip-gallons">${left}×</span>
        <span class="equip-capacity">of ${cap} bites</span>
      </div>
      <div class="listing-top">
        <h3 class="listing-name">${product ? product.name : "Bloodworm Bites"}</h3>
        <p class="listing-stars">${left} bite${left === 1 ? "" : "s"} left</p>
      </div>
      <p class="owned-meta">Use on the Breeding page for resting parents (−2.5% cooldown).</p>
    `;
    return article;
  }

  function renderShop() {
    ensureFreshShop();
    els.listings.innerHTML = "";
    const available = state.shop.listings.filter((f) => !f.sold);
    state.shop.listings.forEach((fish) => {
      els.listings.appendChild(listingCard(fish));
    });
    if (marketTab === "fish") {
      els.marketNote.hidden = available.length > 0;
    }
  }

  function renderEquipment() {
    els.equipmentListings.innerHTML = "";
    Aq.equipmentListings().forEach((item) => {
      els.equipmentListings.appendChild(equipmentCard(item));
    });
  }

  function renderItemInventory() {
    const Care = window.GKS_Care;
    state.inventory = Care.normalizeInventory(state.inventory);
    els.inventoryListings.innerHTML = "";
    const bags = state.inventory.feedBags;
    const packs = state.inventory.bloodwormPacks || [];
    if (!bags.length && !packs.length) {
      els.inventoryEmptyNote.hidden = false;
      return;
    }
    els.inventoryEmptyNote.hidden = true;
    bags.forEach((bag) => {
      els.inventoryListings.appendChild(bagCard(bag));
    });
    packs.forEach((pack) => {
      els.inventoryListings.appendChild(bloodwormPackCard(pack));
    });
  }

  function tankLabel(aquariumId) {
    if (!aquariumId) return "Holding";
    const tank = state.aquariums.find((t) => t.id === aquariumId);
    return tank ? `${tank.sizeGallons}g tank` : "Holding";
  }

  function ownedCard(fish) {
    const now = Aging.nowMs();
    const Care = window.GKS_Care;
    const Breeding = window.GKS_Breeding;
    const article = document.createElement("article");
    article.className = "owned-item";
    article.setAttribute("role", "listitem");

    if (Breeding && Breeding.isEgg(fish)) {
      article.innerHTML = `
        ${window.GKS_FishSketch.portraitHtml(fish)}
        <div class="listing-top">
          <h3 class="listing-name">${fish.breedName} Egg</h3>
          <p class="listing-stars">Unhatched</p>
        </div>
        <p class="owned-meta">${Breeding.eggStatus(fish, now)} · ${tankLabel(fish.aquariumId)}</p>
        <p class="owned-meta">Traits reveal at hatch · same breed parents</p>
      `;
      return article;
    }

    const cared = Care.ensureCareFields(fish, now);
    const ageText = Aging.formatAge(Aging.ageMonthsAt(cared, now));
    const value = resaleValue(cared, now);
    const paid = Number(cared.paidPrice ?? cared.price) || 0;
    article.innerHTML = `
      ${window.GKS_FishSketch.portraitHtml(cared)}
      <div class="listing-top">
        <h3 class="listing-name">${cared.colorway} ${cared.breedName}</h3>
        <p class="listing-stars">${starsLabel(cared.stars)}</p>
      </div>
      ${Care.foodBarHtml(cared, now)}
      <p class="owned-meta">${cared.sizeInches}&quot; / ${cared.maxSizeInches}&quot; max · HP ${Math.round(cared.health)} · ${Care.feedStatus(cared, now)}</p>
      <p class="owned-meta">${cared.sex} · ${ageText} / ${Aging.lifespanLabel()} · ${tankLabel(cared.aquariumId)}</p>
      <p class="owned-meta">Paid ${formatMoney(paid)} · Worth ${formatMoney(value)}</p>
      <div class="manage-actions">
        <button type="button" class="action sell-btn">Sell ${formatMoney(value)}</button>
      </div>
    `;
    article.querySelector(".sell-btn").addEventListener("click", () => sellOwnedFish(cared.id));
    return article;
  }

  function sellOwnedFish(fishId) {
    const result = Session.sellFish(state, fishId, Aging.nowMs());
    if (!result.ok) {
      els.deathNote.hidden = false;
      els.deathNote.textContent = result.error || "Could not sell fish.";
      return;
    }
    state = result.state;
    scheduleSave();
    renderWallet();
    lastAgeRenderKey = "";
    renderInventory();
    if (marketTab === "fish") renderShop();
    els.deathNote.hidden = false;
    els.deathNote.textContent = `Sold ${result.fish.colorway} ${result.fish.breedName} for ${formatMoney(result.value)}.`;
  }

  function renderInventory() {
    els.ownedList.innerHTML = "";
    if (!state.owned.length) {
      els.inventoryEmpty.hidden = false;
      return;
    }
    els.inventoryEmpty.hidden = true;
    state.owned.forEach((fish) => {
      els.ownedList.appendChild(ownedCard(fish));
    });
  }

  function buyFish(id) {
    ensureFreshShop();
    const fish = state.shop.listings.find((f) => f.id === id);
    if (!fish || fish.sold) return;
    if (state.money < fish.price) {
      els.deathNote.hidden = false;
      els.deathNote.textContent = "Not enough money.";
      renderShop();
      return;
    }
    const tank = Session.findTankWithSpace(state);
    if (!tank) {
      els.deathNote.hidden = false;
      els.deathNote.textContent =
        "No open aquarium space. Free a slot in the Aquarium Hub or buy another tank.";
      renderShop();
      return;
    }

    state.money -= fish.price;
    fish.sold = true;
    const owned = Aging.enterInventory(fish, Aging.nowMs());
    state.owned.push(owned);
    const placed = Session.assignFishToTank(state, owned.id, tank.id);
    if (!placed.ok) {
      state.money += fish.price;
      fish.sold = false;
      state.owned = state.owned.filter((f) => f.id !== owned.id);
      els.deathNote.hidden = false;
      els.deathNote.textContent = placed.error || "Could not place fish in a tank.";
      renderShop();
      renderWallet();
      return;
    }
    state = placed.state;
    scheduleSave();
    renderWallet();
    renderShop();
    lastAgeRenderKey = "";
    renderInventory();
    els.deathNote.hidden = false;
    els.deathNote.textContent = `${owned.colorway} ${owned.breedName} placed in your ${tank.sizeGallons}g tank. Max growth ${owned.maxSizeInches}".`;
  }

  function buyAquarium(sizeGallons, listedPrice) {
    const price =
      Number(listedPrice) ||
      Aq.PRICE_BY_GALLONS[sizeGallons] ||
      Aq.priceForGallons(sizeGallons);
    if (!price || state.money < price) {
      renderEquipment();
      return;
    }
    state.money -= price;
    const tank = Aq.createPurchasedAquarium(sizeGallons, Aq.nowMs());
    tank.pricePaid = price;
    state.aquariums.push(tank);
    scheduleSave();
    renderWallet();
    renderEquipment();
    els.deathNote.hidden = false;
    els.deathNote.textContent = `Purchased a brand-new ${sizeGallons}g ${
      Aq.specFor(sizeGallons)?.tankKind === "breeder" ? "breeder" : "aquarium"
    } for $${price}.`;
  }

  function buyFeed(productId, listedPrice) {
    const Care = window.GKS_Care;
    const product = Care.feedProduct(productId);
    const price = Number(listedPrice) || (product && product.price) || 0;
    if (!product || !price || state.money < price) {
      els.deathNote.hidden = false;
      els.deathNote.textContent = "Not enough money for that feed bag.";
      renderEquipment();
      return;
    }
    const bag = Care.createFeedBag(productId, Care.nowMs());
    if (!bag) return;
    state.money -= price;
    state.inventory = Care.normalizeInventory({
      feedBags: [...(state.inventory.feedBags || []), bag],
      bloodwormPacks: state.inventory.bloodwormPacks || [],
    });
    scheduleSave();
    renderWallet();
    renderEquipment();
    els.deathNote.hidden = false;
    els.deathNote.textContent = `Bought ${product.name}. Check the Inventory tab (${Care.totalFeedGrams(state.inventory)}g total).`;
  }

  function buyBloodworm(productId, listedPrice) {
    const Care = window.GKS_Care;
    const product = Care.bloodwormProduct(productId);
    const price = Number(listedPrice) || (product && product.price) || 0;
    if (!product || !price || state.money < price) {
      els.deathNote.hidden = false;
      els.deathNote.textContent = "Not enough money for Bloodworm Bites.";
      renderEquipment();
      return;
    }
    const pack = Care.createBloodwormPack(productId, Care.nowMs());
    if (!pack) return;
    state.money -= price;
    state.inventory = Care.normalizeInventory({
      feedBags: state.inventory.feedBags || [],
      bloodwormPacks: [...(state.inventory.bloodwormPacks || []), pack],
    });
    scheduleSave();
    renderWallet();
    renderEquipment();
    els.deathNote.hidden = false;
    els.deathNote.textContent = `Bought ${product.name}. Use them on the Breeding page (${Care.totalBloodwormUses(state.inventory)} bites ready).`;
  }

  function tickTimer() {
    const now = Aging.nowMs();
    if (ensureFreshShop(now) && marketTab === "fish") {
      renderShop();
    }
    processAging({ render: true });
    if (marketTab === "inventory") {
      const Care = window.GKS_Care;
      const grams = Care.totalFeedGrams(state.inventory);
      const bites = Care.totalBloodwormUses(state.inventory);
      els.marketSub.textContent = `Your supplies · ${grams}g food · ${bites} bloodworm bite${bites === 1 ? "" : "s"}`;
    }
    const remaining = (state.shop.resetAt || now) - now;
    els.shopTimer.textContent = formatTimer(remaining);
  }

  function startGame(save) {
    state = Session.normalizeSave(save);
    els.deathNote.hidden = true;
    lastAgeRenderKey = "";
    ensureFreshShop();
    processAging({ render: false });
    showGame();
    renderWallet();
    setMarketTab("fish");
    renderInventory();
    tickTimer();
    if (timerId) clearInterval(timerId);
    timerId = setInterval(tickTimer, 1000);
    scheduleSave();
  }

  async function restoreSession() {
    if (!token) {
      showAuth();
      return;
    }
    try {
      const data = await api("/api/me");
      username = data.username;
      startGame(data.save);
    } catch {
      token = "";
      localStorage.removeItem(Session.TOKEN_KEY);
      showAuth();
    }
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();
    showAuthError("");
    els.authSubmit.disabled = true;
    const payload = {
      username: els.authUsername.value.trim(),
      password: els.authPassword.value,
    };
    try {
      const endpoint = authMode === "register" ? "/api/register" : "/api/login";
      const data = await api(endpoint, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      token = data.token;
      username = data.username;
      localStorage.setItem(Session.TOKEN_KEY, token);
      els.authPassword.value = "";
      startGame(data.save);
    } catch (err) {
      showAuthError(err.message);
    } finally {
      els.authSubmit.disabled = false;
    }
  }

  async function logout() {
    try {
      processAging({ render: false });
      await save();
      await api("/api/logout", { method: "POST", body: "{}" });
    } catch {
      // ignore
    }
    token = "";
    username = "";
    state = null;
    localStorage.removeItem(Session.TOKEN_KEY);
    showAuth();
  }

  els.tabLogin.addEventListener("click", () => setAuthMode("login"));
  els.tabRegister.addEventListener("click", () => setAuthMode("register"));
  els.authForm.addEventListener("submit", handleAuthSubmit);
  els.btnLogout.addEventListener("click", logout);
  els.tabFish.addEventListener("click", () => setMarketTab("fish"));
  els.tabEquipment.addEventListener("click", () => setMarketTab("equipment"));
  els.tabInventory.addEventListener("click", () => setMarketTab("inventory"));

  if (window.location.protocol === "file:") {
    showAuth();
    showAuthError(
      window.GKS_SITE.openViaServerMessage(),
    );
    els.authSubmit.disabled = true;
  } else {
    setAuthMode("login");
    restoreSession();
  }
})();
