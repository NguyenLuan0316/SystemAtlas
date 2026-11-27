using ECommerce;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddControllers();
builder.Services.AddSingleton<CartRepository>();
builder.Services.AddScoped<CartService>();
builder.Services.AddHostedService<InventorySync>();
var app = builder.Build();
app.MapControllers();
app.Run();

