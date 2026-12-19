import { useSyncExternalStore } from "react";
import { device } from "../services/device";

export const useDevice = () => ({
  state: useSyncExternalStore(device.subscribe, () => device.state),
  connect: () => device.connect(),
});
