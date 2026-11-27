using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Mvc;

namespace ECommerce;

[ApiController]
[Route("api/cart")]
[Display(Name = "Giỏ hàng", Order = 2)]
public sealed class CartController(CartService service) : ControllerBase
{
    [HttpPost("products/{id:int}")]
    [Display(Name = "Thêm sản phẩm", Order = 1, Description = "Thêm sản phẩm vào giỏ hàng và trả về tổng tiền mới.")]
    public decimal AddProduct(int id) => service.AddProduct(id);

    [HttpDelete("products/{id:int}")]
    [Display(Name = "Xóa sản phẩm", Order = 2, Description = "Xóa sản phẩm đã chọn khỏi giỏ hàng và cập nhật tổng tiền.")]
    public decimal RemoveProduct(int id) => service.RemoveProduct(id);

    [HttpPut("products/{id:int}")]
    [Display(Name = "Đổi số lượng", Order = 3, Description = "Cập nhật số lượng sản phẩm và tính lại tổng tiền.")]
    public decimal ChangeQuantity(int id, int quantity) => service.ChangeQuantity(id, quantity);

    [HttpPost("discount")]
    [Display(Name = "Áp mã giảm giá", Order = 4, Description = "Áp dụng mức giảm giá và trả về tổng tiền mới.")]
    public decimal ApplyDiscount(decimal amount) => service.ApplyDiscount(amount);

    [HttpGet("total")]
    [Display(Name = "Tính tổng tiền", Order = 5)]
    public decimal CalculateTotal() => service.CalculateTotal();
}

