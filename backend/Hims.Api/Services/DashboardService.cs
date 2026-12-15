using Hims.Api.Models;
using Hims.Api.Dtos;
using Hims.Api.Data;
using Microsoft.Extensions.Options;
using MongoDB.Bson;
using MongoDB.Driver;

namespace Hims.Api.Services;

public class DashboardService(MongoContext db, DoctorService doctors, AppointmentService appointments, BillingService billing,
    IOptions<HospitalOptions> hospital)
{
    /// <summary>One summary for all roles; sections a role may not see (e.g. dues for clinical staff) come back empty.</summary>
    public async Task<DashboardSummaryDto> SummaryAsync(Actor actor)
    {
        var (start, end) = hospital.Value.DayRangeUtc(hospital.Value.Today);
        var apptFilter = Builders<Appointment>.Filter.Gte(x => x.StartAt, start) & Builders<Appointment>.Filter.Lt(x => x.StartAt, end)
                         & Builders<Appointment>.Filter.Ne(x => x.Status, AppointmentStatus.Cancelled);
        if (actor.Is(Role.Doctor))
            apptFilter &= Builders<Appointment>.Filter.Eq(x => x.DoctorId, await doctors.DoctorIdForUserAsync(actor.UserId) ?? "000000000000000000000000");

        var seesDues = !actor.Is(Role.Doctor);

        var totalPatients = await db.Patients.EstimatedDocumentCountAsync();
        var todays = await db.Appointments.CountDocumentsAsync(apptFilter);
        var occupied = await db.Beds.CountDocumentsAsync(x => x.Status == BedStatus.Occupied);
        var available = await db.Beds.CountDocumentsAsync(x => x.Status == BedStatus.Available);
        var active = await db.Admissions.CountDocumentsAsync(x => x.Status == AdmissionStatus.Admitted);

        long dues = 0, billsWithDues = 0;
        List<BillDto> topDues = [];
        if (seesDues)
        {
            var agg = await db.Bills.Aggregate()
                .Match(x => x.BalancePaise > 0)
                .Group(new BsonDocument { { "_id", BsonNull.Value }, { "sum", new BsonDocument("$sum", "$balancePaise") }, { "count", new BsonDocument("$sum", 1) } })
                .FirstOrDefaultAsync();
            dues = agg?["sum"].ToInt64() ?? 0;
            billsWithDues = agg?["count"].ToInt64() ?? 0;
            topDues = (await billing.ListAsync(new PageQuery(null, null, 1, 6), null, true)).Items.ToList();
        }

        var today = await appointments.ListAsync(new AppointmentQuery(null, null, hospital.Value.Today, null, null, 1, 50), actor);
        var upcoming = today.Items.Where(a => a.Status is not ("Cancelled" or "Completed")).Take(8).ToList();

        return new DashboardSummaryDto(totalPatients, todays, occupied, available, active, dues, billsWithDues, upcoming, topDues);
    }
}
