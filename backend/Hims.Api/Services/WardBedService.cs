using Hims.Api.Models;
using Hims.Api.Dtos;
using Hims.Api.Services;
using Hims.Api.Data;
using MongoDB.Driver;

namespace Hims.Api.Services;

public class WardBedService(MongoContext db, Lookups lookups)
{
    public async Task<List<WardDto>> WardsAsync()
    {
        var wards = await db.Wards.Find(FilterDefinition<Ward>.Empty).SortBy(x => x.Name).ToListAsync();
        var beds = await db.Beds.Find(FilterDefinition<Bed>.Empty).Project(b => new { b.WardId, b.Status }).ToListAsync();
        return wards.Select(w => new WardDto(w.Id, w.Name, w.Type,
            beds.Count(b => b.WardId == w.Id), beds.Count(b => b.WardId == w.Id && b.Status == BedStatus.Available))).ToList();
    }

    public async Task<WardDto> CreateWardAsync(WardRequest req)
    {
        var ward = new Ward { Name = req.Name.Trim(), Type = req.Type.Trim() };
        try
        {
            await db.Wards.InsertOneAsync(ward);
        }
        catch (Exception ex) when (MongoErrors.IsDuplicateKey(ex))
        {
            throw new ConflictException($"A ward named {ward.Name} already exists.", "WARD_EXISTS");
        }
        return new WardDto(ward.Id, ward.Name, ward.Type, 0, 0);
    }

    public async Task<List<BedDto>> BedsAsync(string? wardId, string? status)
    {
        var f = Builders<Bed>.Filter;
        var filter = f.Empty;
        if (wardId.IsObjectId()) filter &= f.Eq(x => x.WardId, wardId);
        if (Enum.TryParse<BedStatus>(status, out var s)) filter &= f.Eq(x => x.Status, s);

        var beds = await db.Beds.Find(filter).ToListAsync();
        var wards = (await db.Wards.Find(FilterDefinition<Ward>.Empty).ToListAsync()).ToDictionary(w => w.Id);

        var bedIds = beds.Select(b => b.Id).ToList();
        var active = await db.Admissions.Find(Builders<Admission>.Filter.In(x => x.ActiveBedId, bedIds)).ToListAsync();
        var patients = await lookups.Patients(active.Select(a => a.PatientId));
        var byBed = active.ToDictionary(a => a.BedId);

        return beds
            .OrderBy(b => wards.GetValueOrDefault(b.WardId)?.Name)
            .ThenBy(b => b.BedNumber.Length).ThenBy(b => b.BedNumber)
            .Select(b =>
            {
                var adm = byBed.GetValueOrDefault(b.Id);
                return ToDto(b, wards.GetValueOrDefault(b.WardId), adm is null ? null : patients.GetValueOrDefault(adm.PatientId)?.FullName, adm?.Id);
            }).ToList();
    }

    public async Task<BedDto> CreateBedAsync(BedRequest req)
    {
        var ward = await db.Wards.Find(x => x.Id == req.WardId).FirstOrDefaultAsync() ?? throw new NotFoundException("Ward");
        var bed = new Bed { WardId = ward.Id, BedNumber = req.BedNumber.Trim(), Type = req.Type.Trim(), DailyRatePaise = req.DailyRatePaise };
        try
        {
            await db.Beds.InsertOneAsync(bed);
        }
        catch (Exception ex) when (MongoErrors.IsDuplicateKey(ex))
        {
            throw new ConflictException($"Bed {bed.BedNumber} already exists in {ward.Name}.", "BED_EXISTS");
        }
        return ToDto(bed, ward, null, null);
    }

    public async Task<BedDto> UpdateStatusAsync(string id, BedStatus status)
    {
        var bed = await db.Beds.Find(x => x.Id == id).FirstOrDefaultAsync() ?? throw new NotFoundException("Bed");
        if (!BedRules.CanSetManually(bed.Status, status))
            throw new ConflictException(bed.Status == BedStatus.Occupied
                ? "An occupied bed is released only by discharging the patient."
                : $"Cannot change bed status from {bed.Status} to {status}.", "INVALID_BED_STATUS");

        // Conditional on the status we read, so an admission that grabs the bed meanwhile is never overwritten.
        var updated = await db.Beds.FindOneAndUpdateAsync<Bed>(
            x => x.Id == id && x.Status == bed.Status,
            Builders<Bed>.Update.Set(x => x.Status, status).Set(x => x.UpdatedAt, DateTime.UtcNow),
            new FindOneAndUpdateOptions<Bed> { ReturnDocument = ReturnDocument.After })
            ?? throw new ConflictException("Bed status changed meanwhile. Refresh and try again.", "BED_CHANGED");

        var ward = await db.Wards.Find(x => x.Id == updated.WardId).FirstOrDefaultAsync();
        return ToDto(updated, ward, null, null);
    }

    private static BedDto ToDto(Bed b, Ward? w, string? patientName, string? admissionId) =>
        new(b.Id, b.WardId, w?.Name ?? "", b.BedNumber, b.Type, b.DailyRatePaise, b.Status.ToString(), patientName, admissionId);
}
