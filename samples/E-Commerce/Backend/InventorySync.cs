using Microsoft.Extensions.Hosting;

namespace ECommerce;

public sealed class InventorySync : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(5));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            await UpdateInventoryAsync(stoppingToken);
        }
    }

    private static Task UpdateInventoryAsync(CancellationToken token) => Task.Delay(25, token);
}

