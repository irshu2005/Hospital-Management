export type Role = 'Admin' | 'Reception' | 'Doctor'

/** Mirrors the backend role lists. The UI only hides what a role cannot do; the API enforces it. */
export const ALL_ROLES: Role[] = ['Admin', 'Reception', 'Doctor']
export const FRONT_DESK: Role[] = ['Admin', 'Reception']

export type Paged<T> = { items: T[]; total: number; page: number; pageSize: number }

export type Me = { id: string; name: string; email: string; role: Role; doctorId: string | null }

export type Gender = 'Male' | 'Female' | 'Other'
export type Patient = {
  id: string; uhid: string; fullName: string; dob: string; age: number; gender: Gender; phone: string; address: string
  emergencyContact: { name: string; phone: string }; createdAt: string; isAdmitted: boolean
}

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
export type DayOfWeek = (typeof DAYS)[number]
export type Availability = { dayOfWeek: DayOfWeek; startTime: string; endTime: string; slotMinutes: number }
export type Doctor = {
  id: string; name: string; department: string; speciality: string; consultationFeePaise: number; active: boolean
  availability: Availability[]
}
export type Slot = { startAt: string; label: string; available: boolean }

export type AppointmentStatus = 'Booked' | 'Confirmed' | 'CheckedIn' | 'Completed' | 'Cancelled'
export const APPOINTMENT_STATUSES: AppointmentStatus[] = ['Booked', 'Confirmed', 'CheckedIn', 'Completed', 'Cancelled']
export type Appointment = {
  id: string; patientId: string; patientName: string; uhid: string; doctorId: string; doctorName: string; department: string
  startAt: string; status: AppointmentStatus; reason: string; hasConsultation: boolean
}
export type PrescriptionItem = { medicine: string; dose: string; frequency: string; days: number }
export type Consultation = {
  id: string; appointmentId: string; patientId: string; doctorId: string; doctorName: string; symptoms: string; diagnosis: string
  notes: string; advice: string; prescription: PrescriptionItem[]; createdAt: string; updatedAt: string
}

export type BedStatus = 'Available' | 'Occupied' | 'Cleaning' | 'Maintenance'
export type Ward = { id: string; name: string; type: string; totalBeds: number; availableBeds: number }
export type Bed = {
  id: string; wardId: string; wardName: string; bedNumber: string; type: string; dailyRatePaise: number; status: BedStatus
  patientName: string | null; admissionId: string | null
}

export type Admission = {
  id: string; patientId: string; patientName: string; uhid: string; doctorId: string; doctorName: string; department: string
  bedId: string; bedLabel: string; admissionAt: string; reason: string; status: 'Admitted' | 'Discharged'; dischargedAt: string | null
  billId: string | null
}

export type PaymentStatus = 'Unpaid' | 'PartiallyPaid' | 'Paid'
export const BILL_CATEGORIES = ['Consultation', 'Room', 'Procedure', 'Lab', 'Pharmacy', 'Other'] as const
export type BillItem = {
  itemId: string; category: string; description: string; qty: number; unitPricePaise: number; amountPaise: number; systemPosted: boolean
}
export type Bill = {
  id: string; patientId: string; patientName: string; uhid: string; admissionId: string | null; appointmentId: string | null
  items: BillItem[]; subtotalPaise: number; discountPaise: number; taxPercent: number; taxPaise: number; totalPaise: number
  paidPaise: number; balancePaise: number; paymentStatus: PaymentStatus; createdAt: string
}
export type Payment = { id: string; billId: string; amountPaise: number; mode: string; reference: string; paidAt: string; receivedByName: string }

export type Discharge = {
  id: string; admissionId: string; dischargeAt: string; diagnosis: string; summary: string; advice: string; followUp: string
  finalBalancePaise: number; overrideUsed: boolean; overrideReason: string | null
}
export type DischargePreview = { admission: Admission; bill: Bill; canDischarge: boolean; stayDays: number }

export type PatientHistory = {
  patient: Patient; appointments: Appointment[]; consultations: Consultation[]; admissions: Admission[]; bills: Bill[]; discharges: Discharge[]
}

export type DashboardSummary = {
  totalPatients: number; todaysAppointments: number; occupiedBeds: number; availableBeds: number; activeAdmissions: number
  pendingDuesPaise: number; billsWithDues: number; upcomingAppointments: Appointment[]; topDues: Bill[]
}