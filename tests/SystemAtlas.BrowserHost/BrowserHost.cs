using System.Net.Http;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace SystemAtlas.BrowserTests;

internal static class BrowserHost
{
    private static async Task Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        Console.InputEncoding = new UTF8Encoding(false);
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        Environment.SetEnvironmentVariable("ATLAS_DATA", args[1]);
        Environment.SetEnvironmentVariable("Logging__LogLevel__Default", "None");
        await using var factory = new WebApplicationFactory<global::Program>().WithWebHostBuilder(builder => builder.UseContentRoot(args[0]));
        using var client = factory.CreateClient();
        Console.WriteLine("ready");
        while (await Console.In.ReadLineAsync() is { } line)
        {
            var input = JsonSerializer.Deserialize<Inbound>(line, options)!;
            try
            {
                using var request = new HttpRequestMessage(new HttpMethod(input.Method), input.Path);
                if (input.Body is not null)
                {
                    request.Content = new StringContent(input.Body, Encoding.UTF8, "application/json");
                }
                using var response = await client.SendAsync(request);
                var body = await response.Content.ReadAsStringAsync();
                Console.WriteLine(JsonSerializer.Serialize(new { input.Id, status = (int)response.StatusCode, body, contentType = response.Content.Headers.ContentType?.ToString() }, options));
            }
            catch (Exception exception)
            {
                Console.WriteLine(JsonSerializer.Serialize(new { input.Id, status = 500, body = exception.Message, contentType = "text/plain" }, options));
            }
        }
    }

    private sealed record Inbound(int Id, string Method, string Path, string? Body);
}

