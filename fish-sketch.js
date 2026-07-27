(() => {
  const COLORWAY_VARIANT = {
    Red: "orange",
    Orange: "orange",
    Yellow: "orange",
    Chocolate: "orange",
    Blue: "orange",
    White: "parti",
    "Red & White": "parti",
    Sarasa: "parti",
    Tricolor: "calico",
    Calico: "calico",
    Edonishiki: "calico",
    "Butterfly Calico": "calico",
    Sakura: "parti",
    Panda: "parti",
    "Panda Moor": "parti",
    Black: "dark",
    "Black Moor": "dark",
    "Butterfly Black": "dark",
    Redcap: "redcap",
    "Jade Seal": "orange",
    "Crown Pearlscale": "orange",
    "Ping-Pong Pearl": "orange",
  };

  const WARM_FILTER = {
    Red: "hue-rotate(-12deg) saturate(1.2) brightness(0.96)",
    Orange: "none",
    Yellow: "hue-rotate(28deg) saturate(1.15) brightness(1.08)",
    Chocolate: "hue-rotate(-28deg) saturate(0.8) brightness(0.72)",
    Blue: "hue-rotate(168deg) saturate(0.65) brightness(0.88)",
    "Jade Seal": "hue-rotate(-8deg) saturate(1.1)",
    "Crown Pearlscale": "none",
    "Ping-Pong Pearl": "hue-rotate(8deg) saturate(1.05) brightness(1.04)",
  };

  function variantFor(fish) {
    if (fish.breedId === "oranda" && fish.colorway === "Redcap") return "redcap";
    const mapped = COLORWAY_VARIANT[fish.colorway] || "orange";
    if (mapped === "redcap" && fish.breedId !== "oranda") return "parti";
    return mapped;
  }

  function imagePath(fish) {
    const variant = variantFor(fish);
    return `assets/fish/${fish.breedId}-${variant}.png`;
  }

  function sizeScale(inches) {
    const t = (Number(inches) - 1.5) / 8.5;
    return 0.78 + Math.max(0, Math.min(1, t)) * 0.34;
  }

  function qualityFilter(stars, colorway) {
    const warm = WARM_FILTER[colorway];
    const base = warm && warm !== "none" ? warm : "";
    const starBoost =
      stars >= 5
        ? "contrast(1.08) saturate(1.08)"
        : stars >= 4
          ? "contrast(1.04) saturate(1.04)"
          : stars <= 1
            ? "contrast(0.92) saturate(0.9) brightness(0.97)"
            : "";
    return [base, starBoost].filter(Boolean).join(" ") || "none";
  }

  function portraitHtml(fish) {
    if (fish && fish.lifeStage === "egg") {
      return `
        <div class="fish-portrait egg-portrait" aria-label="Unhatched ${fish.breedName} egg">
          <span class="egg-glyph">🥚</span>
          <span class="egg-caption">${fish.breedName} egg</span>
        </div>
      `;
    }
    const scale = sizeScale(fish.sizeInches);
    const filter = qualityFilter(fish.stars, fish.colorway);
    const src = imagePath(fish);
    const alt = `${fish.colorway} ${fish.breedName} oil painting`;

    return `
      <div class="fish-portrait" style="--fish-scale:${scale};--fish-filter:${filter}">
        <img src="${src}" alt="${alt}" width="512" height="512" loading="lazy" draggable="false" />
      </div>
    `;
  }

  window.GKS_FishSketch = {
    portraitHtml,
    imagePath,
    sizeScale,
  };
})();
