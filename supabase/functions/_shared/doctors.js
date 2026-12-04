export const doctors = [
  {
    id: "naresh-trehan",
    name: "Dr. Naresh Trehan",
    specialty: "Cardiac surgeon",
    qualification:
      "MBBS; Diplomate, American Board of Surgery; Diplomate, American Board of Thoracic Surgery",
    location: "Gurugram, India",
    hospital: "Medanta - The Medicity",
    consultationFee: null,
    profileUrl:
      "https://www.medanta.org/hospitals-near-me/gurugram-hospital/speciality/cardiology/doctor/dr-naresh-trehan",
    initials: "NT",
    color: "lavender",
  },
  {
    id: "adarsh-chaudhary",
    name: "Dr. Adarsh Chaudhary",
    specialty: "Gastroenterologist",
    qualification: "MBBS; MS (General Surgery); FRCS",
    location: "Gurugram, India",
    hospital: "Medanta - The Medicity",
    consultationFee: null,
    profileUrl:
      "https://www.medanta.org/hospitals-near-me/gurugram-hospital/speciality/gastroenterology/doctor/dr-adarsh-chaudhary",
    initials: "AC",
    color: "mint",
  },
  {
    id: "subramanian-kannan",
    name: "Dr. Subramanian Kannan",
    specialty: "Endocrinologist",
    qualification: "MBBS; MD (General Medicine); ABTM (AB Transplant Medicine)",
    location: "Bengaluru, India",
    hospital: "Mazumdar Shaw Medical Centre, Narayana Health",
    consultationFee: null,
    profileUrl: "https://www.narayanahealth.org/ocaapp/doctors/bangalore",
    initials: "SK",
    color: "peach",
  },
  {
    id: "murali-mohan-b-v",
    name: "Dr. Murali Mohan B V",
    specialty: "Pulmonologist",
    qualification: "MBBS; MD (General Medicine); MRCP (Respiratory Medicine)",
    location: "Bengaluru, India",
    hospital: "Mazumdar Shaw Medical Centre, Narayana Health",
    consultationFee: null,
    profileUrl: "https://www.narayanahealth.org/ocaapp/doctors/bangalore",
    initials: "MM",
    color: "sky",
  },
];

export const doctorsById = new Map(doctors.map((doctor) => [doctor.id, doctor]));
