import { createContext, useContext } from "react";

/** What pages need from the app shell: opening the menu drawer (narrow screens). */
export const ShellContext = createContext<{ openMenu: () => void }>({ openMenu: () => {} });
export const useShell = () => useContext(ShellContext);
