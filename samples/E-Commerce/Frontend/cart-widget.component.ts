import { Component } from '@angular/core';
import { removeProduct } from './cart-api';

@Component({
  selector: 'atlas-cart-widget',
  templateUrl: './cart-widget.component.html'
})
export class CartWidgetComponent {
  removeSelectedProduct() {
    return removeProduct();
  }
}

