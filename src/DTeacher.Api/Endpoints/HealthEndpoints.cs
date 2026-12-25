using System.Net.NetworkInformation;
using System.Net.Sockets;
using DTeacher.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DTeacher.Api.Endpoints;

public static class HealthEndpoints
{
    public static void MapHealthEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/health", async (DTeacherDbContext db, CancellationToken ct) =>
        {
            var canConnect = await db.Database.CanConnectAsync(ct);
            var deckCount = canConnect ? await db.Decks.CountAsync(ct) : 0;
            var itemCount = canConnect ? await db.KnowledgeItems.CountAsync(ct) : 0;

            return Results.Ok(new
            {
                status = canConnect ? "ok" : "degraded",
                sqlite = canConnect ? "connected" : "disconnected",
                decks = deckCount,
                items = itemCount,
                lanAddresses = GetLanIpv4Addresses(),
                timestamp = DateTimeOffset.UtcNow
            });
        });
    }

    private static string[] GetLanIpv4Addresses()
    {
        try
        {
            return NetworkInterface.GetAllNetworkInterfaces()
                .Where(n => n.OperationalStatus == OperationalStatus.Up
                    && n.NetworkInterfaceType != NetworkInterfaceType.Loopback
                    && n.NetworkInterfaceType != NetworkInterfaceType.Tunnel)
                .SelectMany(n => n.GetIPProperties().UnicastAddresses)
                .Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork && !System.Net.IPAddress.IsLoopback(a.Address))
                .Select(a => a.Address.ToString())
                .Distinct()
                .ToArray();
        }
        catch
        {
            return [];
        }
    }
}
