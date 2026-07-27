(() => {
  const Session = window.GKS_Session;
  const Aging = window.GKS_Aging;
  const Aq = window.GKS_Aquariums;
  const { starsLabel, resaleValue } = window.GKS_Marketplace;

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
    hubNote: document.getElementById("hub-note"),
    tankList: document.getElementById("tank-list"),
    tanksEmpty: document.getElementById("tanks-empty"),
    manageTitle: document.getElementById("manage-title"),
    manageSub: document.getElementById("manage-sub"),
    managePanel: document.getElementById("manage-panel"),
    manageStats: document.getElementById("manage-stats"),
    tankFishList: document.getElementById("tank-fish-list"),
    tankFishEmpty: document.getElementById("tank-fish-empty"),
    holdingList: document.getElementById("holding-list"),
    holdingEmpty: document.getElementById("holding-empty"),
  };

  let authMode = "login";
  let token = localStorage.getItem(Session.TOKEN_KEY) || "";
  let username = "";
  let state = null;
  let selectedTankId = null;
  let timerId = null;
  let saveTimer = null;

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

  function formatMoney(n) {
    return `$${Number(n).toLocaleString("en-US")}`;
  }

  function renderWallet() {
    els.wallet.textContent = formatMoney(state.money);
  }

  function showHubNote(text) {
    if (!text) {
      els.hubNote.hidden = true;
      els.hubNote.textContent = "";
      return;
    }
    els.hubNote.hidden = false;
    els.hubNote.textContent = text;
  }

  function processAging() {
    if (!state) return;
    const beforeTanks = state.aquariums.length;
    const beforeOwned = state.owned.length;
    const beforeCare = JSON.stringify(
      (state.owned || []).map((f) => [
        f.id,
        f.sizeInches,
        f.maxSizeInches,
        f.health,
        f.foodGrams,
        f.foodUpdatedAt,
        f.lastGrowthAt,
      ]),
    );
    const result = Session.processWorldAging(state);
    state = result.state;
    if (selectedTankId && !state.aquariums.some((t) => t.id === selectedTankId)) {
      selectedTankId = null;
    }
    const afterCare = JSON.stringify(
      (state.owned || []).map((f) => [
        f.id,
        f.sizeInches,
        f.maxSizeInches,
        f.health,
        f.foodGrams,
        f.foodUpdatedAt,
        f.lastGrowthAt,
      ]),
    );
    if (
      result.diedFish.length ||
      result.expiredTanks.length ||
      (result.hatched && result.hatched.length) ||
      (result.graduated && result.graduated.length)
    ) {
      const parts = [];
      if (result.diedFish.length) {
        parts.push(
          result.diedFish
            .map((f) => {
              const why =
                f.deathReason === "starvation" ? "starved" : "died of old age";
              return `${f.colorway} ${f.breedName} (${why})`;
            })
            .join(", "),
        );
      }
      if (result.expiredTanks.length) {
        parts.push(
          `${result.expiredTanks.map((t) => `${t.sizeGallons}g`).join(", ")} aquarium(s) reached ${Aq.lifespanLabel()} and were retired. Fish returned to holding.`,
        );
      }
      if (result.hatched && result.hatched.length) {
        parts.push(
          `${result.hatched.length} egg(s) hatched — sex, color, and quality revealed.`,
        );
      }
      if (result.graduated && result.graduated.length) {
        parts.push(
          `${result.graduated.length} fish reached 1 year and left the breeder (now in holding).`,
        );
      }
      showHubNote(parts.join(" · "));
      scheduleSave();
    } else if (
      beforeTanks !== state.aquariums.length ||
      beforeOwned !== state.owned.length ||
      beforeCare !== afterCare
    ) {
      scheduleSave();
    }
  }

  function selectedTank() {
    return state.aquariums.find((t) => t.id === selectedTankId) || null;
  }

  function tankCard(tank) {
    const now = Aq.nowMs();
    const age = Aq.formatAge(Aq.ageMonthsAt(tank, now));
    const stocked = tank.fishIds.length;
    const breeder = Aq.isBreeder(tank);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `tank-card${tank.id === selectedTankId ? " selected" : ""}${breeder ? " breeder-card" : ""}`;
    btn.setAttribute("role", "listitem");
    btn.innerHTML = `
      <div class="equip-visual${breeder ? " equip-breeder" : ""}" data-gallons="${tank.sizeGallons}">
        <span class="equip-gallons">${tank.sizeGallons}g</span>
        <span class="equip-capacity">${stocked} / ${tank.capacity} ${breeder ? "spawn" : "fish"}</span>
      </div>
      <div class="listing-top">
        <h3 class="listing-name">${tank.sizeGallons} Gallon${breeder ? " Breeder" : ""}${tank.isStarter ? " (Starter)" : ""}</h3>
        <p class="listing-stars">${breeder ? "Eggs & under 1 yr" : `${age} / ${Aq.lifespanLabel()}`}</p>
      </div>
      ${Aq.waterBarHtml(tank, now)}
    `;
    btn.addEventListener("click", () => {
      selectedTankId = tank.id;
      renderHub();
    });
    return btn;
  }

  function fishManageCard(fish, mode) {
    const now = Aging.nowMs();
    const Care = window.GKS_Care;
    const Breeding = window.GKS_Breeding;
    const article = document.createElement("article");
    article.className = "owned-item";
    article.setAttribute("role", "listitem");
    const actionLabel = mode === "in-tank" ? "Remove to Holding" : "Add to Tank";
    const inTank = mode === "in-tank";

    if (Breeding && Breeding.isEgg(fish)) {
      article.innerHTML = `
        ${window.GKS_FishSketch.portraitHtml(fish)}
        <div class="listing-top">
          <h3 class="listing-name">${fish.breedName} Egg</h3>
          <p class="listing-stars">Unhatched</p>
        </div>
        <p class="owned-meta">${Breeding.eggStatus(fish, now)}</p>
        <div class="manage-actions">
          <button type="button" class="action action-quiet manage-fish-btn">${actionLabel}</button>
        </div>
      `;
      article.querySelector(".manage-fish-btn").addEventListener("click", () => {
        if (mode === "in-tank") {
          const result = Session.removeFishFromTank(state, fish.id);
          if (result.ok) {
            state = result.state;
            scheduleSave();
            renderHub();
          }
        } else {
          const tank = selectedTank();
          if (!tank) return;
          const result = Session.assignFishToTank(state, fish.id, tank.id);
          if (!result.ok) {
            showHubNote(result.error);
            return;
          }
          state = result.state;
          scheduleSave();
          showHubNote("");
          renderHub();
        }
      });
      return article;
    }

    const cared = Care.ensureCareFields(fish, now);
    const need = Care.gramsToFill(cared, now);
    const meal = Care.mealCostGrams();
    const stock = Care.totalFeedGrams(state.inventory);
    const canFeed = inTank && need > 0 && stock + 1e-9 >= meal;
    const value = resaleValue(cared, now);
    const paid = Number(cared.paidPrice ?? cared.price) || 0;

    let feedLabel = "Feed";
    if (!inTank) feedLabel = "Can't Feed";
    else if (need <= 0) feedLabel = "Full";
    else if (stock < meal) feedLabel = `Need ${meal}g`;
    else feedLabel = `Feed (−${meal}g)`;

    article.innerHTML = `
      ${window.GKS_FishSketch.portraitHtml(cared)}
      <div class="listing-top">
        <h3 class="listing-name">${cared.colorway} ${cared.breedName}</h3>
        <p class="listing-stars">${starsLabel(cared.stars)}</p>
      </div>
      ${Care.foodBarHtml(cared, now)}
      <p class="owned-meta">${cared.sizeInches}&quot; / ${cared.maxSizeInches}&quot; max · HP ${Math.round(cared.health)}</p>
      <p class="owned-meta">${Care.feedStatus(cared, now)} · ${cared.sex} · ${Aging.formatAge(Aging.ageMonthsAt(cared, now))}</p>
      <p class="owned-meta">Paid $${paid} · Worth $${value}</p>
      <div class="manage-actions">
        ${inTank ? `<button type="button" class="action feed-btn" ${canFeed ? "" : "disabled"}>${feedLabel}</button>` : `<p class="owned-meta holding-hint">Holding pauses food &amp; growth</p>`}
        <button type="button" class="action sell-btn">Sell $${value}</button>
        <button type="button" class="action action-quiet manage-fish-btn">${actionLabel}</button>
      </div>
    `;

    const feedBtn = article.querySelector(".feed-btn");
    if (feedBtn) {
      feedBtn.addEventListener("click", () => {
        const result = Care.feed(cared, state.inventory, Care.nowMs());
        if (!result.ok) {
          showHubNote(result.error || "Could not feed.");
          renderHub();
          return;
        }
        state.inventory = result.inventory;
        state.owned = state.owned.map((f) => (f.id === result.fish.id ? result.fish : f));
        scheduleSave();
        showHubNote(
          `Fed ${result.fish.colorway} ${result.fish.breedName} (−${result.consumed}g). ${Care.totalFeedGrams(state.inventory)}g food left.`,
        );
        renderHub();
      });
    }

    article.querySelector(".sell-btn").addEventListener("click", () => {
      const result = Session.sellFish(state, cared.id, Aging.nowMs());
      if (!result.ok) {
        showHubNote(result.error || "Could not sell.");
        return;
      }
      state = result.state;
      scheduleSave();
      showHubNote(
        `Sold ${result.fish.colorway} ${result.fish.breedName} for $${result.value}.`,
      );
      renderHub();
    });

    article.querySelector(".manage-fish-btn").addEventListener("click", () => {
      if (mode === "in-tank") {
        const result = Session.removeFishFromTank(state, cared.id);
        if (result.ok) {
          state = result.state;
          scheduleSave();
          renderHub();
        }
      } else {
        const tank = selectedTank();
        if (!tank) return;
        const result = Session.assignFishToTank(state, cared.id, tank.id);
        if (!result.ok) {
          showHubNote(result.error);
          return;
        }
        state = result.state;
        scheduleSave();
        showHubNote("");
        renderHub();
      }
    });
    return article;
  }

  function renderManage() {
    const tank = selectedTank();
    if (!tank) {
      els.managePanel.classList.add("hidden");
      els.manageTitle.textContent = "Select a tank";
      els.manageSub.textContent =
        "Pick an aquarium on the left to assign fish and view capacity.";
      return;
    }

    const now = Aq.nowMs();
    const cost = Aq.waterChangeCost(tank);
    const canAfford = Number(state.money) >= cost;
    els.managePanel.classList.remove("hidden");
    els.manageTitle.textContent = `${tank.sizeGallons} Gallon${Aq.isBreeder(tank) ? " Breeder" : " Aquarium"}`;
    els.manageSub.textContent = Aq.isBreeder(tank)
      ? "Breeder tank — eggs and fish under 1 year only. Adults move to holding at 1 year."
      : tank.isStarter
        ? "Starter 30g tank — water change every 48 real hours keeps fish growing."
        : "Display tank — adult fish (1 year+) only. Water change $1/gallon.";

    els.manageStats.innerHTML = `
      <div class="manage-stat"><span>Capacity</span><strong>${tank.fishIds.length} / ${tank.capacity}</strong></div>
      <div class="manage-stat"><span>Age</span><strong>${Aq.formatAge(Aq.ageMonthsAt(tank, now))} / ${Aq.lifespanLabel()}</strong></div>
      <div class="manage-stat"><span>Size</span><strong>${tank.sizeGallons} gallons</strong></div>
      <div class="manage-stat"><span>Water</span><strong>${Aq.waterPercent(tank, now)}%</strong></div>
    `;

    let waterActions = els.managePanel.querySelector(".water-actions");
    if (!waterActions) {
      waterActions = document.createElement("div");
      waterActions.className = "water-actions";
      els.manageStats.insertAdjacentElement("afterend", waterActions);
    }
    waterActions.innerHTML = `
      ${Aq.waterBarHtml(tank, now)}
      <button type="button" class="action water-change-btn" ${canAfford ? "" : "disabled"}>
        Water Change ($${cost})
      </button>
    `;
    waterActions.querySelector(".water-change-btn").addEventListener("click", () => {
      const result = Session.changeTankWater(state, tank.id, Aq.nowMs());
      if (!result.ok) {
        showHubNote(result.error || "Could not change water.");
        renderHub();
        return;
      }
      state = result.state;
      scheduleSave();
      showHubNote(`Water changed for $${result.cost}. Quality restored to 100%.`);
      renderHub();
    });

    const inTank = Session.fishInTank(state, tank.id);
    els.tankFishList.innerHTML = "";
    els.tankFishEmpty.hidden = inTank.length > 0;
    inTank.forEach((fish) => {
      els.tankFishList.appendChild(fishManageCard(fish, "in-tank"));
    });

    const holding = Session.unassignedFish(state);
    els.holdingList.innerHTML = "";
    els.holdingEmpty.hidden = holding.length > 0;
    holding.forEach((fish) => {
      els.holdingList.appendChild(fishManageCard(fish, "holding"));
    });
  }

  function renderHub() {
    processAging();
    renderWallet();
    els.tankList.innerHTML = "";
    if (!state.aquariums.length) {
      els.tanksEmpty.hidden = false;
      selectedTankId = null;
    } else {
      els.tanksEmpty.hidden = true;
      if (!selectedTankId || !state.aquariums.some((t) => t.id === selectedTankId)) {
        selectedTankId = state.aquariums[0].id;
      }
      state.aquariums.forEach((tank) => {
        els.tankList.appendChild(tankCard(tank));
      });
    }
    renderManage();
  }

  function startGame(save) {
    state = Session.normalizeSave(save);
    showHubNote("");
    showGame();
    renderHub();
    if (timerId) clearInterval(timerId);
    timerId = setInterval(renderHub, 1000);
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
      processAging();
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
