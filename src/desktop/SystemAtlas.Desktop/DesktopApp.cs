using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Windows;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace SystemAtlas.Desktop;

internal static class DesktopApp
{
    private static readonly Uri Address = new("http://127.0.0.1:5183/");
    private const string DesktopHeader = "X-SystemAtlas-Desktop";
    private const string WebViewDownload = "https://developer.microsoft.com/microsoft-edge/webview2/";

    [STAThread]
    private static int Main(string[] args)
    {
        var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SystemAtlas", "desktop");
        if (args is ["--check-package", var report])
        {
            return PackageCheck.Run(data, report);
        }

        using var instance = new Mutex(true, "Local\\SystemAtlas.Desktop", out var first);
        if (!first)
        {
            MessageBox.Show("SystemAtlas is already running.", "SystemAtlas");
            return 0;
        }

        var desktop = new Application();
        var window = new Window
        {
            Title = "SystemAtlas",
            Width = 1440,
            Height = 900,
            MinWidth = 900,
            MinHeight = 560,
            WindowStartupLocation = WindowStartupLocation.CenterScreen,
            Content = new System.Windows.Controls.TextBlock { Text = "Opening SystemAtlas…", Margin = new Thickness(24) }
        };

        using var stopping = new CancellationTokenSource();
        Task<WebApplication>? server = null;
        var browser = new WebView2();
        window.Loaded += async (_, _) =>
        {
            try
            {
                var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
                server = Task.Run(() => StartServerAsync(data, token, stopping.Token));
                await server;
                if (stopping.IsCancellationRequested) return;

                var webEnvironment = await CoreWebView2Environment.CreateAsync(userDataFolder: Path.Combine(data, "WebView"));
                if (stopping.IsCancellationRequested) return;
                window.Content = browser;
                await browser.EnsureCoreWebView2Async(webEnvironment);
                if (stopping.IsCancellationRequested) return;
                ConfigureBrowser(browser.CoreWebView2, token);
                browser.Source = Address;
            }
            catch (WebView2RuntimeNotFoundException)
            {
                MessageBox.Show("Microsoft Edge WebView2 Runtime is required. Install it from:\n" + WebViewDownload, "SystemAtlas", MessageBoxButton.OK, MessageBoxImage.Warning);
                window.Close();
            }
            catch (Exception error) when (!stopping.IsCancellationRequested)
            {
                MessageBox.Show("Could not start SystemAtlas.\n\n" + error.Message, "SystemAtlas", MessageBoxButton.OK, MessageBoxImage.Error);
                window.Close();
            }
            catch (Exception) when (stopping.IsCancellationRequested) { }
        };
        window.Closed += (_, _) =>
        {
            stopping.Cancel();
            browser.Dispose();
        };
        desktop.Run(window);

        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(8));
            var app = server?.GetAwaiter().GetResult();
            if (app is not null)
            {
                app.StopAsync(timeout.Token).GetAwaiter().GetResult();
                app.DisposeAsync().AsTask().GetAwaiter().GetResult();
            }
        }
        catch (Exception error)
        {
            System.Diagnostics.Trace.WriteLine(error);
        }
        return 0;
    }

    private static async Task<WebApplication> StartServerAsync(string data, string token, CancellationToken cancellationToken)
    {
        var app = await CreateServerAsync(data, data, token);
        try
        {
            await app.StartAsync(cancellationToken);
            return app;
        }
        catch
        {
            await app.DisposeAsync();
            throw;
        }
    }

    internal static Task<WebApplication> CreateServerAsync(string data, string runtimeData, string token)
    {
        var payload = DesktopPayload.Extract(runtimeData);
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            ApplicationName = typeof(global::Program).Assembly.GetName().Name,
            ContentRootPath = payload,
            WebRootPath = Path.Combine(payload, "wwwroot")
        });
        builder.Configuration["ATLAS_DATA"] = data;
        builder.Configuration["ATLAS_ANALYZER"] = Path.Combine(payload, "analyzer", "analyze.mjs");
        builder.Configuration["ATLAS_NODE"] = Path.Combine(payload, "analyzer", "node.exe");
        builder.Configuration["ATLAS_DESKTOP_TOKEN"] = token;
        builder.WebHost.ConfigureKestrel(options => options.Listen(IPAddress.Loopback, Address.Port));

        return global::Program.CreateAppAsync(builder);
    }

    private static void ConfigureBrowser(CoreWebView2 web, string token)
    {
        web.Settings.IsWebMessageEnabled = false;
        web.Settings.AreHostObjectsAllowed = false;
        web.Settings.IsStatusBarEnabled = false;
        web.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
        web.WebResourceRequested += (_, args) =>
        {
            if (IsLocal(args.Request.Uri)) args.Request.Headers.SetHeader(DesktopHeader, token);
            else args.Response = web.Environment.CreateWebResourceResponse(null, 403, "Forbidden", "");
        };
        web.NavigationStarting += (_, args) => args.Cancel = !IsLocal(args.Uri);
        web.NewWindowRequested += (_, args) => args.Handled = true;
    }

    private static bool IsLocal(string value) =>
        Uri.TryCreate(value, UriKind.Absolute, out var uri) && uri.Scheme == Address.Scheme && uri.Host == Address.Host && uri.Port == Address.Port;
}

