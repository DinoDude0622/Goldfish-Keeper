(() => {
  const DOMAIN = "goldfishkeepersimulator.com";
  const LOCAL_DEV_URL = "http://localhost:3847";
  const PUBLIC_URL = `https://${DOMAIN}`;
  const host = window.location.hostname;
  const isLocal =
    host === "localhost" || host === "127.0.0.1" || host.endsWith(".local");

  function serverUnreachableMessage() {
    if (isLocal) {
      return `Cannot reach the game server. Run npm start and open ${LOCAL_DEV_URL}`;
    }
    return `Cannot reach the game server. Visit ${PUBLIC_URL} and try again.`;
  }

  function openViaServerMessage() {
    if (isLocal) {
      return `Open the game via the server: run npm start, then visit ${LOCAL_DEV_URL}`;
    }
    return `Open the game at ${PUBLIC_URL}`;
  }

  window.GKS_SITE = {
    domain: DOMAIN,
    publicUrl: PUBLIC_URL,
    localDevUrl: LOCAL_DEV_URL,
    isLocal,
    playUrl: isLocal ? window.location.origin : PUBLIC_URL,
    serverUnreachableMessage,
    openViaServerMessage,
  };
})();
