namespace ECommerce;

public sealed class CartService(CartRepository repository)
{
    public decimal AddProduct(int id)
    {
        repository.Save(new CartItem(id, 1, 10));
        return CalculateTotal();
    }

    public decimal RemoveProduct(int id)
    {
        repository.Remove(id);
        return CalculateTotal();
    }

    public decimal ChangeQuantity(int id, int quantity)
    {
        repository.Save(new CartItem(id, quantity, 10));
        return CalculateTotal();
    }

    public decimal ApplyDiscount(decimal amount) => Math.Max(0, CalculateTotal() - amount);

    public decimal CalculateTotal() => repository.Total();
}

