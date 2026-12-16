using Hims.Api.Models;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;

namespace Hims.Api.Middleware;

public static class SecurityHeaders
{
    public static IApplicationBuilder UseSecurityHeaders(this IApplicationBuilder app) =>
        app.Use(async (ctx, next) =>
        {
            ctx.Response.Headers.XContentTypeOptions = "nosniff";
            ctx.Response.Headers.XFrameOptions = "DENY";
            ctx.Response.Headers["Referrer-Policy"] = "no-referrer";
            await next();
        });
}

/// <summary>
/// 400 ValidationProblemDetails with camelCase keys matching the JSON body (e.g. "emergencyContact.phone").
/// SystemTextJsonValidationMetadataProvider does not rename keys for positional records, so keys are converted here.
/// </summary>
public static class ValidationResponses
{
    public static IActionResult Create(ActionContext ctx)
    {
        var errors = ctx.ModelState
            .Where(e => e.Value is { Errors.Count: > 0 })
            .GroupBy(e => CamelPath(e.Key))
            .ToDictionary(g => g.Key, g => g.SelectMany(e => e.Value!.Errors)
                .Select(x => string.IsNullOrEmpty(x.ErrorMessage) ? "The value is invalid." : x.ErrorMessage).ToArray());
        var pd = new ValidationProblemDetails(errors) { Status = 400, Title = "One or more validation errors occurred." };
        pd.Extensions["code"] = "VALIDATION_FAILED";
        return new BadRequestObjectResult(pd) { ContentTypes = { "application/problem+json" } };
    }

    private static string CamelPath(string key) =>
        string.Join('.', key.Split('.').Select(s => s.Length > 0 && char.IsUpper(s[0]) ? char.ToLowerInvariant(s[0]) + s[1..] : s));
}

/// <summary>Maps exceptions to RFC 7807 ProblemDetails. Unexpected errors never leak internals.</summary>
public class ProblemExceptionHandler(IProblemDetailsService problems, ILogger<ProblemExceptionHandler> log) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext ctx, Exception ex, CancellationToken ct)
    {
        var (status, detail, code) = ex switch
        {
            AppException app => (app.StatusCode, app.Message, app.Code),
            UnauthorizedAccessException => (401, "Authentication required.", "UNAUTHORIZED"),
            BadHttpRequestException => (400, "The request could not be read.", "BAD_REQUEST"),
            _ => (500, "An unexpected error occurred.", "SERVER_ERROR"),
        };
        if (status == 500) log.LogError(ex, "Unhandled exception for {Path}", ctx.Request.Path);

        ctx.Response.StatusCode = status;
        var pd = new ProblemDetails { Status = status, Title = ReasonTitle(status), Detail = detail };
        pd.Extensions["code"] = code;
        return await problems.TryWriteAsync(new ProblemDetailsContext { HttpContext = ctx, ProblemDetails = pd, Exception = ex });
    }

    private static string ReasonTitle(int status) => status switch
    {
        400 => "Bad request", 401 => "Unauthorized", 403 => "Forbidden", 404 => "Not found", 409 => "Conflict",
        422 => "Business rule violated", _ => "Server error",
    };
}
