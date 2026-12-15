using Hims.Api.Models;
using Hims.Api.Dtos;
using Hims.Api.Data;
using Microsoft.Extensions.Options;
using MongoDB.Driver;

namespace Hims.Api.Services;

public class DoctorService(MongoContext db, IOptions<HospitalOptions> hospital)
{
    private HospitalOptions H => hospital.Value;

    public async Task<PagedResult<DoctorDto>> ListAsync(PageQuery q, string? department, bool activeOnly)
    {
        var f = Builders<Doctor>.Filter;
        var filter = f.Empty;
        if (q.Search.HasValue())
        {
            var rx = Text.Contains(q.Search!);
            filter &= f.Or(f.Regex(x => x.Name, rx), f.Regex(x => x.Department, rx), f.Regex(x => x.Speciality, rx));
        }
        if (department.HasValue()) filter &= f.Eq(x => x.Department, department!.Trim());
        if (activeOnly) filter &= f.Eq(x => x.Active, true);

        var total = await db.Doctors.CountDocumentsAsync(filter);
        var items = await db.Doctors.Find(filter).SortBy(x => x.Name).Skip(q.Skip).Limit(q.SafePageSize).ToListAsync();
        return new(items.Select(d => d.ToDto()).ToList(), total, q.SafePage, q.SafePageSize);
    }

    public async Task<DoctorDto> GetAsync(string id) => (await FindAsync(id)).ToDto();

    public async Task<Doctor> FindAsync(string id) =>
        await db.Doctors.Find(x => x.Id == id).FirstOrDefaultAsync() ?? throw new NotFoundException("Doctor");

    public async Task<DoctorDto> CreateAsync(DoctorRequest req)
    {
        var doctor = new Doctor();
        Apply(doctor, req);
        await db.Doctors.InsertOneAsync(doctor);
        return doctor.ToDto();
    }

    public async Task<DoctorDto> UpdateAsync(string id, DoctorRequest req)
    {
        var doctor = await FindAsync(id);
        Apply(doctor, req);
        doctor.UpdatedAt = DateTime.UtcNow;
        await db.Doctors.ReplaceOneAsync(x => x.Id == id, doctor);
        return doctor.ToDto();
    }

    /// <summary>The doctor profile linked to a Doctor-role user, used for "own records only" checks.</summary>
    public async Task<string?> DoctorIdForUserAsync(string userId) =>
        await db.Doctors.Find(x => x.UserId == userId).Project(x => x.Id).FirstOrDefaultAsync();

    public async Task<List<SlotDto>> SlotsAsync(string doctorId, DateOnly date)
    {
        var doctor = await FindAsync(doctorId);
        var starts = SlotStartsUtc(doctor, date);
        var keys = starts.Select(s => Appointment.SlotKey(doctor.Id, s)).ToList();
        var taken = (await db.Appointments.Find(Builders<Appointment>.Filter.In(x => x.ActiveSlotKey, keys))
            .Project(x => x.ActiveSlotKey).ToListAsync()).ToHashSet();
        var now = DateTime.UtcNow;

        return starts.Select(s => new SlotDto(s, H.ToLocal(s).ToString("HH:mm"),
            s > now && !taken.Contains(Appointment.SlotKey(doctor.Id, s)))).ToList();
    }

    /// <summary>True when the UTC instant is exactly the start of one of the doctor's weekly availability slots.</summary>
    public bool IsValidSlot(Doctor doctor, DateTime startUtc)
    {
        var local = H.ToLocal(startUtc);
        return SlotStartsUtc(doctor, DateOnly.FromDateTime(local)).Contains(startUtc.ToUniversalTime());
    }

    private List<DateTime> SlotStartsUtc(Doctor doctor, DateOnly date)
    {
        var result = new List<DateTime>();
        foreach (var a in doctor.Availability.Where(a => a.DayOfWeek == date.DayOfWeek))
        {
            var start = TimeOnly.Parse(a.StartTime);
            var end = TimeOnly.Parse(a.EndTime);
            for (var t = start; t.AddMinutes(a.SlotMinutes) <= end && t >= start; t = t.AddMinutes(a.SlotMinutes))
                result.Add(H.ToUtc(date.ToDateTime(t)));
        }
        return result.Distinct().Order().ToList();
    }

    private static void Apply(Doctor d, DoctorRequest req)
    {
        if (req.Availability.Any(a => string.CompareOrdinal(a.StartTime, a.EndTime) >= 0))
            throw new BadRequestException("Availability end time must be after start time.");

        d.Name = req.Name.Trim();
        d.Department = req.Department.Trim();
        d.Speciality = req.Speciality.Trim();
        d.ConsultationFeePaise = req.ConsultationFeePaise;
        d.Active = req.Active;
        d.Availability = req.Availability.Select(a => new AvailabilitySlot
        {
            DayOfWeek = a.DayOfWeek, StartTime = a.StartTime, EndTime = a.EndTime, SlotMinutes = a.SlotMinutes,
        }).ToList();
    }
}