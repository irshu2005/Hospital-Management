using System.Text.RegularExpressions;
using Hims.Api.Models;
using Hims.Api.Data;
using MongoDB.Bson;
using MongoDB.Driver;

namespace Hims.Api.Services;

public class HospitalOptions
{
    /// <summary>Hospital local time offset from UTC (IST = 330). India has no DST, so a fixed offset is enough.</summary>
    public int UtcOffsetMinutes { get; set; } = 330;
    public decimal DefaultTaxPercent { get; set; }

    public TimeSpan Offset => TimeSpan.FromMinutes(UtcOffsetMinutes);
    public DateTime ToLocal(DateTime utc) => DateTime.SpecifyKind(utc.ToUniversalTime() + Offset, DateTimeKind.Unspecified);
    public DateTime ToUtc(DateTime local) => DateTime.SpecifyKind(local - Offset, DateTimeKind.Utc);
    public DateOnly Today => DateOnly.FromDateTime(ToLocal(DateTime.UtcNow));

    /// <summary>UTC range [start, end) covering one local calendar day.</summary>
    public (DateTime Start, DateTime End) DayRangeUtc(DateOnly day)
    {
        var start = ToUtc(day.ToDateTime(TimeOnly.MinValue));
        return (start, start.AddDays(1));
    }
}

public static class Text
{
    /// <summary>Case-insensitive "contains" regex with user input escaped, so search text can never inject regex or operators.</summary>
    public static BsonRegularExpression Contains(string input) => new(Regex.Escape(input.Trim()), "i");

    public static bool HasValue(this string? s) => !string.IsNullOrWhiteSpace(s);

    public static bool IsObjectId(this string? s) => ObjectId.TryParse(s, out _);
}

/// <summary>Batch lookups used to enrich DTOs with patient/doctor/bed names without N+1 queries.</summary>
public class Lookups(MongoContext db)
{
    public async Task<Dictionary<string, Patient>> Patients(IEnumerable<string> ids)
    {
        var set = ids.Distinct().ToList();
        if (set.Count == 0) return [];
        var list = await db.Patients.Find(Builders<Patient>.Filter.In(x => x.Id, set)).ToListAsync();
        return list.ToDictionary(x => x.Id);
    }

    public async Task<Dictionary<string, Doctor>> Doctors(IEnumerable<string> ids)
    {
        var set = ids.Distinct().ToList();
        if (set.Count == 0) return [];
        var list = await db.Doctors.Find(Builders<Doctor>.Filter.In(x => x.Id, set)).ToListAsync();
        return list.ToDictionary(x => x.Id);
    }

    public async Task<Dictionary<string, (Bed Bed, Ward? Ward)>> Beds(IEnumerable<string> ids)
    {
        var set = ids.Distinct().ToList();
        if (set.Count == 0) return [];
        var beds = await db.Beds.Find(Builders<Bed>.Filter.In(x => x.Id, set)).ToListAsync();
        var wardIds = beds.Select(b => b.WardId).Distinct().ToList();
        var wards = (await db.Wards.Find(Builders<Ward>.Filter.In(x => x.Id, wardIds)).ToListAsync()).ToDictionary(w => w.Id);
        return beds.ToDictionary(b => b.Id, b => (b, wards.GetValueOrDefault(b.WardId)));
    }

    /// <summary>Patient ids whose name, phone or UHID match the search text (used to filter other collections by patient).</summary>
    public async Task<List<string>> PatientIdsMatching(string search)
    {
        var rx = Text.Contains(search);
        var f = Builders<Patient>.Filter;
        return await db.Patients.Find(f.Or(f.Regex(x => x.FullName, rx), f.Regex(x => x.Uhid, rx), f.Regex(x => x.Phone, rx)))
            .Limit(500).Project(x => x.Id).ToListAsync();
    }
}

public class AuditService(MongoContext db)
{
    public Task LogAsync(string? actorId, string action, string entity, string? entityId, string details) =>
        db.AuditLogs.InsertOneAsync(new AuditLog { ActorId = actorId, Action = action, Entity = entity, EntityId = entityId, Details = details });
}
