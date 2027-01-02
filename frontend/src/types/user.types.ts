export type UserRole =
  | 'user'
  | 'technician'
  | 'hos'
  | 'hod'
  | 'manager'
  | 'admin';

/** An account as the admin's register lists it. `home_campus_*` is where the
 *  person is based and routes the tickets they raise. */
export interface User {
  id: number;
  full_name: string;
  email: string;
  role: UserRole;
  home_campus_id: number | null;
  home_campus_name: string | null;
  /** A deactivated account cannot sign in. */
  is_active: boolean;
  /** What keeps the account from working. */
  problems: AccountProblem[];
  /** When they last signed in. */
  last_login: string | null;
  /** A technician's trades, by id and by name; empty for anyone else. */
  trade_ids: number[];
  trade_names: string[];
}

/** The signed-in account: its register row, the first name the dashboard greets, and its phone (E.164, empty when none). */
export interface SessionUser extends User {
  first_name: string;
  phone: string;
}

/** Something wrong with an account that can still sign in, from `PROBLEMS` in `accounts/serializers.py`. */
interface AccountProblem {
  code: 'no_home_campus' | 'technician_without_trade';
  label: string;
  effect: string;
}

/** The server makes the username and name from the email, and emails the link that sets a password. */
export interface CreateUserPayload {
  email: string;
  campus_id: number;
}

/** Editing the email re-derives username, first and last name with it; neither
 *  can be set on its own, which is why they are absent here. */
export interface UpdateUserPayload {
  email?: string;
  campus_id?: number | null;
}

/** Who lost a supervisor post the role assignment filled. One person holds a
 *  post, so filling it demotes the incumbent to requester; the dialog warns the admin. */
export interface DisplacedHolder {
  id: number;
  full_name: string;
  email: string;
  detail: string;
}

/**
 * Gives a user a role, replacing the one they had. A technician, HOS or HOD needs a campus;
 * a technician also needs at least one trade, or they see no tickets.
 */
export interface CreateRoleAssignmentPayload {
  role: UserRole;
  campus_id?: number | null;
  trade_ids?: number[];
}

/** A technician, with the trades and campuses they cover that the viewer can see. */
export interface Technician extends User {
  role: 'technician';
  /** Every campus they hold a (campus, trade) pair at. */
  campus_ids: number[];
  /** The live jobs they hold that the caller's ticket table lists. */
  active: number;
  /** The campus their post covers. */
  primary_campus_name: string | null;
  /** E.164; empty when they gave none. */
  phone: string;
}
