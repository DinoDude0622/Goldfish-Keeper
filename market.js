(() => {
  const AUCTION_HOURS = [12, 24, 48, 72];
  const BID_INCREMENT = 5;

  function formatMoney(n) {
    return `$${Number(n).toLocaleString("en-US")}`;
  }

  function formatTimeLeft(ms) {
    const total = Math.max(0, Math.ceil(Number(ms) / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h >= 48) {
      const d = Math.floor(h / 24);
      const rh = h % 24;
      return `${d}d ${rh}h`;
    }
    if (h > 0) return `${h}h ${m}m`;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function minBid(listing) {
    if (!listing) return 5;
    if (Number(listing.currentBid) > 0) {
      return Number(listing.currentBid) + BID_INCREMENT;
    }
    return Number(listing.startPrice) || 5;
  }

  function listingTitle(listing) {
    const f = listing.fish || {};
    return `${f.colorway || "?"} ${f.breedName || "Fish"}`;
  }

  function createMarketApi(api) {
    return {
      async listings() {
        return api("/api/market/listings");
      },
      async mine() {
        return api("/api/market/mine");
      },
      async list(payload) {
        return api("/api/market/list", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      },
      async cancel(listingId) {
        return api("/api/market/cancel", {
          method: "POST",
          body: JSON.stringify({ listingId }),
        });
      },
      async bid(listingId, amount) {
        return api("/api/market/bid", {
          method: "POST",
          body: JSON.stringify({ listingId, amount }),
        });
      },
      async buy(listingId) {
        return api("/api/market/buy", {
          method: "POST",
          body: JSON.stringify({ listingId }),
        });
      },
      async offer(listingId, amount) {
        return api("/api/market/offer", {
          method: "POST",
          body: JSON.stringify({ listingId, amount }),
        });
      },
      async respondOffer(listingId, offerId, accept) {
        return api("/api/market/offer/respond", {
          method: "POST",
          body: JSON.stringify({ listingId, offerId, accept }),
        });
      },
    };
  }

  window.GKS_Market = {
    AUCTION_HOURS,
    BID_INCREMENT,
    formatMoney,
    formatTimeLeft,
    minBid,
    listingTitle,
    createMarketApi,
  };
})();
