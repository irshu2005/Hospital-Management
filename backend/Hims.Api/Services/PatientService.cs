using Hims.Api.Models;
using Hims.Api.Dtos;
using Hims.Api.Services;
using Hims.Api.Data;
using Microsoft.Extensions.Options;
using MongoDB.Driver;

namespace Hims.Api.Services;

public class CounterService(MongoContext db)
{
    /// <summary>Atomically increments and returns the next value of a named sequence (upserting it on first use).</summary>
    public async Task<long> NextAsync(string name)
    {
        var counter = await db.Counters.FindOneAndUpdateAsync<Counter>(
            c => c.Id == name,
            Builders<Counter>.Update.Inc(c => c.Seq, 1),
            new FindOneAndUpdateOptions<Counter> { IsUpsert = true, ReturnDocument = ReturnDocument.After });
        return counter.Seq;
    }
}

public class PatientService(MongoContext db, CounterService counters, IOptions<HospitalOptions> hospital,
    AppointmentService appointments, AdmissionService admissions, BillingService billing, DoctorService doctors)
{
    public async Task<PagedResult<PatientDto>> ListAsync(PageQuery q)
    {
        var f = Builders<Patient>.Filter;
        var filter = f.Empty;
        if (q.Search.HasValue())
        {
            var rx = Text.Contains(q.Search!);
            filter = f.Or(f.Regex(x => x.FullName, rx), f.Regex(x => x.Uhid, rx), f.Regex(x => x.Phone, rx));
        }

        var total = await db.Patients.CountDocumentsAsync(filter);
        var items = await db.Patients.Find(filter).SortByDescending(x => x.CreatedAt).Skip(q.Skip).Limit(q.SafePageSize).ToListAsync();
        var admitted = await AdmittedIds(items.Select(p => p.Id));
        var today = hospital.Value.Today;
        return new(items.Select(p => p.ToDto(today, admitted.Contains(p.Id))).ToList(), total, q.SafePage, q.SafePageSize);
    }

    public async Task<PatientDto> GetAsync(string id)
    {
        var p = await Find(id);
        return p.ToDto(hospital.Value.Today, (await AdmittedIds([id])).Count > 0);
    }

    public async Task<PatientDto> CreateAsync(PatientRequest req)
    {
        var year = hospital.Value.Today.Year;
        var seq = await counters.NextAsync($"uhid-{year}");
        var patient = new Patient { Uhid = Uhid.Format(year, seq) };
        Apply(patient, req);
        await db.Patients.InsertOneAsync(patient);
        return patient.ToDto(hospital.Value.Today);
    }

    public async Task<PatientDto> UpdateAsync(string id, PatientRequest req)
    {
        var patient = await Find(id);
        Apply(patient, req);
        patient.UpdatedAt = DateTime.UtcNow;
        await db.Patients.ReplaceOneAsync(x => x.Id == id, patient);
        return await GetAsync(id);
    }

    public async Task<PatientHistoryDto> HistoryAsync(string id, Actor actor)
    {
        var patient = await GetAsync(id);
        var canSeeBilling = !actor.Is(Role.Doctor);

        var appts = await appointments.ListAsync(new AppointmentQuery(null, null, null, null, id, 1, 100), actor);
        var consultFilter = Builders<Consultation>.Filter.Eq(x => x.PatientId, id);
        if (actor.Is(Role.Doctor))
            consultFilter &= Builders<Consultation>.Filter.Eq(x => x.DoctorId, await doctors.DoctorIdForUserAsync(actor.UserId) ?? "");
        var consultations = await db.Consultations.Find(consultFilter).SortByDescending(x => x.CreatedAt).ToListAsync();
        var doctorNames = (await new Lookups(db).Doctors(consultations.Select(c => c.DoctorId))).ToDictionary(k => k.Key, v => v.Value.Name);

        var adms = await admissions.ListAsync(new PageQuery(null, null, 1, 100), id);
        var bills = canSeeBilling ? (await billing.ListAsync(new PageQuery(null, null, 1, 100), id, false)).Items.ToList() : [];
        var discharges = await db.Discharges.Find(x => x.PatientId == id).SortByDescending(x => x.DischargeAt).ToListAsync();

        return new PatientHistoryDto(patient, appts.Items.ToList(),
            consultations.Select(c => c.ToDto(doctorNames.GetValueOrDefault(c.DoctorId, ""))).ToList(),
            adms.Items.ToList(), bills, discharges.Select(d => d.ToDto()).ToList());
    }

    private async Task<Patient> Find(string id) =>
        await db.Patients.Find(x => x.Id == id).FirstOrDefaultAsync() ?? throw new NotFoundException("Patient");

    private async Task<HashSet<string>> AdmittedIds(IEnumerable<string> patientIds)
    {
        var ids = patientIds.ToList();
        var active = await db.Admissions.Find(Builders<Admission>.Filter.In(x => x.ActivePatientId, ids))
            .Project(x => x.PatientId).ToListAsync();
        return active.ToHashSet();
    }

    private void Apply(Patient p, PatientRequest req)
    {
        if (req.Dob > hospital.Value.Today || req.Dob.Year < 1900)
            throw new BadRequestException("Date of birth must be between 1900 and today.");

        p.FullName = req.FullName.Trim();
        p.Dob = DateTime.SpecifyKind(req.Dob.ToDateTime(TimeOnly.MinValue), DateTimeKind.Utc);
        p.Gender = req.Gender;
        p.Phone = req.Phone.Trim();
        p.Address = req.Address.Trim();
        p.EmergencyContact = new EmergencyContact { Name = req.EmergencyContact.Name.Trim(), Phone = req.EmergencyContact.Phone.Trim() };
    }
}
