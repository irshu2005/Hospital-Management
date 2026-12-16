using System.ComponentModel.DataAnnotations;
using Hims.Api.Models;

namespace Hims.Api.Dtos;

/// <summary>Shared validation constants for request DTOs. [ApiController] returns 400 ValidationProblem when they fail.</summary>
public static class V
{
    public const string Phone = @"^\+?[0-9][0-9\- ]{6,14}[0-9]$";
    public const string PhoneMessage = "Enter a valid phone number.";
    public const string Time = "^([01][0-9]|2[0-3]):[0-5][0-9]$";
    public const long MaxPaise = 10_000_000_000; // ₹10 crore sanity cap
}

/// <summary>Requires a valid MongoDB ObjectId string (null is allowed; combine with [Required] when mandatory).</summary>
public class ObjectIdAttribute : ValidationAttribute
{
    public ObjectIdAttribute() : base("'{0}' is not a valid id.") { }
    public override bool IsValid(object? value) => value is null || MongoDB.Bson.ObjectId.TryParse(value as string, out _);
}

/// <summary>The authenticated caller, passed from controllers into services for ownership checks and auditing.</summary>
public record Actor(string UserId, Role Role, string Name)
{
    public bool Is(Role role) => Role == role;
}

public record PageQuery(string? Search = null, string? Status = null, int Page = 1, int PageSize = 20)
{
    public int SafePage => Math.Max(1, Page);
    public int SafePageSize => Math.Clamp(PageSize, 1, 100);
    public int Skip => (SafePage - 1) * SafePageSize;
}

public record PagedResult<T>(IReadOnlyList<T> Items, long Total, int Page, int PageSize);

// ---- Auth & users ----
public record LoginRequest([Required, EmailAddress, StringLength(200)] string Email, [Required, StringLength(200)] string Password);
public record MeResponse(string Id, string Name, string Email, string Role, string? DoctorId);

// ---- Patients ----
public record EmergencyContactDto([Required, StringLength(120)] string Name, [Required, RegularExpression(V.Phone, ErrorMessage = V.PhoneMessage)] string Phone);
public record PatientRequest(
    [Required, StringLength(120)] string FullName,
    DateOnly Dob,
    [EnumDataType(typeof(Gender))] Gender Gender,
    [Required, RegularExpression(V.Phone, ErrorMessage = V.PhoneMessage)] string Phone,
    [Required, StringLength(300)] string Address,
    [Required] EmergencyContactDto EmergencyContact);
public record PatientDto(string Id, string Uhid, string FullName, DateOnly Dob, int Age, string Gender, string Phone, string Address,
    EmergencyContactDto EmergencyContact, DateTime CreatedAt, bool IsAdmitted);

// ---- Doctors ----
public record AvailabilityDto(
    [EnumDataType(typeof(DayOfWeek))] DayOfWeek DayOfWeek,
    [Required, RegularExpression(V.Time, ErrorMessage = "Use HH:mm.")] string StartTime,
    [Required, RegularExpression(V.Time, ErrorMessage = "Use HH:mm.")] string EndTime,
    [Range(5, 120)] int SlotMinutes);
public record DoctorRequest(
    [Required, StringLength(120)] string Name,
    [Required, StringLength(80)] string Department,
    [Required, StringLength(80)] string Speciality,
    [Range(0, V.MaxPaise)] long ConsultationFeePaise,
    bool Active,
    [Required, MaxLength(30)] List<AvailabilityDto> Availability);
public record DoctorDto(string Id, string Name, string Department, string Speciality, long ConsultationFeePaise, bool Active,
    List<AvailabilityDto> Availability);
public record SlotDto(DateTime StartAt, string Label, bool Available);

// ---- Appointments & consultation ----
public record CreateAppointmentRequest([ObjectId] string PatientId, [ObjectId] string DoctorId, DateTime StartAt, [Required, StringLength(300)] string Reason);
public record UpdateAppointmentStatusRequest([EnumDataType(typeof(AppointmentStatus))] AppointmentStatus Status);
public record AppointmentQuery(string? Search, string? Status, DateOnly? Date, string? DoctorId, string? PatientId, int Page = 1, int PageSize = 20);
public record AppointmentDto(string Id, string PatientId, string PatientName, string Uhid, string DoctorId, string DoctorName,
    string Department, DateTime StartAt, string Status, string Reason, bool HasConsultation);
public record PrescriptionItemDto(
    [Required, StringLength(120)] string Medicine,
    [Required, StringLength(60)] string Dose,
    [Required, StringLength(60)] string Frequency,
    [Range(1, 365)] int Days);
public record ConsultationRequest(
    [Required, StringLength(2000)] string Symptoms,
    [Required, StringLength(1000)] string Diagnosis,
    [StringLength(4000)] string? Notes,
    [StringLength(2000)] string? Advice,
    [Required, MaxLength(30)] List<PrescriptionItemDto> Prescription);
public record ConsultationDto(string Id, string AppointmentId, string PatientId, string DoctorId, string DoctorName, string Symptoms,
    string Diagnosis, string Notes, string Advice, List<PrescriptionItemDto> Prescription, DateTime CreatedAt, DateTime UpdatedAt);

// ---- Wards & beds ----
public record WardRequest([Required, StringLength(80)] string Name, [Required, StringLength(60)] string Type);
public record WardDto(string Id, string Name, string Type, int TotalBeds, int AvailableBeds);
public record BedRequest(
    [ObjectId] string WardId,
    [Required, RegularExpression(@"^[A-Za-z0-9\-]{1,20}$", ErrorMessage = "Use up to 20 letters, digits or dashes.")] string BedNumber,
    [Required, StringLength(60)] string Type,
    [Range(0, V.MaxPaise)] long DailyRatePaise);
public record UpdateBedStatusRequest([EnumDataType(typeof(BedStatus))] BedStatus Status);
public record BedDto(string Id, string WardId, string WardName, string BedNumber, string Type, long DailyRatePaise, string Status,
    string? PatientName, string? AdmissionId);

// ---- Admissions & discharge ----
public record AdmitRequest([ObjectId] string PatientId, [ObjectId] string DoctorId, [ObjectId] string BedId, DateTime AdmissionAt,
    [Required, StringLength(500)] string Reason);
public record AdmissionDto(string Id, string PatientId, string PatientName, string Uhid, string DoctorId, string DoctorName,
    string Department, string BedId, string BedLabel, DateTime AdmissionAt, string Reason, string Status, DateTime? DischargedAt,
    string? BillId);
public record DischargePreviewDto(AdmissionDto Admission, BillDto Bill, bool CanDischarge, int StayDays);
public record DischargeRequest(
    DateTime? DischargeAt,
    [Required, StringLength(1000)] string Diagnosis,
    [Required, StringLength(4000)] string Summary,
    [StringLength(2000)] string? Advice,
    [StringLength(500)] string? FollowUp,
    bool Override,
    [StringLength(500)] string? OverrideReason);
public record DischargeDto(string Id, string AdmissionId, DateTime DischargeAt, string Diagnosis, string Summary, string Advice,
    string FollowUp, long FinalBalancePaise, bool OverrideUsed, string? OverrideReason);

// ---- Billing ----
public record CreateBillRequest([ObjectId] string PatientId, [ObjectId] string? AppointmentId);
public record BillItemRequest(
    [EnumDataType(typeof(BillItemCategory))] BillItemCategory Category,
    [Required, StringLength(200)] string Description,
    [Range(1, 1000)] int Qty,
    [Range(1, V.MaxPaise)] long UnitPricePaise);
public record BillAdjustmentsRequest([Range(0, V.MaxPaise)] long DiscountPaise, [Range(typeof(decimal), "0", "50")] decimal TaxPercent);
public record PaymentRequest(
    [Range(1, V.MaxPaise, ErrorMessage = "Amount must be greater than zero.")] long AmountPaise,
    [EnumDataType(typeof(PaymentMode))] PaymentMode Mode,
    [StringLength(100)] string? Reference);
public record BillItemDto(string ItemId, string Category, string Description, int Qty, long UnitPricePaise, long AmountPaise, bool SystemPosted);
public record BillDto(string Id, string PatientId, string PatientName, string Uhid, string? AdmissionId, string? AppointmentId,
    List<BillItemDto> Items, long SubtotalPaise, long DiscountPaise, decimal TaxPercent, long TaxPaise, long TotalPaise,
    long PaidPaise, long BalancePaise, string PaymentStatus, DateTime CreatedAt);
public record PaymentDto(string Id, string BillId, long AmountPaise, string Mode, string Reference, DateTime PaidAt, string ReceivedByName);

// ---- Patient history ----
public record PatientHistoryDto(PatientDto Patient, List<AppointmentDto> Appointments, List<ConsultationDto> Consultations,
    List<AdmissionDto> Admissions, List<BillDto> Bills, List<DischargeDto> Discharges);

// ---- Dashboard & reports ----
public record DashboardSummaryDto(long TotalPatients, long TodaysAppointments, long OccupiedBeds, long AvailableBeds,
    long ActiveAdmissions, long PendingDuesPaise, long BillsWithDues, List<AppointmentDto> UpcomingAppointments, List<BillDto> TopDues);

public static class Mapping
{
    /// <summary>Whole years from the date of birth to a hospital-local calendar day. A date of birth of today is 0.</summary>
    public static int AgeOn(DateOnly dob, DateOnly today)
    {
        var age = today.Year - dob.Year;
        if (dob > today.AddYears(-age)) age--;
        return age < 0 ? 0 : age;
    }

    public static PatientDto ToDto(this Patient p, DateOnly today, bool isAdmitted = false)
    {
        // Stored as UTC midnight of the calendar date the user picked, so the date parts are the hospital date.
        var dob = DateOnly.FromDateTime(DateTime.SpecifyKind(p.Dob, DateTimeKind.Utc));
        return new(p.Id, p.Uhid, p.FullName, dob, AgeOn(dob, today), p.Gender.ToString(), p.Phone, p.Address,
            new EmergencyContactDto(p.EmergencyContact.Name, p.EmergencyContact.Phone), p.CreatedAt, isAdmitted);
    }

    public static DoctorDto ToDto(this Doctor d) => new(d.Id, d.Name, d.Department, d.Speciality, d.ConsultationFeePaise, d.Active,
        d.Availability.Select(a => new AvailabilityDto(a.DayOfWeek, a.StartTime, a.EndTime, a.SlotMinutes)).ToList());

    public static DischargeDto ToDto(this Discharge d) => new(d.Id, d.AdmissionId, d.DischargeAt, d.Diagnosis, d.Summary, d.Advice,
        d.FollowUp, d.FinalBalancePaise, d.OverrideUsed, d.OverrideReason);

    public static ConsultationDto ToDto(this Consultation c, string doctorName) => new(c.Id, c.AppointmentId, c.PatientId, c.DoctorId,
        doctorName, c.Symptoms, c.Diagnosis, c.Notes, c.Advice,
        c.Prescription.Select(p => new PrescriptionItemDto(p.Medicine, p.Dose, p.Frequency, p.Days)).ToList(), c.CreatedAt, c.UpdatedAt);

    public static BillDto ToDto(this Bill b, Patient? p) => new(b.Id, b.PatientId, p?.FullName ?? "Unknown", p?.Uhid ?? "", b.AdmissionId,
        b.AppointmentId,
        b.Items.Select(i => new BillItemDto(i.ItemId, i.Category.ToString(), i.Description, i.Qty, i.UnitPricePaise, i.AmountPaise,
            i.SourceKey is not null)).ToList(),
        b.SubtotalPaise, b.DiscountPaise, b.TaxPercent, b.TaxPaise, b.TotalPaise, b.PaidPaise, b.BalancePaise,
        b.PaymentStatus.ToString(), b.CreatedAt);
}
