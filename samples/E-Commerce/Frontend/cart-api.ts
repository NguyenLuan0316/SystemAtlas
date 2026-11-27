export function removeProduct() {
  return fetch('/api/cart/products/2', { method: 'DELETE' });
}

export function addProduct() {
  return fetch('/api/cart/products/2', { method: 'POST' });
}

