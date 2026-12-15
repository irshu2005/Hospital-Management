using System.Text.Json.Serialization;
using Hims.Api;
using Hims.Api.Auth;
using Hims.Api.Data;
using Hims.Api.Middleware;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Mvc.ModelBinding.Metadata;
using MongoDB.Bson;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;
builder.WebHost.ConfigureKestrel(o => o.AddServerHeader = false);

var jwt = config.GetSection("Jwt").Get<JwtOptions>() ?? new JwtOptions();
StartupChecks.Validate(config, jwt);

builder.Services.AddHimsServices(config);
builder.Services.AddHimsAuth(jwt);
builder.Services.AddControllers(o => o.ModelMetadataDetailsProviders.Add(new SystemTextJsonValidationMetadataProvider()))
    .AddJsonOptions(o => o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
builder.Services.Configure<RouteOptions>(o => o.ConstraintMap["objectid"] = typeof(ObjectIdRouteConstraint));
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<ProblemExceptionHandler>();
builder.Services.AddLoginRateLimit(config);
// Hosting platforms terminate TLS at a proxy; this lets the app see the real client IP (for the login limit) and scheme.
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    o.KnownIPNetworks.Clear();
    o.KnownProxies.Clear();
});

var app = builder.Build();

await app.Services.GetRequiredService<IndexInitializer>().EnsureAsync();

if (args.Contains("seed") || config.GetValue<bool>("Seed:Enabled"))
{
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<Seeder>().SeedAsync();
    if (args.Contains("seed")) return;
}

app.UseForwardedHeaders();
app.UseExceptionHandler();
app.UseStatusCodePages();
app.UseSecurityHeaders();
if (app.Environment.IsProduction()) app.UseHsts();

app.UseDefaultFiles();
app.UseStaticFiles();
app.UseRouting();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/api/v1/health", async (MongoContext db) =>
{
    await db.Database.RunCommandAsync<BsonDocument>(new BsonDocument("ping", 1));
    return Results.Ok(new { status = "ok" });
}).AllowAnonymous();

app.MapControllers();
app.Map("/api/{**rest}", () => Results.Problem(statusCode: 404, title: "Not found")).AllowAnonymous();
app.MapFallbackToFile("index.html").AllowAnonymous();

app.Run();

public partial class Program;
