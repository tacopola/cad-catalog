import { createContext, useContext } from "react";
import { createPortal } from "react-dom";

// The top bar's title slot, set by AppShell through a ref callback
export const TopBarSlot = createContext<HTMLElement | null>(null);

// Puts the current project's name in the top bar
export function TopBarTitle({ children }: { children: React.ReactNode }) {
  const target = useContext(TopBarSlot);
  return target ? createPortal(children, target) : null;
}
