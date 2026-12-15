using Hims.Api.Models;
using MongoDB.Bson;
using MongoDB.Driver;

namespace Hims.Api.Data;

/// <summary>Creates all indexes on startup. CreateMany is idempotent for identical definitions.</summary>
public class IndexInitializer(MongoContext db)
{
    public async Task EnsureAsync(CancellationToken ct = default)
    {
        await db.Users.Indexes.CreateOneAsync(Unique(Builders<User>.IndexKeys.Ascending(x => x.Email)), cancellationToken: ct);

        await db.Patients.Indexes.CreateManyAsync([
            Unique(Builders<Patient>.IndexKeys.Ascending(x => x.Uhid)),
            new CreateIndexModel<Patient>(Builders<Patient>.IndexKeys.Ascending(x => x.FullName)),
            new CreateIndexModel<Patient>(Builders<Patient>.IndexKeys.Ascending(x => x.Phone)),
        ], ct);

        await db.Doctors.Indexes.CreateOneAsync(new CreateIndexModel<Doctor>(Builders<Doctor>.IndexKeys.Ascending(x => x.UserId)), cancellationToken: ct);

        await db.Appointments.Indexes.CreateManyAsync([
            ActiveOnly(Builders<Appointment>.IndexKeys.Ascending(x => x.ActiveSlotKey), Builders<Appointment>.Filter.Type(x => x.ActiveSlotKey, BsonType.String)),
            new CreateIndexModel<Appointment>(Builders<Appointment>.IndexKeys.Ascending(x => x.StartAt)),
            new CreateIndexModel<Appointment>(Builders<Appointment>.IndexKeys.Ascending(x => x.Status)),
            new CreateIndexModel<Appointment>(Builders<Appointment>.IndexKeys.Ascending(x => x.DoctorId).Ascending(x => x.StartAt)),
            new CreateIndexModel<Appointment>(Builders<Appointment>.IndexKeys.Ascending(x => x.PatientId)),
        ], ct);

        await db.Consultations.Indexes.CreateOneAsync(Unique(Builders<Consultation>.IndexKeys.Ascending(x => x.AppointmentId)), cancellationToken: ct);

        await db.Wards.Indexes.CreateOneAsync(Unique(Builders<Ward>.IndexKeys.Ascending(x => x.Name)), cancellationToken: ct);
        await db.Beds.Indexes.CreateOneAsync(Unique(Builders<Bed>.IndexKeys.Ascending(x => x.WardId).Ascending(x => x.BedNumber)), cancellationToken: ct);

        await db.Admissions.Indexes.CreateManyAsync([
            ActiveOnly(Builders<Admission>.IndexKeys.Ascending(x => x.ActiveBedId), Builders<Admission>.Filter.Type(x => x.ActiveBedId, BsonType.ObjectId)),
            ActiveOnly(Builders<Admission>.IndexKeys.Ascending(x => x.ActivePatientId), Builders<Admission>.Filter.Type(x => x.ActivePatientId, BsonType.ObjectId)),
            new CreateIndexModel<Admission>(Builders<Admission>.IndexKeys.Ascending(x => x.PatientId)),
            new CreateIndexModel<Admission>(Builders<Admission>.IndexKeys.Ascending(x => x.Status)),
        ], ct);

        await db.Bills.Indexes.CreateManyAsync([
            new CreateIndexModel<Bill>(Builders<Bill>.IndexKeys.Ascending(x => x.PatientId)),
            new CreateIndexModel<Bill>(Builders<Bill>.IndexKeys.Ascending(x => x.AdmissionId)),
            new CreateIndexModel<Bill>(Builders<Bill>.IndexKeys.Descending(x => x.BalancePaise)),
        ], ct);

        await db.Payments.Indexes.CreateOneAsync(new CreateIndexModel<Payment>(Builders<Payment>.IndexKeys.Ascending(x => x.BillId)), cancellationToken: ct);
        await db.Discharges.Indexes.CreateOneAsync(Unique(Builders<Discharge>.IndexKeys.Ascending(x => x.AdmissionId)), cancellationToken: ct);
        await db.AuditLogs.Indexes.CreateOneAsync(new CreateIndexModel<AuditLog>(Builders<AuditLog>.IndexKeys.Descending(x => x.At)), cancellationToken: ct);
    }

    private static CreateIndexModel<T> Unique<T>(IndexKeysDefinition<T> keys) =>
        new(keys, new CreateIndexOptions { Unique = true });

    // MongoDB partial indexes cannot use $ne, so "active" documents are those where the field exists with the right type.
    private static CreateIndexModel<T> ActiveOnly<T>(IndexKeysDefinition<T> keys, FilterDefinition<T> partial) =>
        new(keys, new CreateIndexOptions<T> { Unique = true, PartialFilterExpression = partial });
}
