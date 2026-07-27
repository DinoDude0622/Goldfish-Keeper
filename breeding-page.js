(() => {
  const Session = window.GKS_Session;
  const Aging = window.GKS_Aging;
  const Aq = window.GKS_Aquariums;
  const Breeding = window.GKS_Breeding;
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
    breedNote: document.getElementById("breed-note"),
    maleList: document.getElementById("male-list"),
    femaleList: document.getElementById("female-list"),
    malesEmpty: document.getElementById("males-empty"),
    femalesEmpty: document.getElementById("females-empty"),
    breedPair: document.getElementById("breed-pair"),
    btnBreed: document.getElementById("btn-breed"),
    breedStatus: document.getElementById("breed-status"),
    breederSummary: document.getElementById("breeder-summary"),
    spawnList: document.getElementById("spawn-list"),
    spawnEmpty: document.getElementById("spawn-empty"),
  };

  let authMode = "login";
  let token = localStorage.getItem(Session.TOKEN_KEY) || "";
  let username = "";
  let state = null;
  let timerId = null;
  let saveTimer = null;
  let selectedMaleId = null;
  let selectedFemaleId = null;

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

  function showNote(text) {
    if (!text) {
      els.breedNote.hidden = true;
      els.breedNote.textContent = "";
      return;
    }
    els.breedNote.hidden = false;
    els.breedNote.textContent = text;
  }

  function formatMoney(n) {
    return `$${Number(n).toLocaleString("en-US")}`;
  }

  function renderWallet() {
    els.wallet.textContent = formatMoney(state.money);
  }

  function processAging() {
    if (!state) return;
    const result = Session.processWorldAging(state);
    state = result.state;
    const parts = [];
    if (result.hatched && result.hatched.length) {
      parts.push(
        `${result.hatched.length} egg(s) hatched — traits revealed in Aquarium Hub.`,
      );
    }
    if (result.graduated && result.graduated.length) {
      parts.push(
        `${result.graduated.length} fish reached 1 year and left the breeder.`,
      );
    }
    if (result.diedFish.length) {
      parts.push(
        result.diedFish
          .map((f) => `${f.colorway} ${f.breedName}`)
          .join(", ") + " died.",
      );
    }
    if (parts.length) {
      showNote(parts.join(" · "));
      scheduleSave();
    }
  }

  function adultMales() {
    const now = Aging.nowMs();
    return state.owned.filter(
      (f) => Breeding.isBreedableAdult(f, now) && f.sex === "Male",
    );
  }

  function adultFemales() {
    const now = Aging.nowMs();
    return state.owned.filter(
      (f) => Breeding.isBreedableAdult(f, now) && f.sex === "Female",
    );
  }

  function pickCard(fish, role) {
    const now = Aging.nowMs();
    const onCooldown = Breeding.isOnBreedCooldown(fish, now);
    const selected =
      role === "male" ? fish.id === selectedMaleId : fish.id === selectedFemaleId;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `owned-item breed-pick${selected ? " selected" : ""}${onCooldown ? " on-cooldown" : ""}`;
    btn.setAttribute("role", "listitem");
    btn.disabled = onCooldown;
    const cooldownNote = onCooldown
      ? `<p class="owned-meta cooldown-meta">${Breeding.breedCooldownLabel(fish, now)}</p>`
      : "";
    btn.innerHTML = `
      ${window.GKS_FishSketch.portraitHtml(fish)}
      <div class="listing-top">
        <h3 class="listing-name">${fish.colorway} ${fish.breedName}</h3>
        <p class="listing-stars">${starsLabel(fish.stars)}</p>
      </div>
      <p class="owned-meta">${fish.sex} · ${Aging.formatAge(Aging.ageMonthsAt(fish, now))} · ${fish.sizeInches}&quot;</p>
      ${cooldownNote}
    `;
    btn.addEventListener("click", () => {
      if (Breeding.isOnBreedCooldown(fish, Aging.nowMs())) return;
      if (role === "male") selectedMaleId = fish.id;
      else selectedFemaleId = fish.id;
      renderPage();
    });
    return btn;
  }

  function renderPair() {
    const male = state.owned.find((f) => f.id === selectedMaleId) || null;
    const female = state.owned.find((f) => f.id === selectedFemaleId) || null;
    const now = Aging.nowMs();

    if (!male && !female) {
      els.breedPair.innerHTML =
        `<p class="section-sub">Pick one adult male and one adult female of the same breed.</p>`;
      els.btnBreed.disabled = true;
      els.breedStatus.textContent = "";
      return;
    }

    const pairCheck =
      male && female ? Breeding.canBreedPair(male, female, now) : { ok: false, error: "" };
    const breeders = Breeding.ownedBreeders(state);
    let status = "";
    if (!breeders.length) {
      status = "Buy a 20g or 40g breeder tank in Marketplace → Equipment.";
    } else if (male && female && !pairCheck.ok) {
      status = pairCheck.error;
    } else if (male && female && pairCheck.ok) {
      status = `Ready · expect ${Breeding.SPAWN_MIN}–${Breeding.SPAWN_MAX} eggs · hatch in 12h`;
    }

    els.breedPair.innerHTML = `
      <div class="pair-slots">
        <div class="pair-slot">${male ? `${male.colorway} ${male.breedName} ♂ ${starsLabel(male.stars)}` : "Male ?"}</div>
        <span class="pair-x">×</span>
        <div class="pair-slot">${female ? `${female.colorway} ${female.breedName} ♀ ${starsLabel(female.stars)}` : "Female ?"}</div>
      </div>
    `;
    els.btnBreed.disabled = !(male && female && pairCheck.ok && breeders.length);
    els.breedStatus.textContent = status;
  }

  function renderBreeders() {
    const breeders = Breeding.ownedBreeders(state);
    if (!breeders.length) {
      els.breederSummary.innerHTML =
        `<p class="section-sub">No breeder tanks yet.</p>`;
      return;
    }
    els.breederSummary.innerHTML = breeders
      .map((t) => {
        const open = Number(t.capacity) - (t.fishIds || []).length;
        return `<div class="breeder-chip">${t.sizeGallons}g · ${t.fishIds.length}/${t.capacity} · ${open} open</div>`;
      })
      .join("");
  }

  function renderSpawns() {
    const now = Aging.nowMs();
    const eggs = state.owned.filter((f) => Breeding.isEgg(f));
    els.spawnList.innerHTML = "";
    els.spawnEmpty.hidden = eggs.length > 0;
    eggs.forEach((egg) => {
      const article = document.createElement("article");
      article.className = "owned-item";
      article.setAttribute("role", "listitem");
      article.innerHTML = `
        ${window.GKS_FishSketch.portraitHtml(egg)}
        <div class="listing-top">
          <h3 class="listing-name">${egg.breedName} Egg</h3>
          <p class="listing-stars">Parents ${egg.fatherStars}★ × ${egg.motherStars}★</p>
        </div>
        <p class="owned-meta">${Breeding.eggStatus(egg, now)}</p>
        <p class="owned-meta">${egg.fatherColorway} / ${egg.motherColorway} · color 50/50 at hatch</p>
      `;
      els.spawnList.appendChild(article);
    });
  }

  function renderPage() {
    processAging();
    renderWallet();

    const males = adultMales();
    const females = adultFemales();
    els.maleList.innerHTML = "";
    els.femaleList.innerHTML = "";
    els.malesEmpty.hidden = males.length > 0;
    els.femalesEmpty.hidden = females.length > 0;
    males.forEach((f) => els.maleList.appendChild(pickCard(f, "male")));
    females.forEach((f) => els.femaleList.appendChild(pickCard(f, "female")));

    if (selectedMaleId && !males.some((f) => f.id === selectedMaleId)) {
      selectedMaleId = null;
    }
    if (selectedFemaleId && !females.some((f) => f.id === selectedFemaleId)) {
      selectedFemaleId = null;
    }

    renderPair();
    renderBreeders();
    renderSpawns();
  }

  function doBreed() {
    const result = Session.breedFish(state, selectedMaleId, selectedFemaleId);
    if (!result.ok) {
      showNote(result.error || "Could not breed.");
      renderPage();
      return;
    }
    state = result.state;
    scheduleSave();
    showNote(
      `Spawned ${result.count} eggs in your ${result.tank.sizeGallons}g breeder. Parents rest 24 hours before breeding again. Eggs hatch in 12 real hours.`,
    );
    selectedMaleId = null;
    selectedFemaleId = null;
    renderPage();
  }

  function startGame(saveData) {
    state = Session.normalizeSave(saveData);
    showNote("");
    selectedMaleId = null;
    selectedFemaleId = null;
    showGame();
    renderPage();
    if (timerId) clearInterval(timerId);
    timerId = setInterval(renderPage, 1000);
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
  els.btnBreed.addEventListener("click", doBreed);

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
