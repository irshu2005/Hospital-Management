# HIMS API

Base URL: `/api/v1`. Locally this is `http://localhost:8080/api/v1` with Docker, or `http://localhost:5080/api/v1` with `dotnet run`. The deployed app serves the API on the same host as the UI.

## Conventions

- **Auth:** `POST /auth/login` sets an httpOnly cookie, `hims_session`. Every other endpoint needs that cookie, except `/health` and `/auth/logout`. With curl, keep it in a cookie jar (`-c jar -b jar`).
- **Roles:** "Any" means any signed-in user (Admin, Reception or Doctor). "Front desk" means Admin or Reception. A request from the wrong role gets **403**. For Doctors, another doctor's appointment or admission returns **404**.
- **JSON:** camelCase. Enums are strings, for example `"Booked"` or `"UPI"`. Ids are 24-character MongoDB ObjectIds; a malformed id in the path returns 404.
- **Money:** integer **paise** (₹1 = 100 paise), for example `unitPricePaise: 45000` is ₹450.00.
- **Lists:** paged lists accept `search`, `status`, `page` (default 1) and `pageSize` (default 20, max 100), and return `{ items, total, page, pageSize }`.
- **Errors:** errors are [RFC 7807](https://www.rfc-editor.org/rfc/rfc7807) `application/problem+json`, with a machine-readable `code` and no stack traces.

| Status | When |
| --- | --- |
| 400 | Validation failed (`errors` holds per-field messages) |
| 401 | Not signed in, or wrong email or password |
| 403 | Signed in, but the role is not allowed |
| 404 | Not found |
| 409 | Conflict with current state (slot taken, bed not available, already discharged) |
| 422 | Business rule (outstanding dues, overpayment, booking in the past) |
| 429 | Too many login attempts |

```json
{ "status": 400, "title": "One or more validation errors occurred.", "code": "VALIDATION_FAILED",
  "errors": { "fullName": ["The FullName field is required."], "emergencyContact.phone": ["Enter a valid phone number."] } }
```

```json
{ "status": 422, "title": "Business rule violated", "code": "OUTSTANDING_DUES",
  "detail": "Discharge blocked: outstanding balance of 207050 paise. Settle the bill or use an Admin override." }
```

## Auth and health

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| GET | `/health` | public | No cookie. Body is only `{ "status": "ok" }` after MongoDB answers a ping. No connection string, user, or error detail. |
| POST | `/auth/login` | public | Rate-limited per IP. Body: `{ email, password }`. Returns the user and sets the cookie. |
| POST | `/auth/logout` | public | Clears the cookie |
| GET | `/auth/me` | Any | Current user. `doctorId` is set for the Doctor role. |

```bash
curl -s http://localhost:8080/api/v1/health
# {"status":"ok"}

curl -c jar -H "Content-Type: application/json" \
  -d '{"email":"reception@hims.demo","password":"<Seed__ReceptionPassword>"}' \
  http://localhost:8080/api/v1/auth/login
# {"id":"…","name":"Ravi Reception","email":"reception@hims.demo","role":"Reception","doctorId":null}
```

## Dashboard and report

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| GET | `/dashboard/summary` | Any | Totals: patients, today's appointments, occupied and available beds, active admissions, pending dues. Doctors get their own appointments and no dues figures. |
| GET | `/reports/dues` | Front desk | Bills with an outstanding balance. Filter with `search` (patient name or UHID) and `status` (`Unpaid` or `PartiallyPaid`). |

## Patients

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| GET | `/patients?search=` | Any | Search by name, UHID or phone |
| GET | `/patients/{id}` | Any | |
| GET | `/patients/{id}/history` | Any | Profile with appointments, consultations, admissions, bills and discharges (including any `overrideReason`). Bills are omitted for Doctors. |
| POST | `/patients` | Front desk | Creates the patient and generates a unique UHID |
| PUT | `/patients/{id}` | Front desk | Same body as create |

```json
POST /patients
{ "fullName": "Neha Verma", "dob": "1994-02-11", "gender": "Female", "phone": "9999900001",
  "address": "12 Demo Street, Pune", "emergencyContact": { "name": "Amit Verma", "phone": "9888800001" } }
→ 201 { "id": "…", "uhid": "UHID-2026-000013", "fullName": "Neha Verma", "age": 32, … }
```

## Doctors

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| GET | `/doctors?search=&department=&activeOnly=true` | Any | |
| GET | `/doctors/{id}` | Any | |
| GET | `/doctors/{id}/slots?date=2026-12-16` | Any | Slots from the doctor's availability, each with `available` |
| POST | `/doctors` | Admin | See body below |
| PUT | `/doctors/{id}` | Admin | Same body as create |

```json
POST /doctors
{ "name": "Dr. Kiran Shah", "department": "ENT", "speciality": "Otology", "consultationFeePaise": 60000, "active": true,
  "availability": [ { "dayOfWeek": "Monday", "startTime": "10:00", "endTime": "13:00", "slotMinutes": 15 } ] }
```

## Appointments and consultation

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| GET | `/appointments?date=&status=&doctorId=&patientId=&search=` | Any | Doctors only get their own |
| GET | `/appointments/{id}` | Any | |
| POST | `/appointments` | Front desk | `startAt` must be one of the doctor's free future slots. Taking the same doctor and slot again returns 409 `SLOT_TAKEN`. |
| PATCH | `/appointments/{id}/status` | Any | Allowed changes: Booked → Confirmed, CheckedIn or Cancelled; Confirmed → CheckedIn or Cancelled; CheckedIn → Cancelled. Anything else returns 409. |
| GET | `/appointments/{id}/consultation` | Any | 204 if nothing has been recorded yet |
| PUT | `/appointments/{id}/consultation` | Doctor | Creates or updates the consultation and marks the visit **Completed** |

```json
POST /appointments
{ "patientId": "…", "doctorId": "…", "startAt": "2026-12-16T04:30:00Z", "reason": "Fever for 3 days" }

PUT /appointments/{id}/consultation
{ "symptoms": "Fever, cough", "diagnosis": "Viral bronchitis", "notes": "Chest clear", "advice": "Rest, fluids",
  "prescription": [ { "medicine": "Paracetamol", "dose": "500 mg", "frequency": "1-0-1", "days": 3 } ] }
```

## Wards and beds

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| GET | `/wards` | Any | Includes total and available bed counts |
| POST | `/wards` | Admin | `{ name, type }`. A duplicate name returns 409 `WARD_EXISTS`. |
| GET | `/beds?wardId=&status=` | Any | Occupied beds include the patient name and admission id |
| POST | `/beds` | Admin | `{ wardId, bedNumber, type, dailyRatePaise }` |
| PATCH | `/beds/{id}/status` | Front desk | `{ "status": "Cleaning" }`. Only Available, Cleaning and Maintenance can be set here; Occupied is set only by admit and discharge. |

## Admissions and discharge

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| GET | `/admissions?status=Admitted&patientId=` | Any | |
| GET | `/admissions/{id}` | Any | |
| POST | `/admissions` | Any (Doctor: own patients) | Claims the bed atomically and opens the bill. Returns 409 `BED_NOT_AVAILABLE` or `PATIENT_ALREADY_ADMITTED`. |
| POST | `/admissions/{id}/post-room-charges` | Front desk | Adds or refreshes the single Room line (stay days × daily rate) |
| GET | `/admissions/{id}/discharge-preview` | Any | Final bill, balance and `canDischarge` |
| POST | `/admissions/{id}/discharge` | Any (override: Admin only) | See below |

```json
POST /admissions
{ "patientId": "…", "doctorId": "…", "bedId": "…", "admissionAt": "2026-12-15T10:00:00Z", "reason": "Observation" }

POST /admissions/{id}/discharge
{ "dischargeAt": "2026-12-16T09:00:00Z", "diagnosis": "Viral bronchitis", "summary": "Afebrile for 24h",
  "advice": "Rest", "followUp": "Review in 1 week", "override": false }
```

Discharge rules:

- With an outstanding balance, a discharge returns 422 `OUTSTANDING_DUES`.
- An Admin can send `"override": true` with an `overrideReason`. Other roles get 403, and a missing reason returns 400 `OVERRIDE_REASON_REQUIRED`. The reason, who gave it, and the balance at discharge are stored on the discharge record.
- A successful discharge marks the admission Discharged and returns the bed to Available.
- A second discharge returns 409 `ALREADY_DISCHARGED`.

## Bills and payments (Front desk only)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/bills?search=&status=&patientId=` | |
| GET | `/bills/{id}` | Items, subtotal, discount, tax, total, paid, balance, `paymentStatus` (Unpaid, PartiallyPaid or Paid) |
| POST | `/bills` | `{ patientId, appointmentId? }`: an OPD bill. Admission bills are created automatically on admit. |
| POST | `/bills/{id}/items` | `{ category, description, qty, unitPricePaise }`. Category is Consultation, Room, Procedure, Lab, Pharmacy or Other. |
| DELETE | `/bills/{id}/items/{itemId}` | Removes a line |
| PUT | `/bills/{id}/adjustments` | `{ discountPaise, taxPercent }` (tax 0–50%) |
| GET | `/bills/{id}/payments` | |
| POST | `/bills/{id}/payments` | `{ amountPaise, mode, reference? }`. Mode is Cash, Card or UPI. A zero amount returns 400, and paying more than the balance returns 422. |

```json
POST /bills/{id}/items     { "category": "Lab", "description": "Complete blood count", "qty": 1, "unitPricePaise": 45000 }
POST /bills/{id}/payments  { "amountPaise": 207050, "mode": "UPI", "reference": "DEMO-UPI-1234" }
→ 200 { …, "totalPaise": 207050, "paidPaise": 207050, "balancePaise": 0, "paymentStatus": "Paid" }
```
