using Hims.Api.Auth;
using Hims.Api.Dtos;
using Hims.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Hims.Api.Controllers;

[ApiController]
[Route("api/v1/doctors")]
public class DoctorsController(DoctorService doctors) : ControllerBase
{
    [HttpGet]
    public Task<PagedResult<DoctorDto>> List([FromQuery] PageQuery q, [FromQuery] string? department, [FromQuery] bool activeOnly = false) =>
        doctors.ListAsync(q, department, activeOnly);

    [HttpGet("{id:objectid}")]
    public Task<DoctorDto> Get(string id) => doctors.GetAsync(id);

    [HttpGet("{id:objectid}/slots")]
    public Task<List<SlotDto>> Slots(string id, [FromQuery] DateOnly date) => doctors.SlotsAsync(id, date);

    [HttpPost]
    [Authorize(Roles = RoleSets.Admin)]
    public async Task<ActionResult<DoctorDto>> Create(DoctorRequest req) => StatusCode(201, await doctors.CreateAsync(req));

    [HttpPut("{id:objectid}")]
    [Authorize(Roles = RoleSets.Admin)]
    public Task<DoctorDto> Update(string id, DoctorRequest req) => doctors.UpdateAsync(id, req);
}

[ApiController]
[Route("api/v1")]
public class WardsBedsController(WardBedService wards) : ControllerBase
{
    [HttpGet("wards")]
    public Task<List<WardDto>> Wards() => wards.WardsAsync();

    [HttpPost("wards")]
    [Authorize(Roles = RoleSets.Admin)]
    public async Task<ActionResult<WardDto>> CreateWard(WardRequest req) => StatusCode(201, await wards.CreateWardAsync(req));

    [HttpGet("beds")]
    public Task<List<BedDto>> Beds([FromQuery] string? wardId, [FromQuery] string? status) => wards.BedsAsync(wardId, status);

    [HttpPost("beds")]
    [Authorize(Roles = RoleSets.Admin)]
    public async Task<ActionResult<BedDto>> CreateBed(BedRequest req) => StatusCode(201, await wards.CreateBedAsync(req));

    [HttpPatch("beds/{id:objectid}/status")]
    [Authorize(Roles = RoleSets.FrontDesk)]
    public Task<BedDto> UpdateBedStatus(string id, UpdateBedStatusRequest req) => wards.UpdateStatusAsync(id, req.Status);
}

[ApiController]
[Route("api/v1")]
public class DashboardController(DashboardService dashboard, BillingService billing) : ControllerBase
{
    [HttpGet("dashboard/summary")]
    public Task<DashboardSummaryDto> Summary() => dashboard.SummaryAsync(User.ToActor());

    /// <summary>The filterable report: bills with an outstanding balance, searchable by patient and filterable by payment status.</summary>
    [HttpGet("reports/dues")]
    [Authorize(Roles = RoleSets.FrontDesk)]
    public Task<PagedResult<BillDto>> Dues([FromQuery] PageQuery q) => billing.ListAsync(q, null, duesOnly: true);
}
