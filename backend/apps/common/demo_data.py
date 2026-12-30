"""The demo's people, places and words: everything `seed` draws from. No code, only tables."""

from typing import NamedTuple


class Person(NamedTuple):
    """A demo account to create: their name, their campus (None for none) and their post."""

    first: str
    last: str
    campus_code: str | None
    role: str
    trade_codes: tuple = ()


class Feedback(NamedTuple):
    """Something said about Resolver itself, as the demo sends it."""

    first: str
    last: str
    category: str
    message: str
    page: str
    device: str
    status: str
    reply: str = ""


# Split by when it is written: a live job reports progress, a finished one closes out.
PROGRESS_NOTES = [
    "On site. Isolated the fault, working through it now.",
    "Started — need to get behind the panel to reach it.",
    "Assessed. Straightforward once the area is clear.",
    "Attended. Bringing the right fitting back this afternoon.",
]

COMPLETION_NOTES = [
    "Fault traced and repaired. Tested and working.",
    "Parts replaced, area cleaned up.",
    "Repaired on site — no further action needed.",
    "Replaced the unit. Left the old one at the store.",
]

# What the HOS writes on a job still being worked.
SUPERVISOR_NOTES = [
    "Any movement on this one? The occupant has chased twice.",
    "Please close this out today if the part has landed.",
    "Checking in — flag it to me if you are blocked.",
]

# The HOS's note to the technician when handing a job over. Only the
# technician hears it; the requester's trail leaves it out.
HANDOVER_NOTES = [
    "Occupant is in from 8am; call before you go up.",
    "Second report this month. Find the cause, not just the symptom.",
    "Keys are with the hostel warden.",
    "Take the stepladder; it is above the false ceiling.",
    "Use the stock in store B before raising an order.",
]

# The catalogue problems demo jobs are raised on, by code, each with what a
# requester writes in the description: their words, not the catalogue's.
DESCRIPTIONS = {
    "CARP-01-03": ("Key turns but the lock will not open; had to go through the window.",
                   "Key sticks in the lock and will not turn."),
    "CARP-01-04": ("Lock turns but the latch does not catch. Room cannot be secured.",
                   "Key goes round but the door stays open."),
    "CARP-02-02": ("The door drags on the floor and will not close without a shove.",
                   "Door swells in the rain and has to be forced shut."),
    "CARP-02-05": ("Top hinge has pulled out of the frame.",
                   "Frame has split by the hinge side; the door hangs loose."),
    "CARP-03-01": ("Window will not shut fully and rain comes in.",
                   "Window frame warped; cannot close it at night."),
    "CARP-11-02": ("Desk drawer runner snapped; the drawer falls out.",
                   "Top drawer jams half open."),
    "CARP-12-01": ("Two chairs in the room have broken legs.",
                   "Chair back came off when I leaned on it."),
    "CARP-14-02": ("Ceiling board sagging after the last rains, near the light.",
                   "A board fell in the corridor; the gap shows the roof."),
    "MAS-01-02": ("Several tiles lifted by the entrance; people are tripping.",
                  "Floor tiles by the sink are loose and rocking."),
    "MAS-02-01": ("Crack running from the window to the floor, getting wider.",
                  "Wall behind the sink is cracked and damp."),
    "MAS-02-03": ("Plaster flaking off the wall behind the door.",
                  "Patch of plaster fell off after the socket was moved."),
    "MAS-03-01": ("Roof leaks over the corner desk whenever it rains.",
                  "Water drips through the roof onto the bed."),
    "MAS-04-01": ("Paving slabs sunk on the walkway to the hostel; water pools there.",
                  "Kerb broken at the car park entrance."),
    "MAS-04-02": ("Drain cover missing on the path, deep gap.",
                  "Channel blocked with silt; water floods the walkway when it rains."),
    "PAINT-01-01": ("Exterior paint blistering under the gutter.",
                    "Paint flaking off the corridor wall."),
    "PAINT-01-02": ("Room walls are marked and peeling; due a repaint.",
                    "Outside wall facing the road is faded and streaked."),
    "PAINT-01-03": ("Writing on the wall by the stairs.",
                    "Scuffs along the corridor from furniture moving."),
    "PAINT-02-02": ("Water stain on the ceiling from the old leak.",
                    "Repaint needed after the leak repair, stains still showing."),
    "PAINT-03-01": ("Reception counter varnish worn through.",
                    "Wooden doors on the block need varnish before the rains."),
    "PLUMB-01-02": ("Pipe under the sink leaking into the cupboard.",
                    "Water pooling under the basin."),
    "PLUMB-01-06": ("Tap in the washroom will not stop dripping.",
                    "Basin tap drips all night."),
    "PLUMB-02-02": ("Sink drains very slowly and smells.",
                    "Kitchen sink blocked with grease; water standing."),
    "PLUMB-04-02": ("Toilet blocked and overflowing; washroom closed.",
                    "Toilet will not clear after flushing."),
    "PLUMB-04-04": ("Cistern keeps running after flushing.",
                    "Toilet keeps filling day and night."),
    "PLUMB-11-01": ("No hot water in the shower block since morning.",
                    "Hot water gone in all the rooms on this floor."),
    "PLUMB-14-01": ("No water in the block since last night.",
                    "Taps on the first floor dry; ground floor is fine."),
    "PLUMB-15-06": ("Manhole behind the block overflowing onto the path.",
                    "Sewage coming up from the manhole by the car park."),
    "PLUMB-17-01": ("Water spraying from the wall in the washroom.",
                    "Washroom wall is wet and water runs down it."),
    "ELEC-05-02": ("Tube light flickering all day in the office.",
                   "Tube light buzzes and flickers on and off."),
    "ELEC-06-01": ("Corridor lights out on the second floor.",
                   "Corridor dark at night; both bulbs gone."),
    "ELEC-09-03": ("Security lights by the gate stay on all day.",
                   "Floodlight by the field does not come on at night."),
    "ELEC-10-03": ("Light switch is loose and hot to touch.",
                   "Switch cover cracked; the switch hangs out of the wall."),
    "ELEC-11-04": ("Socket by the desk sparks when a plug goes in.",
                   "Socket burnt black and sparks."),
    "ELEC-13-01": ("No power in the room; the rest of the floor has power.",
                   "Sockets dead since the storm."),
    "ELEC-14-03": ("Heater trips the power when switched on.",
                   "Boiler sparks at the switch when turned on."),
    "ELEC-16-01": ("Water dispenser in the staff room not powering.",
                   "Dispenser light off; no cold water."),
}

# A rating's comment matches its stars. Most people leave none.
RATING_COMMENTS = {
    5: ["Quick turnaround, thank you.", "Fixed properly, and the area was left clean."],
    4: ["Well handled.", "Good job, took a day longer than hoped."],
    3: ["Fixed, but I had to follow up twice.", "Works now. Took a while."],
    2: ["Same fault came back within a week.", "Nobody told me when they were coming."],
}

# What people say about Resolver itself, from the sidebar's Send feedback; `reply` is the admin's answer.
SYSTEM_FEEDBACK = [
    Feedback(
        "Caroline", "Wafula", "praise",
        "Raising a fault from my phone took a minute. Much easier than calling.",
        page="/user", device="phone", status="closed",
    ),
    Feedback(
        "Esther", "Wairimu", "idea",
        "Let me attach a photo when I resolve a job, to show it is done.",
        page="/tech", device="phone", status="new",
    ),
    Feedback(
        "Peter", "Kimani", "problem",
        "The escalated list does not say how long a job has been with me.",
        page="/hos/tickets", device="computer", status="new",
    ),
    Feedback(
        "Dennis", "Kimutai", "question",
        "Could the location list include the new lecture block?",
        page="/user", device="computer", status="answered", reply="It is in the list now, under Buildings.",
    ),
    Feedback(
        "Grace", "Achieng", "idea",
        "A weekly summary email of what is still open would help.",
        page="/hos", device="computer", status="new",
    ),
    Feedback(
        "Wanjiku", "Kamau", "praise",
        "The campus comparison answers most of what the board asks me.",
        page="/director/reports", device="computer", status="closed",
    ),
    Feedback(
        "Anthony", "Gitau", "problem",
        "When holding a job I could not say the occupant needs to clear the room first.",
        page="/tech", device="phone", status="new",
    ),
]

# Messages older than this have been seen by their recipients.
READ_AFTER_DAYS = 1

PENDING_NOTES = {
    "material_not_in_store": "Replacement parts not in the store.",
    "awaiting_material_requested": "LPO raised — supplier has not delivered.",
    "requester_unavailable": "Occupant to confirm a time we can work.",
    "location_inaccessible": "Room in use — rescheduled with the occupant.",
    "additional_labour_required": "Needs a second pair of hands to lift out.",
    "technical_assistance_required": "Beyond the section — specialist booked.",
}
# How often each reason holds a live job, in the order above: parts far more than anything else.
HOLD_WEIGHTS = [30, 24, 16, 14, 9, 7]
# The reasons settled jobs were once held for, in turn.
PAST_HOLDS = (
    ["material_not_in_store"] * 6 + ["awaiting_material_requested"] * 5 + ["requester_unavailable"] * 3
    + ["location_inaccessible"] * 3 + ["additional_labour_required"] * 2 + ["technical_assistance_required"]
)

CAMPUSES = [
    ("Nairobi", "NRB", "Lower Kabete"),
    ("Mombasa", "MSA", "Mombasa"),
    ("Matuga", "MTG", "Kwale"),
    ("Embu", "EMB", "Embu"),
    ("Baringo", "BAR", "Kabarnet"),
]

# Global: all five run at every campus.
TRADES = [
    ("Carpentry", "CARP"),
    ("Masonry", "MAS"),
    ("Painting", "PAINT"),
    ("Plumbing", "PLUMB"),
    ("Electrical", "ELEC"),
]

# campus_code → [(name, facility_type_code)]
FACILITIES = {
    "NRB": [
        ("Staff Quarters A", "residential"),
        ("Staff Quarters B", "residential"),
        ("Standby Generator", "equipment"),
        ("Borehole Pump", "equipment"),
        ("Habel Nyamu Library", "office_block"),
        ("Administration Block", "office_block"),
        ("Convention Center", "office_block"),
        ("eLITI", "office_block"),
        ("Conference Center", "building"),
        ("Maasai Mara", "building"),
        ("Gate House", "building"),
        ("Margaret Kobia", "hostel"),
        ("Gateere", "hostel"),
        ("Wamalwa", "hostel"),
        ("Sawe", "hostel"),
        ("Mekatilili", "hostel"),
        ("Kamoche", "building"),
        ("Maandalizi", "building"),
        ("Gas Point", "grounds"),
        ("Sacho", "office_block"),
        ("Field", "grounds"),
        ("Mt. Kenya", "office_block"),
    ],
    "MSA": [
        ("Car Park", "grounds"),
        ("Staff Quarters", "residential"),
        ("Standby Generator", "equipment"),
        ("Water Pump", "equipment"),
        ("Administration Block", "office_block"),
        ("Galana", "hostel"),
        ("Ultra Modern", "building"),
    ],
    "MTG": [
        ("Car Park", "grounds"),
        ("Staff Quarters", "residential"),
        ("Standby Generator", "equipment"),
        ("Kitchen Boiler", "equipment"),
        ("Mwalughanje", "hostel"),
        ("Administration Block", "office_block"),
        ("Dining Hall", "building"),
        ("Kitchen", "building"),
        ("Customer Care", "office_block"),
    ],
    "EMB": [
        ("Car Park", "grounds"),
        ("Staff Quarters", "residential"),
        ("Standby Generator", "equipment"),
        ("Borehole Pump", "equipment"),
        ("Jumuiya", "hostel"),
        ("Kiambere", "hostel"),
        ("Administration Block", "office_block"),
        ("Procurement", "building"),
        ("Gate House", "building"),
        ("Kitchen", "building"),
    ],
    "BAR": [
        ("Car Park", "grounds"),
        ("Staff Quarters", "residential"),
        ("Standby Generator", "equipment"),
        ("Gate House", "building"),
        ("Administration Block", "office_block"),
        ("Library", "office_block"),
        ("Kipsunya", "building"),
        ("Koilagen", "building"),
    ],
}

# Each campus's head of department and head of section.
SUPERVISORS = [
    Person("Aisha", "Wanjiru", "NRB", "hod"), Person("Peter", "Kimani", "NRB", "hos"),
    Person("Salim", "Bakari", "MSA", "hod"), Person("Grace", "Achieng", "MSA", "hos"),
    Person("Fatuma", "Mwangome", "MTG", "hod"), Person("Daniel", "Otieno", "MTG", "hos"),
    Person("Njeri", "Muriuki", "EMB", "hod"), Person("Samuel", "Njagi", "EMB", "hos"),
    Person("Cherop", "Kiptoo", "BAR", "hod"), Person("Mercy", "Jepkosgei", "BAR", "hos"),
]

# Buildings with the same fault over and over, as real estates have: campus, problem code, facility.
CHRONIC_FAULTS = [
    ("NRB", "PLUMB-04-02", "Margaret Kobia"),
    ("MTG", "PLUMB-02-02", "Kitchen"),
    ("EMB", "ELEC-06-01", "Kiambere"),
    ("NRB", "CARP-01-03", "Wamalwa"),
    ("MSA", "MAS-02-01", "Ultra Modern"),
]

# How many demo tickets, repeat faults included, unless `--tickets` says otherwise.
DEMO_TICKET_COUNT = 60
# The repeat faults come first and number at most this, so a demo is never smaller.
MIN_DEMO_TICKETS = 20
# How many jobs a demo job card carries, drawn from this list: mostly one.
CARD_SIZES = (1, 1, 1, 1, 2, 2, 3, 4, 5)
DEMO_WINDOW_DAYS = 90
# Past this age every demo ticket is finished (`STATUS_BY_AGE`).
SETTLED_AFTER_DAYS = 14

# campus_code -> trade codes staffed there. Deliberately uneven: a masonry
# ticket at Baringo routes correctly and has nobody to assign it to.
TRADE_STAFFING = {
    "NRB": ["CARP", "MAS", "PAINT", "PLUMB", "ELEC"],
    "MSA": ["MAS", "PLUMB", "ELEC"],
    "MTG": ["CARP", "PLUMB", "ELEC"],
    "EMB": ["MAS", "PLUMB", "ELEC"],
    "BAR": ["PLUMB", "ELEC"],
}

TECHNICIAN_NAMES = [
    ("John", "Mutiso"), ("Alice", "Nafula"), ("Brian", "Ochieng"),
    ("Esther", "Wairimu"), ("Kevin", "Barasa"), ("Lydia", "Chebet"),
    ("Moses", "Kariuki"), ("Nancy", "Atieno"), ("Oscar", "Mwendwa"),
    ("Purity", "Nyambura"), ("Robert", "Kiplagat"), ("Sarah", "Adhiambo"),
    ("Tom", "Wekesa"), ("Violet", "Chelimo"), ("Wilson", "Maina"),
    ("Zipporah", "Kilonzo"), ("Amos", "Rotich"), ("Beatrice", "Wangui"),
]

# Technicians working more than one trade, so the work-mix report is not every
# technician at 100% of one craft: (campus_code, first, last, trade codes).
MULTI_TRADE_TECHNICIANS = [
    ("NRB", "Anthony", "Gitau", ("CARP", "PAINT")),
    ("MSA", "Miriam", "Odongo", ("PLUMB", "ELEC")),
    ("EMB", "Daniel", "Kiptoo", ("MAS", "PLUMB", "PAINT")),
]

REQUESTER_NAMES = [
    ("Caroline", "Wafula"), ("Dennis", "Kimutai"), ("Eunice", "Mbithe"),
    ("Felix", "Onyango"), ("Gladys", "Chepkemoi"), ("Henry", "Mwaura"),
    ("Irene", "Nduta"), ("James", "Kiprop"), ("Kelvin", "Simiyu"),
    ("Loise", "Wanjala"),
]

# A demo ticket's status follows from how long ago it was raised: new work is
# live, a week-old job is mostly finished, and nothing past SETTLED_AFTER_DAYS
# is still open or waiting on a rating. (up to this many days old, weights)
STATUS_BY_AGE = [
    (1, {"open": 30, "assigned": 22, "in_progress": 38, "pending": 4, "resolved": 6}),
    (2, {"open": 8, "assigned": 10, "in_progress": 36, "pending": 10, "resolved": 26, "closed": 10}),
    (7, {"open": 1, "assigned": 1, "in_progress": 3, "pending": 6, "resolved": 24, "closed": 65}),
    (SETTLED_AFTER_DAYS, {"in_progress": 1, "pending": 3, "resolved": 8, "closed": 88}),
    (None, {"closed": 1}),
]

# One generator per facility type in FACILITY_TYPES: the room, floor or spot a
# requester would type.
LOCATION_DETAILS = {
    "office_block": lambda r: f"Floor {r.randint(0, 3)}, Room {r.randint(1, 4)}{r.randint(10, 40)}",
    "hostel": lambda r: f"Room {r.choice('ABC')}-{r.randint(101, 320)}",
    "building": lambda r: r.choice(["Main hall", "Servery", "Ground floor", "Rear wing", "Entrance"]),
    "residential": lambda r: f"Unit Q{r.randint(1, 24)}",
    "grounds": lambda r: r.choice(["By the gate", "Rear fence", "Near the mast"]),
    "equipment": lambda r: r.choice(["Plant room", "Generator house", "Pump house"]),
}
