const DEFAULT_CURIO_BASE = "https://mini.orca-banjo.ts.net/curio";

async function resolveCurioBase() {
  try {
    const stored = await chrome.storage.local.get(["curioBaseUrl"]);
    if (typeof stored.curioBaseUrl === "string" && stored.curioBaseUrl.trim()) {
      return stored.curioBaseUrl.trim().replace(/\/+$/, "");
    }
  } catch {
    // Fallback to Tailnet default
  }
  return DEFAULT_CURIO_BASE;
}

function buildExperienceDeepLink(baseUrl, payload) {
  const save = payload?.save || payload?.card?.save || payload?.item || payload || {};
  const entity = payload?.entity || payload?.card?.entity || payload?.item || {};
  const id =
    save?.id ||
    save?.saveId ||
    payload?.saveId ||
    payload?.entity_id ||
    payload?.id ||
    entity?.id ||
    "";
  const kind = String(
    entity?.kind || entity?.coreType || save?.kind || payload?.kind || ""
  ).toLowerCase();
  const typePath = String(
    entity?.typePath || save?.typePath || payload?.typePath || ""
  ).toLowerCase();

  if (kind === "wine" || typePath.startsWith("/product/beverage/wine")) {
    return {
      label: "Open in Cellar →",
      href: id
        ? `${baseUrl}/cellar?wine=${encodeURIComponent(id)}`
        : `${baseUrl}/cellar`,
    };
  }
  if (kind === "book" || typePath.startsWith("/product/book")) {
    return {
      label: "Open in Library →",
      href: id
        ? `${baseUrl}/library?book=${encodeURIComponent(id)}`
        : `${baseUrl}/library`,
    };
  }
  if (kind === "film" || typePath.startsWith("/media/film")) {
    return {
      label: "Open in Cinema →",
      href: id
        ? `${baseUrl}/cinema?film=${encodeURIComponent(id)}`
        : `${baseUrl}/cinema`,
    };
  }
  if (kind === "music" || typePath.startsWith("/media/music")) {
    return {
      label: "Open Music Digest →",
      href: `${baseUrl}/music`,
    };
  }
  if (kind === "place" || typePath.startsWith("/place")) {
    return {
      label: "View on Map →",
      href: id
        ? `${baseUrl}/?board=places&view=map&item=${encodeURIComponent(id)}`
        : `${baseUrl}/?board=places&view=map`,
    };
  }
  return {
    label: "Open in Curio →",
    href: id ? `${baseUrl}/card/${encodeURIComponent(id)}` : `${baseUrl}/`,
  };
}

document.addEventListener("DOMContentLoaded", async () => {
  const titleInput = document.getElementById("title");
  const urlInput = document.getElementById("url");
  const notesInput = document.getElementById("notes");
  const form = document.getElementById("capture-form");
  const saveBtn = document.getElementById("save-btn");
  const igRefreshBtn = document.getElementById("ig-refresh-btn");
  const statusDiv = document.getElementById("status");

  if (chrome.tabs) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      titleInput.value = tab.title || "";
      urlInput.value = tab.url || "";
    }
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    saveBtn.disabled = true;
    statusDiv.className = "status";
    statusDiv.textContent = "Capturing to Curio...";

    const title = titleInput.value.trim();
    const url = urlInput.value.trim();
    const notes = notesInput.value.trim();
    const baseUrl = await resolveCurioBase();

    try {
      const res = await fetch(`${baseUrl}/api/v1/capture`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          input: url,
          ...(title ? { title } : {}),
          ...(notes ? { notes } : {}),
          channel: "chrome_extension",
        }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || `HTTP ${res.status}`);
      }

      const data = await res.json().catch(() => ({}));
      const deepLink = buildExperienceDeepLink(baseUrl, data);

      statusDiv.className = "status success";
      statusDiv.textContent = "";
      const textSpan = document.createElement("span");
      textSpan.textContent = "Saved · ";
      const linkEl = document.createElement("a");
      linkEl.href = deepLink.href;
      linkEl.textContent = deepLink.label;
      linkEl.style.color = "#C88E3E";
      linkEl.style.fontWeight = "600";
      linkEl.style.textDecoration = "underline";
      linkEl.addEventListener("click", (ev) => {
        ev.preventDefault();
        if (chrome.tabs) {
          chrome.tabs.create({ url: deepLink.href });
        }
        window.close();
      });
      statusDiv.appendChild(textSpan);
      statusDiv.appendChild(linkEl);
      saveBtn.disabled = false;
    } catch (err) {
      statusDiv.className = "status error";
      statusDiv.textContent = err?.message || `Could not reach Curio at ${baseUrl}`;
      saveBtn.disabled = false;
    }
  });

  if (igRefreshBtn) {
    igRefreshBtn.addEventListener("click", async () => {
      igRefreshBtn.disabled = true;
      statusDiv.className = "status";
      statusDiv.textContent = "Reading Instagram session...";

      try {
        const cookies = await chrome.cookies.getAll({ domain: "instagram.com" });
        const wanted = new Set(["sessionid", "csrftoken", "ds_user_id", "ig_did", "mid"]);
        const pairs = cookies
          .filter((c) => wanted.has(c.name) && c.value)
          .map((c) => `${c.name}=${c.value}`);
        const hasSessionId = cookies.some((c) => c.name === "sessionid" && c.value);

        if (!hasSessionId) {
          throw new Error("Not signed in to instagram.com in Chrome.");
        }

        const cookieHeader = pairs.join("; ");
        const baseUrl = await resolveCurioBase();
        const res = await fetch(`${baseUrl}/api/v1/sync/instagram/auth`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ cookie: cookieHeader }),
        });

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || `HTTP ${res.status}`);
        }

        statusDiv.className = "status success";
        statusDiv.textContent = "Instagram session synced to Curio.";
        setTimeout(() => window.close(), 1200);
      } catch (err) {
        statusDiv.className = "status error";
        statusDiv.textContent = err?.message || "Instagram session refresh failed";
      } finally {
        igRefreshBtn.disabled = false;
      }
    });
  }
});
