import { useIsMobileViewport } from "../../lib/useIsMobileViewport";

export function useDraftsOnDesktop() {
  const mobileViewport = useIsMobileViewport();
  // A phone in landscape can exceed the application's mobile breakpoint.
  const phone = /iPhone|iPod|Android.*Mobile|Windows Phone/i.test(navigator.userAgent);
  return !mobileViewport && !phone;
}
