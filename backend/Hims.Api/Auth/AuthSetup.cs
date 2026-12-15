using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Hims.Api.Dtos;
using Hims.Api.Models;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.IdentityModel.Tokens;

namespace Hims.Api.Auth;

public class JwtOptions
{
    public string Key { get; set; } = "";
    public string Issuer { get; set; } = "hims";
    public string Audience { get; set; } = "hims";
    public int ExpiryMinutes { get; set; } = 60;
    public bool CookieSecure { get; set; } = true;
}

/// <summary>Role lists for [Authorize(Roles = ...)]. Any endpoint without one still requires a signed-in user.</summary>
public static class RoleSets
{
    public const string Admin = nameof(Role.Admin);
    public const string Doctor = nameof(Role.Doctor);
    public const string FrontDesk = "Admin,Reception";
    public const string Clinical = "Admin,Reception,Doctor";
}

public static class AuthSetup
{
    public const string CookieName = "hims_session";

    public static IServiceCollection AddHimsAuth(this IServiceCollection services, JwtOptions jwt)
    {
        services.AddSingleton(jwt);
        services.AddSingleton<TokenService>();

        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer(o =>
            {
                o.MapInboundClaims = false;
                o.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidIssuer = jwt.Issuer,
                    ValidAudience = jwt.Audience,
                    IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.Key)),
                    ClockSkew = TimeSpan.FromSeconds(30),
                    NameClaimType = "name",
                    RoleClaimType = "role",
                };
                // The token lives only in an httpOnly cookie, never in JS-accessible storage.
                o.Events = new JwtBearerEvents
                {
                    OnMessageReceived = ctx =>
                    {
                        ctx.Token = ctx.Request.Cookies[CookieName];
                        return Task.CompletedTask;
                    },
                };
            });

        services.AddAuthorization(o =>
            o.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());
        return services;
    }

    public static Actor ToActor(this ClaimsPrincipal principal) => new(
        principal.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? throw new UnauthorizedAccessException(),
        Enum.Parse<Role>(principal.FindFirstValue("role") ?? throw new UnauthorizedAccessException()),
        principal.FindFirstValue("name") ?? "");
}

public class TokenService(JwtOptions jwt)
{
    public (string Token, DateTimeOffset Expires) Issue(User user)
    {
        var expires = DateTimeOffset.UtcNow.AddMinutes(jwt.ExpiryMinutes);
        var token = new JwtSecurityToken(
            issuer: jwt.Issuer,
            audience: jwt.Audience,
            claims:
            [
                new Claim(JwtRegisteredClaimNames.Sub, user.Id),
                new Claim("name", user.Name),
                new Claim("role", user.Role.ToString()),
            ],
            expires: expires.UtcDateTime,
            signingCredentials: new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.Key)), SecurityAlgorithms.HmacSha256));
        return (new JwtSecurityTokenHandler().WriteToken(token), expires);
    }

    public CookieOptions CookieOptions(DateTimeOffset? expires) => new()
    {
        HttpOnly = true,
        Secure = jwt.CookieSecure,
        SameSite = SameSiteMode.Strict,
        Path = "/",
        Expires = expires,
    };
}
