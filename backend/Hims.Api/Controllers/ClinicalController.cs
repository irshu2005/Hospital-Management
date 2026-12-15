using Hims.Api.Auth;
using Hims.Api.Dtos;
using Hims.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Hims.Api.Controllers;

// Endpoints without [Authorize(Roles = ...)] are open to any signed-in staff member (fallback policy).
// Doctor "own records only" rules are enforced in the services.

[ApiController]
[Route("api/v1/patients")]
public class PatientsController(PatientService patients) : ControllerBase
{
    [HttpGet]
    public Task<PagedResult<PatientDto>> List([FromQuery] PageQuery q) => patients.ListAsync(q);

    [HttpGet("{id:objectid}")]
    public Task<PatientDto> Get(string id) => patients.GetAsync(id);

    [HttpGet("{id:objectid}/history")]
    public Task<PatientHistoryDto> History(string id) => patients.HistoryAsync(id, User.ToActor());

    [HttpPost]
    [Authorize(Roles = RoleSets.FrontDesk)]
    public async Task<ActionResult<PatientDto>> Create(PatientRequest req) => StatusCode(201, await patients.CreateAsync(req));

    [HttpPut("{id:objectid}")]
    [Authorize(Roles = RoleSets.FrontDesk)]
    public Task<PatientDto> Update(string id, PatientRequest req) => patients.UpdateAsync(id, req);
}

[ApiController]
[Route("api/v1/appointments")]
public class AppointmentsController(AppointmentService appointments) : ControllerBase
{
    [HttpGet]
    public Task<PagedResult<AppointmentDto>> List([FromQuery] AppointmentQuery q) => appointments.ListAsync(q, User.ToActor());

    [HttpGet("{id:objectid}")]
    public Task<AppointmentDto> Get(string id) => appointments.GetAsync(id, User.ToActor());

    [HttpPost]
    [Authorize(Roles = RoleSets.FrontDesk)]
    public async Task<ActionResult<AppointmentDto>> Create(CreateAppointmentRequest req) => StatusCode(201, await appointments.CreateAsync(req));

    [HttpPatch("{id:objectid}/status")]
    public Task<AppointmentDto> UpdateStatus(string id, UpdateAppointmentStatusRequest req) =>
        appointments.UpdateStatusAsync(id, req.Status, User.ToActor());

    [HttpGet("{id:objectid}/consultation")]
    public async Task<ActionResult<ConsultationDto>> GetConsultation(string id) =>
        await appointments.GetConsultationAsync(id, User.ToActor()) is { } c ? c : NoContent();

    [HttpPut("{id:objectid}/consultation")]
    [Authorize(Roles = RoleSets.Doctor)]
    public Task<ConsultationDto> SaveConsultation(string id, ConsultationRequest req) =>
        appointments.SaveConsultationAsync(id, req, User.ToActor());
}

[ApiController]
[Route("api/v1/admissions")]
public class AdmissionsController(AdmissionService admissions) : ControllerBase
{
    [HttpGet]
    public Task<PagedResult<AdmissionDto>> List([FromQuery] PageQuery q, [FromQuery] string? patientId) => admissions.ListAsync(q, patientId);

    [HttpGet("{id:objectid}")]
    public Task<AdmissionDto> Get(string id) => admissions.GetAsync(id, User.ToActor());

    [HttpPost]
    public async Task<ActionResult<AdmissionDto>> Admit(AdmitRequest req) => StatusCode(201, await admissions.AdmitAsync(req, User.ToActor()));

    [HttpPost("{id:objectid}/post-room-charges")]
    [Authorize(Roles = RoleSets.FrontDesk)]
    public Task<BillDto> PostRoomCharges(string id) => admissions.PostRoomChargesAsync(id, User.ToActor());

    [HttpGet("{id:objectid}/discharge-preview")]
    public Task<DischargePreviewDto> Preview(string id) => admissions.PreviewAsync(id, User.ToActor());

    [HttpPost("{id:objectid}/discharge")]
    public Task<DischargeDto> Discharge(string id, DischargeRequest req) => admissions.DischargeAsync(id, req, User.ToActor());
}

[ApiController]
[Route("api/v1/bills")]
[Authorize(Roles = RoleSets.FrontDesk)]
public class BillsController(BillingService billing) : ControllerBase
{
    [HttpGet]
    public Task<PagedResult<BillDto>> List([FromQuery] PageQuery q, [FromQuery] string? patientId) => billing.ListAsync(q, patientId, false);

    [HttpGet("{id:objectid}")]
    public Task<BillDto> Get(string id) => billing.GetAsync(id);

    [HttpPost]
    public async Task<ActionResult<BillDto>> Create(CreateBillRequest req) => StatusCode(201, await billing.CreateAsync(req));

    [HttpPost("{id:objectid}/items")]
    public Task<BillDto> AddItem(string id, BillItemRequest req) => billing.AddItemAsync(id, req);

    [HttpDelete("{id:objectid}/items/{itemId:objectid}")]
    public Task<BillDto> RemoveItem(string id, string itemId) => billing.RemoveItemAsync(id, itemId, User.ToActor());

    [HttpPut("{id:objectid}/adjustments")]
    public Task<BillDto> Adjust(string id, BillAdjustmentsRequest req) => billing.UpdateAdjustmentsAsync(id, req);

    [HttpGet("{id:objectid}/payments")]
    public Task<List<PaymentDto>> Payments(string id) => billing.PaymentsAsync(id);

    [HttpPost("{id:objectid}/payments")]
    public Task<BillDto> Pay(string id, PaymentRequest req) => billing.AddPaymentAsync(id, req, User.ToActor());
}
