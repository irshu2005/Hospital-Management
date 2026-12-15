using Hims.Api.Models;
using Hims.Api.Services;
using Hims.Api.Dtos;
using Hims.Api.Data;
using MongoDB.Driver;

namespace Hims.Api.Services;

public class AdmissionService(MongoContext db, DoctorService doctors, BillingService billing, Lookups lookups, AuditService audit)
{
    public async Task<PagedResult<AdmissionDto>> ListAsync(PageQuery q, string? patientId)
    {
        var f = Builders<Admission>.Filter;
        var filter = f.Empty;
        if (patientId.IsObjectId()) filter &= f.Eq(x => x.PatientId, patientId);
        if (Enum.TryParse<AdmissionStatus>(q.Status, out var status)) filter &= f.Eq(x => x.Status, status);
        if (q.Search.HasValue()) filter &= f.In(x => x.PatientId, await lookups.PatientIdsMatching(q.Search!));

        var total = await db.Admissions.CountDocumentsAsync(filter);
        var items = await db.Admissions.Find(filter).SortByDescending(x => x.AdmissionAt).Skip(q.Skip).Limit(q.SafePageSize).ToListAsync();
        return new(await ToDtos(items), total, q.SafePage, q.SafePageSize);
    }

    public async Task<AdmissionDto> GetAsync(string id, Actor actor) => (await ToDtos([await FindOwnedAsync(id, actor)]))[0];

    /// <summary>
    /// Claims the bed atomically (Available -> Occupied), then inserts the admission. Unique partial indexes on
    /// activeBedId / activePatientId reject double allocation; on any insert failure the bed is rolled back.
    /// </summary>
    public async Task<AdmissionDto> AdmitAsync(AdmitRequest req, Actor actor)
    {
        var patient = await db.Patients.Find(x => x.Id == req.PatientId).FirstOrDefaultAsync() ?? throw new NotFoundException("Patient");
        var doctor = await doctors.FindAsync(req.DoctorId);
        if (actor.Is(Role.Doctor) && doctor.Id != await doctors.DoctorIdForUserAsync(actor.UserId))
            throw new ForbiddenException("Doctors can only admit patients under their own care.");

        var admissionAt = req.AdmissionAt.ToUniversalTime();
        if (admissionAt > DateTime.UtcNow.AddMinutes(10))
            throw new BusinessRuleException("Admission time cannot be in the future.", "ADMISSION_IN_FUTURE");
        if (await db.Admissions.Find(x => x.ActivePatientId == patient.Id).AnyAsync())
            throw new ConflictException("This patient is already admitted.", "PATIENT_ALREADY_ADMITTED");

        var bed = await db.Beds.FindOneAndUpdateAsync<Bed>(
            x => x.Id == req.BedId && x.Status == BedStatus.Available,
            Builders<Bed>.Update.Set(x => x.Status, BedStatus.Occupied).Set(x => x.UpdatedAt, DateTime.UtcNow),
            new FindOneAndUpdateOptions<Bed> { ReturnDocument = ReturnDocument.After });
        if (bed is null)
        {
            var exists = await db.Beds.Find(x => x.Id == req.BedId).AnyAsync();
            throw exists ? new ConflictException("This bed is not available.", "BED_NOT_AVAILABLE") : new NotFoundException("Bed");
        }

        var admission = new Admission
        {
            PatientId = patient.Id,
            DoctorId = doctor.Id,
            Department = doctor.Department,
            BedId = bed.Id,
            AdmissionAt = admissionAt,
            Reason = req.Reason.Trim(),
            ActiveBedId = bed.Id,
            ActivePatientId = patient.Id,
        };
        try
        {
            await db.Admissions.InsertOneAsync(admission);
        }
        catch (Exception ex)
        {
            await db.Beds.UpdateOneAsync(x => x.Id == bed.Id && x.Status == BedStatus.Occupied,
                Builders<Bed>.Update.Set(x => x.Status, BedStatus.Available));
            if (MongoErrors.IsDuplicateKey(ex))
                throw new ConflictException("The patient is already admitted or the bed was just allocated.", "ADMISSION_CONFLICT");
            throw;
        }

        await db.Bills.InsertOneAsync(billing.NewBill(patient.Id, admission.Id));
        return (await ToDtos([admission]))[0];
    }

    /// <summary>Posts or refreshes the ROOM line (stay days x daily rate). Idempotent: one line per stay.</summary>
    public async Task<BillDto> PostRoomChargesAsync(string id, Actor actor)
    {
        var admission = await FindOwnedAsync(id, actor);
        if (admission.Status != AdmissionStatus.Admitted)
            throw new ConflictException("Room charges are final once the patient is discharged.", "ALREADY_DISCHARGED");
        return await billing.ToDto(await EnsureRoomChargeAsync(admission, DateTime.UtcNow));
    }

    public async Task<DischargePreviewDto> PreviewAsync(string id, Actor actor)
    {
        var admission = await FindOwnedAsync(id, actor);
        var bill = admission.Status == AdmissionStatus.Admitted
            ? await EnsureRoomChargeAsync(admission, DateTime.UtcNow)
            : await BillFor(admission);
        var dto = (await ToDtos([admission]))[0];
        return new DischargePreviewDto(dto, await billing.ToDto(bill),
            admission.Status == AdmissionStatus.Admitted && bill.BalancePaise == 0,
            BillCalculator.StayDays(admission.AdmissionAt, admission.DischargedAt ?? DateTime.UtcNow));
    }

    public async Task<DischargeDto> DischargeAsync(string id, DischargeRequest req, Actor actor)
    {
        var admission = await FindOwnedAsync(id, actor);
        if (admission.Status != AdmissionStatus.Admitted)
            throw new ConflictException("This patient has already been discharged.", "ALREADY_DISCHARGED");

        var dischargeAt = (req.DischargeAt ?? DateTime.UtcNow).ToUniversalTime();
        if (dischargeAt < admission.AdmissionAt)
            throw new BusinessRuleException("Discharge time cannot be before admission time.", "INVALID_DISCHARGE_TIME");

        var bill = await EnsureRoomChargeAsync(admission, dischargeAt);
        var usedOverride = false;
        if (bill.BalancePaise > 0)
        {
            if (!req.Override)
                throw new BusinessRuleException(
                    $"Discharge blocked: outstanding balance of {bill.BalancePaise} paise. Settle the bill or use an Admin override.",
                    "OUTSTANDING_DUES");
            if (!actor.Is(Role.Admin)) throw new ForbiddenException("Only an Admin can override outstanding dues.");
            if (!req.OverrideReason.HasValue()) throw new BadRequestException("An override reason is required.", "OVERRIDE_REASON_REQUIRED");
            usedOverride = true;
        }

        // Conditional transition: only one concurrent discharge can move the admission out of Admitted.
        var result = await db.Admissions.UpdateOneAsync(
            x => x.Id == admission.Id && x.Status == AdmissionStatus.Admitted,
            Builders<Admission>.Update
                .Set(x => x.Status, AdmissionStatus.Discharged)
                .Set(x => x.DischargedAt, dischargeAt)
                .Set(x => x.UpdatedAt, DateTime.UtcNow)
                .Unset(x => x.ActiveBedId)
                .Unset(x => x.ActivePatientId));
        if (result.ModifiedCount == 0)
            throw new ConflictException("This patient has already been discharged.", "ALREADY_DISCHARGED");

        var discharge = new Discharge
        {
            AdmissionId = admission.Id,
            PatientId = admission.PatientId,
            DischargeAt = dischargeAt,
            Diagnosis = req.Diagnosis.Trim(),
            Summary = req.Summary.Trim(),
            Advice = req.Advice?.Trim() ?? "",
            FollowUp = req.FollowUp?.Trim() ?? "",
            FinalBalancePaise = bill.BalancePaise,
            OverrideUsed = usedOverride,
            OverrideReason = usedOverride ? req.OverrideReason!.Trim() : null,
            OverrideBy = usedOverride ? actor.UserId : null,
            DischargedBy = actor.UserId,
        };
        await db.Discharges.InsertOneAsync(discharge);

        await db.Beds.UpdateOneAsync(x => x.Id == admission.BedId,
            Builders<Bed>.Update.Set(x => x.Status, BedStatus.Available).Set(x => x.UpdatedAt, DateTime.UtcNow));

        if (usedOverride)
            await audit.LogAsync(actor.UserId, "DISCHARGE_OVERRIDE", "admission", admission.Id,
                $"Discharged with outstanding balance {bill.BalancePaise} paise. Reason: {discharge.OverrideReason}");

        return discharge.ToDto();
    }

    private async Task<Bill> EnsureRoomChargeAsync(Admission admission, DateTime until)
    {
        var bill = await BillFor(admission);
        var bed = await db.Beds.Find(x => x.Id == admission.BedId).FirstOrDefaultAsync() ?? throw new NotFoundException("Bed");
        var ward = await db.Wards.Find(x => x.Id == bed.WardId).FirstOrDefaultAsync();
        var days = BillCalculator.StayDays(admission.AdmissionAt, until);
        return await billing.UpsertSystemLineAsync(bill.Id, $"ROOM:{admission.Id}", BillItemCategory.Room,
            $"Room charges - {ward?.Name} bed {bed.BedNumber} ({days} day{(days == 1 ? "" : "s")})", days, bed.DailyRatePaise);
    }

    private async Task<Bill> BillFor(Admission admission)
    {
        var bill = await db.Bills.Find(x => x.AdmissionId == admission.Id).FirstOrDefaultAsync();
        if (bill is not null) return bill;
        bill = billing.NewBill(admission.PatientId, admission.Id);
        await db.Bills.InsertOneAsync(bill);
        return bill;
    }

    /// <summary>Doctors may act only on admissions under their care; others' are reported as not found.</summary>
    private async Task<Admission> FindOwnedAsync(string id, Actor actor)
    {
        var admission = await db.Admissions.Find(x => x.Id == id).FirstOrDefaultAsync() ?? throw new NotFoundException("Admission");
        if (actor.Is(Role.Doctor) && admission.DoctorId != await doctors.DoctorIdForUserAsync(actor.UserId))
            throw new NotFoundException("Admission");
        return admission;
    }

    private async Task<List<AdmissionDto>> ToDtos(List<Admission> items)
    {
        var patients = await lookups.Patients(items.Select(a => a.PatientId));
        var docs = await lookups.Doctors(items.Select(a => a.DoctorId));
        var beds = await lookups.Beds(items.Select(a => a.BedId));
        var ids = items.Select(a => a.Id).ToList();
        var bills = (await db.Bills.Find(Builders<Bill>.Filter.In(x => x.AdmissionId, ids)).Project(x => new { x.Id, x.AdmissionId }).ToListAsync())
            .ToDictionary(b => b.AdmissionId!, b => b.Id);

        return items.Select(a =>
        {
            var p = patients.GetValueOrDefault(a.PatientId);
            var bedLabel = beds.TryGetValue(a.BedId, out var b) ? $"{b.Ward?.Name} / {b.Bed.BedNumber}" : "";
            return new AdmissionDto(a.Id, a.PatientId, p?.FullName ?? "Unknown", p?.Uhid ?? "", a.DoctorId,
                docs.GetValueOrDefault(a.DoctorId)?.Name ?? "Unknown", a.Department, a.BedId, bedLabel, a.AdmissionAt, a.Reason,
                a.Status.ToString(), a.DischargedAt, bills.GetValueOrDefault(a.Id));
        }).ToList();
    }
}
