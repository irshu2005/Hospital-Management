using System.Globalization;
using System.Threading.RateLimiting;
using Hims.Api.Auth;
using MongoDB.Bson;

namespace Hims.Api;

public static class StartupChecks
{
    /// <summary>Fail fast on missing or weak secrets rather than starting in an insecure state.</summary>
    public static void Validate(IConfiguration config, JwtOptions jwt)
    {
        if (string.IsNullOrWhiteSpace(config["Mongo:ConnectionString"]))
            throw new InvalidOperationException("Mongo__ConnectionString is not configured.");
        if (string.IsNullOrWhiteSpace(jwt.Key) || jwt.Key.Length < 32)
            throw new InvalidOperationException("Jwt__Key must be set and at least 32 characters long.");
    }
}

public static class RateLimits
{
    public const string Login = "login";

    /// <summary>Limits login attempts per client IP (default 5 per minute) to slow password guessing.</summary>
    public static IServiceCollection AddLoginRateLimit(this IServiceCollection services, IConfiguration config)
    {
        var perMinute = config.GetValue("RateLimit:LoginPerMinute", 5);
        return services.AddRateLimiter(o =>
        {
            o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            o.AddPolicy(Login, ctx => RateLimitPartition.GetFixedWindowLimiter(
                ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                _ => new FixedWindowRateLimiterOptions { PermitLimit = perMinute, Window = TimeSpan.FromMinutes(1) }));
        });
    }
}

/// <summary>Route constraint so malformed ids return 404 instead of reaching the database layer.</summary>
public class ObjectIdRouteConstraint : IRouteConstraint
{
    public bool Match(HttpContext? httpContext, IRouter? route, string routeKey, RouteValueDictionary values, RouteDirection routeDirection) =>
        values.TryGetValue(routeKey, out var value) && ObjectId.TryParse(Convert.ToString(value, CultureInfo.InvariantCulture), out _);
}
