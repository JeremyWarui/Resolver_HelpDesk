// The reference entities: where work happens and what kind of work it is.
//
// Campus, Facility, Trade and ServiceItem are the structure tickets are routed
// through, and they are read together — a ticket names a campus, a facility and
// a service item, and the service item names the trade. They are served by
// `lib/api/organizations.ts` and `lib/api/catalogue.ts`.

import type { FacilityTypeValue } from '@/constants/catalogue';

export type { FacilityTypeValue };

/** A campus. The org tree is one level deep: five campuses, one Maintenance
 *  section each, so a campus is the whole of "where". */
export interface Campus {
  id: number;
  name: string;
  code: string;
  location: string;
}

/** A campus and who staffs it. Mirrors CampusRosterSerializer. */
export interface CampusRosterRow extends Campus {
  /** The head of section's user id, or null when the post is vacant. */
  hos: number | null;
  hos_name: string | null;
  technician_count: number;
}

/** A registered place. Mirrors FacilitySerializer.Meta.fields. */
export interface Facility {
  id: number;
  name: string;
  campus: number;
  campus_name: string;
  /** FK id — the writable half. */
  facility_type: number;
  /** The type's stable key, which picks the location form. The codes are
   *  enumerated once, in `constants/catalogue.ts`. */
  facility_type_code: FacilityTypeValue;
  facility_type_name: string;
  /** A word on where or what it is, "Block C" or "120 rooms"; empty when nobody wrote one. */
  detail: string;
  /** When the signed-in person last raised a job here, which lists it first. */
  last_used_at: string | null;
}

/** A trade — Carpentry, Plumbing, and so on. Both the catalogue's top level
 *  and the technician scoping boundary, so its `code` is the one the seed, the
 *  roster and the request sheet's icons share. */
export interface Trade {
  id: number;
  name: string;
  code: string;
  is_active: boolean;
  items?: ServiceItem[];
}

/** One fault a requester can report, as the admin's catalogue reads it. A new
 *  job on it opens at `default_priority` (the lowest when null), and the HOS
 *  sets each job's own when assigning it. */
export interface ServiceItem {
  id: number;
  trade: number;
  name: string;
  is_active: boolean;
  /** Shown to a requester picking it. */
  hint: string;
  default_priority: number | null;
  jobs_this_year: number;
  jobs_total: number;
  /** The item it is a problem of ("Hand wash basin"); null for an issue from before the catalogue. */
  item: string | null;
  /** On `/catalog/`: the facility type codes it is offered at; null, offered everywhere. */
  shown_in?: string[] | null;
  /** A job on it is marked Urgent and its section head told at once. */
  urgent: boolean;
  /** An "Other" problem: the requester must describe it. */
  asks_description: boolean;
}
