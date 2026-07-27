(() => {
  const Session = window.GKS_Session;
  const Aging = window.GKS_Aging;
  const Breeding = window.GKS_Breeding;
  const Market = window.GKS_Market;
  const { starsLabel } = window.GKS_Marketplace;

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
    saleNote: document.getElementById("sale-note"),
    tabBrowse: document.getElementById("tab-browse"),
    tabSell: document.getElementById("tab-sell"),
    tabMine: document.getElementById("tab-mine"),
    panelBrowse: document.getElementById("panel-browse"),
    panelSell: document.getElementById("panel-sell"),
    panelMine: document.getElementById("panel-mine"),
    browseList: document.getElementById("browse-list"),
    browseEmpty: document.getElementById("browse-empty"),
    sellFishList: document.getElementById("sell-fish-list"),
    sellFishEmpty: document.getElementById("sell-fish-empty"),
    sellForm: document.getElementById("sell-form"),
    modeAuction: document.getElementById("mode-auction"),
    modeBin: document.getElementById("mode-bin"),
    fieldStartPrice: document.getElementById("field-start-price"),
    fieldDuration: document.getElementById("field-duration"),
    fieldBuyPrice: document.getElementById("field-buy-price"),
    sellStartPrice: document.getElementById("sell-start-price"),
    sellDuration: document.getElementById("sell-duration"),
    sellBuyPrice: document.getElementById("sell-buy-price"),
    sellSelected: document.getElementById("sell-selected"),
    btnList: document.getElementById("btn-list"),
    mineList: document.getElementById("mine-list"),
    mineEmpty: document.getElementById("mine-empty"),
  };

  let authMode = "login";
  let token = localStorage.getItem(Session.TOKEN_KEY) || "";
  let username = "";
  let state = null;
  let timerId = null;
  let saveTimer = null;
  let activeTab = "browse";
  let sellMode = "auction";
  let selectedFishId = null;
  let browseListings = [];
  let mineListings = [];
  let serverNow = Date.now();

  const api = Session.apiFactory(() => token);
  const marketApi = Market.createMarketApi(api);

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

  function showNote(text) {
    if (!text) {
      els.saleNote.hidden = true;
      els.saleNote.textContent = "";
      return;
    }
    els.saleNote.hidden = false;
    els.saleNote.textContent = text;
  }

  function renderWallet() {
    els.wallet.textContent = Market.formatMoney(state.money);
  }

  function applyServerSave(save) {
    if (!save) return;
    state = Session.normalizeSave(save);
    renderWallet();
  }

  function setTab(tab) {
    activeTab = tab;
    els.tabBrowse.classList.toggle("active", tab === "browse");
    els.tabSell.classList.toggle("active", tab === "sell");
    els.tabMine.classList.toggle("active", tab === "mine");
    els.panelBrowse.classList.toggle("hidden", tab !== "browse");
    els.panelSell.classList.toggle("hidden", tab !== "sell");
    els.panelMine.classList.toggle("hidden", tab !== "mine");
    refreshTab();
  }

  function setSellMode(mode) {
    sellMode = mode;
    els.modeAuction.classList.toggle("active", mode === "auction");
    els.modeBin.classList.toggle("active", mode === "bin");
    els.fieldStartPrice.classList.toggle("hidden", mode !== "auction");
    els.fieldDuration.classList.toggle("hidden", mode !== "auction");
    els.fieldBuyPrice.classList.toggle("hidden", mode !== "bin");
  }

  function listableFish() {
    return (state.owned || []).filter((f) => !Breeding.isEgg(f));
  }

  function updateSellSelected() {
    const fish = state.owned.find((f) => f.id === selectedFishId);
    if (!fish) {
      els.sellSelected.textContent = "No fish selected.";
      els.btnList.disabled = true;
      return;
    }
    els.sellSelected.textContent = `Selected: ${fish.colorway} ${fish.breedName} · ${starsLabel(fish.stars)} · ${fish.sex}`;
    els.btnList.disabled = false;
  }

  function sellFishCard(fish) {
    const now = Aging.nowMs();
    const selected = fish.id === selectedFishId;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `owned-item breed-pick${selected ? " selected" : ""}`;
    btn.setAttribute("role", "listitem");
    btn.innerHTML = `
      ${window.GKS_FishSketch.portraitHtml(fish)}
      <div class="listing-top">
        <h3 class="listing-name">${fish.colorway} ${fish.breedName}</h3>
        <p class="listing-stars">${starsLabel(fish.stars)}</p>
      </div>
      <p class="owned-meta">${fish.sex} · ${Aging.formatAge(Aging.ageMonthsAt(fish, now))} · ${fish.sizeInches}&quot;</p>
    `;
    btn.addEventListener("click", () => {
      selectedFishId = fish.id;
      renderSellFish();
    });
    return btn;
  }

  function renderSellFish() {
    const fish = listableFish();
    els.sellFishList.innerHTML = "";
    els.sellFishEmpty.hidden = fish.length > 0;
    if (selectedFishId && !fish.some((f) => f.id === selectedFishId)) {
      selectedFishId = null;
    }
    fish.forEach((f) => els.sellFishList.appendChild(sellFishCard(f)));
    updateSellSelected();
  }

  function browseCard(listing) {
    const article = document.createElement("article");
    article.className = "listing sale-card";
    article.setAttribute("role", "listitem");
    const fish = listing.fish || {};
    const own = listing.seller === username;
    const isAuc = listing.mode === "auction";
    const left = isAuc
      ? Market.formatTimeLeft(listing.timeLeftMs ?? Math.max(0, listing.endsAt - serverNow))
      : "Open";

    let priceLine = "";
    if (isAuc) {
      const current = Number(listing.currentBid) > 0 ? listing.currentBid : listing.startPrice;
      const label = Number(listing.currentBid) > 0 ? "Current bid" : "Starting bid";
      priceLine = `${label} ${Market.formatMoney(current)}`;
    } else {
      priceLine = `Buy Now ${Market.formatMoney(listing.buyPrice)}`;
    }

    article.innerHTML = `
      ${window.GKS_FishSketch.portraitHtml(fish)}
      <div class="listing-top">
        <h3 class="listing-name">${Market.listingTitle(listing)}</h3>
        <p class="listing-stars">${starsLabel(fish.stars || 1)}</p>
      </div>
      <p class="owned-meta">${isAuc ? "Auction" : "Buy It Now"} · Seller ${listing.seller}${listing.aiSeller ? " (AI)" : ""}</p>
      <p class="owned-meta">${fish.sex || "?"} · ${fish.sizeInches || "?"}&quot; · ${priceLine}</p>
      <p class="owned-meta">${isAuc ? `Ends in ${left}` : left}${listing.currentBidder ? ` · High: ${listing.currentBidder}` : ""}</p>
      <div class="manage-actions sale-actions"></div>
    `;

    const actions = article.querySelector(".sale-actions");
    if (own) {
      const note = document.createElement("p");
      note.className = "owned-meta holding-hint";
      note.textContent = "Your listing";
      actions.appendChild(note);
    } else if (isAuc) {
      const input = document.createElement("input");
      input.type = "number";
      input.min = Market.minBid(listing);
      input.step = "5";
      input.value = Market.minBid(listing);
      input.className = "sale-input";
      input.setAttribute("aria-label", "Bid amount");
      const bidBtn = document.createElement("button");
      bidBtn.type = "button";
      bidBtn.className = "action";
      bidBtn.textContent = `Bid (min $${Market.minBid(listing)})`;
      bidBtn.addEventListener("click", async () => {
        try {
          const data = await marketApi.bid(listing.id, Number(input.value));
          applyServerSave(data.save);
          showNote(`Bid placed: ${Market.formatMoney(input.value)}`);
          await loadBrowse();
        } catch (err) {
          showNote(err.message);
        }
      });
      actions.appendChild(input);
      actions.appendChild(bidBtn);
    } else {
      const buyBtn = document.createElement("button");
      buyBtn.type = "button";
      buyBtn.className = "action";
      buyBtn.textContent = `Buy ${Market.formatMoney(listing.buyPrice)}`;
      buyBtn.addEventListener("click", async () => {
        try {
          const data = await marketApi.buy(listing.id);
          applyServerSave(data.save);
          showNote(`Purchased ${Market.listingTitle(listing)} for ${Market.formatMoney(listing.buyPrice)}.`);
          await loadBrowse();
          scheduleSave();
        } catch (err) {
          showNote(err.message);
        }
      });

      const offerInput = document.createElement("input");
      offerInput.type = "number";
      offerInput.min = "5";
      offerInput.step = "5";
      offerInput.value = Math.max(5, Math.round(Number(listing.buyPrice) * 0.8));
      offerInput.className = "sale-input";
      offerInput.setAttribute("aria-label", "Offer amount");

      const offerBtn = document.createElement("button");
      offerBtn.type = "button";
      offerBtn.className = "action action-quiet";
      offerBtn.textContent = "Make Offer";
      offerBtn.addEventListener("click", async () => {
        try {
          await marketApi.offer(listing.id, Number(offerInput.value));
          showNote(`Offer of ${Market.formatMoney(offerInput.value)} sent to ${listing.seller}.`);
          await loadBrowse();
        } catch (err) {
          showNote(err.message);
        }
      });

      actions.appendChild(buyBtn);
      actions.appendChild(offerInput);
      actions.appendChild(offerBtn);
    }

    return article;
  }

  function mineCard(listing) {
    const article = document.createElement("article");
    article.className = "listing sale-card";
    article.setAttribute("role", "listitem");
    const fish = listing.fish || {};
    const isAuc = listing.mode === "auction";
    const active = listing.status === "active";
    const left = isAuc && active
      ? Market.formatTimeLeft(listing.timeLeftMs ?? Math.max(0, listing.endsAt - serverNow))
      : listing.status;

    let detail = "";
    if (isAuc) {
      detail =
        Number(listing.currentBid) > 0
          ? `Bid ${Market.formatMoney(listing.currentBid)} by ${listing.currentBidder}`
          : `Start ${Market.formatMoney(listing.startPrice)} · no bids`;
    } else {
      detail = `BIN ${Market.formatMoney(listing.buyPrice)}`;
    }

    article.innerHTML = `
      ${window.GKS_FishSketch.portraitHtml(fish)}
      <div class="listing-top">
        <h3 class="listing-name">${Market.listingTitle(listing)}</h3>
        <p class="listing-stars">${listing.status}</p>
      </div>
      <p class="owned-meta">${isAuc ? "Auction" : "Buy It Now"} · ${detail}</p>
      <p class="owned-meta">${active && isAuc ? `Ends in ${left}` : left}${listing.salePrice ? ` · Sold ${Market.formatMoney(listing.salePrice)}` : ""}</p>
      <div class="manage-actions sale-actions"></div>
      <div class="offer-list"></div>
    `;

    const actions = article.querySelector(".sale-actions");
    if (active) {
      const canCancel =
        listing.mode === "bin" ||
        (listing.mode === "auction" && !listing.currentBidder);
      if (canCancel) {
        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "action action-quiet";
        cancelBtn.textContent = "Cancel & Return Fish";
        cancelBtn.addEventListener("click", async () => {
          try {
            const data = await marketApi.cancel(listing.id);
            applyServerSave(data.save);
            showNote("Listing cancelled. Fish returned to holding.");
            await loadMine();
            scheduleSave();
          } catch (err) {
            showNote(err.message);
          }
        });
        actions.appendChild(cancelBtn);
      } else {
        const note = document.createElement("p");
        note.className = "owned-meta holding-hint";
        note.textContent = "Auction has bids — cannot cancel.";
        actions.appendChild(note);
      }
    }

    const offerBox = article.querySelector(".offer-list");
    const pending = (listing.offers || []).filter((o) => o.status === "pending");
    if (active && listing.mode === "bin" && pending.length) {
      pending.forEach((offer) => {
        const row = document.createElement("div");
        row.className = "offer-row";
        row.innerHTML = `
          <span>${offer.buyer} offers ${Market.formatMoney(offer.amount)}</span>
        `;
        const accept = document.createElement("button");
        accept.type = "button";
        accept.className = "action";
        accept.textContent = "Accept";
        accept.addEventListener("click", async () => {
          try {
            const data = await marketApi.respondOffer(listing.id, offer.id, true);
            applyServerSave(data.save);
            showNote(`Accepted offer from ${offer.buyer} for ${Market.formatMoney(offer.amount)}.`);
            await loadMine();
            scheduleSave();
          } catch (err) {
            showNote(err.message);
          }
        });
        const reject = document.createElement("button");
        reject.type = "button";
        reject.className = "action action-quiet";
        reject.textContent = "Reject";
        reject.addEventListener("click", async () => {
          try {
            await marketApi.respondOffer(listing.id, offer.id, false);
            showNote(`Rejected offer from ${offer.buyer}.`);
            await loadMine();
          } catch (err) {
            showNote(err.message);
          }
        });
        row.appendChild(accept);
        row.appendChild(reject);
        offerBox.appendChild(row);
      });
    }

    return article;
  }

  async function loadBrowse() {
    const data = await marketApi.listings();
    serverNow = data.now || Date.now();
    browseListings = data.listings || [];
    els.browseList.innerHTML = "";
    els.browseEmpty.hidden = browseListings.length > 0;
    browseListings.forEach((l) => els.browseList.appendChild(browseCard(l)));
  }

  async function loadMine() {
    const data = await marketApi.mine();
    serverNow = data.now || Date.now();
    mineListings = data.listings || [];
    els.mineList.innerHTML = "";
    els.mineEmpty.hidden = mineListings.length > 0;
    mineListings.forEach((l) => els.mineList.appendChild(mineCard(l)));
  }

  async function refreshTab() {
    try {
      if (activeTab === "browse") await loadBrowse();
      else if (activeTab === "sell") renderSellFish();
      else if (activeTab === "mine") await loadMine();
    } catch (err) {
      showNote(err.message);
    }
  }

  async function handleList(event) {
    event.preventDefault();
    if (!selectedFishId) return;
    try {
      const payload =
        sellMode === "auction"
          ? {
              mode: "auction",
              fishId: selectedFishId,
              startPrice: Number(els.sellStartPrice.value),
              durationHours: Number(els.sellDuration.value),
            }
          : {
              mode: "bin",
              fishId: selectedFishId,
              buyPrice: Number(els.sellBuyPrice.value),
            };
      const data = await marketApi.list(payload);
      applyServerSave(data.save);
      selectedFishId = null;
      showNote(
        sellMode === "auction"
          ? `Auction listed for ${Market.formatMoney(payload.startPrice)} · ${payload.durationHours}h.`
          : `Buy It Now listed for ${Market.formatMoney(payload.buyPrice)}.`,
      );
      renderSellFish();
      scheduleSave();
      setTab("mine");
    } catch (err) {
      showNote(err.message);
    }
  }

  function startGame(saveData) {
    state = Session.normalizeSave(saveData);
    showNote("");
    selectedFishId = null;
    showGame();
    renderWallet();
    setSellMode("auction");
    setTab("browse");
    if (timerId) clearInterval(timerId);
    timerId = setInterval(() => {
      if (activeTab === "browse") {
        loadBrowse().catch(() => {});
      } else if (activeTab === "mine") {
        loadMine().catch(() => {});
      }
    }, 15000);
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
  els.tabBrowse.addEventListener("click", () => setTab("browse"));
  els.tabSell.addEventListener("click", () => setTab("sell"));
  els.tabMine.addEventListener("click", () => setTab("mine"));
  els.modeAuction.addEventListener("click", () => setSellMode("auction"));
  els.modeBin.addEventListener("click", () => setSellMode("bin"));
  els.sellForm.addEventListener("submit", handleList);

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
