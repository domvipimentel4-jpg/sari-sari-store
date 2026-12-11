import { create } from "zustand";

import { loadList, saveList } from "@/lib/store-data";

type PhotoEntry = { uri: string };

type ProfileState = {
  photo: string | null;
  loaded: boolean;

  load: () => Promise<void>;
  setPhoto: (uri: string | null) => void;
  reset: () => void;
};

const LIST_NAME = "profile_photo";

export const useProfileStore = create<ProfileState>((set) => ({
  photo: null,
  loaded: false,

  // Fetch this account's photo from Supabase
  load: async () => {
    const list = await loadList<PhotoEntry>(LIST_NAME);
    set({ photo: list[0]?.uri ?? null, loaded: true });
  },

  // Show the new photo right away, then save it
  setPhoto: (uri) => {
    set({ photo: uri, loaded: true });
    saveList<PhotoEntry>(LIST_NAME, uri ? [{ uri }] : []);
  },

  // Call this on login/logout so one account never sees another's photo
  reset: () => set({ photo: null, loaded: false }),
}));
