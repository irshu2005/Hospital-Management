using Hims.Api.Models;
using Hims.Api.Dtos;
using Hims.Api.Services;
using Hims.Api.Data;
using Microsoft.Extensions.Options;
using MongoDB.Driver;

namespace Hims.Api.Services;

public class AppointmentService(MongoContext db, DoctorService doctors, Lookups lookups, IOptions<HospitalOptions> hospital)
{
    public async Task<PagedResult<AppointmentDto>> ListAsync(AppointmentQuery q, Actor actor)
    {
        var f = Builders<Appointment>.Filter;
        var filter = f.Empty;

        if (actor.Is(Role.Doctor))
            filter &= f.Eq(x => x.DoctorId, await doctors.DoctorIdForUserAsync(actor.UserId) ?? "000000000000000000000000");
        else if (q.DoctorId.IsObjectId())
            filter &= f.Eq(x => x.DoctorId, q.DoctorId);

        if (q.PatientId.IsObjectId()) filter &= f.Eq(x => x.PatientId, q.PatientId);
        if (Enum.TryParse<AppointmentStatus>(q.Status, out var status)) filter &= f.Eq(x => x.Status, status);
        if (q.Date is { } date)
        {
            var (start, end) = hospital.Value.DayRangeUtc(date);
            filter &= f.Gte(x => x.StartAt, start) & f.Lt(x => x.StartAt, end);
        }
        if (q.Search.HasValue())
        {
            var ids = await lookups.PatientIdsMatching(q.Search!);
            filter &= f.In(x => x.PatientId, ids);
        }

        var page = new PageQuery(null, null, q.Page, q.PageSize);
        var total = await db.Appointments.CountDocumentsAsync(filter);
        var sort = q.Date is null ? Builders<Appointment>.Sort.Descending(x => x.StartAt) : Builders<Appointment>.Sort.Ascending(x => x.StartAt);
        var items = await db.Appointments.Find(filter).Sort(sort).Skip(page.Skip).Limit(page.SafePageSize).ToListAsync();
        return new(await ToDtos(items), total, page.SafePage, page.SafePageSize);
    }

    public async Task<AppointmentDto> GetAsync(string id, Actor actor) => (await ToDtos([await FindOwnedAsync(id, actor)]))[0];

    public async Task<AppointmentDto> CreateAsync(CreateAppointmentRequest req)
    {
        var patient = await db.Patients.Find(x => x.Id == req.PatientId).FirstOrDefaultAsync() ?? throw new NotFoundException("Patient");
        var doctor = await doctors.FindAsync(req.DoctorId);
        if (!doctor.Active) throw new BusinessRuleException("This doctor is not accepting appointments.", "DOCTOR_INACTIVE");

        var startAt = req.StartAt.ToUniversalTime();
        if (startAt <= DateTime.UtcNow) throw new BusinessRuleException("Appointments cannot be booked in the past.", "SLOT_IN_PAST");
        if (!doctors.IsValidSlot(doctor, startAt))
            throw new BusinessRuleException("The selected time is not one of the doctor's available slots.", "SLOT_NOT_AVAILABLE");

        var appt = new Appointment
        {
            PatientId = patient.Id,
            DoctorId = doctor.Id,
            Department = doctor.Department,
            StartAt = startAt,
            Reason = req.Reason.Trim(),
            ActiveSlotKey = Appointment.SlotKey(doctor.Id, startAt),
        };
        try
        {
            await db.Appointments.InsertOneAsync(appt);
        }
        catch (Exception ex) when (MongoErrors.IsDuplicateKey(ex))
        {
            throw new ConflictException("This doctor already has an appointment in that slot.", "SLOT_TAKEN");
        }
        return (await ToDtos([appt]))[0];
    }

    public async Task<AppointmentDto> UpdateStatusAsync(string id, AppointmentStatus to, Actor actor)
    {
        var appt = await FindOwnedAsync(id, actor);
        if (!AppointmentRules.CanTransition(appt.Status, to))
            throw new ConflictException($"Cannot change an appointment from {appt.Status} to {to}.", "INVALID_TRANSITION");

        var update = Builders<Appointment>.Update.Set(x => x.Status, to).Set(x => x.UpdatedAt, DateTime.UtcNow);
        if (to == AppointmentStatus.Cancelled) update = update.Unset(x => x.ActiveSlotKey);

        var updated = await db.Appointments.FindOneAndUpdateAsync<Appointment>(
            x => x.Id == id && x.Status == appt.Status, update,
            new FindOneAndUpdateOptions<Appointment> { ReturnDocument = ReturnDocument.After })
            ?? throw new ConflictException("The appointment changed meanwhile. Refresh and try again.", "APPOINTMENT_CHANGED");
        return (await ToDtos([updated]))[0];
    }

    public async Task<ConsultationDto?> GetConsultationAsync(string appointmentId, Actor actor)
    {
        var appt = await FindOwnedAsync(appointmentId, actor);
        var c = await db.Consultations.Find(x => x.AppointmentId == appt.Id).FirstOrDefaultAsync();
        if (c is null) return null;
        var doctor = await db.Doctors.Find(x => x.Id == c.DoctorId).FirstOrDefaultAsync();
        return c.ToDto(doctor?.Name ?? "");
    }

    /// <summary>Creates or updates the consultation for an appointment and marks the visit Completed.</summary>
    public async Task<ConsultationDto> SaveConsultationAsync(string appointmentId, ConsultationRequest req, Actor actor)
    {
        var appt = await FindOwnedAsync(appointmentId, actor);
        if (!AppointmentRules.CanRecordConsultation(appt.Status))
            throw new ConflictException("Cannot record a consultation for a cancelled appointment.", "APPOINTMENT_CANCELLED");

        var now = DateTime.UtcNow;
        var update = Builders<Consultation>.Update
            .Set(x => x.Symptoms, req.Symptoms.Trim())
            .Set(x => x.Diagnosis, req.Diagnosis.Trim())
            .Set(x => x.Notes, req.Notes?.Trim() ?? "")
            .Set(x => x.Advice, req.Advice?.Trim() ?? "")
            .Set(x => x.Prescription, req.Prescription.Select(p => new PrescriptionItem
            {
                Medicine = p.Medicine.Trim(), Dose = p.Dose.Trim(), Frequency = p.Frequency.Trim(), Days = p.Days,
            }).ToList())
            .Set(x => x.UpdatedAt, now)
            .SetOnInsert(x => x.PatientId, appt.PatientId)
            .SetOnInsert(x => x.DoctorId, appt.DoctorId)
            .SetOnInsert(x => x.CreatedAt, now);

        Consultation saved;
        try
        {
            saved = await UpsertConsultation(appt.Id, update);
        }
        catch (Exception ex) when (MongoErrors.IsDuplicateKey(ex))
        {
            // Two first saves raced; the unique index let one insert win, so this retry becomes an update.
            saved = await UpsertConsultation(appt.Id, update);
        }

        await db.Appointments.UpdateOneAsync(
            x => x.Id == appt.Id && x.Status != AppointmentStatus.Cancelled,
            Builders<Appointment>.Update.Set(x => x.Status, AppointmentStatus.Completed).Set(x => x.UpdatedAt, now));

        var doctor = await db.Doctors.Find(x => x.Id == saved.DoctorId).FirstOrDefaultAsync();
        return saved.ToDto(doctor?.Name ?? "");
    }

    private Task<Consultation> UpsertConsultation(string appointmentId, UpdateDefinition<Consultation> update) =>
        db.Consultations.FindOneAndUpdateAsync<Consultation>(x => x.AppointmentId == appointmentId, update,
            new FindOneAndUpdateOptions<Consultation> { IsUpsert = true, ReturnDocument = ReturnDocument.After });

    /// <summary>Loads an appointment; for Doctors, another doctor's appointment is reported as not found (404, not 403).</summary>
    private async Task<Appointment> FindOwnedAsync(string id, Actor actor)
    {
        var appt = await db.Appointments.Find(x => x.Id == id).FirstOrDefaultAsync() ?? throw new NotFoundException("Appointment");
        if (actor.Is(Role.Doctor) && appt.DoctorId != await doctors.DoctorIdForUserAsync(actor.UserId))
            throw new NotFoundException("Appointment");
        return appt;
    }

    private async Task<List<AppointmentDto>> ToDtos(List<Appointment> items)
    {
        var patients = await lookups.Patients(items.Select(a => a.PatientId));
        var docs = await lookups.Doctors(items.Select(a => a.DoctorId));
        var ids = items.Select(a => a.Id).ToList();
        var withConsult = (await db.Consultations.Find(Builders<Consultation>.Filter.In(x => x.AppointmentId, ids))
            .Project(x => x.AppointmentId).ToListAsync()).ToHashSet();

        return items.Select(a =>
        {
            var p = patients.GetValueOrDefault(a.PatientId);
            return new AppointmentDto(a.Id, a.PatientId, p?.FullName ?? "Unknown", p?.Uhid ?? "", a.DoctorId,
                docs.GetValueOrDefault(a.DoctorId)?.Name ?? "Unknown", a.Department, a.StartAt, a.Status.ToString(), a.Reason,
                withConsult.Contains(a.Id));
        }).ToList();
    }
}
