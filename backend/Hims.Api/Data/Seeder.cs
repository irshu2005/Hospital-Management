using Hims.Api.Models;
using Hims.Api.Services;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using MongoDB.Driver;

namespace Hims.Api.Data;

public class SeedOptions
{
    public bool Enabled { get; set; }
    // Demo-only passwords, supplied via environment (Seed__AdminPassword etc.). Never hard-coded.
    public string? AdminPassword { get; set; }
    public string? ReceptionPassword { get; set; }
    public string? DoctorPassword { get; set; }
    public string EmailDomain { get; set; } = "hims.demo";
}

/// <summary>Idempotent demo-data seeder. Each section runs only if its collection is empty. All data is fictional.</summary>
public class Seeder(MongoContext db, CounterService counters, DoctorService doctorService, IOptions<SeedOptions> options,
    IOptions<HospitalOptions> hospital, ILogger<Seeder> log)
{
    private SeedOptions O => options.Value;

    public async Task SeedAsync()
    {
        var users = await SeedUsersAsync();
        var doctors = await SeedDoctorsAsync(users);
        var beds = await SeedWardsAndBedsAsync();
        var patients = await SeedPatientsAsync();
        await SeedActivityAsync(doctors, beds, patients, users);
        log.LogInformation("Seeding complete.");
    }

    private async Task<Dictionary<Role, User>> SeedUsersAsync()
    {
        if (await db.Users.Find(FilterDefinition<User>.Empty).AnyAsync())
            return (await db.Users.Find(FilterDefinition<User>.Empty).ToListAsync()).GroupBy(u => u.Role).ToDictionary(g => g.Key, g => g.First());

        var specs = new (Role Role, string Name, string Local, string? Pw)[]
        {
            (Role.Admin, "Asha Admin", "admin", O.AdminPassword),
            (Role.Reception, "Ravi Reception", "reception", O.ReceptionPassword),
            (Role.Doctor, "Dr. Meera Iyer", "doctor", O.DoctorPassword),
        };

        var missing = specs.Where(s => !s.Pw.HasValue()).Select(s => $"Seed__{s.Role}Password").ToList();
        if (missing.Count > 0)
            throw new InvalidOperationException($"Seed passwords are not configured. Set: {string.Join(", ", missing)}.");

        var result = new Dictionary<Role, User>();
        foreach (var s in specs)
        {
            var user = new User { Name = s.Name, Email = $"{s.Local}@{O.EmailDomain}", Role = s.Role, PasswordHash = Passwords.Hash(s.Pw!) };
            await db.Users.InsertOneAsync(user);
            result[s.Role] = user;
        }

        log.LogInformation("Seeded demo users: {Emails}", string.Join(", ", result.Values.Select(u => u.Email)));
        return result;
    }

    private async Task<List<Doctor>> SeedDoctorsAsync(Dictionary<Role, User> users)
    {
        if (await db.Doctors.Find(FilterDefinition<Doctor>.Empty).AnyAsync())
            return await db.Doctors.Find(FilterDefinition<Doctor>.Empty).ToListAsync();

        var weekdays = new[] { DayOfWeek.Monday, DayOfWeek.Tuesday, DayOfWeek.Wednesday, DayOfWeek.Thursday, DayOfWeek.Friday, DayOfWeek.Saturday };
        List<AvailabilitySlot> Hours(string start, string end, int minutes, params DayOfWeek[] days) =>
            days.Select(d => new AvailabilitySlot { DayOfWeek = d, StartTime = start, EndTime = end, SlotMinutes = minutes }).ToList();

        var doctors = new List<Doctor>
        {
            new() { Name = "Dr. Meera Iyer", Department = "General Medicine", Speciality = "Internal Medicine", ConsultationFeePaise = 50000,
                UserId = users.GetValueOrDefault(Role.Doctor)?.Id,
                Availability = [.. Hours("09:00", "13:00", 15, weekdays), .. Hours("16:00", "19:00", 15, weekdays), .. Hours("10:00", "13:00", 15, DayOfWeek.Sunday)] },
            new() { Name = "Dr. Arjun Rao", Department = "Cardiology", Speciality = "Interventional Cardiology", ConsultationFeePaise = 90000,
                Availability = Hours("10:00", "14:00", 20, DayOfWeek.Monday, DayOfWeek.Wednesday, DayOfWeek.Friday, DayOfWeek.Saturday) },
            new() { Name = "Dr. Kavya Nair", Department = "Orthopaedics", Speciality = "Joint Replacement", ConsultationFeePaise = 80000,
                Availability = Hours("11:00", "17:00", 20, DayOfWeek.Tuesday, DayOfWeek.Thursday, DayOfWeek.Saturday) },
            new() { Name = "Dr. Sameer Khan", Department = "Paediatrics", Speciality = "General Paediatrics", ConsultationFeePaise = 60000,
                Availability = Hours("09:00", "15:00", 15, weekdays) },
            new() { Name = "Dr. Priya Menon", Department = "Gynaecology", Speciality = "Obstetrics", ConsultationFeePaise = 70000,
                Availability = Hours("14:00", "18:00", 20, DayOfWeek.Monday, DayOfWeek.Tuesday, DayOfWeek.Thursday, DayOfWeek.Friday) },
        };
        await db.Doctors.InsertManyAsync(doctors);
        return doctors;
    }

    private async Task<List<Bed>> SeedWardsAndBedsAsync()
    {
        if (await db.Wards.Find(FilterDefinition<Ward>.Empty).AnyAsync())
            return await db.Beds.Find(FilterDefinition<Bed>.Empty).ToListAsync();

        var general = new Ward { Name = "General Ward A", Type = "General" };
        var semi = new Ward { Name = "Semi-Private B", Type = "Semi-Private" };
        var icu = new Ward { Name = "ICU", Type = "Intensive Care" };
        await db.Wards.InsertManyAsync([general, semi, icu]);

        var beds = new List<Bed>();
        for (var i = 1; i <= 5; i++) beds.Add(new Bed { WardId = general.Id, BedNumber = $"A-{i}", Type = "General", DailyRatePaise = 150000 });
        for (var i = 1; i <= 4; i++) beds.Add(new Bed { WardId = semi.Id, BedNumber = $"B-{i}", Type = "Semi-Private", DailyRatePaise = 300000 });
        for (var i = 1; i <= 3; i++) beds.Add(new Bed { WardId = icu.Id, BedNumber = $"ICU-{i}", Type = "ICU", DailyRatePaise = 800000 });
        beds[4].Status = BedStatus.Cleaning;
        beds[8].Status = BedStatus.Maintenance;
        await db.Beds.InsertManyAsync(beds);
        return beds;
    }

    private async Task<List<Patient>> SeedPatientsAsync()
    {
        if (await db.Patients.Find(FilterDefinition<Patient>.Empty).AnyAsync())
            return await db.Patients.Find(FilterDefinition<Patient>.Empty).ToListAsync();

        // Fictional people; 99999 xxxxx numbers are clearly fake.
        var data = new (string Name, string Dob, Gender G, string City)[]
        {
            ("Aarav Sharma", "1985-04-12", Gender.Male, "Pune"), ("Diya Patel", "1992-09-03", Gender.Female, "Ahmedabad"),
            ("Kabir Singh", "1978-01-25", Gender.Male, "Delhi"), ("Ananya Reddy", "2001-06-17", Gender.Female, "Hyderabad"),
            ("Vihaan Gupta", "2015-11-30", Gender.Male, "Jaipur"), ("Isha Kulkarni", "1969-03-08", Gender.Female, "Nagpur"),
            ("Rohan Das", "1990-12-21", Gender.Male, "Kolkata"), ("Saanvi Joshi", "1988-07-14", Gender.Female, "Indore"),
            ("Arjun Pillai", "1956-02-02", Gender.Male, "Kochi"), ("Meher Bansal", "1999-10-10", Gender.Female, "Chandigarh"),
            ("Dev Malhotra", "1983-05-27", Gender.Male, "Lucknow"), ("Tara Fernandes", "1975-08-19", Gender.Female, "Goa"),
        };

        var year = hospital.Value.Today.Year;
        var patients = new List<Patient>();
        for (var i = 0; i < data.Length; i++)
        {
            var d = data[i];
            patients.Add(new Patient
            {
                Uhid = Uhid.Format(year, await counters.NextAsync($"uhid-{year}")),
                FullName = d.Name,
                Dob = DateTime.SpecifyKind(DateTime.Parse(d.Dob), DateTimeKind.Utc),
                Gender = d.G,
                Phone = $"99999{i + 10:D5}",
                Address = $"{i + 12}, Demo Street, {d.City}",
                EmergencyContact = new EmergencyContact { Name = $"Relative of {d.Name.Split(' ')[0]}", Phone = $"98888{i + 10:D5}" },
            });
        }
        await db.Patients.InsertManyAsync(patients);
        return patients;
    }

    private async Task SeedActivityAsync(List<Doctor> doctors, List<Bed> beds, List<Patient> patients, Dictionary<Role, User> users)
    {
        if (await db.Appointments.Find(FilterDefinition<Appointment>.Empty).AnyAsync() || doctors.Count == 0 || patients.Count < 6) return;

        // A few upcoming appointments in the next free slots so lists are not empty.
        var booked = 0;
        for (var dayOffset = 0; dayOffset < 7 && booked < 5; dayOffset++)
        {
            var date = hospital.Value.Today.AddDays(dayOffset);
            foreach (var doctor in doctors.Take(3))
            {
                var slot = (await doctorService.SlotsAsync(doctor.Id, date)).FirstOrDefault(s => s.Available);
                if (slot is null || booked >= 5) continue;
                await db.Appointments.InsertOneAsync(new Appointment
                {
                    PatientId = patients[booked].Id, DoctorId = doctor.Id, Department = doctor.Department, StartAt = slot.StartAt,
                    Reason = "Routine check-up", ActiveSlotKey = Appointment.SlotKey(doctor.Id, slot.StartAt),
                    Status = booked % 2 == 0 ? AppointmentStatus.Booked : AppointmentStatus.Confirmed,
                });
                booked++;
            }
        }

        // One current inpatient with a partially paid bill, so dashboards and the bed board show real states.
        var bed = beds.FirstOrDefault(b => b.Status == BedStatus.Available && b.Type == "Semi-Private");
        if (bed is null) return;
        var patient = patients[5];
        var admittedAt = DateTime.UtcNow.AddDays(-2);
        var admission = new Admission
        {
            PatientId = patient.Id, DoctorId = doctors[0].Id, Department = doctors[0].Department, BedId = bed.Id, AdmissionAt = admittedAt,
            Reason = "Observation for viral fever", ActiveBedId = bed.Id, ActivePatientId = patient.Id,
        };
        await db.Beds.UpdateOneAsync(x => x.Id == bed.Id, Builders<Bed>.Update.Set(x => x.Status, BedStatus.Occupied));
        await db.Admissions.InsertOneAsync(admission);

        var bill = new Bill
        {
            PatientId = patient.Id, AdmissionId = admission.Id, TaxPercent = hospital.Value.DefaultTaxPercent,
            Items =
            [
                new BillItem { Category = BillItemCategory.Lab, Description = "Complete blood count", Qty = 1, UnitPricePaise = 45000 },
                new BillItem { Category = BillItemCategory.Pharmacy, Description = "IV fluids and medicines", Qty = 1, UnitPricePaise = 120000 },
            ],
        };
        BillCalculator.Apply(bill);
        bill.PaidPaise = 100000;
        BillCalculator.Apply(bill);
        await db.Bills.InsertOneAsync(bill);
        await db.Payments.InsertOneAsync(new Payment
        {
            BillId = bill.Id, AmountPaise = 100000, Mode = PaymentMode.UPI, Reference = "DEMO-UPI-0001", PaidAt = DateTime.UtcNow.AddDays(-1),
            ReceivedBy = users.GetValueOrDefault(Role.Reception)?.Id ?? users.Values.First().Id,
        });
    }
}
