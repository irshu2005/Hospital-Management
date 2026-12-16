<#
  End-to-end smoke test against a running HIMS API (seeded demo data required).
  Covers the assignment's 8-step workflow plus the key negative cases.

  Usage:
    $env:Seed__AdminPassword="..."; $env:Seed__ReceptionPassword="..."; $env:Seed__DoctorPassword="..."
    ./scripts/smoke.ps1 -BaseUrl http://localhost:5080

  Safe to re-run: it creates its own patients, ward and bed each time.
  The login rate limit (default 5/min) must allow ~6 logins; raise RateLimit__LoginPerMinute locally if needed.
#>
param([string]$BaseUrl = "http://localhost:5080", [string]$EmailDomain = "hims.demo")

$ErrorActionPreference = 'Stop'
foreach ($v in 'Seed__AdminPassword', 'Seed__ReceptionPassword', 'Seed__DoctorPassword') {
  if (-not [Environment]::GetEnvironmentVariable($v)) { throw "Set $v to the demo password used when seeding." }
}
$b = "$BaseUrl/api/v1"
$results = [System.Collections.Generic.List[object]]::new()

function Call($session, $method, $path, $body) {
  $req = @{ Method = $method; Uri = "$b$path"; WebSession = $session; UseBasicParsing = $true; ContentType = 'application/json' }
  if ($null -ne $body) { $req.Body = ($body | ConvertTo-Json -Depth 6) }
  try {
    $r = Invoke-WebRequest @req
    $data = if ($r.Content) { $r.Content | ConvertFrom-Json } else { $null }
    return @{ s = [int]$r.StatusCode; d = $data }
  } catch {
    $resp = $_.Exception.Response
    if (-not $resp) { throw }
    # Windows PowerShell 5.1 leaves ErrorDetails empty for application/problem+json, so read the body directly.
    $text = $_.ErrorDetails.Message
    if (-not $text) { $text = (New-Object IO.StreamReader($resp.GetResponseStream())).ReadToEnd() }
    $data = if ($text) { $text | ConvertFrom-Json } else { $null }
    return @{ s = [int]$resp.StatusCode; d = $data }
  }
}
function Check($name, $cond) { $results.Add([pscustomobject]@{ Check = $name; Pass = [bool]$cond }) }
function NewSession { New-Object Microsoft.PowerShell.Commands.WebRequestSession }
function Login($user, $password) {
  $s = NewSession
  $r = Call $s POST /auth/login @{ email = "$user@$EmailDomain"; password = $password }
  if ($r.s -ne 200) { throw "Login failed for $user ($($r.s))" }
  return $s
}
# Windows PowerShell 5.1 emits a parsed JSON array as one pipeline object, and a single result has no .Count;
# callers wrap results in @() before counting.
function Find($items, [scriptblock]$where) { @(@($items) | Where-Object $where) }
function NewPatient($session, $name) {
  Call $session POST /patients @{ fullName = $name; dob = "1990-01-01"; gender = "Male"; phone = "9999912345"; address = "1 Demo Rd"
    emergencyContact = @{ name = "Kin"; phone = "9888812345" } }
}
function UtcNow([int]$hours = 0) { (Get-Date).ToUniversalTime().AddHours($hours).ToString("o") }

$tag = Get-Date -Format "HHmmss"
$anon = NewSession
Check "Unauthenticated request -> 401" ((Call $anon GET /patients $null).s -eq 401)
Check "Wrong password -> 401" ((Call (NewSession) POST /auth/login @{ email = "admin@$EmailDomain"; password = "wrong" }).s -eq 401)

$rec = Login reception $env:Seed__ReceptionPassword
$doc = Login doctor $env:Seed__DoctorPassword
$adm = Login admin $env:Seed__AdminPassword

# --- Admin setup: doctors, wards, beds ---
$newDoc = Call $adm POST /doctors @{ name = "Dr. Smoke $tag"; department = "General Medicine"; speciality = "Physician"; consultationFeePaise = 50000; active = $true
  availability = @(@{ dayOfWeek = "Monday"; startTime = "09:00"; endTime = "12:00"; slotMinutes = 15 }) }
Check "Admin creates doctor" ($newDoc.s -eq 201)
$upd = Call $adm PUT "/doctors/$($newDoc.d.id)" @{ name = "Dr. Smoke $tag"; department = "General Medicine"; speciality = "Physician"; consultationFeePaise = 60000; active = $false
  availability = @(@{ dayOfWeek = "Tuesday"; startTime = "10:00"; endTime = "11:00"; slotMinutes = 20 }) }
Check "Admin updates doctor" ($upd.s -eq 200 -and $upd.d.consultationFeePaise -eq 60000 -and -not $upd.d.active)
Check "Reception cannot create doctor -> 403" ((Call $rec POST /doctors @{ name = "X"; department = "X"; speciality = "X"; consultationFeePaise = 0; active = $true; availability = @() }).s -eq 403)
$ward = Call $adm POST /wards @{ name = "Smoke Ward $tag"; type = "General" }
Check "Admin creates ward" ($ward.s -eq 201)
$newBed = Call $adm POST /beds @{ wardId = $ward.d.id; bedNumber = "S-$tag"; type = "General"; dailyRatePaise = 150000 }
Check "Admin creates bed" ($newBed.s -eq 201 -and $newBed.d.status -eq "Available")
$maint = Call $adm PATCH "/beds/$($newBed.d.id)/status" @{ status = "Maintenance" }
Check "Admin changes bed status" ($maint.s -eq 200 -and $maint.d.status -eq "Maintenance")
Check "Doctor cannot change bed status -> 403" ((Call $doc PATCH "/beds/$($newBed.d.id)/status" @{ status = "Available" }).s -eq 403)
Call $adm PATCH "/beds/$($newBed.d.id)/status" @{ status = "Available" } | Out-Null

# --- 1. Register patient ---
$pr = NewPatient $rec "Smoke Patient $tag"
Check "1. Patient registered with UHID" ($pr.s -eq 201 -and $pr.d.uhid -like "UHID-*")
$patientId = $pr.d.id
$badPatient = Call $rec POST /patients @{ fullName = ""; dob = "1990-01-01"; gender = "Male"; phone = "abc"; address = "x"; emergencyContact = @{ name = "k"; phone = "1" } }
# PowerShell property access is case-insensitive, so compare key names with -ccontains to pin the camelCase contract.
$errorKeys = @($badPatient.d.errors.PSObject.Properties.Name)
Check "Invalid patient -> 400 with camelCase field errors" ($badPatient.s -eq 400 -and $errorKeys -ccontains 'fullName' -and $errorKeys -ccontains 'emergencyContact.phone')
Check "Doctor cannot register patient -> 403" ((NewPatient $doc "Nope").s -eq 403)

# --- 2. Book appointment with the doctor linked to doctor@ ---
$me = (Call $doc GET /auth/me $null).d
$slot = $null
for ($i = 0; $i -lt 14 -and -not $slot; $i++) {
  $date = (Get-Date).AddDays($i).ToString("yyyy-MM-dd")
  $slot = Find (Call $rec GET "/doctors/$($me.doctorId)/slots?date=$date" $null).d { $_.available } | Select-Object -First 1
}
$ap = Call $rec POST /appointments @{ patientId = $patientId; doctorId = $me.doctorId; startAt = $slot.startAt; reason = "Fever" }
Check "2. Appointment booked" ($ap.s -eq 201 -and $ap.d.status -eq "Booked")
Check "2. Appointment appears in filtered list" (@(Find (Call $rec GET "/appointments?search=Smoke%20Patient%20$tag" $null).d.items { $_.id -eq $ap.d.id }).Count -eq 1)
Check "Duplicate doctor slot -> 409" ((Call $rec POST /appointments @{ patientId = $patientId; doctorId = $me.doctorId; startAt = $slot.startAt; reason = "Dup" }).s -eq 409)

# --- 3. Consultation ---
$c = Call $doc PUT "/appointments/$($ap.d.id)/consultation" @{ symptoms = "Fever"; diagnosis = "Viral fever"; notes = "Rest"; advice = "Fluids"
  prescription = @(@{ medicine = "Paracetamol"; dose = "500 mg"; frequency = "1-0-1"; days = 3 }) }
Check "3. Consultation saved by doctor" ($c.s -eq 200)
Check "3. Appointment marked Completed" ((Call $rec GET "/appointments/$($ap.d.id)" $null).d.status -eq "Completed")

# --- 4/5. Admission and bed allocation ---
$bed = $newBed.d
$ad = Call $rec POST /admissions @{ patientId = $patientId; doctorId = $me.doctorId; bedId = $bed.id; admissionAt = (UtcNow -1); reason = "Observation" }
Check "4. Patient admitted" ($ad.s -eq 201)
Check "5. Bed marked Occupied" ((Find (Call $rec GET "/beds" $null).d { $_.id -eq $bed.id })[0].status -eq "Occupied")
$p2 = (NewPatient $rec "Smoke Second $tag").d
Check "5. Occupied bed cannot be allocated -> 409" ((Call $rec POST /admissions @{ patientId = $p2.id; doctorId = $me.doctorId; bedId = $bed.id; admissionAt = (UtcNow); reason = "x" }).s -eq 409)

# --- 6. Bill items and totals ---
$billId = (Call $rec GET "/admissions/$($ad.d.id)" $null).d.billId
Call $rec POST "/admissions/$($ad.d.id)/post-room-charges" $null | Out-Null
Call $rec POST "/bills/$billId/items" @{ category = "Lab"; description = "CBC"; qty = 1; unitPricePaise = 45000 } | Out-Null
$adj = Call $rec PUT "/bills/$billId/adjustments" @{ discountPaise = 5000; taxPercent = 5 }
$subtotal = $bed.dailyRatePaise + 45000
$tax = [math]::Round(($subtotal - 5000) * 0.05, [MidpointRounding]::AwayFromZero)
Check "6. Totals correct (room + lab - discount + 5% tax)" ($adj.d.subtotalPaise -eq $subtotal -and $adj.d.totalPaise -eq ($subtotal - 5000 + $tax) -and $adj.d.balancePaise -eq $adj.d.totalPaise)
Check "6. Room charge posting is idempotent" (@((Call $rec POST "/admissions/$($ad.d.id)/post-room-charges" $null).d.items).Count -eq 2)

# --- 7. Discharge with dues ---
$dis = @{ diagnosis = "Viral fever"; summary = "Recovered"; advice = "Rest"; followUp = "1 week"; override = $false }
Check "7. Discharge with dues blocked -> 422" ((Call $rec POST "/admissions/$($ad.d.id)/discharge" $dis).s -eq 422)
$ov = $dis.Clone(); $ov.override = $true; $ov.overrideReason = "Financial hardship approved by admin"
Check "7. Non-admin override -> 403" ((Call $rec POST "/admissions/$($ad.d.id)/discharge" $ov).s -eq 403)
$noReason = $dis.Clone(); $noReason.override = $true
Check "7. Admin override without reason -> 400" ((Call $adm POST "/admissions/$($ad.d.id)/discharge" $noReason).s -eq 400)
$bal = (Call $rec GET "/bills/$billId" $null).d.balancePaise
Check "Overpayment rejected -> 422" ((Call $rec POST "/bills/$billId/payments" @{ amountPaise = $bal + 1; mode = "Cash" }).s -eq 422)
Check "Zero payment rejected -> 400" ((Call $rec POST "/bills/$billId/payments" @{ amountPaise = 0; mode = "Cash" }).s -eq 400)
$pay = Call $rec POST "/bills/$billId/payments" @{ amountPaise = $bal; mode = "UPI"; reference = "TXN-$tag" }
Check "7. Bill settled -> Paid, balance 0" ($pay.d.paymentStatus -eq "Paid" -and $pay.d.balancePaise -eq 0)

# --- 8. Complete discharge ---
Check "8. Discharge completes" ((Call $rec POST "/admissions/$($ad.d.id)/discharge" $dis).s -eq 200)
Check "Second discharge -> 409" ((Call $rec POST "/admissions/$($ad.d.id)/discharge" $dis).s -eq 409)
Check "8. Admission status Discharged" ((Call $rec GET "/admissions/$($ad.d.id)" $null).d.status -eq "Discharged")
Check "8. Bed returned to Available" ((Find (Call $rec GET "/beds" $null).d { $_.id -eq $bed.id })[0].status -eq "Available")

# --- Admin override path: discharge with dues, reason stored on the discharge record ---
$ad2 = Call $rec POST /admissions @{ patientId = $p2.id; doctorId = $me.doctorId; bedId = $bed.id; admissionAt = (UtcNow -1); reason = "Observation" }
$bill2 = (Call $rec GET "/admissions/$($ad2.d.id)" $null).d.billId
Call $rec POST "/bills/$bill2/items" @{ category = "Procedure"; description = "Dressing"; qty = 1; unitPricePaise = 20000 } | Out-Null
$od = Call $adm POST "/admissions/$($ad2.d.id)/discharge" $ov
Check "Admin override with reason discharges despite dues" ($od.s -eq 200 -and $od.d.overrideUsed -and $od.d.finalBalancePaise -gt 0)
$history = (Call $rec GET "/patients/$($p2.id)/history" $null).d
Check "Override reason visible on discharge record" (@(Find $history.discharges { $_.overrideReason -eq $ov.overrideReason }).Count -eq 1)
Check "Doctor cannot open bills -> 403" ((Call $doc GET "/bills" $null).s -eq 403)

$results | Format-Table -AutoSize | Out-String -Width 200
$passed = @($results | Where-Object Pass).Count
"PASSED $passed / $($results.Count)"
if ($passed -ne $results.Count) { exit 1 }
