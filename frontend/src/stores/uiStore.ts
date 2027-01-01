import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** How many tickets a table can show on a page; the first is where everyone starts. */
export const PAGE_SIZES = [10, 15, 25, 50, 100] as const;

export type SidebarLook = 'brown' | 'white';

interface UIState {
  sidebarOpen: boolean;
  sidebarLook: SidebarLook;
  /** Tickets on a page of a ticket table. */
  pageSize: number;
  /** Who has dismissed the desk roles' "made for a computer" line on a phone.
   *  Kept per account, since a phone can be shared. */
  phoneNoticeDismissedBy: number[];

  toggleSidebar: () => void;
  toggleSidebarLook: () => void;
  setPageSize: (size: number) => void;
  dismissPhoneNotice: (userId: number) => void;
}

export const useUIStore = create<UIState>()(
  persist(
    (set) => ({
      sidebarOpen: true,
      sidebarLook: 'brown',
      pageSize: 15,
      phoneNoticeDismissedBy: [],

      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
      toggleSidebarLook: () => set((s) => ({ sidebarLook: s.sidebarLook === 'white' ? 'brown' : 'white' })),
      setPageSize: (pageSize) => set({ pageSize }),
      dismissPhoneNotice: (userId) =>
        set((s) => ({ phoneNoticeDismissedBy: [...new Set([...s.phoneNoticeDismissedBy, userId])] })),
    }),
    { name: 'ui-store' },
  ),
);
