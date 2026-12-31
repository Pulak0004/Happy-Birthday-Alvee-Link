(() => {
  const secret = new URLSearchParams(window.location.hash.slice(1)).get("key") || "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) return;

  const note = document.getElementById("access-note");
  note.textContent = "Opening your birthday page…";

  function bytes(base64) {
    return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
  }

  async function readBundle() {
    const manifest = await fetch("./bundle.json");
    if (!manifest.ok) throw new Error("Bundle not available.");
    const { parts } = await manifest.json();
    const chunks = await Promise.all(parts.map(async (part) => {
      const response = await fetch(`./${part}`);
      if (!response.ok) throw new Error("Bundle part not available.");
      return new Uint8Array(await response.arrayBuffer());
    }));
    const bundle = new Uint8Array(chunks.reduce((length, chunk) => length + chunk.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
      bundle.set(chunk, offset);
      offset += chunk.length;
    }
    return bundle;
  }

  function assetUrl(assets, path) {
    const url = assets.get(path);
    if (!url) throw new Error("A page asset is missing.");
    return url;
  }

  async function showPage() {
    const key = await crypto.subtle.importKey(
      "raw", bytes(secret.replaceAll("-", "+").replaceAll("_", "/")), "AES-GCM", false, ["decrypt"]
    );
    const bundle = await readBundle();
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bundle.subarray(0, 12) }, key, bundle.subarray(12));
    const { html, files } = JSON.parse(new TextDecoder().decode(decrypted));
    const assets = new Map(Object.entries(files).map(([path, { type, base64 }]) => [
      path, URL.createObjectURL(new Blob([bytes(base64)], { type }))
    ]));
    const page = new DOMParser().parseFromString(html, "text/html");

    for (const element of page.querySelectorAll("[data-private-href]")) {
      element.setAttribute("href", assetUrl(assets, element.dataset.privateHref));
    }
    for (const image of page.querySelectorAll("img[data-private-src]")) {
      image.src = assetUrl(assets, image.dataset.privateSrc);
    }
    const scriptUrls = Array.from(page.querySelectorAll("script[data-private-src]"), (script) => {
      const url = assetUrl(assets, script.dataset.privateSrc);
      script.remove();
      return url;
    });

    const meta = document.querySelectorAll('meta[name="referrer"], meta[name="robots"], meta[http-equiv]');
    document.documentElement.lang = page.documentElement.lang;
    document.head.replaceChildren(...meta, ...page.head.childNodes);
    document.body.replaceChildren(...page.body.childNodes);

    for (const url of scriptUrls) {
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.onload = resolve;
        script.onerror = reject;
        script.src = url;
        document.body.append(script);
      });
    }
  }

  showPage().catch(() => {
    note.textContent = "This link couldn’t open the page. Check that you copied the full secret link.";
  });
})();
