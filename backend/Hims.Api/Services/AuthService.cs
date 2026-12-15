using Hims.Api.Models;
using Hims.Api.Dtos;
using Hims.Api.Data;
using MongoDB.Driver;

namespace Hims.Api.Services;

public static class Passwords
{
    public const int WorkFactor = 12;
    public static string Hash(string password) => BCrypt.Net.BCrypt.HashPassword(password, WorkFactor);
    public static bool Verify(string password, string hash) => BCrypt.Net.BCrypt.Verify(password, hash);
}

public class AuthService(MongoContext db, AuditService audit)
{
    // Verifying against a fixed hash for unknown emails keeps response time similar, so emails can't be enumerated by timing.
    private static readonly string DummyHash = Passwords.Hash(Guid.NewGuid().ToString());

    /// <summary>Returns the user on success, or null for any failure (unknown email, wrong password, inactive) so callers give one generic error.</summary>
    public async Task<User?> LoginAsync(string email, string password)
    {
        var normalized = email.Trim().ToLowerInvariant();
        var user = await db.Users.Find(x => x.Email == normalized).FirstOrDefaultAsync();
        var ok = Passwords.Verify(password, user?.PasswordHash ?? DummyHash) && user is { Active: true };

        await audit.LogAsync(user?.Id, ok ? "LOGIN_SUCCESS" : "LOGIN_FAILED", "user", user?.Id,
            ok ? "Login succeeded" : $"Login failed for {normalized}");
        return ok ? user : null;
    }

    public async Task<MeResponse?> MeAsync(string userId)
    {
        var user = await db.Users.Find(x => x.Id == userId).FirstOrDefaultAsync();
        if (user is not { Active: true }) return null;
        var doctorId = user.Role == Role.Doctor
            ? await db.Doctors.Find(x => x.UserId == user.Id).Project(x => x.Id).FirstOrDefaultAsync()
            : null;
        return new MeResponse(user.Id, user.Name, user.Email, user.Role.ToString(), doctorId);
    }
}
