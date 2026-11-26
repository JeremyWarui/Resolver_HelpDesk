import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface UIState {
  sidebarOpen: boolean;
  /** Who has dismissed the desk roles' "made for a computer" line on a phone.
   *  Kept per account, since a phone can be shared. */
  phoneNoticeDismissedBy: number[];

  toggleSidebar: () => void;
  dismissPhoneNotice: (userId: number) => void;
}

export const useUIStore = create<UIState>()(
  persist(
    (set) => ({
      sidebarOpen: true,
      phoneNoticeDismissedBy: [],

      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
      dismissPhoneNotice: (userId) =>
        set((s) => ({ phoneNoticeDismissedBy: [...new Set([...s.phoneNoticeDismissedBy, userId])] })),
    }),
    { name: 'ui-store' },
  ),
);
