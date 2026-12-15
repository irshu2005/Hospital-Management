using Hims.Api.Models;

namespace Hims.Api.Services;

public record BillTotals(long Subtotal, long Discount, long Tax, long Total, long Balance, PaymentStatus Status);

/// <summary>The single place where bill totals are computed. Client-sent totals are never trusted.</summary>
public static class BillCalculator
{
    public static long LineAmount(int qty, long unitPricePaise) => checked(qty * unitPricePaise);

    /// <summary>Tax is applied on (subtotal - discount) and rounded half away from zero to the nearest paisa.</summary>
    public static BillTotals Compute(IEnumerable<BillItem> items, long discountPaise, decimal taxPercent, long paidPaise)
    {
        var subtotal = items.Sum(i => LineAmount(i.Qty, i.UnitPricePaise));
        if (discountPaise < 0) throw new BadRequestException("Discount cannot be negative.");
        if (discountPaise > subtotal) throw new BusinessRuleException("Discount cannot exceed the subtotal.", "DISCOUNT_TOO_LARGE");
        if (taxPercent is < 0 or > 100) throw new BadRequestException("Tax percent must be between 0 and 100.");

        var taxable = subtotal - discountPaise;
        var tax = (long)Math.Round(taxable * taxPercent / 100m, MidpointRounding.AwayFromZero);
        var total = taxable + tax;
        var balance = total - paidPaise;
        if (balance < 0)
            throw new BusinessRuleException("Bill total cannot drop below the amount already paid.", "TOTAL_BELOW_PAID");

        return new BillTotals(subtotal, discountPaise, tax, total, balance, StatusFor(paidPaise, balance));
    }

    public static PaymentStatus StatusFor(long paid, long balance) =>
        paid == 0 ? PaymentStatus.Unpaid
        : balance == 0 ? PaymentStatus.Paid
        : PaymentStatus.PartiallyPaid;

    /// <summary>Recomputes every derived field on the bill in place.</summary>
    public static void Apply(Bill bill)
    {
        foreach (var item in bill.Items) item.AmountPaise = LineAmount(item.Qty, item.UnitPricePaise);
        var t = Compute(bill.Items, bill.DiscountPaise, bill.TaxPercent, bill.PaidPaise);
        bill.SubtotalPaise = t.Subtotal;
        bill.TaxPaise = t.Tax;
        bill.TotalPaise = t.Total;
        bill.BalancePaise = t.Balance;
        bill.PaymentStatus = t.Status;
    }

    /// <summary>Billable days for a stay: started 24-hour periods, minimum 1.</summary>
    public static int StayDays(DateTime admissionAt, DateTime until)
    {
        var hours = (until - admissionAt).TotalHours;
        return Math.Max(1, (int)Math.Ceiling(hours / 24d));
    }
}
