# HIMS: Hospital Information Management System (MVP)

A small, responsive hospital app that covers one patient's journey end to end: registration, appointment, consultation, admission with bed allocation, billing and payments, and discharge. It has three roles (Admin, Reception, Doctor), and the backend enforces every permission.

The assignment brief is in [docs/ASSIGNMENT.pdf](docs/ASSIGNMENT.pdf). The API reference is in [docs/API.md](docs/API.md).

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, Vite, TypeScript, Tailwind CSS v4, React Router, TanStack Query, react-hook-form + zod |
| Backend | ASP.NET Core (.NET 10) Web API, controllers + services |
| Database | MongoDB 8 (official C# driver) |
| Auth | BCrypt password hashes; JWT in an httpOnly, SameSite=Strict cookie |
| Packaging | One Docker image (the API also serves the React build) + docker compose with MongoDB |

Project layout:

```
backend/Hims.Api/   API: Controllers, Services, Models, Dtos, Data (indexes, seed), Auth, Middleware
frontend/           React app (src/pages, src/components, src/lib)
scripts/smoke.ps1   API smoke test: runs the 8-step workflow and the integrity rules
docs/               Assignment brief and API reference
```

## Run with Docker (recommended)

Requirements: Docker Desktop (or Docker Engine with the compose plugin).

```bash
cp .env.example .env      # then replace every placeholder in .env
docker compose up --build
```

Open http://localhost:8080 and sign in with one of the demo accounts below. On first start, the API creates the database indexes and seeds demo data, because `Seed__Enabled=true` and the users collection is empty. MongoDB data is kept in the `mongo-data` volume. Run `docker compose down -v` to start again from an empty database.

## Run without Docker (development)

Requirements: .NET SDK 10, Node.js 22+ and a MongoDB 7+ server. For MongoDB you can use `docker run -d --name hims-mongo -p 27017:27017 mongo:8`.

1. Start the API on http://localhost:5080 (Development mode, which reads `Mongo:ConnectionString` from `appsettings.Development.json`). PowerShell:

   ```powershell
   cd backend/Hims.Api
   $env:Jwt__Key = "<random string, at least 32 characters>"
   $env:Jwt__CookieSecure = "false"
   $env:Seed__Enabled = "true"
   $env:Seed__AdminPassword = "<demo password>"
   $env:Seed__ReceptionPassword = "<demo password>"
   $env:Seed__DoctorPassword = "<demo password>"
   dotnet run
   ```

   In bash, use `export Jwt__Key=...` and so on.

2. Start the frontend on http://localhost:5173. Vite proxies `/api` to the API, so the browser stays on one origin.

   ```bash
   cd frontend
   npm ci
   npm run dev
   ```

3. Optional: run the API smoke test, which needs the same `Seed__*Password` variables set:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/smoke.ps1 -BaseUrl http://localhost:5080
   ```

   The script creates its own doctor, ward, bed and patients, so you can re-run it. Against Docker, use `-BaseUrl http://localhost:8080`. It logs in about five times, so wait a minute between runs or raise `RateLimit__LoginPerMinute`.

## Environment variables

ASP.NET Core maps `Section__Key` environment variables to configuration (`Section:Key`). Secrets are never stored in the repo: `appsettings.json` only holds empty placeholders and safe defaults, and `.env` is git-ignored.

| Variable | Required | Purpose |
| --- | --- | --- |
| `Mongo__ConnectionString` | yes | MongoDB connection string. The API refuses to start without it. |
| `Mongo__Database` | no | Database name (default `hims`). |
| `Jwt__Key` | yes | JWT signing key, at least 32 characters. The API refuses to start if it is missing or short. |
| `Jwt__CookieSecure` | no | `true` (default) marks the session cookie Secure. Set `false` only for plain-HTTP localhost. |
| `Jwt__ExpiryMinutes` | no | Session length (default 60). |
| `Seed__Enabled` | no | `true` seeds demo data on startup. Each part only runs while its collection is empty. |
| `Seed__AdminPassword`, `Seed__ReceptionPassword`, `Seed__DoctorPassword` | when seeding | Demo-only passwords for the seeded accounts. Seeding stops with a clear error if any is missing. |
| `RateLimit__LoginPerMinute` | no | Login attempts per client IP per minute (default 5). |
| `MONGO_ROOT_USERNAME`, `MONGO_ROOT_PASSWORD` | compose only | Root user that the compose `mongo` service creates. They must match the credentials in `Mongo__ConnectionString`. |
| `HIMS_PORT` | compose only | Host port for the app (default 8080). |

See [.env.example](.env.example) for a template with placeholders.

## Demo credentials

All data is fictional, and these accounts are for demo and review only. The emails are fixed by the seed. Each password is whatever you set in the matching environment variable before the first start.

| Role | Email | Password comes from | Can do |
| --- | --- | --- | --- |
| Admin | `admin@hims.demo` | `Seed__AdminPassword` | Everything, including managing doctors, wards and beds, and discharging with an audited override when dues are outstanding |
| Reception | `reception@hims.demo` | `Seed__ReceptionPassword` | Patients, appointments, admissions, bed status, billing and payments, discharge (only when the bill is settled) |
| Doctor | `doctor@hims.demo` (Dr. Meera Iyer) | `Seed__DoctorPassword` | Own appointments and consultations, admitting and discharging own patients; no billing |

Reviewer passwords for the deployed demo will be listed here after deployment. They are demo-only and are not used anywhere else.

The seed also creates 5 doctors, 3 wards with 12 beds, 12 patients, a few upcoming appointments, and one current inpatient with a part-paid bill.

## 8-step walkthrough

| Step | Who | What to do | What you should see |
| --- | --- | --- | --- |
| 1. Register patient | Reception | Patients → **Register patient**, fill in the form | Toast, and the profile shows a new UHID (for example `UHID-2026-000013`) |
| 2. Book appointment | Reception | Appointments → **Book appointment**: patient, doctor, date, free slot, reason | It appears in the appointment list as Booked. Booking the same doctor and slot again is rejected. |
| 3. Consultation | Doctor | My appointments → **Open**, enter symptoms, diagnosis, notes, advice and prescription, then **Save** | Visit status becomes Completed |
| 4. Admit patient | Reception or Doctor | Admissions → **Admit patient**: doctor, date/time, available bed, reason | Patient is listed under current inpatients |
| 5. Bed allocation | any | Wards & beds | The bed shows Occupied with the patient's name, and it is not offered for any other admission |
| 6. Add bill items | Reception | Admissions → **Bill** → **Post room charges**, then add Lab and Pharmacy lines | Subtotal, tax, grand total and balance update. Status is Unpaid. |
| 7. Discharge | Reception, then Admin | Admissions → **Discharge**. The final bill and balance are shown first. | With dues, discharge is blocked. Admin can use **Discharge with Admin override…**, which needs a reason that is saved on the record. Otherwise record the payment in Billing (status Paid, balance ₹0), then complete the discharge. |
| 8. Release bed | any | Admissions / Wards & beds / the patient's profile | Admission is Discharged, the bed is Available, and the profile shows the discharge (and any override reason) |

## Deployment

The app ships as one container that serves both the UI and the API under the same origin, so the frontend URL and the API URL are the same host (API under `/api/v1`). Any Docker host works. For example, with MongoDB Atlas and Render:

1. **Database:** create a free MongoDB Atlas cluster and a database user, allow network access from the host, and copy the `mongodb+srv://...` connection string.
2. **Service:** create a Docker-based web service from this GitHub repository (it uses the root `Dockerfile`). The container listens on port **8080**.
3. **Environment variables:** set these in the host's dashboard, never in the repo:
   - `Mongo__ConnectionString` (the Atlas string)
   - `Jwt__Key` (a new random value)
   - `Jwt__CookieSecure=true`
   - `Seed__Enabled=true`
   - the three `Seed__*Password` values
4. **Health check:** use path `/api/v1/health`.
5. **First boot:** after it seeds once, you can set `Seed__Enabled=false`. The demo accounts and data stay in the database.
6. **Smoke test:** run `scripts/smoke.ps1 -BaseUrl https://<your-host>` against the deployed URL.

The host must terminate HTTPS. The app reads `X-Forwarded-For` and `X-Forwarded-Proto` from the proxy.

## Security and quality checks

- Passwords are hashed with BCrypt. The JWT is only ever in an httpOnly, SameSite=Strict cookie, and is never stored in localStorage.
- Every API route requires sign-in, and role checks run on the server (403 for the wrong role). Doctors only see their own appointments and consultations, and can only open, admit or discharge their own patients.
- Inputs are validated on both client and server. Errors are RFC 7807 problem responses without stack traces.
- Logins are rate-limited per IP. Responses include `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and HSTS in Production.
- Integrity rules:
  - Bed allocation is atomic, and unique indexes prevent double-booking a slot or bed.
  - A patient can only have one active admission.
  - Overpayment and zero payments are rejected.
  - Discharge is blocked while dues are outstanding, except through the audited Admin override.
  - Money is stored as integer paise.
- `dotnet list package --vulnerable --include-transitive` and `npm audit` both report no known vulnerabilities, and a gitleaks scan of the full git history found no secrets.

## Known limitations

- The roles are Admin, Reception and Doctor only. Nurse, Billing and Lab from the brief's optional list are not implemented.
- Staff accounts come from the seed only. There is no user-management screen, password reset or account lockout (the login rate limit is the brute-force control).
- Logout clears the cookie, but a JWT stays valid until it expires (60 minutes by default), because there is no server-side revocation list.
- One hospital time zone (IST, `Hospital__UtcOffsetMinutes=330`) is used for slots and "today".
- There is no payment gateway, refunds, printable bill or discharge summary PDF, or editing of a discharge after it is completed.
- The login rate limit is in memory, per instance. The app trusts `X-Forwarded-For`, so it should run behind a reverse proxy that sets that header.
- MongoDB runs without multi-document transactions. Consistency relies on conditional atomic updates and unique indexes instead.
- Automated checks are the API smoke script and a manual Playwright run of the browser flow. There is no unit-test project.

## AI tools used

AI coding tools (Cursor with Claude models) were used to help write the code, tests and documentation. All of it was reviewed and run locally: the API smoke test, a browser run of the full workflow for each role, and the Docker build.
