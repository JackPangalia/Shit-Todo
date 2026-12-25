class RateLimited extends Error {
  constructor(status, retryMs) {
    super(`HTTP ${status}, store asked us to slow down`);
    this.retryMs = retryMs;
  }
}

class Store {
  constructor(origin) {
    this.origin = origin;
    this.etag = null;
    this.products = [];
  }

  async fetchProducts() {
    const res = await fetch(`${this.origin}/products.json?limit=250`, {
      headers: { accept: 'application/json', ...(this.etag && { 'if-none-match': this.etag }) },
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 304) return this.products;
    if (res.status === 429 || res.status === 430 || res.status === 503) {
      await res.body?.cancel();
      const seconds = Number(res.headers.get('retry-after'));
      throw new RateLimited(res.status, seconds > 0 ? seconds * 1000 : null);
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`HTTP ${res.status} from products.json`);
    }
    let body;
    try { body = await res.json(); } catch { /* handled below */ }
    if (!Array.isArray(body?.products)) throw new Error('no products.json feed (not Shopify, or the store disabled it)');
    this.etag = res.headers.get('etag');
    this.products = body.products;
    return this.products;
  }

  productUrl(hit) { return `${this.origin}/products/${hit.handle}?variant=${hit.variantId}`; }

  // Shopify cart permalink: adds one unit and lands directly on checkout.
  checkoutUrl(hit) { return `${this.origin}/cart/${hit.variantId}:1`; }
}

module.exports = { Store, RateLimited };
