using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Mvc;

namespace ECommerce;

[ApiController]
[Route("api/products")]
[Display(Name = "Sản phẩm", Order = 1)]
public sealed class ProductsController : ControllerBase
{
    [HttpGet]
    [Display(Name = "Danh sách sản phẩm")]
    public string[] ListProducts() => ["Bàn phím", "Chuột"];
}

[ApiController]
[Route("api/orders")]
[Display(Name = "Đơn hàng", Order = 3)]
public sealed class OrdersController(CartService cart) : ControllerBase
{
    [HttpPost]
    [Display(Name = "Tạo đơn hàng")]
    public decimal PlaceOrder() => cart.CalculateTotal();
}

[ApiController]
[Route("api/accounts")]
[Display(Name = "Tài khoản", Order = 4)]
public sealed class AccountsController : ControllerBase
{
    [HttpGet("profile")]
    [Display(Name = "Xem hồ sơ")]
    public object ViewProfile() => new { Name = "Sample customer" };
}

