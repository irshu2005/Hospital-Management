using Hims.Api.Models;

namespace Hims.Api.Services;

public static class AppointmentRules
{
    // Completed is reached only by saving a consultation, never by a plain status change.
    private static readonly Dictionary<AppointmentStatus, AppointmentStatus[]> ManualTransitions = new()
    {
        [AppointmentStatus.Booked] = [AppointmentStatus.Confirmed, AppointmentStatus.CheckedIn, AppointmentStatus.Cancelled],
        [AppointmentStatus.Confirmed] = [AppointmentStatus.CheckedIn, AppointmentStatus.Cancelled],
        [AppointmentStatus.CheckedIn] = [AppointmentStatus.Cancelled],
        [AppointmentStatus.Completed] = [],
        [AppointmentStatus.Cancelled] = [],
    };

    public static bool CanTransition(AppointmentStatus from, AppointmentStatus to) =>
        ManualTransitions.TryGetValue(from, out var allowed) && allowed.Contains(to);

    public static bool CanRecordConsultation(AppointmentStatus status) => status != AppointmentStatus.Cancelled;
}

public static class BedRules
{
    /// <summary>Occupied is controlled only by admission/discharge; staff may move between the other states.</summary>
    public static bool CanSetManually(BedStatus from, BedStatus to) =>
        from != BedStatus.Occupied && to != BedStatus.Occupied && from != to;
}

public static class Uhid
{
    public static string Format(int year, long seq) => $"UHID-{year}-{seq:D6}";
}
