using MongoDB.Bson;
using MongoDB.Bson.Serialization.Attributes;

namespace Hims.Api.Models;

public class User : Entity
{
    public string Name { get; set; } = "";
    public string Email { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public Role Role { get; set; }
    public bool Active { get; set; } = true;
}

public class AvailabilitySlot
{
    public DayOfWeek DayOfWeek { get; set; }
    public string StartTime { get; set; } = "09:00";
    public string EndTime { get; set; } = "13:00";
    public int SlotMinutes { get; set; } = 15;
}

public class Doctor : Entity
{
    [BsonRepresentation(BsonType.ObjectId)]
    public string? UserId { get; set; }
    public string Name { get; set; } = "";
    public string Department { get; set; } = "";
    public string Speciality { get; set; } = "";
    public long ConsultationFeePaise { get; set; }
    public bool Active { get; set; } = true;
    public List<AvailabilitySlot> Availability { get; set; } = [];
}

public class EmergencyContact
{
    public string Name { get; set; } = "";
    public string Phone { get; set; } = "";
}

public class Patient : Entity
{
    public string Uhid { get; set; } = "";
    public string FullName { get; set; } = "";
    public DateTime Dob { get; set; }
    public Gender Gender { get; set; }
    public string Phone { get; set; } = "";
    public string Address { get; set; } = "";
    public EmergencyContact EmergencyContact { get; set; } = new();
}

public class Appointment : Entity
{
    [BsonRepresentation(BsonType.ObjectId)]
    public string PatientId { get; set; } = "";
    [BsonRepresentation(BsonType.ObjectId)]
    public string DoctorId { get; set; } = "";
    public string Department { get; set; } = "";
    public DateTime StartAt { get; set; }
    public AppointmentStatus Status { get; set; } = AppointmentStatus.Booked;
    public string Reason { get; set; } = "";

    /// <summary>"{doctorId}|{startAtIso}" while the appointment is active; removed on cancel so the slot frees up.</summary>
    [BsonIgnoreIfNull]
    public string? ActiveSlotKey { get; set; }

    public static string SlotKey(string doctorId, DateTime startAtUtc) =>
        $"{doctorId}|{startAtUtc.ToUniversalTime():yyyy-MM-ddTHH:mm:ssZ}";
}

public class PrescriptionItem
{
    public string Medicine { get; set; } = "";
    public string Dose { get; set; } = "";
    public string Frequency { get; set; } = "";
    public int Days { get; set; }
}

public class Consultation : Entity
{
    [BsonRepresentation(BsonType.ObjectId)]
    public string AppointmentId { get; set; } = "";
    [BsonRepresentation(BsonType.ObjectId)]
    public string PatientId { get; set; } = "";
    [BsonRepresentation(BsonType.ObjectId)]
    public string DoctorId { get; set; } = "";
    public string Symptoms { get; set; } = "";
    public string Diagnosis { get; set; } = "";
    public string Notes { get; set; } = "";
    public string Advice { get; set; } = "";
    public List<PrescriptionItem> Prescription { get; set; } = [];
}

public class Ward : Entity
{
    public string Name { get; set; } = "";
    public string Type { get; set; } = "";
}

public class Bed : Entity
{
    [BsonRepresentation(BsonType.ObjectId)]
    public string WardId { get; set; } = "";
    public string BedNumber { get; set; } = "";
    public string Type { get; set; } = "";
    public long DailyRatePaise { get; set; }
    public BedStatus Status { get; set; } = BedStatus.Available;
}

public class Admission : Entity
{
    [BsonRepresentation(BsonType.ObjectId)]
    public string PatientId { get; set; } = "";
    [BsonRepresentation(BsonType.ObjectId)]
    public string DoctorId { get; set; } = "";
    public string Department { get; set; } = "";
    [BsonRepresentation(BsonType.ObjectId)]
    public string BedId { get; set; } = "";
    public DateTime AdmissionAt { get; set; }
    public string Reason { get; set; } = "";
    public AdmissionStatus Status { get; set; } = AdmissionStatus.Admitted;
    public DateTime? DischargedAt { get; set; }

    // Set only while Admitted. Unique partial indexes on these make double allocation impossible.
    [BsonIgnoreIfNull]
    [BsonRepresentation(BsonType.ObjectId)]
    public string? ActiveBedId { get; set; }
    [BsonIgnoreIfNull]
    [BsonRepresentation(BsonType.ObjectId)]
    public string? ActivePatientId { get; set; }
}

public class BillItem
{
    public string ItemId { get; set; } = ObjectId.GenerateNewId().ToString();
    public BillItemCategory Category { get; set; }
    public string Description { get; set; } = "";
    public int Qty { get; set; } = 1;
    public long UnitPricePaise { get; set; }
    public long AmountPaise { get; set; }

    /// <summary>Identifies system-posted lines (e.g. "ROOM:{admissionId}") so re-posting updates instead of duplicating.</summary>
    [BsonIgnoreIfNull]
    public string? SourceKey { get; set; }
}

public class Bill : Entity
{
    [BsonRepresentation(BsonType.ObjectId)]
    public string PatientId { get; set; } = "";
    [BsonIgnoreIfNull]
    [BsonRepresentation(BsonType.ObjectId)]
    public string? AdmissionId { get; set; }
    [BsonIgnoreIfNull]
    [BsonRepresentation(BsonType.ObjectId)]
    public string? AppointmentId { get; set; }
    public List<BillItem> Items { get; set; } = [];
    public long SubtotalPaise { get; set; }
    public long DiscountPaise { get; set; }
    public decimal TaxPercent { get; set; }
    public long TaxPaise { get; set; }
    public long TotalPaise { get; set; }
    public long PaidPaise { get; set; }
    public long BalancePaise { get; set; }
    public PaymentStatus PaymentStatus { get; set; } = PaymentStatus.Unpaid;

    /// <summary>Optimistic concurrency token; every write filters on it and increments it.</summary>
    public long Version { get; set; }
}

public class Payment : Entity
{
    [BsonRepresentation(BsonType.ObjectId)]
    public string BillId { get; set; } = "";
    public long AmountPaise { get; set; }
    public PaymentMode Mode { get; set; }
    public string Reference { get; set; } = "";
    public DateTime PaidAt { get; set; }
    [BsonRepresentation(BsonType.ObjectId)]
    public string ReceivedBy { get; set; } = "";
}

public class Discharge : Entity
{
    [BsonRepresentation(BsonType.ObjectId)]
    public string AdmissionId { get; set; } = "";
    [BsonRepresentation(BsonType.ObjectId)]
    public string PatientId { get; set; } = "";
    public DateTime DischargeAt { get; set; }
    public string Diagnosis { get; set; } = "";
    public string Summary { get; set; } = "";
    public string Advice { get; set; } = "";
    public string FollowUp { get; set; } = "";
    public long FinalBalancePaise { get; set; }
    public bool OverrideUsed { get; set; }
    public string? OverrideReason { get; set; }
    [BsonRepresentation(BsonType.ObjectId)]
    public string? OverrideBy { get; set; }
    [BsonRepresentation(BsonType.ObjectId)]
    public string DischargedBy { get; set; } = "";
}

public class AuditLog : Entity
{
    public string? ActorId { get; set; }
    public string Action { get; set; } = "";
    public string Entity { get; set; } = "";
    public string? EntityId { get; set; }
    public string Details { get; set; } = "";
    public DateTime At { get; set; } = DateTime.UtcNow;
}

public class Counter
{
    [BsonId]
    public string Id { get; set; } = "";
    public long Seq { get; set; }
}
