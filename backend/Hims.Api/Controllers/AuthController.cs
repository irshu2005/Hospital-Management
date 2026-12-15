using Hims.Api.Auth;
using Hims.Api.Dtos;
using Hims.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace Hims.Api.Controllers;

[ApiController]
[Route("api/v1/auth")]
public class AuthController(AuthService auth, TokenService tokens) : ControllerBase
{
    [HttpPost("login")]
    [AllowAnonymous]
    [EnableRateLimiting(RateLimits.Login)]
    public async Task<ActionResult<MeResponse>> Login(LoginRequest req)
    {
        var user = await auth.LoginAsync(req.Email, req.Password);
        if (user is null)
            return Problem(statusCode: 401, title: "Unauthorized", detail: "Invalid email or password.");

        var (token, expires) = tokens.Issue(user);
        Response.Cookies.Append(AuthSetup.CookieName, token, tokens.CookieOptions(expires));
        return (await auth.MeAsync(user.Id))!;
    }

    [HttpPost("logout")]
    [AllowAnonymous]
    public IActionResult Logout()
    {
        Response.Cookies.Delete(AuthSetup.CookieName, tokens.CookieOptions(null));
        return NoContent();
    }

    [HttpGet("me")]
    public async Task<ActionResult<MeResponse>> Me()
    {
        var me = await auth.MeAsync(User.ToActor().UserId);
        return me is null ? Unauthorized() : me;
    }
}
