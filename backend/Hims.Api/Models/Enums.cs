namespace Hims.Api.Models;

public enum Role { Admin, Reception, Doctor }

public enum Gender { Male, Female, Other }

public enum AppointmentStatus { Booked, Confirmed, CheckedIn, Completed, Cancelled }

public enum BedStatus { Available, Occupied, Cleaning, Maintenance }

public enum AdmissionStatus { Admitted, Discharged }

public enum PaymentStatus { Unpaid, PartiallyPaid, Paid }

public enum PaymentMode { Cash, Card, UPI }

public enum BillItemCategory { Consultation, Room, Procedure, Lab, Pharmacy, Other }
