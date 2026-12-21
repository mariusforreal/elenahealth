"""Deterministic demo data for seed_bulk.py (fictional names; same output on every run)."""
import datetime
import random

GIVEN = [
    ("Olivia", "female"), ("Liam", "male"), ("Amara", "female"), ("Noah", "male"), ("Sofia", "female"),
    ("Mateo", "male"), ("Aisha", "female"), ("Ethan", "male"), ("Mei", "female"), ("Lucas", "male"),
    ("Priya", "female"), ("Omar", "male"), ("Chloe", "female"), ("Kwame", "male"), ("Elena", "female"),
    ("Hiro", "male"), ("Fatima", "female"), ("Daniel", "male"), ("Zara", "female"), ("Samuel", "male"),
    ("Ingrid", "female"), ("Tariq", "male"), ("Lucia", "female"), ("Jonas", "male"), ("Nadia", "female"),
    ("Felix", "male"), ("Yara", "female"), ("Andre", "male"), ("Hana", "female"), ("Victor", "male"),
    ("Rosa", "female"), ("Ibrahim", "male"), ("Clara", "female"), ("Mateus", "male"), ("Leila", "female"),
    ("Oscar", "male"), ("Thandi", "female"), ("Marco", "male"), ("Nora", "female"), ("Jamal", "male"),
]
FAMILY = [
    "Adeyemi", "Bianchi", "Castillo", "Dubois", "Eriksen", "Fofana", "Gupta", "Haddad", "Ivanov", "Jensen",
    "Kowalski", "Lindqvist", "Mbeki", "Nakamura", "Okoye", "Petrov", "Quintero", "Rahman", "Silva", "Tanaka",
    "Umar", "Varga", "Weber", "Xu", "Yilmaz", "Zielinski", "Alvarez", "Brennan", "Chaudhry", "Delgado",
    "Esposito", "Fischer", "Gomez", "Hoang", "Ibarra", "Jovanovic", "Khalil", "Larsen", "Moreau", "Novak",
]
DRUGS = [
    ("Metformin", "500 mg twice daily"), ("Lisinopril", "10 mg once daily"), ("Atorvastatin", "20 mg at night"),
    ("Amlodipine", "5 mg once daily"), ("Salbutamol inhaler", "2 puffs as needed"), ("Omeprazole", "20 mg before breakfast"),
    ("Levothyroxine", "75 mcg every morning"), ("Sertraline", "50 mg once daily"), ("Warfarin", "5 mg evenings"),
    ("Paracetamol", "1 g every 6 hours"), ("Amoxicillin", "500 mg three times daily"), ("Furosemide", "40 mg every morning"),
]
DISCHARGES = [
    ("Admitted with chest pain; cardiac causes excluded. Observed for 24 hours.", "Follow up with your GP in 7 days. Return if the pain comes back."),
    ("Treated for a urinary tract infection with a full antibiotic course.", "Drink plenty of fluids and finish all tablets."),
    ("Minor day-case surgery completed without complications.", "Keep the wound dry for 48 hours. No heavy lifting for 2 weeks."),
    ("Managed for an asthma exacerbation. Peak flow back to baseline.", "Use the preventer inhaler daily and carry the reliever."),
    ("Observation after a fall; no fractures on imaging.", "Gentle walking only for a week. Seek help if dizziness returns."),
]

NEW_BEDS = (
    [("Ward C", "C-%d" % (300 + n)) for n in range(1, 11)]
    + [("Maternity", "MAT-%d" % n) for n in range(1, 9)]
    + [("Paediatrics", "PED-%d" % n) for n in range(1, 7)]
    + [("Surgery", "SUR-%d" % n) for n in range(1, 7)]
)

NEW_EQUIPMENT = [
    ("Ventilator V-03", "ICU", "available"), ("Ventilator V-04", "ICU", "in use"), ("Defibrillator D-02", "Ward A", "available"),
    ("Defibrillator D-03", "Surgery", "available"), ("Infusion pump IP-13", "Ward A", "in use"), ("Infusion pump IP-14", "Ward C", "available"),
    ("Infusion pump IP-15", "Ward C", "available"), ("Infusion pump IP-16", "Paediatrics", "maintenance"), ("Syringe driver SD-01", "ICU", "available"),
    ("ECG monitor E-08", "Ward A", "available"), ("ECG monitor E-09", "Maternity", "in use"), ("Patient monitor PM-01", "ICU", "in use"),
    ("Patient monitor PM-02", "ICU", "available"), ("Wheelchair WC-04", "Ward B", "available"), ("Wheelchair WC-05", "Ward C", "available"),
    ("Wheelchair WC-06", "Entrance", "available"), ("Stretcher ST-01", "Emergency", "available"), ("Stretcher ST-02", "Emergency", "in use"),
    ("Ultrasound US-01", "Maternity", "available"), ("Ultrasound US-02", "Radiology", "maintenance"), ("Portable X-ray PX-2", "Ward B", "available"),
    ("Anaesthesia machine AM-01", "Surgery", "in use"), ("Surgical light SL-01", "Surgery", "available"), ("Autoclave AC-01", "Sterilisation", "available"),
    ("Neonatal incubator NI-01", "Maternity", "available"), ("Neonatal incubator NI-02", "Maternity", "in use"), ("Oxygen concentrator OC-01", "Ward A", "available"),
    ("Hospital bed HB-77", "Storage", "retired"),
]


def patients(count=100, seed=2026):
    """`count` unique (family, given) pairs with birth dates, genders and phones, identical on every run."""
    rng = random.Random(seed)
    pairs = [(f, g) for f in FAMILY for g in GIVEN]
    rng.shuffle(pairs)
    out = []
    for i, (family, (given, gender)) in enumerate(pairs[:count]):
        born = datetime.date(1935, 1, 1) + datetime.timedelta(days=rng.randint(0, 85 * 365))
        out.append({"family": family, "given": given, "gender": gender,
                    "birth_date": born.isoformat(), "phone": "555-%04d" % (1000 + i)})
    return out


def email_for(p):
    return "pt.%s.%s@elenahealth.demo" % (p["given"].lower(), p["family"].lower())
