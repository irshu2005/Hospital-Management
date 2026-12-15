using Hims.Api.Models;
using Hims.Api.Services;
using Hims.Api.Dtos;
using Hims.Api.Data;
using Microsoft.Extensions.Options;
using MongoDB.Driver;

namespace Hims.Api.Services;

public class BillingService(MongoContext db, Lookups lookups, AuditService audit, IOptions<HospitalOptions> hospital)
{
    private const int MaxRetries = 5;

    public async Task<PagedResult<BillDto>> ListAsync(PageQuery q, string? patientId, bool duesOnly)
    {
        var f = Builders<Bill>.Filter;
        var filter = f.Empty;
        if (patientId.IsObjectId()) filter &= f.Eq(x => x.PatientId, patientId);
        if (duesOnly) filter &= f.Gt(x => x.BalancePaise, 0);
        if (Enum.TryParse<PaymentStatus>(q.Status, out var status)) filter &= f.Eq(x => x.PaymentStatus, status);
        if (q.Search.HasValue()) filter &= f.In(x => x.PatientId, await lookups.PatientIdsMatching(q.Search!));

        var total = await db.Bills.CountDocumentsAsync(filter);
        var sort = duesOnly ? Builders<Bill>.Sort.Descending(x => x.BalancePaise) : Builders<Bill>.Sort.Descending(x => x.CreatedAt);
        var items = await db.Bills.Find(filter).Sort(sort).Skip(q.Skip).Limit(q.SafePageSize).ToListAsync();
        return new(await ToDtos(items), total, q.SafePage, q.SafePageSize);
    }

    public async Task<BillDto> GetAsync(string id) => await ToDto(await FindAsync(id));

    public async Task<Bill> FindAsync(string id) =>
        await db.Bills.Find(x => x.Id == id).FirstOrDefaultAsync() ?? throw new NotFoundException("Bill");

    /// <summary>Creates an OPD bill. When an appointment is given, its consultation fee is added automatically (once per appointment).</summary>
    public async Task<BillDto> CreateAsync(CreateBillRequest req)
    {
        var patient = await db.Patients.Find(x => x.Id == req.PatientId).FirstOrDefaultAsync() ?? throw new NotFoundException("Patient");
        var bill = NewBill(patient.Id);

        if (req.AppointmentId.HasValue())
        {
            var appt = await db.Appointments.Find(x => x.Id == req.AppointmentId).FirstOrDefaultAsync() ?? throw new NotFoundException("Appointment");
            if (appt.PatientId != patient.Id) throw new BusinessRuleException("The appointment belongs to another patient.", "APPOINTMENT_MISMATCH");
            if (await db.Bills.Find(x => x.AppointmentId == appt.Id).AnyAsync())
                throw new ConflictException("A bill already exists for this appointment.", "BILL_EXISTS");

            var doctor = await db.Doctors.Find(x => x.Id == appt.DoctorId).FirstOrDefaultAsync();
            bill.AppointmentId = appt.Id;
            bill.Items.Add(new BillItem
            {
                Category = BillItemCategory.Consultation,
                Description = $"OPD consultation - {doctor?.Name}",
                Qty = 1,
                UnitPricePaise = doctor?.ConsultationFeePaise ?? 0,
                SourceKey = $"CONSULT:{appt.Id}",
            });
        }

        BillCalculator.Apply(bill);
        await db.Bills.InsertOneAsync(bill);
        return await ToDto(bill);
    }

    public Bill NewBill(string patientId, string? admissionId = null) => new()
    {
        PatientId = patientId,
        AdmissionId = admissionId,
        TaxPercent = hospital.Value.DefaultTaxPercent,
    };

    public async Task<BillDto> AddItemAsync(string billId, BillItemRequest req) =>
        await ToDto(await MutateAsync(billId, b => b.Items.Add(new BillItem
        {
            Category = req.Category, Description = req.Description.Trim(), Qty = req.Qty, UnitPricePaise = req.UnitPricePaise,
        })));

    public async Task<BillDto> RemoveItemAsync(string billId, string itemId, Actor actor)
    {
        BillItem? removed = null;
        var bill = await MutateAsync(billId, b =>
        {
            removed = b.Items.FirstOrDefault(i => i.ItemId == itemId) ?? throw new NotFoundException("Bill item");
            if (removed.SourceKey is not null)
                throw new BusinessRuleException("System-posted charges (room, consultation) cannot be removed.", "SYSTEM_ITEM");
            b.Items.Remove(removed);
        });
        await audit.LogAsync(actor.UserId, "BILL_ITEM_REMOVED", "bill", billId,
            $"Removed {removed!.Category} '{removed.Description}' ({removed.Qty} x {removed.UnitPricePaise} paise)");
        return await ToDto(bill);
    }

    public async Task<BillDto> UpdateAdjustmentsAsync(string billId, BillAdjustmentsRequest req) =>
        await ToDto(await MutateAsync(billId, b =>
        {
            b.DiscountPaise = req.DiscountPaise;
            b.TaxPercent = req.TaxPercent;
        }));

    /// <summary>Adds or updates a system-posted line identified by sourceKey, so re-posting never duplicates it.</summary>
    public Task<Bill> UpsertSystemLineAsync(string billId, string sourceKey, BillItemCategory category, string description, int qty, long unitPricePaise) =>
        MutateAsync(billId, b =>
        {
            var line = b.Items.FirstOrDefault(i => i.SourceKey == sourceKey);
            if (line is null)
            {
                line = new BillItem { SourceKey = sourceKey, Category = category };
                b.Items.Add(line);
            }
            line.Description = description;
            line.Qty = qty;
            line.UnitPricePaise = unitPricePaise;
        });

    public async Task<BillDto> AddPaymentAsync(string billId, PaymentRequest req, Actor actor)
    {
        if (req.AmountPaise <= 0) throw new BadRequestException("Payment amount must be greater than zero.");

        for (var attempt = 0; attempt < MaxRetries; attempt++)
        {
            var bill = await FindAsync(billId);
            if (req.AmountPaise > bill.BalancePaise)
                throw new BusinessRuleException($"Payment exceeds the outstanding balance of {bill.BalancePaise} paise.", "OVERPAYMENT");

            var paid = bill.PaidPaise + req.AmountPaise;
            var balance = bill.BalancePaise - req.AmountPaise;
            // The balance >= amount filter makes overpayment impossible even if two payments race.
            var filter = Builders<Bill>.Filter.Where(x => x.Id == billId && x.Version == bill.Version && x.BalancePaise >= req.AmountPaise);
            var update = Builders<Bill>.Update
                .Set(x => x.PaidPaise, paid)
                .Set(x => x.BalancePaise, balance)
                .Set(x => x.PaymentStatus, BillCalculator.StatusFor(paid, balance))
                .Set(x => x.UpdatedAt, DateTime.UtcNow)
                .Inc(x => x.Version, 1);

            var result = await db.Bills.UpdateOneAsync(filter, update);
            if (result.ModifiedCount == 1)
            {
                await db.Payments.InsertOneAsync(new Payment
                {
                    BillId = billId, AmountPaise = req.AmountPaise, Mode = req.Mode, Reference = req.Reference?.Trim() ?? "",
                    PaidAt = DateTime.UtcNow, ReceivedBy = actor.UserId,
                });
                return await GetAsync(billId);
            }
        }
        throw new ConflictException("The bill is being updated by someone else. Please retry.", "BILL_BUSY");
    }

    public async Task<List<PaymentDto>> PaymentsAsync(string billId)
    {
        await FindAsync(billId);
        var payments = await db.Payments.Find(x => x.BillId == billId).SortByDescending(x => x.PaidAt).ToListAsync();
        var userIds = payments.Select(p => p.ReceivedBy).Distinct().ToList();
        var users = (await db.Users.Find(Builders<User>.Filter.In(x => x.Id, userIds)).ToListAsync()).ToDictionary(u => u.Id, u => u.Name);
        return payments.Select(p => new PaymentDto(p.Id, p.BillId, p.AmountPaise, p.Mode.ToString(), p.Reference, p.PaidAt,
            users.GetValueOrDefault(p.ReceivedBy, ""))).ToList();
    }

    /// <summary>Read-modify-write with an optimistic version check; totals are always recomputed server-side.</summary>
    private async Task<Bill> MutateAsync(string billId, Action<Bill> mutate)
    {
        for (var attempt = 0; attempt < MaxRetries; attempt++)
        {
            var bill = await FindAsync(billId);
            var version = bill.Version;
            mutate(bill);
            BillCalculator.Apply(bill);
            bill.Version = version + 1;
            bill.UpdatedAt = DateTime.UtcNow;

            var result = await db.Bills.ReplaceOneAsync(x => x.Id == billId && x.Version == version, bill);
            if (result.ModifiedCount == 1) return bill;
        }
        throw new ConflictException("The bill is being updated by someone else. Please retry.", "BILL_BUSY");
    }

    public async Task<BillDto> ToDto(Bill bill) => (await ToDtos([bill]))[0];

    private async Task<List<BillDto>> ToDtos(List<Bill> bills)
    {
        var patients = await lookups.Patients(bills.Select(b => b.PatientId));
        return bills.Select(b => b.ToDto(patients.GetValueOrDefault(b.PatientId))).ToList();
    }
}
