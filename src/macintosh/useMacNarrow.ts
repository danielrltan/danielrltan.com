import { MQ } from "../motion";
import { useMedia } from "../useMedia";
export function useMacNarrow() {
  return useMedia(MQ.narrow);
}
