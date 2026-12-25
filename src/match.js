// "US M 10 / W 11.5" -> "10", "10.0" -> "10". Women's-only sizes keep their "w".
function normalizeSize(value) {
  return String(value).split('/')[0].toLowerCase()
    .replace(/\b(us|size|men'?s|mens)\b/g, '')
    .replace(/\bm\s*(?=\d)/, '')
    .replace(/\s+/g, '')
    .replace(/(\d)\.0$/, '$1');
}

function matchesTitle(product, target) {
  const text = `${product.title} ${product.handle}`.toLowerCase();
  return target.keywords.every((k) => text.includes(k.toLowerCase())) &&
    !target.exclude.some((k) => text.includes(k.toLowerCase()));
}

// In-stock variants under maxPrice, in the order the sizes are listed in config.
function findVariants(products, target) {
  const wanted = target.sizes.map(normalizeSize);
  const hits = [];
  for (const product of products) {
    if (!matchesTitle(product, target)) continue;
    for (const variant of product.variants) {
      if (!variant.available || !(Number(variant.price) <= target.maxPrice)) continue;
      const options = [variant.option1, variant.option2, variant.option3].filter(Boolean).map(normalizeSize);
      const rank = wanted.findIndex((s) => options.includes(s));
      if (rank < 0) continue;
      hits.push({
        rank, variantId: variant.id, title: product.title, handle: product.handle,
        size: target.sizes[rank], price: Number(variant.price),
      });
    }
  }
  return hits.sort((a, b) => a.rank - b.rank || a.price - b.price);
}

module.exports = { findVariants, matchesTitle, normalizeSize };
