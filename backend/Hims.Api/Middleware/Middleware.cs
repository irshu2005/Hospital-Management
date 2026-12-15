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
