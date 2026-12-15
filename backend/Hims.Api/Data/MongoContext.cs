using Hims.Api.Models;
using Microsoft.Extensions.Options;
using MongoDB.Bson;
using MongoDB.Bson.Serialization;
using MongoDB.Bson.Serialization.Conventions;
using MongoDB.Bson.Serialization.Serializers;
using MongoDB.Driver;

namespace Hims.Api.Data;

public class MongoOptions
{
    public string ConnectionString { get; set; } = "";
    public string Database { get; set; } = "hims";
}

/// <summary>Typed access to every collection. Services use these collections directly with typed filters.</summary>
public class MongoContext
{
    private static int _registered;

    public MongoContext(IOptions<MongoOptions> options)
    {
        RegisterConventions();
        var client = new MongoClient(options.Value.ConnectionString);
        Database = client.GetDatabase(options.Value.Database);
    }

    public IMongoDatabase Database { get; }

    public IMongoCollection<User> Users => Database.GetCollection<User>("users");
    public IMongoCollection<Doctor> Doctors => Database.GetCollection<Doctor>("doctors");
    public IMongoCollection<Patient> Patients => Database.GetCollection<Patient>("patients");
    public IMongoCollection<Appointment> Appointments => Database.GetCollection<Appointment>("appointments");
    public IMongoCollection<Consultation> Consultations => Database.GetCollection<Consultation>("consultations");
    public IMongoCollection<Ward> Wards => Database.GetCollection<Ward>("wards");
    public IMongoCollection<Bed> Beds => Database.GetCollection<Bed>("beds");
    public IMongoCollection<Admission> Admissions => Database.GetCollection<Admission>("admissions");
    public IMongoCollection<Bill> Bills => Database.GetCollection<Bill>("bills");
    public IMongoCollection<Payment> Payments => Database.GetCollection<Payment>("payments");
    public IMongoCollection<Discharge> Discharges => Database.GetCollection<Discharge>("discharges");
    public IMongoCollection<AuditLog> AuditLogs => Database.GetCollection<AuditLog>("auditLogs");
    public IMongoCollection<Counter> Counters => Database.GetCollection<Counter>("counters");

    private static void RegisterConventions()
    {
        // Serializers are process-global; register exactly once even when several hosts start (e.g. in tests).
        if (Interlocked.Exchange(ref _registered, 1) == 1) return;

        ConventionRegistry.Register("hims", new ConventionPack
        {
            new CamelCaseElementNameConvention(),
            new EnumRepresentationConvention(BsonType.String),
            new IgnoreExtraElementsConvention(true),
        }, _ => true);
        BsonSerializer.RegisterSerializer(new DateTimeSerializer(DateTimeKind.Utc));
        BsonSerializer.RegisterSerializer(new DecimalSerializer(BsonType.Decimal128));
    }
}

public static class MongoErrors
{
    public static bool IsDuplicateKey(Exception ex) => ex switch
    {
        MongoWriteException w => w.WriteError?.Category == ServerErrorCategory.DuplicateKey,
        MongoCommandException c => c.Code == 11000,
        MongoBulkWriteException b => b.WriteErrors.Any(e => e.Category == ServerErrorCategory.DuplicateKey),
        _ => false,
    };
}
