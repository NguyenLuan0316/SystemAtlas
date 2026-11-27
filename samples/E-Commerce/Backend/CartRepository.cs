namespace ECommerce;

public sealed record CartItem(int Id, int Quantity, decimal UnitPrice);

public sealed class CartRepository
{
    private readonly System.Collections.Concurrent.ConcurrentDictionary<int, CartItem> _items = new();

    public void Save(CartItem item) => _items[item.Id] = item;

    public void Remove(int id) => _items.TryRemove(id, out _);

    public decimal Total() => _items.Values.Sum(item => item.Quantity * item.UnitPrice);
}

