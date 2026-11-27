import { addProduct, removeProduct } from './cart-api';

export function CartPage() {
  return <section aria-label="Cart actions">
    <button onClick={() => void addProduct()}>Add product</button>
    <button onClick={() => void removeProduct()}>Remove product</button>
  </section>;
}

