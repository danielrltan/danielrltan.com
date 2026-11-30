let owner: string | null = null;

const layer = () => (typeof document === "undefined" ? null : document.getElementById("seam-layer"));

export function claimOverlay(id: string): HTMLElement | null {
  const el = layer();
  if (!el) return null;
  if (owner && owner !== id) {
    if (import.meta.env.DEV) throw new Error(`#seam-layer is held by '${owner}', '${id}' cannot claim it`);
    return null;
  }
  owner = id;
  el.replaceChildren();
  const child = document.createElement("div");
  el.appendChild(child);
  el.style.visibility = "visible";
  return child;
}

export function releaseOverlay(id: string): void {
  if (owner !== id) return;
  owner = null;
  const el = layer();
  if (!el) return;
  el.replaceChildren();
  el.style.visibility = "hidden";
}

export const overlayOwner = () => owner;
