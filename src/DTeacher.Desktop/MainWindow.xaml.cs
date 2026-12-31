using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using System.Windows;
using System.Windows.Input;
using DTeacher.Api;
using Microsoft.AspNetCore.Builder;
using Microsoft.Web.WebView2.Core;

namespace DTeacher.Desktop;

public partial class MainWindow : Window
{
    private WebApplication? _webApp;
    private bool _isShuttingDown;
    private bool _isFullScreen;
    private WindowStyle _prevWindowStyle;
    private ResizeMode _prevResizeMode;
    private WindowState _prevWindowState;

    public MainWindow()
    {
        InitializeComponent();
        Loaded += MainWindow_Loaded;
        Closing += MainWindow_Closing;
        PreviewKeyDown += MainWindow_PreviewKeyDown;
    }

    private void MainWindow_PreviewKeyDown(object sender, KeyEventArgs e)
    {
        if (e.Key == Key.F11)
        {
            SetFullScreen(!_isFullScreen);
            e.Handled = true;
        }
        else if (e.Key == Key.Escape && _isFullScreen)
        {
            SetFullScreen(false);
            e.Handled = true;
        }
    }

    private void SetFullScreen(bool enable)
    {
        if (_isFullScreen == enable) return;

        if (enable)
        {
            _prevWindowStyle = WindowStyle;
            _prevResizeMode = ResizeMode;
            _prevWindowState = WindowState;

            if (WindowState == WindowState.Maximized)
                WindowState = WindowState.Normal;

            WindowStyle = WindowStyle.None;
            ResizeMode = ResizeMode.NoResize;
            WindowState = WindowState.Maximized;
            _isFullScreen = true;
        }
        else
        {
            ResizeMode = _prevResizeMode;
            WindowStyle = _prevWindowStyle;
            WindowState = _prevWindowState;
            _isFullScreen = false;
        }

        try
        {
            var payload = JsonSerializer.Serialize(new { type = "fullscreen-changed", fullscreen = _isFullScreen });
            Browser.CoreWebView2?.PostWebMessageAsString(payload);
        }
        catch
        {
            // Ignore if WebView2 is not ready
        }
    }

    private async void MainWindow_Loaded(object sender, RoutedEventArgs e)
    {
        try
        {
            var preferredPort = ReadPreferredPort();
            var port = PickAvailableLoopbackPort(preferredPort);
            var browserUrl = $"http://127.0.0.1:{port}";
            var listenUrl = ReadLanAccessEnabled() ? $"http://0.0.0.0:{port}" : browserUrl;

            _webApp = await DTeacherHostFactory.BuildAndInitializeAsync([], overrideUrl: listenUrl);
            await _webApp.StartAsync();

            var userDataFolder = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "DTeacher",
                "WebView2");
            Directory.CreateDirectory(userDataFolder);

            var env = await CoreWebView2Environment.CreateAsync(null, userDataFolder);
            await Browser.EnsureCoreWebView2Async(env);

            var settings = Browser.CoreWebView2.Settings;
            settings.IsStatusBarEnabled = false;
            settings.AreDefaultContextMenusEnabled = true;

            Browser.CoreWebView2.WebMessageReceived += (_, args) =>
            {
                try
                {
                    var raw = args.TryGetWebMessageAsString();
                    if (string.IsNullOrWhiteSpace(raw)) return;
                    using var doc = JsonDocument.Parse(raw);
                    var root = doc.RootElement;
                    if (root.ValueKind == JsonValueKind.Object &&
                        root.TryGetProperty("type", out var typeProp) &&
                        typeProp.GetString() == "set-fullscreen" &&
                        root.TryGetProperty("fullscreen", out var fsProp) &&
                        (fsProp.ValueKind == JsonValueKind.True || fsProp.ValueKind == JsonValueKind.False))
                    {
                        var enable = fsProp.GetBoolean();
                        Dispatcher.Invoke(() => SetFullScreen(enable));
                    }
                }
                catch
                {
                    // Ignore malformed messages
                }
            };

            Browser.CoreWebView2.ContainsFullScreenElementChanged += (_, _) =>
            {
                Dispatcher.Invoke(() => SetFullScreen(Browser.CoreWebView2.ContainsFullScreenElement));
            };

            Browser.CoreWebView2.PermissionRequested += (_, args) =>
            {
                if (args.PermissionKind == CoreWebView2PermissionKind.Notifications)
                {
                    args.State = CoreWebView2PermissionState.Allow;
                }
            };

            Browser.CoreWebView2.NewWindowRequested += (_, args) =>
            {
                if (Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri) &&
                    (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps) &&
                    !uri.IsLoopback)
                {
                    args.Handled = true;
                    Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
                }
            };

            Browser.NavigationCompleted += (_, args) =>
            {
                if (args.IsSuccess)
                {
                    LoadingOverlay.Visibility = Visibility.Collapsed;
                    Browser.Visibility = Visibility.Visible;
                }
            };

            Browser.CoreWebView2.Navigate(browserUrl);
        }
        catch (Exception ex)
        {
            StatusTitle.Text = "启动失败";
            StatusDetail.Text = ex.Message;
            MessageBox.Show(
                $"启动 D老师学习助手时出错：\n{ex.Message}",
                "D老师学习助手",
                MessageBoxButton.OK,
                MessageBoxImage.Error);
        }
    }

    private async void MainWindow_Closing(object? sender, CancelEventArgs e)
    {
        if (_isShuttingDown) return;
        _isShuttingDown = true;

        var app = _webApp;
        _webApp = null;
        if (app is not null)
        {
            try
            {
                using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(3));
                await app.StopAsync(cts.Token);
                await app.DisposeAsync();
            }
            catch
            {
                // Ignore shutdown race errors
            }
        }
    }

    private static int ReadPreferredPort()
    {
        var raw = Environment.GetEnvironmentVariable("APP_PORT");
        if (int.TryParse(raw, out var envPort) && envPort is > 0 and <= 65535)
            return envPort;

        var root = DTeacherHostFactory.LocateSolutionRoot();
        var envFile = Path.Combine(root, ".env");
        if (File.Exists(envFile))
        {
            foreach (var line in File.ReadLines(envFile))
            {
                var trimmed = line.TrimStart('\uFEFF').Trim();
                if (!trimmed.StartsWith("APP_PORT=", StringComparison.Ordinal)) continue;
                var value = trimmed["APP_PORT=".Length..].Trim();
                if (int.TryParse(value, out var filePort) && filePort is > 0 and <= 65535)
                    return filePort;
            }
        }

        return 8000;
    }

    private static bool ReadLanAccessEnabled()
    {
        var raw = Environment.GetEnvironmentVariable("ENABLE_LAN_ACCESS");
        if (!string.IsNullOrWhiteSpace(raw))
            return string.Equals(raw.Trim(), "true", StringComparison.OrdinalIgnoreCase) || raw.Trim() == "1";

        var root = DTeacherHostFactory.LocateSolutionRoot();
        var envFile = Path.Combine(root, ".env");
        if (File.Exists(envFile))
        {
            foreach (var line in File.ReadLines(envFile))
            {
                var trimmed = line.TrimStart('\uFEFF').Trim();
                if (!trimmed.StartsWith("ENABLE_LAN_ACCESS=", StringComparison.Ordinal)) continue;
                var value = trimmed["ENABLE_LAN_ACCESS=".Length..].Trim();
                return string.Equals(value, "true", StringComparison.OrdinalIgnoreCase) || value == "1";
            }
        }

        return false;
    }

    private static int PickAvailableLoopbackPort(int preferredPort)
    {
        try
        {
            using var preferred = new TcpListener(IPAddress.Loopback, preferredPort);
            preferred.Start();
            preferred.Stop();
            return preferredPort;
        }
        catch (SocketException)
        {
            using var ephemeral = new TcpListener(IPAddress.Loopback, 0);
            ephemeral.Start();
            var port = ((IPEndPoint)ephemeral.LocalEndpoint).Port;
            ephemeral.Stop();
            return port;
        }
    }
}
