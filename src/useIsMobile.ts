import { MQ } from "./motion";
import { useMedia } from "./useMedia";

export function useIsMobile() {
  return useMedia(MQ.compact);
}
